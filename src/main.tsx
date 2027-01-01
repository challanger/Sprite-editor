import { effect } from '@preact/signals-core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { sampleSprite } from './sample';
import { loadDraft, saveDraft } from './storage/draft';
import { App } from './ui/App';
import { CrashGuard, CrashScreen } from './ui/Crash';
import { loadFonts } from './ui/fonts';
import { editor } from './ui/app-state';
import './style.css';

const root = createRoot(document.getElementById('app')!);

async function start(): Promise<void> {
  const [draft] = await Promise.all([loadDraft().catch(() => undefined), loadFonts()]);
  if (draft) editor.load(draft.sheet, draft.grid, draft.fileName, draft.unsaved, draft.animations, draft.origin);
  else {
    const { sheet, grid } = sampleSprite();
    editor.load(sheet, grid, 'slime.png');
  }
  root.render(<StrictMode><CrashGuard><App /></CrashGuard></StrictMode>);

  let timer = 0;
  let askedToKeep = false;
  const save = () => {
    clearTimeout(timer);
    timer = 0;
    const { sheet, grid, animations } = editor.doc;
    saveDraft({ sheet, grid, fileName: editor.fileName.value, unsaved: editor.unsaved.value, animations, origin: editor.origin.value }).catch(() => {});
    // Without this the browser may throw the draft away when the device runs low on space.
    if (!askedToKeep && editor.unsaved.value) void navigator.storage?.persist?.().catch(() => false);
    askedToKeep ||= editor.unsaved.value;
  };
  let first = true;
  effect(() => {
    void [editor.rev.value, editor.fileName.value, editor.unsaved.value, editor.origin.value];
    if (first) { first = false; return; }
    clearTimeout(timer);
    timer = window.setTimeout(save, 400);
  });
  // Phones may close a tab in the background without warning, so write any waiting change at once.
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) save(); });
}

start().catch((e: unknown) => {
  console.error(e);
  root.render(<CrashScreen />);
});

// Keeps a copy of the editor for use without a connection. The one-file build and `npm run dev` have no worker.
if (import.meta.env.PROD && import.meta.env.MODE !== 'single' && !window.claude)
  void navigator.serviceWorker?.register('./sw.js').catch(() => {});
