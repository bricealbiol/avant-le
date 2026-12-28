// Lecture du texte sur une photo, entièrement sur l'appareil.
// Deux petits réseaux PaddleOCR (licence Apache 2.0) : le premier repère les lignes de texte,
// le second les lit. Aucune image n'est envoyée.

const CARACTERES = "0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~!\"#$%&'()*+,-./ ";

export function creerLecteur(ort, reperage, reconnaissance) {
  // image : { data: Uint8ClampedArray RGBA, width, height }
  async function lignes(image, cote = 960, fin = Infinity, chercher = null) {
    // Un emballage entier porte beaucoup de textes : on lit d'abord ceux qui ont la forme d'une date.
    const allure = z => (z.ratio > 2.2 && z.ratio < 13 ? 0 : 1);
    const zones = (await reperer(image, cote)).sort((a, b) => allure(a) - allure(b));
    const lues = [];
    let pres = null;                                     // la date trouvée : inutile de lire les paragraphes lointains
    for (const [i, zone] of zones.slice(0, 70).entries()) {
      if (i >= 16 && performance.now() > fin) break;
      if (chercher && pres === null && i > 5 && allure(zone)) pres = autourDeLaDate(ordonner(lues), chercher) ?? false;
      if (pres && !touche(boite(zone.coins), pres)) continue;
      let lu = await lire(decouper(image, zone));
      // Texte presque vertical : on ne sait pas dans quel sens il se lit, on garde le meilleur.
      if (zone.incertain || lu.confiance < 0.6) {
        const inverse = await lire(decouper(image, retourner(zone)));
        if (inverse.confiance > lu.confiance) lu = inverse;
      }
      if (lu.texte.trim() && lu.confiance > 0.4) lues.push({ ...lu, zone: zone.coins });
    }
    return ordonner(lues);
  }

  async function reperer(image, cote) {
    const echelle = Math.min(cote / Math.max(image.width, image.height), 2);
    const l = Math.max(32, Math.round(image.width * echelle / 32) * 32);
    const h = Math.max(32, Math.round(image.height * echelle / 32) * 32);
    const entree = new Float32Array(3 * l * h);
    const moy = [0.485, 0.456, 0.406], ect = [0.229, 0.224, 0.225];
    const ex = image.width / l, ey = image.height / h, pixel = [0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
      moyenne(image, (x + 0.5) * ex, (y + 0.5) * ey, ex, ey, pixel);
      const i = y * l + x;
      for (let c = 0; c < 3; c++) entree[c * l * h + i] = (pixel[2 - c] / 255 - moy[c]) / ect[c];
    }
    const sortie = await reperage.run({ [reperage.inputNames[0]]: new ort.Tensor("float32", entree, [1, 3, h, l]) });
    const carte = sortie[reperage.outputNames[0]].data;
    return composantes(carte, l, h).map(z => versImage(z, ex, ey));
  }

  async function lire(bande) {
    const { data, width: l, height: h } = bande;
    const entree = new Float32Array(3 * l * h);
    for (let i = 0; i < l * h; i++) for (let c = 0; c < 3; c++) entree[c * l * h + i] = data[i * 3 + 2 - c] / 127.5 - 1;
    const sortie = (await reconnaissance.run({ [reconnaissance.inputNames[0]]: new ort.Tensor("float32", entree, [1, 3, h, l]) }))[reconnaissance.outputNames[0]];
    const [, pas, classes] = sortie.dims, p = sortie.data;
    let texte = "", somme = 0, precedent = 0;
    for (let t = 0; t < pas; t++) {
      let m = 0, v = -1;
      for (let k = 0; k < classes; k++) if (p[t * classes + k] > v) { v = p[t * classes + k]; m = k; }
      if (m && m !== precedent) { texte += CARACTERES[m - 1] ?? ""; somme += v; }
      precedent = m;
    }
    return { texte, confiance: texte ? somme / texte.length : 0 };
  }

  // Relit une même ligne en variant légèrement la netteté et le cadrage, pour confirmer la date.
  async function relire(image, coins) {
    const haut = Math.hypot(coins[3][0] - coins[0][0], coins[3][1] - coins[0][1]), lectures = [];
    for (const [flou, marge] of [[0.035, 0], [0.06, 0], [0, -0.06], [0, 0.1], [0.035, -0.06], [0.06, 0.1]]) {
      const r = Math.round(flou * haut);
      if (flou && r < 1) continue;
      const autour = extraire(image, coins, haut * 0.5);
      const net = r ? adoucir(autour.image, r) : autour.image;
      const zone = gonfler(coins.map(([x, y]) => [x - autour.x, y - autour.y]), marge * haut);
      lectures.push(await lire(decouper(net, { coins: zone })));
    }
    return lectures;
  }

  return { lignes, relire };
}

const boite = c => [Math.min(...c.map(p => p[0])), Math.min(...c.map(p => p[1])), Math.max(...c.map(p => p[0])), Math.max(...c.map(p => p[1]))];
const touche = (a, b) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
// Si une date sûre est déjà lue, la partie de l'image où se trouvent les mentions « à consommer… ».
function autourDeLaDate(lignes, chercher) {
  const d = chercher(lignes)[0];
  if (!d || d.score < 90) return null;
  const m = lignes[d.ligne]?.morceaux.find(m => chercher([m.texte]).some(x => x.date === d.date));
  if (!m) return null;
  const h = Math.hypot(m.zone[3][0] - m.zone[0][0], m.zone[3][1] - m.zone[0][1]), [x0, y0, x1, y1] = boite(m.zone);
  return [x0 - 3 * h, y0 - 3.5 * h, x1 + 3 * h, y1 + 1.5 * h];
}

function gonfler(c, m) {
  const L = Math.hypot(c[1][0] - c[0][0], c[1][1] - c[0][1]) || 1, H = Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) || 1;
  const u = [(c[1][0] - c[0][0]) / L * m, (c[1][1] - c[0][1]) / L * m], v = [(c[3][0] - c[0][0]) / H * m, (c[3][1] - c[0][1]) / H * m];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t], i) => [c[i][0] + s * u[0] + t * v[0], c[i][1] + s * u[1] + t * v[1]]);
}

function extraire(im, coins, marge) {
  const xs = coins.map(c => c[0]), ys = coins.map(c => c[1]);
  const x = Math.max(0, Math.floor(Math.min(...xs) - marge)), y = Math.max(0, Math.floor(Math.min(...ys) - marge));
  const l = Math.max(2, Math.min(im.width, Math.ceil(Math.max(...xs) + marge)) - x), h = Math.max(2, Math.min(im.height, Math.ceil(Math.max(...ys) + marge)) - y);
  const data = new Uint8ClampedArray(l * h * 4);
  for (let j = 0; j < h; j++) data.set(im.data.subarray(((y + j) * im.width + x) * 4, ((y + j) * im.width + x + l) * 4), j * l * 4);
  return { x, y, image: { data, width: l, height: h } };
}

// Couleur moyenne autour d'un point, sur une surface ex × ey : évite le crénelage en réduisant.
function moyenne(im, cx, cy, ex, ey, sortie) {
  const { data, width: L, height: H } = im;
  const nx = Math.min(4, Math.max(1, Math.round(ex))), ny = Math.min(4, Math.max(1, Math.round(ey)));
  let r = 0, v = 0, b = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = Math.min(L - 1.001, Math.max(0, cx - 0.5 + ((i + 0.5) / nx - 0.5) * ex));
    const y = Math.min(H - 1.001, Math.max(0, cy - 0.5 + ((j + 0.5) / ny - 0.5) * ey));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    const a = (y0 * L + x0) * 4, dx = x0 + 1 < L ? 4 : 0, dy = y0 + 1 < H ? L * 4 : 0;
    const p1 = (1 - fx) * (1 - fy), p2 = fx * (1 - fy), p3 = (1 - fx) * fy, p4 = fx * fy;
    r += data[a] * p1 + data[a + dx] * p2 + data[a + dy] * p3 + data[a + dx + dy] * p4;
    v += data[a + 1] * p1 + data[a + dx + 1] * p2 + data[a + dy + 1] * p3 + data[a + dx + dy + 1] * p4;
    b += data[a + 2] * p1 + data[a + dx + 2] * p2 + data[a + dy + 2] * p3 + data[a + dx + dy + 2] * p4;
  }
  const n = nx * ny;
  sortie[0] = r / n; sortie[1] = v / n; sortie[2] = b / n;
}

// Groupes de pixels « texte » → rectangles orientés, un peu élargis.
function composantes(carte, l, h) {
  const vu = new Uint8Array(l * h), pile = new Int32Array(l * h), zones = [];
  for (let d = 0; d < l * h; d++) {
    if (vu[d] || carte[d] < 0.3) continue;
    let n = 0, lu = 0, somme = 0;
    const bord = [];
    pile[n++] = d; vu[d] = 1;
    while (lu < n) {
      const i = pile[lu++], x = i % l, y = (i / l) | 0;
      somme += carte[i];
      let interieur = true;
      for (let v = -1; v <= 1; v++) for (let u = -1; u <= 1; u++) {
        const X = x + u, Y = y + v;
        if (X < 0 || Y < 0 || X >= l || Y >= h) { interieur = false; continue; }
        const k = Y * l + X;
        if (carte[k] < 0.3) { interieur = false; continue; }
        if (!vu[k]) { vu[k] = 1; pile[n++] = k; }
      }
      if (!interieur) bord.push([x, y]);
    }
    if (n < 20 || somme / n < 0.5) continue;
    const r = rectangleMinimal(bord);
    if (!r || Math.min(r.l, r.h) < 3) continue;
    const marge = (r.l * r.h * 1.7) / (2 * (r.l + r.h));
    zones.push({ ...r, l: r.l + 2 * marge, h: r.h + 2 * marge });
  }
  return zones;
}

function rectangleMinimal(points) {
  if (points.length < 3) return null;
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const croix = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const demi = liste => {
    const c = [];
    for (const p of liste) { while (c.length > 1 && croix(c.at(-2), c.at(-1), p) <= 0) c.pop(); c.push(p); }
    c.pop(); return c;
  };
  const env = [...demi(points), ...demi([...points].reverse())];
  let mieux = null;
  for (let i = 0; i < env.length; i++) {
    const a = env[i], b = env[(i + 1) % env.length], n = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!n) continue;
    const ux = (b[0] - a[0]) / n, uy = (b[1] - a[1]) / n;
    let s0 = Infinity, s1 = -Infinity, t0 = Infinity, t1 = -Infinity;
    for (const [x, y] of env) {
      const s = x * ux + y * uy, t = -x * uy + y * ux;
      s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
    }
    const L = s1 - s0 + 1, H = t1 - t0 + 1;
    if (!mieux || L * H < mieux.l * mieux.h) {
      const s = (s0 + s1) / 2, t = (t0 + t1) / 2;
      mieux = { cx: s * ux - t * uy, cy: s * uy + t * ux, l: L, h: H, ux, uy };
    }
  }
  return mieux;
}

function versImage(z, ex, ey) {
  let { ux, uy, l, h } = z;
  if (h > l * 1.3) { [l, h] = [h, l]; [ux, uy] = [-uy, ux]; }        // la ligne suit le grand côté
  else if (h > l && Math.abs(uy) > Math.abs(ux)) { [l, h] = [h, l]; [ux, uy] = [-uy, ux]; }
  if (ux < 0) { ux = -ux; uy = -uy; }                                // et se lit de gauche à droite
  const px = -uy, py = ux;
  const coin = (s, t) => [(z.cx + 0.5 + s * l / 2 * ux + t * h / 2 * px) * ex, (z.cy + 0.5 + s * l / 2 * uy + t * h / 2 * py) * ey];
  return { coins: [coin(-1, -1), coin(1, -1), coin(1, 1), coin(-1, 1)], incertain: Math.abs(uy) > 0.75, ratio: l * ex / Math.max(1, h * ey) };
}

const retourner = z => ({ ...z, coins: [z.coins[2], z.coins[3], z.coins[0], z.coins[1]] });

// Redresse une ligne de texte dans une bande de 48 px de haut.
function decouper(im, zone) {
  const [a, b, , d] = zone.coins;
  const larg = Math.hypot(b[0] - a[0], b[1] - a[1]), haut = Math.max(1, Math.hypot(d[0] - a[0], d[1] - a[1]));
  const h = 48, l = Math.max(48, Math.min(960, Math.round(h * larg / haut)));
  const data = new Uint8ClampedArray(l * h * 3), pas = haut / h, pixel = [0, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < l; x++) {
    const s = (x + 0.5) / l, t = (y + 0.5) / h;
    moyenne(im, a[0] + (b[0] - a[0]) * s + (d[0] - a[0]) * t, a[1] + (b[1] - a[1]) * s + (d[1] - a[1]) * t, pas, pas, pixel);
    data.set(pixel, (y * l + x) * 3);
  }
  return { data, width: l, height: h };
}

// De haut en bas, puis de gauche à droite ; les morceaux d'une même ligne sont réunis.
function ordonner(lues) {
  const infos = lues.map(m => {
    const xs = m.zone.map(c => c[0]), ys = m.zone.map(c => c[1]);
    return { ...m, x0: Math.min(...xs), x1: Math.max(...xs), y: (Math.min(...ys) + Math.max(...ys)) / 2, h: Math.hypot(m.zone[3][0] - m.zone[0][0], m.zone[3][1] - m.zone[0][1]) };
  }).sort((a, b) => a.y - b.y);
  const lignes = [];
  for (const m of infos) {
    const l = lignes.find(l => Math.abs(l.y - m.y) < 0.5 * Math.min(l.h, m.h) && Math.min(l.h, m.h) / Math.max(l.h, m.h) > 0.5);
    if (l) { l.morceaux.push(m); } else lignes.push({ y: m.y, h: m.h, morceaux: [m] });
  }
  return lignes.map(l => {
    l.morceaux.sort((a, b) => a.x0 - b.x0);
    return {
      texte: l.morceaux.map(m => m.texte.trim()).join(" "),
      confiance: Math.min(...l.morceaux.map(m => m.confiance)),
      morceaux: l.morceaux.map(m => ({ texte: m.texte.trim(), zone: m.zone })),
    };
  });
}

// Léger flou : relie les points des impressions à jet d'encre quand la première lecture échoue.
export function adoucir(im, rayon) {
  const { width: L, height: H } = im;
  let source = im.data;
  for (let passe = 0; passe < 2; passe++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const cible = new Uint8ClampedArray(source.length);
    const n = dx ? L : H, autres = dx ? H : L, saut = (dx ? 1 : L) * 4, rang = (dx ? L : 1) * 4;
    for (let o = 0; o < autres; o++) for (let c = 0; c < 3; c++) {
      let s = 0;
      const base = o * rang + c, lire = i => source[base + Math.min(n - 1, Math.max(0, i)) * saut];
      for (let i = -rayon; i <= rayon; i++) s += lire(i);
      for (let i = 0; i < n; i++) { cible[base + i * saut] = s / (2 * rayon + 1); s += lire(i + rayon + 1) - lire(i - rayon); }
    }
    source = cible;
  }
  return { data: source, width: L, height: H };
}

// Photo → dates possibles. Plusieurs lectures ; quand elles se contredisent, le doute est signalé.
export async function analyser(lecteur, image, trouverDates, aujourdhui = new Date()) {
  let lignes = [], dates = [];
  const debut = performance.now();
  const grande = Math.max(image.width, image.height) > 1200;          // photo entière : la date peut y être petite
  for (const [rayon, cote] of [[0, 960], ...(grande ? [[0, 1536]] : []), [3, 960], [6, 640]]) {
    if (dates.length && dates[0].score >= 60) break;
    if (performance.now() - debut > 12000) break;
    const l = await lecteur.lignes(rayon ? adoucir(image, rayon) : image, cote, debut + 15000, t => trouverDates(t, aujourdhui)), d = trouverDates(l, aujourdhui);
    if (d.length && (!dates.length || d[0].score > dates[0].score)) { dates = d; lignes = l; }
    else if (!lignes.length) lignes = l;
  }
  if (!dates.length) return { dates, lignes, doute: false };

  const tete = dates[0], ligne = lignes[tete.ligne];
  const morceau = ligne?.morceaux.find(m => trouverDates([m.texte], aujourdhui).some(d => d.date === tete.date));
  tete.zone = morceau?.zone ?? null;
  if (!morceau) return { dates, lignes, doute: false };
  const voix = new Map([[tete.date, 1.2]]);
  for (const r of await lecteur.relire(image, morceau.zone)) {
    const d = trouverDates([r.texte], aujourdhui)[0];
    if (d && d.score >= 35) voix.set(d.date, (voix.get(d.date) ?? 0) + r.confiance);
  }
  const classees = [...voix].sort((a, b) => b[1] - a[1]);
  const total = classees.reduce((s, v) => s + v[1], 0);
  const mienne = classees.map(([date]) => ({ ...(dates.find(d => d.date === date) ?? { ...tete, date }), zone: tete.zone }));
  const autres = dates.filter(d => !voix.has(d.date));
  return { dates: [...mienne, ...autres], lignes, doute: classees[0][1] / total < 0.75 };
}
