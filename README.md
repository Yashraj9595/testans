# HTML Key Saver (A + S)

Browser extension that captures the current webpage's full HTML in the background when you press **`A` + `S`** at the same time, and saves it as a `.txt` file inside this extension folder (`d:\test extetion\html-key-saver`).

## Where files are saved
- **`saved_html.txt`** — Always updated with the latest captured HTML.
- **`captures/<timestamp>_<domain>.txt`** — Keeps a timestamped `.txt` copy of every capture.

## Setup (One-time)
1. Open `chrome://extensions` (or `edge://extensions`) in your browser.
2. Turn on **Developer mode** (top-right).
3. Click **Load unpacked** and select `d:\test extetion\html-key-saver`.
4. (Already done if set up for you, otherwise run `pwsh -File "d:\test extetion\html-key-saver\setup_native_host.ps1"` — no Extension ID copying needed!)

## Usage
- On any webpage (outside of text inputs/textareas), press **`Z` + `S`** at the same time to save its content to the server.
- Press **`Z` + `V`** at the same time to fetch the latest saved Response from MongoDB and insert it into the focused field/editor (or display it near your cursor on MCQ pages).
- Press **`Z` + `A`** at the same time to send the current page + detected programming language directly to **DeepSeek API** using your configured System Prompt (`Auto`, `MCQ Only`, or `Coding Only`), and automatically insert the raw code or display the MCQ answer near your cursor.
- Press **`Z` + `M`** at the same time to toggle **AI Mode** (`Z + A`) ON/OFF.
- **Capture Modes** (selectable in the popup, defaults to **Smart Text**):
  - **Smart Text (Main & Questions)** *(default)* — Automatically detects `<main>`, `[role="main"]`, `<article>`, or main content containers (falling back to full `<body>` if needed so nothing is lost), traverses Shadow DOM and same-origin iframes, strips `<script>`/`<style>`/`<svg>` noise, and saves clean readable headings, paragraphs, questions, options (`[ ]`/`[x]`), lists, and tables.
  - **Clean HTML (Main Tags Only)** — Saves sanitized semantic HTML without scripts, styles, SVGs, or noisy attributes.
  - **Full Raw HTML** — Saves the full `documentElement.outerHTML`.
- Press **`Z` + `P`** at the same time to open the extension popup.
- Inside the popup, you can turn **Icon Click Popup** off so clicking the extension icon does not open the popup (you can still open it anytime with **`Z` + `P`**).
