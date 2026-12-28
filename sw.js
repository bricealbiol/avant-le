// Fait marcher l'application sans connexion.
const COQUE = "avant-le-coque-1", MOTEUR = "avant-le-moteur-1";
const FICHIERS = ["./", "style.css", "app.js", "donnees.js", "dates.js", "lecture.js", "ouvrier.js", "moteur/ort.mjs",
  "polices/gabarito.woff2", "polices/doto.woff2", "manifest.webmanifest", "icones/192.png", "icones/512.png", "icones/180.png"];

addEventListener("install", e => {
  e.waitUntil(caches.open(COQUE).then(c => c.addAll(FICHIERS.map(f => new Request(f, { cache: "reload" })))).then(() => skipWaiting()));
});

addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(cles => Promise.all(cles.filter(c => c.startsWith("avant-le-") && c !== COQUE && c !== MOTEUR).map(c => caches.delete(c))))
    .then(() => clients.claim()));
});

addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (/\/moteur\/.*\.(wasm|txt)$/.test(url.pathname)) return;                  // géré par ouvrier.js, qui montre l'avancement
  // Réponse immédiate depuis l'appareil, et mise à jour en arrière-plan pour la prochaine ouverture.
  e.respondWith(caches.open(COQUE).then(async c => {
    const cle = e.request.mode === "navigate" ? "./" : e.request;
    const garde = await c.match(cle, { ignoreSearch: true });
    const reseau = fetch(e.request).then(r => { if (r.ok) c.put(cle, r.clone()); return r; });
    if (garde) { e.waitUntil(reseau.catch(() => {})); return garde; }
    return reseau;
  }));
});
