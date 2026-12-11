# Changelog

All notable changes to Dev Multitool are listed here.

## 0.6.0 — 2026-12-11

- **Certificate Inspect:** shows when a certificate expires (`valid, expires in 89 days`, `EXPIRED 3 days ago`),
  its subject, issuer, SANs, serial, signature and key algorithms, key usage, CA flag and SHA-1 / SHA-256
  fingerprints. Takes a PEM certificate or chain, Base64 DER or a Kubernetes TLS secret value, and checks that
  each certificate in a chain is signed by the next. Runs offline.
- **Certificate Check Host…:** connects to a host you type and reports the chain it sends, whether it's trusted,
  whether it covers the host name, and the TLS version. Goes through VS Code's proxy (`http.proxy`, or
  `HTTPS_PROXY` and friends, with `http.noProxy` / `NO_PROXY` and proxy sign-in). The only command that makes a
  network connection, and only when you run it.

## 0.5.2 — 2026-12-01

- README and Marketplace page: the website link now points to devmultitool.github.io, which also opens on
  networks that block the custom domain.
- README: a short list of key features above the GIF. No code changes.

## 0.5.1 — 2026-11-30

- README and Marketplace page: a short GIF, recorded in real VS Code, shows the main tools at work.
  No code changes.

## 0.5.0 — 2026-11-30

- **Private by design:** nothing leaves your machine unless you choose to share it.
- **Telemetry is now opt-in.** Nothing is sent unless you turn on the new setting `multitool.telemetry.enabled`
  (off by default, also for anyone updating). VS Code's `telemetry.telemetryLevel` still applies on top.
- README: a privacy note up front, the intro lists the JSON path features, and a stale line saying queries
  aren't supported is gone.

## 0.4.0 — 2026-11-29

- **JSON Path:** **Multitool: JSON Copy Path at Cursor** copies the path of the value under the cursor, e.g.
  `$.users[3].name` (one line per cursor). New setting `multitool.json.pathStyle` picks JSONPath, JSON Pointer or JS style.
- **Multitool: JSON Go to Path…** selects the value at a path, or takes a full JSONPath query such as `$..price`,
  `$.items[*].id` or `$.books[?(@.price > 10)]`: every match is highlighted with a match count in the status bar,
  **F3** / **Shift+F3** move between them and **Escape** clears them. Filters never run JavaScript.
- **Multitool: JSON Count Array Items** shows how many items the array at the cursor holds, with a Copy button.
- **Status bar** in JSON files: the path at the cursor (click to copy) and the array's item count. Setting
  `multitool.json.statusBar.enabled`.
- **Folded counts:** folding an array shows `12 items` after its `[`, folding an object shows `5 keys` after its `{`.
  Settings `multitool.json.arrayCountHints.enabled` and `multitool.json.arrayCountHints.minItems`.
- Files over 10 MB get no counts or status bar path (`multitool.json.maxFileSizeKB`); the commands still work.

## 0.3.0 — 2026-11-17

- **JSON Compare:** compare two JSON files or open tabs side by side, ignoring key order and formatting.
  Start it with **Multitool: JSON Compare with…** (Command Palette, editor tab or editor right-click menu) or by
  selecting two JSON files in the Explorer. A **JSON Diff** panel lists every change by path (with type changes),
  jumps to it in the diff on click, and copies the list as a Markdown table. Works with JSON with comments.
- New setting `multitool.jsonCompare.sortKeys`.
- **Multitool: Run Tool…** also lists JSON Compare.

## 0.2.0 — 2026-11-11

- Anonymous usage and error telemetry (PostHog). Follows VS Code's `telemetry.telemetryLevel` setting;
  never sends your text, file names or paths. See "Telemetry" in the README.
- URL Encode Component shows a clear error instead of "URI malformed" for text with an invalid Unicode character.

## 0.1.2 — 2026-11-10

- README: fix the broken icon image and links on the Marketplace page.

## 0.1.1 — 2026-11-10

- README: install links for the VS Code Marketplace, Open VSX and GitHub Releases.
- Changelog shows release dates.

## 0.1.0 — 2026-11-10

First release.

- JSON, XML, YAML, Base64, URL, JWT, hash, HTML entity, hex, case, line, time and UUID tools (47 in total).
- Command Palette commands for every tool, `Multitool: Run Tool…` picker, right-click submenu, repeat last tool.
- JSON Format, Minify, Sort Keys, Validate and to YAML work on a selected array element: a trailing comma and surrounding whitespace are kept, and formatted output keeps the selection's indentation.
- Clear errors for invalid input, with line and column for JSON and XML.
