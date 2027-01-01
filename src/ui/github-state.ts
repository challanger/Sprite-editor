import { signal } from '@preact/signals-core';
import { infoName } from '../core/animationFile';
import { infoChanged, joinPath, splitPath, type Origin } from '../core/origin';
import { ConflictError, GitHub, GitHubError, type RemoteFile, type RemoteSprite } from '../storage/github';
import { decodeImage, encodePng } from '../storage/images';
import { editor, panel, say, saveFile } from './app-state';

const ACCOUNT = 'sprite-editor.github';
const PLACE = 'sprite-editor.github-place';
/** Where the editor has its own address. Pages on claude.ai may not talk to GitHub. */
export const HOME = 'https://sprite-editor-bay.vercel.app';
export const blockedHere = !!window.claude;

export interface Place { repo: string; branch: string; folder: string }
interface Account { login: string; token: string }

// Storage can be blocked altogether, in which case the connection lasts as long as the page.
const attempt = <T>(run: () => T): T | null => { try { return run(); } catch { return null; } };
const read = <T>(key: string, box: () => Storage): T | null => attempt(() => JSON.parse(box().getItem(key) ?? 'null') as T | null);
const local = () => window.localStorage;
const session = () => window.sessionStorage;

const open = ({ login, token }: Account) => ({ login, hub: new GitHub(token) });
const saved = read<Account>(ACCOUNT, local) ?? read<Account>(ACCOUNT, session);
export const account = signal<{ login: string; hub: GitHub } | null>(saved?.token ? open(saved) : null);

export async function connect(token: string, stay: boolean): Promise<void> {
  const login = await new GitHub(token).login();
  attempt(() => (stay ? local() : session()).setItem(ACCOUNT, JSON.stringify({ login, token })));
  account.value = open({ login, token });
}

export function disconnect(): void {
  for (const box of [local, session]) attempt(() => box().removeItem(ACCOUNT));
  account.value = null;
}

/** The message to show. A token that stopped working is forgotten, which brings the connect form back. */
export function problem(e: unknown): string {
  if (e instanceof GitHubError && e.status === 401) {
    disconnect();
    say(e.message);
  }
  return e instanceof Error ? e.message : 'Something went wrong. Please try again.';
}

export const lastPlace = (): Place | null => read<Place>(PLACE, local);
export const rememberPlace = ({ repo, branch, folder }: Place) => void attempt(() => local().setItem(PLACE, JSON.stringify({ repo, branch, folder })));

export async function openRemote(hub: GitHub, repo: string, branch: string, sprite: RemoteSprite): Promise<void> {
  const { folder, name } = splitPath(sprite.path);
  const [image, json] = await Promise.all([hub.read(repo, sprite.sha), sprite.info && hub.read(repo, sprite.info.sha).then((b) => b.text())]);
  const sheet = await decodeImage(image);
  const origin: Origin = { repo, branch, folder, known: { [sprite.path]: sprite.sha }, info: null };
  rememberPlace(origin);
  if (json !== null) {
    try {
      editor.propose(name, sheet, json, { ...origin, known: { ...origin.known, [sprite.info!.path]: sprite.info!.sha } });
      panel.value = null;
      return;
    } catch {
      // Some other kind of JSON. It stays unknown, so a save asks before it writes over that file.
      say(`${infoName(name)} holds no animations this editor can read, so only the image is opened.`);
    }
  }
  editor.propose(name, sheet, undefined, origin);
  panel.value = null;
}

/** Throws ConflictError if GitHub has something the user has not seen. */
export async function saveRemote(hub: GitHub, place: Place, name: string, message: string, replace: boolean): Promise<void> {
  const rev = editor.rev.value;
  const before = editor.origin.value;
  const here = before?.repo === place.repo ? before : null; // what was seen on one branch is a fair start for another
  editor.fileName.value = name; // the JSON file refers to the image by name
  const path = joinPath(place.folder, name);
  const info = editor.infoText();
  const files: RemoteFile[] = [{ path, blob: await encodePng(editor.doc.sheet) }];
  const otherBranch = here !== null && here.branch !== place.branch;
  // A tile set has no animations, and a JSON file beside it may well be a Tiled map.
  if (!editor.doc.tiles && (infoChanged(here, path, editor.doc.animations.length > 0, info) || (otherBranch && editor.doc.animations.length > 0)))
    files.push({ path: joinPath(place.folder, infoName(name)), blob: new Blob([info], { type: 'application/json' }) });
  const { known, commit } = await hub.save({ ...place, message, files, known: here?.known ?? {}, replace });
  rememberPlace(place);
  const hasInfo = files.length > 1;
  editor.origin.value = { ...place, known: { ...here?.known, ...known }, info: hasInfo ? info : here?.info ?? null };
  editor.rememberFile();
  if (editor.rev.value === rev) editor.unsaved.value = false;
  panel.value = null;
  say(commit ? `Saved ${name}${hasInfo ? ` and ${infoName(name)}` : ''} to ${place.repo}` : 'GitHub already has this version');
}

/** What the Save button does: back to GitHub if the sprite came from there, otherwise to this device. */
export function saveSprite(): void {
  if (editor.origin.value && !blockedHere) panel.value = 'github-save';
  else void saveFile();
}

export { ConflictError };
