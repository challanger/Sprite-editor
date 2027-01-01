import { infoChanged, readFolder, type Origin } from '../../src/core/origin';
import { Editor } from '../../src/state/editor';
import { ConflictError, GitHub, type SaveRequest } from '../../src/storage/github';
import { FakeGitHub } from '../fakeGitHub';
import { picture } from './helpers';

function connect(files: Record<string, string>, token = 'github_pat_good') {
  const server = new FakeGitHub(files);
  const hub = new GitHub(token, async (url, init) => {
    const headers = Object.fromEntries(Object.entries(init!.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
    const r = server.handle(init!.method!, String(url), headers, init!.body as string ?? null);
    return new Response(r.raw ? new Uint8Array(r.raw) : JSON.stringify(r.json), { status: r.status });
  });
  const save = (contents: Record<string, string>, known: Record<string, string> = {}, more: Partial<SaveRequest> = {}) => hub.save({
    repo: server.repo, branch: 'main', message: 'Update', known, ...more,
    files: Object.entries(contents).map(([path, text]) => ({ path, blob: new Blob([text]) })),
  });
  return { server, hub, save };
}

test('lists each PNG with the JSON file of the same name in the same folder', async () => {
  const { hub, server } = connect({ 'art/hero.png': 'h', 'art/hero.json': '{}', 'hero.json': '{}', 'art/Tree.PNG': 't', 'main.js': '' });
  const { sprites } = await hub.sprites(server.repo, 'main');
  expect(sprites.map((s) => [s.path, s.info?.path ?? null])).toEqual([['art/hero.png', 'art/hero.json'], ['art/Tree.PNG', null]]);
  expect(await (await hub.read(server.repo, sprites[0].sha)).text()).toBe('h');
});

test('saves the image and its JSON as one commit and leaves other files alone', async () => {
  const { server, hub, save } = connect({ 'art/hero.png': 'old', 'main.js': 'code' });
  const [hero] = (await hub.sprites(server.repo, 'main')).sprites;
  await save({ 'art/hero.png': 'new', 'art/hero.json': '{}' }, { 'art/hero.png': hero.sha });
  expect(server.log()).toEqual(['Update', 'Start']);
  expect(['art/hero.png', 'art/hero.json', 'main.js'].map((p) => String(server.file(p)))).toEqual(['new', '{}', 'code']);
});

test('a second save builds on the first, and one without changes makes no commit', async () => {
  const { server, save } = connect({});
  const first = await save({ 'a/b/new.png': '1' });
  const second = await save({ 'a/b/new.png': '2' }, first.known);
  expect((await save({ 'a/b/new.png': '2' }, second.known)).commit).toBeNull();
  expect(server.log()).toHaveLength(3);
});

test('does not overwrite a file that changed on GitHub, unless told to', async () => {
  const { server, hub, save } = connect({ 'hero.png': 'old' });
  const known = { 'hero.png': (await hub.sprites(server.repo, 'main')).sprites[0].sha };
  server.push({ 'hero.png': 'theirs' });
  const error = await save({ 'hero.png': 'mine' }, known).catch((e) => e);
  expect(error).toBeInstanceOf(ConflictError);
  expect(error.changed).toEqual(['hero.png']);
  expect(String(server.file('hero.png'))).toBe('theirs');
  await save({ 'hero.png': 'mine' }, known, { replace: true });
  expect(String(server.file('hero.png'))).toBe('mine');
  expect(server.log()).toEqual(['Update', 'Someone else', 'Start']);
});

test('does not overwrite a file that was never opened here', async () => {
  const { save } = connect({ 'hero.png': 'old' });
  const error = await save({ 'hero.png': 'mine' }).catch((e) => e);
  expect(error.unseen).toEqual(['hero.png']);
});

test('goes on top of a commit that lands during the save, but stops if it touched the same file', async () => {
  const { server, save } = connect({});
  const { known } = await save({ 'hero.png': '1' });
  server.beforeMove = () => server.push({ 'main.js': 'theirs' });
  const next = await save({ 'hero.png': '2' }, known);
  expect([String(server.file('hero.png')), String(server.file('main.js'))]).toEqual(['2', 'theirs']);
  server.beforeMove = () => server.push({ 'hero.png': 'theirs' });
  await expect(save({ 'hero.png': '3' }, next.known)).rejects.toBeInstanceOf(ConflictError);
  expect(String(server.file('hero.png'))).toBe('theirs');
});

test('works on a branch with a slash in its name', async () => {
  const { server, save } = connect({});
  server.branches.set('art/new', server.branches.get('main')!);
  await save({ 'hero.png': '1' }, {}, { branch: 'art/new' });
  expect(String(server.file('hero.png', 'art/new'))).toBe('1');
  expect(server.file('hero.png')).toBeUndefined();
});

test('explains what went wrong', async () => {
  await expect(connect({}, 'bad').hub.login()).rejects.toThrow('no longer accepts this token');
  const { server, save } = connect({});
  server.refuseWrites = { status: 403, json: { message: 'Resource not accessible by personal access token' } };
  await expect(save({ 'a.png': '1' })).rejects.toThrow('Read and write');
  server.refuseWrites = { status: 422, json: { message: 'Repository rule violations found' } };
  await expect(save({ 'a.png': '1' })).rejects.toThrow('protected');
  const offline = new GitHub('x', () => Promise.reject(new TypeError('Failed to fetch')));
  await expect(offline.login()).rejects.toThrow('could not be reached');
});

test('cleans up a typed folder and refuses one Git cannot store', () => {
  expect(['/assets//art/ ', '', 'a/../b', '.git/x'].map(readFolder)).toEqual(['assets/art', '', null, null]);
});

test('the animation file is written only when it has something new', () => {
  const origin: Origin = { repo: 'a/b', branch: 'main', folder: 'art', known: { 'art/hero.json': 'x' }, info: 'same' };
  expect(infoChanged(origin, 'art/hero.png', true, 'same')).toBe(false);
  expect(infoChanged(origin, 'art/hero.png', false, 'emptied')).toBe(true);
  expect(infoChanged(origin, 'art/other.png', true, 'same')).toBe(true);
  expect(infoChanged(null, 'hero.png', false, '')).toBe(false);
});

test('a sprite remembers its place on GitHub until another one is opened', () => {
  const e = new Editor({ getItem: () => null, setItem: () => {} });
  const size = { frameWidth: 1, frameHeight: 1, margin: 0, spacing: 0 };
  e.create(1, 1, 2);
  e.playing.value = [0, 1];
  e.load(picture('rb'), { ...size, count: 2 }, 'hero.png', false, [{ name: 'walk', frames: [0, 1], fps: 8, loop: 'loop' }]);
  const json = e.infoText();
  e.propose('hero.png', picture('rb'), json, { repo: 'a/b', branch: 'main', folder: '', known: { 'hero.json': 'x' }, info: null });
  expect(e.origin.value).toBeNull(); // not before the frames are approved
  e.approve(size);
  expect(e.origin.value).toMatchObject({ repo: 'a/b', info: json });
  e.create(1, 1, 1);
  expect(e.origin.value).toBeNull();
});
