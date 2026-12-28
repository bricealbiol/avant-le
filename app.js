import { ouvrirDonnees } from "./donnees.js";

const $ = id => document.getElementById(id);
const h = t => String(t ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LIEUX = { frigo: "Frigo", congelateur: "Congélateur", placard: "Placard" };
const surClaude = !!window.claude;
const installee = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;

let produits = [], donnees = null, filtre = "tout", cherche = "", pretes = false;

/* ---------- Dates ---------- */
const enDate = iso => { const [a, m, j] = iso.split("-"); return new Date(+a, m - 1, +j); };
const enIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const joursAvant = iso => Math.round((enDate(iso) - enDate(enIso(new Date()))) / 864e5);
const tampon = iso => { const [a, m, j] = iso.split("-"); return `${j}/${m}/${a.slice(2)}`; };
const pluriel = (n, mot) => `${n} ${mot}${n > 1 && !mot.endsWith("s") ? "s" : ""}`;
const duree = n => (n <= 60 ? pluriel(n, "jour") : n < 700 ? `${Math.round(n / 30.4)} mois` : pluriel(Math.round(n / 365), "an"));
function quand(n) {
  if (n === 0) return "aujourd'hui";
  if (n === 1) return "demain";
  if (n === -1) return "depuis hier";
  return n > 0 ? `dans ${duree(n)}` : `depuis ${duree(-n)}`;
}

/* ---------- Liste ---------- */
const GROUPES = [
  { cle: "depasse", titre: "Date dépassée", dans: n => n < 0 },
  { cle: "vite", titre: "À manger maintenant", dans: n => n <= 3 },
  { cle: "semaine", titre: "Cette semaine", dans: n => n <= 7 },
  { cle: "mois", titre: "Dans le mois", dans: n => n <= 31 },
  { cle: "tard", titre: "Plus tard", dans: () => true },
];

function detail(p, n) {
  const lieu = LIEUX[p.lieu] ?? "";
  if (n >= 0) return `${quand(n)}, ${lieu.toLowerCase()}`;
  if (p.lieu === "congelateur") return `${quand(n)}, congélateur`;
  return `${quand(n)}. ${p.type === "DDM" ? "Souvent encore bon : regardez, sentez." : "Ne le mangez plus."}`;
}

function ligne(p) {
  const n = joursAvant(p.date), nom = p.nom || "Sans nom", src = donnees?.adressePhoto(p);
  const image = src ? `<img class="image" src="${h(src)}" alt="" loading="lazy">` : `<span class="image" aria-hidden="true">${h(nom[0].toUpperCase())}</span>`;
  return `<li><button type="button" class="ouvrir" id="p-${h(p.id)}" data-ouvrir="${h(p.id)}">${image}
    <span><b>${h(nom)}</b><time class="tampon" datetime="${h(p.date)}">${h(tampon(p.date))}</time><span class="quand">${h(detail(p, n))}</span></span></button>
    <button type="button" class="fini" id="f-${h(p.id)}" data-fini="${h(p.id)}" aria-label="Terminé : ${h(nom)}" title="Terminé"><span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.500 4.500 4.500L19 7.500"/></svg></span></button></li>`;
}

function afficher() {
  const actif = document.activeElement?.id;
  const tries = [...produits].sort((a, b) => a.date.localeCompare(b.date) || (a.nom ?? "").localeCompare(b.nom ?? ""));
  entete(tries);

  $("outils").hidden = tries.length < 2;
  $("recherche").hidden = tries.length < 6 && !cherche;
  const compte = l => tries.filter(p => p.lieu === l).length;
  if (filtre !== "tout" && !compte(filtre)) filtre = "tout";
  $("lieux").innerHTML = [["tout", "Tout", tries.length], ...Object.entries(LIEUX).map(([c, n]) => [c, n, compte(c)])]
    .filter(([, , n]) => n).map(([c, n, k]) => `<button type="button" id="l-${c}" data-lieu="${c}" aria-pressed="${c === filtre}">${n} ${k}</button>`).join("");

  const plat = t => (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const vus = tries.filter(p => (filtre === "tout" || p.lieu === filtre) && plat(p.nom).includes(plat(cherche)));
  const restants = new Set(vus);
  let html = "";
  for (const g of GROUPES) {
    const ici = [...restants].filter(p => g.dans(joursAvant(p.date)));
    ici.forEach(p => restants.delete(p));
    if (ici.length) html += `<section class="${g.cle}"><div class="cadre"><h2>${g.titre}</h2><ul>${ici.map(ligne).join("")}</ul></div></section>`;
  }
  if (!html && cherche) html = `<div class="cadre rien"><p>Aucun produit ne correspond à « ${h(cherche)} ».</p></div>`;
  else if (!html && pretes) html = `<div class="cadre rien"><h2>Commencez par un produit du frigo</h2><ol>
      <li>Photographiez le produit, côté date. Pas besoin de zoomer.</li>
      <li>Vérifiez la date lue et donnez un nom au produit.</li>
      <li>La liste se range toute seule, le plus urgent en haut.</li></ol></div>`;
  $("liste").innerHTML = html;
  if (actif && document.activeElement === document.body) $(actif)?.focus();

  const urgents = tries.filter(p => joursAvant(p.date) <= 3).length;
  if (installee) (urgents ? navigator.setAppBadge?.(urgents) : navigator.clearAppBadge?.())?.catch?.(() => {});
}

function entete(tries) {
  if (!pretes) return;
  const passes = tries.filter(p => joursAvant(p.date) < 0).length;
  const vite = tries.filter(p => { const n = joursAvant(p.date); return n >= 0 && n <= 3; });
  const suivant = tries.find(p => joursAvant(p.date) >= 0);
  $("brique-date").textContent = suivant ? tampon(suivant.date) : "--/--/--";
  if (!tries.length) {
    $("titre").textContent = "Une photo, et la date est notée";
    $("sous").textContent = "Aucun produit pour l'instant.";
    return;
  }
  $("titre").textContent = vite.length ? `${pluriel(vite.length, "produit")} à finir d'ici 3 jours` : passes ? `${pluriel(passes, "date")} dépassée${passes > 1 ? "s" : ""}` : "Rien ne presse";
  const n = suivant && joursAvant(suivant.date);
  $("sous").textContent = suivant ? `Le prochain : ${suivant.nom || "produit sans nom"}, ${quand(n)}.` : "Triez les produits ci-dessous.";
}

$("lieux").addEventListener("click", e => { const b = e.target.closest("[data-lieu]"); if (b) { filtre = b.dataset.lieu; afficher(); } });
$("recherche").addEventListener("input", e => { cherche = e.target.value.trim(); afficher(); });
$("liste").addEventListener("click", e => {
  const o = e.target.closest("[data-ouvrir]"), f = e.target.closest("[data-fini]");
  if (o) ouvrirFiche({ ...produits.find(p => p.id === o.dataset.ouvrir) });
  if (f) retirer(f.dataset.fini);
});

/* ---------- Enregistrer, retirer, annuler ---------- */
let finAvis = null;
function avis(texte, annuler, ensuite) {
  finAvis?.();
  $("avis-texte").textContent = texte;
  $("annuler").hidden = !annuler;
  $("avis").hidden = false;
  const clore = () => { clearTimeout(t); $("avis").hidden = true; finAvis = null; };
  const t = setTimeout(() => finAvis?.(), annuler ? 7000 : 4000);
  finAvis = () => { clore(); ensuite?.(); };
  $("annuler").onclick = () => { clore(); annuler?.(); };
}
const echec = () => avis("L'enregistrement n'a pas marché. Réessayez dans un instant.");

async function retirer(id) {
  const p = produits.find(x => x.id === id);
  if (!p) return;
  try { await donnees.supprimer(id); } catch { return echec(); }
  avis(`Retiré de la liste : ${p.nom || "sans nom"}`, () => donnees.enregistrer(p).catch(echec), () => donnees.oublierPhoto(p.photo));
}

/* ---------- Habitudes : le même produit se range toujours au même endroit ---------- */
const habitudes = () => { try { return JSON.parse(localStorage.getItem("avant-le-habitudes")) ?? {}; } catch { return {}; } };
function retenir(p) {
  if (!p.nom) return;
  try {
    const t = habitudes(); delete t[p.nom]; t[p.nom] = [p.lieu, p.type];
    localStorage.setItem("avant-le-habitudes", JSON.stringify(Object.fromEntries(Object.entries(t).slice(-150))));
  } catch { /* sans mémoire, on continue */ }
}

/* ---------- Lecture des dates (dans un ouvrier séparé) ---------- */
let ouvrier = null, numero = 0, part = 0, moteurPret = false;
const attentes = new Map();
function moteur() {
  if (ouvrier) return ouvrier;
  ouvrier = new Worker(new URL("./ouvrier.js", import.meta.url), { type: "module" });
  ouvrier.onmessage = ({ data: m }) => {
    if (m.type === "progres") { part = m.part; progression(); }
    if (m.type === "pret") { moteurPret = true; progression(); }
    if (m.type === "lu") { attentes.get(m.n)?.ok(m.resultat); attentes.delete(m.n); }
    if (m.type === "erreur") { attentes.get(m.n)?.ko(new Error(m.message)); attentes.delete(m.n); }
  };
  ouvrier.onerror = () => { for (const a of attentes.values()) a.ko(new Error("ouvrier")); attentes.clear(); ouvrier = null; };
  ouvrier.postMessage({ type: "charger", n: 0 });
  return ouvrier;
}
function lire(image) {
  const n = ++numero;
  return new Promise((ok, ko) => { attentes.set(n, { ok, ko }); moteur().postMessage({ type: "lire", n, image }, [image.data.buffer]); });
}
function progression() {
  if (brouillon?.enLecture) $("etat").textContent = texteLecture();
  pied();
}
const texteLecture = () => (moteurPret || part >= 1 ? "Lecture de la date…" : `Première utilisation : préparation de la lecture, ${Math.round(part * 100)} %. Vous pouvez déjà remplir la suite.`);

/* ---------- Appareil photo ---------- */
let flux = null, pour = "date", cameraRefusee = surClaude || !navigator.mediaDevices?.getUserMedia;

async function photographier(quoi) {
  pour = quoi;
  if (quoi === "date") moteur();
  if (cameraRefusee) return $("fichier-photo").click();
  $("consigne").textContent = quoi === "date" ? "Cadrez le produit, date visible" : "Cadrez le produit tel que vous le reconnaissez";
  $("lampe").hidden = true;
  $("camera").showModal();
  try {
    const f = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 2560 }, height: { ideal: 1440 } } });
    if (!$("camera").open) return f.getTracks().forEach(t => t.stop());
    flux = f;
    $("video").srcObject = f;
    const piste = f.getVideoTracks()[0], peut = piste.getCapabilities?.() ?? {};
    if (peut.focusMode?.includes("continuous")) piste.applyConstraints({ advanced: [{ focusMode: "continuous" }] }).catch(() => {});
    if (peut.torch) { $("lampe").hidden = false; $("lampe").setAttribute("aria-pressed", "false"); }
  } catch (e) {
    $("consigne").textContent = e.name === "NotAllowedError"
      ? "L'accès à l'appareil photo est refusé. Autorisez-le dans les réglages, ou choisissez une photo en bas à gauche."
      : "Pas d'appareil photo ici. Choisissez une photo en bas à gauche.";
  }
}
function fermerCamera() {
  flux?.getTracks().forEach(t => t.stop());
  flux = null; $("video").srcObject = null;
  if ($("camera").open) $("camera").close();
}
$("camera").addEventListener("close", fermerCamera);
$("camera-fermer").onclick = fermerCamera;
$("lampe").onclick = () => {
  const allumer = $("lampe").getAttribute("aria-pressed") !== "true";
  flux?.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: allumer }] }).then(() => $("lampe").setAttribute("aria-pressed", allumer), () => {});
};
$("galerie").onclick = () => $("fichier-galerie").click();
$("declencher").onclick = () => {
  const v = $("video");
  if (!v.videoWidth) return;
  // Ne garder que ce que montre le cadre, avec un peu de marge.
  const e = v.getBoundingClientRect(), c = $("viseur").getBoundingClientRect();
  const k = Math.max(e.width / v.videoWidth, e.height / v.videoHeight), marge = pour === "date" ? 0.04 : 0;
  const x = (c.left - e.left - (e.width - v.videoWidth * k) / 2 - c.width * marge) / k, y = (c.top - e.top - (e.height - v.videoHeight * k) / 2 - c.height * marge) / k;
  const toile = decoupe(v, x, y, c.width * (1 + 2 * marge) / k, c.height * (1 + 2 * marge) / k, v.videoWidth, v.videoHeight, 1600);
  navigator.vibrate?.(20);
  fermerCamera();
  recevoir(toile);
};
for (const id of ["fichier-photo", "fichier-galerie"]) $(id).addEventListener("change", async e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  fermerCamera();
  try {
    const im = await createImageBitmap(f, { imageOrientation: "from-image" });
    recevoir(decoupe(im, 0, 0, im.width, im.height, im.width, im.height, 2400));
  } catch { avis("Cette photo n'a pas pu être ouverte. Essayez avec une autre."); }
});

function decoupe(source, x, y, l, t, L, H, max) {
  x = Math.max(0, x); y = Math.max(0, y); l = Math.min(l, L - x); t = Math.min(t, H - y);
  const k = Math.min(1, max / Math.max(l, t)), c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(l * k)); c.height = Math.max(1, Math.round(t * k));
  const p = c.getContext("2d", { willReadFrequently: true });
  p.imageSmoothingQuality = "high";
  p.drawImage(source, x, y, l, t, 0, 0, c.width, c.height);
  return c;
}
// L'image de la liste montre toute la vue, pas seulement la date.
function vignette(c) {
  const cote = Math.min(c.width, c.height);
  return decoupe(c, (c.width - cote) / 2, (c.height - cote) / 2, cote, cote, c.width, c.height, 240).toDataURL("image/jpeg", 0.75);
}

function recevoir(toile) {
  if (pour === "produit") {
    if (!brouillon) return;
    brouillon.photo = vignette(toile); brouillon.photoProduit = true;
    return montrerVignette();
  }
  if (!brouillon) ouvrirFiche({});
  Object.assign(brouillon, { toile, zone: null, dateTouchee: false });
  $("cliche").hidden = false;
  const t = $("toile");
  t.width = toile.width; t.height = toile.height;
  t.getContext("2d").drawImage(toile, 0, 0);
  if (!brouillon.photoProduit) { brouillon.photo = vignette(toile); montrerVignette(); }
  analyser(0, 0, toile.width, toile.height);
}

/* ---------- Fiche produit ---------- */
let brouillon = null;

function ouvrirFiche(p) {
  const nouveau = !p.id;
  brouillon = { id: p.id ?? null, ajout: p.ajout ?? null, photo: p.photo ?? null, ancienne: p.photo ?? null, photoProduit: !!p.photo, typeTouche: !nouveau, lieuTouche: !nouveau };
  $("fiche-titre").textContent = nouveau ? "Nouveau produit" : "Modifier le produit";
  $("nom").value = p.nom ?? "";
  poserDate(p.date);
  cocher("type", p.type ?? "DLC"); cocher("lieu", p.lieu ?? "frigo");
  $("cliche").hidden = true; $("choix").hidden = true; $("etat").hidden = true;
  $("photo").classList.remove("encercler", "lecture");
  $("suivant").hidden = !nouveau; $("supprimer").hidden = nouveau;
  $("noms").innerHTML = [...new Set([...produits.map(x => x.nom), ...Object.keys(habitudes()).reverse()].filter(Boolean))].slice(0, 60).map(n => `<option value="${h(n)}">`).join("");
  montrerVignette(); direDate();
  $("fiche").showModal();
  $("fiche").scrollTop = 0;
}
const cocher = (nom, v) => { const r = document.querySelector(`input[name=${nom}][value="${CSS.escape(v)}"]`); if (r) r.checked = true; };
const coche = nom => document.querySelector(`input[name=${nom}]:checked`).value;

function montrerVignette() {
  const src = donnees?.adressePhoto(brouillon) || (brouillon.photo?.startsWith("data:") ? brouillon.photo : "");
  $("vignette").hidden = !src;
  if (src) $("vignette").src = src;
  $("illustration-titre").textContent = src ? (brouillon.photoProduit ? "Changer la photo du produit" : "Photographier le produit à part") : "Ajouter une photo du produit";
  $("illustration-aide").textContent = src && !brouillon.photoProduit ? "Utile si la date est dessous ou au dos." : "Elle s'affichera dans la liste.";
}
// Jour, mois, année en trois cases : corriger un seul chiffre mal lu prend un instant.
function lireDate() {
  const [j, m, a] = ["jj", "mm", "aa"].map(i => $(i).value.trim());
  if (!/^\d{1,2}$/.test(m) || !/^(\d{2}|\d{4})$/.test(a) || !/^\d{0,2}$/.test(j)) return "";
  const an = a.length === 2 ? 2000 + +a : +a, fin = new Date(an, +m, 0).getDate(), jour = j ? +j : fin;   // sans jour : fin du mois
  return +m >= 1 && +m <= 12 && jour >= 1 && jour <= fin && an >= 2000 ? enIso(new Date(an, m - 1, jour)) : "";
}
function poserDate(iso) { const [a, m, j] = (iso || "--").split("-"); $("aa").value = a; $("mm").value = m; $("jj").value = j; }
function direDate() {
  const v = lireDate(), p = $("date-dite");
  if (!v) {
    const plein = $("mm").value && $("aa").value.length > 1 && $("aa").value.length !== 3;
    p.textContent = plein ? "Cette date n'existe pas." : "Si seul le mois est imprimé, laissez le jour vide.";
    p.classList.toggle("passe", !!plein); return;
  }
  const n = joursAvant(v), d = enDate(v).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  p.textContent = `${d}, ${n < 0 ? "dépassée " : ""}${quand(n)}`;
  p.classList.toggle("passe", n < 0);
}
$("date").addEventListener("input", e => {
  const c = e.target;
  c.value = c.value.replace(/\D/g, "");
  if (brouillon) brouillon.dateTouchee = true;
  if (c.value.length === 2 && c.id !== "aa") $(c.id === "jj" ? "mm" : "aa").focus();
  direDate();
});
$("date").addEventListener("focusin", e => e.target.select?.());
$("date").addEventListener("keydown", e => {
  if (e.key === "Backspace" && !e.target.value && e.target.id !== "jj") { e.preventDefault(); $(e.target.id === "aa" ? "mm" : "jj").focus(); }
});
document.querySelectorAll("input[name=type]").forEach(r => r.addEventListener("change", () => { brouillon.typeTouche = true; if (!brouillon.lieuTouche) cocher("lieu", coche("type") === "DDM" ? "placard" : "frigo"); }));
document.querySelectorAll("input[name=lieu]").forEach(r => r.addEventListener("change", () => { brouillon.lieuTouche = true; }));
$("nom").addEventListener("input", () => {
  const connu = habitudes()[$("nom").value.trim()];
  if (!connu) return;
  if (!brouillon.lieuTouche) cocher("lieu", connu[0]);
  if (!brouillon.typeTouche && !brouillon.typeLu) cocher("type", connu[1]);
});

function choisirDate(d) {
  poserDate(d.date);
  if (d.type && !brouillon.typeTouche) {
    brouillon.typeLu = true;
    cocher("type", d.type);
    if (!brouillon.lieuTouche && !habitudes()[$("nom").value.trim()]) cocher("lieu", d.type === "DDM" ? "placard" : "frigo");
  }
  direDate();
}
function etat(texte, doute) { $("etat").hidden = !texte; $("etat").textContent = texte; $("etat").classList.toggle("doute", !!doute); }

async function analyser(x, y, l, t) {
  const b = brouillon, tour = (b.tour = (b.tour ?? 0) + 1);
  b.enLecture = true;
  $("photo").classList.add("lecture"); $("choix").hidden = true;
  tracer(null); etat(texteLecture());
  const petite = decoupe(b.toile, x, y, l, t, b.toile.width, b.toile.height, 1600), k = Math.min(l, b.toile.width - x) / petite.width;
  let r = null;
  try { r = await lire(petite.getContext("2d").getImageData(0, 0, petite.width, petite.height)); } catch { /* traité plus bas */ }
  if (brouillon !== b || b.tour !== tour) return;
  b.enLecture = false;
  $("photo").classList.remove("lecture");
  if (!r) return etat("La lecture automatique n'est pas disponible. Vérifiez la connexion, ou saisissez la date ci-dessous.", true);
  const dates = r.dates.slice(0, 4);
  if (!dates.length) return etat("Aucune date trouvée. Entourez-la sur la photo, ou saisissez-la ci-dessous.", true);
  b.zone = dates[0].zone?.map(([u, v]) => [u * k + x, v * k + y]) ?? null;
  tracer(b.zone);
  if (!b.dateTouchee) choisirDate(dates[0]);
  if (r.doute) etat("Impression difficile à lire : comparez la date avec la photo.", true);
  else if (dates[0].mois) etat("Seul le mois est imprimé : la date va jusqu'à la fin du mois.");
  else etat("");
  $("choix").hidden = dates.length < 2;
  $("choix").innerHTML = dates.length < 2 ? "" : dates.map((d, i) => `<button type="button" id="c-${i}" data-choix="${i}" aria-pressed="${lireDate() === d.date}">${tampon(d.date)}</button>`).join("");
  $("choix").onclick = e => {
    const c = e.target.closest("[data-choix]");
    if (!c) return;
    choisirDate(dates[c.dataset.choix]);
    for (const o of $("choix").children) o.setAttribute("aria-pressed", o === c);
  };
}

function tracer(zone) {
  const s = $("calque"), t = $("toile");
  s.innerHTML = zone ? `<polygon points="${zone.map(p => p.map(v => v.toFixed(1)).join(",")).join(" ")}" vector-effect="non-scaling-stroke"/>` : "";
  s.setAttribute("viewBox", `0 0 ${t.width} ${t.height}`);
  Object.assign(s.style, { left: `${t.offsetLeft}px`, top: `${t.offsetTop}px`, width: `${t.offsetWidth}px`, height: `${t.offsetHeight}px` });
}
new ResizeObserver(() => { if (brouillon?.toile) tracer(brouillon.zone); }).observe($("toile"));

// Entourer la date au doigt : on relit seulement cette partie.
$("entourer").onclick = () => { $("photo").classList.add("encercler"); $("photo").classList.remove("lecture"); tracer(null); etat("Glissez le doigt sur la photo, d'un coin à l'autre de la date."); };
let depart = null;
const point = e => { const r = $("toile").getBoundingClientRect(), k = $("toile").width / r.width; return [Math.max(0, Math.min($("toile").width, (e.clientX - r.left) * k)), Math.max(0, Math.min($("toile").height, (e.clientY - r.top) * k))]; };
const cadre = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]]];
$("photo").addEventListener("pointerdown", e => { if (!$("photo").classList.contains("encercler")) return; $("photo").setPointerCapture(e.pointerId); depart = point(e); });
$("photo").addEventListener("pointermove", e => { if (depart) tracer(cadre(depart, point(e))); });
$("photo").addEventListener("pointercancel", () => { depart = null; });
$("photo").addEventListener("pointerup", e => {
  if (!depart) return;
  const a = depart, b = point(e); depart = null;
  const l = Math.abs(a[0] - b[0]), t = Math.abs(a[1] - b[1]);
  if (l < $("toile").width * 0.04 || t < 8) return tracer(null);
  $("photo").classList.remove("encercler");
  brouillon.dateTouchee = false;
  const mx = l * 0.06, my = t * 0.15;
  analyser(Math.max(0, Math.min(a[0], b[0]) - mx), Math.max(0, Math.min(a[1], b[1]) - my), l + 2 * mx, t + 2 * my);
});

$("reprendre").onclick = () => photographier("date");
$("photo-produit").onclick = () => photographier("produit");
$("fiche-fermer").onclick = () => $("fiche").close();
$("fiche").addEventListener("close", () => { brouillon = null; });
$("supprimer").onclick = () => { const { id } = brouillon; $("fiche").close(); retirer(id); };

$("formulaire").addEventListener("submit", async e => {
  e.preventDefault();
  const b = brouillon, suite = e.submitter?.value === "suivant";
  const date = lireDate();
  if (!date) { etat("Il manque la date.", true); $($("jj").value ? "mm" : "jj").focus(); return; }
  const p = { id: b.id ?? crypto.randomUUID(), nom: $("nom").value.trim(), date, type: coche("type"), lieu: coche("lieu"), photo: b.photo ?? null, ajout: b.ajout ?? Date.now() };
  if (!donnees) return etat("Vos produits se chargent encore, réessayez dans un instant.", true);
  $("enregistrer").disabled = $("suivant").disabled = true;
  if (suite && cameraRefusee) photographier("date");                 // le navigateur l'exige dans la foulée du geste
  try {
    await donnees.enregistrer(p);
    if (b.ancienne && b.ancienne !== p.photo) donnees.oublierPhoto(b.ancienne);
    retenir(p);
    $("fiche").close();
    avis(`Enregistré : ${p.nom || "sans nom"}, ${tampon(p.date)}`);
    if (suite && !cameraRefusee) photographier("date");
  } catch { etat("L'enregistrement n'a pas marché. Réessayez dans un instant.", true); }
  finally { $("enregistrer").disabled = $("suivant").disabled = false; }
});

$("photographier").onclick = () => photographier("date");
$("saisir").onclick = () => ouvrirFiche({});

/* ---------- Pied de page, sauvegarde ---------- */
function pied() {
  if (!donnees) return;
  const ou = donnees.lieu === "compte" ? "Vos produits sont enregistrés avec cette page." : "Vos produits et vos photos restent sur cet appareil.";
  const lecture = moteurPret ? " La lecture des dates est prête." : ouvrier && part > 0 && part < 1 ? ` Préparation de la lecture des dates : ${Math.round(part * 100)} %.` : "";
  const ios = !surClaude && !installee && /iPhone|iPad/.test(navigator.userAgent) ? " Pour installer l'application : bouton Partager, puis « Sur l'écran d'accueil »." : "";
  $("pied").textContent = ou + lecture + ios;
  $("sauvegarde").hidden = donnees.lieu !== "appareil" || surClaude;
}
$("exporter").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ application: "avant-le", version: 1, produits })], { type: "application/json" }));
  a.download = `avant-le-${enIso(new Date())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$("restaurer").onclick = () => $("fichier-sauvegarde").click();
$("fichier-sauvegarde").addEventListener("change", async e => {
  const f = e.target.files[0];
  e.target.value = "";
  if (!f) return;
  try {
    const lus = JSON.parse(await f.text()).produits.filter(p => typeof p.id === "string" && /^\d{4}-\d\d-\d\d$/.test(p.date)).map(p => ({
      id: p.id, nom: String(p.nom ?? "").slice(0, 80), date: p.date, type: p.type === "DDM" ? "DDM" : "DLC", lieu: LIEUX[p.lieu] ? p.lieu : "frigo",
      photo: /^data:image\/jpeg;base64,/.test(p.photo ?? "") ? p.photo : null, ajout: +p.ajout || Date.now(),
    }));
    await donnees.enregistrerTout(lus);
    avis(`${pluriel(lus.length, "produit")} restauré${lus.length > 1 ? "s" : ""}.`);
  } catch { avis("Ce fichier n'est pas une sauvegarde de cette application."); }
});

/* ---------- Installation, hors ligne ---------- */
let invitation = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); invitation = e; $("installer").hidden = false; });
$("installer").onclick = async () => { await invitation?.prompt(); invitation = null; $("installer").hidden = true; };
addEventListener("appinstalled", () => { $("installer").hidden = true; });

async function preparerHorsLigne() {
  if (surClaude || !("serviceWorker" in navigator)) return;
  // Nouvelle version arrivée : on l'affiche tout de suite, sauf pendant une saisie.
  if (navigator.serviceWorker.controller) navigator.serviceWorker.addEventListener("controllerchange", () => { if (!brouillon && !$("camera").open) location.reload(); });
  await navigator.serviceWorker.register("sw.js");
  // Une seule fois : télécharger la lecture des dates pour qu'elle marche sans connexion.
  const la = await caches.open("avant-le-moteur-1").then(c => c.keys()).catch(() => []);
  if (la.length < 3) setTimeout(moteur, 1500);
}

/* ---------- Démarrage ---------- */
document.addEventListener("visibilitychange", () => { if (!document.hidden && pretes) afficher(); });

// Page Claude mise à jour pendant une saisie : on retrouve ce qui était tapé.
window.claude?.hot?.snapshot?.(() => (brouillon && $("fiche").open ? { ...brouillon, toile: undefined, enLecture: false, nom: $("nom").value, date: lireDate(), type: coche("type"), lieu: coche("lieu") } : null));
window.claude?.hot?.ready?.(d => { if (d?.lieu) { const { id, ...reste } = d; ouvrirFiche(d); Object.assign(brouillon, { photo: reste.photo, photoProduit: reste.photoProduit }); montrerVignette(); } });

afficher();
ouvrirDonnees((liste, sur = true) => {
  produits = liste.filter(p => typeof p.date === "string" && /^\d{4}-\d\d-\d\d$/.test(p.date));
  if (sur || produits.length) pretes = true;
  afficher();
}, () => { if (!pretes) $("sous").textContent = "Vos produits ne répondent pas pour l'instant. Vérifiez la connexion."; })
  .then(d => { donnees = d; afficher(); pied(); })
  .catch(() => { $("sous").textContent = "Cet appareil refuse d'enregistrer des données. Quittez la navigation privée, puis rouvrez la page."; });
preparerHorsLigne().catch(() => {});
