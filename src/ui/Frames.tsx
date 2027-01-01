import { effect } from '@preact/signals-core';
import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef } from 'react';
import { frameAt, MAX_FPS, untilNextFrame } from '../core/animation';
import { frameOrigin } from '../core/grid';
import { sameView } from '../core/tiles';
import { createRaster, flipHorizontal, flipVertical, nudge } from '../core/raster';
import { editor, panel, sheetCanvas, wide } from './app-state';
import { addRow, OpenTiles } from './Tiles';
import { Icon } from './icons';

function paint(canvas: HTMLCanvasElement, frame: number | null): void {
  const { frameWidth: w, frameHeight: h } = editor.grid;
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);
  if (frame === null || frame >= editor.grid.count) return;
  const { x, y } = frameOrigin(editor.doc.sheet.width, editor.grid, frame);
  ctx.drawImage(sheetCanvas(), x, y, w, h, 0, 0, w, h);
}

export function Thumb({ frame }: { frame: number }) {
  useSignals();
  const ref = useRef<HTMLCanvasElement>(null);
  const rev = editor.rev.value;
  useEffect(() => paint(ref.current!, frame), [frame, rev]);
  return <canvas ref={ref} className="checker" />;
}

export function FrameStrip() {
  useSignals();
  const { count } = editor.grid;
  void editor.rev.value;
  const now = editor.frame.value;
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current?.children[now] as HTMLElement | undefined;
    if (el && strip.current) strip.current.scrollLeft = el.offsetLeft - strip.current.offsetLeft - strip.current.clientWidth / 2 + el.clientWidth / 2;
  }, [now, count]);
  return (
    <div className="frames">
      <div className="strip" ref={strip} role="group" aria-label="Frames">
        {Array.from({ length: count }, (_, i) => (
          <button type="button" key={i} className="thumb" aria-label={`Frame ${i}`} aria-current={i === now} onClick={() => editor.select(i)}>
            <Thumb frame={i} /><b>{i}</b>
          </button>
        ))}
      </div>
      <button type="button" className="icon" aria-label="Duplicate this frame" onClick={() => editor.addFrame(true)}><Icon name="plus" /></button>
      <button type="button" className="icon" aria-label="Frame actions" onClick={() => { panel.value = 'frame'; }}><Icon name="more" /></button>
    </div>
  );
}

export function FramePanel() {
  useSignals();
  void editor.rev.value;
  const { count } = editor.grid;
  const at = editor.frame.value;
  const tiles = editor.tiles.value;
  const act = (run: () => void, stay = false) => () => { run(); if (!stay) panel.value = null; };
  return (
    <div className="actions">
      <div className="big-thumb">{tiles ? <OpenTiles /> : <Thumb frame={at} />}</div>
      <div className="buttons">
        {!tiles && <>
          <button type="button" onClick={act(() => editor.addFrame(false))}>Add blank after</button>
          <button type="button" onClick={act(() => editor.addFrame(true))}>Duplicate</button>
          <button type="button" disabled={at === 0} onClick={act(() => editor.moveFrame(-1), true)}>Move earlier</button>
          <button type="button" disabled={at === count - 1} onClick={act(() => editor.moveFrame(1), true)}>Move later</button>
        </>}
        <button type="button" onClick={act(() => editor.transform(flipHorizontal), true)}>Flip left–right</button>
        <button type="button" onClick={act(() => editor.transform(flipVertical), true)}>Flip up–down</button>
        <button type="button" onClick={act(() => editor.transform((r) => createRaster(r.width, r.height)))}>Clear</button>
        {tiles ? <button type="button" onClick={act(addRow)}>Add a row of tiles</button>
          : <button type="button" disabled={count < 2} onClick={act(() => editor.deleteFrame())}>Delete</button>}
      </div>
      {tiles && <p className="hint">Maps refer to tiles by number, so tiles cannot be moved or deleted here, and new ones go at the end. To copy a tile, use Select all and Copy with the select tool, then paste it on another.</p>}
      <h3>Shift the drawing by one pixel</h3>
      <div className="nudge">
        {([['Left', -1, 0], ['Up', 0, -1], ['Down', 0, 1], ['Right', 1, 0]] as const).map(([name, dx, dy]) => (
          <button type="button" key={name} aria-label={`Shift ${name.toLowerCase()}`} onClick={() => editor.transform((r) => nudge(r, dx, dy))}>{name}</button>
        ))}
      </div>
      {editor.doc.texts.some((t) => sameView(t, editor.view)) && <p className="warn">Flip, shift and clear make the text here part of the picture, so it can no longer be edited. Undo brings that back.</p>}
      <p className="hint">Pixels that leave one side come back on the other. Undo reverses any of these.</p>
    </div>
  );
}

/** Picks which named animation the preview plays, and adds, renames or deletes them. */
function Animations() {
  useSignals();
  void editor.rev.value;
  const active = editor.activeAnimation.value;
  const draft = useSignal('');
  const problem = useSignal<string | null>(null);
  const key = active?.id ?? null;
  useEffect(() => { draft.value = active?.name ?? ''; problem.value = null; }, [key, active?.name]);
  const submit = () => {
    if (!active) problem.value = editor.nameAnimation(draft.value);
    else if (draft.value.trim() !== active.name) problem.value = editor.renameAnimation(active.id, draft.value);
  };
  return (
    <div className="animations">
      {editor.doc.animations.length > 0 && <div className="strip" role="group" aria-label="Animations">
        {editor.doc.animations.map((a) => (
          <button type="button" key={a.id} aria-pressed={a.id === key} onClick={() => editor.playAnimation(a.id)}>{a.name}{a.frames.length ? '' : ' (no frames)'}</button>
        ))}
        <button type="button" aria-pressed={key === null} onClick={() => editor.playAnimation(null)}>+ New</button>
      </div>}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <input id="animation-name" aria-label={active ? 'Animation name' : 'Name for a new animation'} placeholder="Name, such as walk" value={draft.value}
          maxLength={40} autoCapitalize="off" autoComplete="off" spellCheck={false} aria-invalid={!!problem.value}
          onChange={(e) => { draft.value = e.currentTarget.value; problem.value = null; }} />
        {active ? <>
          {draft.value.trim() !== active.name && <button className="primary">Rename</button>}
          <button type="button" onClick={() => editor.deleteAnimation(active.id)}>Delete</button>
        </> : <button className="primary">Save animation</button>}
      </form>
      {problem.value && <p className="warn" role="alert">{problem.value}</p>}
      <p className="hint">{active ? `Changes below are kept in “${active.name}”.` : 'Pick frames, speed and loop below, then give them a name.'}</p>
    </div>
  );
}

const LOOPS = [['loop', 'Loop'], ['pingpong', 'Back and forth'], ['once', 'Once']] as const;

export function PreviewPanel() {
  useSignals();
  const canvas = useRef<HTMLCanvasElement>(null);
  const running = useSignal(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const { count, frameWidth: w, frameHeight: h } = editor.grid;
  void editor.rev.value;
  const picked = editor.playing.value;

  useEffect(() => {
    let id = 0;
    let timer = 0;
    let started = 0;
    let shown: number | null | undefined; // undefined means the canvas is out of date
    const tick = (t: number) => {
      started ||= t;
      const fps = editor.fps.value;
      const elapsed = running.value ? t - started : 0;
      const n = frameAt(editor.playing.value, editor.loop.value, fps, elapsed);
      if (n !== shown) {
        shown = n;
        paint(canvas.current!, n);
        canvas.current!.dataset.frame = String(n ?? '');
      }
      // Sleeps until just before the next frame is due, because redrawing at the screen's own rate drains a phone.
      if (running.value && editor.playing.value.length > 1) timer = window.setTimeout(() => { id = requestAnimationFrame(tick); }, untilNextFrame(fps, elapsed) - 8);
    };
    const stop = () => { clearTimeout(timer); cancelAnimationFrame(id); };
    // Any change to the picture or to what plays shows at once.
    const unwatch = effect(() => {
      void [editor.rev.value, editor.playing.value, editor.loop.value, editor.fps.value, running.value];
      stop();
      shown = undefined;
      id = requestAnimationFrame(tick);
    });
    return () => { unwatch(); stop(); };
  }, []);

  const room = wide.value ? 150 : 190;
  const fit = Math.min(room / w, room / h);
  const scale = fit >= 1 ? Math.floor(fit) : fit;
  return (
    <div className="preview">
      <div className="screen checker">
        <canvas ref={canvas} aria-label="Animation preview" style={{ width: `${w * scale}px`, height: `${h * scale}px` }} />
        {!picked.length && <p>Tap frames below to play them.</p>}
      </div>
      <Animations />
      <div className="controls">
        <button type="button" className="icon main" aria-label={running.value ? 'Pause' : 'Play'} onClick={() => { running.value = !running.value; }}>
          <Icon name={running.value ? 'pause' : 'play'} /></button>
        <label className="field">{editor.fps.value} frames a second
          <input id="fps" type="range" min="1" max={MAX_FPS} value={editor.fps.value} onChange={(e) => editor.setPlayback({ fps: Number(e.currentTarget.value) })} />
        </label>
      </div>
      <div className="choice" role="group" aria-label="Loop style">
        {LOOPS.map(([mode, label]) => (
          <button type="button" key={mode} aria-pressed={editor.loop.value === mode} onClick={() => editor.setPlayback({ loop: mode })}>{label}</button>
        ))}
      </div>
      <div className="heading"><h3>Frames to play</h3>
        <span><button type="button" className="link" onClick={() => editor.playAll()}>All</button>
          <button type="button" className="link" onClick={() => editor.setPlayback({ frames: [] })}>None</button></span>
      </div>
      <div className="picker" role="group" aria-label="Frames to play">
        {Array.from({ length: count }, (_, i) => {
          const order = picked.indexOf(i);
          return (
            <button type="button" key={i} className="thumb" aria-label={`Play frame ${i}`} aria-pressed={order >= 0} onClick={() => editor.togglePlaying(i)}>
              <Thumb frame={i} />{order >= 0 && <b>{order + 1}</b>}
            </button>
          );
        })}
      </div>
      <p className="hint">Frames play in the order you tap them.</p>
    </div>
  );
}
