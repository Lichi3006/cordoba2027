/* Guarda la página en el teléfono para que abra sin internet.
   - La página: primero la de internet; si no hay señal o tarda, la última guardada.
   - Mapas, letras y fotos: lo que ya se vio queda guardado.
   - Los datos (api.github.com) no pasan por acá: los maneja la página. */
const BASE = "cala-base-1", MAPAS = "cala-mapas-1", FOTOS = "cala-fotos-1", MIAS = [BASE, MAPAS, FOTOS];
const PAGINA = new URL("./", self.registration.scope).href;
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
const LETRAS = "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700;800&display=swap";
const FIJOS = [LEAFLET + "leaflet.min.js", LEAFLET + "leaflet.min.css", LEAFLET + "images/layers.png", LEAFLET + "images/layers-2x.png"];
const LOCALES = ["manifest.webmanifest", "icono-192.png", "icono-512.png", "icono-180.png", "mapa-lib.js", "mapa.pmtiles"].map(x => PAGINA + x);
const MAX_MAPAS = 2500, ESPERA = 4000;

self.addEventListener("install", e => e.waitUntil((async () => {
  const c = await caches.open(BASE);
  await c.addAll([new Request(PAGINA, {cache:"reload"}), ...FIJOS, ...LOCALES]);
  /* sin las letras se ve igual, así que si fallan no frenan la instalación */
  try{
    const r = await fetch(LETRAS); if(!r.ok) throw 0;
    const css = await r.clone().text(); await c.put(LETRAS, r);
    await Promise.all([...css.matchAll(/url\((https:[^)]+)\)/g)].map(m => c.add(m[1])));
  }catch(x){}
  await self.skipWaiting();
})()));

self.addEventListener("activate", e => e.waitUntil((async () => {
  for(const k of await caches.keys()) if(k.startsWith("cala-") && !MIAS.includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

async function pagina(ev){
  const c = await caches.open(BASE), vieja = await c.match(PAGINA);
  /* se baja entera antes de usarla: con poca señal puede cortarse a la mitad */
  const nueva = (async () => {
    const r = await fetch(PAGINA, {cache:"no-cache"});
    if(!r.ok || r.redirected) throw new Error("página " + r.status);
    const cuerpo = await r.arrayBuffer();
    const h = {headers:{"Content-Type":"text/html; charset=utf-8"}};
    await c.put(PAGINA, new Response(cuerpo.slice(0), h));
    return new Response(cuerpo, h);
  })();
  if(!vieja) return nueva;
  ev.waitUntil(nueva.catch(() => {}));
  return Promise.race([nueva.catch(() => vieja), new Promise(ok => setTimeout(ok, ESPERA, vieja))]);
}
async function guardado(ev, nombre, max){
  const c = await caches.open(nombre), hay = await c.match(ev.request);
  if(hay) return hay;
  const r = await fetch(ev.request);
  if(r.ok || r.type === "opaque"){
    const copia = r.clone();
    ev.waitUntil((async () => {
      try{
        await c.put(ev.request, copia);
        if(max && Math.random() < .05){ const ks = await c.keys(); await Promise.all(ks.slice(0, Math.max(0, ks.length - max)).map(k => c.delete(k))); }
      }catch(x){}
    })());
  }
  return r;
}

/* el mapa se lee de a pedazos: se contestan desde la copia entera */
let mapa = null;
async function pedazo(q){
  const m = /^bytes=(\d+)-(\d+)$/.exec(q.headers.get("Range") || "");
  if(!mapa){ const r = await (await caches.open(BASE)).match(PAGINA + "mapa.pmtiles"); if(r) mapa = await r.arrayBuffer(); }
  if(!m || !mapa) return fetch(q);
  const a = +m[1], b = Math.min(+m[2], mapa.byteLength - 1);
  return new Response(mapa.slice(a, b + 1), {status:206, headers:{"Content-Type":"application/octet-stream", "Content-Length":String(b - a + 1), "Content-Range":`bytes ${a}-${b}/${mapa.byteLength}`}});
}

self.addEventListener("fetch", ev => {
  const q = ev.request; if(q.method !== "GET") return;
  const u = new URL(q.url);
  if(q.mode === "navigate"){
    if(u.origin + u.pathname === PAGINA || u.origin + u.pathname === PAGINA + "index.html") ev.respondWith(pagina(ev));
    return;
  }
  if(u.href === PAGINA + "mapa.pmtiles") return ev.respondWith(pedazo(q));
  if(/(^|\.)tile\.(openstreetmap|opentopomap)\.org$/.test(u.hostname)) return ev.respondWith(guardado(ev, MAPAS, MAX_MAPAS));
  if(u.hostname === "routing.openstreetmap.de") return ev.respondWith(guardado(ev, MAPAS, MAX_MAPAS));
  if(u.hostname === "cabaniasaldeaentresierras.com.ar") return ev.respondWith(guardado(ev, FOTOS));
  if(["cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"].includes(u.hostname) || LOCALES.includes(u.href)) ev.respondWith(guardado(ev, BASE));
});
