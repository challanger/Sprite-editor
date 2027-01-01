import { useSignals } from '@preact/signals-react/runtime';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { infoName } from '../core/animationFile';
import { joinPath, readFolder, splitPath } from '../core/origin';
import type { GitHub, RemoteSprite, Repo } from '../storage/github';
import { editor, openFile, panel } from './app-state';
import { account, blockedHere, ConflictError, connect, disconnect, HOME, lastPlace, openRemote, problem, saveRemote, type Place } from './github-state';

const NEW_TOKEN = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
  name: 'Sprite editor', description: 'Lets the sprite editor open and save sprites.', expires_in: '90', contents: 'write' })}`;

/** Loads something and keeps the newest answer. `key` says when to load again. */
function useLoad<T>(key: string | null, load: () => Promise<T>): { data: T | null; error: string } {
  const [state, set] = useState<{ key: string | null; data: T | null; error: string }>({ key: null, data: null, error: '' });
  useEffect(() => {
    if (key === null) return;
    let current = true;
    load().then((data) => current && set({ key, data, error: '' }), (e) => current && set({ key, data: null, error: problem(e) }));
    return () => { current = false; };
  }, [key]);
  return state.key === key ? state : { data: null, error: '' };
}

function Connect() {
  const [token, setToken] = useState('');
  const [stay, setStay] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try { await connect(token.trim(), stay); } catch (x) { setError(problem(x)); setBusy(false); }
  };
  return (
    <form className="github" onSubmit={(e) => void submit(e)}>
      <p>GitHub gives you a token, which is a password for just the repositories you pick.</p>
      <ol>
        <li><a href={NEW_TOKEN} target="_blank" rel="noreferrer">Create a token on GitHub</a>. The form is filled in for you.</li>
        <li>Under “Repository access”, choose “Only select repositories” and pick your game.</li>
        <li>Generate the token, copy it and paste it here.</li>
      </ol>
      <label className="field">Token
        <input id="github-token" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={token} onChange={(e) => setToken(e.currentTarget.value)} />
      </label>
      <label className="check"><input type="checkbox" checked={stay} onChange={(e) => setStay(e.currentTarget.checked)} /> Stay connected on this device</label>
      <p className="hint">The token is kept in this browser and sent only to GitHub. You can delete it on GitHub at any time.</p>
      {error && <p className="warn" role="alert">{error}</p>}
      <div className="footer"><button className="primary" disabled={busy || !token.trim()}>{busy ? 'Connecting…' : 'Connect'}</button></div>
    </form>
  );
}

function Connected({ children }: { children: (hub: GitHub) => ReactNode }) {
  useSignals();
  if (blockedHere) return <p>This copy of the editor runs inside claude.ai, which does not let it reach GitHub. Use <a href={HOME} target="_blank" rel="noreferrer">the editor at its own address</a> for that.</p>;
  if (!account.value) return <Connect />;
  const { login, hub } = account.value;
  return (
    <>
      {children(hub)}
      <p className="hint account">Connected as {login}<button type="button" className="link" onClick={disconnect}>Disconnect</button></p>
    </>
  );
}

/** The repository and branch, which the open and save panels both ask for. */
function usePlace(hub: GitHub, start: Omit<Place, 'folder'> | null) {
  const [chosen, choose] = useState(start);
  const { data: repos, error } = useLoad('repos', () => hub.repos());
  // A remembered repository may be gone, or the new token may not reach it.
  const repo = repos?.find((r) => r.name === chosen?.repo) ?? repos?.[0] ?? null;
  const name = repo?.name ?? null;
  const { data: branches, error: branchError } = useLoad(name, () => hub.branches(name!));
  const branch = !repo || !branches ? null : chosen?.repo === name && branches.includes(chosen.branch) ? chosen.branch : branches.includes(repo.branch) ? repo.branch : branches[0] ?? null;
  return { repos, branches, repo, branch, error: error || branchError, choose };
}

function PlaceFields({ place: { repos, branches, repo, branch, choose } }: { place: ReturnType<typeof usePlace> }) {
  const pick = (r: Repo) => choose({ repo: r.name, branch: r.branch });
  return (
    <div className="place">
      <label className="field">Repository
        <select id="github-repo" disabled={!repos} value={repo?.name ?? ''} onChange={(e) => pick(repos!.find((r) => r.name === e.currentTarget.value)!)}>
          {repos ? repos.map((r) => <option key={r.name}>{r.name}</option>) : <option value="">Loading…</option>}
        </select>
      </label>
      <label className="field">Branch
        <select id="github-branch" disabled={!branches} value={branch ?? ''} onChange={(e) => choose({ repo: repo!.name, branch: e.currentTarget.value })}>
          {branches ? branches.map((b) => <option key={b}>{b}</option>) : <option value="">Loading…</option>}
        </select>
      </label>
    </div>
  );
}

const NO_REPOS = <p className="warn">This token reaches no repositories. Edit it on GitHub and add your game under “Repository access”.</p>;

function Browse({ hub }: { hub: GitHub }) {
  const place = usePlace(hub, editor.origin.value ?? lastPlace());
  const { repo, branch } = place;
  const [filter, setFilter] = useState('');
  const [opening, setOpening] = useState('');
  const [failed, setFailed] = useState('');
  const { data, error } = useLoad(repo && branch ? `${repo.name}:${branch}` : null, () => hub.sprites(repo!.name, branch!));
  const shown = data?.sprites.filter((s) => s.path.toLowerCase().includes(filter.trim().toLowerCase())) ?? [];
  const open = async (sprite: RemoteSprite) => {
    setOpening(sprite.path);
    setFailed('');
    try { await openRemote(hub, repo!.name, branch!, sprite); } catch (e) { setFailed(problem(e)); setOpening(''); }
  };
  const trouble = failed || place.error || error;
  return (
    <>
      <PlaceFields place={place} />
      {place.repos?.length === 0 && NO_REPOS}
      {data && data.sprites.length > 6 && <input aria-label="Find a sprite" placeholder="Find a sprite" value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />}
      {trouble ? <p className="warn" role="alert">{trouble}</p> : !data && place.repos?.length !== 0 && <p className="hint" role="status">Looking for sprites…</p>}
      {data && !shown.length && <p className="hint">{data.sprites.length ? 'No sprite matches.' : 'There are no PNG files on this branch.'}</p>}
      {data?.partial && <p className="warn">This repository is too large for GitHub to list in full, so some sprites may be missing.</p>}
      <div className="sprites" role="group" aria-label="Sprites">
        {shown.slice(0, 200).map((s) => {
          const { folder, name } = splitPath(s.path);
          return (
            <button type="button" key={s.path} disabled={!!opening} onClick={() => void open(s)}>
              <strong>{name}</strong>{folder && <small>{folder}</small>}{opening === s.path && <small>Opening…</small>}
            </button>
          );
        })}
      </div>
      {shown.length > 200 && <p className="hint">Showing the first 200 of {shown.length}. Type part of a name to find others.</p>}
    </>
  );
}

export function OpenFromGitHub() {
  return (
    <div className="github">
      <button type="button" onClick={() => { panel.value = null; void openFile(); }}>Open from this device instead</button>
      <Connected>{(hub) => <Browse hub={hub} />}</Connected>
    </div>
  );
}

function SaveForm({ hub }: { hub: GitHub }) {
  useSignals();
  const origin = editor.origin.value;
  const start = origin ?? lastPlace();
  const place = usePlace(hub, start);
  const [name, setName] = useState(`${editor.fileName.value.replace(/\.[^.]*$/, '') || 'sprite'}.png`);
  const [folderText, setFolder] = useState(start?.folder ?? '');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState<ConflictError | null>(null);
  const folder = readFolder(folderText);
  const file = `${name.trim().replace(/\.png$/i, '') || 'sprite'}.png`;
  const bad = folder === null || /[\\/]/.test(file);
  const usual = `${origin && Object.hasOwn(origin.known, joinPath(origin.folder, file)) ? 'Update' : 'Add'} ${file}`;
  const edit = (set: (v: string) => void) => (e: { currentTarget: { value: string } }) => { set(e.currentTarget.value); setConflict(null); };

  const save = async (replace: boolean) => {
    setBusy(true);
    setError('');
    setConflict(null);
    try { await saveRemote(hub, { repo: place.repo!.name, branch: place.branch!, folder: folder! }, file, message.trim() || usual, replace); } catch (e) {
      if (e instanceof ConflictError) setConflict(e); else setError(problem(e));
      setBusy(false);
    }
  };
  return (
    <form className="github" onSubmit={(e) => { e.preventDefault(); void save(false); }}>
      <fieldset disabled={busy}>
        <PlaceFields place={{ ...place, choose: (p) => { place.choose(p); setConflict(null); } }} />
        {place.repos?.length === 0 && NO_REPOS}
        <div className="place">
          <label className="field">Folder<input id="github-folder" placeholder="Top of the repository" autoCapitalize="off" spellCheck={false} value={folderText} onChange={edit(setFolder)} /></label>
          <label className="field">File name<input id="github-name" autoCapitalize="off" spellCheck={false} value={name} onChange={edit(setName)} /></label>
        </div>
        <label className="field">Note for the history<input id="github-message" placeholder={usual} value={message} onChange={(e) => setMessage(e.currentTarget.value)} /></label>
      </fieldset>
      {bad && <p className="warn">This folder or file name cannot be used.</p>}
      {(error || place.error) && <p className="warn" role="alert">{error || place.error}</p>}
      {conflict && <div className="warn" role="alert">
        {conflict.changed.length > 0 && <p>{conflict.changed.join(' and ')} changed on GitHub since you opened it.</p>}
        {conflict.unseen.length > 0 && <p>{conflict.unseen.join(' and ')} is already there, and you have not opened it here.</p>}
        <p>Save under another name to keep both, or replace it. GitHub keeps the old version in the history.</p>
      </div>}
      {!conflict && editor.doc.animations.length > 0 && <p className="hint">Your named animations go into {infoName(file)} beside it.</p>}
      <div className="footer">
        {conflict && <button type="button" onClick={() => void save(true)}>Replace it</button>}
        <button className="primary" disabled={busy || bad || !place.branch || !!conflict}>{busy ? 'Saving…' : 'Save to GitHub'}</button>
      </div>
    </form>
  );
}

export const SaveToGitHub = () => <Connected>{(hub) => <SaveForm hub={hub} />}</Connected>;
