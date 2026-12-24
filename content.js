if (window.__TCT_INJECTED__) {} else {
    window.__TCT_INJECTED__ = true;
    init();
}

function init() {
    "use strict";
    const DEFAULTS = {
        enabled: true,
        target: "en",
        provider: "google_free",
        apiKey: "",
        skipShort: true,
        translateOutgoing: true,
        debugLog: false,
        outgoingTarget: "auto",
        blockedUsers: "",
        channelList: "",
        channelAllowlist: false,
        ...self.TCT_AI_DEFAULTS
    };
    let settings = {
        ...DEFAULTS
    };
    const PROCESSED = "data-tct-done";
    const MESSAGE_SELECTOR = [ ".chat-line__message", ".vod-message", ".user-notice-line", ".seventv-user-message", ".seventv-message" ].join(",");
    const BODY_SELECTOR = [ '[data-a-target="chat-line-message-body"]', ".seventv-chat-message-body" ].join(",");
    const TEXT_FRAGMENT_SELECTOR = [ ".text-fragment", '[data-a-target="chat-message-text"]', ".text-token" ].join(",");
    const CONTAINER_SELECTORS = [ ".seventv-chat-list", ".chat-scrollable-area__message-container", '[data-a-target="chat-scroller"]', '[role="log"]' ];
    const MAX_CONCURRENT = 4;
    let active = 0;
    const queue = [];
    function enqueue(job) {
        queue.push(job);
        pump();
    }
    function pump() {
        while (active < MAX_CONCURRENT && queue.length) {
            const job = queue.shift();
            active++;
            job().finally(() => {
                active--;
                pump();
            });
        }
    }
    function requestTranslation(text, target) {
        return new Promise(resolve => {
            chrome.runtime.sendMessage({
                type: "translate",
                text: text,
                target: target || settings.target,
                provider: settings.provider,
                apiKey: settings.apiKey,
                ai: {
                    aiApi: settings.aiApi,
                    aiBaseUrl: settings.aiBaseUrl,
                    aiModel: settings.aiModel,
                    aiKeepAlive: settings.aiKeepAlive,
                    aiPrompt: settings.aiPrompt,
                    aiParams: settings.aiParams
                }
            }, resp => {
                if (chrome.runtime.lastError) {
                    resolve({
                        ok: false,
                        error: chrome.runtime.lastError.message
                    });
                } else {
                    resolve(resp || {
                        ok: false,
                        error: "no response"
                    });
                }
            });
        });
    }
    const langCounts = new Map;
    let chatLang = null;
    function recordLang(src) {
        if (!src || src === "auto") return;
        src = String(src).toLowerCase().split("-")[0];
        langCounts.set(src, (langCounts.get(src) || 0) + 1);
        let best = chatLang;
        let bestN = -1;
        for (const [lang, n] of langCounts) {
            if (n > bestN) {
                bestN = n;
                best = lang;
            }
        }
        if (best !== chatLang) {
            chatLang = best;
            try {
                chrome.storage.local.set({
                    detectedLang: chatLang
                });
            } catch (e) {}
        }
    }
    function resetLangDetection() {
        langCounts.clear();
        chatLang = null;
        try {
            chrome.storage.local.set({
                detectedLang: ""
            });
        } catch (e) {}
    }
    function debug(...args) {
        if (settings.debugLog) console.debug("[Twitch Chat Translator]", ...args);
    }
    const AUTHOR_SELECTOR = [ '[data-a-target="chat-message-username"]', ".chat-author__display-name", ".seventv-chat-user-username" ].join(",");
    let blockedUsers = new Set;
    let channelList = new Set;
    // Entries are separated by commas, spaces or newlines; a leading "@" is ignored.
    function parseNameList(raw) {
        return new Set(String(raw || "").toLowerCase().split(/[\s,]+/).map(name => name.replace(/^@/, "")).filter(Boolean));
    }
    // Checks both the login (data-a-user, or data-user with FrankerFaceZ) and the display name, which differ for localized names.
    function isBlocked(msgEl) {
        if (!blockedUsers.size) return false;
        const line = msgEl.closest(MESSAGE_SELECTOR) || msgEl;
        const author = line.querySelector(AUTHOR_SELECTOR);
        const names = [ line.getAttribute("data-a-user"), line.getAttribute("data-user"), author && author.getAttribute("data-a-user"), author && author.textContent ];
        return names.some(name => name && blockedUsers.has(name.trim().replace(/^@/, "").toLowerCase()));
    }
    // The channel comes from the URL: /name, /popout/name/chat, /popout/moderator/name, /moderator/name, /embed/name/chat.
    // VOD pages (/videos/123) don't carry it, so it is read from the channel link in the header below the player.
    function currentChannel() {
        const parts = location.pathname.toLowerCase().split("/").filter(Boolean);
        while ([ "popout", "moderator", "embed" ].includes(parts[0])) parts.shift();
        if (parts[0] !== "videos") return parts[0] || "";
        const link = document.querySelector(".channel-info-content .metadata-layout__support a[href]");
        return link ? new URL(link.href).pathname.split("/")[1].toLowerCase() : "";
    }
    // Evaluated on every use: Twitch switches channels without reloading the page.
    function isTranslationActive() {
        if (!settings.enabled) return false;
        const channel = currentChannel();
        // As an allowlist, an empty list or a not yet known channel means no translation.
        if (settings.channelAllowlist) return channelList.has(channel);
        if (!channelList.size) return true;
        // A VOD header can render after its chat: wait until the channel is known. The periodic scan picks the messages up.
        if (!channel && location.pathname.startsWith("/videos/")) return false;
        return !channelList.has(channel);
    }
    function processMessage(msgEl) {
        if (!msgEl || msgEl.nodeType !== 1) return;
        // Some chat renderers (e.g. FrankerFaceZ) have no body wrapper; use the message itself.
        const body = msgEl.matches && msgEl.matches(BODY_SELECTOR) && msgEl || msgEl.querySelector(BODY_SELECTOR) || msgEl;
        if (body.getAttribute(PROCESSED)) return;
        body.setAttribute(PROCESSED, "1");
        if (isBlocked(msgEl)) return debug("skipped: blocked user", body.textContent.trim().slice(0, 80));
        const textEls = Array.from(body.querySelectorAll(TEXT_FRAGMENT_SELECTOR));
        let targets = textEls;
        if (targets.length === 0) {
            if (body.children.length === 0 && body.textContent.trim()) {
                targets = [ body ];
            } else {
                debug("skipped: no text element matched", body.textContent.trim().slice(0, 80));
                return;
            }
        }
        const original = targets.map(el => el.textContent).join("").trim();
        if (!original) return debug("skipped: empty text");
        if (settings.skipShort && original.length < 2) return debug("skipped: too short", original);
        if (!/\p{L}/u.test(original)) return debug("skipped: no letters", original);
        debug("queued:", original);
        enqueue(() => requestTranslation(original).then(resp => {
            if (!resp || !resp.ok) {
                console.warn("[Twitch Chat Translator] translation failed:", resp && resp.error);
                return;
            }
            recordLang(resp.src);
            if (!resp.text) return debug("skipped: empty response", original);
            const translated = resp.text;
            if (translated.trim() === original.trim()) return debug("skipped: unchanged", original, "src:", resp.src);
            targets[0].textContent = translated;
            for (let i = 1; i < targets.length; i++) targets[i].textContent = "";
            targets[0].dataset.tctOriginal = original;
            targets[0].before(createMarker(original));
        }));
    }
    function createMarker(original) {
        const img = document.createElement("img");
        img.className = "tct-marker";
        img.dataset.tctOriginal = original;
        img.src = chrome.runtime.getURL("icons/icon16.png");
        img.alt = "";
        return img;
    }
    // Own tooltip: the native title tooltip has a fixed ~1s delay.
    const tooltip = document.createElement("div");
    tooltip.className = "tct-tooltip";
    document.addEventListener("mouseover", e => {
        const el = e.target.closest && e.target.closest("[data-tct-original]");
        if (!el) {
            tooltip.remove();
            return;
        }
        tooltip.textContent = el.dataset.tctOriginal;
        document.body.appendChild(tooltip);
        const r = el.getBoundingClientRect();
        const above = r.top - tooltip.offsetHeight - 4;
        tooltip.style.left = Math.max(4, Math.min(r.left, window.innerWidth - tooltip.offsetWidth - 4)) + "px";
        tooltip.style.top = (above >= 4 ? above : r.bottom + 4) + "px";
    });
    function scan(root) {
        if (!isTranslationActive() || !root || !root.querySelectorAll) return;
        root.querySelectorAll(MESSAGE_SELECTOR).forEach(processMessage);
    }
    let observer = null;
    let attachedContainer = null;
    function findContainer() {
        for (const sel of CONTAINER_SELECTORS) {
            const el = document.querySelector(sel);
            if (el) return el;
        }
        return null;
    }
    function attach() {
        const container = findContainer();
        if (attachedContainer && attachedContainer.isConnected && (!container || container === attachedContainer)) {
            return;
        }
        if (!container) return;
        if (observer) observer.disconnect();
        attachedContainer = container;
        resetLangDetection();
        observer = new MutationObserver(mutations => {
            if (!isTranslationActive()) return;
            for (const m of mutations) {
                m.addedNodes.forEach(node => {
                    if (node.nodeType !== 1) return;
                    if (node.matches && node.matches(MESSAGE_SELECTOR)) {
                        processMessage(node);
                    }
                    scan(node);
                });
            }
        });
        observer.observe(container, {
            childList: true,
            subtree: true
        });
        scan(container);
    }
    setInterval(() => {
        attach();
        // Whole document, not just the chat container: the thread panel lives outside it.
        scan(document);
    }, 1500);
    attach();
    const INPUT_SELECTOR = [ '[data-a-target="chat-input"]', ".chat-wysiwyg-input__editor", 'div[data-slate-editor="true"]', ".chat-input textarea", ".seventv-chat-input" ].join(",");
    const SEND_BUTTON_SELECTOR = '[data-a-target="chat-send-button"]';
    let programmaticSend = false;
    function resolveEditable(el) {
        if (!el) return null;
        if (el.tagName === "TEXTAREA" || el.isContentEditable) return el;
        return el.querySelector('textarea, [contenteditable="true"]') || el;
    }
    function findEditableFrom(target) {
        const box = target && target.closest && target.closest(INPUT_SELECTOR);
        return resolveEditable(box || target);
    }
    function readInput(input) {
        return (input.tagName === "TEXTAREA" ? input.value : input.textContent) || "";
    }
    function selectAll(input) {
        input.focus();
        const sel = window.getSelection();
        sel.removeAllRanges();
        const range = document.createRange();
        range.selectNodeContents(input);
        sel.addRange(range);
    }
    function pasteText(input, text) {
        try {
            const dt = new DataTransfer;
            dt.setData("text/plain", text);
            const ev = new ClipboardEvent("paste", {
                clipboardData: dt,
                bubbles: true,
                cancelable: true
            });
            const notCancelled = input.dispatchEvent(ev);
            return !notCancelled;
        } catch (e) {
            return false;
        }
    }
    function insertReplacing(input, text) {
        if (pasteText(input, text)) return;
        if (document.execCommand("insertText", false, text)) return;
        input.textContent = text;
        input.dispatchEvent(new InputEvent("input", {
            bubbles: true,
            data: text
        }));
    }
    function setInputText(input, text) {
        input.focus();
        if (input.tagName === "TEXTAREA") {
            const desc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value");
            if (desc && desc.set) desc.set.call(input, text); else input.value = text;
            input.dispatchEvent(new Event("input", {
                bubbles: true
            }));
            return Promise.resolve();
        }
        selectAll(input);
        return new Promise(resolve => {
            setTimeout(() => {
                insertReplacing(input, text);
                resolve();
            }, 40);
        });
    }
    function outgoingTarget() {
        const t = settings.outgoingTarget || "auto";
        if (t !== "auto") return t;
        return chatLang || "en";
    }
    function sendMessage(input) {
        const btn = document.querySelector(SEND_BUTTON_SELECTOR);
        if (btn && !btn.disabled) {
            btn.click();
            return;
        }
        programmaticSend = true;
        const opt = {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true
        };
        input.dispatchEvent(new KeyboardEvent("keydown", opt));
        input.dispatchEvent(new KeyboardEvent("keyup", opt));
        setTimeout(() => programmaticSend = false, 50);
    }
    function translateInput(input, send) {
        const target = outgoingTarget();
        if (!target) return false;
        const text = readInput(input).trim();
        if (!text || text.startsWith("/") || !/\p{L}/u.test(text)) return false;
        requestTranslation(text, target).then(resp => {
            if (!resp || !resp.ok || !resp.text) {
                // Never send an untranslated message: leave the text in the box and flag the failure.
                console.warn("[Twitch Chat Translator] outgoing translation failed, message not sent:", resp && resp.error);
                flagFailure(input);
                return;
            }
            setInputText(input, resp.text).then(() => {
                if (send) setTimeout(() => sendMessage(input), 120);
            });
        });
        return true;
    }
    function flagFailure(input) {
        input.style.outline = "2px solid #ff4d4d";
        setTimeout(() => input.style.outline = "", 2000);
    }
    document.addEventListener("keydown", e => {
        if (programmaticSend) return;
        if (!isTranslationActive()) return;
        // Alt+Enter: send the text as typed, without translating.
        if (e.key === "Enter" && e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && !e.isComposing) {
            const raw = findEditableFrom(e.target);
            if (raw && readInput(raw).trim()) {
                e.preventDefault();
                e.stopImmediatePropagation();
                sendMessage(raw);
            }
            return;
        }
        if (e.key !== "Enter" || e.shiftKey || e.altKey || e.metaKey || e.isComposing) {
            return;
        }
        const input = findEditableFrom(e.target);
        if (!input) return;
        if (e.ctrlKey) {
            if (translateInput(input, false)) {
                e.preventDefault();
                e.stopImmediatePropagation();
            }
            return;
        }
        if (!settings.translateOutgoing) return;
        if (translateInput(input, true)) {
            e.preventDefault();
            e.stopImmediatePropagation();
        }
    }, true);
    chrome.storage.sync.get(DEFAULTS, stored => {
        settings = {
            ...DEFAULTS,
            ...stored
        };
        blockedUsers = parseNameList(settings.blockedUsers);
        channelList = parseNameList(settings.channelList);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== "sync") return;
        for (const k in changes) {
            settings[k] = changes[k].newValue;
        }
        blockedUsers = parseNameList(settings.blockedUsers);
        channelList = parseNameList(settings.channelList);
    });
}