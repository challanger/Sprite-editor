import { infoName } from '../core/animationFile';
import { joinPath, splitPath } from '../core/origin';

const API = 'https://api.github.com';

export interface Repo { name: string; branch: string; canWrite: boolean }
export interface RemoteSprite { path: string; sha: string; info: { path: string; sha: string } | null }
export interface RemoteFile { path: string; blob: Blob }
export interface SaveRequest {
  repo: string;
  branch: string;
  message: string;
  files: RemoteFile[];
  /** Hashes of the files as the user last saw them. */
  known: Record<string, string>;
  /** Overwrite files that changed on GitHub or were never opened here. Git keeps the old version. */
  replace?: boolean;
}

export class GitHubError extends Error {
  constructor(message: string, readonly status = 0) { super(message); }
}

/** Files on GitHub that the save would overwrite although the user has not seen what is in them. */
export class ConflictError extends Error {
  constructor(readonly changed: string[], readonly unseen: string[]) { super('The files on GitHub are not the ones you opened.'); }
}

interface TreeEntry { path: string; type: string; sha: string }
interface Tree { sha: string; tree: TreeEntry[]; truncated: boolean }

const escapePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');

async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  // In pieces, because a call takes only so many arguments.
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Talks to GitHub straight from the browser with the user's own token. The token goes to api.github.com only. */
export class GitHub {
  constructor(private readonly token: string, private readonly request: typeof fetch = (...a) => fetch(...a)) {}

  private async send(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<Response> {
    let res: Response;
    try {
      res = await this.request(API + path, {
        method,
        cache: 'no-store', // GitHub lets browsers reuse answers for a minute, which would hide a fresh change
        headers: { Accept: accept, Authorization: `Bearer ${this.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch { throw new GitHubError('GitHub could not be reached. Check your connection and try again. Your drawing is safe here.'); }
    if (res.ok) return res;
    const said = await res.json().then((j: { message?: unknown }) => String(j.message ?? ''), () => '');
    throw new GitHubError(explain(res, method, said), res.status);
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    return await (await this.send(method, path, body)).json() as T;
  }

  private async pages<T>(path: string): Promise<T[]> {
    const all: T[] = [];
    for (let page = 1; page <= 10; page++) {
      const part = await this.json<T[]>('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      all.push(...part);
      if (part.length < 100) break;
    }
    return all;
  }

  /** The name of the account the token belongs to. Fails if the token is no good. */
  async login(): Promise<string> { return (await this.json<{ login: string }>('GET', '/user')).login; }

  /** Repositories, the most recently changed first. */
  async repos(): Promise<Repo[]> {
    const list = await this.pages<{ full_name: string; default_branch: string; archived: boolean; permissions?: { push?: boolean } }>('/user/repos?sort=pushed');
    return list.filter((r) => !r.archived).map((r) => ({ name: r.full_name, branch: r.default_branch, canWrite: r.permissions?.push ?? false }));
  }

  async branches(repo: string): Promise<string[]> {
    return (await this.pages<{ name: string }>(`/repos/${repo}/branches`)).map((b) => b.name);
  }

  private async head(repo: string, branch: string): Promise<{ commit: string; tree: string }> {
    const ref = await this.json<{ object: { sha: string } }>('GET', `/repos/${repo}/git/ref/heads/${escapePath(branch)}`);
    const commit = await this.json<{ tree: { sha: string } }>('GET', `/repos/${repo}/git/commits/${ref.object.sha}`);
    return { commit: ref.object.sha, tree: commit.tree.sha };
  }

  /** Every PNG on a branch, each with the JSON file of the same name beside it. */
  async sprites(repo: string, branch: string): Promise<{ sprites: RemoteSprite[]; partial: boolean }> {
    const { tree: root } = await this.head(repo, branch);
    const { tree, truncated } = await this.json<Tree>('GET', `/repos/${repo}/git/trees/${root}?recursive=1`);
    const files = new Map(tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
    const sprites = [...files].filter(([path]) => /\.png$/i.test(path)).map(([path, sha]) => {
      const { folder, name } = splitPath(path);
      const info = joinPath(folder, infoName(name));
      return { path, sha, info: files.has(info) ? { path: info, sha: files.get(info)! } : null };
    });
    return { sprites, partial: truncated };
  }

  async read(repo: string, sha: string): Promise<Blob> {
    return (await this.send('GET', `/repos/${repo}/git/blobs/${sha}`, undefined, 'application/vnd.github.raw+json')).blob();
  }

  /** Hashes of the given files as they are now. Goes down folder by folder, so that a huge repository is no problem. */
  private async current(repo: string, root: string, paths: string[]): Promise<Record<string, string>> {
    const found: Record<string, string> = {};
    const folders = new Map<string, Promise<TreeEntry[] | null>>();
    const list = (folder: string): Promise<TreeEntry[] | null> => {
      let entries = folders.get(folder);
      if (!entries) folders.set(folder, entries = (async () => {
        let sha = root;
        if (folder) {
          const { folder: parent, name } = splitPath(folder);
          const here = (await list(parent))?.find((e) => e.path === name);
          if (!here) return null;
          if (here.type !== 'tree') throw new GitHubError(`${folder} is a file in this repository, not a folder.`);
          sha = here.sha;
        }
        return (await this.json<Tree>('GET', `/repos/${repo}/git/trees/${sha}`)).tree;
      })());
      return entries;
    };
    for (const path of paths) {
      const { folder, name } = splitPath(path);
      const entry = (await list(folder))?.find((e) => e.path === name);
      if (entry?.type === 'tree') throw new GitHubError(`${path} is a folder in this repository.`);
      if (entry) found[path] = entry.sha;
    }
    return found;
  }

  /**
   * Saves the files as one commit, so a game never sees a new image with an old animation file. Returns the hashes of
   * what is now there. Nothing on the branch changes unless the whole save works.
   */
  async save({ repo, branch, message, files, known, replace = false }: SaveRequest): Promise<{ known: Record<string, string>; commit: string | null }> {
    const shas: Record<string, string> = {};
    for (const { path, blob } of files)
      shas[path] = (await this.json<{ sha: string }>('POST', `/repos/${repo}/git/blobs`, { content: await toBase64(blob), encoding: 'base64' })).sha;

    for (let attempt = 1; ; attempt++) {
      const head = await this.head(repo, branch);
      const now = await this.current(repo, head.tree, files.map((f) => f.path));
      const changes = files.filter(({ path }) => now[path] !== shas[path]);
      if (!changes.length) return { known: shas, commit: null };
      const clash = changes.map((f) => f.path).filter((p) => (now[p] ?? null) !== (Object.hasOwn(known, p) ? known[p] : null));
      if (clash.length && !replace) throw new ConflictError(clash.filter((p) => Object.hasOwn(known, p)), clash.filter((p) => !Object.hasOwn(known, p)));

      const tree = await this.json<{ sha: string }>('POST', `/repos/${repo}/git/trees`,
        { base_tree: head.tree, tree: changes.map(({ path }) => ({ path, mode: '100644', type: 'blob', sha: shas[path] })) });
      const commit = await this.json<{ sha: string }>('POST', `/repos/${repo}/git/commits`, { message, tree: tree.sha, parents: [head.commit] });
      try {
        await this.send('PATCH', `/repos/${repo}/git/refs/heads/${escapePath(branch)}`, { sha: commit.sha, force: false });
        return { known: shas, commit: commit.sha };
      } catch (e) {
        // Someone else's commit came in between. Look again: if it left these files alone, this save goes on top of it.
        if (attempt < 4 && e instanceof GitHubError && e.status === 422 && await this.moved(repo, branch, head.commit)) continue;
        throw e;
      }
    }
  }

  private async moved(repo: string, branch: string, from: string): Promise<boolean> {
    return (await this.head(repo, branch)).commit !== from;
  }
}

function explain(res: Response, method: string, said: string): string {
  const { status } = res;
  if (status === 401) return 'GitHub no longer accepts this token. It may have expired. Connect again with a new one.';
  if (status === 429 || (status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(said))))
    return 'GitHub has had too many requests from you. Wait a few minutes and try again.';
  if (/protected branch|rule violations|protected ref/i.test(said)) return 'This branch is protected on GitHub. Choose another branch to save to.';
  if (status === 403 || (status === 404 && method !== 'GET'))
    return 'Your token may not do this. On GitHub, give it this repository, with Contents set to “Read and write”.';
  if (status === 404) return 'GitHub cannot find this. It may have been renamed or deleted, or your token has no access to it.';
  if (status === 409) return 'This repository is still empty. Add a first file to it on GitHub, such as a README.';
  return `GitHub answered with an error (${status}${said ? `: ${said}` : ''}).`;
}
