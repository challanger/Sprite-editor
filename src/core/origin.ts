import { infoName } from './animationFile';

/** The place in a GitHub repository that the open sprite came from, and what was there at the time. */
export interface Origin {
  /** "owner/name" */
  repo: string;
  branch: string;
  /** Without slashes at the ends. Empty for the top of the repository. */
  folder: string;
  /** Git's hash of each file as last opened or saved here, by path. A different hash on GitHub means that someone changed it. */
  known: Record<string, string>;
  /** The animation file as the editor would write it, last time it matched GitHub. Null if there is none. */
  info: string | null;
}

export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
export const splitPath = (path: string) => {
  const cut = path.lastIndexOf('/');
  return { folder: path.slice(0, Math.max(0, cut)), name: path.slice(cut + 1) };
};

/** Cleans up a folder the user typed. Null if Git could not store it. */
export function readFolder(text: string): string | null {
  const parts = text.split('/').map((p) => p.trim()).filter(Boolean);
  return parts.some((p) => p === '.' || p === '..' || p.toLowerCase() === '.git' || /[\\\0]/.test(p)) ? null : parts.join('/');
}

/** Whether the animation file needs writing. One that lost all its animations is still written, so a game that loads it keeps working. */
export function infoChanged(origin: Origin | null, path: string, hasAnimations: boolean, text: string): boolean {
  const known = origin && Object.hasOwn(origin.known, joinPath(splitPath(path).folder, infoName(splitPath(path).name)));
  return known ? origin.info !== text : hasAnimations;
}
