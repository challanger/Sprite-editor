import { Component, useState, type ReactNode } from 'react';
import { clearDraft } from '../storage/draft';
import { editor, saveFile } from './app-state';

/** Shown instead of a blank page when the editor cannot go on. `savable` is false if the drawing was never opened. */
export function CrashScreen({ savable = false }: { savable?: boolean }) {
  const [sure, setSure] = useState(false);
  const startOver = async () => {
    await clearDraft().catch(() => {});
    location.reload();
  };
  return (
    <main className="crash" role="alert">
      <h1>The editor stopped working</h1>
      <p>Your last drawing should still be in this browser. Load the editor again to carry on.</p>
      <button type="button" className="primary" onClick={() => location.reload()}>Load again</button>
      {savable && <button type="button" onClick={() => void saveFile()}>Save the drawing as a file</button>}
      {sure
        ? <button type="button" onClick={() => void startOver()}>Yes, delete the drawing and start over</button>
        : <button type="button" onClick={() => setSure(true)}>Start over without this drawing</button>}
      <p className="hint">If loading again brings you back here, {savable ? 'save the drawing as a file and then start over' : 'start over'}.</p>
    </main>
  );
}

export class CrashGuard extends Component<{ children: ReactNode }, { crashed: boolean }> {
  override state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  override render() { return this.state.crashed ? <CrashScreen savable={editor.opened.value} /> : this.props.children; }
}
