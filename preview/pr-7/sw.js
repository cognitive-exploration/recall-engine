// オフラインで使うための service worker。
// ページ本体はネットワーク優先（更新を早く届ける）、その他は先にキャッシュを返して裏で更新する。
//
// 試作版（PR ごとのプレビュー）は本番と同じオリジンの preview/<系統>/ に置かれる（app/src/channel.ts）。
// - 系統は登録 URL の ?channel= で受け取る。本番は従来どおり引数なし。
// - キャッシュ名を系統ごとに分け、他の系統のキャッシュは消さない。
// - 本番の service worker は preview/ 以下を扱わない（試作版のページで本番のキャッシュを上書きしないため）。
const CHANNEL = new URL(self.location.href).searchParams.get('channel') || '';
const PREVIEW_PREFIX = 'recall-preview-';
const CACHE = CHANNEL ? `${PREVIEW_PREFIX}${CHANNEL}-v1` : 'recall-v1';
const PREVIEW_PATH = new URL('./preview/', self.location.href).pathname;
const isOwnCache = (k) => (CHANNEL ? k.startsWith(`${PREVIEW_PREFIX}${CHANNEL}-`) : !k.startsWith(PREVIEW_PREFIX));

// 最初に開いたときは、ページの JS・CSS が service worker より先に読み込まれ、キャッシュに入らない。
// そのままだと 2 回目にオンラインで開くまでオフラインで使えないので、index.html が参照する assets/ も先に入れる。
async function precache() {
  const c = await caches.open(CACHE);
  await c.addAll(['./', './index.html', './manifest.webmanifest', './icon.svg']);
  const html = await (await c.match('./index.html')).text();
  const assets = [...html.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await c.addAll(assets);
}

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(precache());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => isOwnCache(k) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (!CHANNEL && url.pathname.startsWith(PREVIEW_PATH)) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((r) => {
          const copy = r.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return r;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      // 配信元によっては Vary: Origin が付き、モジュールの読み込み（Origin 付き）と一致しなくなるので Vary を無視する
      const cached = await c.match(req, { ignoreVary: true });
      const net = fetch(req)
        .then((r) => {
          if (r.ok) c.put(req, r.clone());
          return r;
        })
        .catch(() => cached);
      return cached || net;
    }),
  );
});
