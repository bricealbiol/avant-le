// Retrouve la date de péremption dans le texte lu sur un emballage.
// Résultat : liste triée, la plus probable d'abord : { date: "2027-03-12", mois: bool, type: "DLC"|"DDM"|null, score, texte, ligne }

const MOIS = [
  ["JANVIER", "JANV", "JAN", "JANUARY", "JANUAR", "JANUARI", "ENERO", "ENE", "GENNAIO", "GEN"],
  ["FEVRIER", "FEVR", "FEV", "FEBRUARY", "FEBRUAR", "FEBRUARI", "FEB", "FEBRERO", "FEBBRAIO"],
  ["MARS", "MAR", "MARCH", "MARZ", "MAART", "MRT", "MARZO"],
  ["AVRIL", "AVR", "APRIL", "APR", "ABRIL", "ABR", "APRILE"],
  ["MAI", "MAY", "MEI", "MAYO", "MAGGIO", "MAG"],
  ["JUIN", "JUN", "JUNE", "JUNI", "JUNIO", "GIUGNO", "GIU"],
  ["JUILLET", "JUIL", "JUL", "JULY", "JULI", "JULIO", "LUGLIO", "LUG"],
  ["AOUT", "AOU", "AUGUST", "AUGUSTUS", "AUG", "AGOSTO", "AGO"],
  ["SEPTEMBRE", "SEPT", "SEP", "SEPTEMBER", "SEPTIEMBRE", "SETTEMBRE", "SET"],
  ["OCTOBRE", "OCT", "OCTOBER", "OKTOBER", "OKT", "OCTUBRE", "OTTOBRE", "OTT"],
  ["NOVEMBRE", "NOV", "NOVEMBER", "NOVIEMBRE"],
  ["DECEMBRE", "DEC", "DECEMBER", "DEZEMBER", "DEZ", "DICIEMBRE", "DIC", "DICEMBRE"],
];
const NOMS = MOIS.flatMap((l, i) => l.map(n => [n, i + 1])).sort((a, b) => b[0].length - a[0].length);
const M = NOMS.map(n => n[0]).join("|");
const numeroMois = nom => NOMS.find(n => n[0] === nom)?.[1];

// Le « 0 » lu O, le « 1 » lu I, etc.
const CONFUS = { O: "0", Q: "0", D: "0", U: "0", I: "1", L: "1", "|": "1", "!": "1", "]": "1", "[": "1", Z: "2", A: "4", S: "5", G: "6", B: "8" };
const SEP = "[ ./\\\\,\\-_'·]{1,3}";
const C = "[0-9OQDUIL|!ZASGB]";

const POUR = /EXP|D\.?L\.?C|DLUO|DDM|CONSOM|AVANT|JUSQU|PEREMP|BEST|BEFORE|USE ?BY|\bBBE?\b|\bBBD\b|PREFERENCE|HOUDBAAR|GEBRUIKEN|HALTBAR|VERBRAUCHEN|CONSUMIR|PREFERENTE|CADUC|SCAD|ENTRO/;
const CONTRE = /FAB|PROD|EMBAL|CONDITIONN|\bMFG|\bMFD|PACK|ABATT|PONDU|PONTE|CONGELE LE|DECONGEL|RECOLT|VERPACKT|VERPAKT|ENVAS/;
const DLC = /JUSQU|D\.?L\.?C|USE ?BY|GEBRUIKEN TOT|VERBRAUCHEN BIS|FECHA DE CADUCIDAD/;
const DDM = /PREFER|DDM|DLUO|BEST|\bBBE?\b|\bBBD\b|HOUDBAAR|HALTBAR|\bAVANT\b.*\bFIN\b/;

const majuscules = t => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[’`]/g, "'");
const chiffres = t => +[...t].map(c => CONFUS[c] ?? c).join("");
const nbJours = (a, m) => new Date(a, m, 0).getDate();
const iso = (a, m, j) => `${a}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;

export function trouverDates(lignes, aujourdhui = new Date()) {
  const textes = lignes.map(l => majuscules(typeof l === "string" ? l : l.texte));
  const an0 = aujourdhui.getFullYear(), ref = iso(an0, aujourdhui.getMonth() + 1, aujourdhui.getDate());
  const trouvees = [];

  const annee = t => { const n = chiffres(t); return t.length === 2 ? 2000 + n : n; };
  const plausible = a => a >= an0 - 4 && a <= an0 + 12;
  const ajouter = (i, m, a, mo, j, score) => {
    const mois = j == null;
    if (!(mo >= 1 && mo <= 12) || !plausible(a)) return false;
    if (mois) j = nbJours(a, mo);
    if (j < 1 || j > nbJours(a, mo)) return false;
    const avant = m.input.slice(0, m.index), apres = m.input.slice(m.index + m[0].length);
    // Un bout d'une date plus longue (et impossible), ou d'un numéro de téléphone.
    if (/^\d+[./-]\d+$/.test(m[0]) && (/\d[./-]$/.test(avant) || /^[./-]\d/.test(apres))) return false;
    if (/^[\d ]+$/.test(m[0]) && / /.test(m[0]) && (/\d\d ?$/.test(avant) || /^ ?\d\d( |$)/.test(apres))) return false;
    trouvees.push({ date: iso(a, mo, j), mois, score, texte: m[0].trim(), ligne: i, debut: m.index, fin: m.index + m[0].length });
    return true;
  };
  const sansAnnee = (i, m, j, mo, score) => {
    if (!(mo >= 1 && mo <= 12) || j < 1 || j > 31) return false;
    // Pas d'année imprimée : la date la plus proche, avec un mois de retard toléré.
    const limite = new Date(aujourdhui); limite.setDate(limite.getDate() - 31);
    let a = limite.getFullYear();
    if (new Date(a, mo - 1, j) < limite) a++;
    return ajouter(i, m, a, mo, j, score);
  };

  const formes = floue => {
    const n = floue ? C : "\\d", av = "(?<![0-9A-Z])", avN = "(?<!\\d)", ap = floue ? "(?![0-9A-Z])" : "(?!\\d)", malus = floue ? 25 : 0;
    const avant = floue ? av : avN;
    return [
      [`${avant}(${n}{1,2})${SEP}(${n}{1,2})${SEP}(${n}{4}|${n}{2})${ap}`, (i, m) => {
        const [x, y] = [chiffres(m[1]), chiffres(m[2])], a = annee(m[3]);
        return ajouter(i, m, a, y, x, 100 - malus) || ajouter(i, m, a, x, y, 45 - malus)
          || (m[1].length === 2 && m[3].length === 2 && ajouter(i, m, annee(m[1]), y, chiffres(m[3]), 50 - malus));
      }],
      [`${avant}(20${n}{2})${SEP}(${n}{2})${SEP}(${n}{2})${ap}`, (i, m) => ajouter(i, m, annee(m[1]), chiffres(m[2]), chiffres(m[3]), 98 - malus)],
      [`${avant}(${n}{1,2})[ ./\\-_']{0,3}(${M})[ ./\\-_']{0,3}(20${n}{2}|${n}{2})${ap}`, (i, m) => ajouter(i, m, annee(m[3]), numeroMois(m[2]), chiffres(m[1]), 100 - malus)],
      [`${avant}(${n}{1,2})[ ./\\-_']{0,3}(${M})(?![A-Z])`, (i, m) => sansAnnee(i, m, chiffres(m[1]), numeroMois(m[2]), 60 - malus)],
      [`(?<![A-Z])(${M})[ ./\\-_']{0,3}(20${n}{2}|${n}{2})${ap}`, (i, m) => ajouter(i, m, annee(m[2]), numeroMois(m[1]), null, 80 - malus)],
      [`${avant}(${n}{1,2})${SEP}(20${n}{2})${ap}`, (i, m) => ajouter(i, m, annee(m[2]), chiffres(m[1]), null, 75 - malus)],
      [`${avant}(${n}{2})[ ./\\-](${n}{2})${ap}`, (i, m) => {
        const [x, y] = [chiffres(m[1]), chiffres(m[2])];
        return y > 12 ? ajouter(i, m, 2000 + y, x, null, 45 - malus) : sansAnnee(i, m, x, y, 45 - malus);
      }],
      ...(floue ? [] : [
        [`(?<![0-9A-Z])(\\d{2})(\\d{2})(20\\d{2})(?!\\d)`, (i, m) => ajouter(i, m, +m[3], +m[2], +m[1], 55)],
        [`(?<![0-9A-Z])(\\d{2})(\\d{2})(\\d{2})(?!\\d)`, (i, m) => ajouter(i, m, 2000 + +m[3], +m[2], +m[1], 40)],
        // Barres obliques lues comme des 1 ou des 7 : 12103127 pour 12/03/27.
        [`(?<!\\d)(\\d{2})[17/.](\\d{2})[17/.](20\\d{2}|\\d{2})(?!\\d)`, (i, m) => ajouter(i, m, annee(m[3]), +m[2], +m[1], 35)],
      ]),
    ].map(([r, f]) => [new RegExp(r, "g"), f]);
  };

  const chercher = floue => textes.forEach((t, i) => {
    const pris = [];
    for (const [motif, traiter] of formes(floue)) {
      motif.lastIndex = 0;
      for (let m; (m = motif.exec(t));) {
        const d = m.index, f = d + m[0].length;
        if (!pris.some(([a, b]) => d < b && f > a) && traiter(i, m)) pris.push([d, f]);
        else motif.lastIndex = d + 1;
      }
    }
  });
  chercher(false);
  if (!trouvees.some(d => d.score >= 60)) chercher(true);

  // Une date coupée sur deux lignes : jour et mois en haut, année en dessous.
  if (!trouvees.length) {
    const avant = trouvees.length, colle = textes.join(" ");
    for (const [motif, traiter] of formes(false)) { const m = motif.exec(colle); if (m && traiter(0, m)) break; }
    for (const d of trouvees.slice(avant)) { d.score -= 20; d.ligne = -1; }
  }

  const tout = textes.join(" ");
  for (const d of trouvees) {
    const ici = d.ligne < 0 ? tout : textes[d.ligne];
    const debut = d.ligne < 0 ? ici : ici.slice(0, d.debut);
    const proche = d.ligne < 0 ? tout : `${textes[d.ligne - 2] ?? ""} ${textes[d.ligne - 1] ?? ""}`;
    // Le mot placé juste avant la date compte plus que celui de la ligne du dessus.
    const pour = debut.search(POUR) >= 0, contre = debut.search(CONTRE) >= 0;
    if (contre && !(pour && dernier(debut, POUR) > dernier(debut, CONTRE))) d.score -= 45;
    else if (pour) d.score += 30;
    else if (CONTRE.test(textes[d.ligne - 1] ?? "") && !POUR.test(textes[d.ligne - 1] ?? "")) d.score -= 30;
    else if (POUR.test(proche)) d.score += 15;
    if (/\bLOT\b|\bL ?[:.]?$/.test(debut.slice(-6))) d.score -= 30;
    if (d.date >= ref) d.score += 10;
    if (d.date.slice(0, 4) > an0 + 6) d.score -= 20;
    const contexte = `${proche} ${ici}`;
    d.type = d.mois ? "DDM" : DDM.test(contexte) ? "DDM" : DLC.test(contexte) ? "DLC" : DDM.test(tout) ? "DDM" : DLC.test(tout) ? "DLC" : null;
  }
  // Emballé le…, à consommer jusqu'au… : à égalité, la plus tardive est la bonne.
  const tardive = trouvees.reduce((x, d) => (d.date > x ? d.date : x), "");
  for (const d of trouvees) if (trouvees.length > 1 && d.date === tardive) d.score += 12;

  const uniques = new Map();
  for (const d of trouvees.sort((a, b) => b.score - a.score)) if (!uniques.has(d.date)) uniques.set(d.date, d);
  return [...uniques.values()].filter(d => d.score > 0);
}

function dernier(texte, motif) {
  let p = -1;
  for (const m of texte.matchAll(new RegExp(motif.source, "g"))) p = m.index;
  return p;
}
