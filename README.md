# Twitch Chat Translator (with AI model support)

Fork of the Chrome Web Store extension `hnejllgdfedlakjhhpobachhgagfbggh`.
Adds an **AI model** translation service: Ollama or any OpenAI-compatible API.

## Install

`chrome://extensions` → Developer mode → Load unpacked → pick this folder.

## AI model setup

Pick **Service → AI model**, then set:

- **API**: `Ollama` (`/api/chat`) or `OpenAI-compatible` (`/chat/completions`).
- **Base URL**: empty = `http://localhost:11434` (Ollama) or `https://api.openai.com/v1`.
  Chrome asks for access to non-localhost hosts when you change this field.
- **Keep model loaded** (Ollama only, default `1h`): sent as `keep_alive`, overriding the
  server default of 5 minutes. Accepts `30m`, `24h`, seconds, `-1` (never unload); empty = server default.
  A `keep_alive` in the parameters JSON takes precedence.
- **Model**, optional **API key** (sent as `Authorization: Bearer`).
- **Translation language**: the existing "Translate to" selector; the prompt
  placeholder `{{target}}` becomes its English name (e.g. `Polish`).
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

## Ollama note

Ollama rejects browser-extension origins by default (HTTP 403). Start it with:

    OLLAMA_ORIGINS="chrome-extension://*" ollama serve
