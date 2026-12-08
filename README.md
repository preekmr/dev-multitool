# Dev Multitool for VS Code

**Website:** [devmultitool.github.io](https://devmultitool.github.io)

**Key features**

- **Text tools in the Command Palette** for JSON, XML, YAML, Base64, URL, JWT, certificates, hashes, case, lines and UUIDs
- **Big JSON made easy:** copy and go to paths, JSONPath queries, array and object counts
- **JSON Compare** that ignores key order and formatting
- **Multi-cursor:** every selection is processed on its own
- **Private:** runs locally, no network requests unless you turn on telemetry or check a host's certificate
- **Certificate checks:** expiry, days left, issuer, SANs and fingerprints of a pasted certificate or a live host

![Dev Multitool in VS Code: formatting JSON, JSONPath queries, Base64, case conversion, UUIDs, hashes, JSON Compare and JWT decoding](images/demo/hero.gif)

Format, convert, encode and decode text without leaving the editor. Select some text (or nothing, to use the
whole file), open the Command Palette and type the tool name.

**Private by design.** Every tool runs locally inside your editor, and your text never leaves your machine. The
extension makes no network requests unless you turn on telemetry yourself, or run **Certificate Check Host…** on a
host you type. See [Privacy](#privacy).

- **JSON** – format, minify, sort keys, validate, escape/unescape, convert to YAML, compare two files,
  copy and go to paths, JSONPath queries, array and object counts
- **XML** – format, minify
- **YAML** – convert to JSON
- **Base64 / Base64URL / Hex / URL / HTML entities** – encode and decode
- **JWT** – decode header and payload, show `exp`/`iat` as dates and whether the token has expired
- **Certificate** – validity, days left and details of a PEM certificate or chain, or of a live host's certificate
- **Hash** – MD5, SHA-1, SHA-256, SHA-512
- **Case** – camelCase, PascalCase, snake_case, CONSTANT_CASE, kebab-case, Title Case
- **Lines** – sort (natural), remove duplicates, reverse, remove blanks, trim, count
- **Time / Generate** – Unix ⇄ ISO 8601 conversion, insert timestamp, insert UUID

## Install

- **VS Code:** [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=preekmr.dev-multitool), or search for "Dev Multitool" in the Extensions view.
- **VSCodium, Cursor, Windsurf, Gitpod and other editors using Open VSX:** [Open VSX](https://open-vsx.org/extension/preekmr/dev-multitool).

## Usage

| How | What |
| --- | --- |
| **Command Palette** — `Cmd+Shift+P` (macOS) / `Ctrl+Shift+P`, or `Cmd+P` then type `>` | Type e.g. `base64`, `json format`, `jwt`. Every tool is listed as `Multitool: <Category> <Action>`. |
| **Multitool picker** — `Cmd+Alt+Shift+D` / `Ctrl+Alt+Shift+D` | All tools grouped by category in one searchable list (`Multitool: Run Tool…`). |
| **Right-click menu** | `Multitool` submenu with a submenu per category. Turn off with `multitool.contextMenu.enabled`. |
| **Your own keybindings** | Every tool is a command, so any of them can be bound to a key (see below). |

What the tool works on:

- **Selections** – each selection is processed separately, so multi-cursor works (e.g. Base64-decode ten values at once).
- **No selection** – the whole document is processed.
- **Generators** (UUID, timestamps) – insert at every cursor.

Where the result goes depends on the tool: most replace the text in place (undo with `Cmd+Z`), JWT decode and URL
parse open the result in a new tab, hashes/validation/counts show a notification with a **Copy** button. Use
`Multitool: Run Tool (Result in New Tab)…` to send any tool's result to a new tab instead of replacing.
`Multitool: Repeat Last Tool` re-runs the last tool you used — a good one to bind to a key.

## JSON Compare

Compare two JSON files or open tabs side by side. **Key order and formatting are ignored**, so only real
differences show.

- **From an editor:** with a JSON file or tab active, run **Multitool: JSON Compare with…** (Command Palette,
  right-click on the editor tab, or the editor's right-click menu → Multitool → JSON). Pick another open tab
  — unsaved and untitled tabs work too — or **Browse…** for a file. The picked file opens on the left.
- **From the Explorer:** select two JSON files, right-click, **Multitool: JSON Compare Selected Files**.

What you get:

- VS Code's **side-by-side diff** of both files, formatted the same way and with keys sorted. Your files are
  not changed; the diff shows read-only formatted copies.
- A **JSON Diff** panel next to the Terminal listing every change by its path, e.g.
  `~ $.user.name  "Pradeep" → "Pradeep B"`, `+ $.roles[1]  "admin"`, `− $.beta  true`, with type changes
  flagged (`string → number`). Click a change to jump to it in the diff. **Copy as Markdown** (panel title bar)
  gives you a table for a PR or ticket.

Good to know:

- JSON with comments and trailing commas (`tsconfig.json`, `settings.json`) works; comments are not compared.
- Arrays are compared item by item, by position: an item inserted near the start of an array lists every later
  item as changed in the panel (the side-by-side diff still shows just the inserted lines).
- `1` and `1.0` are equal; `null` and a missing key are different. Integers above 2^53 lose precision, as in
  JavaScript.
- Set `multitool.jsonCompare.sortKeys` to `false` to see key-order changes in the side-by-side diff.

## JSON Path and array counts

Commands, a status bar and inline counts for finding your way around a JSON file. They work in JSON and JSON with comments, in a
half-written file, and in any other tab whose text is valid JSON. Find them in the Command Palette, the editor's
right-click menu → Multitool → JSON, or `Multitool: Run Tool…`.

- **Multitool: JSON Copy Path at Cursor** copies the path of the value under the cursor, e.g. `$.users[3].name`.
  On a key you get the path of its value; between items you get the path of the object or array around them.
  With several cursors you get one path per line.
- **Multitool: JSON Go to Path…** asks for a path (filled in with the one at the cursor), then selects that value
  and scrolls it into view. It reads all three styles: `$.users[3].name`, `users[3].name` and `/users/3/name`.
  If nothing is there it tells you where the path stops matching, e.g. `$.users is an array with 2 items`.
  It also takes full JSONPath queries, such as `$..price`, `$.items[*].id`, `$.books[1:]` or
  `$.books[?(@.price > 10)]`: every match is highlighted, the first one after the cursor is selected, and the
  status bar shows `2 of 12`. Press **F3** / **Shift+F3** (or **Multitool: JSON Next Query Match** / **Previous
  Query Match**) to move between them, and **Escape** to clear them. Editing the file clears them too. Filters
  only read values; they never run JavaScript.
- **Multitool: JSON Count Array Items** shows how many items the array at the cursor holds (the closest one
  around the cursor, or the array of the key you're on), with a **Copy** button.

**Status bar:** in JSON and JSON with comments files, the status bar shows the path at the cursor (click it to
copy) and, inside an array, its item count, like `[ 12 items ]` (click it for Count Array Items). Turn it off
with `multitool.json.statusBar.enabled`.

**Inline counts:** in JSON and JSON with comments files, folding an array shows a faded `12 items` label right
after its `[`, and folding an object shows `5 keys` after its `{`. Open regions show nothing. Only arrays and
objects with 2 or more items or keys get a label. Change the threshold with `multitool.json.arrayCountHints.minItems`, or turn the
hints off with `multitool.json.arrayCountHints.enabled`. Files over 10 MB get no hints and no status bar path, so big files stay fast
(`multitool.json.maxFileSizeKB`). The hints are VS Code inlay hints, so `editor.inlayHints.enabled` also applies.

Set `multitool.json.pathStyle` to `pointer` (`/users/3/name`) or `js` (`users[3].name`) to copy paths in another
style. Keys that aren't plain identifiers are quoted: `$['a-b']`. With duplicate keys, Go to Path picks the last
one, as `JSON.parse` does.

## Certificates

Check when a certificate expires and what's in it, without `openssl x509 -text`.

- **Multitool: Certificate Inspect** reads the certificates in the selection (or the whole file) and opens a
  report in a new tab. It takes a PEM certificate, a whole chain (`fullchain.pem`), Base64 DER, the Base64 value
  of a Kubernetes TLS secret (`tls.crt`), or a PEM pasted into JSON with `\n` escapes. Keys and other PEM blocks
  in the same file are skipped and never shown. It runs offline.
- **Multitool: Certificate Check Host…** asks for a host, such as `example.com`, `example.com:8443` or
  `https://example.com/path` (filled in from the selection), connects to it and reports the certificate chain it
  sends, whether VS Code trusts it, whether it covers the host name, and the TLS version and cipher. Only a TLS
  handshake is sent, and only when you run the command.
- **Behind a proxy?** Check Host goes through VS Code's proxy: `http.proxy` (or, when that's empty, the
  `HTTPS_PROXY` / `HTTP_PROXY` / `ALL_PROXY` environment variables), skipping hosts in `http.noProxy` or
  `NO_PROXY`. A user name and password in the proxy URL, or `http.proxyAuthorization`, sign in to the proxy, and
  `http.proxySupport: off` connects directly. http:// and https:// proxies work; SOCKS and PAC files don't yet.
  The report says which way it went (`"via": "direct"` or the proxy, never its password). If your company's
  proxy inspects TLS, you'll see its certificate rather than the site's, which is worth knowing too.

For each certificate you get:

- **Validity:** `valid, expires in 89 days`, `EXPIRED 3 days ago` or `not yet valid`, `daysRemaining`, and the
  exact `validFrom` / `validTo` dates
- **Who:** subject, issuer and subject alternative names (DNS names, IPs, e-mails)
- **Details:** serial number, version, signature algorithm (e.g. `ecdsa-with-SHA256`), public key (e.g.
  `RSA 2048-bit`, `EC P-256`), CA flag and path length, self-signed, key usage, extended key usage, OCSP and CA
  issuer URLs
- **Fingerprints:** SHA-1 and SHA-256
- **Warnings:** expires within 30 days, weak signature (SHA-1, MD5), RSA key under 2048 bits, no SANs

For a chain, a summary shows which certificate expires first and checks that each certificate is signed by the
next one. Neither command checks revocation, and Inspect doesn't check trust in a root store.

## Keybindings

Open **Preferences: Open Keyboard Shortcuts (JSON)** and add entries using the command IDs from the table below:

```jsonc
[
  { "key": "cmd+alt+j", "command": "multitool.json.format", "when": "editorTextFocus" },
  { "key": "cmd+alt+b", "command": "multitool.base64.decode", "when": "editorTextFocus" },
  { "key": "cmd+alt+r", "command": "multitool.repeatLastTool", "when": "editorTextFocus" }
]
```

Or open **Preferences: Open Keyboard Shortcuts**, search for `Multitool` and click the `+` next to any tool.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `multitool.indent` | `"auto"` | Indentation for formatters: `"auto"` follows the editor, `"tab"`, or a number of spaces. |
| `multitool.contextMenu.enabled` | `true` | Show the Multitool submenu in the editor right-click menu. |
| `multitool.jsonCompare.sortKeys` | `true` | JSON Compare: sort keys on both sides so key order never shows as a difference. |
| `multitool.json.pathStyle` | `"jsonpath"` | How JSON Copy Path at Cursor writes paths: `"jsonpath"` (`$.a[0]`), `"pointer"` (`/a/0`) or `"js"` (`a[0]`). |
| `multitool.json.arrayCountHints.enabled` | `true` | Show the item or key count on folded arrays and objects in JSON files. |
| `multitool.json.arrayCountHints.minItems` | `2` | Only show the count when a folded array or object has at least this many items or keys. |
| `multitool.json.statusBar.enabled` | `true` | Show the path at the cursor and the array's item count in the status bar for JSON files. |
| `multitool.json.maxFileSizeKB` | `10240` | Files larger than this get no count hints or status bar path; the JSON commands still work. |
| `multitool.telemetry.enabled` | `false` | Send anonymous usage and error reports (see [Telemetry](#telemetry)). Off by default. |

## All tools

<!-- tools:start -->
| Tool | Command ID (for keybindings) | Description |
| --- | --- | --- |
| JSON Format | `multitool.json.format` | Pretty-print JSON using the editor indentation |
| JSON Minify | `multitool.json.minify` | Remove all insignificant whitespace |
| JSON Sort Keys | `multitool.json.sortKeys` | Sort object keys alphabetically (recursively) and pretty-print |
| JSON Validate | `multitool.json.validate` | Check whether the text is valid JSON |
| JSON Escape (Stringify) | `multitool.json.stringify` | Turn text into a JSON string literal: {"a":1} → "{\"a\":1}" |
| JSON Unescape (Parse String) | `multitool.json.unstringify` | Turn a JSON string literal back into its text |
| JSON to YAML | `multitool.json.toYaml` | Convert JSON to YAML |
| XML Format | `multitool.xml.format` | Pretty-print XML |
| XML Minify | `multitool.xml.minify` | Remove whitespace between tags |
| XML Validate | `multitool.xml.validate` | Check whether the text is well-formed XML |
| YAML to JSON | `multitool.yaml.toJson` | Convert YAML to JSON (multi-document YAML becomes an array) |
| Base64 Encode | `multitool.base64.encode` | Encode text (UTF-8) as Base64 |
| Base64 Decode | `multitool.base64.decode` | Decode Base64 to text (UTF-8) |
| Base64 URL-safe Encode | `multitool.base64.urlEncode` | Encode text as Base64URL (no padding, - and _) |
| Base64 URL-safe Decode | `multitool.base64.urlDecode` | Decode Base64URL to text |
| URL Encode Component | `multitool.url.encode` | Percent-encode text for use in a query parameter or path segment |
| URL Decode | `multitool.url.decode` | Decode percent-encoded text (treats + as space) |
| URL Parse to JSON | `multitool.url.parse` | Break a URL into protocol, host, path and query parameters |
| JWT Decode | `multitool.jwt.decode` | Decode header and payload, show expiry in human time (no signature check) |
| Certificate Inspect | `multitool.cert.inspect` | Validity, days left, subject, issuer, SANs, key, fingerprints of a PEM certificate or chain (offline) |
| Hash MD5 | `multitool.hash.md5` | MD5 hex digest of the text (UTF-8) |
| Hash SHA-1 | `multitool.hash.sha1` | SHA-1 hex digest of the text (UTF-8) |
| Hash SHA-256 | `multitool.hash.sha256` | SHA-256 hex digest of the text (UTF-8) |
| Hash SHA-512 | `multitool.hash.sha512` | SHA-512 hex digest of the text (UTF-8) |
| HTML Escape Entities | `multitool.html.encode` | Escape & < > " ' as HTML entities |
| HTML Unescape Entities | `multitool.html.decode` | Decode named and numeric HTML entities |
| Hex Encode | `multitool.hex.encode` | Text (UTF-8) to hexadecimal bytes |
| Hex Decode | `multitool.hex.decode` | Hexadecimal bytes to text (accepts spaces, 0x and : separators) |
| Case to camelCase | `multitool.case.camel` | Convert each line to camelCase (helloWorld) |
| Case to PascalCase | `multitool.case.pascal` | Convert each line to PascalCase (HelloWorld) |
| Case to snake_case | `multitool.case.snake` | Convert each line to snake_case (hello_world) |
| Case to CONSTANT_CASE | `multitool.case.constant` | Convert each line to CONSTANT_CASE (HELLO_WORLD) |
| Case to kebab-case | `multitool.case.kebab` | Convert each line to kebab-case (hello-world) |
| Case to Title Case | `multitool.case.title` | Convert each line to Title Case (Hello World) |
| Case to UPPERCASE | `multitool.case.upper` | Convert text to upper case |
| Case to lowercase | `multitool.case.lower` | Convert text to lower case |
| Lines Sort Ascending | `multitool.lines.sort` | Natural sort (file2 before file10) |
| Lines Sort Descending | `multitool.lines.sortDesc` |  |
| Lines Remove Duplicates | `multitool.lines.unique` | Keep the first occurrence of each line |
| Lines Reverse Order | `multitool.lines.reverse` |  |
| Lines Remove Blank Lines | `multitool.lines.removeBlank` |  |
| Lines Trim Whitespace | `multitool.lines.trim` | Trim leading and trailing whitespace on every line |
| Lines Count Lines, Words, Characters | `multitool.lines.count` |  |
| Time Unix Timestamp to ISO 8601 | `multitool.time.unixToIso` | Seconds, milliseconds or microseconds are detected automatically |
| Time Date to Unix Timestamp (seconds) | `multitool.time.isoToUnix` | Any date string JavaScript can parse, e.g. 2024-05-01T10:00:00Z |
| Time Insert Current ISO Timestamp | `multitool.time.insertIso` |  |
| Time Insert Current Unix Timestamp | `multitool.time.insertUnix` |  |
| Generate UUID v4 | `multitool.generate.uuid` | Insert a random UUID at each cursor |
<!-- tools:end -->

## Privacy

Everything runs locally inside VS Code. The text you work on is never sent anywhere, and the extension makes
no network requests unless you turn on telemetry (below). The one exception is **Certificate Check Host…**: when
you run it, it opens a TLS connection to the host you typed, directly or through your proxy, and sends nothing
but the handshake (plus, through a proxy, a request naming the host). JWT decoding
does **not** verify signatures.

The JSONPath queries in **Go to Path…** use [jsonpath-plus](https://github.com/JSONPath-Plus/JSONPath) in its safe
mode: filters such as `?(@.price > 10)` only read values and never run JavaScript.

### Telemetry

Telemetry is **off by default**: Dev Multitool sends nothing unless you turn it on.

If you'd like to help find bugs and see which tools are used, set **`multitool.telemetry.enabled`** to `true`.
Anonymous reports then go to [PostHog](https://posthog.com). VS Code's **`telemetry.telemetryLevel`** setting
still applies on top: `off` sends nothing, and `error` sends only error reports. Turning the setting off again
stops sending at once and drops anything not yet sent.

What is sent, per tool run, once you turn it on:

- the tool id (e.g. `json.format`, or `json.compare` for JSON Compare), how it was started (command, picker,
  repeat last, tab or Explorer right-click), the output mode,
  the number of selections, whether it ran on the whole document, how long it took, and whether it
  succeeded, failed on invalid input, or hit a bug (with the error type, e.g. `TypeError`);
- the extension version, VS Code version, editor app name and operating system;
- VS Code's anonymous machine id.

For bugs, a stack trace is sent with file names outside the extension removed.

Never sent: your text or selections, error messages (they can quote your text), file names, paths or
workspace names. As with any web request, PostHog's server sees your IP address; Dev Multitool asks PostHog not
to look up a location from it and not to build a person profile.

## Contributing

New tools are a single function. See `CONTRIBUTING.md` in the source repository.

## License

MIT
