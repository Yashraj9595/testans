const captureBtn = document.getElementById("captureBtn");
const statusText = document.getElementById("statusText");
const extIdEl = document.getElementById("extId");
const copyIdBtn = document.getElementById("copyIdBtn");
const popupToggle = document.getElementById("popupToggle");
const captureModeEl = document.getElementById("captureMode");
const serverToggle = document.getElementById("serverToggle");
const serverUrlEl = document.getElementById("serverUrl");
const loggedOutBox = document.getElementById("loggedOutBox");
const loggedInBox = document.getElementById("loggedInBox");
const accountText = document.getElementById("accountText");
const loginEmailEl = document.getElementById("loginEmail");
const loginPasswordEl = document.getElementById("loginPassword");
const loginBtn = document.getElementById("loginBtn");
const loginErrorEl = document.getElementById("loginError");
const logoutBtn = document.getElementById("logoutBtn");
const aiModeToggle = document.getElementById("aiModeToggle");
const deepseekApiKeyEl = document.getElementById("deepseekApiKey");
const deepseekModelEl = document.getElementById("deepseekModel");
const aiQuestionTypeEl = document.getElementById("aiQuestionType");
const aiSystemPromptEl = document.getElementById("aiSystemPrompt");

const DEFAULT_SYSTEM_PROMPT = [
  "You are a precise problem-solving assistant.",
  "1. If the input is an MCQ or multiple-choice question: output ONLY the exact correct option (for example: 'B) Adds two numbers and prints the result'). Do not add explanations.",
  "2. If the input is a coding problem: detect the target programming language from the prompt/page and output ONLY the raw, complete, compilable solution code in that language.",
  "3. Never wrap code in markdown backticks (```), never add comments, and never include any extra prose."
].join("\n");

// Keep a port open so background.js knows when the popup closes
chrome.runtime.connect({ name: "popup" });

extIdEl.textContent = chrome.runtime.id;

function renderStatus(record) {
  if (!record) {
    statusText.className = "mono";
    statusText.textContent = "No captures yet.";
    return;
  }

  if (record.ok) {
    statusText.className = "mono ok";
    statusText.textContent = record.serverId
      ? `Saved to MongoDB (ID: ${record.serverId})`
      : "Saved to MongoDB!";
  } else {
    statusText.className = "mono err";
    statusText.textContent = `Error: ${record.error}`;
  }
}

function renderAccountState(apiToken, userName, userEmail) {
  if (apiToken) {
    loggedOutBox.style.display = "none";
    loggedInBox.style.display = "block";
    accountText.textContent = userEmail
      ? `Signed in: ${userName || ""} (${userEmail})`
      : "Signed in with API Token";
  } else {
    loggedOutBox.style.display = "block";
    loggedInBox.style.display = "none";
    accountText.textContent = "";
  }
}

chrome.storage.local.get(
  {
    lastCapture: null,
    popupEnabled: true,
    captureMode: "smart-text",
    serverEnabled: true,
    serverUrl: "http://localhost:3000/api/captures",
    apiToken: "",
    userName: "",
    userEmail: "",
    aiModeEnabled: true,
    deepseekApiKey: "",
    deepseekModel: "deepseek-chat",
    aiQuestionType: "auto",
    aiSystemPrompt: DEFAULT_SYSTEM_PROMPT
  },
  (data) => {
    renderStatus(data.lastCapture);
    popupToggle.checked = Boolean(data.popupEnabled);
    captureModeEl.value = data.captureMode || "smart-text";
    serverToggle.checked = Boolean(data.serverEnabled);
    serverUrlEl.value = data.serverUrl || "http://localhost:3000/api/captures";
    aiModeToggle.checked = Boolean(data.aiModeEnabled);
    deepseekApiKeyEl.value = data.deepseekApiKey || "";
    deepseekModelEl.value = data.deepseekModel || "deepseek-chat";
    aiQuestionTypeEl.value = data.aiQuestionType || "auto";
    aiSystemPromptEl.value = data.aiSystemPrompt || DEFAULT_SYSTEM_PROMPT;
    renderAccountState(data.apiToken, data.userName, data.userEmail);
  }
);

aiModeToggle.addEventListener("change", () => {
  chrome.storage.local.set({ aiModeEnabled: aiModeToggle.checked });
});

deepseekApiKeyEl.addEventListener("input", () => {
  chrome.storage.local.set({ deepseekApiKey: deepseekApiKeyEl.value.trim() });
});

deepseekModelEl.addEventListener("change", () => {
  chrome.storage.local.set({ deepseekModel: deepseekModelEl.value });
});

aiQuestionTypeEl.addEventListener("change", () => {
  chrome.storage.local.set({ aiQuestionType: aiQuestionTypeEl.value });
});

aiSystemPromptEl.addEventListener("input", () => {
  chrome.storage.local.set({
    aiSystemPrompt: aiSystemPromptEl.value.trim() || DEFAULT_SYSTEM_PROMPT
  });
});

captureModeEl.addEventListener("change", () => {
  chrome.storage.local.set({ captureMode: captureModeEl.value });
});

serverToggle.addEventListener("change", () => {
  chrome.storage.local.set({ serverEnabled: serverToggle.checked });
});

serverUrlEl.addEventListener("change", () => {
  chrome.storage.local.set({ serverUrl: serverUrlEl.value.trim() });
});

loginBtn.addEventListener("click", async () => {
  const email = loginEmailEl.value.trim();
  const password = loginPasswordEl.value;
  loginErrorEl.textContent = "";

  if (!email || !password) {
    loginErrorEl.textContent = "Enter email and password.";
    return;
  }

  loginBtn.disabled = true;
  loginBtn.textContent = "Signing in...";

  try {
    const captureUrl = serverUrlEl.value.trim() || "http://localhost:3000/api/captures";
    const loginUrl = new URL(captureUrl).origin + "/api/auth/login";
    const res = await fetch(loginUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok || !data.ok || !data.user?.apiToken) {
      throw new Error(data.error || "Login failed.");
    }

    await chrome.storage.local.set({
      apiToken: data.user.apiToken,
      userName: data.user.name || "",
      userEmail: data.user.email || email
    });
    loginPasswordEl.value = "";
    renderAccountState(data.user.apiToken, data.user.name, data.user.email);
  } catch (err) {
    loginErrorEl.textContent = err && err.message ? err.message : "Login failed.";
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "Sign In to Account";
  }
});

logoutBtn.addEventListener("click", async () => {
  await chrome.storage.local.set({
    apiToken: "",
    userName: "",
    userEmail: ""
  });
  renderAccountState("", "", "");
});

popupToggle.addEventListener("change", () => {
  chrome.runtime.sendMessage({
    type: "SET_POPUP_ENABLED",
    enabled: popupToggle.checked
  });
});

captureBtn.addEventListener("click", () => {
  captureBtn.disabled = true;
  captureBtn.textContent = "Capturing...";
  chrome.runtime.sendMessage({ type: "CAPTURE_ACTIVE_TAB" }, (response) => {
    captureBtn.disabled = false;
    captureBtn.textContent = "Capture Current Page Now";
    renderStatus(response);
  });
});

copyIdBtn.addEventListener("click", async () => {
  await navigator.clipboard.writeText(chrome.runtime.id);
  copyIdBtn.textContent = "Copied!";
  setTimeout(() => {
    copyIdBtn.textContent = "Copy Extension ID";
  }, 1500);
});
