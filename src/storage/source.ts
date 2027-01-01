export interface SpriteFile { name: string; blob: Blob }

/**
 * Where sprites come from and go back to. The editor only knows this interface. A sprite is an image, plus a
 * JSON file when it has named animations.
 * Phase 2 adds a GitHub version next to LocalFiles, with a repo, branch and path behind the same two calls.
 */
export interface SpriteSource {
  /** Lets the user pick an image, its JSON file, or both. Empty if they back out. */
  open(): Promise<SpriteFile[]>;
  /** Saves files that belong together. Returns the names of those saved, as the user can decline each one. */
  save(files: SpriteFile[]): Promise<string[]>;
}
