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
// Vibrations : seulement là où le navigateur le permet (Android). Sur iPhone, Apple a fermé l'accès
// depuis iOS 26.5 : seuls les interrupteurs natifs (<input switch>) vibrent, quand on les touche.
export const hapticDisponible = () => 'vibrate' in navigator;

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
let dernier = 0;

export function haptique(type = 'leger') {
  if (!hapticDisponible() || !hapticActif()) return;
  const t = performance.now();
  if (IMPULSIONS[type] === 1 && t - dernier < 45) return; // pas de double vibration pour un même geste
  dernier = t;
  try { navigator.vibrate(MOTIFS[type] || MOTIFS.leger); } catch { /* appareil sans vibration */ }
}

// Un petit « tic » à chaque appui sur un bouton, un lien, un onglet ; une sélection pour les cases à cocher
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('button, a[href], [data-action], summary');
  if (!el || el.disabled || el.closest('.sheet-fantome')) return;
  haptique(el.closest('.tabbar, .filtre, .visio-choix') ? 'selection' : 'leger');
}, true);
document.addEventListener('change', (e) => {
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
let passer = false;
const MODELE = document.getElementById('ouverture')?.outerHTML || '';
document.getElementById('ouverture')?.addEventListener('click', () => { passer = true; }, { once: true });
const ouvertureVisible = () => { const el = document.getElementById('ouverture'); return !!el && !el.classList.contains('fin'); };

// Fait disparaître l'écran d'ouverture (sauf s'il sert de verrou Face ID)
let attenteFin = null;
export function finOuverture({ immediat = false } = {}) {
  const el = document.getElementById('ouverture');
  if (!el || el.classList.contains('verrou') || el.classList.contains('fin')) return;
  if (!animationsActives()) { el.remove(); return; }
  const reste = immediat || passer ? 0 : Math.max(0, DUREE_MINI - performance.now());
  clearTimeout(attenteFin);
  attenteFin = setTimeout(() => {
    if (el.classList.contains('verrou')) return;
    el.classList.add('fin');
    rejouerEntree();
    setTimeout(() => el.remove(), 550);
  }, reste);
}

// ---------------------------------------------------------------------
// Verrou Face ID dans l'écran d'ouverture : une seule page, Face ID part tout seul
// ---------------------------------------------------------------------
const ICON_FACEID = '<svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.5 1.2 3.5 1.2 5 0"/></svg>';
export function montrerVerrou(prenom = '') {
  let el = document.getElementById('ouverture');
  if (!el || el.classList.contains('fin')) {
    // retour dans l'appli après 3 minutes : même écran, sans rejouer le remplissage
    el?.remove();
    document.body.insertAdjacentHTML('afterbegin', MODELE);
    el = document.getElementById('ouverture');
    el.classList.add('statique');
  }
  clearTimeout(attenteFin);
  el.classList.add('verrou');
  if (!el.querySelector('.ou-verrou')) {
    el.querySelector('.ou-scene').insertAdjacentHTML('beforeend', `<div class="ou-verrou">
      <span class="ou-bonjour"></span>
      <button class="ou-faceid" data-action="deverrouiller">${ICON_FACEID}<span>Déverrouiller</span></button>
      <button class="ou-lien" data-action="deconnexion">Se déconnecter</button>
    </div>`);
  }
  el.querySelector('.ou-bonjour').textContent = prenom ? `Bonjour ${prenom}` : '';
}
export function etatVerrou(attente) {
  const b = document.querySelector('#ouverture .ou-faceid');
  if (!b) return;
  b.classList.toggle('attente', attente);
  b.querySelector('span').textContent = attente ? 'Face ID…' : 'Déverrouiller';
}
export function quitterVerrou() {
  const el = document.getElementById('ouverture');
  if (!el?.classList.contains('verrou')) return;
  el.classList.remove('verrou');
  finOuverture({ immediat: true });
}

// ---------------------------------------------------------------------
// Navigation : la page arrive de la droite quand on avance, de la gauche quand on revient
// ---------------------------------------------------------------------
let routePrecedente = null;
let ongletPrecedent = null;
const ongletDe = (page) => ({ tableau: 'accueil', codes: 'accueil', patient: 'patients' }[page] || page);

export function animerVue(r) {
  const cle = r.join('/');
  if (cle === routePrecedente) return;
  const avant = routePrecedente ? routePrecedente.split('/').length : null;
  routePrecedente = cle;
  const onglet = ongletDe(r[0]);
  const changeOnglet = ongletPrecedent !== null && onglet !== ongletPrecedent;
  ongletPrecedent = onglet;
  if (ouvertureVisible()) return; // l'écran d'ouverture la jouera en partant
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
