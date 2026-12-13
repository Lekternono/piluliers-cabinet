// =====================================================================
// Vie de l'appli : écran d'ouverture, animations de navigation, retour haptique
// Tout est facultatif : si un appareil ne sait pas faire, rien ne casse.
// =====================================================================

const CLE_HAPTIQUE = 'cabinet-haptique';
const CLE_ANIM = 'cabinet-animations';
const lire = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const mouvementReduit = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export const hapticActif = () => lire(CLE_HAPTIQUE) !== 'non';
export const animationsVoulues = () => lire(CLE_ANIM) !== 'non';
export const animationsActives = () => animationsVoulues() && !mouvementReduit();
// iPhone : vibrations via l'interrupteur natif de Safari (iOS 18 et plus). Android : API de vibration.
export const hapticDisponible = () => 'vibrate' in navigator || /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export function regler(quoi, actif) {
  try { localStorage.setItem(quoi === 'haptique' ? CLE_HAPTIQUE : CLE_ANIM, actif ? 'oui' : 'non'); } catch { /* stockage indisponible */ }
  appliquerClasses();
  if (quoi === 'haptique' && actif) haptique('succes');
}
function appliquerClasses() {
  document.documentElement.classList.toggle('sans-anim', !animationsActives());
}
appliquerClasses();
window.matchMedia?.('(prefers-reduced-motion: reduce)').addEventListener?.('change', appliquerClasses);

// ---------------------------------------------------------------------
// Retour haptique
// ---------------------------------------------------------------------
const MOTIFS = { selection: [6], leger: [9], moyen: [16], succes: [12, 70, 18], erreur: [28, 60, 28, 60, 28] };
const IMPULSIONS = { selection: 1, leger: 1, moyen: 1, succes: 2, erreur: 3 };
let interne = false;
let dernier = 0;

// Sur iPhone, basculer un interrupteur <input switch> fait vibrer : on en bascule un invisible
function ticIos() {
  const l = document.createElement('label');
  l.setAttribute('aria-hidden', 'true');
  l.style.display = 'none';
  const i = document.createElement('input');
  i.type = 'checkbox';
  i.setAttribute('switch', '');
  l.appendChild(i);
  document.head.appendChild(l);
  interne = true;
  try { l.click(); } finally { interne = false; l.remove(); }
}

export function haptique(type = 'leger') {
  if (!hapticActif()) return;
  const t = performance.now();
  if (IMPULSIONS[type] === 1 && t - dernier < 45) return; // pas de double vibration pour un même geste
  dernier = t;
  try {
    if ('vibrate' in navigator) { navigator.vibrate(MOTIFS[type] || MOTIFS.leger); return; }
    const n = IMPULSIONS[type] || 1;
    ticIos();
    for (let k = 1; k < n; k++) setTimeout(ticIos, k * 120);
  } catch { /* appareil sans vibration */ }
}

// Un petit « tic » à chaque appui sur un bouton, un lien, un onglet ; une sélection pour les cases à cocher
document.addEventListener('click', (e) => {
  if (interne) return;
  const el = e.target.closest?.('button, a[href], [data-action], summary');
  if (!el || el.disabled || el.closest('.sheet-fantome, #ouverture')) return;
  haptique(el.closest('.tabbar, .filtre, .visio-choix') ? 'selection' : 'leger');
}, true);
document.addEventListener('change', (e) => {
  if (interne) return;
  if (e.target.matches?.('input[type=checkbox], input[type=radio], select')) haptique('selection');
}, true);
// Rubriques dépliables : animation seulement quand on les ouvre (pas à chaque affichage)
let clicResume = 0;
document.addEventListener('click', (e) => { if (e.target.closest?.('summary')) clicResume = performance.now(); }, true);
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (d.tagName !== 'DETAILS' || !d.open || !animationsActives() || performance.now() - clicResume > 600) return;
  d.classList.add('deplie');
  setTimeout(() => d.classList.remove('deplie'), 400);
}, true);
// Sans cet écouteur, Safari n'applique pas l'effet d'appui (:active) sur iPhone
document.addEventListener('touchstart', () => {}, { passive: true });

// ---------------------------------------------------------------------
// Écran d'ouverture
// ---------------------------------------------------------------------
const DUREE_MINI = 1650; // le temps que le pilulier se remplisse
let ouvertureFinie = false;
let passer = false;
const ouverture = document.getElementById('ouverture');
ouverture?.addEventListener('click', () => { passer = true; }, { once: true });

export function finOuverture() {
  if (ouvertureFinie) return;
  ouvertureFinie = true;
  const el = document.getElementById('ouverture');
  if (!el) return;
  if (!animationsActives()) { el.remove(); return; }
  const reste = passer ? 0 : Math.max(0, DUREE_MINI - performance.now());
  setTimeout(() => {
    el.classList.add('fin');
    rejouerEntree();
    setTimeout(() => el.remove(), 550);
  }, reste);
}

// ---------------------------------------------------------------------
// Navigation : la page arrive de la droite quand on avance, de la gauche quand on revient
// ---------------------------------------------------------------------
let routePrecedente = null;
let ongletPrecedent = null;
const ongletDe = (page) => ({ tableau: 'accueil', patient: 'patients' }[page] || page);

export function animerVue(r) {
  const cle = r.join('/');
  if (cle === routePrecedente) return;
  const avant = routePrecedente ? routePrecedente.split('/').length : null;
  routePrecedente = cle;
  const onglet = ongletDe(r[0]);
  const changeOnglet = ongletPrecedent !== null && onglet !== ongletPrecedent;
  ongletPrecedent = onglet;
  if (!ouvertureFinie && document.getElementById('ouverture')) return; // l'écran d'ouverture la jouera en partant
  const sens = avant === null || changeOnglet ? 'fondu' : r.length > avant ? 'avant' : r.length < avant ? 'arriere' : 'fondu';
  jouer(sens, changeOnglet);
}

let minuteurEntree;
function jouer(sens, rebond = false) {
  if (!animationsActives()) return;
  const cibles = [document.querySelector('#app main'), document.querySelector('#app .hero'), document.querySelector('#app .auth')].filter(Boolean);
  for (const c of cibles) {
    c.classList.remove('entree', 'sens-fondu', 'sens-avant', 'sens-arriere');
    void c.offsetWidth; // relance l'animation
    c.classList.add('entree', `sens-${sens}`);
  }
  document.body.classList.toggle('rebond-onglet', rebond);
  clearTimeout(minuteurEntree);
  minuteurEntree = setTimeout(() => {
    for (const c of cibles) c.classList.remove('entree', 'sens-fondu', 'sens-avant', 'sens-arriere');
    document.body.classList.remove('rebond-onglet');
  }, 1100);
}
export const rejouerEntree = () => jouer('fondu', true);

// ---------------------------------------------------------------------
// Fermeture animée de la feuille du bas : une copie descend pendant que la vraie disparaît
// ---------------------------------------------------------------------
export function sortieSheet(racine) {
  if (!animationsActives() || !racine?.firstElementChild) return;
  const sheet = racine.querySelector('.sheet');
  const defilement = sheet ? sheet.scrollTop : 0;
  const f = document.createElement('div');
  f.className = 'sheet-fantome';
  f.setAttribute('aria-hidden', 'true');
  f.append(...racine.childNodes);
  f.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  f.querySelectorAll('[data-action], [data-form]').forEach((n) => { n.removeAttribute('data-action'); n.removeAttribute('data-form'); });
  document.body.appendChild(f);
  const copie = f.querySelector('.sheet');
  if (copie) copie.scrollTop = defilement;
  setTimeout(() => f.remove(), 300);
}
