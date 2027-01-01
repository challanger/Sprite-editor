import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { frameOrigin, layout } from '../core/grid';
import { span, type View } from '../core/tiles';
import { toCanvas } from '../storage/images';
import { editor, panel, say, sheetCanvas } from './app-state';
import { Icon } from './icons';

const EASY_TAP = 40; // screen pixels a tile needs to be hit with a finger

export function addRow(): void {
  const problem = editor.addTileRow();
  if (problem) say(problem);
}

/** "Tile 5", or "2 × 2 tiles". */
export function nameOf({ frame, block: { across, down } }: Required<View>): string {
  return across * down === 1 ? `Tile ${frame}` : `${across} × ${down} tiles`;
}
export const openName = () => nameOf(editor.view);
export const columnsNow = () => layout(editor.doc.sheet.width, editor.doc.sheet.height, editor.grid).columns;

/** A small picture of the open tile or block. */
export function OpenTiles() {
  useSignals();
  const ref = useRef<HTMLCanvasElement>(null);
  const [rev, frame, block] = [editor.rev.value, editor.frame.value, editor.block.value];
  useEffect(() => { toCanvas(editor.current(), ref.current!); }, [rev, frame, block]);
  return <canvas ref={ref} className="checker" />;
}

function placeOf({ frame, block: { across, down } }: Required<View>): string {
  if (across * down > 1) return `From tile ${frame}`;
  const columns = columnsNow();
  return `Row ${Math.floor(frame / columns) + 1}, column ${(frame % columns) + 1}`;
}

/** Takes the place of the frame strip, which would be far too long for a tile set. */
export function TileBar() {
  useSignals();
  void editor.rev.value;
  const name = openName();
  const where = placeOf(editor.view);
  return (
    <div className="frames">
      <button type="button" className="tile-now" aria-label={`Choose tiles. Open now: ${name}, ${where}`} onClick={() => { panel.value = 'tiles'; }}>
        <OpenTiles /><span><strong>{name}</strong><small>{where}</small></span>
      </button>
      <button type="button" aria-label="Repeat the picture around itself" aria-pressed={editor.repeat.value} onClick={() => { editor.repeat.value = !editor.repeat.value; }}>Repeat</button>
      <button type="button" className="icon" aria-label="Tile actions" onClick={() => { panel.value = 'frame'; }}><Icon name="more" /></button>
    </div>
  );
}

/** Opens tiles for drawing. */
export function TilePicker({ onPick }: { onPick?: () => void }) {
  useSignals();
  return (
    <TileSheet view={{ frame: editor.frame.value, block: editor.block.value }} choose={(v) => editor.open(v)} onPick={onPick}>
      <button type="button" onClick={addRow}>Add a row</button>
    </TileSheet>
  );
}

interface SheetProps { view: Required<View>; choose: (v: Required<View>) => void; onPick?: () => void; children: ReactNode }
/** The whole sheet, where a tap chooses a tile. For a block, two taps mark opposite corners. */
export function TileSheet({ view, choose, onPick, children }: SheetProps) {
  useSignals();
  const rev = editor.rev.value;
  const { frame: now, block: { across: wide, down: tall } } = view;
  const { grid, doc: { sheet } } = editor;
  const { width, height } = sheet;
  const { columns, rows } = layout(width, height, grid);
  const [across, down] = [grid.frameWidth + grid.spacing, grid.frameHeight + grid.spacing];
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scale = useSignal(1);
  const several = useSignal(false);
  const first = useSignal<number | null>(null); // the corner tapped first
  const s = scale.value;

  const whole = () => Math.min(box.current!.clientWidth / width, 96 / grid.frameWidth);
  useEffect(() => {
    // A dialog has no width until it opens, which is after this runs.
    const sized = new ResizeObserver(() => {
      if (!box.current?.clientWidth) return;
      scale.value = Math.max(whole(), EASY_TAP / Math.min(grid.frameWidth, grid.frameHeight));
      sized.disconnect();
    });
    sized.observe(box.current!);
    return () => sized.disconnect();
  }, [width, grid.frameWidth, grid.frameHeight]);
  useEffect(() => {
    const el = canvas.current!;
    el.width = width; // also clears it
    el.height = height;
    el.getContext('2d')!.drawImage(sheetCanvas(), 0, 0);
  }, [rev, width, height]);
  const spot = frameOrigin(width, grid, now);
  // Keeps the open tile in sight, scrolling only the sheet and not the page around it.
  useEffect(() => {
    const el = box.current!;
    const reach = (at: number, size: number, from: number, room: number) => (at < from || at + size > from + room ? at + size / 2 - room / 2 : from);
    el.scrollLeft = reach(spot.x * s, grid.frameWidth * s, el.scrollLeft, el.clientWidth);
    el.scrollTop = reach(spot.y * s, grid.frameHeight * s, el.scrollTop, el.clientHeight);
  }, [now, s, height]);

  const zoom = (by: number) => { scale.value = Math.max(Math.min(whole(), s), Math.min(128 / Math.min(grid.frameWidth, grid.frameHeight), s * by)); };
  const click = (e: MouseEvent<HTMLButtonElement>) => {
    if (e.detail) { // 0 when it comes from the keyboard, where the arrows have chosen already
      const at = e.currentTarget.getBoundingClientRect();
      const along = (px: number, pitch: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor((px / s - grid.margin) / pitch)));
      const tile = along(e.clientY - at.top, down, rows) * columns + along(e.clientX - at.left, across, columns);
      if (e.shiftKey) choose(span(now, tile, columns));
      else if (several.value && first.value !== null) {
        choose(span(first.value, tile, columns));
        first.value = null;
      } else {
        choose(span(tile, tile, columns));
        if (several.value) {
          first.value = tile;
          return;
        }
      }
    }
    onPick?.();
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const [dx, dy] = step;
    if (e.shiftKey) {
      // Grows or shrinks the block at its bottom right corner.
      const w = Math.max(1, Math.min(columns - (now % columns), wide + dx));
      const h = Math.max(1, Math.min(rows - Math.floor(now / columns), tall + dy));
      choose({ frame: now, block: { across: w, down: h } });
    } else {
      const to = now + dx + dy * columns;
      if (to >= 0 && to < grid.count) choose(span(to, to, columns));
    }
  };
  const line = 'rgb(20 20 26 / .45) 1px, transparent 1px';
  return (
    <div className="tile-picker">
      <div className="heading">
        <p role="status">{nameOf(view)}<small>{!several.value ? placeOf(view) : first.value === null ? 'Tap the first corner' : 'Now tap the opposite corner'}</small></p>
        <span>
          <button type="button" className="icon" aria-label="Smaller tiles" onClick={() => zoom(1 / 1.5)}><Icon name="minus" /></button>
          <button type="button" className="icon" aria-label="Larger tiles" onClick={() => zoom(1.5)}><Icon name="plus" /></button>
          <button type="button" className="icon" aria-label="Fit the width" onClick={() => { scale.value = whole(); }}><Icon name="fit" /></button>
        </span>
      </div>
      <div className="tile-sheet" ref={box}>
        <button type="button" className="checker" aria-label={`Tile sheet, ${columns} across and ${rows} down. Chosen now: ${nameOf(view)}. The arrow keys choose another tile, and with Shift they choose several.`}
          style={{ width: width * s, height: height * s }} onClick={click} onKeyDown={key}>
          <canvas ref={canvas} style={{ imageRendering: s < 1 ? 'auto' : 'pixelated' }} />
          {across * s >= 12 && <i style={{
            left: grid.margin * s, top: grid.margin * s, width: columns * across * s, height: rows * down * s,
            backgroundImage: `linear-gradient(to right, ${line}), linear-gradient(${line})`, backgroundSize: `${across * s}px ${down * s}px`,
          }} />}
          <i className="tile-mark" style={{ left: spot.x * s, top: spot.y * s, width: (wide * across - grid.spacing) * s, height: (tall * down - grid.spacing) * s }} />
        </button>
      </div>
      <div className="choice">
        <button type="button" aria-pressed={several.value} onClick={() => { several.value = !several.value; first.value = null; }}>Several tiles</button>
        {children}
      </div>
    </div>
  );
}
