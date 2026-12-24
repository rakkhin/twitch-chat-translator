const DEFAULTS = {
    enabled: true,
    target: "en",
    provider: "google_free",
    apiKey: "",
    translateOutgoing: true,
    debugLog: false,
    outgoingTarget: "auto",
    blockedUsers: "",
    channelList: "",
    channelAllowlist: false,
    uiLang: "auto",
    ...self.TCT_AI_DEFAULTS
};

const I18N = window.TCT_I18N;

const els = {
    uiLang: document.getElementById("uiLang"),
    enabled: document.getElementById("enabled"),
    translateOutgoing: document.getElementById("translateOutgoing"),
    debugLog: document.getElementById("debugLog"),
    outgoingTarget: document.getElementById("outgoingTarget"),
    target: document.getElementById("target"),
    blockedUsers: document.getElementById("blockedUsers"),
    channelList: document.getElementById("channelList"),
    channelListLabel: document.getElementById("channelListLabel"),
    channelAllowlist: document.getElementById("channelAllowlist"),
    provider: document.getElementById("provider"),
    apiKey: document.getElementById("apiKey"),
    keyRow: document.getElementById("keyRow"),
    aiSection: document.getElementById("aiSection"),
    aiApi: document.getElementById("aiApi"),
    aiBaseUrl: document.getElementById("aiBaseUrl"),
    aiModel: document.getElementById("aiModel"),
    aiKeepAlive: document.getElementById("aiKeepAlive"),
    aiKeepAliveRow: document.getElementById("aiKeepAliveRow"),
    aiPrompt: document.getElementById("aiPrompt"),
    aiParams: document.getElementById("aiParams"),
    aiParamsError: document.getElementById("aiParamsError"),
    aiTest: document.getElementById("aiTest"),
    aiTestResult: document.getElementById("aiTestResult"),
    detected: document.getElementById("detected"),
    status: document.getElementById("status")
};

let uiLang = I18N.resolveLang("auto");

let lastDetectedCode = "";

for (const [code, name] of Object.entries(I18N.UI_LANGS)) {
    const opt = document.createElement("option");
    opt.value = code;
    opt.textContent = name;
    els.uiLang.appendChild(opt);
}

// The list label says what the list does in the current mode.
function updateChannelListLabel() {
    els.channelListLabel.dataset.i18n = els.channelAllowlist.checked ? "allowedChannels" : "blockedChannels";
    els.channelListLabel.textContent = I18N.t(uiLang, els.channelListLabel.dataset.i18n);
}

function applyI18n() {
    document.documentElement.lang = uiLang;
    updateChannelListLabel();
    document.querySelectorAll("[data-i18n]").forEach(el => {
        el.textContent = I18N.t(uiLang, el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-html]").forEach(el => {
        el.innerHTML = I18N.t(uiLang, el.getAttribute("data-i18n-html"));
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(el => {
        el.placeholder = I18N.t(uiLang, el.getAttribute("data-i18n-placeholder"));
    });
    showDetected(lastDetectedCode);
}

let statusTimer = null;

function flash(text) {
    els.status.textContent = text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(() => els.status.textContent = "", 1500);
}

function updateProviderVisibility() {
    els.keyRow.hidden = els.provider.value === "google_free";
    els.aiSection.hidden = els.provider.value !== "ai";
}

// keep_alive is an Ollama-only option.
function updateOllamaOnlyVisibility() {
    els.aiKeepAliveRow.hidden = els.aiApi.value !== "ollama";
}

function updateBaseUrlPlaceholder() {
    els.aiBaseUrl.placeholder = self.TCT_AI_BASE_URLS[els.aiApi.value];
}

function aiFromForm() {
    return {
        aiApi: els.aiApi.value,
        aiBaseUrl: els.aiBaseUrl.value.trim(),
        aiModel: els.aiModel.value.trim(),
        aiKeepAlive: els.aiKeepAlive.value.trim(),
        aiPrompt: els.aiPrompt.value,
        aiParams: els.aiParams.value
    };
}

// Invalid params JSON is reported and not stored, so the last valid value stays active.
function validParamsOrNull(raw) {
    try {
        self.TCT_parseAiParams(raw);
        els.aiParamsError.textContent = "";
        return raw;
    } catch (e) {
        els.aiParamsError.textContent = e.message;
        return null;
    }
}

async function ensureHostAccess() {
    const url = new URL(els.aiBaseUrl.value.trim() || self.TCT_AI_BASE_URLS[els.aiApi.value]);
    return chrome.permissions.request({
        origins: [ url.protocol + "//" + url.hostname + "/*" ]
    });
}

async function testAi() {
    els.aiTest.disabled = true;
    els.aiTestResult.hidden = false;
    els.aiTestResult.textContent = I18N.t(uiLang, "aiTesting");
    try {
        if (!await ensureHostAccess()) throw new Error(I18N.t(uiLang, "aiNoAccess"));
        const params = validParamsOrNull(els.aiParams.value);
        if (params === null) throw new Error(els.aiParamsError.textContent);
        const resp = await chrome.runtime.sendMessage({
            type: "translate",
            text: "Hello, how are you?",
            target: els.target.value,
            provider: "ai",
            apiKey: els.apiKey.value.trim(),
            ai: aiFromForm()
        });
        els.aiTestResult.textContent = resp.ok ? resp.text : resp.error;
    } catch (e) {
        els.aiTestResult.textContent = String(e && e.message ? e.message : e);
    } finally {
        els.aiTest.disabled = false;
    }
}

function save() {
    const data = {
        uiLang: els.uiLang.value,
        enabled: els.enabled.checked,
        translateOutgoing: els.translateOutgoing.checked,
        debugLog: els.debugLog.checked,
        outgoingTarget: els.outgoingTarget.value,
        target: els.target.value,
        blockedUsers: els.blockedUsers.value,
        channelList: els.channelList.value,
        channelAllowlist: els.channelAllowlist.checked,
        provider: els.provider.value,
        apiKey: els.apiKey.value.trim(),
        ...aiFromForm()
    };
    if (validParamsOrNull(data.aiParams) === null) delete data.aiParams;
    chrome.storage.sync.set(data, () => {
        flash(chrome.runtime.lastError ? chrome.runtime.lastError.message : I18N.t(uiLang, "saved"));
    });
}

function showDetected(code) {
    lastDetectedCode = code || "";
    const prefix = I18N.t(uiLang, "chatLangPrefix");
    if (code) {
        els.detected.textContent = prefix + new Intl.DisplayNames([ uiLang ], {
            type: "language"
        }).of(code);
    } else {
        els.detected.textContent = prefix + I18N.t(uiLang, "notDetected");
    }
}

chrome.storage.sync.get(DEFAULTS, s => {
    els.uiLang.value = s.uiLang;
    uiLang = I18N.resolveLang(s.uiLang);
    els.enabled.checked = s.enabled;
    els.translateOutgoing.checked = s.translateOutgoing;
    els.debugLog.checked = s.debugLog;
    els.outgoingTarget.value = s.outgoingTarget;
    els.target.value = s.target;
    els.blockedUsers.value = s.blockedUsers;
    els.channelList.value = s.channelList;
    els.channelAllowlist.checked = s.channelAllowlist;
    els.provider.value = s.provider;
    els.apiKey.value = s.apiKey || "";
    els.aiApi.value = s.aiApi;
    els.aiBaseUrl.value = s.aiBaseUrl;
    els.aiModel.value = s.aiModel;
    els.aiKeepAlive.value = s.aiKeepAlive;
    els.aiPrompt.value = s.aiPrompt;
    els.aiParams.value = s.aiParams;
    updateBaseUrlPlaceholder();
    updateOllamaOnlyVisibility();
    updateProviderVisibility();
    applyI18n();
});

chrome.storage.local.get({
    detectedLang: ""
}, s => showDetected(s.detectedLang));

chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.detectedLang) {
        showDetected(changes.detectedLang.newValue);
    }
});

els.uiLang.addEventListener("change", () => {
    uiLang = I18N.resolveLang(els.uiLang.value);
    applyI18n();
    save();
});

els.enabled.addEventListener("change", save);

els.channelAllowlist.addEventListener("change", () => {
    updateChannelListLabel();
    save();
});

els.translateOutgoing.addEventListener("change", save);

els.debugLog.addEventListener("change", save);

els.outgoingTarget.addEventListener("change", save);

els.target.addEventListener("change", save);

els.provider.addEventListener("change", () => {
    updateProviderVisibility();
    save();
});

els.aiApi.addEventListener("change", () => {
    updateBaseUrlPlaceholder();
    updateOllamaOnlyVisibility();
    save();
});

// Text fields: debounce typing (sync storage is write-rate limited), flush on change/close.
let saveTimer = null;

function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 300);
}

for (const el of [ els.aiBaseUrl, els.aiModel, els.aiKeepAlive, els.aiPrompt, els.aiParams, els.blockedUsers, els.channelList ]) {
    el.addEventListener("input", saveSoon);
    el.addEventListener("change", save);
}

els.aiBaseUrl.addEventListener("change", () => ensureHostAccess().catch(e => flash(e.message)));

els.aiTest.addEventListener("click", testAi);

window.addEventListener("pagehide", () => {
    if (saveTimer) save();
});

els.apiKey.addEventListener("input", save);