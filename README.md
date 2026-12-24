# Twitch Chat Translator (with AI model support)

A Chrome extension (Manifest V3) that translates Twitch chat messages **in real time**.
The message text is replaced with its translation.

This is a fork of [netkot/twitch_chat_translator](https://github.com/netkot/twitch_chat_translator)
(Chrome Web Store ID `hnejllgdfedlakjhhpobachhgagfbggh`). It adds an **AI model** translation
service: Ollama or any OpenAI-compatible API.

## Features

- Translates new chat messages on the fly using a `MutationObserver`, including messages in the
  thread panel.
- Translated messages start with the extension icon, and hovering over one shows the original
  text in a tooltip.
- **Chat language auto-detection** from incoming messages (Google and DeepL only); the detected
  language is shown in the popup.
- **Outgoing message translation**:
  - **Ctrl + Enter** in the input box translates the text in place without sending it, so you
    can review it and send it yourself (the reliable mode).
  - The "Auto-translate my messages on Enter" toggle translates and sends in one step.
  - **Alt + Enter** sends the message exactly as typed, without translating it.
  - "My message language": "Auto (chat language)" or an explicit language.
  - If a translation fails, the message is not sent and stays in the box with a red outline.
- Four translation services:
  - **Google (no key)**: free unofficial endpoint, the default.
  - **Google Cloud Translation**: official API (key required).
  - **DeepL**: API (key required; free keys end in `:fx`).
  - **AI model**: Ollama or OpenAI-compatible API (see below).
- Choice of target language.
- **Localized interface** in 12 languages (en, ru, uk, es, de, fr, pt, pl, tr, zh, ja, ko;
  English is the fallback). The interface language follows the browser by default and can be
  changed in the popup. The AI settings are currently in English only.
- **Localized store name and description** (`_locales/` + `chrome.i18n`) in the same 12 languages.
- Translation cache (LRU): repeated messages are not translated again. For AI translation the
  cache key includes the model, prompt and parameters.
- Limited parallel requests, and correct behavior when switching channels (SPA).
- **7TV and FrankerFaceZ compatibility**: works with native Twitch chat, the 7TV "new chat" and
  chat renderers without a message body wrapper. Only text is replaced; emotes, mentions and
  links stay untouched.

## Install (developer mode)

1. Open `chrome://extensions`.
2. Turn on **Developer mode** in the top right corner.
3. Click **Load unpacked**.
4. Pick this folder.
5. Open any channel on `https://www.twitch.tv/`. Chat messages start being translated. Settings
   are in the popup that opens when you click the extension icon.

After changing the code, click the reload button on the extension card and reload the Twitch tab.

## Settings (popup)

- **Interface language**: "Auto (browser)" or an explicit choice from 12 languages.
- **Enable translation**: global toggle.
- **Translate to**: target language.
- **Don't translate these users**: usernames separated by commas, spaces or new lines. Their chat
  messages stay as written. Applies to messages that arrive after the change.
- **Disable translation on these channels**: channel names (as in the URL), separated the same
  way. On those channels nothing is translated, neither chat nor your own messages. On VOD pages
  (`/videos/…`) the channel is read from the header below the player.
- **Use channel list as allowlist**: reverses the list above, so translation works only on the
  listed channels. With an empty list nothing is translated.
- **Service**: choice of provider. For Google Cloud, DeepL and AI a field for the API key appears
  (stored in `chrome.storage.sync`).

## AI model setup

Pick **Service → AI model**, then set:

- **API**: `Ollama` (`/api/chat`) or `OpenAI-compatible` (`/chat/completions`).
- **Base URL**: empty = `http://localhost:11434` (Ollama) or `https://api.openai.com/v1`.
  Chrome asks for access to non-localhost hosts when you change this field.
- **Keep model loaded** (Ollama only, default `1h`): sent as `keep_alive`, overriding the
  server default of 5 minutes. Accepts `30m`, `24h`, seconds, `-1` (never unload); empty = server default.
  A `keep_alive` in the parameters JSON takes precedence.
  When the last tab that used the AI provider closes, a model on a local Ollama (`localhost` or
  `127.0.0.1`) is unloaded right away (`keep_alive: 0`). Remote servers are never touched.
- **Model**, optional **API key** (sent as `Authorization: Bearer`).
- **Translation language**: the existing "Translate to" selector; the prompt
  placeholder `{{target}}` becomes its English name (e.g. `Polish`).
  `{{source}}` becomes the language Chrome detects in the message (e.g. `German`), or
  `a foreign language` when detection is unreliable (short lines, emotes). With `{{source}}` in
  the prompt, a message detected as already being in the target language is shown unchanged,
  without calling the model. Small models often fail to translate when they are not told the source.
- **Prompt**: editable. By default it is sent as the system message and the chat text as the
  user message. If it contains `{{text}}`, the whole prompt is sent as one user message with the
  chat text substituted in and no system message, which is what models like Hy-MT3 expect, e.g.
  `Translate the following text into {{target}}. Note that you should only output the translated result without any additional explanation:{{text}}`
- **Parameters (JSON)**, e.g.
  `{"temperature":0.7,"top_p":0.6,"top_k":20,"repetition_penalty":1.05,"max_tokens":4096}`.
  OpenAI mode sends them as top-level body fields. Ollama mode puts them in
  `options`, renaming `max_tokens`→`num_predict` and `repetition_penalty`→`repeat_penalty`;
  `think`, `keep_alive`, `format` stay top-level.

Thinking is disabled by default: Ollama requests send `"think": false`, other
OpenAI-compatible servers get `"chat_template_kwargs": {"enable_thinking": false}`
(not sent to `api.openai.com`, which rejects unknown fields). Put `think` or
`chat_template_kwargs` in the parameters JSON to override.

Use **Test connection** to check the setup.

AI replies carry no detected source language, so "Auto (chat language)" for outgoing messages
falls back to English. Choose an explicit language for **My message language**.

### Ollama note

Ollama rejects browser-extension origins by default (HTTP 403). Start it with:

    OLLAMA_ORIGINS="chrome-extension://*" ollama serve

To allow only this extension, use its ID from `chrome://extensions` instead of `*`:
`OLLAMA_ORIGINS="chrome-extension://<extension-id>"`.

## Structure

| File                | Purpose                                                                 |
| ------------------- | ----------------------------------------------------------------------- |
| `manifest.json`     | MV3 manifest, permissions, script registration.                         |
| `background.js`     | Service worker: translation API requests and the LRU cache.             |
| `ai-shared.js`      | AI defaults and params parser, shared by background, content and popup. |
| `content.js`        | Watches the chat and replaces message text.                             |
| `content.css`       | Styles for the icon and tooltip on translated messages.                 |
| `popup.html/js/css` | Settings window.                                                        |
| `i18n.js`           | Interface localization dictionary (12 languages) and helpers.           |
| `_locales/`         | Localized store name and description (`chrome.i18n`).                   |
| `icons/`            | 16/48/128 px icons.                                                     |

## Notes

- The free Google endpoint has no guarantees and may rate-limit very active chats. For
  stability use a DeepL or Google Cloud key.
- The Twitch, 7TV and FrankerFaceZ DOM selectors change from time to time. If translation stops
  working, update the selectors in `content.js` (`MESSAGE_SELECTOR`, `BODY_SELECTOR`,
  `TEXT_FRAGMENT_SELECTOR`, `CONTAINER_SELECTORS`). Current 7TV classes:
  `.seventv-chat-list`, `.seventv-user-message`, `.seventv-chat-message-body`, `.text-token`.
