import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef } from 'react';
import { describe as describeAnimations } from '../core/animationFile';
import { checkSize, frameOrigin, gridFor, layout, leftover, type FrameSize } from '../core/grid';
import type { Pending } from '../state/editor';
import { toCanvas } from '../storage/images';
import { editor } from './app-state';
import { Dialog } from './Dialog';

const FIELDS = [['frameWidth', 'Frame width'], ['frameHeight', 'Frame height'], ['margin', 'Margin'], ['spacing', 'Spacing']] as const;
const describe = (n: number) => (n === 1 ? 'Single picture' : `${n} frames`);

/** Shows how the image would be cut up, and lets the user accept a guess or type their own size. */
export function FrameSetup({ pending }: { pending: Pending }) {
  useSignals();
  const { sheet, guesses, isNew } = pending;
  const pick = ({ frameWidth, frameHeight, margin, spacing }: FrameSize): FrameSize => ({ frameWidth, frameHeight, margin, spacing });
  const size = useSignal<FrameSize>(pick(guesses[0].grid));
  const canvas = useRef<HTMLCanvasElement>(null);
  const error = checkSize(sheet.width, sheet.height, size.value);
  const { columns, rows } = error ? { columns: 0, rows: 0 } : layout(sheet.width, sheet.height, size.value);
  const rest = error ? { x: 0, y: 0 } : leftover(sheet.width, sheet.height, size.value);

  useEffect(() => {
    const el = canvas.current!;
    const wrap = el.parentElement!;
    const room = Math.min(260, window.innerHeight * 0.28);
    const scale = Math.min(wrap.clientWidth / sheet.width, room / sheet.height, 12);
    const dpr = window.devicePixelRatio || 1;
    const [w, h] = [sheet.width * scale, sheet.height * scale];
    el.width = Math.ceil(w * dpr);
    el.height = Math.ceil(h * dpr);
    el.style.width = `${w}px`;
    el.style.height = `${h}px`;
    const ctx = el.getContext('2d')!;
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = scale < 1;
    ctx.drawImage(toCanvas(sheet), 0, 0, w, h);
    if (error) return;
    const grid = gridFor(sheet.width, sheet.height, size.value);
    for (const [width, color] of [[3, 'rgba(255,255,255,.85)'], [1.25, '#c2185b']] as const) {
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let i = 0; i < grid.count; i++) {
        const o = frameOrigin(sheet.width, grid, i);
        ctx.rect(o.x * scale, o.y * scale, grid.frameWidth * scale, grid.frameHeight * scale);
      }
      ctx.stroke();
    }
  }, [size.value, sheet, error]);

  const keeps = !error && editor.keepsAnimations(size.value);
  const same = (g: FrameSize) => FIELDS.every(([k]) => g[k] === size.value[k]);
  return (
    <Dialog title={isNew ? 'Check the frames' : 'Frame size'} onClose={() => { editor.pending.value = null; }} className="setup">
      <p className="file">{pending.fileName}, {sheet.width} × {sheet.height} pixels</p>
      <div className="sheet"><canvas ref={canvas} className="checker" aria-label="The image with the frame borders drawn on it" /></div>
      <p className="result" role="status">
        {error ?? (columns * rows === 1 && !rest.x && !rest.y ? 'One frame, the whole picture'
          : `${columns * rows} ${columns * rows === 1 ? 'frame' : 'frames'} of ${size.value.frameWidth} × ${size.value.frameHeight}, ${columns} across and ${rows} down`)}
      </p>
      {(rest.x > 0 || rest.y > 0) && <p className="warn">
        {[rest.x > 0 && `${rest.x} pixels on the right`, rest.y > 0 && `${rest.y} pixels at the bottom`].filter(Boolean).join(' and ')} fall outside every frame. They are kept, but you cannot draw there.
      </p>}
      <h3>{isNew ? 'Best guesses' : 'Suggestions'}</h3>
      <div className="guesses" role="group" aria-label="Suggested frame sizes">
        {guesses.map(({ grid, reason }) => (
          <button type="button" key={FIELDS.map(([k]) => grid[k]).join()} aria-pressed={same(grid)} onClick={() => { size.value = pick(grid); }}>
            <strong>{describe(grid.count)}</strong>
            <span>{grid.frameWidth} × {grid.frameHeight}{grid.spacing ? `, ${grid.spacing} px gaps` : ''}</span>
            <small>{reason}</small>
          </button>
        ))}
      </div>
      <h3>Custom size</h3>
      <div className="numbers">
        {FIELDS.map(([key, label]) => (
          <label className="field" key={key}>{label}
            <input id={key} type="number" inputMode="numeric" min={key.startsWith('frame') ? 1 : 0} value={Number.isNaN(size.value[key]) ? '' : size.value[key]}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => { size.value = { ...size.value, [key]: e.currentTarget.valueAsNumber }; }} />
          </label>
        ))}
      </div>
      {pending.info && (keeps
        ? <p className="found">Animations {pending.info.from === 'file' ? 'in the JSON file' : 'remembered from your last save'}: {describeAnimations(pending.info.animations)}.</p>
        : <p className="warn">The saved animations were made for other frames, so they are left out at this size.</p>)}
      {!isNew && !keeps && editor.doc.animations.length > 0 && <p className="warn">This changes the frame numbers, so it removes your named animations. Undo brings them back.</p>}
      {isNew && editor.unsaved.value && <p className="warn">Your changes to {editor.fileName.value} are not saved. Opening this image replaces them.</p>}
      <div className="footer">
        <button type="button" onClick={() => { editor.pending.value = null; }}>Cancel</button>
        <button type="button" className="primary" disabled={!!error} onClick={() => editor.approve(size.value)}>
          {columns * rows === 1 ? 'Use as one picture' : 'Use these frames'}</button>
      </div>
    </Dialog>
  );
}
