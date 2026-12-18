#!/usr/bin/env python3
"""Build the extension zip package for publishing to the Chrome Web Store.

Sources in the repository keep their comments; the package gets copies
with the comments removed:
  - JS  — via terser (a full parser, does not break strings/regex literals);
  - CSS — a /* */ stripper that respects string literals;
  - HTML — removes <!-- ... --> (outside <script>/<style>).

Run:      python build.py
Requires: node + npx (terser is installed via `npx --yes terser`).
"""

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))

# Files that go into the package (dev files — README, ICONS.md, build.py, store/,
# docs/, .git — are not included).
JS_FILES = [
    "ai-shared.js",
    "background.js",
    "content.js",
    "i18n.js",
    "popup.js",
]
CSS_FILES = ["content.css", "popup.css"]
HTML_FILES = ["popup.html"]
COPY_FILES = ["manifest.json"]
COPY_DIRS = ["_locales"]
ICON_FILES = ["icons/icon16.png", "icons/icon48.png", "icons/icon128.png"]


def strip_js(src_path, dst_path):
    """Remove comments from JS via terser (no mangling/compression)."""
    cmd = [
        "npx",
        "--yes",
        "terser",
        src_path,
        "--format",
        "beautify=true,comments=false",
        "-o",
        dst_path,
    ]
    subprocess.run(cmd, check=True, shell=(os.name == "nt"))


def strip_css(text):
    """Remove /* */ comments, leaving the contents of '...' and \"...\" strings alone."""
    out = []
    i, n = 0, len(text)
    quote = None
    while i < n:
        c = text[i]
        if quote:
            out.append(c)
            if c == "\\" and i + 1 < n:
                out.append(text[i + 1])
                i += 2
                continue
            if c == quote:
                quote = None
            i += 1
            continue
        if c in "\"'":
            quote = c
            out.append(c)
            i += 1
            continue
        if c == "/" and i + 1 < n and text[i + 1] == "*":
            j = text.find("*/", i + 2)
            i = n if j == -1 else j + 2
            continue
        out.append(c)
        i += 1
    # collapse blank lines left over from the removed comments
    return re.sub(r"\n[ \t]*\n", "\n", "".join(out))


def strip_html(text):
    """Remove HTML comments <!-- ... -->."""
    return re.sub(r"<!--.*?-->", "", text, flags=re.DOTALL)


def main():
    with open(os.path.join(ROOT, "manifest.json"), encoding="utf-8") as fh:
        manifest = json.load(fh)
    version = manifest["version"]
    out_zip = os.path.join(ROOT, f"twitch-chat-translator-v{version}.zip")

    stage = tempfile.mkdtemp(prefix="tct-build-")
    try:
        for f in JS_FILES:
            strip_js(os.path.join(ROOT, f), os.path.join(stage, f))

        for f in CSS_FILES:
            with open(os.path.join(ROOT, f), encoding="utf-8") as src:
                text = src.read()
            with open(os.path.join(stage, f), "w", encoding="utf-8") as dst:
                dst.write(strip_css(text))

        for f in HTML_FILES:
            with open(os.path.join(ROOT, f), encoding="utf-8") as src:
                text = src.read()
            with open(os.path.join(stage, f), "w", encoding="utf-8") as dst:
                dst.write(strip_html(text))

        for f in COPY_FILES + ICON_FILES:
            dst = os.path.join(stage, f)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(os.path.join(ROOT, f), dst)

        for d in COPY_DIRS:
            shutil.copytree(os.path.join(ROOT, d), os.path.join(stage, d))

        if os.path.exists(out_zip):
            os.remove(out_zip)
        with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as z:
            for root, _, files in os.walk(stage):
                for name in files:
                    p = os.path.join(root, name)
                    z.write(p, os.path.relpath(p, stage).replace("\\", "/"))

        print(
            f"Built {os.path.basename(out_zip)} (v{version}, comments stripped)"
        )
        with zipfile.ZipFile(out_zip) as z:
            for n in sorted(z.namelist()):
                print("  ", n)
    finally:
        shutil.rmtree(stage, ignore_errors=True)


if __name__ == "__main__":
    sys.exit(main())
