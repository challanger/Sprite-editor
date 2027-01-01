import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { hsToWheel, hsvToRgb, toHex, wheelToHs } from '../core/color';
import { editor, panel, say, wide } from './app-state';
import { Icon } from './icons';

const WHEEL = 200;

function Wheel() {
  useSignals();
  const canvas = useRef<HTMLCanvasElement>(null);
  const { h, s, v } = editor.hsv.value;

  useEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    const image = ctx.createImageData(WHEEL, WHEEL);
    for (let y = 0; y < WHEEL; y++) for (let x = 0; x < WHEEL; x++) {
      const dx = (x + 0.5) / (WHEEL / 2) - 1;
      const dy = (y + 0.5) / (WHEEL / 2) - 1;
      const c = hsvToRgb({ ...wheelToHs(dx, dy), v: 1 });
      const edge = (1 - Math.hypot(dx, dy)) * (WHEEL / 2);
      image.data.set([c.r, c.g, c.b, Math.max(0, Math.min(1, edge)) * 255], (y * WHEEL + x) * 4);
    }
    ctx.putImageData(image, 0, 0);
  }, []);

  const pick = (e: PointerEvent) => {
    const box = canvas.current!.getBoundingClientRect();
    const hs = wheelToHs((e.clientX - box.left) / (box.width / 2) - 1, (e.clientY - box.top) / (box.height / 2) - 1);
    // On black every hue looks the same, so choosing one also turns the brightness up.
    editor.setHsv(editor.hsv.value.v === 0 ? { ...hs, v: 1 } : hs);
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 0.05], ArrowDown: [0, -0.05] }[e.key];
    if (!step) return;
    e.preventDefault();
    editor.setHsv({ h: (h + step[0] + 360) % 360, s: Math.max(0, Math.min(1, s + step[1])) });
  };
  const dot = hsToWheel(h, s);
  return (
    <div className="wheel" role="slider" tabIndex={0} aria-label="Colour wheel" aria-valuemin={0} aria-valuemax={360}
      aria-valuenow={Math.round(h)} aria-valuetext={`Hue ${Math.round(h)}, saturation ${Math.round(s * 100)}%`}
      onKeyDown={keys}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
      onPointerMove={(e) => { if (e.buttons) pick(e); }}>
      <canvas ref={canvas} width={WHEEL} height={WHEEL} style={{ filter: `brightness(${0.25 + v * 0.75})` }} />
      <i style={{ left: `${50 + dot.x * 50}%`, top: `${50 + dot.y * 50}%`, background: toHex(hsvToRgb({ h, s, v })) }} />
    </div>
  );
}

export function Swatch({ hex, onPick, label, on = editor.hex.value === hex }: { hex: string; onPick?: () => void; label?: string; on?: boolean }) {
  useSignals();
  return (
    <button type="button" className="swatch" aria-label={label ?? `Use colour ${hex}`} aria-pressed={on}
      onClick={onPick ?? (() => editor.setHex(hex))}><i style={{ background: hex }} /></button>
  );
}

function HexField({ prefix }: { prefix: string }) {
  useSignals();
  const draft = useSignal<string | null>(null);
  const bad = useSignal(false);
  const commit = () => {
    if (draft.value !== null) bad.value = !editor.setHex(draft.value);
    if (!bad.value) draft.value = null;
  };
  return (
    <label className="field">Hex
      <input id={`${prefix}hex`} value={draft.value ?? editor.hex.value} aria-invalid={bad.value} maxLength={9} spellCheck={false}
        autoCapitalize="off" autoComplete="off"
        onChange={(e) => { draft.value = e.currentTarget.value; bad.value = false; }}
        onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') { commit(); if (!bad.value) e.currentTarget.blur(); } }} />
      {bad.value && <small role="alert">Use 3, 6 or 8 hex digits, such as #ff8800.</small>}
    </label>
  );
}

function save() {
  const { hex, favorites } = editor;
  if (favorites.value.includes(hex.value)) say(`${hex.value} is already a favourite`);
  else editor.favorite(hex.value);
}

const track = (background: string) => ({ '--track': background }) as CSSProperties;

/** `prefix` keeps field ids unique when a second panel is open over the docked one. */
export function ColorPanel({ prefix = '' }: { prefix?: string }) {
  useSignals();
  const removing = useSignal(false);
  const { h, s, v } = editor.hsv.value;
  const alpha = editor.alpha.value;
  const opaque = toHex(hsvToRgb({ h, s, v }));
  return (
    <div className="color-panel">
      <div className="mix">
        <Wheel />
        <div className="mix-side">
          <div className="now"><i style={{ background: editor.hex.value }} /></div>
          <HexField prefix={prefix} />
        </div>
      </div>
      <label className="field">Brightness
        <input id={`${prefix}brightness`} type="range" min="0" max="100" value={Math.round(v * 100)}
          style={track(`linear-gradient(90deg,#000,${toHex(hsvToRgb({ h, s, v: 1 }))})`)}
          onChange={(e) => editor.setHsv({ v: Number(e.currentTarget.value) / 100 })} />
      </label>
      <label className="field">Opacity
        <input id={`${prefix}opacity`} type="range" min="0" max="255" value={alpha}
          style={track(`linear-gradient(90deg,transparent,${opaque}),repeating-conic-gradient(#bbb 0 25%,#fff 0 50%) 0/12px 12px`)}
          onChange={(e) => editor.setAlpha(Number(e.currentTarget.value))} />
      </label>
      <div className="heading"><h3>Favourites</h3>
        <button type="button" className="link" aria-pressed={removing.value} onClick={() => { removing.value = !removing.value; }}>
          {removing.value ? 'Done' : 'Remove…'}</button>
      </div>
      <div className={`swatches${removing.value ? ' removing' : ''}`} role="group" aria-label="Favourite colours">
        {editor.favorites.value.map((x) => (
          <Swatch key={x} hex={x} label={removing.value ? `Remove ${x} from favourites` : undefined}
            onPick={removing.value ? () => editor.unfavorite(x) : undefined} />
        ))}
        {!removing.value && <button type="button" className="swatch add" aria-label="Save current colour to favourites" onClick={save}><Icon name="plus" /></button>}
      </div>
      {editor.recent.value.length > 0 && <>
        <h3>Recent</h3>
        <div className="swatches" role="group" aria-label="Recent colours">
          {editor.recent.value.map((x) => <Swatch key={x} hex={x} />)}
        </div>
      </>}
    </div>
  );
}

/** The phone's one-line version: current colour, then favourites and recent colours to scroll through. */
export function ColorBar() {
  useSignals();
  if (wide.value) return null;
  const recent = editor.recent.value.filter((x) => !editor.favorites.value.includes(x));
  return (
    <div className="color-bar">
      <button type="button" className="current" aria-label={`Current colour ${editor.hex.value}. Open the colour wheel`} onClick={() => { panel.value = 'color'; }}>
        <i style={{ background: editor.hex.value }} />
      </button>
      <button type="button" className="icon" aria-label="Save current colour to favourites" onClick={save}><Icon name="star" /></button>
      <div className="strip" role="group" aria-label="Saved colours">
        {editor.favorites.value.map((x) => <Swatch key={x} hex={x} />)}
        {recent.length > 0 && <hr />}
        {recent.map((x) => <Swatch key={x} hex={x} label={`Use recent colour ${x}`} />)}
      </div>
    </div>
  );
}
