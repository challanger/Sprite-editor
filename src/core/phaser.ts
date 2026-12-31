import type { LoopMode } from './animation';
import type { Grid } from './grid';

export function textureKey(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'sprite';
}

/** The code that loads this sheet in Phaser 3 and plays the frames chosen in the preview. */
export function phaserCode(fileName: string, g: Grid, frames: number[], fps: number, mode: LoopMode): string {
  const key = JSON.stringify(textureKey(fileName)).replace(/^"|"$/g, "'");
  const file = `'${fileName.replace(/[\\']/g, '\\$&')}'`;
  if (g.count === 1) return `// preload()\nthis.load.image(${key}, ${file});\n\n// create()\nthis.add.image(x, y, ${key});`;
  const gaps = (g.margin ? `, margin: ${g.margin}` : '') + (g.spacing ? `, spacing: ${g.spacing}` : '');
  const load = `// preload()\nthis.load.spritesheet(${key}, ${file}, {\n  frameWidth: ${g.frameWidth}, frameHeight: ${g.frameHeight}${gaps}\n});`;
  if (!frames.length) return load;
  return `${load}\n\n// create()\nthis.anims.create({\n  key: ${key},\n  frames: this.anims.generateFrameNumbers(${key}, { frames: [${frames.join(', ')}] }),\n  frameRate: ${fps},\n  repeat: -1${mode === 'pingpong' ? ',\n  yoyo: true' : ''}\n});`;
}
