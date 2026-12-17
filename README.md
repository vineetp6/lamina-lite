# Lamina Lite

Ultra-light, local-first 2D design app: a Quick Pen (curvature) vector tool, non-destructive image framing, and multi-page layout. Written in TypeScript and React, drawn with HTML5 Canvas 2D, with SVG, PNG/JPG/WebP and multi-page PDF export.

The app is **browser-first**. It runs in any modern browser with only Node.js installed. A thin [Tauri v2](https://v2.tauri.app/) shell (`src-tauri/`) packages the same web build as a Windows desktop app that uses the WebView2 runtime already on Windows. There is no Electron and no bundled Chromium.

## Run in the browser (development)

Requires Node.js 20.19 or newer (includes npm). No Rust or C++ toolchain is needed.

```powershell
npm install
npm run dev
```

Open <http://localhost:5173>.

## Test, lint and build

```powershell
npm test            # unit tests (single run)
npm run lint
npm run typecheck
npm run build       # type-check + production build to dist\ (fails if dist\ exceeds 15 MB)
npm run preview     # serve the production build locally
```

`dist\` is a static site. You can host it on any static web server. Opening `dist\index.html` straight from disk with `file://` does not work, because the app loads ES modules.

## Using the app

| Action | How |
| --- | --- |
| Tools | Select `V`, Direct Select `A`, Quick Pen `P`, Rectangle `R`, Ellipse `E`, Line `L`, Polygon `Y`, Text `T`, Hand `H` |
| Quick Pen | Click to place smooth points. Alt+click or double-click toggles corner/smooth. Click the first point to close. Enter or Esc finishes an open path. Drag a segment to bend it. Click a segment to insert a point. Delete removes the selected point and heals the curve. Hold Ctrl to show handles. |
| Pan / zoom | Wheel or Space+drag pans. Ctrl+wheel zooms. Ctrl+0 fits the page. |
| Edit | Ctrl+Z undo, Ctrl+Shift+Z or Ctrl+Y redo (50 steps, in memory only), Delete, Ctrl+G group, Ctrl+Shift+G ungroup |
| Files | Ctrl+N new, Ctrl+O open, Ctrl+S save, Ctrl+Shift+S save as |
| Images | Drop PNG, JPG or WebP files onto the canvas |
| Masters | Group the header or footer, then choose **Object → Mark as Master** to repeat it on every page |

Moving objects snaps to page edges, grid guides and other objects. Hold Alt while dragging to turn snapping off.

**Save** (Ctrl+S) writes the editable `.lamlite` document. **Save As…** (Ctrl+Shift+S) lets you choose the type:

| Type | Use it for |
| --- | --- |
| `.lamlite` | Continuing to edit in Lamina Lite (no other app opens it) |
| PNG / JPG / WebP, 1x or 2x | Sharing, or opening in Photoshop as a flat image |
| SVG | Editable vectors in Illustrator, Figma or Inkscape |
| PDF (all pages) | Printing and sharing multi-page documents |

Exporting an image, SVG or PDF doesn't rename or mark the open document as saved. Use `.lamlite` to keep your work editable.

The desktop app shows native Windows save dialogs. In Chrome and Edge, the browser's own Save dialog opens. Other browsers download the file to your Downloads folder.

## Windows desktop builds (GitHub Actions)

You don't need Rust locally. The workflow `.github/workflows/release-windows.yml` compiles the Tauri shell on a GitHub-hosted Windows runner, so no `target\` folder takes up disk space on your PC. One build produces three files:

| File | What it is |
| --- | --- |
| `Lamina-Lite-windows-x64-setup.exe` | NSIS installer. Installs for the current user (no admin rights) and adds a Start menu entry. |
| `Lamina-Lite-portable.exe` | Single executable. Runs directly, with no install. |
| `Lamina-Lite-windows-x64.zip` | Extract-and-run archive: `Lamina-Lite.exe`, `installer\Lamina-Lite-windows-x64-setup.exe` and `README-Windows.txt` |

To build:

- **Any time:** push the repo to GitHub, open the **Actions** tab, pick **Release (Windows)**, and click **Run workflow**. When it finishes, download `Lamina-Lite-windows-x64` from the run's **Artifacts** section.
- **As a GitHub Release:** push a version tag. The three files are attached to a new release automatically.

  ```powershell
  git tag v0.1.0
  git push origin v0.1.0
  ```

The app version comes from `package.json`. Bump it there before tagging.

### Using the downloads (end users)

1. **Installer:** double-click `Lamina-Lite-windows-x64-setup.exe` and follow the wizard.
2. **Portable:** double-click `Lamina-Lite-portable.exe`.
3. **ZIP:** right-click it, choose **Extract All**, then double-click `Lamina-Lite.exe`, or run `installer\Lamina-Lite-windows-x64-setup.exe`. Don't run the app from inside the ZIP.

Notes:

- **WebView2:** the app needs the Microsoft Edge WebView2 Runtime, which is preinstalled on current Windows 10 and 11. If it is missing, the installer downloads it with a small bootstrapper. The portable exe and the ZIP don't install it. If they show a blank window, install [WebView2](https://developer.microsoft.com/microsoft-edge/webview2/).
- **SmartScreen:** builds are not code-signed, so Windows may show "Windows protected your PC". Click **More info**, then **Run anyway**.
- **Uninstall:** for an installed copy, use **Settings → Apps → Installed apps**. For a portable copy, delete the file or folder.

## Optional: build the desktop app locally

Only do this if you want to. It needs Rust (MSVC toolchain) and the Visual Studio C++ Build Tools, about 5–10 GB including the build cache. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```powershell
npm run tauri dev                         # desktop window with hot reload
npm run tauri build -- --bundles nsis     # installer in src-tauri\target\release\bundle\nsis\
```

## Project layout

| Path | Contents |
| --- | --- |
| `src/solver` | Quick Pen math: Catmull-Rom auto-smoothing, de Casteljau insertion, sculpting, simplification (no DOM) |
| `src/scene` | Scene graph types, store, pages, grids, masters, swatches, text styles |
| `src/history` | Command deltas and the 50-step in-memory undo stack |
| `src/render` | Canvas 2D renderer and tool overlays |
| `src/tools` | Quick Pen, Direct Select, primitives, text, images, clipping, snapping |
| `src/boolean` | Union, Subtract, Intersect and Exclude (`clipper2-js`) |
| `src/io` | `.lamlite` serializer and asset store |
| `src/export` | SVG, raster and PDF (`pdf-lib`) exporters |
| `src/platform/io.ts` | File open, save and export adapter: native dialogs in Tauri, downloads and file pickers in the browser |
| `src/ui` | React app shell and panels |
| `src-tauri` | Minimal Tauri v2 shell: dialog and fs plugins only |

## File format

Documents are saved as `.lamlite` files. A document without images is deterministic JSON. A document with images is a ZIP bundle containing `document.json` and the deduplicated image files. Undo history is never written to disk.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `npm run dev` says port 5173 is in use | Close the other dev server. The port is fixed so it matches the Tauri config. |
| Build fails at the bundle-size check | `dist\` is over 15 MB. Look for large files imported into the bundle. |
| `npm test -- --run` errors | The `test` script already passes `--run`. Use `npm test`. |
| Desktop app opens a blank window | Install the WebView2 Runtime (see above). |
