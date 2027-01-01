import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import type { Plugin } from 'vite';

/** Runs in the browser as sw.js. `VERSION` and `FILES` are filled in by the build. */
const WORKER = `
const CACHE = 'sprite-editor-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((names) => Promise.all(names.filter((n) => n.startsWith('sprite-editor-') && n !== CACHE).map((n) => caches.delete(n))))
    .then(() => self.clients.claim()));
});

// The page comes from the network so that an update shows at once, and from the cache if there is no answer within 3 seconds.
async function page(request) {
  const cached = () => caches.match('./', { ignoreVary: true });
  const late = new Promise((resolve) => setTimeout(resolve, 3000)).then(cached);
  const fresh = fetch(request).then((r) => (r.ok ? r : cached().then((c) => c ?? r)), cached);
  return (await Promise.race([fresh, late])) ?? (await fresh) ?? Response.error();
}

self.addEventListener('fetch', (e) => {
  const { request } = e;
  // GitHub and everything else from another address goes straight to the network and is never kept.
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') e.respondWith(page(request));
  // Hosts may mark files as varying by origin, which makes no difference here but would hide them from a script tag.
  else e.respondWith(caches.match(request, { ignoreVary: true }).then((r) => r ?? fetch(request)));
});
`;

/** Makes the built editor installable, and usable without a connection after the first visit. */
export function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'link', attrs: { rel: 'manifest', href: './manifest.webmanifest' }, injectTo: 'head' },
      { tag: 'link', attrs: { rel: 'apple-touch-icon', href: './pencil-apple-192.png' }, injectTo: 'head' },
    ],
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const hash = createHash('sha256').update(WORKER);
        for (const [name, file] of Object.entries(bundle)) hash.update(name).update(file.type === 'chunk' ? file.code : file.source);
        const still = readdirSync('public');
        for (const name of still) hash.update(name).update(readFileSync(`public/${name}`));
        const files = ['./', ...Object.keys(bundle).filter((n) => n !== 'index.html'), ...still];
        this.emitFile({ type: 'asset', fileName: 'sw.js',
          source: `const VERSION = '${hash.digest('hex').slice(0, 12)}';\nconst FILES = ${JSON.stringify(files)};${WORKER}` });
      },
    },
  };
}
