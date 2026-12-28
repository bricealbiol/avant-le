// Travaille à part pour que l'écran reste fluide pendant la lecture.
import * as ort from "./moteur/ort.mjs";
import { creerLecteur, analyser } from "./lecture.js";
import { trouverDates } from "./dates.js";

// Les deux modèles sont rangés en base64 dans des .txt : tous les hébergeurs savent servir ce type de fichier.
const FICHIERS = [["./moteur/ort.wasm", 14848852], ["./moteur/reperage.txt", 6327356], ["./moteur/lecture.txt", 10222040]];
const TOTAL = FICHIERS.reduce((s, f) => s + f[1], 0);
let pret = null;

async function telecharger(adresse, avance) {
  // Gardé sur l'appareil : la lecture marche ensuite sans connexion.
  const cache = await caches.open("avant-le-moteur-1").catch(() => null);
  const garde = await cache?.match(adresse).catch(() => null);
  if (garde) { const b = await garde.arrayBuffer(); avance(b.byteLength); return b; }
  const rep = await fetch(adresse);
  if (!rep.ok) throw new Error(`${adresse} : ${rep.status}`);
  const morceaux = [], lecteur = rep.body.getReader();
  for (let l; !(l = await lecteur.read()).done;) { morceaux.push(l.value); avance(l.value.length); }
  const blob = new Blob(morceaux);
  await cache?.put(adresse, new Response(blob)).catch(() => {});
  return blob.arrayBuffer();
}

function octets(tampon) {
  const texte = new TextDecoder("latin1").decode(tampon);
  if (Uint8Array.fromBase64) return Uint8Array.fromBase64(texte);
  const brut = atob(texte), o = new Uint8Array(brut.length);
  for (let i = 0; i < o.length; i++) o[i] = brut.charCodeAt(i);
  return o;
}

async function charger() {
  let recu = 0;
  const avance = n => { recu += n; postMessage({ type: "progres", part: Math.min(1, recu / TOTAL) }); };
  const [wasm, reperage, lecture] = await Promise.all(FICHIERS.map(f => telecharger(new URL(f[0], import.meta.url).href, avance)));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmBinary = wasm;
  const options = { executionProviders: ["wasm"] };
  const sr = await ort.InferenceSession.create(octets(reperage), options);
  const sl = await ort.InferenceSession.create(octets(lecture), options);
  postMessage({ type: "pret" });
  return creerLecteur(ort, sr, sl);
}

const lecteurPret = () => (pret ??= charger().catch(e => { pret = null; throw e; }));

addEventListener("message", async ({ data: m }) => {
  try {
    const lecteur = await lecteurPret();
    if (m.type === "lire") postMessage({ type: "lu", n: m.n, resultat: await analyser(lecteur, m.image, trouverDates) });
  } catch (e) {
    postMessage({ type: "erreur", n: m.n, message: String(e?.message ?? e) });
  }
});
