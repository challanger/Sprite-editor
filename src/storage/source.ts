export interface SpriteFile { name: string; blob: Blob }

/**
 * Files on the device. A sprite is an image, plus a JSON file when it has named animations.
 * GitHub (github.ts) is not a SpriteSource: it needs a repo, a branch, a message and an answer to conflicts.
 */
export interface SpriteSource {
  /** Lets the user pick an image, its JSON file, or both. Empty if they back out. */
  open(): Promise<SpriteFile[]>;
  /** Saves files that belong together. Returns the names of those saved, as the user can decline each one. */
  save(files: SpriteFile[]): Promise<string[]>;
}
