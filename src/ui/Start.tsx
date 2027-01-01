import { openFile, panel } from './app-state';
import { Notice } from './Notice';

/** What a first visit opens on. It stays until there is a sprite to edit. */
export function Start() {
  return (
    <main className="start">
      <h1>Sprite editor</h1>
      <div className="start-choices">
        <button type="button" className="primary" onClick={() => { panel.value = 'new'; }}>New sprite</button>
        <button type="button" onClick={() => void openFile()}>Open from this device</button>
        <button type="button" onClick={() => { panel.value = 'github-open'; }}>Open from GitHub</button>
        <p className="hint">Open a PNG sprite sheet, together with its JSON file if it has animations.</p>
      </div>
      <Notice />
    </main>
  );
}
