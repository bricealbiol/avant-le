// Où vivent les produits. Application installée : dans ce téléphone (IndexedDB).
// Page publiée sur Claude : dans la base privée de la page, pour les retrouver partout.

export async function ouvrirDonnees(surListe, surErreur) {
  if (window.claude?.use) {
    const db = await window.claude.use("db");
    if (db) return surCompte(db, surListe, surErreur);
  }
  return surAppareil(surListe);
}

async function surAppareil(surListe) {
  const base = await new Promise((ok, ko) => {
    const r = indexedDB.open("avant-le", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("produits", { keyPath: "id" });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  const faire = (mode, f) => new Promise((ok, ko) => {
    const t = base.transaction("produits", mode), r = f(t.objectStore("produits"));
    t.oncomplete = () => ok(r?.result);
    t.onerror = t.onabort = () => ko(t.error);
  });
  const relire = async () => surListe(await faire("readonly", s => s.getAll()));
  await relire();
  return {
    lieu: "appareil",
    async enregistrer(p) { await faire("readwrite", s => s.put(p)); await relire(); navigator.storage?.persist?.().catch(() => {}); },
    async enregistrerTout(liste) { await faire("readwrite", s => { for (const p of liste) s.put(p); }); await relire(); },
    async supprimer(id) { await faire("readwrite", s => s.delete(id)); await relire(); },
    oublierPhoto() {},
    adressePhoto: p => (/^data:image\//.test(p.photo ?? "") ? p.photo : ""),
  };
}

async function surCompte(db, surListe, surErreur) {
  const produits = db.collection("produits");
  const photos = await Promise.race([window.claude.use("assets"), new Promise(ok => setTimeout(ok, 4000, null))]).catch(() => null);
  const minuteur = setTimeout(surErreur, 10000);
  produits.onSnapshot(s => {
    if (!s.metadata.fromCache) clearTimeout(minuteur);
    surListe(s.docs.map(d => ({ ...d.data(), id: d.id })), !s.metadata.fromCache);
  }, () => { clearTimeout(minuteur); surErreur(); });
  return {
    lieu: "compte",
    async enregistrer({ id, ...p }) {
      if (p.photo?.startsWith("data:")) p.photo = await photos?.upload(enBlob(p.photo)).then(a => a.id, () => null) ?? null;
      await produits.doc(id).set(p);
    },
    async supprimer(id) { await produits.doc(id).delete(); },
    oublierPhoto(photo) { if (photo && !photo.startsWith("data:")) photos?.delete(photo).catch(() => {}); },
    adressePhoto: p => (/^data:image\//.test(p.photo ?? "") ? p.photo : /^[\w.-]+$/.test(p.photo ?? "") ? `/_blob/${p.photo}` : ""),
  };
}

function enBlob(url) {
  const [tete, corps] = url.split(","), brut = atob(corps);
  return new Blob([Uint8Array.from(brut, c => c.charCodeAt(0))], { type: tete.match(/:(.*?);/)[1] });
}
