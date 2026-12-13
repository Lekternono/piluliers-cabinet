// =====================================================================
// Calcul des passages à ne pas facturer (feuille secrétaire)
// Module sans navigateur ni base : testé par tests/facturation.test.mjs avant chaque mise en ligne.
// Un passage = un jour + un moment (0 matin, 1 midi, 2 soir).
// Départ « avant le soin » : le soin de ce moment n'est pas fait. « Après le soin » : il est fait.
// Retour « avant le soin » : le soin de ce moment est fait. « Après le soin » : il n'est pas fait.
// =====================================================================

const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };

export const IDX_MOMENT = { matin: 0, midi: 1, soir: 2 };
export const passageSuivant = ({ d, m }) => (m < 2 ? { d, m: m + 1 } : { d: addDays(d, 1), m: 0 });
export const passagePrecedent = ({ d, m }) => (m > 0 ? { d, m: m - 1 } : { d: addDays(d, -1), m: 2 });
export const clePassage = ({ d, m }) => `${d}${m}`;

// premier : premier passage à ne pas facturer ; dernier : dernier passage à ne pas facturer (null si retour non connu)
// aucun : vrai si les horaires ne font manquer aucun soin
export function soinsManques(a) {
  const dep = { d: a.debut, m: IDX_MOMENT[a.debut_moment] ?? 0 };
  const premier = a.debut_soin === 'apres' ? passageSuivant(dep) : dep;
  if (!a.retour) return { premier, dernier: null, aucun: false };
  const ret = { d: a.retour, m: IDX_MOMENT[a.retour_moment] ?? 0 };
  const dernier = a.retour_soin === 'apres' ? ret : passagePrecedent(ret);
  return { premier, dernier, aucun: clePassage(dernier) < clePassage(premier) };
}

// Nombre de passages non facturés (contrôle), null si retour non connu
export function nbPassagesManques(a) {
  const { premier, dernier, aucun } = soinsManques(a);
  if (!dernier) return null;
  if (aucun) return 0;
  let n = 0;
  for (let p = premier; clePassage(p) <= clePassage(dernier); p = passageSuivant(p)) n++;
  return n;
}

// Absence sans retour à vérifier : plus de `jours` jours sans nouvelle depuis le départ ou la dernière vérification
export function aVerifier(a, aujourdhui, jours = 7) {
  if (a.motif === 'deces' || a.retour || a.transmise_le || a.debut > aujourdhui) return false;
  const depuis = a.verifiee_le && a.verifiee_le > a.debut ? a.verifiee_le : a.debut;
  return Math.round((parse(aujourdhui) - parse(depuis)) / 864e5) >= jours;
}
