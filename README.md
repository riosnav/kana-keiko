# Kana Keiko — ひらがな・カタカナ稽古

**Live Demo:** https://riosnav.github.io/kana-keiko/

A lightweight, zero-dependency web application for learning Japanese **Hiragana** and **Katakana** (all 208 characters: Gojūon, Dakuten/Handakuten, and Yōon).

Runs anywhere — open `index.html` directly from your computer, run it in a local desktop window with Python, host it statically on GitHub Pages, or self-host it on a NAS (such as Synology Web Station) for automatic cross-device progress sync across **iPhone, iPad (with Apple Pencil), and desktop**.

---

## Features

- **Hiragana, Katakana, and Mixed mode**: Switch syllabaries at any time with independent character selection and mastery tracking for each.
- **6 interactive study modes**:
  1. **Romaji Table**: Shows a kana character and lets you pick the matching phoneme from the full structured Gojūon/Dakuten/Yōon table (or type it directly).
  2. **Kana Table**: Reverse recognition — choose between the full Kana table, **4 choices (`1`–`4`)**, or **10 choices (`0`–`9`)** once at least 10 characters are enabled.
  3. **Typing**: Fast single-character keyboard drill plus **1,194 real Japanese words** (706 Hiragana + 488 Katakana with long vowel `ー` support) dynamically filtered by your enabled characters and selectable difficulty by word length (`All`, `Easy · 1–2`, `Medium · 3`, `Hard · 4+`), with optional auto-advance.
  4. **Listen**: Audio-only recognition with normal and slow (`0.72×`) playback.
  5. **Draw (Handwriting Canvas)**: Smooth ink calligraphy canvas with optional trace guide, velocity-sensitive brush for mouse/finger, **real Apple Pencil pressure sensitivity**, and a **Pencil-only (palm rejection)** toggle for iPad.
  6. **Explore**: Interactive master chart with per-character mastery heatmap, Gothic (Sans) vs. Mincho (Serif) comparison, Hiragana ↔ Katakana twin jump, mnemonics, and example words.
- **Flexible subset selector & smart review**: Enable/disable full rows or individual characters, use quick presets (Vowels, Beginner, Intermediate, Look-alike pairs like `シ/ツ` & `ソ/ン` or `ぬ/め` & `る/ろ`, or *My tricky ones*), and prioritize characters you miss most.
- **Native Japanese MP3 audio**: Includes all **104 native Japanese recordings** played via HTML5 `<audio>` (works offline and on iOS/iPadOS even with the silent switch enabled).
- **Bilingual interface (`EN` / `ES`)**: Auto-detects browser language and toggles instantly between **English** and **Spanish**, including localized UI, tailored mnemonics, pronunciation tips, and word translations.
- **Progress backup & optional server sync**: Works out of the box with `localStorage` + **Export / Import JSON**, and automatically syncs across devices when hosted with `api.php`.
- **PWA ready**: Installable to iOS/iPadOS Home Screen (*Share → Add to Home Screen*) or desktop browsers as a standalone fullscreen app.

---

## Quick Start (No Web Server Required)

### Option 1 — Double-click `index.html` (Zero requirements)
1. Download or clone this repository.
2. Double-click **`index.html`** in Windows, Linux, or macOS.
3. Everything works immediately via `file://` — all 104 native MP3 clips, all 6 modes, and browser `localStorage` persistence (use **Selection → Export JSON / Import JSON** to back up or transfer progress).

### Option 2 — Local Desktop App Window (`launcher.py`)
Requires Python 3 (zero third-party packages; uses standard library only). Works on **Linux, macOS, and Windows**:

```bash
python3 launcher.py
```

This starts a local loopback server on `127.0.0.1`, persists progress automatically to `data/kana_progress.json`, and opens Kana Keiko in a chromeless Chromium/Edge/Chrome app window (falling back to your default browser).

Useful flags:
- `python3 launcher.py --no-browser` — run the local server and print the URL without opening a browser.
- `python3 launcher.py --selftest` — run a quick automated health check and exit.

---

## Deployment

### Option A — Static Hosting (GitHub Pages / Netlify / Cloudflare Pages)
Kana Keiko requires **no build step**. Simply publish the repository root (for example, enable **GitHub Pages** on your `main` branch):
- `api.php` is automatically skipped on static hosts.
- Each visitor's progress is stored privately in their browser's `localStorage`, with JSON Export/Import built in.

### Option B — Self-Hosting with Cross-Device Sync (Example: Synology Web Station)
If you want automatic progress synchronization between your **iPhone, iPad, and PC** over your local network or VPN, host the folder on any PHP 7.4+ / 8.x web server. Here are the exact steps for **Synology DSM 7.2 / Web Station 4.x**:

1. **Install backend packages** in Synology **Package Center**:
   - **Web Station**
   - **PHP 8.x** (e.g. PHP 8.4 or 8.2)
   - **Apache HTTP Server 2.4** *(recommended over Nginx because Apache automatically enforces `data/.htaccess` to block direct HTTP access to `kana_progress.json`)*
2. **Copy the files** into your Synology `web` shared folder, e.g.:
   `/volume1/web/kanakeiko/`
   *(Keep the app inside `/web`, not `/homes`, as Synology blocks `/homes` in PHP `open_basedir`.)*
3. **Grant write permissions on `data/`**:
   - Open **DSM → File Station** → right-click `/web/kanakeiko/data` → **Properties → Permissions**.
   - Grant **Read & Write** permission to the internal system user/group **`http`** (applied to the folder and sub-items).
4. **Create a PHP profile**:
   - Open **Web Station → Script Language Settings → PHP → Create** and create a custom profile using **PHP 8.x**.
5. **Configure the Web Service**:
   - **Quick option (Default Service)**: Go to **Web Station → Web Service → Default Service → Edit**, select **Apache HTTP Server 2.4** and your **PHP 8.x** profile, and save. Access the app at `https://<your-nas-ip>/kanakeiko/`.
   - **Dedicated portal option**: Go to **Web Station → Web Service → Create → Native script language website** *(do not choose "Static website", as it will not run `api.php`)*, point the document root to `/web/kanakeiko`, assign Apache 2.4 + your PHP profile, and expose it under **Web Portal** (port-based or name-based).
6. **Verify sync**: Open the URL in your browser. If you see the green **`☁️ Server`** badge in the stats bar, multi-device sync via `api.php` is active.
7. **Install on iPhone / iPad**: Open the URL in **Safari**, tap **Share → Add to Home Screen** for a fullscreen app experience. In **Draw** mode on iPad, toggle **✏️ Pencil** for Apple Pencil palm rejection.

> **Security Note for `api.php`**: `api.php` is intentionally lightweight and stores a single shared `data/kana_progress.json` file **without authentication**. Do **not** expose `api.php` to the public Internet without placing it behind a VPN or authentication layer (such as HTTP Basic Auth or a reverse proxy login), otherwise anyone could read or overwrite your progress file. If you want to host Kana Keiko publicly for multiple visitors, simply delete `api.php` (or use static hosting like GitHub Pages).

---

## Japanese Word Audio (TTS Setup)

- **Single characters** always use the **104 bundled native MP3 clips** in `audio/` (they work 100% offline and even on iOS with Silent Mode enabled).
- **Full Japanese words** (*Typing → Real words* and *Explore* example words) default to your browser/OS Japanese Text-to-Speech (`ja-JP`) voice for natural word intonation. If no `ja-JP` voice is installed or `speechSynthesis` throws an error / fails to start, Kana Keiko automatically falls back to stitching the bundled native MP3 syllables together.
- **Manual MP3 override (per device)**: In the top bar (or inside **⚙️** on mobile), the **`Voice: ...`** selector always includes **`Voice: MP3 (syllables)`** as a manual option saved locally per device. Leave it on your system TTS voice by default, and switch to **`Voice: MP3 (syllables)`** only if you cannot hear TTS (for example, while practicing on iPhone/iPad in Silent Mode without headphones).

For the most natural word pronunciation, enable a Japanese TTS voice on your device:

### Windows 11 / 10
- **Windows 11**: Open **Settings → Time & language → Language & region → Add a language**, search for **Japanese (日本語)**, and make sure **Text-to-speech** is checked *(you do not need to set Japanese as your display language)*.
- **Windows 10**: Open **Settings → Time & language → Speech → Manage voices → Add voices** and install **Japanese** (*Microsoft Haruka / Ayumi / Ichiro*).
- **Browser note**: **Microsoft Edge** includes online neural Japanese voices (*Microsoft Nanami / Keita*) out of the box when connected to the Internet. **Chrome, Brave, and Firefox** rely on the Windows Japanese speech pack installed above.
- **Restart your browser completely** after installation so it detects the new voice.

### macOS
- Open **System Settings → Accessibility → Spoken Content → System Voice → Manage Voices…**, search for **Japanese**, and download **Kyoko (Enhanced)** or **Hattori**. Restart your browser afterwards.

### iOS / iPadOS
- Open **Settings → Accessibility → Spoken Content** *(or **Read & Speak** on newer iOS versions)* **→ Voices → Japanese** and download **Kyoko (Enhanced)** or **Hattori** for clearer pronunciation than the compact default voice.

> **iOS Silent Mode Note**: Due to a WebKit limitation on iOS/iPadOS, Safari and Home Screen PWAs mute `window.speechSynthesis` whenever **Silent Mode** (the physical ring/silent switch or Action Button silent state) is enabled — even though single-character MP3s still play. **The automatic MP3 fallback cannot trigger for iOS Silent Mode**, because Safari still fires normal speech `onstart`/`onend` events while muting the speaker output and does not expose the silent switch state to web apps. To hear words on iPhone/iPad, either:
> - **Turn off Silent Mode** (you can enable **Do Not Disturb** or a **Focus** mode to keep calls/notifications silent while hearing Kyoko),
> - **Use headphones/AirPods** (TTS plays through headphones even in Silent Mode), or
> - Switch the **`Voice: ...`** selector in **⚙️** to **`Voice: MP3 (syllables)`** (saved locally on that device so it does not affect your desktop TTS).

### Android
- Open **Settings → System → Languages & input → Text-to-speech output** (or search *Text-to-speech* in Settings), choose **Speech Recognition & Synthesis from Google**, open its settings gear → **Install voice data**, and download **Japanese**.

### Linux
- Most distributions do not ship a Japanese TTS voice by default. **Chrome** may provide the online *Google 日本語* voice when connected; offline browsers rely on `speech-dispatcher` with a Japanese-capable synthesizer. Without a `ja-JP` voice installed, Kana Keiko will automatically use its bundled MP3 fallback.

**How to verify**: Open the **`Voice: ...`** selector in the top bar (or inside **⚙️** on mobile). When your browser detects a Japanese system voice, it appears automatically (e.g., `Voice: Haruka`, `Voice: Nanami`, or `Voice: Kyoko`); otherwise only `Voice: MP3 (syllables)` is listed.

---

## Project Structure

```text
kana-keiko/
├── index.html          # Main HTML shell (classic scripts for file:// compatibility)
├── manifest.json       # PWA manifest
├── api.php             # Optional PHP 7.4–8.4 state sync endpoint for private self-hosting
├── launcher.py         # Optional 0-dependency Python 3 local desktop launcher
├── css/
│   └── styles.css      # Light/Dark themes, responsive iPhone/iPad/Desktop layout
├── js/
│   ├── i18n.js         # UI translations (EN / ES — easy to extend with new languages!)
│   ├── data.js         # 104 Hiragana + 104 Katakana + 1,194 real words (EN / ES)
│   └── app.js          # Modes, adaptive review, MP3 audio, Apple Pencil canvas, sync & JSON I/O
├── data/
│   ├── .htaccess       # Denies direct web access to progress files on Apache
│   └── .gitkeep
├── audio/
│   ├── CREDITS.txt     # CC BY 4.0 attribution for native kana MP3s
│   └── *.mp3           # 104 native Japanese pronunciation clips
└── LICENSE             # GNU General Public License v3.0
```

### Contributing New Languages
Adding a new language requires zero build tools:
1. Add your language code to `window.KANA_I18N.supported` and translate the string block in `js/i18n.js`.
2. Add localized `tip`, `mnem`, `ex`, and word `m` entries in `js/data.js`.

---

## License & Attribution

- **Source Code**: Licensed under the **GNU General Public License v3.0 (GPL-3.0)** — see [LICENSE](LICENSE).
- **Audio Recordings (`audio/*.mp3`)**: Sourced from the [`arsalan-anwari/kana-sounds`](https://huggingface.co/datasets/arsalan-anwari/kana-sounds) dataset on Hugging Face (originally recorded by **FUN Japanese Learning** for *Kana Trainer*), licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)**. See [audio/CREDITS.txt](audio/CREDITS.txt) for details and filename mappings.

### Warranty Disclaimer

This software is provided **"as is"** in the hope that it will be useful, **without any warranty of any kind**, either expressed or implied, including, without limitation, the implied warranties of merchantability or fitness for a particular purpose. The authors and contributors assume no responsibility or liability for any errors, omissions, data loss, security issues, or damages arising from the use or self-hosting of this software. See the [GNU General Public License v3.0](LICENSE) for full details.

---

## AI Development Disclaimer

This project was designed and programmed in collaboration with **Antigravity**, an agentic AI coding assistant developed by **Google DeepMind**. All architecture, UI, bilingual content, and deployment scripts were iteratively built, reviewed, and tested through human-AI pair programming.
