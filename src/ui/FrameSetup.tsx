import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef } from 'react';
import { describe as describeAnimations } from '../core/animationFile';
import { checkSize, frameOrigin, gridFor, layout, leftover, type FrameSize } from '../core/grid';
import { phaserAgrees } from '../core/tiles';
import type { Pending } from '../state/editor';
import { toCanvas } from '../storage/images';
import { editor } from './app-state';
import { Dialog } from './Dialog';

const FIELDS = [['frameWidth', 'width'], ['frameHeight', 'height'], ['margin', 'Margin'], ['spacing', 'Spacing']] as const;

/** Shows how the image would be cut up, and lets the user accept a guess or type their own size. */
export function FrameSetup({ pending }: { pending: Pending }) {
  useSignals();
  const { sheet, isNew } = pending;
  const tiles = useSignal(pending.tiles);
  const guesses = tiles.value ? pending.tileGuesses : pending.guesses;
  const word = tiles.value ? 'tile' : 'frame';
  const Word = tiles.value ? 'Tile' : 'Frame';
  const describe = (n: number) => (n === 1 ? 'Single picture' : `${n} ${word}s`);
  const pick = ({ frameWidth, frameHeight, margin, spacing }: FrameSize): FrameSize => ({ frameWidth, frameHeight, margin, spacing });
  const size = useSignal<FrameSize>(pick(guesses[0].grid));
  const canvas = useRef<HTMLCanvasElement>(null);
  const error = checkSize(sheet.width, sheet.height, size.value, tiles.value);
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

  const keeps = !error && editor.keepsAnimations(size.value, tiles.value);
  const same = (g: FrameSize) => FIELDS.every(([k]) => g[k] === size.value[k]);
  const use = (next: boolean) => {
    if (next === tiles.value) return;
    const untouched = same(guesses[0].grid); // a size the user chose stays
    tiles.value = next;
    if (untouched) size.value = pick((next ? pending.tileGuesses : pending.guesses)[0].grid);
  };
  return (
    <Dialog title={isNew ? `Check the ${word}s` : `${Word} size`} onClose={() => { editor.pending.value = null; }} className="setup">
      <p className="file">{pending.fileName}, {sheet.width} × {sheet.height} pixels</p>
      <div className="choice" role="group" aria-label="What this picture is">
        <button type="button" aria-pressed={!tiles.value} onClick={() => use(false)}>Sprite</button>
        <button type="button" aria-pressed={tiles.value} onClick={() => use(true)}>Tile set</button>
      </div>
      <div className="sheet"><canvas ref={canvas} className="checker" aria-label="The image with the borders drawn on it" /></div>
      <p className="result" role="status">
        {error ?? (columns * rows === 1 && !rest.x && !rest.y ? `One ${word}, the whole picture`
          : `${columns * rows} ${columns * rows === 1 ? word : `${word}s`} of ${size.value.frameWidth} × ${size.value.frameHeight}, ${columns} across and ${rows} down`)}
      </p>
      {(rest.x > 0 || rest.y > 0) && <p className="warn">
        {[rest.x > 0 && `${rest.x} pixels on the right`, rest.y > 0 && `${rest.y} pixels at the bottom`].filter(Boolean).join(' and ')} fall outside every {word}. They are kept, but you cannot draw there.
      </p>}
      {tiles.value && !error && !phaserAgrees(sheet.width, sheet.height, size.value) && <p className="warn">Phaser expects the margin on all four sides of a tile set. Without it, maps in the game show the wrong tiles.</p>}
      <h3>{isNew ? 'Best guesses' : 'Suggestions'}</h3>
      <div className="guesses" role="group" aria-label={`Suggested ${word} sizes`}>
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
          <label className="field" key={key}>{key.startsWith('frame') ? `${Word} ${label}` : label}
            <input id={key} type="number" inputMode="numeric" min={key.startsWith('frame') ? 1 : 0} value={Number.isNaN(size.value[key]) ? '' : size.value[key]}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => { size.value = { ...size.value, [key]: e.currentTarget.valueAsNumber }; }} />
          </label>
        ))}
      </div>
      {tiles.value && <p className="hint">Use the same size, margin and spacing as in Tiled. Opening it as a tile set changes nothing in the picture.</p>}
      {pending.info && (keeps
        ? <p className="found">Animations {pending.info.from === 'file' ? 'in the JSON file' : 'remembered from your last save'}: {describeAnimations(pending.info.animations)}.</p>
        : <p className="warn">{tiles.value ? 'A tile set has no animations, so the saved ones are left out.' : 'The saved animations were made for other frames, so they are left out at this size.'}</p>)}
      {!isNew && !keeps && editor.doc.animations.length > 0 && <p className="warn">{tiles.value ? 'A tile set has no animations, so this removes your named ones.' : 'This changes the frame numbers, so it removes your named animations.'} Undo brings them back.</p>}
      {isNew && editor.unsaved.value && <p className="warn">Your changes to {editor.fileName.value} are not saved. Opening this image replaces them.</p>}
      <div className="footer">
        <button type="button" onClick={() => { editor.pending.value = null; }}>Cancel</button>
        <button type="button" className="primary" disabled={!!error} onClick={() => editor.approve(size.value, tiles.value)}>
          {columns * rows === 1 ? `Use as one ${tiles.value ? 'tile' : 'picture'}` : `Use these ${word}s`}</button>
      </div>
    </Dialog>
  );
}
