// Shared by background (importScripts), content script and popup.
self.TCT_AI_DEFAULTS = {
    aiApi: "ollama",
    aiBaseUrl: "",
    aiModel: "",
    aiKeepAlive: "1h",
    aiPrompt: "You are a translation engine for Twitch chat. Translate the user's message into {{target}}. " + "Keep emotes, usernames, hashtags, slang and tone. If the message is already in {{target}}, return it unchanged. " + "Output only the translation, with no explanations or quotes.",
    aiParams: '{"temperature":0.7,"top_p":0.6,"top_k":20,"repetition_penalty":1.05,"max_tokens":4096}'
};

self.TCT_AI_BASE_URLS = {
    ollama: "http://localhost:11434",
    openai: "https://api.openai.com/v1"
};

// Returns the params object, or throws Error with a user-readable message.
self.TCT_parseAiParams = function(raw) {
    if (!raw || !raw.trim()) return {};
    let params;
    try {
        params = JSON.parse(raw);
    } catch (e) {
        throw new Error("AI params: invalid JSON (" + e.message + ")");
    }
    if (!params || typeof params !== "object" || Array.isArray(params)) {
        throw new Error("AI params: must be a JSON object");
    }
    return params;
};
