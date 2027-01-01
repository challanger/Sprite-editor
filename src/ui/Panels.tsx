import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { phaserCode } from '../core/phaser';
import { editor, openFile, panel, saveFile, say } from './app-state';
import { ColorPanel } from './Color';
import { Dialog } from './Dialog';
import { FramePanel, PreviewPanel } from './Frames';
import { SwapPanel } from './Swap';
import { FrameSetup } from './FrameSetup';

const close = () => { panel.value = null; };

function Menu() {
  useSignals();
  return (
    <div className="menu">
      <button type="button" onClick={() => { close(); void openFile(); }}>Open image</button>
      <button type="button" onClick={() => { panel.value = 'new'; }}>New sprite</button>
      <button type="button" onClick={() => { panel.value = 'swap'; }}>Swap a colour</button>
      <button type="button" onClick={() => { close(); void saveFile(); }}>Save as PNG</button>
      <button type="button" onClick={() => { close(); editor.reviewFrames(); }}>Change frame size</button>
      <button type="button" onClick={() => { panel.value = 'phaser'; }}>Phaser code</button>
      <label className="field">File name
        <input id="file-name" defaultValue={editor.fileName.value} autoCapitalize="off" spellCheck={false}
          onBlur={(e) => { editor.fileName.value = e.currentTarget.value.trim() || 'sprite.png'; }} />
      </label>
      <p className="hint">Your work is kept in this browser as you go. Save it to get the PNG for your game.</p>
    </div>
  );
}

function NewSprite() {
  useSignals();
  const width = useSignal(32);
  const height = useSignal(32);
  const count = useSignal(4);
  const ok = [width, height, count].every((s) => Number.isInteger(s.value) && s.value >= 1)
    && width.value <= 512 && height.value <= 512 && count.value <= 64 && width.value * count.value <= 4096;
  return (
    <form className="new" onSubmit={(e) => { e.preventDefault(); if (ok) { editor.create(width.value, height.value, count.value); close(); } }}>
      <div className="choice" role="group" aria-label="Common sizes">
        {[16, 32, 48, 64].map((n) => (
          <button type="button" key={n} aria-pressed={width.value === n && height.value === n} onClick={() => { width.value = height.value = n; }}>{n} × {n}</button>
        ))}
      </div>
      <div className="numbers">
        {([['Width', width], ['Height', height], ['Frames', count]] as const).map(([label, s]) => (
          <label className="field" key={label}>{label}
            <input id={`new-${label.toLowerCase()}`} type="number" inputMode="numeric" min={1} value={Number.isNaN(s.value) ? '' : s.value}
              onChange={(e) => { s.value = e.currentTarget.valueAsNumber; }} />
          </label>
        ))}
      </div>
      {!ok && <p className="warn">Frames can be up to 512 × 512, with up to 64 frames and 4096 pixels across in total.</p>}
      {editor.unsaved.value && <p className="warn">Your changes to {editor.fileName.value} are not saved. A new sprite replaces them.</p>}
      <div className="footer"><button type="button" onClick={close}>Cancel</button><button className="primary" disabled={!ok}>Create</button></div>
    </form>
  );
}

function Phaser() {
  useSignals();
  const code = phaserCode(editor.fileName.value, editor.grid, editor.playing.value, editor.fps.value, editor.loop.value);
  const copy = () => navigator.clipboard.writeText(code).then(() => say('Copied'), () => say('Copying is blocked here. Select the text instead.'));
  return (
    <div>
      <p className="hint">Loads this sheet in Phaser 3, with the frames and speed set in the preview.</p>
      <pre tabIndex={0}>{code}</pre>
      <div className="footer"><button type="button" className="primary" onClick={copy}>Copy code</button></div>
    </div>
  );
}

const PANELS = {
  menu: ['Sprite', Menu], new: ['New sprite', NewSprite], color: ['Colour', ColorPanel],
  preview: ['Preview', PreviewPanel], frame: ['Frame', FramePanel], phaser: ['Phaser code', Phaser], swap: ['Swap a colour', SwapPanel],
} as const;

export function Panels() {
  useSignals();
  if (editor.pending.value) return <FrameSetup key={editor.pending.value.fileName} pending={editor.pending.value} />;
  if (!panel.value) return null;
  const [title, Body] = PANELS[panel.value];
  return <Dialog key={panel.value} title={panel.value === 'frame' ? `Frame ${editor.frame.value}` : title} onClose={close} className={panel.value}><Body /></Dialog>;
}
