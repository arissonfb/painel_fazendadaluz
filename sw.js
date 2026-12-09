// Service worker do Painel Pecuário (PWA)
//
// Estratégia:
//  - Arquivos do painel (HTML, JS, CSS, imagens): REDE PRIMEIRO. Com internet, sempre a versão
//    publicada mais recente; a cópia guardada só é usada sem conexão (ou se a rede demorar demais).
//  - Fontes do Google: cópia guardada primeiro, atualizada em segundo plano.
//  - API (painel-pecuario-api) e qualquer outro domínio: nunca passam pelo cache.
//
// Ao publicar mudanças grandes, altere CACHE_VERSION para limpar as cópias antigas.

const CACHE_VERSION = "painel-20261209c";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const FONT_CACHE = `${CACHE_VERSION}-fonts`;
const NETWORK_TIMEOUT_MS = 6000;

const SHELL_FILES = [
  "./",
  "./index.html",
  "./app.js",
  "./styles.css",
  "./minuano-ai.js",
  "./minuano-app.js",
  "./manifest.webmanifest",
  "./assets/chart.umd.min.js",
  "./assets/jspdf.umd.min.js",
  "./assets/jspdf.autotable.min.js",
  "./assets/angus-login.svg",
  "./assets/angus.jpg",
  "./assets/bull.svg",
  "./assets/calf.svg",
  "./assets/cow.svg",
  "./assets/herd.svg",
  "./assets/sheep.svg",
  "./assets/logo-da-luz.jpg",
  "./assets/logo-da-luz-transp.png",
  "./assets/icons/icon-192.png",
  "./assets/icons/apple-touch-icon.png",
  "./assets/icons/favicon-32.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Um arquivo que falhe não impede a instalação dos demais.
    await Promise.all(SHELL_FILES.map((url) =>
      fetch(url, { cache: "no-cache" })
        .then((response) => (response.ok ? cache.put(url, response) : null))
        .catch(() => null)
    ));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => !key.startsWith(CACHE_VERSION)).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request));
    return;
  }
  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    event.respondWith(staleWhileRevalidate(request, FONT_CACHE));
  }
  // API e demais domínios: comportamento normal do navegador (sem cache).
});

async function networkFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  const network = fetch(request).then((response) => {
    if (response.ok && response.type === "basic") {
      const copy = response.clone();
      // Guarda com e sem o ?v= — o fallback offline encontra o arquivo em qualquer versão.
      cache.put(request, copy.clone());
      cache.put(stripSearch(request.url), copy);
    }
    return response;
  });

  try {
    return await withTimeout(network, NETWORK_TIMEOUT_MS);
  } catch {
    // Rede lenta: só serve a cópia da MESMA versão (mesmo ?v=), para nunca misturar
    // um index.html novo com um app.js antigo. A página navegada pode vir da cópia.
    const sameVersion = await cache.match(request)
      || (request.mode === "navigate" ? await findCached(cache, request) : null);
    if (sameVersion) return sameVersion;
    try {
      return await network;
    } catch {
      // Sem conexão de fato: qualquer cópia guardada serve.
      const cached = await findCached(cache, request);
      if (cached) return cached;
      return new Response("Sem conexão e sem cópia guardada deste arquivo.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" }
      });
    }
  }
}

async function findCached(cache, request) {
  const exact = await cache.match(request);
  if (exact) return exact;
  const noSearch = await cache.match(request, { ignoreSearch: true });
  if (noSearch) return noSearch;
  if (request.mode === "navigate") {
    return (await cache.match("./index.html")) || (await cache.match("./"));
  }
  return null;
}

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request).then((response) => {
    if (response.ok || response.type === "opaque") cache.put(request, response.clone());
    return response;
  }).catch(() => cached);
  return cached || network;
}

function stripSearch(url) {
  const u = new URL(url);
  u.search = "";
  return u.toString();
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });
}
