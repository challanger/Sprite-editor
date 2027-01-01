import { openFile, panel } from './app-state';
import { Notice } from './Notice';

/** What a first visit opens on. It stays until there is a sprite to edit. */
export function Start() {
  return (
    <main className="start">
      <h1>Sprite editor</h1>
      <div className="start-choices">
        <button type="button" className="primary" onClick={() => { panel.value = 'new'; }}>New sprite</button>
        <button type="button" onClick={() => { panel.value = 'new-tiles'; }}>New tile set</button>
        <button type="button" onClick={() => void openFile()}>Open from this device</button>
        <button type="button" onClick={() => { panel.value = 'github-open'; }}>Open from GitHub</button>
        <p className="hint">Open a PNG sprite sheet or tile set. If a sprite has animations, pick its JSON file too.</p>
      </div>
      <Notice />
    </main>
  );
}
