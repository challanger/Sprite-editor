import { effect } from '@preact/signals-core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { sampleSprite } from './sample';
import { loadDraft, saveDraft } from './storage/draft';
import { App } from './ui/App';
import { editor } from './ui/app-state';
import './style.css';

async function start(): Promise<void> {
  const draft = await loadDraft().catch(() => undefined);
  if (draft) editor.load({ sheet: draft.sheet, grid: draft.grid }, draft.fileName, draft.unsaved);
  else editor.load(sampleSprite(), 'slime.png');
  createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>);

  let timer = 0;
  const save = () => {
    clearTimeout(timer);
    timer = 0;
    const { sheet, grid } = editor.doc;
    saveDraft({ sheet, grid, fileName: editor.fileName.value, unsaved: editor.unsaved.value }).catch(() => {});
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
