import type { FrameSize } from '../core/grid';

export interface SpriteFile { name: string; blob: Blob; size?: FrameSize }

/**
 * Where sprites come from and go back to. The editor only knows this interface.
 * Phase 2 adds a GitHub version next to LocalFiles, with a repo, branch and path behind the same two calls.
 */
export interface SpriteSource {
  /** Lets the user pick an image. Resolves to null if they back out. */
  open(): Promise<SpriteFile | null>;
  /** Resolves to false if the user declined. */
  save(file: SpriteFile): Promise<boolean>;
}
