// ELVON GROUPE: Service Worker (Caching)
// - الصفحة (HTML): من الإنترنت ديما (باش التحديثات يبانو دغيا)، وإلا ما كانش الإنترنت كنستعملو النسخة المحفوظة
// - الملفات الثابتة (tw.css?v=..، الإيقونات، Firebase، الخطوط): محفوظين ف التيليفون، كيتحدثو ف الخلفية
// - Firestore وELVON AI: ما كيتحفظوش أبدا (ديما مباشرة)
const CACHE = 'elvon-static-v26';
// صفحة التسويق ديما من الإنترنت (ماشي من الكاش) باش التحديثات تبان فوراً
const HTML_TIMEOUT = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('elvon-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

const STATIC_HOSTS = ['www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const isStatic = (url) => {
  if (url.origin === self.location.origin) return /\.(css|js|svg|png|jpg|jpeg|webp|ico|woff2?)$/i.test(url.pathname) && !url.pathname.endsWith('/sw.js');
  return STATIC_HOSTS.includes(url.hostname) && (url.hostname !== 'www.gstatic.com' || url.pathname.startsWith('/firebasejs/'));
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/\/marketing(\.html)?$/.test(url.pathname)) return;
  if (req.mode === 'navigate' && url.origin === self.location.origin) {
    e.respondWith(networkFirst(req));
    return;
  }
  if (isStatic(url)) e.respondWith(staleWhileRevalidate(e, req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await Promise.race([fetch(req, { cache: 'no-cache' }), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), HTML_TIMEOUT))]);
    if (res && res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    return fetch(req);
  }
}

async function staleWhileRevalidate(e, req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) cache.put(req, res.clone()); return res; }).catch(() => hit);
  if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
  return net;
}
