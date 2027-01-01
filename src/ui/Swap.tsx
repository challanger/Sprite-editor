import { useSignal } from '@preact/signals-react';
import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useMemo, useRef } from 'react';
import { parseHex } from '../core/color';
import { listColors, swapColor } from '../core/draw';
import { cloneRaster, type Raster } from '../core/raster';
import { toCanvas } from '../storage/images';
import { cell, editor } from './app-state';
import { ColorPanel, Swatch } from './Color';
import { openName } from './Tiles';

const SHOWN = 48;

function Picture({ raster, label, caption }: { raster: Raster; label: string; caption: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { toCanvas(raster, ref.current!); }, [raster]);
  return <figure><canvas ref={ref} className="checker" aria-label={label} />{caption}</figure>;
}

/** Picks a colour that the sprite uses, mixes its replacement, and shows the result before anything changes. */
export function SwapPanel() {
  useSignals();
  const rev = editor.rev.value;
  const colors = useMemo(() => listColors(editor.doc.sheet), [rev]);
  const frame = useMemo(() => cloneRaster(editor.current()), [rev, editor.frame.value, editor.block.value]);
  // Starts on the current colour if the sprite uses it, so the eyedropper can choose what to replace.
  const chosen = useSignal(colors.includes(editor.hex.value) ? editor.hex.value : colors[0]);
  const everyFrame = useSignal(true);
  const done = useSignal<{ frames: number; rev: number; from: string } | null>(null);
  const from = colors.includes(chosen.value) ? chosen.value : colors[0];
  const to = editor.hex.value;
  useEffect(() => editor.selectText(null), []); // or mixing the new colour would recolour the selected text
  const after = useMemo(() => {
    const copy = cloneRaster(frame);
    if (from) swapColor(copy, parseHex(from)!, parseHex(to)!);
    return copy;
  }, [frame, from, to]);

  if (!from) return <p>This picture has no colours yet. Draw something first.</p>;
  const many = editor.grid.count > 1;
  const apply = () => {
    const frames = editor.swapColor(parseHex(from)!, parseHex(to)!, everyFrame.value);
    if (frames) chosen.value = to; // the same parts stay chosen, ready for another try
    done.value = { frames, rev: editor.rev.value, from };
  };
  const listed = colors.slice(0, SHOWN);
  if (!listed.includes(from)) listed.push(from);
  const current = done.value?.rev === rev ? done.value : null;
  return (
    <div className="swap-body">
      <div className="compare">
        <Picture raster={frame} label="Frame before the swap" caption="Now" />
        <Picture raster={after} label="Frame after the swap" caption="After" />
      </div>
      <p className="change"><i style={{ background: from }} />{from} → {to}<i style={{ background: to }} /></p>
      <h3>Colour to replace</h3>
      <div className="swatches used" role="group" aria-label="Colours in this sprite">
        {listed.map((hex) => <Swatch key={hex} hex={hex} on={hex === from} label={`Replace ${hex}`} onPick={() => { chosen.value = hex; }} />)}
      </div>
      {colors.length > SHOWN && <p className="hint">These are the {SHOWN} most used of {colors.length} colours. For another one, pick it from the drawing with the eyedropper first.</p>}
      {many && <div className="choice" role="group" aria-label="Where to swap">
        <button type="button" aria-pressed={everyFrame.value} onClick={() => { everyFrame.value = true; }}>All {cell()}s</button>
        <button type="button" aria-pressed={!everyFrame.value} onClick={() => { everyFrame.value = false; }}>Only {editor.tiles.value ? openName().toLowerCase() : `frame ${editor.frame.value}`}</button>
      </div>}
      <h3>New colour</h3>
      <ColorPanel prefix="swap-" />
      {to !== from && colors.includes(to) && <p className="warn">The picture already uses {to}. After the swap the two can only be told apart again with Undo.</p>}
      <div className="footer">
        {current && <p role="status">{current.frames ? `Swapped in ${current.frames} ${current.frames === 1 ? cell() : `${cell()}s`}.` : `This ${cell()} does not use that colour.`}</p>}
        {!!current?.frames && <button type="button" onClick={() => { chosen.value = current.from; editor.undo(); }}>Undo</button>}
        <button type="button" className="primary" disabled={to === from} onClick={apply}>
          {many && everyFrame.value ? `Swap in all ${cell()}s` : 'Swap'}</button>
      </div>
      <p className="hint">Making a variant? Change the file name in the menu before you save, so the original stays as it is.</p>
    </div>
  );
}
