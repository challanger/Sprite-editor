export type LoopMode = 'loop' | 'pingpong' | 'once';
export const MAX_FPS = 60;

/** How a set of frames plays. */
export interface Playback { frames: number[]; fps: number; loop: LoopMode }
export interface NamedAnimation extends Playback { id: number; name: string }

/** The order frames are shown in one cycle. Ping-pong does not repeat the end frames. */
export function sequence(frames: number[], mode: LoopMode): number[] {
  if (mode !== 'pingpong' || frames.length < 3) return frames;
  return [...frames, ...frames.slice(1, -1).reverse()];
}

/** The frame to show at a moment. "Once" rests on its last frame for a second, then plays again so it can be judged. */
export function frameAt(frames: number[], mode: LoopMode, fps: number, elapsedMs: number): number | null {
  const s = sequence(frames, mode);
  if (!s.length) return null;
  const rest = mode === 'once' ? fps : 0;
  return s[Math.min(s.length - 1, Math.floor((elapsedMs * fps) / 1000) % (s.length + rest))];
}

/** How long until `frameAt` may give another frame, in milliseconds. */
export const untilNextFrame = (fps: number, elapsedMs: number): number => 1000 / fps - (elapsedMs % (1000 / fps));

/** Says why a name cannot be used, or null if it can. */
export function checkName(name: string, others: string[]): string | null {
  if (!name.trim()) return 'Type a name first, such as walk.';
  if (others.includes(name.trim())) return `There is already an animation called ${name.trim()}.`;
  return null;
}
