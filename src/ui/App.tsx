import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef } from 'react';
import { flipHorizontal, flipVertical, rotate } from '../core/raster';
import { sameView } from '../core/tiles';
import type { Tool } from '../state/editor';
import { cell, editor, openFile, openFiles, panel, wide } from './app-state';
import { ColorBar, ColorPanel } from './Color';
import { allowedSize, fonts, sizesOf } from './fonts';
import { FrameStrip, PreviewPanel } from './Frames';
import { account, blockedHere, saveSprite } from './github-state';
import { Icon } from './icons';
import { Notice } from './Notice';
import { Panels } from './Panels';
import { Stage } from './stage';
import { Start } from './Start';
import { TileBar, TilePicker } from './Tiles';

const TOOLS: [Tool, string, string][] = [
  ['pencil', 'Pencil', 'b'], ['eraser', 'Eraser', 'e'], ['fill', 'Fill', 'g'], ['select', 'Select', 's'], ['line', 'Line', 'l'], ['rect', 'Box', 'r'],
  ['ellipse', 'Circle', 'c'], ['text', 'Text', 't'], ['picker', 'Pick colour', 'i'], ['hand', 'Move view', 'h'],
];
const SIZES = [1, 2, 3, 4, 6, 8, 12, 16];

function TopBar() {
  useSignals();
  return (
    <header className="top">
      <button type="button" className="icon" aria-label="Menu" onClick={() => { panel.value = 'menu'; }}><Icon name="menu" /></button>
      <button type="button" className="icon" aria-label="Open image" onClick={() => { if (account.value && !blockedHere) panel.value = 'github-open'; else void openFile(); }}><Icon name="open" /></button>
      <h1>{editor.fileName.value}{editor.unsaved.value && <span aria-label=", not saved"> •</span>}</h1>
      <button type="button" className="icon" aria-label="Undo" disabled={!editor.canUndo.value} onClick={() => editor.undo()}><Icon name="undo" /></button>
      <button type="button" className="icon" aria-label="Redo" disabled={!editor.canRedo.value} onClick={() => editor.redo()}><Icon name="redo" /></button>
      {!wide.value && !editor.tiles.value && <button type="button" className="icon" aria-label="Preview animation" onClick={() => { panel.value = 'preview'; }}><Icon name="play" /></button>}
      {editor.tiles.value && <button type="button" className="icon" aria-label="Try tiles together" title="Try tiles together" onClick={() => { panel.value = 'board'; }}><Icon name="layers" /></button>}
      <button type="button" className="icon main" aria-label="Save" onClick={() => saveSprite()}><Icon name="save" /></button>
    </header>
  );
}

function StageView() {
  useSignals();
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | undefined>(undefined);
  const zoom = useSignal(1);
  useEffect(() => {
    const s = new Stage(canvas.current!, editor);
    stage.current = s;
    s.onZoom = (z) => { zoom.value = z; };
    s.fit();
    const typing = (e: Event) => e.target instanceof HTMLElement && !!e.target.closest('input, select, dialog');
    const down = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (key === 'z') { e.preventDefault(); if (e.shiftKey) editor.redo(); else editor.undo(); }
        if (key === 'y') { e.preventDefault(); editor.redo(); }
        if (key === 'a') { e.preventDefault(); editor.selectAll(); }
        if (key === 'c') editor.copy();
        if (key === 'x') editor.cut();
        if (key === 'v') editor.pasteCopy();
        if (key === 's') { e.preventDefault(); saveSprite(); }
        return;
      }
      if (e.altKey) return;
      const tool = TOOLS.find(([, , k]) => k === key);
      const bigger = (by: number) => SIZES[Math.max(0, Math.min(SIZES.length - 1, SIZES.indexOf(editor.size.value) + by))];
      const step = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[key];
      const text = editor.activeText.value;
      const area = editor.activeSelection.value;
      if (text && step) { e.preventDefault(); editor.editText({ x: text.x + step[0], y: text.y + step[1] }); }
      else if (text && (key === 'delete' || key === 'backspace')) { e.preventDefault(); editor.deleteText(); }
      else if (text && key === 'escape') editor.selectText(null);
      else if (area && step) { e.preventDefault(); editor.moveSelection(step[0], step[1]); }
      else if (area && (key === 'delete' || key === 'backspace')) { e.preventDefault(); editor.deleteSelection(); }
      else if (area && key === 'escape') editor.deselect();
      else if (key === ' ') { if (!(e.target instanceof HTMLButtonElement)) { e.preventDefault(); s.spaceHeld = true; } }
      else if (tool) editor.tool.value = tool[0];
      else if (key === '[') editor.size.value = bigger(-1);
      else if (key === ']') editor.size.value = bigger(1);
      else if (key === ',') editor.select(editor.frame.value - 1);
      else if (key === '.') editor.select(editor.frame.value + 1);
      else if (key === '+' || key === '=') s.zoom(1.5);
      else if (key === '-') s.zoom(1 / 1.5);
      else if (key === '0') s.fit();
    };
    const up = (e: KeyboardEvent) => { if (e.key === ' ') s.spaceHeld = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { s.destroy(); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);
  return (
    <main className="stage">
      <canvas ref={canvas} id="stage" aria-label="Drawing area" data-tool={editor.tool.value} />
      <div className="zoom" role="group" aria-label="Zoom">
        <button type="button" className="icon" aria-label="Zoom out" onClick={() => stage.current!.zoom(1 / 1.5)}><Icon name="minus" /></button>
        <output aria-label="Zoom level">{Math.round(zoom.value * 100)}%</output>
        <button type="button" className="icon" aria-label="Zoom in" onClick={() => stage.current!.zoom(1.5)}><Icon name="plus" /></button>
        <button type="button" className="icon" aria-label="Fit to screen" onClick={() => stage.current!.fit()}><Icon name="fit" /></button>
      </div>
      <Notice />
    </main>
  );
}

function Toggle({ on, label, set }: { on: boolean; label: string; set: (on: boolean) => void }) {
  useSignals();
  return <button type="button" aria-pressed={on} onClick={() => set(!on)}>{label}</button>;
}

function TextOptions() {
  useSignals();
  const active = editor.activeText.value;
  void editor.rev.value;
  const others = !active && editor.doc.texts.some((t) => sameView(t, editor.view));
  return (
    <>
      <input id="text" aria-label={active ? 'Edit the selected text' : 'Text to add'} value={editor.text.value} maxLength={40}
        autoComplete="off" onChange={(e) => editor.editText({ text: e.currentTarget.value })}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      <select id="font" aria-label="Font" value={editor.font.value}
        onChange={(e) => { const font = e.currentTarget.value; editor.editText({ font, size: allowedSize(font, editor.textSize.value) }); }}>
        {fonts().map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
      <select id="font-size" aria-label="Font size" value={editor.textSize.value} onChange={(e) => editor.editText({ size: Number(e.currentTarget.value) })}>
        {sizesOf(editor.font.value).map(({ size, sharp }) => <option key={size} value={size}>{size} px{sharp ? ' (sharpest)' : ''}</option>)}
      </select>
      {active && <>
        <button type="button" onClick={() => editor.selectText(null)}>Done</button>
        <button type="button" onClick={() => editor.deleteText()}>Delete text</button>
      </>}
      {others && <p>Tap a text to edit or move it</p>}
    </>
  );
}

function SelectOptions() {
  useSignals();
  const area = editor.activeSelection.value;
  const paste = editor.clipboard.value && <button type="button" onClick={() => editor.pasteCopy()}>Paste</button>;
  if (!area) return (
    <>
      {paste}
      <button type="button" onClick={() => editor.selectAll()}>Select all</button>
      <p>Drag to select an area</p>
    </>
  );
  return (
    <>
      <button type="button" onClick={() => editor.copy()}>Copy</button>
      {paste}
      <button type="button" onClick={() => editor.cut()}>Cut</button>
      <button type="button" onClick={() => editor.deleteSelection()}>Delete</button>
      <button type="button" aria-label="Flip selection left–right" onClick={() => editor.transformSelection(flipHorizontal)}>Flip ↔</button>
      <button type="button" aria-label="Flip selection up–down" onClick={() => editor.transformSelection(flipVertical)}>Flip ↕</button>
      <button type="button" onClick={() => editor.transformSelection(rotate)}>Rotate</button>
      <button type="button" onClick={() => editor.deselect()}>Deselect</button>
    </>
  );
}

/** Settings for the chosen tool. */
function Options() {
  useSignals();
  const tool = editor.tool.value;
  const mirror = editor.mirror.value;
  const shape = tool === 'rect' || tool === 'ellipse';
  const brush = shape ? !editor.filled.value : ['pencil', 'eraser', 'line'].includes(tool);
  return (
    <div className="options strip" role="group" aria-label={`${TOOLS.find(([t]) => t === tool)![1]} settings`}>
      {shape && <>
        <Toggle on={editor.filled.value} label="Filled" set={(v) => { editor.filled.value = v; }} />
        <Toggle on={editor.equal.value} label={tool === 'rect' ? 'Square' : 'Perfect circle'} set={(v) => { editor.equal.value = v; }} />
      </>}
      {tool === 'fill' && <>
        <Toggle on={editor.connected.value} label="Touching area" set={() => { editor.connected.value = true; }} />
        <Toggle on={!editor.connected.value} label="Every matching pixel" set={() => { editor.connected.value = false; }} />
        <button type="button" onClick={() => { panel.value = 'swap'; }}>Swap in all {cell()}s…</button>
      </>}
      {tool === 'text' && <TextOptions />}
      {tool === 'select' && <SelectOptions />}
      {tool === 'picker' && <p>Tap a pixel to use its colour</p>}
      {tool === 'hand' && <p>Drag to move. Two fingers work with any tool.</p>}
      {brush && <span className="sizes" role="group" aria-label="Size in pixels">
        {SIZES.map((n) => (
          <button type="button" key={n} aria-label={`Size ${n}`} aria-pressed={editor.size.value === n} onClick={() => { editor.size.value = n; }}>{n}</button>
        ))}
      </span>}
      {(brush || shape) && <>
        <Toggle on={mirror.x} label="Mirror ↔" set={(x) => { editor.mirror.value = { ...mirror, x }; }} />
        <Toggle on={mirror.y} label="Mirror ↕" set={(y) => { editor.mirror.value = { ...mirror, y }; }} />
      </>}
      {!editor.tiles.value && <Toggle on={editor.onion.value} label="Show previous frame" set={(v) => { editor.onion.value = v; }} />}
    </div>
  );
}

export function App() {
  useSignals();
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      void openFiles([...(e.dataTransfer?.files ?? [])].map((file) => ({ name: file.name, blob: file })));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);
  if (!editor.opened.value) return <><Start /><Panels /></>;
  return (
    <div className="app">
      <TopBar />
      <StageView />
      {editor.tiles.value ? <TileBar /> : <FrameStrip />}
      <Options />
      <ColorBar />
      <nav className="tools" aria-label="Tools">
        {TOOLS.map(([id, label, key]) => (
          <button type="button" key={id} data-tool={id} aria-label={label} title={`${label} (${key.toUpperCase()})`} aria-pressed={editor.tool.value === id}
            onClick={() => { editor.tool.value = id; }}><Icon name={id} /></button>
        ))}
      </nav>
      {wide.value && <aside>
        <section aria-label="Colour"><h2>Colour</h2><ColorPanel /></section>
        {editor.tiles.value ? <section aria-label="Tiles"><h2>Tiles</h2><TilePicker /></section>
          : <section aria-label="Preview"><h2>Preview</h2><PreviewPanel /></section>}
      </aside>}
      <Panels />
    </div>
  );
}
