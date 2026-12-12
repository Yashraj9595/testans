(() => {
  if (window.__htmlKeySaverLoaded) return;
  window.__htmlKeySaverLoaded = true;

  const TARGET_KEYS = new Set(["KeyA", "KeyS", "KeyP", "KeyV", "KeyM", "KeyZ"]);
  const IGNORE_TAGS = new Set([
    "SCRIPT",
    "STYLE",
    "NOSCRIPT",
    "TEMPLATE",
    "SVG",
    "CANVAS",
    "AUDIO",
    "VIDEO",
    "LINK",
    "META",
    "HEAD",
    "OBJECT",
    "EMBED"
  ]);
  const BLOCK_TAGS = new Set([
    "ADDRESS",
    "ARTICLE",
    "ASIDE",
    "BLOCKQUOTE",
    "DD",
    "DETAILS",
    "DIALOG",
    "DIV",
    "DL",
    "DT",
    "FIELDSET",
    "FIGCAPTION",
    "FIGURE",
    "FOOTER",
    "FORM",
    "H1",
    "H2",
    "H3",
    "H4",
    "H5",
    "H6",
    "HEADER",
    "HGROUP",
    "HR",
    "LI",
    "MAIN",
    "NAV",
    "OL",
    "P",
    "PRE",
    "SECTION",
    "SUMMARY",
    "TABLE",
    "TR",
    "UL"
  ]);

  const pressedKeys = new Set();
  let triggeredSave = false;
  let triggeredPopup = false;
  let triggeredInsert = false;
  let triggeredAiSolve = false;
  let triggeredModeToggle = false;
  let lastMouseX = null;
  let lastMouseY = null;

  window.addEventListener(
    "mousemove",
    (e) => {
      lastMouseX = e.clientX;
      lastMouseY = e.clientY;
    },
    { passive: true, capture: true }
  );

  function isEditableElement(target) {
    if (!target || !(target instanceof Element)) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
      return true;
    }
    return Boolean(target.closest("[contenteditable='true'], [contenteditable='']"));
  }

  function getCleanTextLength(root) {
    if (!root) return 0;
    let total = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || IGNORE_TAGS.has(parent.tagName)) {
          return NodeFilter.FILTER_REJECT;
        }
        return node.nodeValue && node.nodeValue.trim()
          ? NodeFilter.FILTER_ACCEPT
          : NodeFilter.FILTER_SKIP;
      }
    });
    let current;
    while ((current = walker.nextNode())) {
      total += current.nodeValue.trim().length;
    }
    return total;
  }

  function selectContentRoots() {
    const body = document.body || document.documentElement;
    if (!body) return { roots: [], scope: "empty" };

    const bodyLen = getCleanTextLength(body);
    if (bodyLen === 0) return { roots: [body], scope: "full-body" };

    const mainElements = Array.from(
      document.querySelectorAll("main, [role='main']")
    ).filter((el) => !el.closest("main, [role='main']") || el.matches("main, [role='main']"));

    if (mainElements.length > 0) {
      const topMains = mainElements.filter(
        (el) => !mainElements.some((other) => other !== el && other.contains(el))
      );
      const mainLen = topMains.reduce((sum, el) => sum + getCleanTextLength(el), 0);
      if (mainLen >= 150 && mainLen / bodyLen >= 0.45) {
        return { roots: topMains, scope: "main-tag" };
      }
    }

    const articleElements = Array.from(document.querySelectorAll("article"));
    if (articleElements.length > 0) {
      const topArticles = articleElements.filter(
        (el) => !articleElements.some((other) => other !== el && other.contains(el))
      );
      const articleLen = topArticles.reduce((sum, el) => sum + getCleanTextLength(el), 0);
      if (articleLen >= 150 && articleLen / bodyLen >= 0.5) {
        return { roots: topArticles, scope: "article-tag" };
      }
    }

    const fallbackSelectors = [
      "#main",
      "#content",
      "#main-content",
      ".main-content",
      ".post-content",
      ".entry-content"
    ];
    for (const sel of fallbackSelectors) {
      const el = document.querySelector(sel);
      if (el) {
        const elLen = getCleanTextLength(el);
        if (elLen >= 150 && elLen / bodyLen >= 0.55) {
          return { roots: [el], scope: sel };
        }
      }
    }

    return { roots: [body], scope: "full-body-safe" };
  }

  function extractStructuredTextFromNode(node, chunks, inPre = false) {
    if (!node) return;

    if (node.nodeType === Node.TEXT_NODE) {
      const raw = node.nodeValue || "";
      if (inPre) {
        if (raw.trim()) chunks.push(raw);
      } else {
        const normalized = raw.replace(/\s+/g, " ");
        if (normalized.trim()) {
          chunks.push(normalized);
        } else if (chunks.length > 0 && !chunks[chunks.length - 1].endsWith(" ") && !chunks[chunks.length - 1].endsWith("\n")) {
          chunks.push(" ");
        }
      }
      return;
    }

    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const tag = node.tagName;
    if (IGNORE_TAGS.has(tag)) return;

    if (tag === "BR") {
      chunks.push("\n");
      return;
    }

    if (tag === "HR") {
      chunks.push("\n---\n");
      return;
    }

    if (tag === "IMG") {
      const alt = (node.getAttribute("alt") || "").trim();
      if (alt) chunks.push(` [Image: ${alt}] `);
      return;
    }

    if (tag === "INPUT") {
      const type = (node.getAttribute("type") || "text").toLowerCase();
      if (type === "hidden") return;
      if (type === "checkbox" || type === "radio") {
        chunks.push(node.checked ? " [x] " : " [ ] ");
      } else if (node.value && node.value.trim()) {
        chunks.push(` [${node.value.trim()}] `);
      }
      return;
    }

    if (tag === "TEXTAREA" && node.value && node.value.trim()) {
      chunks.push(`\n${node.value.trim()}\n`);
      return;
    }

    if (tag === "SELECT") {
      const selected = Array.from(node.selectedOptions || [])
        .map((opt) => opt.textContent.trim())
        .filter(Boolean);
      if (selected.length > 0) {
        chunks.push(` [${selected.join(", ")}] `);
      }
      return;
    }

    const isBlock = BLOCK_TAGS.has(tag);
    if (isBlock) chunks.push("\n");

    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      chunks.push("#".repeat(level) + " ");
    } else if (tag === "LI") {
      chunks.push("- ");
    } else if (tag === "BLOCKQUOTE") {
      chunks.push("> ");
    } else if (tag === "PRE") {
      chunks.push("\n```\n");
    }

    if (tag === "TR") {
      const cells = Array.from(node.children).filter(
        (c) => c.tagName === "TD" || c.tagName === "TH"
      );
      if (cells.length > 0) {
        const rowParts = cells.map((cell) => {
          const cellChunks = [];
          extractStructuredTextFromNode(cell, cellChunks, false);
          return cellChunks.join("").replace(/\s+/g, " ").trim();
        });
        chunks.push(rowParts.join(" | ") + "\n");
        return;
      }
    }

    const nextPre = inPre || tag === "PRE";

    // Traverse light DOM children
    for (const child of node.childNodes) {
      extractStructuredTextFromNode(child, chunks, nextPre);
    }

    // Traverse open Shadow DOM if present
    if (node.shadowRoot) {
      for (const child of node.shadowRoot.childNodes) {
        extractStructuredTextFromNode(child, chunks, nextPre);
      }
    }

    // Traverse same-origin iframes if present
    if (tag === "IFRAME") {
      try {
        const iframeDoc = node.contentDocument;
        if (iframeDoc && iframeDoc.body) {
          chunks.push("\n");
          extractStructuredTextFromNode(iframeDoc.body, chunks, false);
          chunks.push("\n");
        }
      } catch (_crossOrigin) {
        // Cross-origin iframe cannot be read directly
      }
    }

    if (tag === "PRE") {
      chunks.push("\n```\n");
    } else if (isBlock) {
      chunks.push("\n");
    }
  }

  function buildCleanHtml(roots) {
    const KEEP_ATTRS = new Set(["href", "src", "alt", "type", "name", "value", "checked", "role"]);

    function sanitizeClone(el) {
      const clone = el.cloneNode(true);
      const toRemove = [];
      const walker = document.createTreeWalker(
        clone,
        NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_COMMENT
      );
      let node;
      while ((node = walker.nextNode())) {
        if (node.nodeType === Node.COMMENT_NODE) {
          toRemove.push(node);
          continue;
        }
        if (IGNORE_TAGS.has(node.tagName)) {
          toRemove.push(node);
          continue;
        }
        for (const attr of Array.from(node.attributes)) {
          if (!KEEP_ATTRS.has(attr.name.toLowerCase())) {
            node.removeAttribute(attr.name);
          }
        }
      }
      for (const rem of toRemove) {
        rem.remove();
      }
      return clone.outerHTML;
    }

    return roots.map(sanitizeClone).join("\n\n");
  }

  function extractPageContent(mode = "smart-text") {
    if (mode === "full-html") {
      return {
        url: window.location.href,
        title: document.title || "",
        mode,
        scope: "full-document",
        html: document.documentElement ? document.documentElement.outerHTML : ""
      };
    }

    const { roots, scope } = selectContentRoots();

    if (mode === "clean-html") {
      const cleaned = buildCleanHtml(roots);
      return {
        url: window.location.href,
        title: document.title || "",
        mode,
        scope,
        html: cleaned
      };
    }

    // Default: smart-text (clean readable text from main/questions/content tags)
    const chunks = [];
    for (const root of roots) {
      extractStructuredTextFromNode(root, chunks, false);
      chunks.push("\n");
    }

    const bodyText = chunks
      .join("")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n[ \t]+/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

    const header = [
      `Title: ${document.title || "(untitled)"}`,
      `URL: ${window.location.href}`,
      `Scope: ${scope}`,
      "----------------------------------------",
      ""
    ].join("\n");

    return {
      url: window.location.href,
      title: document.title || "",
      mode: "smart-text",
      scope,
      html: header + bodyText
    };
  }

  function showStatusTick(isOk) {
    const existing = document.getElementById("__hks_tick");
    if (existing) existing.remove();

    const tick = document.createElement("div");
    tick.id = "__hks_tick";
    tick.textContent = isOk ? "✓" : "✕";
    const posStyles =
      lastMouseX !== null && lastMouseY !== null
        ? {
            top: `${Math.max(8, Math.min(lastMouseY + 12, window.innerHeight - 34))}px`,
            left: `${Math.max(8, Math.min(lastMouseX + 12, window.innerWidth - 34))}px`
          }
        : {
            bottom: "16px",
            right: "16px"
          };

    Object.assign(tick.style, {
      position: "fixed",
      ...posStyles,
      width: "24px",
      height: "24px",
      lineHeight: "24px",
      textAlign: "center",
      borderRadius: "50%",
      fontFamily: "system-ui, sans-serif",
      fontSize: "14px",
      fontWeight: "700",
      color: "#ffffff",
      backgroundColor: isOk ? "#16a34a" : "#dc2626",
      zIndex: "2147483647",
      pointerEvents: "none",
      opacity: "0.92",
      transition: "opacity 200ms ease"
    });

    (document.fullscreenElement || document.body || document.documentElement).appendChild(tick);
    setTimeout(() => {
      tick.style.opacity = "0";
      setTimeout(() => tick.remove(), 220);
    }, 1400);
  }

  function triggerCapture() {
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        return;
      }

      chrome.storage.local.get({ captureMode: "smart-text" }, (settings) => {
        if (chrome.runtime.lastError) {
          showStatusTick(false);
          return;
        }
        const payload = extractPageContent(settings.captureMode);
        if (!payload.html) {
          showStatusTick(false);
          return;
        }

        chrome.runtime.sendMessage(
          {
            type: "SAVE_HTML",
            url: payload.url,
            title: payload.title,
            mode: payload.mode,
            scope: payload.scope,
            html: payload.html
          },
          (response) => {
            if (chrome.runtime.lastError || !response || !response.ok) {
              showStatusTick(false);
              return;
            }
            showStatusTick(true);
          }
        );
      });
    } catch (_err) {
      // Ignore invalidated context errors without mutating page DOM
    }
  }

  function insertIntoFocusedField(text) {
    const active = document.activeElement;
    if (!active || !text) return;

    active.focus();

    // If inside a web code editor (Monaco, CodeMirror 5/6, Ace), use its native API in MAIN world
    // so multi-line code inserts with exact formatting and without firing a paste event.
    if (
      active.closest &&
      active.closest(".monaco-editor, .CodeMirror, .cm-editor, .ace_editor")
    ) {
      chrome.runtime.sendMessage(
        { type: "INSERT_EDITOR_TEXT", text },
        (res) => {
          if (chrome.runtime.lastError || !res || !res.ok) {
            document.execCommand("insertText", false, text);
          }
        }
      );
      return;
    }

    // Insert without firing a paste event
    const execOk = document.execCommand("insertText", false, text);
    if (execOk) {
      return;
    }

    const tag = active.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") {
      const start =
        typeof active.selectionStart === "number"
          ? active.selectionStart
          : active.value.length;
      const end =
        typeof active.selectionEnd === "number"
          ? active.selectionEnd
          : active.value.length;

      active.setRangeText(text, start, end, "end");
      active.dispatchEvent(
        new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: text
        })
      );
      active.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }

    if (active.isContentEditable) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(document.createTextNode(text));
        range.collapse(false);
      }
      active.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }

  function showResponseOverlay(text) {
    const existing = document.getElementById("__hks_resp_box");
    if (existing) existing.remove();

    const box = document.createElement("div");
    box.id = "__hks_resp_box";
    const posStyles =
      lastMouseX !== null && lastMouseY !== null
        ? {
            top: `${Math.max(8, Math.min(lastMouseY + 12, window.innerHeight - 140))}px`,
            left: `${Math.max(8, Math.min(lastMouseX + 12, window.innerWidth - 360))}px`
          }
        : {
            bottom: "16px",
            left: "16px"
          };

    Object.assign(box.style, {
      position: "fixed",
      ...posStyles,
      maxWidth: "460px",
      maxHeight: "320px",
      overflowY: "auto",
      zIndex: "2147483647",
      padding: "8px 12px",
      borderRadius: "6px",
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
      fontSize: "12.5px",
      lineHeight: "1.45",
      color: "inherit",
      backgroundColor: "rgba(255, 255, 255, 0.94)",
      backdropFilter: "blur(4px)"
    });

    const textEl = document.createElement("div");
    textEl.textContent = text;
    Object.assign(textEl.style, {
      whiteSpace: "pre-wrap",
      wordBreak: "break-word",
      color: "#1e293b"
    });

    const actions = document.createElement("div");
    Object.assign(actions.style, {
      display: "flex",
      gap: "8px",
      marginTop: "6px"
    });

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.textContent = "Copy";
    Object.assign(copyBtn.style, {
      padding: "2px 8px",
      fontSize: "11px",
      fontWeight: "600",
      border: "1px solid #cbd5e1",
      borderRadius: "4px",
      background: "#f8fafc",
      color: "#0f172a",
      cursor: "pointer"
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.textContent = "×";
    Object.assign(closeBtn.style, {
      padding: "2px 6px",
      fontSize: "12px",
      border: "none",
      background: "transparent",
      color: "#64748b",
      cursor: "pointer"
    });

    const removeBox = () => {
      if (box.parentNode) box.remove();
    };

    copyBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1500);
      } catch (_err) {
        copyBtn.textContent = "Failed";
      }
    });

    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeBox();
    });

    actions.appendChild(copyBtn);
    actions.appendChild(closeBtn);
    box.appendChild(textEl);
    box.appendChild(actions);

    (document.fullscreenElement || document.body || document.documentElement).appendChild(box);
  }

  function detectProgrammingLanguage() {
    const modeEl = document.querySelector("[data-mode-id]");
    if (modeEl) {
      const mode = modeEl.getAttribute("data-mode-id");
      if (mode && mode !== "plaintext") return mode;
    }

    const langSelectors = [
      "button[id*='headlessui-listbox-button']",
      "[data-cy='lang-select']",
      "select[name*='lang' i]",
      "select[id*='lang' i]",
      ".select-language"
    ];
    const knownLangs =
      /\b(C\+\+|Python3?|JavaScript|TypeScript|Java|C#|C|Go|Rust|Kotlin|Swift|Ruby|PHP|Scala)\b/i;

    for (const sel of langSelectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        const txt = (el.value || el.textContent || "").trim();
        const m = txt.match(knownLangs);
        if (m) return m[1];
      }
    }
    return "";
  }

  function showModeBadge(label, color) {
    const existing = document.getElementById("__hks_tick");
    if (existing) existing.remove();

    const badge = document.createElement("div");
    badge.id = "__hks_tick";
    badge.textContent = label;
    const posStyles =
      lastMouseX !== null && lastMouseY !== null
        ? {
            top: `${Math.max(8, Math.min(lastMouseY + 12, window.innerHeight - 34))}px`,
            left: `${Math.max(8, Math.min(lastMouseX + 12, window.innerWidth - 60))}px`
          }
        : {
            bottom: "16px",
            right: "16px"
          };

    Object.assign(badge.style, {
      position: "fixed",
      ...posStyles,
      padding: "2px 8px",
      height: "22px",
      lineHeight: "18px",
      textAlign: "center",
      borderRadius: "11px",
      fontFamily: "system-ui, sans-serif",
      fontSize: "11px",
      fontWeight: "700",
      color: "#ffffff",
      backgroundColor: color,
      zIndex: "2147483647",
      pointerEvents: "none",
      opacity: "0.94",
      transition: "opacity 200ms ease"
    });

    (document.fullscreenElement || document.body || document.documentElement).appendChild(badge);
    setTimeout(() => {
      badge.style.opacity = "0";
      setTimeout(() => badge.remove(), 220);
    }, 1200);
  }

  function toggleAiMode() {
    try {
      if (!chrome.runtime || !chrome.runtime.id) return;
      chrome.runtime.sendMessage({ type: "TOGGLE_AI_MODE" }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) return;
        showModeBadge(
          res.aiModeEnabled ? "AI" : "SRV",
          res.aiModeEnabled ? "#2563eb" : "#475569"
        );
      });
    } catch (_err) {
      // ignore
    }
  }

  function triggerInsertFromServer(hasFocusedField) {
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        return;
      }
      chrome.runtime.sendMessage({ type: "GET_LATEST_CAPTURE" }, (response) => {
        if (chrome.runtime.lastError || !response || !response.ok) {
          showStatusTick(false);
          return;
        }
        if (hasFocusedField) {
          insertIntoFocusedField(response.text);
        } else {
          showResponseOverlay(response.text);
        }
      });
    } catch (_err) {
      // Ignore invalidated context errors without mutating page DOM
    }
  }

  function triggerAiSolve(hasFocusedField) {
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        return;
      }

      chrome.storage.local.get(
        { aiModeEnabled: true, captureMode: "smart-text" },
        (settings) => {
          if (chrome.runtime.lastError) {
            showStatusTick(false);
            return;
          }

          if (!settings.aiModeEnabled) {
            showModeBadge("AI OFF", "#475569");
            return;
          }

          const payload = extractPageContent(settings.captureMode);
          if (!payload.html) {
            showStatusTick(false);
            return;
          }

          chrome.runtime.sendMessage(
            {
              type: "SOLVE_WITH_AI",
              url: payload.url,
              title: payload.title,
              language: detectProgrammingLanguage(),
              html: payload.html
            },
            (response) => {
              if (chrome.runtime.lastError || !response || !response.ok) {
                showStatusTick(false);
                if (!hasFocusedField && response && response.error) {
                  showResponseOverlay(`AI Error: ${response.error}`);
                }
                return;
              }
              if (hasFocusedField) {
                insertIntoFocusedField(response.text);
              } else {
                showResponseOverlay(response.text);
              }
            }
          );
        }
      );
    } catch (_err) {
      // Ignore invalidated context errors without mutating page DOM
    }
  }

  function triggerOpenPopup() {
    try {
      if (!chrome.runtime || !chrome.runtime.id) {
        return;
      }
      chrome.runtime.sendMessage({ type: "OPEN_POPUP" });
    } catch (_err) {
      // Ignore invalidated context errors without mutating page DOM
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message && message.type === "EXTRACT_PAGE_CONTENT") {
      chrome.storage.local.get({ captureMode: "smart-text" }, (settings) => {
        sendResponse(extractPageContent(settings.captureMode));
      });
      return true;
    }
    return false;
  });

  window.addEventListener(
    "keydown",
    (event) => {
      if (!TARGET_KEYS.has(event.code)) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;

      pressedKeys.add(event.code);

      if (pressedKeys.has("KeyZ") && pressedKeys.has("KeyV") && !triggeredInsert) {
        const hasFocusedField =
          isEditableElement(document.activeElement) ||
          isEditableElement(event.target);
        if (hasFocusedField) {
          event.preventDefault();
          event.stopPropagation();
        }
        triggeredInsert = true;
        triggerInsertFromServer(hasFocusedField);
        return;
      }

      if (pressedKeys.has("KeyZ") && pressedKeys.has("KeyA") && !triggeredAiSolve) {
        const hasFocusedField =
          isEditableElement(document.activeElement) ||
          isEditableElement(event.target);
        if (hasFocusedField) {
          event.preventDefault();
          event.stopPropagation();
        }
        triggeredAiSolve = true;
        triggerAiSolve(hasFocusedField);
        return;
      }

      if (pressedKeys.has("KeyZ") && pressedKeys.has("KeyM") && !triggeredModeToggle) {
        event.preventDefault();
        event.stopPropagation();
        triggeredModeToggle = true;
        toggleAiMode();
        return;
      }

      if (isEditableElement(event.target)) return;

      if (pressedKeys.has("KeyZ") && pressedKeys.has("KeyS") && !triggeredSave) {
        triggeredSave = true;
        triggerCapture();
      }

      if (pressedKeys.has("KeyZ") && pressedKeys.has("KeyP") && !triggeredPopup) {
        triggeredPopup = true;
        triggerOpenPopup();
      }
    },
    true
  );

  window.addEventListener(
    "keyup",
    (event) => {
      if (!TARGET_KEYS.has(event.code)) return;
      pressedKeys.delete(event.code);
      if (!pressedKeys.has("KeyZ") || !pressedKeys.has("KeyS")) {
        triggeredSave = false;
      }
      if (!pressedKeys.has("KeyZ") || !pressedKeys.has("KeyP")) {
        triggeredPopup = false;
      }
      if (!pressedKeys.has("KeyZ") || !pressedKeys.has("KeyV")) {
        triggeredInsert = false;
      }
      if (!pressedKeys.has("KeyZ") || !pressedKeys.has("KeyA")) {
        triggeredAiSolve = false;
      }
      if (!pressedKeys.has("KeyZ") || !pressedKeys.has("KeyM")) {
        triggeredModeToggle = false;
      }
    },
    true
  );

  window.addEventListener("blur", () => {
    pressedKeys.clear();
    triggeredSave = false;
    triggeredPopup = false;
    triggeredInsert = false;
    triggeredAiSolve = false;
    triggeredModeToggle = false;
  });
})();
