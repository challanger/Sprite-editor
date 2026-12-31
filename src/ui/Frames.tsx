import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef } from 'react';
import { frameAt } from '../core/animation';
import { frameOrigin } from '../core/grid';
import { createRaster, flipHorizontal, flipVertical, nudge } from '../core/raster';
import { editor, panel, sheetCanvas, wide } from './app-state';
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

function Thumb({ frame }: { frame: number }) {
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
  const { count, frameWidth, frameHeight } = editor.grid;
  const at = editor.frame.value;
  const act = (run: () => void, stay = false) => () => { run(); if (!stay) panel.value = null; };
  return (
    <div className="actions">
      <div className="big-thumb"><Thumb frame={at} /></div>
      <div className="buttons">
        <button type="button" onClick={act(() => editor.addFrame(false))}>Add blank after</button>
        <button type="button" onClick={act(() => editor.addFrame(true))}>Duplicate</button>
        <button type="button" disabled={at === 0} onClick={act(() => editor.moveFrame(-1), true)}>Move earlier</button>
        <button type="button" disabled={at === count - 1} onClick={act(() => editor.moveFrame(1), true)}>Move later</button>
        <button type="button" onClick={act(() => editor.transform(flipHorizontal), true)}>Flip left–right</button>
        <button type="button" onClick={act(() => editor.transform(flipVertical), true)}>Flip up–down</button>
        <button type="button" onClick={act(() => editor.transform(() => createRaster(frameWidth, frameHeight)))}>Clear</button>
        <button type="button" disabled={count < 2} onClick={act(() => editor.deleteFrame())}>Delete</button>
      </div>
      <h3>Shift the drawing by one pixel</h3>
      <div className="nudge">
        {([['Left', -1, 0], ['Up', 0, -1], ['Down', 0, 1], ['Right', 1, 0]] as const).map(([name, dx, dy]) => (
          <button type="button" key={name} aria-label={`Shift ${name.toLowerCase()}`} onClick={() => editor.transform((r) => nudge(r, dx, dy))}>{name}</button>
        ))}
      </div>
      {editor.doc.texts.some((t) => t.frame === at) && <p className="warn">Flip, shift and clear make this frame’s text part of the picture, so it can no longer be edited. Undo brings that back.</p>}
      <p className="hint">Pixels that leave one side come back on the other. Undo reverses any of these.</p>
    </div>
  );
}

export function PreviewPanel() {
  useSignals();
  const canvas = useRef<HTMLCanvasElement>(null);
  const running = useSignal(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const { count, frameWidth: w, frameHeight: h } = editor.grid;
  void editor.rev.value;
  const picked = editor.playing.value;

  useEffect(() => {
    let id = 0;
    let started = 0;
    const tick = (t: number) => {
      started ||= t;
      const n = frameAt(editor.playing.value, editor.loop.value, editor.fps.value, running.value ? t - started : 0);
      paint(canvas.current!, n);
      canvas.current!.dataset.frame = String(n ?? '');
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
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
      <div className="controls">
        <button type="button" className="icon main" aria-label={running.value ? 'Pause' : 'Play'} onClick={() => { running.value = !running.value; }}>
          <Icon name={running.value ? 'pause' : 'play'} /></button>
        <label className="field">{editor.fps.value} frames a second
          <input id="fps" type="range" min="1" max="30" value={editor.fps.value} onChange={(e) => { editor.fps.value = Number(e.currentTarget.value); }} />
        </label>
      </div>
      <div className="choice" role="group" aria-label="Loop style">
        <button type="button" aria-pressed={editor.loop.value === 'loop'} onClick={() => { editor.loop.value = 'loop'; }}>Loop</button>
        <button type="button" aria-pressed={editor.loop.value === 'pingpong'} onClick={() => { editor.loop.value = 'pingpong'; }}>Back and forth</button>
      </div>
      <div className="heading"><h3>Frames to play</h3>
        <span><button type="button" className="link" onClick={() => editor.playAll()}>All</button>
          <button type="button" className="link" onClick={() => { editor.playing.value = []; }}>None</button></span>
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
