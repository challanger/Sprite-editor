import { createHash } from 'node:crypto';

interface Commit { files: Record<string, string>; message: string; parent: string | null }
export interface Reply { status: number; json?: unknown; raw?: Buffer }

/** The parts of GitHub's API that the editor uses, held in memory. Hashes only need to follow the content. */
export class FakeGitHub {
  readonly token = 'github_pat_good';
  readonly repo = 'ann/game';
  readonly branches = new Map<string, string>();
  readonly commits = new Map<string, Commit>();
  readonly calls: string[] = [];
  /** Runs once, just before a branch is moved, to let someone else get in first. */
  beforeMove: (() => void) | null = null;
  refuseWrites: Reply | null = null;
  private readonly blobs = new Map<string, Buffer>();
  private readonly trees = new Map<string, Record<string, string>>();

  constructor(files: Record<string, string | Buffer> = {}) { this.branches.set('main', this.commit(this.store(files), 'Start', null)); }

  private hash(kind: string, v: string | Buffer): string { return createHash('sha1').update(kind).update(v).digest('hex'); }
  private blob(content: Buffer): string {
    const sha = this.hash('blob', content);
    this.blobs.set(sha, content);
    return sha;
  }
  private store(files: Record<string, string | Buffer>): Record<string, string> {
    return Object.fromEntries(Object.entries(files).map(([p, c]) => [p, this.blob(Buffer.from(c))]));
  }
  private tree(files: Record<string, string>): string {
    const sha = this.hash('tree', JSON.stringify(Object.entries(files).sort()));
    this.trees.set(sha, files);
    return sha;
  }
  private commit(files: Record<string, string>, message: string, parent: string | null): string {
    const sha = this.hash('commit', `${this.tree(files)} ${message} ${parent}`);
    this.commits.set(sha, { files, message, parent });
    return sha;
  }

  /** A change made by someone else. */
  push(files: Record<string, string | Buffer>, branch = 'main'): void {
    const head = this.branches.get(branch)!;
    this.branches.set(branch, this.commit({ ...this.commits.get(head)!.files, ...this.store(files) }, 'Someone else', head));
  }
  file(path: string, branch = 'main'): Buffer | undefined { return this.blobs.get(this.commits.get(this.branches.get(branch)!)!.files[path]); }
  log(branch = 'main'): string[] {
    const out: string[] = [];
    for (let at: string | null = this.branches.get(branch)!; at; at = this.commits.get(at)!.parent) out.push(this.commits.get(at)!.message);
    return out;
  }

  handle(method: string, url: string, headers: Record<string, string>, body: string | null): Reply {
    const { pathname, searchParams } = new URL(url);
    const path = decodeURIComponent(pathname);
    this.calls.push(`${method} ${path}`);
    const no = (status: number, message: string): Reply => ({ status, json: { message } });
    if (headers.authorization !== `Bearer ${this.token}`) return no(401, 'Bad credentials');
    if (path === '/user') return { status: 200, json: { login: 'ann' } };
    if (path === '/user/repos') return { status: 200, json: searchParams.get('page') === '1' ? [
      { full_name: this.repo, default_branch: 'main', archived: false, permissions: { push: true } },
      { full_name: 'ann/notes', default_branch: 'main', archived: false, permissions: { push: true } },
    ] : [] };
    const rest = path.startsWith(`/repos/${this.repo}/`) ? path.slice(`/repos/${this.repo}/`.length) : null;
    if (rest === null) return no(404, 'Not Found');
    if (method !== 'GET' && this.refuseWrites) return this.refuseWrites;
    const data = body ? JSON.parse(body) : {};

    if (rest === 'branches') return { status: 200, json: [...this.branches.keys()].map((name) => ({ name })) };
    const [, kind, id] = /^git\/(ref\/heads|refs\/heads|commits|trees|blobs)\/?(.*)$/.exec(rest) ?? [];
    if (method === 'GET') {
      if (kind === 'ref/heads' && this.branches.has(id)) return { status: 200, json: { object: { sha: this.branches.get(id) } } };
      if (kind === 'commits' && this.commits.has(id)) return { status: 200, json: { tree: { sha: this.tree(this.commits.get(id)!.files) } } };
      if (kind === 'blobs' && this.blobs.has(id)) return { status: 200, raw: this.blobs.get(id) };
      if (kind === 'trees' && this.trees.has(id)) {
        const files = Object.entries(this.trees.get(id)!);
        if (searchParams.has('recursive')) return { status: 200, json: { truncated: false, tree: files.map(([p, sha]) => ({ path: p, type: 'blob', sha })) } };
        const folders = new Map<string, Record<string, string>>();
        for (const [p, sha] of files) if (p.includes('/')) {
          const [top] = p.split('/', 1);
          folders.set(top, { ...folders.get(top), [p.slice(top.length + 1)]: sha });
        }
        return { status: 200, json: { truncated: false, tree: [
          ...files.filter(([p]) => !p.includes('/')).map(([p, sha]) => ({ path: p, type: 'blob', sha })),
          ...[...folders].map(([p, inner]) => ({ path: p, type: 'tree', sha: this.tree(inner) })),
        ] } };
      }
      return no(404, 'Not Found');
    }
    if (method === 'POST' && kind === 'blobs') return { status: 201, json: { sha: this.blob(Buffer.from(data.content, 'base64')) } };
    if (method === 'POST' && kind === 'trees') {
      const files = { ...this.trees.get(data.base_tree)! };
      for (const e of data.tree) files[e.path] = e.sha;
      return { status: 201, json: { sha: this.tree(files) } };
    }
    if (method === 'POST' && kind === 'commits') return { status: 201, json: { sha: this.commit(this.trees.get(data.tree)!, data.message, data.parents[0]) } };
    if (method === 'PATCH' && kind === 'refs/heads') {
      const first = this.beforeMove;
      this.beforeMove = null;
      first?.();
      if (this.commits.get(data.sha)!.parent !== this.branches.get(id)) return no(422, 'Update is not a fast forward');
      this.branches.set(id, data.sha);
      return { status: 200, json: { object: { sha: data.sha } } };
    }
    return no(404, 'Not Found');
  }
}
