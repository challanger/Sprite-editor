import { effect } from '@preact/signals-core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { sampleSprite } from './sample';
import { loadDraft, saveDraft } from './storage/draft';
import { App } from './ui/App';
import { loadFonts } from './ui/fonts';
import { editor } from './ui/app-state';
import './style.css';

async function start(): Promise<void> {
  await loadFonts();
  const draft = await loadDraft().catch(() => undefined);
  if (draft) editor.load(draft.sheet, draft.grid, draft.fileName, draft.unsaved, draft.animations);
  else {
    const { sheet, grid } = sampleSprite();
    editor.load(sheet, grid, 'slime.png');
  }
  createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>);

  let timer = 0;
  const save = () => {
    clearTimeout(timer);
    timer = 0;
    const { sheet, grid, animations } = editor.doc;
    saveDraft({ sheet, grid, fileName: editor.fileName.value, unsaved: editor.unsaved.value, animations }).catch(() => {});
  };
  let first = true;
  effect(() => {
    void [editor.rev.value, editor.fileName.value, editor.unsaved.value];
    if (first) { first = false; return; }
    clearTimeout(timer);
    timer = window.setTimeout(save, 400);
  });
  // Phones may close a tab in the background without warning, so write any waiting change at once.
  document.addEventListener('visibilitychange', () => { if (document.hidden && timer) save(); });
}

void start();
