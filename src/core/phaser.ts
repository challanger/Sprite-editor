import type { NamedAnimation, Playback } from './animation';
import { infoName } from './animationFile';
import type { Grid } from './grid';

export function textureKey(fileName: string): string {
  return fileName.replace(/\.[^.]*$/, '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '') || 'sprite';
}

const quote = (s: string) => `'${s.replace(/[\\']/g, '\\$&').replace(/[\n\r\u2028\u2029]/g, ' ')}'`;

/**
 * The code that loads this sheet in Phaser and creates its animations. With `useJson` it loads the JSON file
 * saved beside the image; otherwise every animation is written out. Without named ones it uses `preview`.
 */
export function phaserCode(fileName: string, g: Grid, animations: NamedAnimation[], preview: Playback, useJson: boolean): string {
  const texture = quote(textureKey(fileName));
  const file = quote(fileName);
  if (g.count === 1) return `// preload()\nthis.load.image(${texture}, ${file});\n\n// create()\nthis.add.image(x, y, ${texture});`;
  const gaps = (g.margin ? `, margin: ${g.margin}` : '') + (g.spacing ? `, spacing: ${g.spacing}` : '');
  const load = `// preload()\nthis.load.spritesheet(${texture}, ${file}, {\n  frameWidth: ${g.frameWidth}, frameHeight: ${g.frameHeight}${gaps}\n});`;
  const named = animations.filter((a) => a.frames.length);
  const list = named.length ? named : preview.frames.length ? [{ ...preview, name: textureKey(fileName) }] : [];
  if (!list.length) return load;
  const play = `this.add.sprite(x, y, ${texture}).play(${quote(list[0].name)});`;
  if (named.length && useJson) return `${load}\nthis.load.animation(${quote(`${textureKey(fileName)}-animations`)}, ${quote(infoName(fileName))});\n\n// create()\n${play}`;
  const create = list.map(({ name, frames, fps, loop }) =>
    `this.anims.create({\n  key: ${quote(name)},\n  frames: this.anims.generateFrameNumbers(${texture}, { frames: [${frames.join(', ')}] }),\n  frameRate: ${fps},\n  repeat: ${loop === 'once' ? 0 : -1}${loop === 'pingpong' ? ',\n  yoyo: true' : ''}\n});`);
  return `${load}\n\n// create()\n${create.join('\n')}\n${play}`;
}

/**
 * The code that shows a Tiled map drawn with this tile set. Tile size, margin and spacing come from the map.
 * Tiled names a new tile set after its image, which is the name Phaser looks up.
 */
export function phaserTilesCode(fileName: string): string {
  const texture = quote(textureKey(fileName));
  const name = quote(fileName.replace(/\.[^.]*$/, ''));
  return `// preload()
this.load.image(${texture}, ${quote(fileName)});
this.load.tilemapTiledJSON('map', 'map.json');

// create()
const map = this.make.tilemap({ key: 'map' });
// First the tile set's name in Tiled, then the image loaded above.
const tiles = map.addTilesetImage(${name}, ${texture});
for (const { name } of map.layers) map.createLayer(name, tiles, 0, 0);`;
}
