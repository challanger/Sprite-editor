# Sprite editor

A web-based pixel editor for Phaser sprite sheets. It is made for a phone first and also works on a desktop.

## Features

- Open an image from your device. The editor guesses whether it is one picture or a sheet of frames, shows the borders, and waits for you to approve or type your own size, margin and spacing.
- Pencil, eraser (1 to 16 pixels), line, box, circle, text, eyedropper, and fill for the touching area or for every matching pixel.
- Colour wheel, brightness, opacity and hex. Favourite and recent colours are remembered in the browser.
- Pinch or scroll to zoom, two fingers to pan, and a magnifier that shows the pixel under your finger.
- Undo and redo, mirror drawing, previous frame shown through, and frame actions: add, duplicate, move, flip, shift, clear, delete.
- Preview any frames in a loop, in the order you pick them, and copy the matching Phaser 3 code.
- Unsaved work is kept in the browser if the tab closes.

## Run it

```sh
npm install
npm run dev        # the terminal also shows an address to open on a phone on the same Wi-Fi
npm test           # Jest, for the logic
npx playwright install chromium
npm run test:e2e   # Playwright, at phone and desktop sizes
npm run build      # static files in dist/
```

`IPHONE=1 npm run test:e2e` also tests Safari's engine, after `npx playwright install webkit`.

## How it is built

| Folder | What it holds |
| --- | --- |
| `src/core` | Frame guessing, drawing, undo, zoom, colour. Plain TypeScript with no browser or React. |
| `src/state` | `Editor`, the state of the open sprite and what each tool does to it. |
| `src/storage` | Opening and saving. `SpriteSource` is the interface a GitHub version will implement in phase 2. |
| `src/ui` | React components, and `Stage`, which draws the canvas and reads touches. |

State lives in signals. A component that reads one calls `useSignals()` first, so that it updates when the signal changes.

## Desktop shortcuts

B pencil, E eraser, G fill, L line, R box, C circle, T text, I eyedropper, H move, `[` `]` size, `,` `.` frame, `+` `-` `0` zoom, Space to pan, Ctrl+Z, Ctrl+Shift+Z, Ctrl+S.
