# Sprite editor

[![Checks](https://github.com/challanger/Sprite-editor/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/challanger/Sprite-editor/actions/workflows/test.yml)

A web-based pixel editor for Phaser sprite sheets. It is made for a phone first and also works on a desktop.

## Features

- Start with a new sprite, or open one from your device or GitHub. Your last drawing comes back by itself.
- Open an image from your device. The editor guesses whether it is one picture or a sheet of frames, shows the borders, and waits for you to approve or type your own size, margin and spacing.
- Pencil, eraser (1 to 16 pixels), line, box, circle, text, eyedropper, and fill for the touching area or for every matching pixel.
- Text in seven fonts, at every size up to 96 pixels. Until you close the file you can tap a text to move it, reword it or restyle it. The saved PNG holds plain pixels.
- Select an area to move, copy, cut, paste, flip, rotate or delete it. A copy can go to another frame, where it lands in the same place, or to another file.
- Swap one colour for another in every frame at once, with a preview, for variants of the same character.
- Colour wheel, brightness, opacity and hex. Favourite and recent colours are remembered in the browser.
- Pinch or scroll to zoom, two fingers to pan, and a magnifier that shows the pixel under your finger.
- Undo and redo, mirror drawing, previous frame shown through, and frame actions: add, duplicate, move, flip, shift, clear, delete.
- Preview any frames, in the order you pick them, and save the pick as a named animation with its own speed and loop style. Names follow their frames when you add, move or delete some.
- Named animations are saved as a JSON file beside the PNG, in the format Phaser's `this.load.animation()` reads. Open both files together to get everything back. Checked with Phaser 3.90 and 4.3.
- Edit tile sets for [Tiled](https://www.mapeditor.org) maps. Pick a tile from the whole sheet and see it repeated around itself while you draw, or open several tiles as one picture for a tree or a house. Tiles keep their numbers, so existing maps stay right.
- Open sprites from a GitHub repository and save them back as a commit, on any branch. The PNG and its JSON file go in together. If a file changed on GitHub since you opened it, the editor asks before it replaces it.
- Copy the matching Phaser code.
- Unsaved work is kept in the browser if the tab closes or the editor crashes.
- Add it to your home screen and it opens like an app. After the first visit it also works without a connection, apart from GitHub.

## Run it

```sh
npm install
npm run dev        # the terminal also shows an address to open on a phone on the same Wi-Fi
npm test           # Jest, for the logic
npm run lint       # Oxlint, for common mistakes
npx playwright install chromium
npm run test:e2e   # Playwright, at phone and desktop sizes
npm run build      # static files in dist/
```

`IPHONE=1 npm run test:e2e` also tests Safari's engine, after `npx playwright install webkit`.

`CHROMIUM_PATH=/path/to/chrome npm run test:e2e` uses a Chromium that is already installed.

Every push to any branch runs the linter, the type check, the unit tests and the Playwright tests on GitHub.

## Tile sets

Choose "Tile set" when you open or create a picture, or later with "Change tile size or type" in the menu.

A map stores each tile as a number, counted row by row from the top left. An existing map stays right as long as the picture keeps its number of columns, tile size, margin, spacing and file name. So a tile set only grows by whole rows at the bottom, and tiles cannot be inserted, moved or deleted. Checked with Tiled and with Phaser 3.90 and 4.3.

"Several tiles" in the tile picker opens a block: tap two opposite corners. With a mouse, hold Shift and click the other corner. The block is drawn as one picture, and each part is saved in its own tile.

"Try tiles together" opens a scratch board. Lay tiles as a background, put any number of others on top, and see how they look. The board shows the tiles as they are now and is kept in the browser with your draft. It changes neither the tile set nor your maps.

Phaser has two needs of its own. The map must be exported as JSON with its tile sets embedded, and a tile set with a margin needs it on all four sides. The editor warns about a missing margin.

## GitHub

The editor is at https://sprite-editor-bay.vercel.app. Vercel builds it from this repository, and it has no server of its own: the browser talks to GitHub's API directly.

To connect, you create a [fine-grained token](https://github.com/settings/personal-access-tokens) limited to your game's repository, with Contents set to "Read and write", and paste it into the editor. The token is kept in that browser and sent only to `api.github.com`. Signing in with a GitHub button instead would need a server to finish the sign-in, because GitHub does not let a web page do that step.

## Hosting rules

`vercel.json` holds the security rules that Vercel sends with the page. The editor may only run its own code and only talk to itself and `api.github.com`, which limits where a malicious script could send the token. `npm run preview` and the Playwright tests use the same rules. To talk to another address, add it to `connect-src` there.

`offline.ts` writes the service worker, `sw.js`, at build time. It keeps a copy of the editor's own files and nothing from GitHub. With a connection the page always comes from the network, so an update shows on the next visit.

Dependabot opens pull requests for package updates once a month (`.github/dependabot.yml`).

## How it is built

| Folder | What it holds |
| --- | --- |
| `src/core` | Frame guessing, drawing, undo, zoom, colour. Plain TypeScript with no browser or React. |
| `src/state` | `Editor`, the state of the open sprite and what each tool does to it. |
| `src/storage` | Opening and saving: files on the device, GitHub (`github.ts`), and the draft kept in the browser. |
| `src/ui` | React components, and `Stage`, which draws the canvas and reads touches. |

`src/core/textLayer.ts` explains how a text stays editable although its letters are already in the sheet. The bundled pixel fonts (Tiny5, Press Start 2P, Silkscreen) are under the SIL Open Font License.

State lives in signals. A component that reads one calls `useSignals()` first, so that it updates when the signal changes.

## Desktop shortcuts

B pencil, E eraser, G fill, L line, R box, C circle, T text, S select, I eyedropper, H move, `[` `]` size, `,` `.` frame, `+` `-` `0` zoom, Space to pan, Ctrl+Z, Ctrl+Shift+Z, Ctrl+S. With the select tool: Ctrl+A, Ctrl+C, Ctrl+X, Ctrl+V, arrow keys, Delete, Esc.
