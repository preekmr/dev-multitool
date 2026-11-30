# Demo GIFs

`make_gifs.py` records Dev Multitool in a real VS Code (official Linux build) on a virtual screen and
turns each recording into a captioned GIF. The GIFs it made are in `images/demo/`.

| GIF | Shows |
| --- | --- |
| `hero.gif` | Tour of the main tools: JSON format, path and JSONPath query, folded counts, Base64, case, UUID, hash, JSON Compare, JWT |
| `copy-path.gif` | Status bar path following the cursor, then Copy Path |
| `jsonpath-query.gif` | `$..price` with every match highlighted, then a filter query |
| `fold-counts.gif` | `N keys` / `N items` on folded objects and arrays, item count in the status bar |
| `json-format.gif` | Format minified JSON, then Sort Keys |
| `jwt-decode.gif` | Decode a JWT from an HTTP request |
| `base64-decode.gif` | Base64 Decode on four selections at once |
| `case-convert.gif` | snake_case to camelCase to CONSTANT_CASE across five cursors |
| `json-compare.gif` | JSON Compare with the JSON Diff panel |

## Re-recording

Linux only. Needs Xvfb, xdotool, ffmpeg (with drawtext), gifsicle, ImageMagick and the Inter font.

1. Get VS Code: extract the `code` .deb or .tar.gz from Microsoft (for example to `/opt/vscode`).
2. Build the extension: `npm run package`.
3. Run:

```bash
VSCODE=/opt/vscode/code VSIX=dev-multitool-0.4.0.vsix python3 scripts/demo-gifs/make_gifs.py
```

Pass scene names (`hero`, `copy-path`, ...) to record only some. GIFs land in `$DEMO_WORK/out`
(default `/tmp/vd`). `RENDER_ONLY=1` re-renders the GIFs from the last recordings, for caption or size
changes.

- `profile/` is the VS Code profile used for the recording: Dark Modern theme, 144% zoom, no minimap,
  plus demo-only keybindings that close the side bars, panel and notifications.
- `demo/` holds the sample files. Each scene starts VS Code fresh with clean copies.
- Captions are set with `r.cap(...)` inside each scene. GIFs are 960 px wide at 12 fps.
- As root, VS Code runs as the `dev` user (`RUN_AS`) so it doesn't show its root warning.
