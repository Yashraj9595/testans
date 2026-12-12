const NATIVE_HOST_NAME = "com.html_key_saver.host";
const POPUP_PATH = "popup.html";
const DEEPSEEK_API_URL = "https://api.deepseek.com/chat/completions";
const DEFAULT_SYSTEM_PROMPT = [
  "You are a precise problem-solving assistant.",
  "1. If the input is an MCQ or multiple-choice question: output ONLY the exact correct option (for example: 'B) Adds two numbers and prints the result'). Do not add explanations.",
  "2. If the input is a coding problem: detect the target programming language from the prompt/page and output ONLY the raw, complete, compilable solution code in that language.",
  "3. Never wrap code in markdown backticks (```), never add comments, and never include any extra prose."
].join("\n");

async function getPopupEnabled() {
  const data = await chrome.storage.local.get({ popupEnabled: true });
  return Boolean(data.popupEnabled);
}

async function applyPopupSetting() {
  const enabled = await getPopupEnabled();
  await chrome.action.setPopup({ popup: enabled ? POPUP_PATH : "" });
  return enabled;
}

chrome.runtime.onInstalled.addListener(() => {
  applyPopupSetting();
});

chrome.runtime.onStartup.addListener(() => {
  applyPopupSetting();
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "popup") return;
  port.onDisconnect.addListener(() => {
    applyPopupSetting();
  });
});

function setBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  setTimeout(() => {
    chrome.action.setBadgeText({ text: "" });
  }, 3000);
}

async function saveCaptureToServer(payload) {
  const settings = await chrome.storage.local.get({
    serverEnabled: true,
    serverUrl: "http://localhost:3000/api/captures",
    apiToken: ""
  });

  if (!settings.serverUrl) {
    return { ok: false, error: "Server URL is not configured." };
  }

  try {
    const headers = { "Content-Type": "application/json" };
    if (settings.apiToken && settings.apiToken.trim()) {
      headers.Authorization = `Bearer ${settings.apiToken.trim()}`;
    }

    const res = await fetch(settings.serverUrl, {
      method: "POST",
      headers,
      body: JSON.stringify({
        url: payload.url || "",
        title: payload.title || "",
        mode: payload.mode || "smart-text",
        scope: payload.scope || "unknown",
        content: payload.html || ""
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }
    return { ok: true, id: data.id };
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : String(err)
    };
  }
}

async function handleSaveCapture(payload) {
  const serverRes = await saveCaptureToServer(payload);

  const ok = Boolean(serverRes.ok);
  const record = {
    ok,
    serverId: serverRes.id || null,
    serverStatus: ok ? "saved" : `error: ${serverRes.error || "Save failed."}`,
    error: ok ? null : serverRes.error || "Failed to save to server.",
    url: payload.url || "",
    timestamp: new Date().toISOString()
  };

  await chrome.storage.local.set({ lastCapture: record });
  setBadge(ok ? "OK" : "ERR", ok ? "#1b5e20" : "#c62828");
  return record;
}

async function fetchLatestFromServer() {
  const settings = await chrome.storage.local.get({
    serverUrl: "http://localhost:3000/api/captures",
    apiToken: ""
  });

  if (!settings.serverUrl) {
    setBadge("ERR", "#c62828");
    return { ok: false, error: "Server URL is not configured." };
  }

  try {
    const headers = {};
    if (settings.apiToken && settings.apiToken.trim()) {
      headers.Authorization = `Bearer ${settings.apiToken.trim()}`;
    }

    const url = new URL(settings.serverUrl);
    url.searchParams.set("limit", "1");
    url.searchParams.set("hasResponse", "true");

    const res = await fetch(url.toString(), { headers });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setBadge("ERR", "#c62828");
      return { ok: false, error: data.error || `HTTP ${res.status}` };
    }

    const latest = data.captures && data.captures[0];
    if (!latest) {
      setBadge("ERR", "#c62828");
      return { ok: false, error: "No captures found on server." };
    }

    const text = typeof latest.response === "string" ? latest.response.trim() : "";
    if (!text) {
      setBadge("ERR", "#c62828");
      return { ok: false, error: "No response saved yet for the latest capture." };
    }

    setBadge("OK", "#1b5e20");
    return { ok: true, text: latest.response };
  } catch (err) {
    setBadge("ERR", "#c62828");
    return {
      ok: false,
      error: err && err.message ? err.message : String(err)
    };
  }
}

function stripCodeFences(text) {
  const trimmed = (text || "").trim();
  const match = trimmed.match(/^```[a-zA-Z0-9_+-]*\r?\n([\s\S]*?)\r?\n```$/);
  return match ? match[1].trim() : trimmed;
}

async function solveWithDeepSeek(payload) {
  const settings = await chrome.storage.local.get({
    deepseekApiKey: "",
    deepseekModel: "deepseek-chat",
    aiQuestionType: "auto",
    aiSystemPrompt: DEFAULT_SYSTEM_PROMPT
  });

  const apiKey = (settings.deepseekApiKey || "").trim();
  if (!apiKey) {
    setBadge("ERR", "#c62828");
    return { ok: false, error: "DeepSeek API key is not set in popup." };
  }

  let systemPrompt = (settings.aiSystemPrompt || DEFAULT_SYSTEM_PROMPT).trim();
  if (settings.aiQuestionType === "mcq") {
    systemPrompt +=
      "\nMode override: Treat this as an MCQ. Output ONLY the single correct option.";
  } else if (settings.aiQuestionType === "coding") {
    systemPrompt +=
      "\nMode override: Treat this as a coding problem. Output ONLY raw compilable code with zero markdown or explanation.";
  }

  const userContent = [
    payload.language ? `Detected Programming Language: ${payload.language}` : "",
    payload.title ? `Page Title: ${payload.title}` : "",
    payload.url ? `URL: ${payload.url}` : "",
    "",
    payload.html || ""
  ]
    .filter(Boolean)
    .join("\n");

  try {
    setBadge("...", "#2563eb");
    const res = await fetch(DEEPSEEK_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: settings.deepseekModel || "deepseek-chat",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userContent }
        ],
        temperature: 0.1
      })
    });

    const data = await res.json();
    if (!res.ok) {
      const errMsg =
        (data && data.error && data.error.message) || `DeepSeek HTTP ${res.status}`;
      setBadge("ERR", "#c62828");
      return { ok: false, error: errMsg };
    }

    const rawText =
      data &&
      data.choices &&
      data.choices[0] &&
      data.choices[0].message &&
      data.choices[0].message.content;

    const cleanText = stripCodeFences(rawText || "");
    if (!cleanText) {
      setBadge("ERR", "#c62828");
      return { ok: false, error: "DeepSeek returned an empty response." };
    }

    setBadge("AI", "#15803d");
    return { ok: true, text: cleanText };
  } catch (err) {
    setBadge("ERR", "#c62828");
    return {
      ok: false,
      error: err && err.message ? err.message : String(err)
    };
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === "SAVE_HTML") {
    handleSaveCapture(message).then(sendResponse);
    return true;
  }

  if (message.type === "GET_LATEST_CAPTURE") {
    fetchLatestFromServer().then(sendResponse);
    return true;
  }

  if (message.type === "SOLVE_WITH_AI") {
    solveWithDeepSeek(message).then(sendResponse);
    return true;
  }

  if (message.type === "TOGGLE_AI_MODE") {
    chrome.storage.local.get({ aiModeEnabled: true }, async (data) => {
      const next = !Boolean(data.aiModeEnabled);
      await chrome.storage.local.set({ aiModeEnabled: next });
      setBadge(next ? "AI" : "OFF", next ? "#2563eb" : "#475569");
      sendResponse({ ok: true, aiModeEnabled: next });
    });
    return true;
  }

  if (message.type === "INSERT_EDITOR_TEXT") {
    (async () => {
      const tabId = _sender?.tab?.id;
      if (!tabId) {
        sendResponse({ ok: false });
        return;
      }
      try {
        const results = await chrome.scripting.executeScript({
          target: { tabId },
          world: "MAIN",
          func: (textToInsert) => {
            try {
              const active = document.activeElement;

              // 1. Monaco Editor (LeetCode, HackerRank, Codility, etc.)
              const monacoEl = active && active.closest && active.closest(".monaco-editor");
              if (monacoEl || (window.monaco && window.monaco.editor)) {
                const m = window.monaco;
                if (m && m.editor && typeof m.editor.getModels === "function") {
                  const models = m.editor.getModels();
                  if (models && models.length > 0) {
                    const model = models[0];
                    if (
                      typeof model.pushEditOperations === "function" &&
                      typeof model.getFullModelRange === "function"
                    ) {
                      model.pushEditOperations(
                        [],
                        [{ range: model.getFullModelRange(), text: textToInsert }],
                        () => null
                      );
                      return true;
                    }
                    if (typeof model.setValue === "function") {
                      model.setValue(textToInsert);
                      return true;
                    }
                  }
                }
              }

              // 2. CodeMirror 5 (CodeChef, GeeksforGeeks, InterviewBit, etc.)
              const cm5El = active && active.closest && active.closest(".CodeMirror");
              if (cm5El && cm5El.CodeMirror) {
                cm5El.CodeMirror.replaceSelection(textToInsert, "end");
                return true;
              }

              // 3. CodeMirror 6 (.cm-editor)
              const cm6El = active && active.closest && active.closest(".cm-editor");
              const cm6Content = cm6El && cm6El.querySelector(".cm-content");
              const cm6View =
                (cm6Content && cm6Content.cmView && cm6Content.cmView.view) ||
                (cm6El && cm6El.cmView && cm6El.cmView.view);
              if (cm6View && typeof cm6View.dispatch === "function") {
                const sel = cm6View.state.selection.main;
                cm6View.dispatch({
                  changes: { from: sel.from, to: sel.to, insert: textToInsert }
                });
                return true;
              }

              // 4. Ace Editor (HackerEarth, SPOJ, university portals, etc.)
              const aceEl = active && active.closest && active.closest(".ace_editor");
              if (aceEl) {
                const aceEditor =
                  (aceEl.env && aceEl.env.editor) ||
                  (window.ace && typeof window.ace.edit === "function"
                    ? window.ace.edit(aceEl)
                    : null);
                if (aceEditor && typeof aceEditor.insert === "function") {
                  aceEditor.insert(textToInsert);
                  return true;
                }
              }

              return false;
            } catch (_e) {
              return false;
            }
          },
          args: [message.text || ""]
        });
        const inserted = Boolean(results && results[0] && results[0].result);
        sendResponse({ ok: inserted });
      } catch (_err) {
        sendResponse({ ok: false });
      }
    })();
    return true;
  }

  if (message.type === "SET_POPUP_ENABLED") {
    const enabled = Boolean(message.enabled);
    chrome.storage.local.set({ popupEnabled: enabled }).then(async () => {
      await chrome.action.setPopup({ popup: enabled ? POPUP_PATH : "" });
      sendResponse({ ok: true, popupEnabled: enabled });
    });
    return true;
  }

  if (message.type === "OPEN_POPUP") {
    (async () => {
      try {
        await chrome.action.setPopup({ popup: POPUP_PATH });
        await chrome.action.openPopup();
        sendResponse({ ok: true });
      } catch (_err) {
        try {
          await chrome.windows.create({
            url: chrome.runtime.getURL(POPUP_PATH),
            type: "popup",
            width: 360,
            height: 480
          });
          await applyPopupSetting();
          sendResponse({ ok: true });
        } catch (winErr) {
          await applyPopupSetting();
          sendResponse({
            ok: false,
            error: winErr && winErr.message ? winErr.message : String(winErr)
          });
        }
      }
    })();
    return true;
  }

  if (message.type === "CAPTURE_ACTIVE_TAB") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab || !tab.id) {
        sendResponse({ ok: false, error: "No active tab found." });
        return;
      }

      try {
        let pageData;
        try {
          pageData = await chrome.tabs.sendMessage(tab.id, {
            type: "EXTRACT_PAGE_CONTENT"
          });
        } catch (_notInjected) {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id },
            files: ["content.js"]
          });
          pageData = await chrome.tabs.sendMessage(tab.id, {
            type: "EXTRACT_PAGE_CONTENT"
          });
        }

        if (!pageData || !pageData.html) {
          sendResponse({ ok: false, error: "Could not read content from this tab." });
          return;
        }

        const result = await handleSaveCapture(pageData);
        sendResponse(result);
      } catch (err) {
        sendResponse({
          ok: false,
          error: err && err.message ? err.message : String(err)
        });
      }
    });
    return true;
  }

  return false;
});
