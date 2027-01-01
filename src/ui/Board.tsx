import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { cover, emptyBoard, isEmpty, MAX_BOARD, MIN_BOARD, place, resize, snap, takeOff, type Board, type Layer } from '../core/board';
import { linePoints, type Point } from '../core/draw';
import { frameOrigin } from '../core/grid';
import type { View } from '../core/tiles';
import { editor, panel, sheetCanvas } from './app-state';
import { Icon } from './icons';
import { columnsNow, nameOf, TileSheet } from './Tiles';

const SHARPEST = 128; // pixels a tile gets on the board's canvas at most, so that large tiles do not exhaust a phone
type Mode = Layer | 'off';
const MODES: [Mode, string][] = [['ground', 'Background'], ['over', 'On top'], ['off', 'Take off']];

function paint(canvas: HTMLCanvasElement, { width, height, cells }: Board): void {
  const { grid, doc } = editor;
  const shrink = Math.min(1, SHARPEST / Math.max(grid.frameWidth, grid.frameHeight));
  const [w, h] = [Math.max(1, Math.round(grid.frameWidth * shrink)), Math.max(1, Math.round(grid.frameHeight * shrink))];
  canvas.width = w * width; // also clears it
  canvas.height = h * height;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = shrink < 1;
  const sheet = sheetCanvas();
  cells.forEach(({ ground, over }, i) => {
    const [x, y] = [(i % width) * w, Math.floor(i / width) * h];
    // Two greys show where the cells are, without lines that would hide how tiles join.
    ctx.fillStyle = (i % width + Math.floor(i / width)) % 2 ? '#cdccd4' : '#e6e5ea';
    ctx.fillRect(x, y, w, h);
    for (const n of ground === null ? over : [ground, ...over]) {
      if (n >= grid.count) continue; // its row was taken back with Undo
      const from = frameOrigin(doc.sheet.width, grid, n);
      ctx.drawImage(sheet, from.x, from.y, grid.frameWidth, grid.frameHeight, x, y, w, h);
    }
  });
}

/** A place to try tiles together: a background, and any number of tiles on top. The tile set itself never changes here. */
export function BoardPanel() {
  useSignals();
  const canvas = useRef<HTMLCanvasElement>(null);
  const board = editor.board.value;
  const rev = editor.rev.value;
  const mode = useSignal<Mode>(isEmpty(board) ? 'ground' : 'over');
  const brush = useSignal<Required<View>>(editor.view);
  const past = useSignal<Board[]>([]);
  const cursor = useSignal<Point | null>(null); // for the keyboard
  const drag = useRef<{ start: Point; last: Point; before: Board } | null>(null);
  useEffect(() => paint(canvas.current!, board), [board, rev]);

  const keep = (before: Board) => { if (before !== editor.board.value) past.value = [...past.value.slice(-99), before]; };
  const change = (next: Board) => { const before = editor.board.value; editor.board.value = next; keep(before); };
  const apply = (at: Point, start: Point) => {
    const now = editor.board.value;
    editor.board.value = mode.value === 'off' ? takeOff(now, at) : place(now, snap(start, at, brush.value.block), brush.value, columnsNow(), mode.value);
  };

  const cellAt = (e: PointerEvent): Point => {
    const box = canvas.current!.getBoundingClientRect();
    const along = (px: number, size: number, n: number) => Math.max(0, Math.min(n - 1, Math.floor((px / size) * n)));
    return { x: along(e.clientX - box.left, box.width, board.width), y: along(e.clientY - box.top, box.height, board.height) };
  };
  const down = (e: PointerEvent) => {
    if (!e.isPrimary || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const at = cellAt(e);
    cursor.value = null;
    drag.current = { start: at, last: at, before: editor.board.value };
    apply(at, at);
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    const at = cellAt(e);
    if (at.x === d.last.x && at.y === d.last.y) return;
    for (const p of linePoints(d.last, at).slice(1)) apply(p, d.start);
    d.last = at;
  };
  const up = (e: PointerEvent) => {
    if (!drag.current || !e.isPrimary) return;
    keep(drag.current.before);
    drag.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const at = cursor.value ?? { x: 0, y: 0 };
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (step) cursor.value = !cursor.value ? at : { x: Math.max(0, Math.min(board.width - 1, at.x + step[0])), y: Math.max(0, Math.min(board.height - 1, at.y + step[1])) };
    else {
      const before = editor.board.value;
      cursor.value = at;
      apply(at, at);
      keep(before);
    }
  };
  const size = (by: number) => change(resize(board, board.width + by, board.height + by));
  const edit = () => {
    editor.open(brush.value);
    panel.value = null;
  };
  const ratio = (board.width * editor.grid.frameWidth) / (board.height * editor.grid.frameHeight);
  const share = (n: number, of: number) => `${(100 * n) / of}%`;
  return (
    <div className="board-body">
      <div className="board-side">
        <div className="board-screen">
          <div className="board-grid" style={{ aspectRatio: ratio, width: `min(100cqw, 100cqh * ${ratio})` }}>
            {/* A canvas has no cells to focus, so the arrow keys move a cursor over it. */}
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */}
            <canvas ref={canvas} tabIndex={0} aria-label={`Board, ${board.width} by ${board.height} tiles. The arrow keys move, Enter puts the tile down.`}
              onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key} onBlur={() => { cursor.value = null; }} />
            {cursor.value && <i style={{ left: share(cursor.value.x, board.width), top: share(cursor.value.y, board.height), width: share(1, board.width), height: share(1, board.height) }} />}
          </div>
        </div>
        <div className="strip board-tools">
          <button type="button" className="icon" aria-label="Undo on the board" disabled={!past.value.length}
            onClick={() => { editor.board.value = past.value.at(-1)!; past.value = past.value.slice(0, -1); }}><Icon name="undo" /></button>
          <button type="button" onClick={() => change(cover(board, brush.value, columnsNow()))}>Fill all</button>
          <button type="button" disabled={isEmpty(board)} onClick={() => { change(emptyBoard(board.width, board.height)); mode.value = 'ground'; }}>Clear</button>
          <span role="group" aria-label="Board size">
            <button type="button" className="icon" aria-label="Smaller board" disabled={board.width <= MIN_BOARD} onClick={() => size(-1)}><Icon name="minus" /></button>
            <output>{board.width} × {board.height}</output>
            <button type="button" className="icon" aria-label="Larger board" disabled={board.width >= MAX_BOARD} onClick={() => size(1)}><Icon name="plus" /></button>
          </span>
        </div>
        <div className="choice" role="group" aria-label="Where tiles go">
          {MODES.map(([m, label]) => <button type="button" key={m} aria-pressed={mode.value === m} onClick={() => { mode.value = m; }}>{label}</button>)}
        </div>
      </div>
      <div className="board-side">
        <TileSheet view={brush.value} choose={(v) => { brush.value = v; if (mode.value === 'off') mode.value = 'over'; }}>
          <button type="button" onClick={edit}>Edit {nameOf(brush.value).toLowerCase()}</button>
        </TileSheet>
        <p className="hint">Pick a tile, then tap or drag on the board. This is only for trying things out: it does not change your tile set or your maps.</p>
      </div>
    </div>
  );
}
