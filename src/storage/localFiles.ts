import type { SpriteFile, SpriteSource } from './source';

interface ClaudeDownloads { save(file: { filename: string; data: Blob }): Promise<unknown> }
declare global {
  interface Window { claude?: { use(name: string): Promise<unknown> } }
}

export class LocalFiles implements SpriteSource {
  // Asked for early, because the host can take a while to answer.
  private readonly hosted = window.claude?.use('downloads') as Promise<ClaudeDownloads | null> | undefined;

  open(): Promise<SpriteFile[]> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*,.json,application/json';
      input.multiple = true;
      input.onchange = () => {
        resolve([...(input.files ?? [])].map((file) => ({ name: file.name, blob: file })));
      };
      input.oncancel = () => resolve([]);
      input.click();
    });
  }

  async save(files: SpriteFile[]): Promise<string[]> {
    const saved: string[] = [];
    for (const file of files) {
      // Browsers can drop a second download that starts in the same moment as the first.
      if (saved.length && !this.hosted) await new Promise((r) => setTimeout(r, 400));
      if (await this.saveOne(file)) saved.push(file.name);
    }
    return saved;
  }

  private async saveOne({ name, blob }: SpriteFile): Promise<boolean> {
    // A page hosted on claude.ai may not start downloads itself and has to ask its host.
    if (this.hosted) {
      const downloads = await this.hosted;
      if (!downloads) throw new Error('Saving is not available in this view. Try opening the page in your browser.');
      try {
        await downloads.save({ filename: name, data: blob });
        return true;
      } catch (e) {
        const { code } = e as { code?: string };
        if (code === 'declined') return false;
        if (code === 'rate_limited') throw new Error('Another save is still open. Try again in a moment.');
        throw new Error('This app cannot save files. Open the page in your browser instead; your drawing stays here.');
      }
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return true;
  }
}
