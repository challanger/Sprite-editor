const PATHS = {
  pencil: 'M4 20l1-5L16 4l4 4L9 19l-5 1zM14 6l4 4',
  eraser: 'M9 20h11M5 15l9-10 6 6-8 9H9l-4-5zM10 10l6 6',
  fill: 'M5 12l7-8 7 8-7 7-7-7zM5 12h14M20 16c2 3 1 4 0 4s-2-1 0-4z',
  line: 'M5 19L19 5',
  rect: 'M4 6h16v12H4z',
  ellipse: 'M12 4a8 8 0 100 16 8 8 0 000-16z',
  text: 'M5 7V4h14v3M12 4v16M9 20h6',
  picker: 'M4 20l1-4 8-8 3 3-8 8-4 1zM12 7l5 5M15 9l3-3a2 2 0 00-3-3l-3 3',
  select: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M11.500 4h1M11.500 20h1M4 11.500v1M20 11.500v1',
  hand: 'M12 3v18M3 12h18M12 3L9 6M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3',
  undo: 'M8 5L4 9l4 4M4 9h10a5 5 0 010 10H9',
  redo: 'M16 5l4 4-4 4M20 9H10a5 5 0 000 10h5',
  play: 'M7 4l13 8-13 8z',
  pause: 'M8 5v14M16 5v14',
  menu: 'M4 6h16M4 12h16M4 18h16',
  open: 'M3 19V5h6l2 3h10v11z',
  save: 'M12 4v11M7 10l5 5 5-5M4 20h16',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  star: 'M12 3l2.7 5.8 6.3.8-4.600 4.300 1.200 6.200L12 17l-5.600 3.100 1.200-6.200L3 9.600l6.300-.8z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  layers: 'M12 3l9 5-9 5-9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5',
  close: 'M6 6l12 12M18 6L6 18',
} as const;

export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);
