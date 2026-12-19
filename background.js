importScripts("ai-shared.js");

const CACHE_MAX = 3e3;

const cache = new Map;

function cacheGet(key) {
    if (!cache.has(key)) return null;
    const val = cache.get(key);
    cache.delete(key);
    cache.set(key, val);
    return val;
}

function cacheSet(key, val) {
    cache.set(key, val);
    if (cache.size > CACHE_MAX) {
        cache.delete(cache.keys().next().value);
    }
}

async function translateGoogleFree(text, target) {
    const url = "https://translate.googleapis.com/translate_a/single?client=gtx" + "&sl=auto&tl=" + encodeURIComponent(target) + "&dt=t&q=" + encodeURIComponent(text);
    const res = await fetch(url, {
        method: "GET"
    });
    if (!res.ok) throw new Error("Google free HTTP " + res.status);
    const data = await res.json();
    const translated = (data[0] || []).map(seg => seg[0]).join("");
    const src = data[2] || "auto";
    return {
        text: translated,
        src: src
    };
}

async function translateGoogleApi(text, target, key) {
    if (!key) throw new Error("Не указан ключ Google API");
    const url = "https://translation.googleapis.com/language/translate/v2?key=" + encodeURIComponent(key);
    const res = await fetch(url, {
        method: "POST",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            q: text,
            target: target,
            format: "text"
        })
    });
    if (!res.ok) throw new Error("Google API HTTP " + res.status);
    const data = await res.json();
    const t = data.data.translations[0];
    return {
        text: t.translatedText,
        src: t.detectedSourceLanguage || "auto"
    };
}

async function translateDeepL(text, target, key) {
    if (!key) throw new Error("Не указан ключ DeepL");
    const host = key.trim().endsWith(":fx") ? "https://api-free.deepl.com" : "https://api.deepl.com";
    const params = new URLSearchParams;
    params.append("text", text);
    params.append("target_lang", target.toUpperCase());
    const res = await fetch(host + "/v2/translate", {
        method: "POST",
        headers: {
            Authorization: "DeepL-Auth-Key " + key.trim(),
            "Content-Type": "application/x-www-form-urlencoded"
        },
        body: params.toString()
    });
    if (!res.ok) throw new Error("DeepL HTTP " + res.status);
    const data = await res.json();
    const t = data.translations[0];
    return {
        text: t.text,
        src: (t.detected_source_language || "auto").toLowerCase()
    };
}

// Ollama takes sampling params in "options" under its own names; these map the
// OpenAI/vLLM-style names so one params JSON works for both APIs.
const OLLAMA_OPTION_ALIASES = {
    max_tokens: "num_predict",
    repetition_penalty: "repeat_penalty"
};

const OLLAMA_TOP_LEVEL = [ "think", "keep_alive", "format" ];

// Ollama wants "30m"-style durations as strings and bare seconds (or -1) as numbers.
function parseKeepAlive(raw) {
    const v = (raw || "").trim();
    if (!v) return undefined;
    return /^-?\d+$/.test(v) ? Number(v) : v;
}

function buildOllamaBody(model, messages, params, keepAlive) {
    const body = {
        model: model,
        messages: messages,
        stream: false,
        think: false,
        options: {}
    };
    if (keepAlive !== undefined) body.keep_alive = keepAlive;
    for (const [k, v] of Object.entries(params)) {
        if (OLLAMA_TOP_LEVEL.includes(k)) body[k] = v; else body.options[OLLAMA_OPTION_ALIASES[k] || k] = v;
    }
    return body;
}

// Thinking is off by default; set "think" (Ollama) or "chat_template_kwargs" (OpenAI-compatible)
// in the params JSON to override. api.openai.com rejects unknown fields, so it gets nothing extra.
function openAiThinkingOff(base) {
    if (base === self.TCT_AI_BASE_URLS.openai) return {};
    return {
        chat_template_kwargs: {
            enable_thinking: false
        }
    };
}

// Used for {{source}} when Chrome cannot tell the language reliably (short lines, emotes).
const SOURCE_FALLBACK = "a foreign language";

const LANG_NAMES = new Intl.DisplayNames([ "en" ], {
    type: "language"
});

// Language code of the text, or null when Chrome's offline detector is not sure.
async function detectLanguageCode(text) {
    const res = await chrome.i18n.detectLanguage(text);
    const code = res.isReliable && res.languages.length ? res.languages[0].language.toLowerCase().split("-")[0] : "";
    return code && code !== "und" ? code : null;
}

async function translateAi(text, target, key, ai) {
    const cfg = {
        ...self.TCT_AI_DEFAULTS,
        ...ai
    };
    if (!cfg.aiModel) throw new Error("AI model is not set");
    const base = (cfg.aiBaseUrl || self.TCT_AI_BASE_URLS[cfg.aiApi]).replace(/\/+$/, "");
    const params = self.TCT_parseAiParams(cfg.aiParams);
    const prompt = cfg.aiPrompt.trim() || self.TCT_AI_DEFAULTS.aiPrompt;
    // {{source}} = detected language name; text already in the target language is returned as is.
    let source = SOURCE_FALLBACK;
    let code = null;
    if (prompt.includes("{{source}}")) {
        code = await detectLanguageCode(text);
        if (code === target.toLowerCase().split("-")[0]) return {
            text: text,
            src: code
        };
        if (code) source = LANG_NAMES.of(code);
    }
    const instruction = prompt.split("{{source}}").join(source).split("{{target}}").join(LANG_NAMES.of(target));
    // {{text}} in the prompt = single user message (for models trained without a system prompt).
    // Substituted last so placeholders inside the chat text are left alone.
    const messages = instruction.includes("{{text}}") ? [ {
        role: "user",
        content: instruction.split("{{text}}").join(text)
    } ] : [ {
        role: "system",
        content: instruction
    }, {
        role: "user",
        content: text
    } ];
    const isOllama = cfg.aiApi === "ollama";
    const headers = {
        "Content-Type": "application/json"
    };
    if (key) headers.Authorization = "Bearer " + key.trim();
    const res = await fetch(base + (isOllama ? "/api/chat" : "/chat/completions"), {
        method: "POST",
        headers: headers,
        body: JSON.stringify(isOllama ? buildOllamaBody(cfg.aiModel, messages, params, parseKeepAlive(cfg.aiKeepAlive)) : {
            ...openAiThinkingOff(base),
            ...params,
            model: cfg.aiModel,
            messages: messages,
            stream: false
        })
    });
    if (!res.ok) {
        const detail = (await res.text()).slice(0, 200);
        throw new Error("AI HTTP " + res.status + (detail ? ": " + detail : ""));
    }
    const data = await res.json();
    const content = isOllama ? data.message && data.message.content : data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    // Reasoning models may inline their chain of thought.
    const out = (content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    if (!out) throw new Error("AI returned an empty response");
    return {
        text: out,
        src: code || "auto"
    };
}

async function translate(text, target, provider, apiKey, ai) {
    switch (provider) {
      case "google_api":
        return translateGoogleApi(text, target, apiKey);

      case "deepl":
        return translateDeepL(text, target, apiKey);

      case "ai":
        return translateAi(text, target, apiKey, ai);

      case "google_free":
      default:
        return translateGoogleFree(text, target);
    }
}

// Tabs that used the AI provider, kept in session storage because the service worker restarts.
// When the last one closes, a local Ollama model is unloaded.
const AI_TABS_KEY = "aiTabs";

const LOCAL_HOSTS = [ "localhost", "127.0.0.1" ];

async function getAiTabs() {
    const stored = await chrome.storage.session.get({
        [AI_TABS_KEY]: []
    });
    return stored[AI_TABS_KEY];
}

async function markAiTab(tabId) {
    const tabs = await getAiTabs();
    if (!tabs.includes(tabId)) await chrome.storage.session.set({
        [AI_TABS_KEY]: [ ...tabs, tabId ]
    });
}

// Only a local server: a remote Ollama may be shared with other users. Hostname is compared
// exactly, so "localhost.example.com" does not count.
async function unloadLocalOllama() {
    try {
        const cfg = await chrome.storage.sync.get({
            provider: "google_free",
            ...self.TCT_AI_DEFAULTS
        });
        if (cfg.provider !== "ai" || cfg.aiApi !== "ollama" || !cfg.aiModel) return;
        const base = (cfg.aiBaseUrl || self.TCT_AI_BASE_URLS.ollama).replace(/\/+$/, "");
        if (!LOCAL_HOSTS.includes(new URL(base).hostname)) return;
        const res = await fetch(base + "/api/generate", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                model: cfg.aiModel,
                keep_alive: 0
            })
        });
        if (!res.ok) throw new Error("HTTP " + res.status);
    } catch (err) {
        console.warn("[Twitch Chat Translator] could not unload the model:", err);
    }
}

chrome.tabs.onRemoved.addListener(async tabId => {
    const tabs = await getAiTabs();
    if (!tabs.includes(tabId)) return;
    const rest = tabs.filter(id => id !== tabId);
    await chrome.storage.session.set({
        [AI_TABS_KEY]: rest
    });
    if (rest.length === 0) await unloadLocalOllama();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.type !== "translate") return false;
    const target = msg.target || "en";
    const provider = msg.provider || "google_free";
    if (provider === "ai" && sender.tab) markAiTab(sender.tab.id).catch(err => console.warn("[Twitch Chat Translator] could not track tab:", err));
    const apiKey = msg.apiKey || "";
    const ai = msg.ai || {};
    const text = (msg.text || "").trim();
    if (!text) {
        sendResponse({
            ok: true,
            text: "",
            src: ""
        });
        return false;
    }
    // AI output depends on model, prompt and params, so they are part of the key.
    const key = (provider === "ai" ? "ai:" + JSON.stringify(ai) : provider) + "|" + target + "|" + text;
    const cached = cacheGet(key);
    if (cached) {
        sendResponse({
            ok: true,
            text: cached.text,
            src: cached.src,
            cached: true
        });
        return false;
    }
    translate(text, target, provider, apiKey, ai).then(result => {
        cacheSet(key, result);
        sendResponse({
            ok: true,
            text: result.text,
            src: result.src
        });
    }).catch(err => {
        sendResponse({
            ok: false,
            error: String(err && err.message ? err.message : err)
        });
    });
    return true;
});