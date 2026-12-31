export type LoopMode = 'loop' | 'pingpong';

/** The order frames are shown in one cycle. Ping-pong does not repeat the end frames. */
export function sequence(frames: number[], mode: LoopMode): number[] {
  if (mode === 'loop' || frames.length < 3) return frames;
  return [...frames, ...frames.slice(1, -1).reverse()];
}

export function frameAt(frames: number[], mode: LoopMode, fps: number, elapsedMs: number): number | null {
  const s = sequence(frames, mode);
  return s.length ? s[Math.floor((elapsedMs * fps) / 1000) % s.length] : null;
}
