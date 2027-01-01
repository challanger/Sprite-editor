import { MAX_FPS, type LoopMode, type NamedAnimation } from './animation';
import type { FrameSize } from './grid';
import { textureKey } from './phaser';

export interface SheetInfo { size: FrameSize | null; animations: Omit<NamedAnimation, 'id'>[] }

/** "hero.png" keeps its animations in "hero.json". */
export const infoName = (fileName: string) => `${fileName.replace(/\.[^.]*$/, '') || 'sprite'}.json`;

/**
 * The file Phaser's own `this.load.animation()` reads, which creates every animation in it. `sheet` is extra:
 * Phaser ignores it, and the editor uses it to cut the image up the same way next time.
 * Animations without frames are left out, because Phaser cannot play them.
 */
export function writeInfo(fileName: string, { frameWidth, frameHeight, margin, spacing }: FrameSize, animations: Omit<NamedAnimation, 'id'>[]): string {
  const key = textureKey(fileName);
  const anims = animations.filter((a) => a.frames.length).map(({ name, frames, fps, loop }) => ({
    key: name,
    type: 'frame',
    frames: frames.map((frame) => ({ key, frame })),
    frameRate: fps,
    repeat: loop === 'once' ? 0 : -1,
    yoyo: loop === 'pingpong',
  }));
  return `${JSON.stringify({ anims, globalTimeScale: 1, sheet: { frameWidth, frameHeight, margin, spacing } }, null, 2)}\n`;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const whole = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? n : null;
};

/** Reads such a file, written here or by another tool. Throws an Error with a message for the user. */
export function readInfo(text: string): SheetInfo {
  let data: unknown;
  try { data = JSON.parse(text); } catch { throw new Error('This JSON file is damaged and could not be read.'); }
  if (!isObject(data) || !Array.isArray(data.anims)) throw new Error('This JSON file does not hold Phaser animations.');

  const animations: SheetInfo['animations'] = [];
  for (const a of data.anims as unknown[]) {
    if (!isObject(a) || typeof a.key !== 'string' || !a.key.trim() || !Array.isArray(a.frames)) continue;
    const frames = a.frames.map((f) => whole(isObject(f) ? f.frame : f));
    if (frames.some((f) => f === null)) throw new Error(`The animation ${a.key} uses named frames from an atlas. This editor works with numbered frames.`);
    const name = a.key.trim().slice(0, 40);
    if (animations.some((x) => x.name === name)) continue;
    const loop: LoopMode = a.yoyo === true ? 'pingpong' : a.repeat === -1 ? 'loop' : 'once';
    const rate = Number(a.frameRate);
    animations.push({ name, frames: frames as number[], loop, fps: rate > 0 ? Math.max(1, Math.min(MAX_FPS, Math.round(rate))) : 24 }); // 24 is Phaser's default
  }

  const s = isObject(data.sheet) ? data.sheet : {};
  const [frameWidth, frameHeight, margin, spacing] = [whole(s.frameWidth), whole(s.frameHeight), whole(s.margin ?? 0), whole(s.spacing ?? 0)];
  const size = frameWidth && frameHeight && margin !== null && spacing !== null ? { frameWidth, frameHeight, margin, spacing } : null;
  return { size, animations };
}

export const fitsSheet = (info: Pick<SheetInfo, 'animations'>, count: number) =>
  info.animations.every((a) => a.frames.every((f) => f < count));

/** For a line such as "idle (4 frames), walk (6 frames)". */
export const describe = (animations: Omit<NamedAnimation, 'id'>[]) =>
  animations.map((a) => `${a.name} (${a.frames.length} ${a.frames.length === 1 ? 'frame' : 'frames'})`).join(', ');
