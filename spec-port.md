# PORT SPEC — ქართული ავტო-მთარგმნელი: Chrome MV3 → Firefox (Gecko) MV3

Port an EXISTING, WORKING Chrome extension to Firefox. Source (read-only reference, DO NOT
modify): /home/akaki/georgian-auto-translator/extension/
Work here: /home/akaki/georgian-auto-translator-firefox/
The Chrome version is fully functional and verified — this is a mechanical port; do NOT rewrite
UI, logic, or change any Georgian string. Do NOT run any git commands. Do NOT create test scripts.

## Files to create (copy + adapt)
```
extension/manifest.json          <- NEW (Firefox MV3)
extension/background/rates.js        (copied, adapted — see below)
extension/background/translate-engine.js (copied, adapted)
extension/background/messaging.js    (copied, adapted)
extension/background/event-page.js   (REWRITE of service-worker.js, see below)
extension/content/content.js     <- copy UNCHANGED (verify byte-diff only irrelevant)
extension/popup/popup.html popup.css popup.js    <- copy UNCHANGED
extension/options/options.html options.css options.js  <- copy UNCHANGED
extension/icons/                 <- copy all 4 PNGs + source.svg from the Chrome version
extension/README.md              <- NEW Firefox-specific README
docs/spec-port.md                <- verbatim copy of this spec
.gitignore                       <- exactly these lines: agy-*.log, docs/, test/, *.zip
```
Copy with `cp -r --preserve` then adapt. Instruct yourself NOT to touch
/home/akaki/georgian-auto-translator (the Chrome source).

## extension/manifest.json — Firefox MV3:
```json
{
  "manifest_version": 3,
  "name": "ქართული ავტო-მთარგმნელი",
  "version": "1.0.0",
  "description": "უცხოური გვერდების ავტომატური თარგმნა ქართულად და ფასების კონვერტაცია ლარში",
  "browser_specific_settings": {
    "gecko": { "id": "georgian-auto-translator@akakisanadze.dev", "strict_min_version": "128.0" }
  },
  "permissions": ["storage"],
  "host_permissions": ["<all_urls>"],
  "background": { "scripts": ["background/rates.js", "background/translate-engine.js", "background/messaging.js", "background/event-page.js"] },
  "content_scripts": [
    { "matches": ["http://*/*", "https://*/*"], "js": ["content/content.js"], "run_at": "document_idle" }
  ],
  "action": {
    "default_popup": "popup/popup.html",
    "default_title": "ქართული ავტო-მთარგმნელი",
    "default_icon": { "16": "icons/icon16.png", "32": "icons/icon32.png", "48": "icons/icon48.png", "128": "icons/icon128.png" }
  },
  "icons": { "16": "icons/icon16.png", "32": "icons/icon32.png", "48": "icons/icon48.png", "128": "icons/icon128.png" },
  "options_ui": { "page": "options/options.html", "open_in_tab": true },
  "commands": {
    "toggle-auto-translate": {
      "suggested_key": { "default": "Alt+Shift+G" },
      "description": "ავტომატური თარგმნის ჩართვა/გამორთვა"
    }
  }
}
```
Version must be PLAIN "1.0.0" — no suffix, no build metadata (web-ext rejects decorated versions).
Keep the `chrome.*` namespace EVERYWHERE in JS — Firefox aliases it; do not rename to browser.*.

## The critical conversion — background scripts
Firefox background scripts are CLASSIC scripts loaded in the listed order, sharing ONE global
scope. ES `import`/`export` DO NOT WORK. Convert:
1. In rates.js, translate-engine.js, messaging.js: remove every `import`/`export` statement, wrap
   each file's code in `(function(){ 'use strict'; ... })();` and attach its public API to the
   shared namespace `this.GAT = this.GAT || {}` — e.g. `GAT.getRates()`, `GAT.translateBatch()`,
   `GAT.getEngineStatus()`, `GAT.initMessaging()`, `GAT.DEFAULT_SETTINGS`, `GAT.updateBadge()`.
   The IIFE prevents global name collisions between files. Set `const GATNS = this.GAT || (this.GAT={});`
   BEFORE the IIFE (top-of-file pattern of your choice, but it must work in a classic script where
   `this` at top level is the global object in Firefox background scripts — if unsure use
   `(globalThis.GAT = globalThis.GAT || {})` which always works).
2. event-page.js (replaces service-worker.js): no imports; calls the GAT.* API directly:
   - call `GAT.initMessaging()` on startup,
   - DEFAULT_SETTINGS / updateBadge usages become GAT.DEFAULT_SETTINGS / GAT.updateBadge,
   - chrome.commands.onCommand listener ('toggle-auto-translate'): flip gatSettings.autoTranslate,
     message the active tab's content script {action:'page:toggle', data:{on:<new>}},
   - badge same as the Chrome version (setBadgeText + setBadgeBackgroundColor '#7b1a3a' → use
     exactly the color that exists in the source file; do not invent).
3. Do NOT rename or restructure anything else. translate-engine.js, rates.js, messaging.js logic
   stays identical (free translate endpoint, Gemini fallback, rates cache 24h, retry pool 6).

## README.md (Georgian, Firefox-specific)
Title "ქართული ავტო-მთარგმნელი — Firefox", the same description/features as the Chrome version,
PLUS the Firefox install paths:
- დროებითი ინსტალაცია: about:debugging#/runtime/this-firefox → Load Temporary Add-on →
  manifest.json
- მუდმივი: about:addons → გასაყვანის (gear) იკონა → Install Add-on From File → .zip
- პირველი გაშვებისას Firefox მოგთხოვთ ჰოსტ-ნებართვებს — მიიღეთ (Firefox MV3-ში
  host_permissions ავტომატურად არ ინიჭება).
- შენიშვნა: ვერსია 1.0.0 · Zero-Telemetry · მონაცემები 100% ლოკალურია.

## Self-verification before finishing
1. `node --check` on every .js (after conversion — none may contain `import ` or `export `).
2. python3 -c "import json;json.load(open('extension/manifest.json'))".
3. grep -rn "service_worker\|sidePanel\|offscreen" extension/ → must return NOTHING.
4. These Georgian strings must be greppable and unchanged vs the source: "ქართული
   ავტო-მთარგმნელი", "ავტომატური თარგმნა", "ფასების კონვერტაცია ლარში", "ყოველთვის ითარგმნება",
   "არასოდეს ითარგმნება", "მორგება", "Alt+Shift+G", "დემო რეჟიმი".
5. All 4 icon PNGs exist (16/32/48/128 exact dimensions) — copied, not regenerated.
6. No file contains bytes EF BF BD (U+FFFD).
7. Verify the files you create actually exist before finishing.
Final line: "CREATED: " + comma-separated list of every file you created.
