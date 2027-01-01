import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef, type KeyboardEvent, type MouseEvent } from 'react';
import { frameOrigin, layout } from '../core/grid';
import { editor, panel, say, sheetCanvas } from './app-state';
import { Thumb } from './Frames';
import { Icon } from './icons';

const EASY_TAP = 40; // screen pixels a tile needs to be hit with a finger

export function addRow(): void {
  const problem = editor.addTileRow();
  if (problem) say(problem);
}

function place(n: number): string {
  const { columns } = layout(editor.doc.sheet.width, editor.doc.sheet.height, editor.grid);
  return `Row ${Math.floor(n / columns) + 1}, column ${(n % columns) + 1}`;
}

/** Takes the place of the frame strip, which would be far too long for a tile set. */
export function TileBar() {
  useSignals();
  void editor.rev.value;
  const now = editor.frame.value;
  return (
    <div className="frames">
      <button type="button" className="tile-now" aria-label={`Choose a tile. Tile ${now} is open.`} onClick={() => { panel.value = 'tiles'; }}>
        <Thumb frame={now} /><span><strong>Tile {now}</strong><small>{place(now)}</small></span>
      </button>
      <button type="button" aria-label="Repeat the tile around itself" aria-pressed={editor.repeat.value} onClick={() => { editor.repeat.value = !editor.repeat.value; }}>Repeat</button>
      <button type="button" className="icon" aria-label="Tile actions" onClick={() => { panel.value = 'frame'; }}><Icon name="more" /></button>
    </div>
  );
}

/** The whole sheet, where a tap on a tile opens it. */
export function TilePicker({ onPick }: { onPick?: () => void }) {
  useSignals();
  const rev = editor.rev.value;
  const now = editor.frame.value;
  const { grid, doc: { sheet } } = editor;
  const { width, height } = sheet;
  const { columns, rows } = layout(width, height, grid);
  const [across, down] = [grid.frameWidth + grid.spacing, grid.frameHeight + grid.spacing];
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scale = useSignal(1);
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
      editor.select(along(e.clientY - at.top, down, rows) * columns + along(e.clientX - at.left, across, columns));
    }
    onPick?.();
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    if (now + by >= 0 && now + by < grid.count) editor.select(now + by);
  };
  const line = 'rgb(20 20 26 / .45) 1px, transparent 1px';
  return (
    <div className="tile-picker">
      <div className="heading">
        <p role="status">Tile {now}<small>{place(now)}</small></p>
        <span>
          <button type="button" className="icon" aria-label="Smaller tiles" onClick={() => zoom(1 / 1.5)}><Icon name="minus" /></button>
          <button type="button" className="icon" aria-label="Larger tiles" onClick={() => zoom(1.5)}><Icon name="plus" /></button>
          <button type="button" className="icon" aria-label="Fit the width" onClick={() => { scale.value = whole(); }}><Icon name="fit" /></button>
        </span>
      </div>
      <div className="tile-sheet" ref={box}>
        <button type="button" className="checker" aria-label={`Tile sheet, ${columns} across and ${rows} down. Tile ${now} is open. The arrow keys choose another.`}
          style={{ width: width * s, height: height * s }} onClick={click} onKeyDown={key}>
          <canvas ref={canvas} style={{ imageRendering: s < 1 ? 'auto' : 'pixelated' }} />
          {across * s >= 12 && <i style={{
            left: grid.margin * s, top: grid.margin * s, width: columns * across * s, height: rows * down * s,
            backgroundImage: `linear-gradient(to right, ${line}), linear-gradient(${line})`, backgroundSize: `${across * s}px ${down * s}px`,
          }} />}
          <i className="tile-mark" style={{ left: spot.x * s, top: spot.y * s, width: grid.frameWidth * s, height: grid.frameHeight * s }} />
        </button>
      </div>
      <button type="button" onClick={addRow}>Add a row at the end</button>
    </div>
  );
}
