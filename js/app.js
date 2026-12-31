import { CONFIG } from './config.js';
import { createApi } from './api.js';
import { createDemoApi } from './demo.js';
import { creerZip } from './zip.js';
import { IDX_MOMENT, passageSuivant, passagePrecedent, clePassage, soinsManques } from './facturation.js';
import { haptique, hapticActif, hapticDisponible, animationsVoulues, regler, animerVue, finOuverture, sortieSheet, montrerVerrou, etatVerrou, quitterVerrou } from './vivant.js';
import { lireDocument, etapeLecture, analyserOrdonnance, analyserPosologie, analyserPatient, normaliser, titre, formeDepuisBdpm, lienFicheOfficielle, rendrePdf } from './ocr.js';

// =====================================================================
// Utilitaires
// =====================================================================
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s) => { const [y, m, d] = s.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => ymd(new Date());
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
const addMonths = (s, n) => { const d = parse(s); d.setMonth(d.getMonth() + n); return ymd(d); };
const isoDay = (s) => { const x = parse(s).getDay(); return x === 0 ? 7 : x; };
const lundi = (s) => addDays(s, 1 - isoDay(s));
const ecart = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
const localDate = (ts) => ymd(new Date(ts));
const fmt = (s) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
const fmtCourt = (s) => (s ? `${JABR[isoDay(s)]} ${fmt(s).slice(0, 5)}` : '');
const JOURS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const JC = ['', 'L', 'M', 'M', 'J', 'V', 'S', 'D'];
const JABR = ['', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.', 'dim.'];
const MOMENTS = [['matin', 'Matin'], ['midi', 'Midi'], ['soir', 'Soir'], ['coucher', 'Nuit']];
const STATUTS = { actif: 'Actif', hospitalise: 'Hospitalisé', suspendu: 'Suspendu', arrete: 'Arrêté' };
const FORMES = ['comprimé', 'gélule', 'sachet', 'ampoule', 'capsule', 'gouttes', 'sirop', 'patch', 'injection', 'inhalateur', 'collyre', 'autre'];
const UNITES = { comprimé: 'cp', gélule: 'gél.', sachet: 'sachet', ampoule: 'amp.', capsule: 'caps.' };
const pieces = (n) => Math.floor(n) + (n % 1 > 0 ? 1 : 0);
// Seuls les comprimés et les gélules entrent dans les totaux (forme absente = comprimé, valeur par défaut)
const FORMES_COMPTEES = ['comprimé', 'gélule'];
const compte = (l) => !l.forme || FORMES_COMPTEES.includes(l.forme);
const DOSES = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 3, 4, 5];
const FRAC = { 0.25: '¼', 0.5: '½', 0.75: '¾' };

function q(n) {
  n = Number(n) || 0;
  if (!n) return '0';
  const e = Math.floor(n);
  const f = +(n - e).toFixed(2);
  return `${e || ''}${FRAC[f] || (f ? String(f).slice(1) : '')}` || '0';
}
function age(ddn) {
  if (!ddn) return '';
  const d = parse(ddn), n = new Date();
  let a = n.getFullYear() - d.getFullYear();
  if (n.getMonth() < d.getMonth() || (n.getMonth() === d.getMonth() && n.getDate() < d.getDate())) a--;
  return `${a} ans`;
}
function depuis(ts) {
  if (!ts) return '';
  const min = Math.round((Date.now() - new Date(ts)) / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  if (min < 60 * 24) return `il y a ${Math.round(min / 60)} h`;
  if (min < 60 * 24 * 7) return `il y a ${Math.round(min / 1440)} j`;
  return `le ${fmt(localDate(ts))}`;
}
const nomPatient = (p) => (p ? `${p.nom.toUpperCase()} ${p.prenom}` : 'Patient supprimé');
const nomMembre = (id) => (id ? S.membres.get(id) || 'Membre retiré' : 'Système');
const nomLigne = (l) => `${l.medicament}${l.dosage ? ' ' + l.dosage : ''}`;
const unite = (l, n = 1) => { const u = UNITES[l.forme] || ''; return u === 'sachet' && n > 1 ? 'sachets' : u; };
// Fréquence : chaque jour, certains jours de la semaine, 1 fois par semaine (un seul jour coché) ou 1 fois par mois (jour_mois)
const mensuel = (l) => !!Number(l.jour_mois);
const hebdo = (l) => !mensuel(l) && (l.jours || []).length === 1;
const quotidien = (l) => !mensuel(l) && (l.jours || []).length === 7;
const texteJourMois = (n) => `le ${n === 1 ? '1er' : n}${n > 28 ? ' (dernier jour si le mois est plus court)' : ''}`;
const joursTexte = (l) => (mensuel(l) ? `1 fois par mois, ${texteJourMois(Number(l.jour_mois))}`
  : quotidien(l) ? 'tous les jours'
  : hebdo(l) ? `1 fois par semaine, le ${JOURS[l.jours[0]].toLowerCase()}`
  : (l.jours || []).slice().sort().map((j) => JABR[j]).join(' '));
const dernierJourMois = (s) => { const d = parse(s); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
// Mensuel : le jour indiqué, ou le dernier jour du mois s'il est plus court (31 → 30 avril, 28/29 février)
const jourDuMois = (l, s) => parse(s).getDate() === Math.min(Number(l.jour_mois), dernierJourMois(s));
const totalJour = (l) => MOMENTS.reduce((s, [k]) => s + (Number(l[k]) || 0), 0);
const verbeLigne = (l) => (!l.actif ? 'arrêté' : l.suspendu_du && (!l.suspendu_au || l.suspendu_au >= ymd(new Date())) ? 'suspendu' : l.created_at && l.modifie_le && Math.abs(new Date(l.modifie_le) - new Date(l.created_at)) < 10000 ? 'ajouté' : 'modifié');

// Suspension provisoire : du suspendu_du au suspendu_au inclus (sans date de fin = jusqu'à nouvel ordre)
const suspendueLe = (l, s) => !!l.suspendu_du && s >= l.suspendu_du && (!l.suspendu_au || s <= l.suspendu_au);
const suspensionEnCours = (l) => l.actif && suspendueLe(l, today());
const suspensionAVenir = (l) => l.actif && !!l.suspendu_du && l.suspendu_du > today();
const suspensionVisible = (l) => suspensionEnCours(l) || suspensionAVenir(l);
function texteSuspension(l) {
  const fin = l.suspendu_au ? `jusqu'au ${fmt(l.suspendu_au)} inclus (reprise le ${fmt(addDays(l.suspendu_au, 1))})` : "jusqu'à nouvel ordre";
  return `${l.suspendu_du > today() ? `Suspendu à partir du ${fmt(l.suspendu_du)}, ` : 'Suspendu '}${fin}${l.motif_suspension ? ` · ${l.motif_suspension}` : ''}`;
}

function actifLe(l, s) {
  if (!l.actif) return false;
  if (suspendueLe(l, s)) return false;
  if (l.date_debut && s < l.date_debut) return false;
  if (l.date_fin && s > l.date_fin) return false;
  if (mensuel(l)) return jourDuMois(l, s);
  return (l.jours || []).includes(isoDay(s));
}

const ICON = {
  accueil: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/></svg>',
  tableau: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7.5" height="9" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="5" rx="1.5"/><rect x="13.5" y="11" width="7.5" height="10" rx="1.5"/><rect x="3" y="15" width="7.5" height="6" rx="1.5"/></svg>',
  patients: '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-6 6.5-6s5.9 2.4 6.5 6z"/><circle cx="17" cy="9" r="2.6"/><path d="M15.8 14.2c2.9-.4 5.2 1.6 5.7 4.8h-4"/></svg>',
  reglages: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.5 7.5 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.5 7.5 0 0 0 2.6-1.5l2.4 1 2-3.4z"/></svg>',
  scan: '<svg viewBox="0 0 24 24"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M8 9h8M8 12h8M8 15h5"/></svg>',
  ordo: '<svg viewBox="0 0 24 24"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  courrier: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 6.5 8.5-6.5"/></svg>',
  absence: '<svg viewBox="0 0 24 24"><rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M9.5 13l5 5M14.5 13l-5 5"/></svg>',
  cle: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15.5" r="4.5"/><path d="m11.3 12.2 8.2-8.2M16 7.5l3 3M13.2 10.3l2 2"/></svg>',
  pilule: '<svg viewBox="0 0 24 24"><g transform="rotate(-35 12 12)"><path d="M12 8h5.5a4 4 0 0 1 0 8H12z" fill="currentColor" stroke="none"/><rect x="2.5" y="8" width="19" height="8" rx="4"/><path d="M12 8v8"/></g></svg>'
};

// =====================================================================
// État
// =====================================================================
let api = null;
const S = {
  configure: !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_KEY),
  user: null, moi: null, membres: new Map(),
  patients: [], lignes: [], ordonnances: [], pharmacies: [], courriers: [], tournee: [], absences: [], pansements: [], codes: [],
  fiche: null, prep: {}, photos: new Map(), pagesForm: null, visio: null,
  sauvegarde: { quand: null, par: null }, nas: { dernier: null, dernierOk: null }, molecules: new Map(), cisDeduit: new Map(), majEnAttente: false, arretEcoute: null, masqueDepuis: 0, horsLigne: null, suggestions: [], ocr: null, ouverts: new Set(),
  filtre: 'actifs', recherche: '', authMode: 'connexion', authMessage: '',
  verrouille: false, recuperation: false, masqueLe: 0
};
const app = $('#app');

const patientById = (id) => S.patients.find((p) => p.id === id);
const lignesDe = (id) => S.lignes.filter((l) => l.patient_id === id);
const ordonnancesDe = (id) => S.ordonnances.filter((o) => o.patient_id === id);
// Pages d'un document scanné : photo_path = page 1, pages_sup = les suivantes
const pagesDe = (o) => [o?.photo_path, ...(o?.pages_sup || [])].filter(Boolean);
// Ordonnances scannées d'un patient : en cours d'abord (plus récente en tête), puis archivées
const ordosScannees = (id) => ordonnancesDe(id).filter((o) => pagesDe(o).length)
  .sort((a, b) => (a.archivee - b.archivee) || String(b.date_prescription).localeCompare(String(a.date_prescription)));
const pharmacieById = (id) => S.pharmacies.find((x) => x.id === id);
// Courriers de sortie (hospitalisation, consultation…) : le plus récent en tête
const courriersDe = (id) => (S.courriers || []).filter((c) => c.patient_id === id)
  .sort((a, b) => String(b.date_courrier).localeCompare(String(a.date_courrier)) || String(b.created_at).localeCompare(String(a.created_at)));
const optionsPharmacies = (sel) => opt('', 'Aucune', sel) + S.pharmacies.filter((x) => x.actif || x.id === sel).map((x) => opt(x.id, x.nom, sel)).join('');

// =====================================================================
// Démarrage et chargement
// =====================================================================
function initApiReelle() {
  api = createApi(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_KEY);
  api.onAuthChange((evt, user) => {
    if (evt === 'PASSWORD_RECOVERY') { S.user = user; S.recuperation = true; render(); }
    if (evt === 'SIGNED_OUT' && S.user) { reinitialiser(); render(); }
  });
}

async function demarrer() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
  // Toucher une notification avec l'appli déjà ouverte : aller à la bonne page
  navigator.serviceWorker?.addEventListener('message', (e) => { if (e.data?.aller) location.hash = e.data.aller; });
  if (S.configure) {
    initApiReelle();
    let user = null, erreur = null;
    try { user = await api.session(); } catch (e) { erreur = e; }
    if (user) { await connecte(user); return; }
    // Sans réseau, on ouvre la dernière copie enregistrée sur ce téléphone (consultation seulement)
    const copie = lireCopie();
    if (copie && (navigator.onLine === false || erreur || !(await joignable()))) { modeHorsLigne(copie); return; }
    if (erreur) toast(erreur.message, 'err');
  }
  render();
}

// ---------------------------------------------------------------------
// Hors ligne : copie locale des données, ouverte quand le réseau manque
// ---------------------------------------------------------------------
const CLE_COPIE = 'piluliers-copie-v1';
function sauverCopie() {
  if (!api || api.demo || !S.user) return;
  try {
    localStorage.setItem(CLE_COPIE, JSON.stringify({
      quand: Date.now(), user: S.user, moi: S.moi, membres: [...S.membres.entries()],
      patients: S.patients, lignes: S.lignes, ordonnances: S.ordonnances, pharmacies: S.pharmacies, delivrances: S.delivrances, courriers: S.courriers, tournee: S.tournee, absences: S.absences, pansements: S.pansements, codes: S.codes,
      molecules: [...S.molecules.entries()], cisDeduit: [...S.cisDeduit.entries()]
    }));
  } catch { /* mémoire du téléphone pleine : on garde la copie précédente */ }
}
function lireCopie() {
  try { const c = JSON.parse(localStorage.getItem(CLE_COPIE) || 'null'); return c?.user?.id ? c : null; } catch { return null; }
}
function appliquerCopie(c) {
  S.membres = new Map(c.membres || []);
  Object.assign(S, { patients: c.patients || [], lignes: c.lignes || [], ordonnances: c.ordonnances || [], pharmacies: c.pharmacies || [], delivrances: c.delivrances || [], courriers: c.courriers || [], tournee: c.tournee || [], absences: c.absences || [], pansements: c.pansements || [], codes: c.codes || [] });
  S.molecules = new Map(c.molecules || []); S.cisDeduit = new Map(c.cisDeduit || []);
  S.horsLigne = c.quand;
}
function modeHorsLigne(c) {
  S.user = c.user; S.moi = c.moi;
  appliquerCopie(c);
  if (verrouActif()) { S.verrouille = true; S.essaiAuto = false; }
  S.pret = true;
  render();
}
async function joignable() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 4000);
  try { await fetch(`${CONFIG.SUPABASE_URL}/auth/v1/health`, { headers: { apikey: CONFIG.SUPABASE_KEY }, signal: ctrl.signal, cache: 'no-store' }); return true; }
  catch { return false; } finally { clearTimeout(t); }
}
// Retour du réseau : on retrouve la session et les données fraîches
async function reconnecter() {
  if (!S.horsLigne || !api || api.demo) return majArrierePlan();
  let user = null;
  try { user = await api.session(); } catch { /* toujours hors ligne */ }
  if (user && S.user?.id === user.id && S.moi) { ecouterCollegues(); return majArrierePlan(); } // garde une saisie en cours
  if (user) { await connecte(user); if (!S.horsLigne) toast('De nouveau en ligne'); return; }
  if (await joignable()) { reinitialiser(); render(); } // session expirée : reconnexion nécessaire
}
// Scans des ordonnances en cours : chargés à l'avance pour être consultables chez le patient sans réseau
const prechargés = new Set();
async function prechargerScans() {
  if (!api || api.demo || !('caches' in window)) return;
  const docs = await caches.open('piluliers-docs-v1');
  const chemins = S.ordonnances.filter((o) => !o.archivee).flatMap(pagesDe).filter((x) => !prechargés.has(x));
  for (const path of chemins) {
    prechargés.add(path);
    try {
      if (await docs.match(`${CONFIG.SUPABASE_URL}/storage/v1/object/sign/documents/${path}`)) continue;
      await fetch(await urlPhoto(path));
    } catch { /* réessayé au prochain chargement */ prechargés.delete(path); return; }
  }
}

function reinitialiser() {
  Object.assign(S, { user: null, moi: null, patients: [], lignes: [], ordonnances: [], tournee: [], absences: [], pansements: [], codes: [], fiche: null, prep: {}, ocr: null, verrouille: false, horsLigne: null, pret: false });
  S.membres = new Map(); S.photos = new Map();
}

async function connecte(user) {
  S.user = user;
  try { S.moi = await api.moi(user.id); } catch (e) {
    const c = lireCopie();
    if (c && c.user.id === user.id) { modeHorsLigne(c); return; }
    throw e;
  }
  if (S.moi) {
    if (!api.demo && verrouActif()) { S.verrouille = true; S.essaiAuto = false; renderVerrou(); } // Face ID pendant le chargement
    await charger();
    ecouterCollegues();
  }
  S.pret = true;
  render();
}

async function charger({ silencieux = false } = {}) {
  try {
    const [membres, patients, lignes, ordonnances, pharmacies, delivrances, courriers, tournee, absences, pansements, codes] = await Promise.all([
      api.membres(), api.patients(), api.lignes(), api.ordonnances(), api.pharmacies(), api.delivrances().catch(() => []), api.courriers().catch(() => []),
      api.tournee().catch(() => []), api.absences().catch(() => []), api.pansements().catch(() => []), api.codes().catch(() => S.codes || [])
    ]);
    S.membres = new Map(membres.map((m) => [m.user_id, m.nom]));
    Object.assign(S, { patients, lignes, ordonnances, pharmacies, delivrances, courriers, tournee, absences, pansements, codes });
    S.chargeLe = Date.now();
    S.horsLigne = null;
    api.etatSauvegarde().then((x) => { S.sauvegarde = x || S.sauvegarde; }).catch(() => {});
    if (api.etatSauvegardeNas) api.etatSauvegardeNas().then((x) => {
      const avant = `${S.nas.dernier?.id}-${S.nas.dernierOk?.id}`;
      S.nas = x || S.nas;
      if (avant !== `${S.nas.dernier?.id}-${S.nas.dernierOk?.id}` && ['accueil', 'reglages'].includes(route()[0])) { S.garderScroll = true; render({ garderSheet: true }); }
    }).catch(() => {});
    sauverCopie();
    chargerMolecules().then(sauverCopie);
    setTimeout(prechargerScans, 3000);
    return true;
  } catch (e) {
    const c = !api.demo && lireCopie();
    if (c && c.user.id === S.user?.id) {
      const etaitEnLigne = !S.horsLigne;
      appliquerCopie(c);
      if (etaitEnLigne && !silencieux) toast('Pas de réseau : copie enregistrée sur ce téléphone', 'err');
      return false;
    }
    if (!silencieux) toast(e.message, 'err');
    return false;
  }
}

// ---------------------------------------------------------------------
// Données toujours à jour : changements des collègues en direct, retour dans l'appli, sondage de secours
// ---------------------------------------------------------------------
let minuteurMaj = null;
function ecouterCollegues() {
  S.arretEcoute?.();
  S.arretEcoute = api.ecouter((evt) => {
    const r = evt.new && Object.keys(evt.new).length ? evt.new : evt.old || {};
    const auteur = r.modifie_par || r.updated_by || r.created_by || null;
    if (auteur && auteur === S.user?.id) return; // mes propres changements sont déjà affichés
    clearTimeout(minuteurMaj);
    minuteurMaj = setTimeout(() => majArrierePlan(auteur || 'collegue'), 800);
  });
}
async function majArrierePlan(auteur = null) {
  if (!S.moi || !api || api.demo || S.verrouille) return;
  const etaitHorsLigne = S.horsLigne;
  const ok = await charger({ silencieux: true });
  if (ok && auteur) toast(`Données mises à jour par ${S.membres.get(auteur) || 'un collègue'}`, 'info');
  if (ok && etaitHorsLigne) toast('De nouveau en ligne');
  if (ok || etaitHorsLigne !== S.horsLigne) appliquerMaj();
}
// Réaffiche sans casser une saisie en cours : on attend la fermeture de la fenêtre ou la fin de la frappe
function appliquerMaj() {
  const saisie = document.activeElement?.closest?.('#app') && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
  if ($('#sheet-root')?.innerHTML || S.visio || saisie) { S.majEnAttente = true; return; }
  S.majEnAttente = false; S.fiche = null; S.garderScroll = true; render();
}
setInterval(() => { if (!document.hidden && S.moi && navigator.onLine !== false) (S.horsLigne ? reconnecter() : majArrierePlan()); }, 3 * 60e3);
window.addEventListener('online', () => reconnecter());
window.addEventListener('offline', () => { if (S.moi && !api?.demo) { S.horsLigne = S.horsLigne || S.chargeLe || Date.now(); appliquerMaj(); } });
document.addEventListener('focusout', () => { if (S.majEnAttente) setTimeout(appliquerMaj, 300); });

async function rafraichir() {
  S.fiche = null;
  await charger();
  render();
}

// =====================================================================
// Rendu
// =====================================================================
function route() {
  const h = location.hash.startsWith('#/') ? location.hash.slice(2) : 'accueil';
  return h.split('/');
}

function render(opts = {}) {
  if (!opts.garderSheet) fermerSheet();
  if (!S.verrouille) quitterVerrou();
  if (!S.user) return renderAuth();
  if (S.recuperation) return renderNouveauMdp();
  if (!S.moi) return renderRejoindre();
  if (S.verrouille) return renderVerrou();
  const [page, id, sous] = route();
  let v;
  if (page === 'patients') v = vuePatients();
  else if (page === 'patient' && sous === 'preparer') v = vuePreparation(id);
  else if (page === 'patient' && sous === 'plan') v = vuePlan(id);
  else if (page === 'patient') v = vueFiche(id);
  else if (page === 'reglages') v = vueReglages();
  else if (page === 'tableau') v = vueTableau(id);
  else if (page === 'absences') v = vueAbsences();
  else if (page === 'codes') v = vueCodes();
  else v = vueAccueil();
  document.body.classList.remove('fond-indigo');
  app.innerHTML = shell(v);
  document.body.classList.toggle('sans-onglets', v.nav === false);
  animerVue([page, id, sous].filter(Boolean));
  window.scrollTo(0, S.garderScroll ? window.scrollY : 0);
  S.garderScroll = false;
  chargerPhotos();
  if (page === 'reglages') majEtatNotif();
}

// ---------------------------------------------------------------------
// Notifications push (propres à chaque téléphone)
// ---------------------------------------------------------------------
const b64uOctets = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const estInstallee = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
async function majEtatNotif() {
  const z = $('#etat-notif');
  if (!z) return;
  let html;
  if (api.demo) html = '<p class="sous">Non disponible en mode démo.</p>';
  else if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    html = /iPhone|iPad/.test(navigator.userAgent) && !estInstallee()
      ? `<div class="bandeau orange">Ouvre l'appli depuis son icône sur l'écran d'accueil (et non dans Safari) pour activer les notifications. Pas encore installée : dans Safari, touche Partager puis « Sur l'écran d'accueil ».</div>`
      : '<p class="sous">Ce navigateur ne permet pas les notifications. Sur iPhone, il faut iOS 16.4 ou plus récent et l\'appli installée sur l\'écran d\'accueil.</p>';
  } else if (Notification.permission === 'denied') {
    html = `<div class="bandeau orange">Les notifications ont été refusées. Pour les autoriser : Réglages de l'iPhone, puis Notifications, puis Cabinet, puis « Autoriser les notifications ». Reviens ensuite ici.</div>`;
  } else {
    let abonne = null;
    try { abonne = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch { /* pas encore prêt */ }
    html = abonne
      ? `<p class="txt-vert">✓ Activées sur ce téléphone</p><button class="btn" data-action="notif-off">Désactiver sur ce téléphone</button>`
      : `<button class="btn primaire large" data-action="notif-on">Activer les notifications sur ce téléphone</button>`;
  }
  if ($('#etat-notif')) $('#etat-notif').innerHTML = html;
}
async function activerNotifications() {
  // La demande d'autorisation doit partir directement du geste (exigence de l'iPhone)
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { majEtatNotif(); throw new Error('Notifications non autorisées'); }
  const reg = await navigator.serviceWorker.ready;
  const cle = await api.clePubliqueNotifications();
  if (!cle) throw new Error('Clé de notification indisponible');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uOctets(cle) });
  const j = sub.toJSON();
  await api.abonner({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, appareil: navigator.userAgent.slice(0, 120) });
  toast('Notifications activées');
  majEtatNotif();
}
async function desactiverNotifications() {
  const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
  if (sub) { await api.desabonner(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  toast('Notifications désactivées sur ce téléphone');
  majEtatNotif();
}

function shell({ titre, retour, corps, actions = '', nav = true, onglet = '', classe = '', hero = '' }) {
  return `
  ${api.demo ? '<div class="bandeau-demo">Mode démo : patients fictifs, rien n\'est enregistré</div>' : ''}
  ${S.horsLigne ? `<div class="bandeau-hors-ligne">Hors ligne · données du ${fmtCourt(localDate(S.horsLigne))} à ${new Date(S.horsLigne).toTimeString().slice(0, 5)} · consultation seulement</div>` : ''}
  <header class="topbar ${hero ? 'avec-hero' : ''}">
    <div class="topbar-ligne">
      ${retour ? `<a class="retour" href="${retour}" aria-label="Retour">‹</a>` : '<span class="retour"></span>'}
      <h1>${esc(titre)}</h1>
      <div class="top-actions">${actions}</div>
    </div>
    ${hero}
  </header>
  <main class="${classe}">${corps}</main>
  ${nav ? `
  <nav class="tabbar">
    <a href="#/accueil" class="${onglet === 'accueil' ? 'actif' : ''}">${ICON.tableau}${nbUrgences() ? `<i class="pastille-onglet">${nbUrgences()}</i>` : ''}<span>Tableau de bord</span></a>
    <a href="#/patients" class="${onglet === 'patients' ? 'actif' : ''}">${ICON.patients}<span>Patients</span></a>
    <a href="#/absences" class="${onglet === 'absences' ? 'actif' : ''}">${ICON.absence}<span>Secrétaire</span></a>
    <a href="#/reglages" class="${onglet === 'reglages' ? 'actif' : ''}">${ICON.reglages}<span>Réglages</span></a>
  </nav>` : ''}`;
}

const badge = (texte, type = '') => `<span class="badge ${type}">${esc(texte)}</span>`;
const statutBadge = (p) => (p.statut === 'actif' ? '' : badge(STATUTS[p.statut], p.statut === 'arrete' ? 'gris' : 'rouge'));

// ---------------------------------------------------------------------
// Calculs transverses
// ---------------------------------------------------------------------
// Même médecin malgré les variantes d'écriture : « Dr Lambert » = « Docteur Pierre LAMBERT »
function clePrescripteur(nom) {
  const mots = normaliser(nom || '').replace(/[^a-z\s-]/g, ' ').split(/\s+/)
    .filter((w) => w.length > 1 && !['dr', 'docteur', 'pr', 'professeur', 'medecin', 'mme', 'mr', 'm'].includes(w));
  return mots.length ? mots[mots.length - 1] : '';
}

function ordonnancesARenouveler(horizon = 21) {
  const limite = addDays(today(), horizon);
  const res = [];
  for (const p of S.patients) {
    if (p.statut === 'arrete') continue;
    const parPrescripteur = new Map();
    for (const o of ordonnancesDe(p.id)) {
      if (o.archivee) continue;
      // La plus récente d'un même médecin remplace les précédentes, même sans date de fin
      const cle = clePrescripteur(o.prescripteur) || '—';
      const prec = parPrescripteur.get(cle);
      if (!prec || o.date_prescription > prec.date_prescription) parPrescripteur.set(cle, o);
    }
    // rappel_actif = false : ordonnance saisie avant la remise à zéro, pas de rappel tant qu'on n'a pas noté de retrait
    for (const o of parPrescripteur.values()) if (o.rappel_actif !== false && o.date_fin && o.date_fin <= limite) res.push({ p, o });
  }
  return res.sort((a, b) => a.o.date_fin.localeCompare(b.o.date_fin));
}

function echeanceTexte(fin) {
  const j = ecart(today(), fin);
  if (j < 0) return { t: `échue depuis ${-j} j`, c: 'rouge' };
  if (j === 0) return { t: "expire aujourd'hui", c: 'rouge' };
  return { t: `expire dans ${j} j`, c: j <= 7 ? 'rouge' : 'orange' };
}

function changementsRecents(patientId, jours = 7) {
  const limite = Date.now() - jours * 86400e3;
  return lignesDe(patientId).filter((l) => l.modifie_le && new Date(l.modifie_le).getTime() >= limite);
}

// ---------------------------------------------------------------------
// Vue : tableau de bord
// ---------------------------------------------------------------------
// Ordonnances rangées récemment et pas encore envoyées à la pharmacie
function ordonnancesAEnvoyer() {
  const limite = Date.now() - 30 * 864e5;
  return S.ordonnances.filter((o) => {
    const p = patientById(o.patient_id);
    const quand = new Date(o.created_at || o.date_prescription || 0).getTime();
    return p && p.statut !== 'arrete' && !o.archivee && !o.envoyee_le && pagesDe(o).length && quand >= limite;
  }).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
}
const envoyeesRecentes = () => S.ordonnances.filter((o) => o.envoyee_le && Date.now() - new Date(o.envoyee_le).getTime() < 7 * 864e5)
  .sort((a, b) => b.envoyee_le.localeCompare(a.envoyee_le));
// Ordonnances en cours sans date de fin : aucun rappel possible tant qu'elle n'est pas renseignée
function ordonnancesSansFin() {
  return S.ordonnances.filter((o) => {
    if (o.archivee || o.date_fin || o.rappel_actif === false) return false;
    const p = patientById(o.patient_id);
    if (!p || p.statut === 'arrete') return false;
    const cle = clePrescripteur(o.prescripteur);
    return !ordonnancesDe(o.patient_id).some((x) => !x.archivee && x.id !== o.id && clePrescripteur(x.prescripteur) === cle && x.date_prescription > o.date_prescription);
  });
}
function nbUrgences() {
  return ordonnancesARenouveler(7).length + aRecuperer(0).length;
}
function majPastilleAppli() {
  try {
    const n = ordonnancesARenouveler(7).length;
    if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  } catch { /* non pris en charge */ }
}

function ligneFin({ p, o }) {
  const e = echeanceTexte(o.date_fin);
  return `<div class="ligne-tdb">
    <a href="#/patient/${p.id}"><strong>${esc(nomPatient(p))}</strong>
      <div class="sous">${o.prescripteur ? `${esc(o.prescripteur)} · ` : ''}fin le ${fmt(o.date_fin)}${(() => { const d = derniereDelivrance(p.id); return d ? ` · médicaments jusqu'au ${fmt(d.date_fin)}` : ''; })()}</div></a>
    ${badge(e.t, e.c)}
    <div class="actions-tdb">
      ${pagesDe(o).length ? `<button class="btn petit" data-action="voir-ordonnance" data-patient="${p.id}" data-ordo="${o.id}">Voir</button>` : ''}
      <button class="btn petit primaire" data-action="nouvelle-ordonnance" data-patient="${p.id}">Nouvelle reçue</button>
    </div>
  </div>`;
}

// ---------------------------------------------------------------------
// Médicaments récupérés à la pharmacie : décompte jusqu'au prochain retrait
// ---------------------------------------------------------------------
const derniereDelivrance = (pid) => (S.delivrances || []).filter((d) => d.patient_id === pid)
  .sort((a, b) => b.date_retrait.localeCompare(a.date_retrait) || String(b.cree_le).localeCompare(String(a.cree_le)))[0] || null;
const finRetrait = (debut, mois) => { const d = parse(debut); d.setMonth(d.getMonth() + Number(mois)); d.setDate(d.getDate() - 1); return localDate(d.getTime()); };
// Patients dont les médicaments récupérés se terminent dans les 7 jours (ou déjà épuisés)
function aRecuperer(horizon = 7) {
  return S.patients.filter((p) => p.statut === 'actif').map((p) => ({ p, d: derniereDelivrance(p.id) }))
    .filter(({ d }) => d && ecart(today(), d.date_fin) <= horizon)
    .sort((a, b) => a.d.date_fin.localeCompare(b.d.date_fin));
}
function texteStock(d) {
  if (!d) return '';
  const j = ecart(today(), d.date_fin);
  return j < 0 ? `épuisés depuis ${-j} j` : j === 0 ? "dernier jour aujourd'hui" : `encore ${j} j (jusqu'au ${fmt(d.date_fin).slice(0, 5)})`;
}
const couleurStock = (d) => { const j = ecart(today(), d.date_fin); return j < 0 ? 'rouge' : j <= 7 ? 'orange' : 'vert'; };
// Croisement des deux compteurs : le prochain retrait (lendemain de la fin des médicaments) tombe-t-il
// après la fin de validité d'une ordonnance en cours ? Si oui, il faut la nouvelle ordonnance avant ce retrait.
function ordoFinitAvantRetrait(pid) {
  const d = derniereDelivrance(pid);
  if (!d) return null;
  const r = ordonnancesARenouveler(3650).filter((x) => x.p.id === pid && x.o.date_fin <= d.date_fin)[0];
  return r ? { o: r.o, retrait: addDays(d.date_fin, 1) } : null;
}
const texteCroisement = (c) => `prochain retrait le ${fmt(c.retrait).slice(0, 5)}, après la fin de l'ordonnance : nouvelle ordonnance nécessaire avant`;

// Envoi d'une ordonnance : on choisit le patient, puis l'ordonnance (la plus récente par défaut)
function formChoixEnvoi() {
  const avecScan = S.patients.filter((p) => p.statut !== 'arrete' && ordosScannees(p.id).length)
    .sort((a, b) => nomPatient(a).localeCompare(nomPatient(b), 'fr'));
  ouvrirSheet('Envoyer une ordonnance', avecScan.length ? `
    <form data-form="choix-envoi">
      <label>Patient<select name="patient_id" required><option value="">Choisir le patient…</option>${avecScan.map((p) => opt(p.id, nomPatient(p), '')).join('')}</select></label>
      <div id="choix-ordo"></div>
      <div class="deux">
        <button class="btn primaire large" type="submit" data-via="email">✉︎ Par e-mail</button>
        <button class="btn primaire large" type="submit" data-via="sms">💬 Par SMS</button>
      </div>
    </form>` : '<p class="vide">Aucune ordonnance scannée pour l\'instant : scanne d\'abord l\'ordonnance du patient.</p>');
}
function majChoixEnvoi(f) {
  const docs = ordosScannees(f.patient_id.value);
  $('#choix-ordo').innerHTML = docs.length ? `<fieldset><legend>Ordonnance</legend>${docs.map((o, i) => `<label class="interrupteur">
    <input type="radio" name="ordo" value="${o.id}" ${i === 0 ? 'checked' : ''}>
    <span>${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''}${o.archivee ? ' · archivée' : ''}${o.envoyee_le ? `<br><small class="txt-orange">déjà envoyée ${texteEnvoi(o)}</small>` : ''}</span></label>`).join('')}</fieldset>` : '';
}

const NOTES_RAPIDES = ['Ordo à régulariser', 'Ordo sécurisée tramadol', 'Manque un médicament', 'Ordo recto verso'];
const noteDelivrance = (d) => (d?.note ? `<span class="note-partagee">📝 ${esc(d.note)}</span>` : '');
function formRecuperation(patientId) {
  const actifs = S.patients.filter((p) => p.statut !== 'arrete').sort((a, b) => nomPatient(a).localeCompare(nomPatient(b)));
  const d0 = patientId ? derniereDelivrance(patientId) : null;
  ouvrirSheet('Médicaments récupérés', `
    <form data-form="recuperation">
      <label>Patient<select name="patient_id" required>${patientId ? '' : '<option value="">Choisir le patient…</option>'}${actifs.map((p) => opt(p.id, nomPatient(p), patientId)).join('')}</select></label>
      <div id="stock-actuel">${d0 ? `<p class="sous">Dernier retrait : ${fmt(d0.date_retrait)} pour ${d0.duree_mois} mois · ${texteStock(d0)}</p>` : ''}</div>
      <fieldset><legend>Traitement pour</legend>
        <div class="filtres choix-duree">${[1, 2, 3].map((m) => `<label class="chip"><input type="radio" name="duree_mois" value="${m}" ${m === (d0?.duree_mois || 1) ? 'checked' : ''}><span>${m} mois</span></label>`).join('')}</div>
      </fieldset>
      <label>Récupérés le<input type="date" name="date_retrait" value="${today()}" max="${today()}"></label>
      <p class="aide" id="fin-prevue"></p>
      <label>Note (visible par tout le cabinet)<textarea name="note" rows="2" placeholder="ex. ordonnance à régulariser">${esc(d0?.note || '')}</textarea></label>
      <div class="suggestions-note">${NOTES_RAPIDES.map((t) => `<button type="button" class="filtre" data-action="note-rapide" data-texte="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <button class="btn primaire large" type="submit">Lancer le décompte</button>
    </form>`);
  majFinPrevue();
}
function majFinPrevue() {
  const f = $('form[data-form=recuperation]');
  if (!f) return;
  const mois = f.querySelector('input[name=duree_mois]:checked')?.value || 1;
  const debut = f.date_retrait.value || today();
  $('#fin-prevue').textContent = `Médicaments jusqu'au ${fmt(finRetrait(debut, mois))} : rappel « à récupérer » 7 jours avant.`;
  const d0 = derniereDelivrance(f.patient_id.value);
  $('#stock-actuel').innerHTML = d0 ? `<p class="sous">Dernier retrait : ${fmt(d0.date_retrait)} pour ${d0.duree_mois} mois · ${texteStock(d0)}</p>` : '';
}

// Données du tableau de bord, calculées une fois par affichage
function donneesTdb() {
  const actifs = S.patients.filter((p) => p.statut === 'actif');
  const ren = ordonnancesARenouveler(21).sort((a, b) => a.o.date_fin.localeCompare(b.o.date_fin));
  return {
    ren,
    urgentes: ren.filter((r) => ecart(today(), r.o.date_fin) <= 7),
    bientot: ren.filter((r) => ecart(today(), r.o.date_fin) > 7),
    aEnvoyer: ordonnancesAEnvoyer(),
    envoyees: envoyeesRecentes(),
    sansFin: ordonnancesSansFin(),
    changes: actifs.filter((p) => changementsRecents(p.id).length)
      .sort((a, b) => String(changementsRecents(b.id).map((l) => l.modifie_le).sort().pop()).localeCompare(String(changementsRecents(a.id).map((l) => l.modifie_le).sort().pop()))),
    pause: S.patients.filter((p) => p.statut === 'hospitalise' || p.statut === 'suspendu'),
    recup: aRecuperer(7),
    // Notes laissées sur le dernier retrait de médicaments (ordo à régulariser, ordo sécurisée…)
    notes: S.patients.filter((p) => p.statut !== 'arrete').map((p) => ({ p, d: derniereDelivrance(p.id) })).filter(({ d }) => d?.note)
      .sort((a, b) => nomPatient(a.p).localeCompare(nomPatient(b.p), 'fr'))
  };
}
const APERCU = 3; // lignes montrées par rubrique sur le tableau de bord
const toutVoir = (rub, n) => (n > APERCU ? `<a class="tout-voir" href="#/tableau/${rub}">Tout voir (${n}) ›</a>` : '');

// Lignes compactes (une ligne par patient) pour le tableau de bord
const compactFin = ({ p, o }) => { const e = echeanceTexte(o.date_fin); return `<a class="ligne-compacte" href="#/patient/${p.id}">
  <span><strong>${esc(nomPatient(p))}</strong><small>${o.prescripteur ? esc(o.prescripteur) : 'médecin ?'}${(() => { const d = derniereDelivrance(p.id); return d ? ` · médicaments jusqu'au ${fmt(d.date_fin).slice(0, 5)}` : ''; })()}</small></span>${badge(e.t, e.c)}</a>`; };
const compactEnvoi = (o) => { const p = patientById(o.patient_id); const ph = pharmacieById(p.pharmacie_id); return `<button class="ligne-compacte" data-action="envoyer-ordonnance" data-id="${o.id}">
  <span><strong>${esc(nomPatient(p))}</strong><small>${ph ? esc(ph.nom) : 'pharmacie à choisir'}</small></span><span class="mini-action">Envoyer ›</span></button>`; };
const compactChange = (p) => { const d = changementsRecents(p.id).map((l) => l.modifie_le).sort().pop(); return `<a class="ligne-compacte" href="#/patient/${p.id}/preparer">
  <span><strong>${esc(nomPatient(p))}</strong><small>changé le ${fmt(localDate(d)).slice(0, 5)}</small></span><span class="mini-action">Pilulier ›</span></a>`; };

function vueAccueil() {
  const t = donneesTdb();
  majPastilleAppli();
  const dateLongue = parse(today()).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  const hero = `<div class="hero">
      <p class="hero-titre">Bonjour ${esc(S.moi.nom)}</p>
      <p class="hero-date">${esc(dateLongue)}</p>
      <div class="hero-boutons">
        <button class="bouton-scan" data-action="scanner">
          <span class="icone-scan">${ICON.scan}</span>
          <span><b>Scanner</b><small>ordonnance</small></span>
        </button>
        <button class="bouton-scan" data-action="recuperation">
          <span class="icone-scan">${ICON.pilule}</span>
          <span><b>Traitement</b><small>récupéré</small></span>
        </button>
        <button class="bouton-scan" data-action="choisir-envoi">
          <span class="icone-scan">${ICON.ordo}</span>
          <span><b>Envoyer</b><small>ordo pharmacie</small></span>
        </button>
      </div>
    </div>`;

  let html = nasEnRetard() && !api?.demo
    ? `<a class="bandeau orange rappel-sauvegarde" href="#/reglages">La sauvegarde automatique ne fonctionne plus depuis ${S.nas.dernierOk ? quandCourt(S.nas.dernierOk.created_at).replace(/ à .*/, '') : 'son installation'} · <b>prévenir qui gère le NAS</b></a>`
    : sauvegardeEnRetard() && S.patients.length
      ? `<a class="bandeau orange rappel-sauvegarde" href="#/reglages">${texteSauvegarde()} · <b>Sauvegarder</b></a>` : '';

  html += `<a class="tdb-ligne acces-codes" href="#/codes">${ICON.cle}<span>Codes des boîtes à clés</span><span class="chevron">›</span></a>`;

  // Rubriques vides : une seule ligne « ✓ », pour garder la page courte
  const vide = (titre, texte) => `<div class="tdb-ok">✓ <b>${titre}</b> · ${texte}</div>`;
  const tuile = (rub, titre, n, alerte, corps, pied = '') => `<section class="carte tdb ${alerte ? 'alerte' : ''}">
    <a class="tdb-tete" href="#/tableau/${rub}"><h2>${titre}</h2><span class="compteur">${n}</span><span class="chevron">›</span></a>
    ${corps}${pied}</section>`;

  html += t.ren.length
    ? tuile('fins', "Fins d'ordonnance", t.ren.length, t.urgentes.length, t.ren.slice(0, APERCU).map(compactFin).join(''),
      `${toutVoir('fins', t.ren.length)}${t.sansFin.length ? `<a class="tdb-note" href="#/tableau/fins">${t.sansFin.length} sans date de fin (pas de rappel) ›</a>` : ''}`)
    : vide("Fins d'ordonnance", `rien dans les 3 semaines${t.sansFin.length ? ` · <a href="#/tableau/fins">${t.sansFin.length} sans date de fin</a>` : ''}`);

  const compactRecup = ({ p, d }) => `<button class="ligne-compacte" data-action="recuperation" data-patient="${p.id}">
    <span><strong>${esc(nomPatient(p))}</strong><small>${d.duree_mois} mois du ${fmt(d.date_retrait).slice(0, 5)}${ordoFinitAvantRetrait(p.id) ? ' · <b class="txt-rouge">ordonnance échue au retrait</b>' : ''}</small>${noteDelivrance(d)}</span>${badge(texteStock(d).replace(/ \(.*\)/, ''), couleurStock(d))}</button>`;
  html += t.recup.length
    ? tuile('recup', 'Médicaments à récupérer', t.recup.length, t.recup.some(({ d }) => ecart(today(), d.date_fin) < 0), t.recup.slice(0, APERCU).map(compactRecup).join(''), toutVoir('recup', t.recup.length))
    : vide('Pharmacie', 'aucun traitement à récupérer cette semaine');

  const compactNote = ({ p, d }) => `<a class="ligne-compacte" href="#/patient/${p.id}">
    <span><strong>${esc(nomPatient(p))}</strong>${noteDelivrance(d)}</span><span class="chevron">›</span></a>`;
  if (t.notes.length) html += tuile('notes', 'Notes en cours', t.notes.length, false, t.notes.slice(0, APERCU).map(compactNote).join(''), toutVoir('notes', t.notes.length));

  html += t.changes.length
    ? tuile('changes', 'Traitements changés (7 j)', t.changes.length, false, t.changes.slice(0, APERCU).map(compactChange).join(''), toutVoir('changes', t.changes.length))
    : vide('Traitements', 'aucun changement cette semaine');

  const absents = absentsLe(today());
  if (absents.length) html += `<a class="tdb-ligne" href="#/absences">${absents.length} patient${absents.length > 1 ? 's' : ''} absent${absents.length > 1 ? 's' : ''} aujourd'hui (hospitalisation, vacances…) <span class="chevron">›</span></a>`;
  if (t.pause.length) html += `<a class="tdb-ligne" href="#/tableau/pause">${t.pause.length} patient${t.pause.length > 1 ? 's' : ''} en pause (hospitalisé, suspendu) <span class="chevron">›</span></a>`;

  return { titre: 'Tableau de bord', hero, corps: html, onglet: 'accueil', actions: '<button class="btn-icone" data-action="rafraichir" aria-label="Actualiser">↻</button>' };
}

// Listes complètes, ouvertes depuis une rubrique du tableau de bord
function vueTableau(rub) {
  const t = donneesTdb();
  let titre = '', corps = '';
  if (rub === 'fins') {
    titre = "Fins d'ordonnance";
    corps = `<section class="carte">
      ${t.urgentes.length ? `<h3 class="txt-rouge">Échues ou dans les 7 jours</h3>${t.urgentes.map(ligneFin).join('')}` : ''}
      ${t.bientot.length ? `<h3>Dans les 3 semaines</h3>${t.bientot.map(ligneFin).join('')}` : ''}
      ${t.ren.length ? '<p class="aide">Quand la nouvelle ordonnance arrive, touche « Nouvelle reçue » : l\'ancienne est archivée et le rappel s\'arrête.</p>' : '<p class="vide">Aucune ordonnance ne se termine dans les 3 semaines.</p>'}
    </section>
    ${t.sansFin.length ? `<section class="carte"><h2>Sans date de fin <span class="compteur">${t.sansFin.length}</span></h2>
      <p class="aide">Pas de rappel possible tant que la fin n'est pas indiquée.</p>
      ${t.sansFin.map((o) => { const p = patientById(o.patient_id); return `<div class="ligne-tdb">
        <a href="#/patient/${p.id}"><strong>${esc(nomPatient(p))}</strong><div class="sous">du ${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''}</div></a>
        <div class="actions-tdb"><button class="btn petit" data-action="editer-ordonnance" data-id="${o.id}">Indiquer la fin</button></div></div>`; }).join('')}
    </section>` : ''}`;
  } else if (rub === 'envois') {
    titre = 'Envois à la pharmacie';
    corps = `<section class="carte"><h2>À envoyer <span class="compteur">${t.aEnvoyer.length}</span></h2>
      ${t.aEnvoyer.length ? t.aEnvoyer.map((o) => { const p = patientById(o.patient_id); const ph = pharmacieById(p.pharmacie_id); return `<div class="ligne-tdb">
        <a href="#/patient/${p.id}"><strong>${esc(nomPatient(p))}</strong>
          <div class="sous">Ordonnance du ${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''}${ph ? ` → ${esc(ph.nom)}` : ' · pharmacie non choisie'}</div></a>
        <div class="actions-tdb">
          <button class="btn petit" data-action="voir-ordonnance" data-patient="${p.id}" data-ordo="${o.id}">Voir</button>
          <button class="btn petit primaire" data-action="envoyer-ordonnance" data-id="${o.id}">E-mail</button>
          <button class="btn petit primaire" data-action="envoyer-sms" data-id="${o.id}">SMS</button>
        </div></div>`; }).join('') : '<p class="vide">Rien à envoyer : toutes les ordonnances récentes sont parties.</p>'}
    </section>
    <section class="carte"><h2>Envoyées ces 7 derniers jours <span class="compteur">${t.envoyees.length}</span></h2>
      ${t.envoyees.length ? t.envoyees.map((o) => { const p = patientById(o.patient_id); return p ? `<a class="ligne-liste" href="#/patient/${p.id}">
        <div><strong>${esc(nomPatient(p))}</strong><div class="sous envoyee">✓ ${texteEnvoi(o)}</div></div><span class="chevron">›</span></a>` : ''; }).join('') : '<p class="vide">Aucun envoi cette semaine.</p>'}
    </section>`;
  } else if (rub === 'recup') {
    titre = 'Médicaments à récupérer';
    corps = `<section class="carte"><p class="aide">Traitements récupérés à la pharmacie qui se terminent dans les 7 jours. Touche un patient quand les nouveaux médicaments sont récupérés : le décompte repart.</p>
      ${t.recup.length ? t.recup.map(({ p, d }) => `<button class="ligne-compacte" data-action="recuperation" data-patient="${p.id}">
        <span><strong>${esc(nomPatient(p))}</strong><small>${d.duree_mois} mois du ${fmt(d.date_retrait).slice(0, 5)}${ordoFinitAvantRetrait(p.id) ? ' · <b class="txt-rouge">ordonnance échue au retrait</b>' : ''}</small>${noteDelivrance(d)}</span>${badge(texteStock(d).replace(/ \(.*\)/, ''), couleurStock(d))}</button>`).join('') : '<p class="vide">Rien à récupérer cette semaine.</p>'}
    </section>`;
  } else if (rub === 'notes') {
    titre = 'Notes en cours';
    corps = `<section class="carte"><p class="aide">Notes laissées en notant des médicaments récupérés. Touche une note pour la modifier ou l'effacer quand c'est réglé.</p>
      ${t.notes.length ? t.notes.map(({ p, d }) => `<div class="ligne-tdb">
        <a href="#/patient/${p.id}"><strong>${esc(nomPatient(p))}</strong>${noteDelivrance(d)}</a>
        <div class="actions-tdb"><button class="btn petit" data-action="note-delivrance" data-id="${d.id}">Modifier</button></div></div>`).join('') : '<p class="vide">Aucune note en cours.</p>'}
    </section>`;
  } else if (rub === 'changes') {
    titre = 'Traitements changés';
    corps = `<section class="carte"><p class="aide">Changés ces 7 derniers jours : vérifie leur pilulier.</p>
      ${t.changes.length ? t.changes.map(compactChange).join('') : '<p class="vide">Aucun changement cette semaine.</p>'}</section>`;
  } else {
    titre = 'En pause';
    corps = `<section class="carte">${t.pause.length ? t.pause.map((p) => `<a class="ligne-liste" href="#/patient/${p.id}"><div><strong>${esc(nomPatient(p))}</strong>
      <div class="sous">${STATUTS[p.statut]}${p.statut_depuis ? ` depuis le ${fmt(p.statut_depuis)}` : ''}</div></div><span class="chevron">›</span></a>`).join('') : '<p class="vide">Aucun patient en pause.</p>'}</section>`;
  }
  return { titre, retour: '#/accueil', corps, onglet: 'accueil' };
}

// ---------------------------------------------------------------------
// Vue : liste des patients
// ---------------------------------------------------------------------
function listePatientsHtml() {
  const r = S.recherche.trim().toLowerCase();
  const ps = S.patients.filter((p) => {
    if (S.filtre === 'actifs' && p.statut !== 'actif') return false;
    if (S.filtre === 'pause' && !['hospitalise', 'suspendu'].includes(p.statut)) return false;
    if (S.filtre === 'arretes' && p.statut !== 'arrete') return false;
    return !r || `${p.nom} ${p.prenom}`.toLowerCase().includes(r);
  });
  if (!ps.length) return '<p class="vide">Aucun patient.</p>';
  // Par ordre alphabétique : initiales, nom, et une ligne d'état (lieu du pilulier, médicaments récupérés)
  return ps.slice().sort((a, b) => nomPatient(a).localeCompare(nomPatient(b), 'fr')).map((p) => {
    const d = derniereDelivrance(p.id);
    const etat = [p.lieu_preparation === 'domicile' ? 'Pilulier à domicile' : 'Pilulier au cabinet',
      d && p.statut === 'actif' ? `<span class="stock ${couleurStock(d)}">médicaments ${ecart(today(), d.date_fin) < 0 ? 'épuisés' : `jusqu'au ${fmt(d.date_fin).slice(0, 5)}`}</span>` : ''].filter(Boolean).join(' · ');
    return `<a class="ligne-liste ligne-patient" href="#/patient/${p.id}">
      <span class="avatar" style="--teinte:${teinte(p)}">${esc(initiales(p))}</span>
      <div><strong>${esc(nomPatient(p))}</strong><small>${etat}</small></div>
      ${statutBadge(p)}<span class="chevron">›</span></a>`;
  }).join('');
}
const initiales = (p) => `${(p.nom || '').trim()[0] || ''}${(p.prenom || '').trim()[0] || ''}`.toUpperCase();
// Teinte stable par patient (même nom = même couleur), dans la gamme indigo-bleu-vert de l'appli
const teinte = (p) => { let h = 0; for (const c of `${p.nom}${p.prenom}`) h = (h * 31 + c.charCodeAt(0)) % 360; return 190 + (h % 110); };

function vuePatients() {
  const f = (k, t) => `<button class="filtre ${S.filtre === k ? 'actif' : ''}" data-action="filtre" data-f="${k}">${t}</button>`;
  return {
    titre: 'Patients', onglet: 'patients',
    actions: '<button class="btn-icone plus" data-action="nouveau-patient" aria-label="Nouveau patient">＋</button>',
    corps: `
      <input class="recherche" id="recherche" type="search" placeholder="Rechercher un patient" value="${esc(S.recherche)}" autocomplete="off">
      <div class="filtres">${f('actifs', 'Actifs')}${f('pause', 'En pause')}${f('arretes', 'Arrêtés')}${f('tous', 'Tous')}</div>
      <section class="carte liste" id="liste-patients">${listePatientsHtml()}</section>`
  };
}

// ---------------------------------------------------------------------
// Vue : fiche patient
// ---------------------------------------------------------------------
// Posologie en clair : « matin 1, soir 2 » (ou le « si besoin »)
const posoClaire = (l) => [MOMENTS.filter(([k]) => Number(l[k])).map(([k, t]) => `${t.toLowerCase()} ${q(l[k])}`).join(', '), l.si_besoin ? `si besoin : ${l.si_besoin}` : ''].filter(Boolean).join(' · ');

// Va dans le pilulier : comprimé ou gélule, avec une posologie, ni hors pilulier ni géré par le patient
const dansPilulier = (l) => compte(l) && !l.hors_pilulier && !l.gere_patient && totalJour(l) > 0;
// Ordre d'affichage : d'abord ce qui va dans le pilulier (par premier moment de prise), puis les comprimés
// hors pilulier ou « si besoin », puis les autres formes (sachets, injections…), enfin ce que gère le patient
function ordreLigne(l) {
  if (!l.actif) return 9;
  if (suspensionEnCours(l)) return 8.5;
  if (l.gere_patient) return 8;
  const premier = Math.max(0, MOMENTS.findIndex(([k]) => Number(l[k]) > 0)) / 10;
  if (dansPilulier(l)) return premier;
  if (compte(l)) return totalJour(l) ? 4 + premier : 5;
  return totalJour(l) ? 6 + premier : 7;
}

function derniereModif(l) {
  return (S.fiche?.journal || []).find((j) => j.enreg_id === l.id && j.action === 'UPDATE' && differences(j.avant, j.apres)) || null;
}

function datesLigne(l) {
  const parts = [];
  const debut = l.date_debut || (l.created_at ? localDate(l.created_at) : null);
  if (debut) parts.push(`Depuis le ${fmt(debut)}`);
  const m = derniereModif(l);
  if (m) parts.push(`modifié le ${fmt(localDate(m.quand))} par ${nomMembre(m.auteur)} : ${differences(m.avant, m.apres)}`);
  else if (verbeLigne(l) === 'modifié') parts.push(`modifié le ${fmt(localDate(l.modifie_le))}`);
  if (l.date_fin) parts.push(`${l.actif ? "jusqu'au" : 'arrêté le'} ${fmt(l.date_fin)}`);
  return parts.join(' · ');
}

const infoOfficielle = (cis) => `Lié à la base officielle · <a href="${lienFicheOfficielle(cis)}" target="_blank" rel="noopener">fiche du médicament ↗</a>`;

function carteLigne(l) {
  const ord = l.ordonnance_id ? S.ordonnances.find((o) => o.id === l.ordonnance_id) : null;
  const ouvert = S.ouverts.has(l.id);
  const poso = totalJour(l) ? `<div class="poso">${MOMENTS.map(([k, t]) => `<div class="m-${k} ${Number(l[k]) ? '' : 'zero'}"><span>${t}</span><b>${Number(l[k]) ? q(l[k]) : '–'}</b></div>`).join('')}</div>` : '';
  const particulier = [!quotidien(l) ? `<b>${esc(joursTexte(l))}</b>` : '', l.gere_patient ? 'géré par le patient' : l.hors_pilulier ? 'hors pilulier' : ''].filter(Boolean).join(' · ');
  const susp = suspensionVisible(l) ? `<p class="suspension ${suspensionEnCours(l) ? '' : 'a-venir'}">⏸ ${esc(texteSuspension(l))}</p>` : '';
  return `<article class="med ${l.actif ? '' : 'arrete'} ${suspensionEnCours(l) ? 'suspendu' : ''} ${ouvert ? 'ouvert' : ''}" data-action="details-ligne" data-id="${l.id}">
    <div class="med-tete">
      <div><strong>${esc(l.medicament)}</strong> ${l.dosage ? `<span class="dosage">${esc(l.dosage)}</span>` : ''}
      ${moleculeDe(l) ? `<div class="molecule">${esc(moleculeDe(l))}</div>` : ''}
      ${particulier ? `<div class="sous">${particulier}</div>` : ''}</div>
      <span class="chevron">›</span>
    </div>
    ${susp}
    ${poso}
    ${l.si_besoin ? `<p class="info">Si besoin : ${esc(l.si_besoin)}</p>` : ''}
    ${l.consignes ? `<p class="info">${esc(l.consignes)}</p>` : ''}
    ${ouvert ? `<div class="med-details">
      ${l.forme ? `<p class="sous">Forme : ${esc(l.forme)}</p>` : ''}
      <p class="dates">${esc(datesLigne(l))}</p>
      ${ord ? `<p class="sous">Ordonnance du ${fmt(ord.date_prescription)}${ord.prescripteur ? ` · ${esc(ord.prescripteur)}` : ''}</p>` : ''}
      <div class="med-liens">
        <button class="btn petit primaire" data-action="editer-ligne" data-id="${l.id}">Modifier</button>
        ${l.actif ? (suspensionVisible(l) ? `<button class="btn petit" data-action="lever-suspension" data-id="${l.id}">Lever la suspension</button>` : `<button class="btn petit" data-action="suspendre-ligne" data-id="${l.id}">Suspendre</button>`) : ''}
        <button class="lien petit" data-action="historique-ligne" data-id="${l.id}">Historique</button>
        ${l.cis ? `<a class="lien petit" href="${lienFicheOfficielle(l.cis)}" target="_blank" rel="noopener">Fiche officielle ↗</a>
        <button class="lien petit" data-action="equivalents" data-cis="${esc(l.cis)}">Génériques</button>` : ''}
      </div>
    </div>` : ''}
  </article>`;
}

function vueFiche(id) {
  const p = patientById(id);
  if (!p) return { titre: 'Patient', retour: '#/patients', corps: '<p class="vide">Patient introuvable.</p>', onglet: 'patients' };
  if (!S.fiche || S.fiche.id !== id) {
    S.fiche = { id, journal: null };
    api.journal(id)
      .then((journal) => { if (S.fiche?.id === id) { S.fiche.journal = journal; S.garderScroll = true; render({ garderSheet: true }); } })
      .catch((e) => toast(e.message, 'err'));
  }
  const ls = lignesDe(id).sort((a, b) => ordreLigne(a) - ordreLigne(b));
  const actives = ls.filter((l) => l.actif);
  const arretees = ls.filter((l) => !l.actif);
  const ords = ordonnancesDe(id);
  const ech = ordonnancesARenouveler(14).filter((x) => x.p.id === id);

  const info = (label, val, cls = '') => (val ? `<div class="info-ligne ${cls}"><span>${label}</span><b>${esc(val)}</b></div>` : '');

  const corps = `
    <section class="carte entete-patient">
      <div class="nom-patient"><h2>${esc(nomPatient(p))}</h2>${statutBadge(p)}</div>
      <p class="sous">${p.date_naissance ? `Né(e) le ${fmt(p.date_naissance)} · ${age(p.date_naissance)}` : 'Date de naissance non renseignée'}</p>
      ${p.allergies ? `<div class="bandeau-allergie"><b>⚠ Allergies</b>${esc(p.allergies)}</div>` : ''}
      ${info('Pilulier', p.lieu_preparation === 'domicile' ? 'préparé à domicile' : 'préparé au cabinet')}
      ${(() => { const d = derniereDelivrance(p.id); return d ? `<div class="bloc-stock ${couleurStock(d)}">
        <div class="stock-tete"><i></i><span>Médicaments</span><b>${esc(texteStock(d))}</b></div>
        <small class="sous">${d.duree_mois} mois récupéré${d.duree_mois > 1 ? 's' : ''} le ${fmt(d.date_retrait).slice(0, 5)}${d.par ? ` par ${esc(quiEst(d.par))}` : ''}</small>
        ${noteDelivrance(d)}
        <div class="stock-actions"><button class="btn petit" data-action="recuperation" data-patient="${p.id}">＋ Nouveau retrait</button><button class="btn petit" data-action="note-delivrance" data-id="${d.id}">${d.note ? 'Modifier la note' : 'Ajouter une note'}</button></div>
      </div>` : `<div class="info-ligne"><span>Médicaments</span><b><button class="lien petit" data-action="recuperation" data-patient="${p.id}">Noter un retrait à la pharmacie</button></b></div>`; })()}
      ${p.statut !== 'actif' && p.statut_depuis ? info('Statut', `${STATUTS[p.statut]} depuis le ${fmt(p.statut_depuis)}`, 'rouge') : ''}
      ${info('Consignes', p.consignes, 'orange')}
      ${blocCodesPatient(p)}
      ${info('Médecin', p.medecin)}
      ${pharmacieById(p.pharmacie_id) ? (() => { const ph = pharmacieById(p.pharmacie_id); return `<div class="info-ligne"><span>Pharmacie</span><b>${esc(ph.nom)}${ph.telephone ? ` · <a href="tel:${esc(ph.telephone.replace(/\s/g, ''))}">${esc(ph.telephone)}</a>` : ''}${ph.email ? '' : ' · <span class="txt-orange">e-mail à renseigner</span>'}</b></div>`; })() : info('Pharmacie', p.pharmacie)}
      <div class="actions-patient">
        <a class="btn primaire" href="#/patient/${id}/preparer">${ICON.pilule} Contenu du pilulier</a>
        <div class="trois">
          ${boutonOrdo(id)}
          ${boutonCourrier(id)}
          <a class="btn" href="#/patient/${id}/plan">Plan de prise</a>
        </div>
      </div>
    </section>

    ${ech.map(({ o }) => { const e = echeanceTexte(o.date_fin); return `<div class="bandeau ${e.c}">Ordonnance ${esc(o.prescripteur || '')} ${e.t}</div>`; }).join('')}
    ${(() => { const c = ordoFinitAvantRetrait(id); return c ? `<div class="bandeau rouge">Ordonnance ${esc(c.o.prescripteur || '')} valable jusqu'au ${fmt(c.o.date_fin)} : ${texteCroisement(c)} le ${fmt(c.retrait)}.</div>` : ''; })()}

    <section class="carte">
      <div class="titre-section"><h2>Traitement en cours</h2>
        <div class="boutons-titre"><button class="btn petit" data-action="nouvelle-ordonnance" data-patient="${id}">Scanner</button>
        <button class="btn petit primaire" data-action="nouvelle-ligne" data-patient="${id}">＋ Ajouter</button></div></div>
      ${actives.length ? actives.map(carteLigne).join('') : '<p class="vide">Aucun médicament. Touche « Scanner » pour lire l\'ordonnance (photo ou fichier) : l\'appli propose les médicaments.</p>'}
    </section>

    <section class="carte">
      <div class="titre-section"><h2>Ordonnances scannées</h2><button class="btn petit primaire" data-action="nouvelle-ordonnance" data-patient="${id}">＋ Ranger le papier</button></div>
      <p class="aide">Le papier est photographié puis rangé ici, page par page. Touche une vignette pour l'afficher en grand.</p>
      ${ords.length ? ords.map((o) => { const e = o.date_fin && !o.archivee ? echeanceTexte(o.date_fin) : null; const pg = pagesDe(o); return `
        <div class="ordo ${o.archivee ? 'archivee' : ''}">
          ${pg.length ? `<button class="vignette ${pg[0].endsWith('.pdf') ? 'pdf' : ''}" data-action="voir-ordonnance" data-patient="${id}" data-ordo="${o.id}" aria-label="Afficher l'ordonnance">${pg[0].endsWith('.pdf') ? 'PDF' : `<img data-photo="${esc(pg[0])}" alt="">`}${pg.length > 1 ? `<span class="nb-pages">${pg.length} p.</span>` : ''}</button>` : `<button class="vignette vide-photo" data-action="editer-ordonnance" data-id="${o.id}" aria-label="Ajouter le scan">＋</button>`}
          <div class="ordo-txt" data-action="editer-ordonnance" data-id="${o.id}">
            <strong>${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''}</strong>
            <div class="sous">${o.date_fin ? `Valable jusqu'au ${fmt(o.date_fin)}` : 'Validité non précisée'}${o.archivee ? ' · archivée' : ''}</div>
            ${o.remarque ? `<div class="sous">${esc(o.remarque)}</div>` : ''}
            ${o.envoyee_le ? `<div class="sous envoyee">✓ Envoyée ${texteEnvoi(o)}</div>` : ''}
            ${pg.length ? `<div class="envois"><button class="lien petit" data-action="envoyer-ordonnance" data-id="${o.id}">${o.envoyee_le ? 'Renvoyer' : 'Envoyer'} par e-mail</button><button class="lien petit" data-action="envoyer-sms" data-id="${o.id}">par SMS</button></div>` : '<div class="sous txt-orange">Papier non scanné : touche pour l\'ajouter</div>'}
          </div>
          ${e && ecart(today(), o.date_fin) <= 21 ? badge(e.t, e.c) : ''}
        </div>`; }).join('') : '<p class="vide">Aucune ordonnance rangée. Touche « Ranger le papier » et photographie l\'ordonnance.</p>'}
    </section>

    ${sectionCourriers(id)}

    ${arretees.length ? `<details class="carte"><summary><h2>Traitements arrêtés (${arretees.length})</h2></summary>${arretees.map(carteLigne).join('')}</details>` : ''}

    <details class="carte">
      <summary><h2>Historique du traitement</h2></summary>
      ${S.fiche.journal === null ? '<p class="vide">Chargement…</p>' : S.fiche.journal.length ? `<ul class="journal">${S.fiche.journal.map((j) => `<li><span class="sous">${fmt(localDate(j.quand))} ${new Date(j.quand).toTimeString().slice(0, 5)}</span> ${esc(decrireJournal(j))}</li>`).join('')}</ul>` : '<p class="vide">Rien pour l\'instant.</p>'}
    </details>`;
  return { titre: p.prenom ? `${p.nom.toUpperCase()}` : 'Patient', retour: '#/patients', corps, onglet: 'patients',
    actions: `<button class="btn-texte" data-action="editer-patient" data-id="${id}">Modifier</button>` };
}

// ---------------------------------------------------------------------
// Journal lisible
// ---------------------------------------------------------------------
const LIB = {
  medicament: 'médicament', dosage: 'dosage', forme: 'forme', matin: 'matin', midi: 'midi', soir: 'soir', coucher: 'nuit',
  si_besoin: 'si besoin', jours: 'jours', jour_mois: 'jour du mois', date_debut: 'début', date_fin: 'fin', consignes: 'consignes', hors_pilulier: 'hors pilulier', gere_patient: 'géré par le patient',
  ordonnance_id: 'ordonnance liée', nom: 'nom', prenom: 'prénom', date_naissance: 'date de naissance', statut: 'statut',
  statut_depuis: 'statut depuis', jour_preparation: 'jour du pilulier', lieu_preparation: 'lieu', medecin: 'médecin',
  pharmacie: 'pharmacie', pharmacie_id: 'pharmacie', envoyee_a: 'envoyée à', envoyee_par: 'envoyée par', envoyee_via: 'envoyée par', sms: 'portable SMS', allergies: 'allergies', date_prescription: 'date', prescripteur: 'prescripteur', photo_path: 'photo', pages_sup: 'pages',
  remarque: 'remarque', archivee: 'archivée',
  suspendu_du: 'suspendu du', suspendu_au: "suspendu jusqu'au", motif_suspension: 'motif de suspension'
};
function valeur(k, v) {
  if (v === null || v === undefined || v === '') return '∅';
  if (['matin', 'midi', 'soir', 'coucher'].includes(k)) return q(v);
  if (k === 'jours') return v.length === 7 ? 'tous' : v.slice().sort().map((j) => JABR[j]).join(' ');
  if (k === 'jour_mois') return `1 fois par mois, ${texteJourMois(Number(v))}`;
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  if (k === 'statut') return STATUTS[v] || v;
  if (k === 'jour_preparation') return JOURS[v] || v;
  if (k === 'photo_path' || k === 'ordonnance_id') return 'modifiée';
  if (k === 'pages_sup') return `${(v || []).length} page${(v || []).length > 1 ? 's' : ''} en plus`;
  if (k === 'pharmacie_id' || k === 'envoyee_a') return pharmacieById(v)?.nom || 'pharmacie retirée';
  if (k === 'envoyee_par') return quiEst(v);
  if (k === 'envoyee_via') return v === 'sms' ? 'SMS' : 'e-mail';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmt(v);
  return String(v);
}
function differences(a, b) {
  return Object.keys(LIB).filter((k) => k in (b || {}) && JSON.stringify(a?.[k] ?? null) !== JSON.stringify(b?.[k] ?? null))
    .map((k) => `${LIB[k]} ${valeur(k, a?.[k])} → ${valeur(k, b?.[k])}`).join(', ');
}
function decrireJournal(j) {
  const qui = nomMembre(j.auteur);
  const r = j.apres || j.avant || {};
  if (j.table_nom === 'lignes') {
    const n = nomLigne(r);
    if (j.action === 'INSERT') return `${qui} a ajouté ${n}`;
    if (j.action === 'DELETE') return `${qui} a supprimé ${n}`;
    if (j.avant?.statut_validation === 'a_valider' && j.apres?.statut_validation === 'valide') return `${qui} a validé ${n}`;
    if (j.avant?.actif && !j.apres?.actif) return `${qui} a arrêté ${n}`;
    if (!j.avant?.suspendu_du && j.apres?.suspendu_du) return `${qui} a suspendu ${n} du ${fmt(j.apres.suspendu_du)} ${j.apres.suspendu_au ? `au ${fmt(j.apres.suspendu_au)}` : "jusqu'à nouvel ordre"}${j.apres.motif_suspension ? ` (${j.apres.motif_suspension})` : ''}`;
    if (j.avant?.suspendu_du && !j.apres?.suspendu_du && j.apres?.actif) return `${qui} a levé la suspension de ${n}`;
    return `${qui} a modifié ${n} : ${differences(j.avant, j.apres) || 'détails'}`;
  }
  if (j.table_nom === 'patients') {
    if (j.action === 'INSERT') return `${qui} a créé la fiche`;
    if (j.action === 'DELETE') return `${qui} a supprimé la fiche`;
    return `${qui} a modifié la fiche : ${differences(j.avant, j.apres) || 'détails'}`;
  }
  if (j.table_nom === 'ordonnances') {
    const n = `l'ordonnance du ${fmt(r.date_prescription)}${r.prescripteur ? ` (${r.prescripteur})` : ''}`;
    if (j.action === 'INSERT') return `${qui} a ajouté ${n}`;
    if (j.action === 'DELETE') return `${qui} a supprimé ${n}`;
    if (j.apres?.envoyee_le && j.apres.envoyee_le !== j.avant?.envoyee_le) return `${qui} a envoyé ${n} à ${pharmacieById(j.apres.envoyee_a)?.nom || 'la pharmacie'}${j.apres.envoyee_via === 'sms' ? ' par SMS' : j.apres.envoyee_via === 'email' ? ' par e-mail' : ''}`;
    return `${qui} a modifié ${n} : ${differences(j.avant, j.apres) || 'détails'}`;
  }
  if (j.table_nom === 'courriers') {
    const n = `le courrier de sortie du ${fmt(r.date_courrier)}${r.etablissement ? ` (${r.etablissement})` : ''}`;
    if (j.action === 'INSERT') return `${qui} a ajouté ${n}`;
    if (j.action === 'DELETE') return `${qui} a supprimé ${n}`;
    return `${qui} a modifié ${n}`;
  }
  if (j.table_nom === 'preparations') return `${qui} a préparé le pilulier du ${fmt(r.semaine_du)}`;
  return `${qui} : ${j.action}`;
}

// ---------------------------------------------------------------------
// Vue : contenu du pilulier (aide à la préparation, sans suivi)
// ---------------------------------------------------------------------
function calculPilulier(p, debut, nb) {
  const dates = Array.from({ length: nb }, (_, i) => addDays(debut, i));
  const fin = dates[dates.length - 1];
  const toutes = lignesDe(p.id);
  const actives = toutes.filter((l) => l.actif);
  const dansPilulier = actives.filter((l) => !l.hors_pilulier && !l.gere_patient && totalJour(l) > 0);
  const concernees = dansPilulier.filter((l) => dates.some((d) => actifLe(l, d)));
  const nonConcernees = dansPilulier.filter((l) => !concernees.includes(l));
  const cases = {};
  for (const [k] of MOMENTS) {
    cases[k] = dates.map((d) => {
      const ls = concernees.filter((l) => actifLe(l, d) && Number(l[k]) > 0).map((l) => ({ l, qte: Number(l[k]) }));
      const cp = ls.filter((x) => compte(x.l));
      const n = cp.reduce((s, x) => s + pieces(x.qte), 0);
      const autres = ls.length - cp.length;
      return { n, demi: cp.some((x) => x.qte % 1 > 0), autres, cle: `${n}+${autres}`, ls };
    });
  }
  const moments = MOMENTS.map(([k, t]) => ({
    k, t, rangs: concernees.filter((l) => Number(l[k]) > 0).map((l) => ({ l, qte: Number(l[k]), jours: dates.map((d) => actifLe(l, d)) }))
  })).filter((m) => m.rangs.length);
  const totaux = concernees.map((l) => ({ l, total: dates.reduce((s, d) => s + (actifLe(l, d) ? totalJour(l) : 0), 0) }));
  const evenements = [];
  actives.forEach((l) => {
    if (l.date_fin && l.date_fin >= debut && l.date_fin < fin) evenements.push(`${nomLigne(l)} : dernière prise le ${fmtCourt(l.date_fin)}`);
    if (l.date_debut && l.date_debut > debut && l.date_debut <= fin) evenements.push(`${nomLigne(l)} : première prise le ${fmtCourt(l.date_debut)}`);
    if (l.suspendu_du && l.suspendu_du <= fin && (!l.suspendu_au || l.suspendu_au >= debut)) {
      const du = l.suspendu_du > debut ? `à partir du ${fmtCourt(l.suspendu_du)}` : '';
      const au = !l.suspendu_au ? "jusqu'à nouvel ordre" : l.suspendu_au < fin ? `jusqu'au ${fmtCourt(l.suspendu_au)} inclus, reprise le ${fmtCourt(addDays(l.suspendu_au, 1))}` : `jusqu'au ${fmt(l.suspendu_au)}`;
      evenements.push(`⏸ ${nomLigne(l)} suspendu ${[du, au].filter(Boolean).join(' ')} : ne pas mettre dans le pilulier ces jours-là${l.motif_suspension ? ` (${l.motif_suspension})` : ''}`);
    }
  });
  const limite = Date.now() - 14 * 86400e3;
  const recents = toutes.filter((l) => l.modifie_le && new Date(l.modifie_le).getTime() >= limite)
    .sort((a, b) => b.modifie_le.localeCompare(a.modifie_le));
  return {
    dates, fin, cases, moments, totaux, evenements, recents, nonConcernees,
    siBesoin: actives.filter((l) => l.si_besoin && !l.gere_patient && !suspensionEnCours(l)),
    hors: actives.filter((l) => l.hors_pilulier && !l.si_besoin && !l.gere_patient && !suspensionEnCours(l)),
    patient: actives.filter((l) => l.gere_patient && !suspensionEnCours(l))
  };
}

function valeurFrequente(vals) {
  const n = new Map();
  vals.forEach((v) => n.set(v, (n.get(v) || 0) + 1));
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

function grillePilulier(c) {
  const blocs = [];
  for (let s = 0; s < c.dates.length; s += 7) {
    const idx = c.dates.slice(s, s + 7).map((_, i) => s + i);
    blocs.push(`<table class="grille">
      <thead><tr><th></th>${idx.map((i) => `<th><span>${JC[isoDay(c.dates[i])]}</span>${parse(c.dates[i]).getDate()}</th>`).join('')}</tr></thead>
      <tbody>${MOMENTS.map(([k, t]) => {
        const freq = valeurFrequente(c.cases[k].map((x) => x.cle));
        return `<tr class="m-${k}"><th>${t}</th>${idx.map((i) => {
          const x = c.cases[k][i];
          return `<td class="${x.n || x.autres ? '' : 'vide'} ${x.cle !== freq ? 'diff' : ''}">${x.n || '–'}${x.demi ? '<sup>½</sup>' : ''}${x.autres ? '<sub>+</sub>' : ''}</td>`;
        }).join('')}</tr>`;
      }).join('')}</tbody></table>`);
  }
  return blocs.join('');
}

function compositionCase(x) {
  const parUnite = new Map();
  x.ls.forEach(({ l, qte }) => { const u = UNITES[l.forme] || l.forme || 'unité'; parUnite.set(u, (parUnite.get(u) || 0) + pieces(qte)); });
  return [...parUnite.entries()].map(([u, n]) => `${n} ${u === 'sachet' && n > 1 ? 'sachets' : u}`).join(' + ');
}

function vuePreparation(id) {
  const p = patientById(id);
  if (!p) return vueFiche(id);
  if (!S.prep[id]) S.prep[id] = { debut: today(), nb: 7 };
  const st = S.prep[id];
  const c = calculPilulier(p, st.debut, st.nb);
  const ech = ordonnancesARenouveler(Math.max(0, ecart(today(), c.fin))).filter((x) => x.p.id === id);
  const recentsIds = new Set(c.recents.map((l) => l.id));

  const alertes = [];
  if (p.statut !== 'actif') alertes.push(`<div class="bandeau rouge">Patient ${STATUTS[p.statut].toLowerCase()}${p.statut_depuis ? ` depuis le ${fmt(p.statut_depuis)}` : ''} : vérifier avant de préparer.</div>`);
  c.recents.forEach((l) => alertes.push(`<div class="bandeau bleu">Changement du ${fmt(localDate(l.modifie_le))} : <b>${esc(nomLigne(l))}</b> ${verbeLigne(l)}${l.actif && verbeLigne(l) !== 'suspendu' ? ` (${MOMENTS.map(([k]) => q(l[k])).join(' · ')})` : ''}</div>`));
  ech.forEach(({ o }) => { const e = echeanceTexte(o.date_fin); alertes.push(`<div class="bandeau ${e.c}">Ordonnance ${esc(o.prescripteur || '')} ${e.t} (fin le ${fmt(o.date_fin)}).</div>`); });
  if (p.allergies) alertes.push(`<div class="bandeau rouge">Allergies : ${esc(p.allergies)}</div>`);
  if (p.consignes) alertes.push(`<div class="bandeau bleu">${esc(p.consignes)}</div>`);
  c.evenements.forEach((e) => alertes.push(`<div class="bandeau bleu">${esc(e)}</div>`));

  const resumeMoment = (k) => {
    const cs = c.cases[k];
    const freq = valeurFrequente(cs.map((x) => x.cle));
    const type = cs.find((x) => x.cle === freq);
    const autres = cs.map((x, i) => ({ x, d: c.dates[i] })).filter(({ x }) => x.cle !== freq);
    return `Chaque case : ${compositionCase(type) || 'vide'}${autres.length ? ` · sauf ${autres.map(({ x, d }) => `${fmtCourt(d)} : ${compositionCase(x) || 'vide'}`).join(', ')}` : ''}`;
  };

  const corps = `
    <section class="carte">
      <h2>${esc(nomPatient(p))}</h2>
      <div class="deux champs-prep no-print">
        <label>Premier jour<input type="date" id="prep-debut" value="${st.debut}"></label>
        <label>Durée<select id="prep-nb">${[7, 14, 28].map((n) => `<option value="${n}" ${n === st.nb ? 'selected' : ''}>${n} jours</option>`).join('')}</select></label>
      </div>
      <p class="sous">Du ${fmtCourt(st.debut)} au ${fmtCourt(c.fin)}${p.allergies ? '' : ''}</p>
    </section>
    ${alertes.join('')}

    <section class="carte">
      <div class="titre-section"><h2>Contenu des cases</h2><button class="btn petit no-print" data-action="imprimer">Imprimer</button></div>
      ${c.totaux.length ? grillePilulier(c) : '<p class="vide">Rien à mettre dans le pilulier sur cette période.</p>'}
      <p class="aide">Chaque chiffre = nombre de comprimés et gélules à trouver dans la case. ½ = la case contient un demi-comprimé. + = s'y ajoute un sachet, une ampoule… (non compté, voir le détail ci-dessous). Case colorée = différente des autres jours.</p>
    </section>

    ${c.moments.map((m) => `
      <section class="carte moment m-${m.k}">
        <h2><i class="pastille-moment"></i>${m.t}</h2>
        <p class="resume">${esc(resumeMoment(m.k))}</p>
        ${m.rangs.map((r) => `<div class="rang">
          <span class="qte">${q(r.qte)}</span>
          <div><b>${esc(nomLigne(r.l))}</b> <span class="sous">${esc(r.l.forme || '')}</span>
            ${moleculeDe(r.l) ? `<div class="molecule">${esc(moleculeDe(r.l))}</div>` : ''}
            ${r.jours.every(Boolean) ? '' : `<div class="sous">uniquement : ${r.jours.map((a, i) => (a ? fmtCourt(c.dates[i]) : '')).filter(Boolean).join(', ')}</div>`}
            ${r.l.consignes ? `<small>${esc(r.l.consignes)}</small>` : ''}
            <div class="badges gauche">${recentsIds.has(r.l.id) ? badge(`changé le ${fmt(localDate(r.l.modifie_le)).slice(0, 5)}`, 'bleu') : ''}</div>
          </div>
        </div>`).join('')}
      </section>`).join('')}

    ${c.totaux.length ? `<section class="carte">
      <h2>À sortir des boîtes (${st.nb} jours)</h2>
      <ul class="totaux">${c.totaux.map(({ l, total }) => `<li><span>${esc(nomLigne(l))}${moleculeDe(l) ? ` <small class="molecule">${esc(moleculeDe(l))}</small>` : ''}</span><b>${q(total)} ${esc(unite(l, total))}</b></li>`).join('')}</ul>
    </section>` : ''}

    ${c.siBesoin.length || c.hors.length || c.nonConcernees.length ? `<section class="carte">
      <h2>Hors pilulier</h2>
      ${c.siBesoin.map((l) => `<p class="info"><b>${esc(nomLigne(l))}</b> si besoin : ${esc(l.si_besoin)}</p>`).join('')}
      ${c.hors.map((l) => `<p class="info"><b>${esc(nomLigne(l))}</b> géré à part${totalJour(l) ? ` (${MOMENTS.filter(([k]) => Number(l[k])).map(([k, t]) => `${t.toLowerCase()} ${q(l[k])}`).join(', ')})` : ''}</p>`).join('')}
      ${c.nonConcernees.map((l) => `<p class="info sous"><b>${esc(nomLigne(l))}</b> : ${suspensionVisible(l) ? esc(texteSuspension(l)) : `pas de prise sur cette période (${esc(joursTexte(l))})`}</p>`).join('')}
    </section>` : ''}
    ${c.patient.length ? `<section class="carte">
      <h2>Géré par le patient</h2>
      ${c.patient.map((l) => `<p class="info"><b>${esc(nomLigne(l))}</b>${posoClaire(l) ? ` · ${esc(posoClaire(l))}` : ''}</p>`).join('')}
    </section>` : ''}`;
  return { titre: 'Pilulier', retour: `#/patient/${id}`, corps, nav: false, classe: 'page-pilulier', actions: iconeOrdo(id) };
}

// ---------------------------------------------------------------------
// Vue : plan de prise imprimable
// ---------------------------------------------------------------------
// Total des prises par moment (en nombre de comprimés à sortir, ½ = 1), regroupé par jours identiques
function totauxPlan(ls) {
  const comptees = ls.filter((l) => !l.hors_pilulier && !l.gere_patient && totalJour(l) > 0 && compte(l) && !mensuel(l));
  if (!comptees.length) return [];
  const groupes = new Map();
  for (let d = 1; d <= 7; d++) {
    const cases = MOMENTS.map(([k]) => {
      const qs = comptees.filter((l) => (l.jours || []).includes(d) && Number(l[k]) > 0).map((l) => Number(l[k]));
      return { n: qs.reduce((t, x) => t + pieces(x), 0), coupes: qs.filter((x) => x % 1 > 0).map((x) => FRAC[+(x % 1).toFixed(2)] || q(x % 1)) };
    });
    const cle = JSON.stringify(cases);
    if (!groupes.has(cle)) groupes.set(cle, { cases, jours: [] });
    groupes.get(cle).jours.push(d);
  }
  const liste = [...groupes.values()].filter((g) => g.cases.some((x) => x.n));
  const plusGrand = liste.reduce((m, g) => (!m || g.jours.length > m.jours.length ? g : m), null);
  return liste.map((g) => ({
    ...g,
    libelle: g.jours.length === 7 ? 'Total' : g === plusGrand && liste.length > 1 && g.jours.length >= 4 ? 'Total les autres jours' : `Total ${g.jours.map((j) => JABR[j]).join(' ')}`
  }));
}
const totalParJour = (g) => `${g.cases.reduce((t, x) => t + x.n, 0)} par jour`;

// Données du plan de prise, communes à l'écran et au PDF
function donneesPlan(id) {
  const p = patientById(id);
  const actives = lignesDe(id).filter((l) => l.actif).sort((a, b) => ordreLigne(a) - ordreLigne(b));
  const suspendues = actives.filter(suspensionEnCours);
  const ls = actives.filter((l) => !l.gere_patient && !suspensionEnCours(l));
  const parPatient = actives.filter((l) => l.gere_patient && !suspensionEnCours(l));
  const totaux = totauxPlan(ls);
  const remarques = (l) => [!quotidien(l) ? joursTexte(l) : '', l.si_besoin ? `Si besoin : ${l.si_besoin}` : '', l.consignes || '',
    l.date_fin ? `Jusqu'au ${fmt(l.date_fin)}` : '', l.hors_pilulier ? 'Hors pilulier' : '', suspensionAVenir(l) ? texteSuspension(l) : ''].filter(Boolean);
  const noteTotaux = totaux.length ? `Total = nombre de comprimés et gélules à prendre à ce moment${totaux.some((g) => g.cases.some((x) => x.coupes.length)) ? ' (un comprimé coupé compte pour 1)' : ''}. Les sachets, ampoules et autres formes ne sont pas comptés.${ls.some((l) => mensuel(l) && !l.hors_pilulier && totalJour(l) > 0 && compte(l)) ? ' Les prises 1 fois par mois ne sont pas comptées : voir les remarques.' : ''}` : '';
  return { p, ls, parPatient, suspendues, totaux, remarques, noteTotaux, auteur: S.moi.nom, edite: today() };
}

const SEPARATION_PLAN = 'Hors pilulier : sachets, injections, gouttes, si besoin…';
function vuePlan(id) {
  const p = patientById(id);
  if (!p) return vueFiche(id);
  prechargerPdf();
  const { ls, parPatient, suspendues, totaux, remarques, noteTotaux } = donneesPlan(id);
  const corps = `
    <div class="plan-outils"><button class="btn primaire" data-action="pdf-plan" data-id="${id}">Envoyer ou enregistrer le PDF</button></div>
    <article class="plan">
      <header>
        <div><h2>Plan de prise</h2><p>${esc(CONFIG.CABINET)}</p></div>
        <div class="plan-patient"><b>${esc(nomPatient(p))}</b><br>${p.date_naissance ? `Né(e) le ${fmt(p.date_naissance)}` : ''}<br>Édité le ${fmt(today())}</div>
      </header>
      ${p.allergies ? `<p class="plan-alerte">Allergies : ${esc(p.allergies)}</p>` : ''}
      <table>
        <colgroup><col class="col-med">${MOMENTS.map(() => '<col class="col-moment">').join('')}<col class="col-rem"></colgroup>
        <thead><tr><th>Médicament</th>${MOMENTS.map(([k, t]) => `<th class="m-${k}"><span class="long">${t}</span><span class="court">${{ Matin: 'Mat.', Midi: 'Midi', Soir: 'Soir', Nuit: 'Nuit' }[t]}</span></th>`).join('')}<th>Remarques</th></tr></thead>
        <tbody>${ls.map((l, i) => `${!dansPilulier(l) && (i === 0 || dansPilulier(ls[i - 1])) ? `<tr class="plan-separation"><th colspan="6">${SEPARATION_PLAN}</th></tr>` : ''}<tr class="${dansPilulier(l) ? '' : 'hors'}">
          <td><b>${esc(l.medicament)}</b> ${esc(l.dosage || '')}<br><small>${moleculeDe(l) ? `<i>${esc(moleculeDe(l))}</i> · ` : ''}${esc(l.forme || '')}</small></td>
          ${MOMENTS.map(([k]) => `<td class="c m-${k}">${Number(l[k]) ? q(l[k]) : ''}</td>`).join('')}
          <td><small>${remarques(l).map(esc).join('<br>')}</small></td>
        </tr>`).join('')}</tbody>
        ${totaux.length ? `<tfoot>${totaux.map((g) => `<tr class="plan-total">
          <th>${esc(g.libelle)}</th>
          ${g.cases.map((x) => `<td class="c">${x.n || '–'}${x.coupes.length ? `<small class="coupe">dont ${x.coupes.join(' + ')}</small>` : ''}</td>`).join('')}
          <td><small>${totalParJour(g)}</small></td>
        </tr>`).join('')}</tfoot>` : ''}
      </table>
      ${noteTotaux ? `<p class="plan-note">${esc(noteTotaux)}</p>` : ''}
      ${suspendues.length ? `<div class="pense-bete suspendus">
        <h3>Traitements suspendus : ne pas prendre</h3>
        <ul>${suspendues.map((l) => `<li><b>${esc(l.medicament)}</b> ${esc(l.dosage || '')} : ${esc(texteSuspension(l).replace(/^Suspendu /, ''))}</li>`).join('')}</ul>
      </div>` : ''}
      ${parPatient.length ? `<div class="pense-bete">
        <h3>Pense-bête : traitements gérés par le patient</h3>
        <p class="plan-note">Ne sont pas dans le pilulier ni dans les totaux.</p>
        <ul>${parPatient.map((l) => `<li><b>${esc(l.medicament)}</b> ${esc(l.dosage || '')}${l.forme ? ` <small>(${esc(l.forme)})</small>` : ''}${posoClaire(l) ? ` : ${esc(posoClaire(l))}` : ''}${l.consignes ? ` · ${esc(l.consignes)}` : ''}</li>`).join('')}</ul>
      </div>` : ''}
      ${p.consignes ? `<p><b>Consignes :</b> ${esc(p.consignes)}</p>` : ''}
      <footer>Document établi par ${esc(S.moi.nom)} à partir des ordonnances en cours. En cas de doute, contacter le cabinet infirmier.</footer>
    </article>`;
  return { titre: 'Plan de prise', retour: `#/patient/${id}`, corps, nav: false, classe: 'page-plan', actions: iconeOrdo(id) };
}

// ---------------------------------------------------------------------
// PDF du plan de prise
// window.print() ne fait rien dans l'appli installée sur l'écran d'accueil de l'iPhone :
// on fabrique un vrai fichier PDF, puis on ouvre la feuille de partage (Mail, Messages,
// Enregistrer dans Fichiers, Imprimer…). Sur ordinateur : téléchargement.
// ---------------------------------------------------------------------
const JSPDF = ['/js/vendor/jspdf/jspdf.umd.min.js', '/js/vendor/jspdf/jspdf.plugin.autotable.min.js'];
let chargementPdf = null;
function prechargerPdf() {
  if (chargementPdf) return chargementPdf;
  const charger = (src) => new Promise((ok, ko) => {
    const sc = document.createElement('script');
    sc.src = src; sc.onload = ok;
    sc.onerror = () => ko(new Error('Module PDF introuvable : vérifie la connexion'));
    document.head.appendChild(sc);
  });
  chargementPdf = charger(JSPDF[0]).then(() => charger(JSPDF[1]))
    .then(() => { if (!window.jspdf.jsPDF.API.autoTable) window.applyPlugin?.(window.jspdf.jsPDF); }).catch((e) => { chargementPdf = null; throw e; });
  return chargementPdf;
}
// Les polices standard du PDF ne connaissent que l'alphabet latin (accents, ½ ¼ ¾ compris)
// µ ne s'affiche pas avec la police du PDF : « 50 µg » devient « 50 microg »
const txtPdf = (t) => String(t ?? '').replace(/[µμ]/g, 'micro').replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[⅓⅔]/g, (c) => (c === '⅓' ? '1/3' : '2/3'))
  .replace(/[^\n\x20-\x7E -ÿ€–—…•œŒŠšŽžŸ]/g, '');

function fabriquerPdfPlan(id) {
  const d = donneesPlan(id);
  const { p } = d;
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const L = 210, M = 14;
  const ACCENT = [38, 99, 140], ROUGE = [180, 35, 35], GRIS = [95, 95, 95];
  let y = 18;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...ACCENT);
  doc.text('Plan de prise', M, y);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GRIS);
  doc.text(txtPdf(CONFIG.CABINET), M, y + 6);
  doc.setTextColor(0); doc.setFont('helvetica', 'bold'); doc.setFontSize(12);
  doc.text(txtPdf(nomPatient(p)), L - M, y, { align: 'right' });
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  doc.text([p.date_naissance ? `Né(e) le ${fmt(p.date_naissance)}` : '', `Édité le ${fmt(d.edite)}`].filter(Boolean).map(txtPdf), L - M, y + 5.5, { align: 'right' });
  y += 14;
  doc.setDrawColor(...ACCENT); doc.setLineWidth(0.6); doc.line(M, y, L - M, y);
  y += 6;
  const paragraphe = (texte, { couleur = [0, 0, 0], gras = false, taille = 10 } = {}) => {
    doc.setFont('helvetica', gras ? 'bold' : 'normal'); doc.setFontSize(taille); doc.setTextColor(...couleur);
    const lignes = doc.splitTextToSize(txtPdf(texte), L - 2 * M);
    if (y + lignes.length * taille * 0.42 > 285) { doc.addPage(); y = 18; }
    doc.text(lignes, M, y);
    y += lignes.length * taille * 0.42 + 2;
  };
  if (p.allergies) paragraphe(`Allergies : ${p.allergies}`, { couleur: ROUGE, gras: true });

  const sousTitre = (l) => [moleculeDe(l), l.forme].filter(Boolean).join(' · ');
  // Nom en gras ; la ligne vide réserve la place de la molécule et de la forme, écrites en petit gris ensuite
  // Index de la première ligne hors pilulier : une ligne de séparation est insérée juste avant
  const coupure = d.ls.findIndex((l) => !dansPilulier(l));
  const lignesPdf = d.ls.map((l) => [
    txtPdf(`${l.medicament}${l.dosage ? ' ' + l.dosage : ''}${sousTitre(l) ? '\n ' : ''}`),
    ...MOMENTS.map(([k]) => (Number(l[k]) ? q(l[k]) : '')),
    txtPdf(d.remarques(l).join('\n'))
  ]);
  const corps = coupure < 0 ? lignesPdf
    : [...lignesPdf.slice(0, coupure), [{ content: txtPdf(SEPARATION_PLAN), colSpan: 6 }], ...lignesPdf.slice(coupure)];
  // Ligne du tableau PDF → médicament (null pour la ligne de séparation)
  const ligneDe = (r) => (coupure < 0 || r < coupure ? d.ls[r] : r === coupure ? null : d.ls[r - 1]);
  const pied = d.totaux.map((g) => [txtPdf(g.libelle), ...g.cases.map((x) => `${x.n || '–'}${x.coupes.length ? `\ndont ${x.coupes.join(' + ')}` : ''}`), totalParJour(g)]);
  doc.autoTable({
    startY: y, margin: { left: M, right: M },
    head: [['Médicament', 'Matin', 'Midi', 'Soir', 'Nuit', 'Remarques']],
    body: corps.length ? corps : [[{ content: 'Aucun médicament dans le pilulier.', colSpan: 6 }]],
    foot: pied.length ? pied : undefined, showFoot: 'lastPage',
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 2, valign: 'middle', lineColor: [210, 210, 210], lineWidth: 0.2, textColor: 20 },
    headStyles: { fillColor: ACCENT, textColor: 255, fontStyle: 'bold', halign: 'center' },
    footStyles: { fillColor: [232, 240, 246], textColor: 20, fontStyle: 'bold', halign: 'center' },
    columnStyles: { 0: { cellWidth: 62, halign: 'left' }, 1: { cellWidth: 16, halign: 'center', fontSize: 12, fontStyle: 'bold' }, 2: { cellWidth: 16, halign: 'center', fontSize: 12, fontStyle: 'bold' },
      3: { cellWidth: 16, halign: 'center', fontSize: 12, fontStyle: 'bold' }, 4: { cellWidth: 16, halign: 'center', fontSize: 12, fontStyle: 'bold' }, 5: { halign: 'left', fontSize: 8.5 } },
    didParseCell: (h) => {
      if (h.section === 'head' && (h.column.index === 0 || h.column.index === 5)) h.cell.styles.halign = 'left';
      // Une couleur par moment, comme dans l'appli : matin jaune, midi bleu, soir vert, nuit violet
      const MOMENT_PDF = [null, [[255, 222, 160], [120, 76, 0]], [[196, 232, 249], [22, 92, 128]], [[193, 236, 215], [22, 98, 66]], [[221, 213, 255], [76, 58, 160]]];
      if (h.section === 'head' && MOMENT_PDF[h.column.index]) { h.cell.styles.fillColor = MOMENT_PDF[h.column.index][0]; h.cell.styles.textColor = MOMENT_PDF[h.column.index][1]; }
      if (h.section === 'body' && MOMENT_PDF[h.column.index] && ligneDe(h.row.index)) h.cell.styles.textColor = MOMENT_PDF[h.column.index][1];
      if (h.section === 'body' && d.ls.length && !ligneDe(h.row.index)) {
        Object.assign(h.cell.styles, { fillColor: [240, 240, 240], textColor: GRIS, fontStyle: 'bold', fontSize: 8.5, halign: 'left' });
        return;
      }
      if (h.section === 'body' && h.column.index === 0 && d.ls.length) h.cell.styles.fontStyle = 'bold';
      if (h.section === 'foot' && h.column.index === 0) h.cell.styles.halign = 'left';
      if (h.section === 'foot' && h.column.index === 5) { h.cell.styles.fontStyle = 'normal'; h.cell.styles.fontSize = 8.5; }
    },
    didDrawCell: (h) => {
      if (h.section !== 'body' || h.column.index !== 0 || !d.ls.length) return;
      const l = ligneDe(h.row.index);
      if (!l) return;
      const st = sousTitre(l);
      if (!st) return;
      doc.setFont('helvetica', 'italic'); doc.setFontSize(8); doc.setTextColor(...GRIS);
      const t = doc.splitTextToSize(txtPdf(st), h.cell.width - 4)[0];
      doc.text(t, h.cell.x + 2, h.cell.y + h.cell.height - 2.4);
      doc.setTextColor(20);
    }
  });
  y = doc.lastAutoTable.finalY + 5;
  if (d.noteTotaux) paragraphe(d.noteTotaux, { couleur: GRIS, taille: 8.5 });
  if (d.suspendues.length) {
    y += 2; paragraphe('Traitements suspendus : ne pas prendre', { gras: true, couleur: ROUGE, taille: 11 });
    d.suspendues.forEach((l) => paragraphe(`• ${nomLigne(l)} : ${texteSuspension(l).replace(/^Suspendu /, '')}`, { taille: 9.5 }));
  }
  if (d.parPatient.length) {
    y += 2; paragraphe('Pense-bête : traitements gérés par le patient', { gras: true, couleur: ACCENT, taille: 11 });
    paragraphe('Ne sont pas dans le pilulier ni dans les totaux.', { couleur: GRIS, taille: 8.5 });
    d.parPatient.forEach((l) => paragraphe(`• ${nomLigne(l)}${l.forme ? ` (${l.forme})` : ''}${posoClaire(l) ? ` : ${posoClaire(l)}` : ''}${l.consignes ? ` · ${l.consignes}` : ''}`, { taille: 9.5 }));
  }
  if (p.consignes) { y += 2; paragraphe(`Consignes : ${p.consignes}`, { taille: 10 }); }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(...GRIS);
    doc.text(txtPdf(`Document établi par ${d.auteur} à partir des ordonnances en cours. En cas de doute, contacter le cabinet infirmier.`), M, 290);
    if (n > 1) doc.text(`${i}/${n}`, L - M, 290, { align: 'right' });
  }
  const nom = `Plan de prise ${nomPatient(p)} ${d.edite}.pdf`.replace(/[\\/:*?"<>|]/g, '');
  return new File([doc.output('blob')], nom, { type: 'application/pdf' });
}

async function partagerFichier(file) {
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: file.name.replace(/\.pdf$/, '') }); return true; }
    catch (e) { if (e.name === 'AbortError') return true; if (e.name !== 'NotAllowedError') throw e; return false; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

async function envoyerPdfPlan(id) {
  if (!window.jspdf?.jsPDF?.API?.autoTable) { toast('Préparation du PDF…', 'info'); await prechargerPdf(); }
  const file = fabriquerPdfPlan(id);
  if (await partagerFichier(file)) return;
  // L'iPhone refuse parfois la feuille de partage si le geste est trop ancien : on redemande un toucher
  S.pdfPret = file;
  ouvrirSheet('PDF prêt', `<p class="aide">${esc(file.name)}</p><button class="btn primaire large" data-action="partager-pdf-pret">Envoyer ou enregistrer</button>`);
}

// ---------------------------------------------------------------------
// Vue : réglages
// ---------------------------------------------------------------------
function vueReglages() {
  const membres = [...S.membres.entries()];
  const corps = `
    <section class="carte">
      <h2>Mon compte</h2>
      <form data-form="mon-nom" class="en-ligne">
        <label>Nom affiché<input name="nom" value="${esc(S.moi.nom)}" required maxlength="60"></label>
        <button class="btn" type="submit">Enregistrer</button>
      </form>
      <p class="sous">${esc(S.user.email)}</p>
    </section>

    <section class="carte" id="notifications">
      <h2>Notifications</h2>
      <p class="aide">Sur ce téléphone : une notification quand un collègue envoie une ordonnance à la pharmacie, et chaque matin à 7h la liste des ordonnances échues ou qui se terminent dans les 7 jours.</p>
      <div id="etat-notif"><p class="sous">Vérification…</p></div>
    </section>

    <section class="carte">
      <h2>Confort</h2>
      ${hapticDisponible() ? `<label class="interrupteur ligne-reglage"><span>Vibrations au toucher<small class="sous">Un léger retour quand on appuie, une double vibration quand c'est enregistré, une triple en cas d'erreur.</small></span>
        <input type="checkbox" switch data-reglage="haptique" ${hapticActif() ? 'checked' : ''}></label>`
        : ''}
      <label class="interrupteur ligne-reglage"><span>Animations<small class="sous">Transitions entre les pages et écran d'ouverture animé. Coupées d'office si l'iPhone est réglé sur « Réduire les animations ».</small></span>
        <input type="checkbox" switch data-reglage="animations" ${animationsVoulues() ? 'checked' : ''}></label>
    </section>

    <section class="carte">
      <h2>Verrou Face ID</h2>
      <p class="aide">Demande Face ID à l'ouverture de l'appli et après 3 minutes en arrière-plan. Ce réglage est propre à cet appareil.</p>
      ${api.demo ? '<p class="sous">Indisponible en mode démo.</p>' : verrouActif()
        ? '<button class="btn" data-action="verrou-off">Désactiver le verrou</button>'
        : '<button class="btn primaire" data-action="verrou-on">Activer le verrou Face ID</button>'}
    </section>

    <section class="carte">
      <h2>Membres du cabinet (${membres.length})</h2>
      ${membres.map(([idm, nom]) => `<div class="ligne-liste statique"><div>${esc(nom)}${idm === S.user.id ? ' <span class="sous">(moi)</span>' : ''}</div></div>`).join('')}
      <form data-form="code" class="en-ligne">
        <label>Nouveau code du cabinet<input name="code" type="text" minlength="8" autocomplete="off" placeholder="8 caractères minimum" required></label>
        <button class="btn" type="submit">Changer</button>
      </form>
      <p class="aide">Le code sert uniquement à rejoindre le cabinet lors de la création d'un compte.</p>
    </section>

    <section class="carte">
      <div class="titre-section"><h2>Pharmacies (${S.pharmacies.length})</h2><button class="btn petit primaire" data-action="nouvelle-pharmacie">＋ Ajouter</button></div>
      ${S.pharmacies.map((x) => `<button class="ligne-liste bouton-liste" data-action="editer-pharmacie" data-id="${x.id}">
        <div><strong>${esc(x.nom)}</strong>${x.actif ? '' : ' <span class="sous">(masquée)</span>'}
        <div class="sous">${x.email ? esc(x.email) : '<span class="txt-orange">e-mail à renseigner</span>'}${x.sms ? ` · SMS ${esc(x.sms)}` : ''}${x.telephone ? ` · ${esc(x.telephone)}` : ''}</div></div>
        <span class="chevron">›</span></button>`).join('')}
    </section>

    <section class="carte" id="sauvegarde">
      <h2>Sauvegarde</h2>
      <p class="${nasEnRetard() ? 'txt-orange' : nasInstalle() ? 'txt-vert' : 'sous'}">${nasEnRetard() ? '⚠ ' : nasInstalle() ? '✓ ' : ''}${esc(texteNas())}</p>
      ${nasInstalle() ? '<p class="aide">Chaque nuit, le NAS copie la base, les comptes et tous les scans (jamais effacés), puis une copie chiffrée part sur Dropbox.</p>' : ''}
      <p class="${sauvegardeEnRetard() ? 'txt-orange' : 'sous'}">${texteSauvegarde().replace('Dernière sauvegarde', 'Dernier fichier ZIP').replace('Aucune sauvegarde complète', 'Aucun fichier ZIP')}</p>
      <button class="btn ${nasInstalle() ? '' : 'primaire '}large" data-action="sauvegarder">Sauvegarde complète (données + scans)</button>
      <p class="aide">Un fichier ZIP lisible sans l'appli : toutes les fiches, les traitements (tableau Excel), l'historique et les scans rangés par patient. ${nasInstalle() ? "Utile pour une copie ponctuelle, par exemple avant un changement important." : "Tant que la sauvegarde automatique n'est pas installée, c'est la seule copie de secours : une fois par semaine."}</p>
    </section>

    <section class="carte">
      <h2>Installer sur l'iPhone</h2>
      <p class="aide">Dans Safari : bouton Partager, puis « Sur l'écran d'accueil ». L'appli s'ouvre ensuite en plein écran comme une vraie appli.</p>
    </section>

    <button class="btn danger large" data-action="deconnexion">Se déconnecter</button>`;
  return { titre: 'Réglages', corps, onglet: 'reglages' };
}

// ---------------------------------------------------------------------
// Écrans de connexion
// ---------------------------------------------------------------------
function ecranAuth(contenu) {
  document.body.classList.add('fond-indigo');
  app.innerHTML = `<div class="auth-decor" aria-hidden="true"><i class="a"></i><i class="b"></i></div><div class="auth">
    <img class="logo" src="/icons/icon-192.png" alt="">
    <h1>Cabinet</h1>
    <p class="sous">${esc(CONFIG.CABINET)}</p>
    ${S.authMessage ? `<div class="bandeau bleu">${esc(S.authMessage)}</div>` : ''}
    ${contenu}
  </div>`;
}

function renderAuth() {
  const demo = `<div class="separateur"><span>ou</span></div>
    <button class="btn large" data-action="demo">Essayer avec des patients fictifs</button>`;
  if (!S.configure) {
    return ecranAuth(`<div class="bandeau orange">La base du cabinet n'est pas encore branchée. Seul le mode démo est disponible.</div>${demo}`);
  }
  if (S.authMode === 'inscription') {
    return ecranAuth(`<form data-form="inscription" class="carte">
      <h2>Créer mon compte</h2>
      <label>Prénom et nom<input name="nom" required maxlength="60" autocomplete="name"></label>
      <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
      <label>Mot de passe<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
      <button class="btn primaire large" type="submit">Créer mon compte</button>
      <button class="lien" type="button" data-action="auth-mode" data-mode="connexion">J'ai déjà un compte</button>
    </form>`);
  }
  if (S.authMode === 'oubli') {
    return ecranAuth(`<form data-form="oubli" class="carte">
      <h2>Mot de passe oublié</h2>
      <p class="aide">Si aucun e-mail n'arrive d'ici quelques minutes, demande à Arnaud de réinitialiser ton mot de passe.</p>
      <label>E-mail<input name="email" type="email" required autocomplete="email"></label>
      <button class="btn primaire large" type="submit">Recevoir un lien</button>
      <button class="lien" type="button" data-action="auth-mode" data-mode="connexion">Retour</button>
    </form>`);
  }
  return ecranAuth(`<form data-form="connexion" class="carte">
    <label>E-mail<input name="email" type="email" required autocomplete="username"></label>
    <label>Mot de passe<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn primaire large" type="submit">Se connecter</button>
    <div class="liens">
      <button class="lien" type="button" data-action="auth-mode" data-mode="inscription">Créer mon compte</button>
      <button class="lien" type="button" data-action="auth-mode" data-mode="oubli">Mot de passe oublié</button>
    </div>
  </form>${demo}`);
}

function renderRejoindre() {
  ecranAuth(`<form data-form="rejoindre" class="carte">
    <h2>Rejoindre le cabinet</h2>
    <p class="aide">Dernière étape : saisis le code du cabinet que t'a donné un associé.</p>
    <label>Prénom et nom<input name="nom" required maxlength="60" value="${esc(localStorage.getItem('piluliers-nom') || '')}"></label>
    <label>Code du cabinet<input name="code" required autocomplete="off" autocapitalize="off"></label>
    <button class="btn primaire large" type="submit">Rejoindre</button>
    <button class="lien" type="button" data-action="deconnexion">Se déconnecter</button>
  </form>`);
}

function renderNouveauMdp() {
  ecranAuth(`<form data-form="nouveau-mdp" class="carte">
    <h2>Nouveau mot de passe</h2>
    <label>Mot de passe<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
    <button class="btn primaire large" type="submit">Enregistrer</button>
  </form>`);
}

// Verrou : affiché dans l'écran d'ouverture (une seule page), Face ID lancé tout seul
function renderVerrou() {
  app.innerHTML = '';
  montrerVerrou((S.moi?.nom || '').split(' ')[0]);
  if (!S.essaiAuto) { S.essaiAuto = true; tenterDeverrouillage(true); }
}
async function tenterDeverrouillage(auto = false) {
  if (S.deverrouEnCours) return;
  S.deverrouEnCours = true;
  etatVerrou(true);
  try {
    await deverrouiller();
    S.verrouille = false;
    if (S.pret) render(); // sinon l'appli s'affichera dès la fin du chargement
  } catch {
    etatVerrou(false);
    if (!auto) toast('Face ID non reconnu ou annulé', 'err');
  } finally { S.deverrouEnCours = false; }
}

// ---------------------------------------------------------------------
// Codes d'accès : boîtes à clés, portails, matériel. Masqués, un toucher les montre 20 secondes.
// Jamais d'adresse à côté du code ; ni dans l'historique, ni dans le fichier ZIP.
// ---------------------------------------------------------------------
const TYPES_CODE = { boite: 'Boîtes à clés', portail: 'Portails et immeubles', materiel: 'Matériel' };
const TYPE_CODE_UN = { boite: 'Boîte à clés', portail: 'Portail', materiel: 'Matériel' };
let codeVu = null, minuteurCode;
const texteCodeAcces = (c) => (codeVu === c.id ? c.code : '••••');
const puceCode = (c) => `<span class="code-acces ${codeVu === c.id ? 'vu' : ''}" data-code="${c.id}">${esc(texteCodeAcces(c))}</span>`;
const codesDe = (pid) => (S.codes || []).filter((c) => (c.patient_ids || []).includes(pid));
function montrerCode(id) {
  clearTimeout(minuteurCode);
  codeVu = codeVu === id ? null : id;
  if (codeVu) minuteurCode = setTimeout(() => { codeVu = null; peindreCodes(); }, 20000);
  peindreCodes();
}
function peindreCodes() {
  $$('[data-code]').forEach((el) => {
    const c = (S.codes || []).find((x) => x.id === el.dataset.code);
    if (!c) return;
    el.textContent = texteCodeAcces(c);
    el.classList.toggle('vu', codeVu === c.id);
  });
}
// Patient arrêté, supprimé ou retiré de la tournée : le code n'a plus de raison d'être gardé
function codeInutile(c) {
  const ids = c.patient_ids || [];
  if (ids.length) return ids.every((id) => { const p = patientById(id); return !p || p.statut === 'arrete'; });
  const cle = normaliser(c.libelle);
  return c.type === 'boite' && (S.tournee || []).some((t) => !t.actif && normaliser(nomTournee(t)) === cle);
}
function listeCodesHtml() {
  const r = normaliser(S.rechercheCodes || '').trim();
  const cs = (S.codes || []).filter((c) => !r || normaliser(c.libelle).includes(r));
  if (!cs.length) return `<section class="carte"><p class="vide">${S.codes?.length ? 'Aucun code à ce nom.' : 'Aucun code. Touche ＋ pour ajouter le premier.'}</p></section>`;
  return Object.entries(TYPES_CODE).map(([k, titre]) => {
    const l = cs.filter((c) => c.type === k).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));
    return l.length ? `<section class="carte liste"><h2>${titre}</h2>${l.map((c) => `<div class="ligne-code">
      <button class="ligne-liste bouton-liste" data-action="voir-code" data-id="${c.id}"><div><strong>${esc(c.libelle)}</strong>${codeInutile(c) ? '<div class="sous txt-orange">Plus suivi : code à supprimer ?</div>' : ''}</div>${puceCode(c)}</button>
      <button class="lien petit" data-action="editer-code" data-id="${c.id}" aria-label="Modifier le code de ${esc(c.libelle)}">Modifier</button></div>`).join('')}</section>` : '';
  }).join('');
}
function vueCodes() {
  return {
    titre: 'Codes d\'accès', retour: '#/accueil', onglet: 'accueil',
    actions: '<button class="btn-icone plus" data-action="nouveau-code" aria-label="Nouveau code">＋</button>',
    corps: `
      ${!api.demo && !verrouActif() ? '<a class="bandeau orange rappel-sauvegarde" href="#/reglages">Le verrou Face ID est désactivé sur ce téléphone : ces codes sont lisibles par qui le tient en main. <b>L\'activer</b></a>' : ''}
      <input class="recherche" id="recherche-codes" type="search" placeholder="Rechercher un nom" value="${esc(S.rechercheCodes || '')}" autocomplete="off">
      <p class="aide">Touche un nom : le code s'affiche 20 secondes.</p>
      <div id="liste-codes">${listeCodesHtml()}</div>`
  };
}
function blocCodesPatient(p) {
  const cs = codesDe(p.id);
  if (cs.length) return cs.map((c) => `<div class="info-ligne"><span>${TYPE_CODE_UN[c.type]}</span><b><button class="bouton-code" data-action="voir-code" data-id="${c.id}" aria-label="Afficher le code">${puceCode(c)}</button></b></div>`).join('');
  return p.statut === 'arrete' ? '' : `<div class="info-ligne"><span>Boîte à clés</span><b><button class="lien petit" data-action="nouveau-code" data-patient="${p.id}">Ajouter le code</button></b></div>`;
}
function formCode(c = {}) {
  const lies = c.patient_ids || [];
  const noms = [...S.patients.filter((p) => p.statut !== 'arrete').map(nomPatient), ...(S.tournee || []).filter((t) => t.actif).map(nomTournee)];
  ouvrirSheet(c.id ? 'Modifier le code' : 'Nouveau code', `
    <form data-form="code-acces" data-id="${c.id || ''}" autocomplete="off">
      <label>Nom *<input name="libelle" required maxlength="80" value="${esc(c.libelle)}" list="dl-codes" placeholder="patient, portail, matériel…"></label>
      ${datalist('dl-codes', noms)}
      <div class="deux">
        <label>Code *<input name="code" required maxlength="30" value="${esc(c.code)}" autocapitalize="characters" autocorrect="off" spellcheck="false"></label>
        <label>Type<select name="type">${Object.entries(TYPE_CODE_UN).map(([k, t]) => opt(k, t, c.type || 'boite')).join('')}</select></label>
      </div>
      <label>Afficher aussi sur la fiche de<select name="patient_ids" multiple size="4">${S.patients.filter((p) => p.statut !== 'arrete' || lies.includes(p.id)).map((p) => `<option value="${p.id}" ${lies.includes(p.id) ? 'selected' : ''}>${esc(nomPatient(p))}</option>`).join('')}</select></label>
      <p class="aide">Facultatif, plusieurs choix possibles. N'écris jamais l'adresse ici : nom, code et adresse réunis suffisent pour entrer chez quelqu'un.</p>
      ${c.id && c.updated_at ? `<p class="sous">Dernière modification le ${fmt(localDate(c.updated_at))}${c.updated_by ? ` par ${esc(quiEst(c.updated_by))}` : ''}</p>` : ''}
      <button class="btn primaire large" type="submit">Enregistrer</button>
      ${c.id ? `<button class="btn danger large" type="button" data-action="supprimer-code" data-id="${c.id}">Supprimer ce code</button>` : ''}
    </form>`);
}

// =====================================================================
// Formulaires en feuille (bas d'écran)
// =====================================================================
function ouvrirSheet(titre, html) {
  $('#sheet-root').innerHTML = `<div class="sheet-fond" data-action="fermer-sheet"></div>
    <div class="sheet" role="dialog" aria-label="${esc(titre)}">
      <div class="sheet-tete"><h2>${esc(titre)}</h2><button class="btn-icone" data-action="fermer-sheet" aria-label="Fermer">✕</button></div>
      <div class="sheet-corps">${html}</div>
    </div>`;
  document.body.classList.add('sheet-ouverte');
  chargerPhotos();
  setTimeout(() => $('.sheet input:not([type=file]):not([type=checkbox]):not([type=date]), .sheet textarea')?.focus({ preventScroll: true }), 50);
}
function fermerSheet() {
  const ouverte = !!$('#sheet-root').innerHTML;
  if (ouverte) sortieSheet($('#sheet-root'));
  $('#sheet-root').innerHTML = '';
  document.body.classList.remove('sheet-ouverte');
  if (ouverte && S.majEnAttente) setTimeout(appliquerMaj, 0);
}

const opt = (v, t, sel) => `<option value="${esc(v)}" ${String(sel ?? '') === String(v) ? 'selected' : ''}>${esc(t)}</option>`;

function formPatient(p = {}) {
  ouvrirSheet(p.id ? 'Modifier la fiche' : 'Nouveau patient', `
    <form data-form="patient" data-id="${p.id || ''}">
      <div class="deux">
        <label>Nom *<input name="nom" required value="${esc(p.nom)}" autocapitalize="characters"></label>
        <label>Prénom *<input name="prenom" required value="${esc(p.prenom)}"></label>
      </div>
      <label>Date de naissance<input name="date_naissance" type="date" value="${esc(p.date_naissance)}"></label>
      <label>Pilulier préparé<select name="lieu_preparation">${opt('cabinet', 'Au cabinet', p.lieu_preparation)}${opt('domicile', 'À domicile', p.lieu_preparation)}</select></label>
      <div class="deux">
        <label>Statut<select name="statut">${Object.entries(STATUTS).map(([k, t]) => opt(k, t, p.statut || 'actif')).join('')}</select></label>
        <label>Depuis le<input name="statut_depuis" type="date" value="${esc(p.statut_depuis)}"></label>
      </div>
      <label>Médecin traitant<input name="medecin" value="${esc(p.medecin)}" list="dl-medecins"></label>
      <label>Pharmacie<select name="pharmacie_id">${optionsPharmacies(p.pharmacie_id)}</select></label>
      <label>Allergies<input name="allergies" value="${esc(p.allergies)}"></label>
      <label>Consignes particulières<textarea name="consignes" rows="2" placeholder="ex. écraser les comprimés, troubles de déglutition">${esc(p.consignes)}</textarea></label>
      ${datalist('dl-medecins', S.patients.map((x) => x.medecin).concat(S.ordonnances.map((o) => o.prescripteur)))}
      <button class="btn primaire large" type="submit">Enregistrer</button>
      ${p.id ? `<button class="btn danger large" type="button" data-action="supprimer-patient" data-id="${p.id}">Supprimer le patient</button>` : ''}
    </form>`);
}

function datalist(id, valeurs) {
  const uniques = [...new Set(valeurs.filter(Boolean).map((v) => v.trim()))].sort((a, b) => a.localeCompare(b));
  return `<datalist id="${id}">${uniques.map((v) => `<option value="${esc(v)}"></option>`).join('')}</datalist>`;
}

// Saisie de la fréquence : chaque jour, certains jours, 1 fois par semaine, 1 fois par mois
function frequenceDe(l) {
  if (mensuel(l)) return 'mois';
  if (quotidien(l)) return 'jour';
  return hebdo(l) ? 'semaine' : 'jours';
}
function champsFrequence(x) {
  const fr = frequenceDe(x);
  const ref = x.date_debut || today();
  const jourSemaine = hebdo(x) ? x.jours[0] : isoDay(ref);
  const jourMois = Number(x.jour_mois) || parse(ref).getDate();
  const choix = [['jour', 'Chaque jour'], ['jours', 'Certains jours'], ['semaine', '1 fois / semaine'], ['mois', '1 fois / mois']];
  return `<fieldset class="jours-saisie"><legend>Fréquence</legend>
    <div class="jours-chips frequence-chips">${choix.map(([v, t]) => `<label class="chip"><input type="radio" name="frequence" value="${v}" ${v === fr ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
    <div class="freq-bloc" data-freq="jours" ${fr === 'jours' ? '' : 'hidden'}>
      <div class="jours-chips">${[1, 2, 3, 4, 5, 6, 7].map((d) => `<label class="chip"><input type="checkbox" name="jours" value="${d}" ${(x.jours || []).includes(d) && fr === 'jours' ? 'checked' : ''}><span>${JABR[d]}</span></label>`).join('')}</div>
    </div>
    <label class="freq-bloc" data-freq="semaine" ${fr === 'semaine' ? '' : 'hidden'}>Jour de la semaine<select name="jour_semaine">${[1, 2, 3, 4, 5, 6, 7].map((d) => opt(d, JOURS[d], jourSemaine)).join('')}</select></label>
    <label class="freq-bloc" data-freq="mois" ${fr === 'mois' ? '' : 'hidden'}>Jour du mois<select name="jour_mois">${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => opt(d, d === 1 ? 'le 1er' : `le ${d}`, jourMois)).join('')}</select>
      <span class="sous">29, 30 ou 31 : donné le dernier jour des mois plus courts.</span></label>
  </fieldset>`;
}
function lireFrequence(f) {
  const fr = f.querySelector('input[name=frequence]:checked')?.value || 'jour';
  if (fr === 'mois') return { jours: [1, 2, 3, 4, 5, 6, 7], jour_mois: Number(val(f, 'jour_mois')) };
  if (fr === 'semaine') return { jours: [Number(val(f, 'jour_semaine'))], jour_mois: null };
  if (fr === 'jour') return { jours: [1, 2, 3, 4, 5, 6, 7], jour_mois: null };
  const jours = $$('input[name=jours]:checked', f).map((c) => Number(c.value));
  if (!jours.length) throw new Error('Coche au moins un jour de prise');
  return { jours, jour_mois: null };
}

// Lecture d'ordonnance : fréquence codée 'jour', 's1'…'s7' (1 fois par semaine), 'm1'…'m31' (1 fois par mois),
// 'garder' (médicament déjà en cours sur certains jours : on ne touche pas à ses jours)
const codeFrequence = (l) => (mensuel(l) ? `m${Number(l.jour_mois)}` : quotidien(l) ? 'jour' : hebdo(l) ? `s${l.jours[0]}` : 'garder');
function champsCode(c) {
  if (c === 'garder') return {};
  if (c?.[0] === 's') return { jours: [Number(c.slice(1))], jour_mois: null };
  if (c?.[0] === 'm') return { jours: [1, 2, 3, 4, 5, 6, 7], jour_mois: Number(c.slice(1)) };
  return { jours: [1, 2, 3, 4, 5, 6, 7], jour_mois: null };
}
const texteCode = (c, m) => (c === 'garder' ? (m ? joursTexte(m) : '') : c === 'jour' ? '' : joursTexte({ matin: 0, ...champsCode(c) }));
function codeLu(x) {
  if (x.freq === 'mois') return `m${x.jourMois || parse(today()).getDate()}`;
  if (x.freq === 'semaine') return `s${x.jourSemaine || isoDay(today())}`;
  return null;
}

function formLigne(patientId, l = null) {
  const x = l || { jours: [1, 2, 3, 4, 5, 6, 7], matin: 0, midi: 0, soir: 0, coucher: 0, forme: 'comprimé', date_debut: today() };
  const ords = ordonnancesDe(patientId).filter((o) => !o.archivee || o.id === x.ordonnance_id);
  const ordDefaut = l ? x.ordonnance_id : ords[0]?.id;
  S.suggestions = [];
  ouvrirSheet(l ? 'Modifier le médicament' : 'Ajouter un médicament', `
    <form data-form="ligne" data-id="${l?.id || ''}" data-patient="${patientId}">
      ${l ? '<p class="aide">Chaque changement est daté et garde la trace de son auteur dans l\'historique du médicament.</p>' : ''}
      <div class="champ-med">
        <label>Médicament *<input name="medicament" id="saisie-med" required value="${esc(x.medicament)}" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Nom commercial ou molécule"></label>
        <div class="suggestions" id="suggestions"></div>
      </div>
      <input type="hidden" name="cis" value="${esc(x.cis)}">
      <p class="sous" id="med-officiel">${x.cis ? infoOfficielle(x.cis) : 'Tape 3 lettres pour chercher dans la base officielle des médicaments.'}</p>
      <div class="deux">
        <label>Dosage<input name="dosage" value="${esc(x.dosage)}" placeholder="ex. 75 mg"></label>
        <label>Forme<select name="forme">${FORMES.map((f) => opt(f, f, x.forme)).join('')}</select></label>
      </div>
      <fieldset class="poso-saisie"><legend>Posologie (nombre par prise)</legend>
        ${MOMENTS.map(([k, t]) => `<label class="m-${k}">${t}<select name="${k}">${DOSES.map((d) => opt(d, d ? q(d) : '0', Number(x[k]) || 0)).join('')}</select></label>`).join('')}
      </fieldset>
      ${champsFrequence(x)}
      <label>Si besoin<input name="si_besoin" value="${esc(x.si_besoin)}" placeholder="ex. si douleur, 3 par jour maximum"></label>
      <div class="deux">
        <label>Début<input name="date_debut" type="date" value="${esc(x.date_debut)}"></label>
        <label>Fin<input name="date_fin" type="date" value="${esc(x.date_fin)}"></label>
      </div>
      <label>Ordonnance<select name="ordonnance_id">${opt('', 'Aucune', ordDefaut)}${ords.map((o) => opt(o.id, `${fmt(o.date_prescription)}${o.prescripteur ? ' · ' + o.prescripteur : ''}`, ordDefaut)).join('')}</select></label>
      <label>Consignes<textarea name="consignes" rows="2" placeholder="ex. à jeun, écraser, ne pas couper">${esc(x.consignes)}</textarea></label>
      <label class="interrupteur"><input type="checkbox" name="gere_patient" ${x.gere_patient ? 'checked' : ''}><span><b>Géré par le patient</b> (inhalateur, insuline…) : hors pilulier et hors total, rappelé en pense-bête sur le plan de prise</span></label>
      <label class="interrupteur"><input type="checkbox" name="hors_pilulier" ${x.hors_pilulier ? 'checked' : ''}><span>Hors pilulier, donné par nous (gouttes, injection…)</span></label>
      <button class="btn primaire large" type="submit">${l ? '✓ Valider le changement' : 'Ajouter le médicament'}</button>
      ${l && l.actif ? (suspensionVisible(l)
    ? `<p class="suspension">⏸ ${esc(texteSuspension(l))}</p><button class="btn large" type="button" data-action="lever-suspension" data-id="${l.id}">Lever la suspension</button>`
    : `<button class="btn large" type="button" data-action="suspendre-ligne" data-id="${l.id}">Suspendre provisoirement</button>`) : ''}
      ${l && l.actif ? `<button class="btn large" type="button" data-action="arreter-ligne" data-id="${l.id}">Arrêter ce traitement</button>` : ''}
      ${l && !l.actif ? `<button class="btn large" type="button" data-action="reprendre-ligne" data-id="${l.id}">Reprendre ce traitement</button>` : ''}
      ${l ? `<button class="btn danger large" type="button" data-action="supprimer-ligne" data-id="${l.id}">Supprimer (erreur de saisie)</button>` : ''}
    </form>`);
}

function formSuspension(l) {
  ouvrirSheet(`Suspendre · ${nomLigne(l)}`, `
    <form data-form="suspension" data-id="${l.id}">
      <p class="aide">Le médicament reste sur la fiche mais sort du pilulier et du plan de prise pendant la suspension. Il revient tout seul à la date de reprise.</p>
      <div class="deux">
        <label>Suspendu à partir du *<input name="suspendu_du" type="date" required value="${esc(l.suspendu_du || today())}"></label>
        <label>Jusqu'au (inclus)<input name="suspendu_au" type="date" value="${esc(l.suspendu_au)}"></label>
      </div>
      <div class="raccourcis-duree">${[3, 7, 14, 30].map((n) => `<button class="chip-btn" type="button" data-action="duree-suspension" data-n="${n}">${n} jours</button>`).join('')}</div>
      <p class="sous">Sans date de fin : suspendu jusqu'à ce que quelqu'un lève la suspension.</p>
      <label>Motif<input name="motif_suspension" value="${esc(l.motif_suspension)}" placeholder="ex. hospitalisation, avis du médecin, bilan sanguin" list="dl-motifs"></label>
      ${datalist('dl-motifs', ['Avis du médecin', 'Hospitalisation', 'En attente de bilan', 'Effet indésirable', 'Rupture à la pharmacie', ...S.lignes.map((x) => x.motif_suspension)])}
      <button class="btn primaire large" type="submit">Suspendre</button>
    </form>`);
}

function formOrdonnance(patientId, o = null) {
  const p = patientById(patientId);
  const x = o || { date_prescription: today(), prescripteur: p?.medecin || '' };
  S.ocr = null;
  S.pagesForm = { ordo: o, nouvelles: [], retirees: new Set() };
  ouvrirSheet(o ? "Modifier l'ordonnance" : 'Ranger une ordonnance', `
    <form data-form="ordonnance" data-id="${o?.id || ''}" data-patient="${patientId}">
      ${o?.photo_path ? `<div class="page-existante">${vignettePage(o.photo_path, 1)}<span>Page 1</span></div>` : ''}
      <label class="photo-pick"><input type="file" name="photo" accept="image/*,application/pdf"><span>${o?.photo_path ? 'Remplacer la page 1' : 'Photographier la page 1 ou choisir un fichier (photo, PDF)'}</span></label>
      <div class="apercu" data-apercu></div>
      <div id="pages-sup">${blocPages()}</div>
      <button type="button" class="btn large lire" data-action="lire-ordonnance" id="btn-lire" ${o?.photo_path ? '' : 'hidden'}>Lire l'ordonnance et repérer les médicaments</button>
      <div id="ocr-zone"></div>
      <div class="deux">
        <label>Date *<input name="date_prescription" type="date" required value="${esc(x.date_prescription)}"></label>
        <label>Prescripteur<input name="prescripteur" value="${esc(x.prescripteur)}" list="dl-presc"></label>
      </div>
      ${datalist('dl-presc', S.ordonnances.map((y) => y.prescripteur).concat(S.patients.map((y) => y.medecin)))}
      <label>Valable jusqu'au<input name="date_fin" type="date" value="${esc(x.date_fin)}"></label>
      <div class="raccourcis">${[1, 3, 6, 12].map((m) => `<button type="button" class="filtre" data-action="validite" data-mois="${m}">${m} mois</button>`).join('')}</div>
      <label>Remarque<input name="remarque" value="${esc(x.remarque)}"></label>
      ${o ? '' : `<div id="zone-archivage">${blocArchivage(patientId, x.prescripteur)}</div>`}
      ${o ? `<label class="interrupteur"><input type="checkbox" name="archivee" ${o.archivee ? 'checked' : ''}><span>Archivée (remplacée par une nouvelle ordonnance)</span></label>` : ''}
      <button class="btn primaire large" type="submit" id="btn-ordo">Enregistrer</button>
      ${o ? `<button class="btn danger large" type="button" data-action="supprimer-ordonnance" data-id="${o.id}">Supprimer</button>` : ''}
    </form>`);
}

// ---------------------------------------------------------------------
// Lecture d'ordonnance : propositions comparées au traitement en cours
// ---------------------------------------------------------------------
const cleMed = (nom, dosage) => `${normaliser(nom).split(/[^a-z0-9]+/).filter(Boolean)[0] || ''}|${((normaliser(dosage || '').match(/\d+(?:[.,]\d+)?/) || [''])[0]).replace(',', '.')}`;
const posoTexte = (l) => MOMENTS.map(([k]) => q(l[k])).join('-');

// Toutes les pages du formulaire, dans l'ordre : page 1 (nouvelle ou déjà rangée), pages rangées gardées, pages ajoutées
async function pagesALire(f) {
  const pf = S.pagesForm || { ordo: null, nouvelles: [], retirees: new Set() };
  const stockee = async (path) => {
    const blob = await (await fetch(await urlPhoto(path))).blob();
    const pdf = path.endsWith('.pdf');
    return new File([blob], pdf ? 'page.pdf' : 'page.jpg', { type: pdf ? 'application/pdf' : 'image/jpeg' });
  };
  const liste = [];
  if (f.photo.files[0]) liste.push(f.photo.files[0]);
  else if (pf.ordo?.photo_path) liste.push(await stockee(pf.ordo.photo_path));
  for (const path of (pf.ordo?.pages_sup || []).filter((x) => !pf.retirees.has(x))) liste.push(await stockee(path));
  liste.push(...pf.nouvelles);
  return liste;
}

async function analyserDocument(f) {
  const zone = $('#ocr-zone');
  const progres = (m) => { zone.innerHTML = `<p class="progression"><span class="roue"></span>${esc(m)}</p>`; };
  progres('Démarrage…');
  let fichiers;
  try { fichiers = await pagesALire(f); } catch (e) { fichiers = f.photo.files[0] ? [f.photo.files[0]] : []; }
  if (!fichiers.length) throw new Error("Choisis d'abord une photo ou un fichier");
  let fichier = fichiers[0];
  const echec = (etape, e) => {
    const message = e?.message || String(e);
    api.signaler(etape, `${message} · étape : ${etapeLecture()} · fichier : ${fichier.type || 'type inconnu'}, ${Math.round(fichier.size / 1024)} Ko${fichiers.length > 1 ? ` · ${fichiers.length} pages` : ''}`);
    zone.innerHTML = `<div class="bandeau rouge"><div><span><b>La lecture a échoué.</b> ${esc(message)}</span>
      <button type="button" class="btn petit" data-action="lire-ordonnance">Réessayer</button></div>
      <p class="sous">Le détail m'a été transmis pour diagnostic. Tu peux quand même enregistrer l'ordonnance et ajouter les médicaments à la main.</p></div>`;
    return null;
  };
  const textes = [];
  try {
    for (const [i, x] of fichiers.entries()) {
      fichier = x;
      const avant = fichiers.length > 1 ? `Page ${i + 1} sur ${fichiers.length} · ` : '';
      textes.push(await lireDocument(x, (m) => progres(avant + m)));
    }
  } catch (e) { return echec('lecture-ordonnance', e); }
  const texte = textes.join('\n');
  const a = analyserOrdonnance(texte);
  if (!a.lignes.length) {
    zone.innerHTML = '<div class="bandeau orange">Aucun texte lisible. Reprends la photo bien à plat, nette et éclairée, ou ajoute les médicaments à la main.</div>';
    return null;
  }
  progres('Recherche des médicaments dans la base officielle…');
  let trouves;
  try { trouves = await api.reconnaitre(a.lignes); } catch (e) { return echec('reconnaissance-medicaments', e); }
  const parLigne = new Map(trouves.map((t) => [t.ligne, t]));
  const props = [];
  const vus = new Set();
  a.lignes.forEach((ligne, i) => {
    const t = parLigne.get(i + 1);
    if (!t) return;
    const suite = [];
    for (let k = i + 1; k <= i + 2 && k < a.lignes.length && !parLigne.has(k + 1); k++) suite.push(a.lignes[k]);
    const source = [ligne, ...suite].join(' · ');
    const poso = analyserPosologie(source.replace(/\d+(?:[.,]\d+)?\s*(?:mg|g|µg|microgrammes?|ui|ml)\b/gi, ' '));
    const lu = normaliser(ligne);
    const motsNom = normaliser(t.nom).split(/[^a-z0-9]+/).filter(Boolean);
    const presents = motsNom.filter((w) => lu.includes(w));
    const brut = new Map(ligne.split(/[^A-Za-zÀ-ÿ0-9]+/).filter(Boolean).map((w) => [normaliser(w), w]));
    const medicament = titre((presents.length ? presents : [motsNom[0] || t.nom]).map((w) => brut.get(w) || w).join(' '));
    const cle = `${medicament}|${t.dosage}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    props.push({ on: true, medicament, dosage: t.dosage || '', forme: formeDepuisBdpm(t.forme), cis: t.cis, source, ...poso });
  });
  // Préremplissage de l'ordonnance
  if (a.date) f.date_prescription.value = a.date;
  if (a.prescripteur && (!f.prescripteur.value || f.prescripteur.value === (patientById(f.dataset.patient)?.medecin || ''))) f.prescripteur.value = a.prescripteur;
  if (a.duree && !f.date_fin.value) {
    const base = f.date_prescription.value || today();
    f.date_fin.value = addDays(addMonths(base, a.duree.mois), a.duree.jours - 1);
  }
  return { texte, page1: textes[0] || texte, props };
}

// Compare les propositions au traitement en cours du patient
function comparer(props, patientId) {
  const actives = patientId ? lignesDe(patientId).filter((l) => l.actif) : [];
  const pris = new Set();
  for (const x of props) {
    if (x.manuel) { x.statut = 'nouveau'; x.match = null; x.code = x.code && x.code !== 'garder' ? x.code : 'jour'; continue; }
    const lu = x.code || codeLu(x);
    const m = actives.find((l) => !pris.has(l.id) && ((x.cis && l.cis === x.cis) || cleMed(l.medicament, l.dosage) === cleMed(x.medicament, x.dosage)));
    x.match = m ? m.id : null;
    if (!m) { x.statut = 'nouveau'; x.on = true; x.code = lu && lu !== 'garder' ? lu : 'jour'; continue; }
    pris.add(m.id);
    const actuel = codeFrequence(m);
    x.code = lu || (actuel === 'jour' ? 'jour' : 'garder');
    const memeFrequence = x.code === 'garder' || x.code === actuel;
    x.avant = [posoTexte(m), quotidien(m) ? '' : joursTexte(m)].filter(Boolean).join(' ');
    if (x.aPreciser && !totalJour(x)) {
      MOMENTS.forEach(([k]) => { x[k] = Number(m[k]); });
      x.si_besoin = x.si_besoin || m.si_besoin;
      x.statut = 'non-lu'; x.on = false;
    } else if (memeFrequence && MOMENTS.every(([k]) => Number(m[k]) === Number(x[k])) && !!m.si_besoin === !!x.si_besoin) {
      x.statut = 'identique'; x.on = false;
    } else {
      x.statut = 'modifie'; x.on = true;
    }
  }
  return actives.filter((l) => !pris.has(l.id));
}

function etiquetteStatut(x) {
  if (x.statut === 'identique') return badge('déjà en cours, identique', 'gris');
  if (x.statut === 'modifie') return badge(`posologie changée : ${x.avant} → ${[posoTexte(x), texteCode(x.code, S.lignes.find((l) => l.id === x.match))].filter(Boolean).join(' ')}`, 'orange');
  if (x.statut === 'non-lu') return badge(`posologie non lue : actuelle reprise (${x.avant})`, 'orange');
  return badge('nouveau', 'bleu');
}

// Coché d'office : déjà géré par le patient dans la fiche, ou inhalateur
const gerePatientParDefaut = (x) => x.patient ?? (S.lignes.find((l) => l.id === x.match)?.gere_patient || /inhal/i.test(`${x.forme || ''} ${x.source || ''}`));

function selectFrequenceOcr(x, i) {
  const m = x.match ? S.lignes.find((l) => l.id === x.match) : null;
  const code = x.code || 'jour';
  const options = [
    ...(m && codeFrequence(m) === 'garder' ? [opt('garder', `Comme actuellement (${joursTexte(m)})`, code)] : []),
    opt('jour', 'Chaque jour', code),
    ...[1, 2, 3, 4, 5, 6, 7].map((d) => opt(`s${d}`, `1 fois par semaine, le ${JOURS[d].toLowerCase()}`, code)),
    ...Array.from({ length: 31 }, (_, k) => k + 1).map((d) => opt(`m${d}`, `1 fois par mois, ${d === 1 ? 'le 1er' : `le ${d}`}`, code))
  ];
  const lu = x.freq === 'semaine' && !x.jourSemaine ? 'Lu « 1 fois par semaine » sans jour : vérifie le jour choisi.'
    : x.freq === 'mois' && !x.jourMois ? 'Lu « 1 fois par mois » sans date : vérifie le jour choisi.' : '';
  const moment = x.momentDevine ? 'Moment de prise non lu : mis le matin, à vérifier.' : '';
  return `<label>Fréquence<select name="p${i}_code">${options.join('')}</select></label>
    ${lu || moment ? `<p class="sous txt-orange">${[lu, moment].filter(Boolean).join(' ')}</p>` : ''}`;
}

function carteProposition(x, i) {
  return `<div class="proposition ${x.on ? '' : 'off'}" data-i="${i}">
    <label class="interrupteur"><input type="checkbox" name="p${i}_on" ${x.on ? 'checked' : ''}>
      <span><b>${esc(x.medicament || 'Médicament à compléter')}</b>${x.aPreciser && x.statut !== 'non-lu' ? ' · <span class="txt-orange">posologie à préciser</span>' : ''}</span></label>
    ${x.statut ? `<div class="badges gauche statut">${etiquetteStatut(x)}</div>` : ''}
    <div class="deux">
      <label>Médicament<input name="p${i}_medicament" value="${esc(x.medicament)}" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="3 lettres pour chercher"></label>
      <label>Dosage<input name="p${i}_dosage" value="${esc(x.dosage)}"></label>
    </div>
    <div class="suggestions" data-pour="${i}"></div>
    <div class="poso-saisie">${MOMENTS.map(([k, t]) => `<label class="m-${k}">${t}<select name="p${i}_${k}">${DOSES.map((d) => opt(d, d ? q(d) : '0', Number(x[k]) || 0)).join('')}</select></label>`).join('')}</div>
    ${selectFrequenceOcr(x, i)}
    <div class="deux">
      <label>Forme<select name="p${i}_forme">${FORMES.map((f) => opt(f, f, x.forme)).join('')}</select></label>
      <label>Si besoin<input name="p${i}_si_besoin" value="${esc(x.si_besoin)}"></label>
    </div>
    <label class="interrupteur petit-inter"><input type="checkbox" name="p${i}_patient" ${gerePatientParDefaut(x) ? 'checked' : ''}><span>Géré par le patient (hors pilulier et hors total)</span></label>
    <input type="hidden" name="p${i}_cis" value="${esc(x.cis)}">
    ${x.source ? `<p class="sous source">Lu sur l'ordonnance : « ${esc(x.source)} »</p>` : ''}
  </div>`;
}

function lirePropositions(f) {
  return (S.ocr?.props || []).map((x, i) => {
    const v = (n) => f.elements[`p${i}_${n}`]?.value?.trim() || '';
    return {
      ...x, on: f.elements[`p${i}_on`]?.checked ?? false, medicament: v('medicament'), dosage: v('dosage'), forme: v('forme'),
      matin: Number(v('matin')), midi: Number(v('midi')), soir: Number(v('soir')), coucher: Number(v('coucher')),
      si_besoin: v('si_besoin') || null, cis: v('cis') || null, code: v('code') || x.code || 'jour', patient: f.elements[`p${i}_patient`]?.checked ?? false
    };
  });
}

function rendreOcr() {
  const o = S.ocr;
  const absents = o.absents || [];
  $('#ocr-zone').innerHTML = `<div class="ocr">
    <h3>Médicaments repérés (${o.props.length})</h3>
    <p class="aide">Compare chaque ligne avec l'ordonnance : la lecture automatique peut se tromper, surtout sur une ordonnance manuscrite. Seules les lignes cochées seront enregistrées.</p>
    ${o.props.map(carteProposition).join('') || '<p class="vide">Aucun médicament reconnu. Ajoute-les à la main ci-dessous.</p>'}
    <button type="button" class="btn large" data-action="ocr-ajouter">＋ Ajouter un médicament non reconnu</button>
    ${absents.length ? `<div class="absents">
      <h3>En cours mais absents de cette ordonnance (${absents.length})</h3>
      <p class="aide">Une ordonnance de spécialiste ne reprend souvent qu'une partie du traitement : coche uniquement les arrêts certains.</p>
      ${absents.map((l) => `<label class="interrupteur"><input type="checkbox" name="arret_${l.id}"><span>Arrêter <b>${esc(nomLigne(l))}</b> (${posoTexte(l)})</span></label>`).join('')}
    </div>` : ''}
    <details class="texte-lu"><summary>Texte lu sur l'ordonnance</summary><pre>${esc(o.texte)}</pre></details>
  </div>`;
  majBoutonOrdo();
}

function majBoutonOrdo() {
  const f = $('form[data-form=ordonnance], form[data-form=scan]');
  const b = $('#btn-ordo');
  if (!f || !b || !S.ocr) return;
  const n = lirePropositions(f).filter((x) => x.on).length;
  const arrets = $$('input[name^=arret_]:checked', f).length;
  const morceaux = [n ? `${n} médicament${n > 1 ? 's' : ''}` : '', arrets ? `${arrets} arrêt${arrets > 1 ? 's' : ''}` : ''].filter(Boolean);
  b.textContent = morceaux.length ? `Enregistrer l'ordonnance et ${morceaux.join(' + ')}` : "Enregistrer l'ordonnance";
  $$('.proposition', f).forEach((el) => el.classList.toggle('off', !f.elements[`p${el.dataset.i}_on`].checked));
}

async function lireOrdonnance(f) {
  const r = await analyserDocument(f);
  if (!r) return;
  S.ocr = { ...r, absents: comparer(r.props, f.dataset.patient) };
  rendreOcr();
}

// Enregistre les propositions cochées : mise à jour si déjà en cours, ajout sinon ; puis les arrêts cochés
async function appliquerPropositions(f, patientId, ordonnanceId) {
  const props = S.ocr ? lirePropositions(f).filter((x) => x.on) : [];
  const arrets = $$('input[name^=arret_]:checked', f).map((c) => c.name.slice(6));
  for (const x of props) {
    const poso = { matin: x.matin, midi: x.midi, soir: x.soir, coucher: x.coucher, si_besoin: x.si_besoin, ...champsCode(x.match ? x.code : x.code === 'garder' ? 'jour' : x.code) };
    const hors = !totalJour(x) && !!x.si_besoin;
    if (x.match) {
      const l = S.lignes.find((y) => y.id === x.match);
      await api.saveLigne({ id: x.match, ...poso, ordonnance_id: ordonnanceId, cis: l?.cis || x.cis, hors_pilulier: hors || !!l?.hors_pilulier, gere_patient: !!x.patient });
    } else {
      await api.saveLigne({
        patient_id: patientId, ordonnance_id: ordonnanceId, medicament: x.medicament, dosage: x.dosage || null, forme: x.forme,
        jours: [1, 2, 3, 4, 5, 6, 7], ...poso, cis: x.cis, date_debut: today(), hors_pilulier: hors, gere_patient: !!x.patient
      });
    }
  }
  for (const id of arrets) await api.saveLigne({ id, actif: false, date_fin: today() });
  return { n: props.length, arrets: arrets.length };
}

function verifierPropositions(f) {
  for (const x of S.ocr ? lirePropositions(f).filter((y) => y.on) : []) {
    if (!x.medicament) throw new Error("Un médicament coché n'a pas de nom");
    if (!totalJour(x) && !x.si_besoin) throw new Error(`Indique la posologie de ${x.medicament} (ou décoche-le)`);
  }
}

// ---------------------------------------------------------------------
// Scanner une ordonnance depuis l'accueil
// ---------------------------------------------------------------------
function formScan() {
  S.ocr = null;
  S.pagesForm = { ordo: null, nouvelles: [], retirees: new Set() };
  ouvrirSheet('Scanner une ordonnance', `
    <form data-form="scan">
      <label class="photo-pick"><input type="file" name="photo" accept="image/*,application/pdf"><span>Photographier ou choisir un fichier (photo, PDF)</span></label>
      <div class="apercu" data-apercu></div>
      <div id="pages-sup">${blocPages()}</div>
      <button type="button" class="btn large lire" data-action="lire-ordonnance" id="btn-lire" hidden>Lire l'ordonnance</button>
      <div id="zone-patient"></div>
      <div id="ocr-zone"></div>
      <div id="zone-ordo" hidden>
        <h3>Ordonnance</h3>
        <div class="deux">
          <label>Date *<input name="date_prescription" type="date" required value="${today()}"></label>
          <label>Prescripteur<input name="prescripteur" list="dl-presc"></label>
        </div>
        ${datalist('dl-presc', S.ordonnances.map((y) => y.prescripteur).concat(S.patients.map((y) => y.medecin)))}
        <label>Valable jusqu'au<input name="date_fin" type="date"></label>
        <div class="raccourcis">${[1, 3, 6, 12].map((m) => `<button type="button" class="filtre" data-action="validite" data-mois="${m}">${m} mois</button>`).join('')}</div>
        <div id="zone-archivage"></div>
        <button class="btn primaire large" type="submit" id="btn-ordo">Enregistrer</button>
      </div>
    </form>`);
}

function trouverPatients(texte, extrait) {
  const t = ` ${normaliser(texte).replace(/[^a-z0-9]+/g, ' ')} `;
  const n = (x) => normaliser(x).replace(/[^a-z0-9]+/g, ' ').trim();
  return S.patients.map((p) => {
    let score = 0;
    if (n(p.nom) && t.includes(` ${n(p.nom)} `)) score += 2;
    if (n(p.prenom) && t.includes(` ${n(p.prenom)} `)) score += 1;
    if (p.date_naissance && extrait.ddn === p.date_naissance) score += 3;
    return { p, score };
  }).filter((x) => x.score >= 3).sort((a, b) => b.score - a.score);
}

function rendrePatientScan() {
  const sc = S.scan;
  const choix = sc.patientId;
  $('#zone-patient').innerHTML = `<div class="bloc-patient">
    <h3>Patient</h3>
    ${choix && choix !== 'nouveau' ? `<div class="bandeau vert">${sc.reconnu === choix ? 'Reconnu sur l\'ordonnance : ' : ''}<b>${esc(nomPatient(patientById(choix)))}</b></div>`
      : choix === 'nouveau' ? '<div class="bandeau bleu">Nouveau patient : la fiche sera créée avec ces informations.</div>'
      : '<div class="bandeau orange">Patient non reconnu : choisis-le dans la liste ou crée sa fiche.</div>'}
    <label>Patient<select name="patient" id="scan-patient">
      ${opt('', '— Choisir —', choix)}
      ${opt('nouveau', '＋ Nouveau patient', choix)}
      ${S.patients.filter((p) => p.statut !== 'arrete').map((p) => opt(p.id, `${nomPatient(p)}${p.date_naissance ? ` (${fmt(p.date_naissance)})` : ''}`, choix)).join('')}
    </select></label>
    ${choix === 'nouveau' ? `<div class="deux">
        <label>Nom *<input name="nv_nom" value="${esc(sc.extrait.nom)}" autocapitalize="characters"></label>
        <label>Prénom *<input name="nv_prenom" value="${esc(sc.extrait.prenom)}"></label>
      </div>
      <label>Date de naissance<input name="nv_ddn" type="date" value="${esc(sc.extrait.ddn)}"></label>
      <label>Pharmacie<select name="nv_pharmacie">${optionsPharmacies('')}</select></label>` : ''}
  </div>`;
}

async function lireScan(f) {
  const r = await analyserDocument(f);
  if (!r) return;
  // Le patient se lit d'abord sur la page 1 ; les pages suivantes ne servent qu'en secours
  let extrait = analyserPatient(r.page1);
  if (!extrait.nom) extrait = analyserPatient(r.texte);
  let candidats = trouverPatients(r.page1, extrait);
  if (!candidats.length) candidats = trouverPatients(r.texte, extrait);
  const reconnu = candidats.length && (candidats.length === 1 || candidats[0].score > candidats[1].score) ? candidats[0].p.id : null;
  S.scan = { extrait, reconnu, patientId: reconnu || (extrait.nom ? 'nouveau' : '') };
  const pid = S.scan.patientId !== 'nouveau' ? S.scan.patientId : null;
  S.ocr = { ...r, absents: comparer(r.props, pid) };
  rendrePatientScan();
  rendreOcr();
  $('#zone-ordo').hidden = false;
  majArchivage(f);
}

function formPharmacie(ph = {}) {
  ouvrirSheet(ph.id ? 'Modifier la pharmacie' : 'Nouvelle pharmacie', `
    <form data-form="pharmacie" data-id="${ph.id || ''}">
      <label>Nom *<input name="nom" required value="${esc(ph.nom)}"></label>
      <fieldset class="emails"><h3>Adresses e-mail</h3>
        <div id="liste-emails">${(() => { const l = adressesPharmacie(ph); while (l.length < 2) l.push(''); return l.map(champEmail).join(''); })()}</div>
        <button type="button" class="lien petit" data-action="ajouter-email">＋ Ajouter une adresse</button>
        <p class="aide">L'ordonnance est envoyée à toutes ces adresses en même temps.</p>
      </fieldset>
      <label>Portable pour les SMS<input name="sms" type="tel" inputmode="tel" value="${esc(ph.sms)}" placeholder="06… (reçoit les ordonnances par SMS)"></label>
      <label>Téléphone<input name="telephone" type="tel" value="${esc(ph.telephone)}"></label>
      <label>Adresse<input name="adresse" value="${esc(ph.adresse)}"></label>
      ${ph.id ? `<label class="interrupteur"><input type="checkbox" name="actif" ${ph.actif ? 'checked' : ''}><span>Proposée dans les menus</span></label>` : ''}
      <button class="btn primaire large" type="submit">Enregistrer</button>
    </form>`);
}

// Deux demandes possibles à la pharmacie
const DEMANDES = {
  livraison: { label: '🚚 Livraison à domicile', sujet: 'livraison à domicile' },
  preparation: { label: '🛍️ À préparer, on passe', sujet: 'préparation à récupérer' }
};
function demandeParDefaut() { try { return localStorage.getItem('piluliers-demande') || 'livraison'; } catch { return 'livraison'; } }
// Précisions propres à un patient, ajoutées au message envoyé à la pharmacie
const PRECISIONS_ENVOI = {
  // BLONDEL Jean-Pierre
  '1df121b6-3bce-46ce-91ee-46ee67973be9': `Petite précision : l'ordonnance est recto verso, pensez à jeter un œil au verso 😉
Et merci de ne pas délivrer le Calcium, le Kayexalate, le Sevelamer ni le Dexeryl : le patient les refuse.`
};
function messageEnvoi(o, p, demande = demandeParDefaut()) {
  const civilite = p.date_naissance ? `, né(e) le ${fmt(p.date_naissance)}` : '';
  const texte = demande === 'preparation'
    ? `Pourriez-vous préparer le traitement s'il vous plaît ?
Nous passerons le récupérer à la pharmacie. Merci de nous prévenir lorsqu'il sera prêt.`
    : `Pourriez-vous livrer le traitement à son domicile s'il vous plaît ?`;
  return `Bonjour,

Veuillez trouver ci-joint l'ordonnance du ${fmt(o.date_prescription)}${o.prescripteur ? ` (${o.prescripteur})` : ''} pour ${nomPatient(p)}${civilite}.

${texte}
${PRECISIONS_ENVOI[p.id] ? `\n${PRECISIONS_ENVOI[p.id]}\n` : ''}
Merci et bonne journée,
${S.moi.nom}
${CONFIG.CABINET}`;
}

const quiEst = (uid) => (uid && uid === S.user?.id ? 'toi' : S.membres.get(uid) || 'un membre du cabinet');
function texteEnvoi(o) {
  if (!o?.envoyee_le) return '';
  const d = new Date(o.envoyee_le);
  return `${o.envoyee_via === 'sms' ? 'par SMS' : o.envoyee_via === 'email' ? 'par e-mail' : ''} le ${fmt(localDate(o.envoyee_le)).slice(0, 5)} à ${d.toTimeString().slice(0, 5)}${o.envoyee_par ? ` par ${esc(quiEst(o.envoyee_par))}` : ''}${pharmacieById(o.envoyee_a) ? ` à ${esc(pharmacieById(o.envoyee_a).nom)}` : ''}`.trim();
}
const numeroSms = (ph) => String(ph?.sms || '').replace(/[^\d+]/g, '');

async function formEnvoi(ordoId, via = 'email') {
  const o = S.ordonnances.find((x) => x.id === ordoId);
  const p = patientById(o.patient_id);
  const ph = pharmacieById(p.pharmacie_id) || S.pharmacies.find((x) => x.actif);
  S.envoi = { ordoId, fichiers: [], via };
  ouvrirSheet("Envoyer l'ordonnance", `
    <form data-form="envoi" data-ordo="${o.id}">
      <p class="sous">${esc(nomPatient(p))} · ordonnance du ${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''}</p>
      ${o.envoyee_le ? `<div class="bandeau orange"><b>Déjà envoyée</b> ${texteEnvoi(o)}. Ne renvoie que si la pharmacie ne l'a pas reçue.</div>` : ''}
      <div class="filtres choix-envoi">
        <button type="button" class="filtre ${via === 'email' ? 'actif' : ''}" data-action="mode-envoi" data-via="email">✉︎ E-mail</button>
        <button type="button" class="filtre ${via === 'sms' ? 'actif' : ''}" data-action="mode-envoi" data-via="sms">💬 SMS</button>
      </div>
      <label>Pharmacie<select name="pharmacie_id" id="envoi-pharmacie">${S.pharmacies.filter((x) => x.actif || x.id === ph?.id).map((x) => opt(x.id, x.nom, ph?.id)).join('')}</select></label>
      <div id="envoi-adresse"></div>
      <fieldset><legend>Demande</legend><div class="filtres choix-demande">${Object.entries(DEMANDES).map(([k, d]) => `<button type="button" class="filtre ${k === demandeParDefaut() ? 'actif' : ''}" data-action="demande-envoi" data-demande="${k}">${d.label}</button>`).join('')}</div></fieldset>
      <label>Message<textarea name="message" rows="8">${esc(messageEnvoi(o, p))}</textarea></label>
      <p class="sous" id="envoi-etat"><span class="roue petite"></span> Préparation du document…</p>
      <ol class="etapes-envoi" id="etapes-envoi"></ol>
      <div class="deux">
        <button type="button" class="btn large" data-action="copier-destinataire" id="btn-copier">Copier</button>
        <button class="btn primaire large" type="submit" id="btn-envoi" disabled>${o.envoyee_le ? 'Renvoyer' : 'Envoyer'}</button>
      </div>
    </form>`);
  majAdresseEnvoi();
  try {
    const pages = pagesDe(o);
    const base = `ordonnance-${normaliser(`${p.nom} ${p.prenom}`).replace(/[^a-z0-9]+/g, '-')}-${o.date_prescription}`;
    const fichiers = [];
    for (const [i, path] of pages.entries()) {
      const blob = await (await fetch(await urlPhoto(path))).blob();
      const pdf = path.endsWith('.pdf');
      fichiers.push(new File([blob], `${base}${pages.length > 1 ? `-p${i + 1}` : ''}.${pdf ? 'pdf' : 'jpg'}`, { type: pdf ? 'application/pdf' : 'image/jpeg' }));
    }
    if (S.envoi?.ordoId !== ordoId) return;
    S.envoi.fichiers = fichiers;
    const ko = Math.round(fichiers.reduce((t, x) => t + x.size, 0) / 1024);
    $('#envoi-etat').textContent = fichiers.length > 1 ? `Document prêt : ${fichiers.length} pages (${ko} Ko)` : `Document prêt : ${fichiers[0].name} (${ko} Ko)`;
    $('#btn-envoi').disabled = false;
  } catch (e) {
    $('#envoi-etat').textContent = `Document indisponible : ${e.message}`;
  }
}

// Une pharmacie peut avoir plusieurs adresses : rangées dans le même champ, séparées par des virgules
const adressesPharmacie = (ph) => String(ph?.email || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
const champEmail = (v, i) => `<input name="email" type="email" value="${esc(v)}" autocapitalize="off" inputmode="email" placeholder="${i ? 'autre adresse (facultatif)' : 'adresse qui reçoit les ordonnances'}">`;

function majAdresseEnvoi() {
  const ph = pharmacieById($('#envoi-pharmacie')?.value);
  const z = $('#envoi-adresse');
  if (!z) return;
  const sms = S.envoi?.via === 'sms';
  if (sms) {
    z.innerHTML = numeroSms(ph)
      ? `<p class="adresse-envoi">📱 ${esc(ph.sms)}</p>`
      : `<div class="bandeau orange">Pas de numéro de portable pour ${esc(ph?.nom || 'cette pharmacie')}. Renseigne-le dans Réglages, rubrique Pharmacies.</div>`;
  } else {
    z.innerHTML = ph?.email
      ? adressesPharmacie(ph).map((a) => `<p class="adresse-envoi">${esc(a)}</p>`).join('')
      : `<div class="bandeau orange">Pas d'adresse e-mail pour ${esc(ph?.nom || 'cette pharmacie')}. Renseigne-la dans Réglages, rubrique Pharmacies.</div>`;
  }
  const e = $('#etapes-envoi');
  if (e) e.innerHTML = sms
    ? `<li>Touche « Copier le numéro ».</li><li>Touche « Envoyer », puis choisis Messages : l'ordonnance est déjà jointe.</li><li>Colle le numéro dans le champ « À » et envoie.</li>`
    : `<li>Touche « Copier l'adresse ».</li><li>Touche « Envoyer », puis choisis Mail : l'ordonnance est déjà en pièce jointe.</li><li>Colle l'adresse dans le champ « À » et envoie.</li>`;
  const c = $('#btn-copier');
  if (c) c.textContent = sms ? 'Copier le numéro' : "Copier l'adresse";
}

// =====================================================================
// Absences (hospitalisation, vacances, consultation) : remplace la feuille mensuelle
// remise à la secrétaire pour ne pas facturer les passages non faits
// =====================================================================
const MOTIFS = { hospitalisation: 'Hospitalisation', vacances: 'Vacances', consultation: 'Consultation', autre: 'Autre absence', deces: 'Décès' };
const COULEUR_MOTIF = { hospitalisation: 'rouge', vacances: 'bleu', consultation: 'orange', autre: 'gris', deces: 'gris' };
const deces = (a) => a?.motif === 'deces';
const decesDe = (tourneeId) => (S.absences || []).find((x) => deces(x) && x.tournee_id === tourneeId);
// Absence sans retour d'un patient décédé depuis (ex. décès à l'hôpital) : close par le décès
const closeParDeces = (a) => !deces(a) && !a.retour && !!decesDe(a.tournee_id);
const MOMENTS_SOIN = [['matin', 'Matin'], ['midi', 'Midi'], ['soir', 'Soir']];
const tourneeById = (id) => (S.tournee || []).find((t) => t.id === id);
const nomTournee = (t) => (t ? `${t.nom.toUpperCase()} ${t.prenom || ''}`.trim() : 'Patient retiré de la liste');
const nomAbsence = (a) => nomTournee(tourneeById(a.tournee_id));
const tourneeTriee = () => (S.tournee || []).slice().sort((a, b) => nomTournee(a).localeCompare(nomTournee(b), 'fr'));

// Passages, soins manqués : js/facturation.js (testé)
const textePassage = ({ d, m }) => `${fmtCourt(d)} ${MOMENTS_SOIN[m][1].toLowerCase()}`;
const momentActuel = () => { const h = new Date().getHours(); return h < 11 ? 'matin' : h < 16 ? 'midi' : 'soir'; };

function texteNonFacture(a) {
  if (!a.debut) return '';
  const { premier, dernier, aucun } = soinsManques(a);
  if (deces(a)) return `Décès : plus aucun soin à facturer à partir du ${textePassage(premier)}`;
  if (aucun) return 'Aucun soin manqué avec ces horaires';
  if (!dernier) return `Ne pas facturer à partir du ${textePassage(premier)} ${closeParDeces(a) ? `(décès le ${jj(decesDe(a.tournee_id).debut)})` : '(absence en cours)'}`;
  if (clePassage(premier) === clePassage(dernier)) return `Ne pas facturer le ${textePassage(premier)} seulement`;
  return `Ne pas facturer du ${textePassage(premier)} au ${textePassage(dernier)} inclus`;
}
const texteSoin = (s) => (s === 'apres' ? 'après le soin' : 'avant le soin');
const texteDepart = (a, long = false) => `${long ? fmt(a.debut) : fmtCourt(a.debut)} ${a.debut_moment}, ${texteSoin(a.debut_soin)}`;
const texteRetour = (a, long = false) => (deces(a) ? 'sans objet' : closeParDeces(a) ? `décès le ${fmt(decesDe(a.tournee_id).debut)}` : a.retour ? `${long ? fmt(a.retour) : fmtCourt(a.retour)} ${a.retour_moment}, ${texteSoin(a.retour_soin)}` : 'en cours');

const absentsLe = (s) => (S.absences || []).filter((a) => !deces(a) && a.debut <= s && (!a.retour || a.retour >= s));
const triAbsences = (x, y) => nomAbsence(x).localeCompare(nomAbsence(y), 'fr') || x.debut.localeCompare(y.debut);

// Liste en cours : tout ce qui n'a pas encore été retiré après un envoi à la secrétaire
const enCoursListe = () => (S.absences || []).filter((a) => !a.transmise_le).sort(triAbsences);
const rentre = (a) => !!a.retour && a.retour <= today();
// Sortira de la liste en cours au prochain envoi : patient rentré, ou décès déjà survenu
const sortAuProchainEnvoi = (a) => rentre(a) || ((deces(a) || closeParDeces(a)) && (decesDe(a.tournee_id)?.debut || '9') <= today());
const transmises = () => (S.absences || []).filter((a) => a.transmise_le)
  .sort((x, y) => y.transmise_le.localeCompare(x.transmise_le) || triAbsences(x, y));
const jj = (s) => fmt(s).slice(0, 5);
function datesCourtes(a) {
  if (deces(a)) return `décès ${jj(a.debut)}`;
  if (closeParDeces(a)) return `${jj(a.debut)} → décès ${jj(decesDe(a.tournee_id).debut)}`;
  if (a.retour) return a.retour === a.debut ? jj(a.debut) : `${jj(a.debut)} → ${jj(a.retour)}`;
  return a.debut > today() ? `à partir du ${jj(a.debut)}` : `${jj(a.debut)} → ?`;
}
function ligneCompacteAbsence(a, suffixe = '') {
  const etat = a.transmise_le ? 'archivee' : deces(a) || closeParDeces(a) ? 'deces' : !a.retour ? 'ouverte' : rentre(a) ? 'rentre' : 'prevu';
  return `<button class="ligne-abs ${etat}" data-action="editer-absence" data-id="${a.id}">
    <span class="abs-nom">${esc(nomAbsence(a))}</span><span class="abs-dates">${esc(datesCourtes(a))}${suffixe}</span></button>`;
}

function vueAbsences() {
  const liste = enCoursListe();
  const pans = pansementsEnCours();
  const nbRentres = liste.filter(sortAuProchainEnvoi).length;
  const nbFinis = pans.filter(pansementFini).length;
  const dernierEnvoi = [...(S.absences || []), ...(S.pansements || [])].map((a) => a.envoyee_le).filter(Boolean).sort().pop();
  const archives = transmises();
  const pansArchives = pansementsTransmis();
  const sorties = [nbRentres ? `${nbRentres} patient${nbRentres > 1 ? 's' : ''} rentré${nbRentres > 1 ? 's' : ''} ou décédé${nbRentres > 1 ? 's' : ''}` : '',
    nbFinis ? `${nbFinis} pansement${nbFinis > 1 ? 's' : ''} terminé${nbFinis > 1 ? 's' : ''}` : ''].filter(Boolean).join(' et ');
  const corps = `
    <div class="deux boutons-abs">
      <button class="btn primaire large" data-action="nouvelle-absence">＋ Absence</button>
      <button class="btn primaire large" data-action="nouveau-pansement">＋ Pansement</button>
    </div>
    <button class="btn large btn-deces" data-action="nouveau-deces">Signaler un décès</button>
    <section class="carte">
      <h2>Absences en cours <span class="compteur">${liste.length}</span></h2>
      ${liste.length ? `<div class="liste-abs">${liste.map((a) => ligneCompacteAbsence(a)).join('')}</div>
        <p class="legende-abs"><span class="l-rentre">✓ rentré</span> et <span class="l-deces">décès</span> sortent de la liste à l'envoi · <span class="l-ouverte">→ ?</span> absence en cours</p>`
        : '<p class="vide">Aucun patient absent.</p>'}
    </section>
    <section class="carte">
      <h2>Pansements en cours <span class="compteur">${pans.length}</span></h2>
      ${pans.length ? `<div class="liste-abs">${pans.map((p) => lignePansement(p)).join('')}</div>
        <p class="legende-abs"><span class="l-rentre">✓ terminé</span> sort de la liste à l'envoi · « depuis le » : fin pas encore connue</p>`
        : '<p class="vide">Aucun pansement en cours.</p>'}
    </section>
    <section class="carte">
      <button class="btn primaire large btn-whatsapp" data-action="pdf-absences" ${liste.length || pans.length ? '' : 'disabled'}>Envoyer sur WhatsApp à la secrétaire</button>
      <p class="aide">Choisir WhatsApp puis le groupe du cabinet : le PDF part avec un résumé lisible sans l'ouvrir. ${dernierEnvoi ? `Dernier envoi le ${fmt(localDate(dernierEnvoi))}. ` : ''}${sorties
        ? `Après l'envoi, ${sorties} quitte${nbRentres + nbFinis > 1 ? 'nt' : ''} la liste. Le reste y demeure.`
        : 'Les absences et pansements en cours restent dans la liste après l\'envoi.'}</p>
    </section>
    ${archives.length || pansArchives.length ? `<details class="carte"><summary><h2>Déjà transmis <span class="compteur">${archives.length + pansArchives.length}</span></h2></summary>
      <p class="aide">Sortis de la liste après envoi. Touche une ligne pour la corriger ou la remettre dans la liste en cours.</p>
      ${archives.length ? `<h3>Absences</h3><div class="liste-abs">${archives.slice(0, 60).map((a) => ligneCompacteAbsence(a, `<small> · envoyé ${jj(localDate(a.transmise_le))}</small>`)).join('')}</div>` : ''}
      ${pansArchives.length ? `<h3>Pansements</h3><div class="liste-abs">${pansArchives.slice(0, 60).map((p) => lignePansement(p, `<small> · envoyé ${jj(localDate(p.transmise_le))}</small>`)).join('')}</div>` : ''}
    </details>` : ''}
    <section class="carte liste">
      <button class="ligne-liste bouton-liste" data-action="liste-tournee"><div><strong>Patients suivis chaque jour</strong>
        <div class="sous">${(S.tournee || []).filter((t) => t.actif).length} dans le menu déroulant · ajouter, corriger, retirer</div></div><span class="chevron">›</span></button>
    </section>`;
  return { titre: 'Feuille secrétaire', onglet: 'absences', corps };
}

// Pansements en cours (pense-bête de la feuille secrétaire) : facturés en plus des soins courants
// jusqu'à la date de fin incluse ; un pansement terminé sort de la liste au prochain envoi
const pansementsEnCours = () => (S.pansements || []).filter((p) => !p.transmise_le).sort(triAbsences);
const pansementsTransmis = () => (S.pansements || []).filter((p) => p.transmise_le)
  .sort((x, y) => y.transmise_le.localeCompare(x.transmise_le) || triAbsences(x, y));
const pansementFini = (p) => !!p.fin && p.fin <= today();
const datesPansement = (p) => (p.fin ? (p.fin === p.debut ? jj(p.debut) : `${jj(p.debut)} → ${jj(p.fin)}`) : `depuis le ${jj(p.debut)}`);
function lignePansement(p, suffixe = '') {
  const etat = p.transmise_le ? 'archivee' : pansementFini(p) ? 'rentre' : '';
  return `<button class="ligne-abs ligne-pan ${etat}" data-action="editer-pansement" data-id="${p.id}">
    <span class="abs-nom">${esc(nomAbsence(p))}<small>${esc(p.soin)}</small></span><span class="abs-dates">${esc(datesPansement(p))}${suffixe}</span></button>`;
}
function formPansement(p = null) {
  const x = p || { tournee_id: '', soin: '', debut: today(), fin: '' };
  const liste = tourneeTriee().filter((t) => t.actif || t.id === x.tournee_id);
  ouvrirSheet(p ? 'Modifier le pansement' : 'Nouveau pansement', `
    <form data-form="pansement" data-id="${p?.id || ''}">
      <label>Patient *<select name="tournee_id" required>${opt('', 'Choisir le patient…', x.tournee_id)}${liste.map((t) => opt(t.id, nomTournee(t), x.tournee_id)).join('')}</select></label>
      <label>Pansement *<input name="soin" required maxlength="300" value="${esc(x.soin)}" placeholder="ex. ulcère jambe gauche, AMI4, 1 jour sur 2"></label>
      <div class="deux">
        <label>Début *<input name="debut" type="date" required value="${esc(x.debut)}"></label>
        <label>Fin<input name="fin" type="date" value="${esc(x.fin || '')}"></label>
      </div>
      <p class="aide">La secrétaire facture le pansement en plus des soins habituels jusqu'à la date de fin incluse. Fin vide = pansement en cours : la noter dès qu'elle est connue.</p>
      ${p?.transmise_le ? `<div class="bandeau-transmise">Fin envoyée à la secrétaire le ${fmt(localDate(p.transmise_le))}, sorti de la liste en cours.
        Une modification le remet dans la liste, pour que la secrétaire reçoive la correction.
        <button class="lien petit" type="button" data-action="remettre-pansement" data-id="${p.id}">Remettre dans la liste sans rien changer</button></div>` : ''}
      <button class="btn primaire large" type="submit">Enregistrer</button>
      ${p ? `<button class="btn danger large" type="button" data-action="supprimer-pansement" data-id="${p.id}">Supprimer le pansement</button>` : ''}
    </form>`);
}

const optionsSoin = (sel, retour) => retour
  ? opt('avant', 'Avant le soin (soin fait)', sel) + opt('apres', 'Après le soin (soin non fait)', sel)
  : opt('avant', 'Avant le soin (soin non fait)', sel) + opt('apres', 'Après le soin (soin fait)', sel);

function formAbsence(a = null, tourneeId = '', motif = 'hospitalisation') {
  const x = a || { tournee_id: tourneeId, motif, debut: today(), debut_moment: momentActuel(), debut_soin: motif === 'deces' ? 'apres' : 'avant' };
  const liste = tourneeTriee().filter((t) => t.actif || t.id === x.tournee_id);
  const d = deces(x);
  ouvrirSheet(a ? (d ? 'Modifier le décès' : "Modifier l'absence") : d ? 'Signaler un décès' : 'Nouvelle absence', `
    <form data-form="absence" data-id="${a?.id || ''}">
      <label>Patient *<select name="tournee_id" required>${opt('', 'Choisir le patient…', x.tournee_id)}${liste.map((t) => opt(t.id, nomTournee(t), x.tournee_id)).join('')}</select></label>
      <label>Motif *<select name="motif">${Object.entries(MOTIFS).map(([k, t]) => opt(k, t, x.motif)).join('')}</select></label>
      <fieldset class="bloc-absence"><h3 class="titre-depart">${d ? 'Décès' : 'Départ'}</h3>
        <div class="deux">
          <label><span class="lib-debut">${d ? 'Le' : 'À partir du'}</span> *<input name="debut" type="date" required value="${esc(x.debut)}"></label>
          <label>Moment<select name="debut_moment">${MOMENTS_SOIN.map(([k, t]) => opt(k, t, x.debut_moment)).join('')}</select></label>
        </div>
        <label>Soin de ce moment<select name="debut_soin">${optionsSoin(x.debut_soin, false)}</select></label>
        <p class="aide aide-deces" ${d ? '' : 'hidden'}>Moment et soin du dernier passage : « après le soin » si le soin a été fait, « avant le soin » sinon.</p>
      </fieldset>
      <div class="options-deces" ${d ? '' : 'hidden'}>${optionsDeces(x)}</div>
      <fieldset class="bloc-absence bloc-retour" ${d ? 'hidden' : ''}><h3>Retour</h3>
        <div class="deux">
          <label>Le<input name="retour" type="date" value="${esc(x.retour || '')}"></label>
          <label class="retour-precis" ${x.retour ? '' : 'hidden'}>Moment<select name="retour_moment">${MOMENTS_SOIN.map(([k, t]) => opt(k, t, x.retour_moment || 'matin')).join('')}</select></label>
        </div>
        <label class="retour-precis" ${x.retour ? '' : 'hidden'}>Soin de ce moment<select name="retour_soin">${optionsSoin(x.retour_soin || 'avant', true)}</select></label>
        <p class="aide">Date vide si le retour n'est pas connu : il suffira de modifier l'absence au retour du patient.</p>
      </fieldset>
      <label>Remarque<input name="remarque" value="${esc(x.remarque || '')}" placeholder="${d ? 'ex. décès à domicile, à l\'hôpital, famille prévenue' : 'ex. relais autre IDEL, PRADO, retour à confirmer'}"></label>
      <p class="resume-absence" id="resume-absence">${esc(texteNonFacture(x))}</p>
      ${a?.transmise_le ? `<div class="bandeau-transmise">Envoyée à la secrétaire le ${fmt(localDate(a.transmise_le))} et sortie de la liste en cours.
        Une modification la remet dans la liste, pour que la secrétaire reçoive la correction.
        <button class="lien petit" type="button" data-action="remettre-absence" data-id="${a.id}">Remettre dans la liste sans rien changer</button></div>` : ''}
      <button class="btn primaire large" type="submit">Enregistrer</button>
      ${a ? `<button class="btn danger large" type="button" data-action="supprimer-absence" data-id="${a.id}">${d ? 'Supprimer le signalement' : "Supprimer l'absence"}</button>` : ''}
    </form>`);
}
// Décès : retirer le patient du menu et arrêter sa fiche pilulier (cochés d'office, décochables)
function optionsDeces(x) {
  const t = tourneeById(x.tournee_id);
  const p = t?.patient_id ? patientById(t.patient_id) : null;
  return `${!t || t.actif ? `<label class="interrupteur"><input type="checkbox" name="deces_menu" checked><span>Retirer du menu des patients suivis</span></label>` : ''}
    ${p && p.statut !== 'arrete' ? `<label class="interrupteur"><input type="checkbox" name="deces_fiche" checked><span>Passer sa fiche pilulier en « Arrêté » (plus de rappels d'ordonnance)</span></label>` : ''}
    ${pansOuverts(x).length ? `<label class="interrupteur"><input type="checkbox" name="deces_pansements" checked><span>Terminer ${pansOuverts(x).length > 1 ? `ses ${pansOuverts(x).length} pansements` : 'son pansement'} en cours à la date du décès</span></label>` : ''}
    ${(S.absences || []).some((y) => y.tournee_id === x.tournee_id && !deces(y) && !y.retour && !y.transmise_le) ? '<p class="aide">Son absence en cours (sans date de retour) sera close par le décès sur la feuille de la secrétaire.</p>' : ''}`;
}
const pansOuverts = (x) => (S.pansements || []).filter((p) => x.tournee_id && p.tournee_id === x.tournee_id && !p.transmise_le && (!p.fin || p.fin > x.debut));

function lireAbsence(f) {
  const retour = val(f, 'motif') === 'deces' ? null : val(f, 'retour');
  return {
    tournee_id: val(f, 'tournee_id'), motif: val(f, 'motif'),
    debut: val(f, 'debut'), debut_moment: val(f, 'debut_moment'), debut_soin: val(f, 'debut_soin'),
    retour, retour_moment: retour ? val(f, 'retour_moment') : null, retour_soin: retour ? val(f, 'retour_soin') : null,
    remarque: val(f, 'remarque')
  };
}
function majResumeAbsence(f, e = null) {
  const a = lireAbsence(f);
  const d = deces(a);
  $$('.retour-precis', f).forEach((x) => { x.hidden = !a.retour; });
  $('.bloc-retour', f).hidden = d;
  $('.aide-deces', f).hidden = !d;
  $('.titre-depart', f).textContent = d ? 'Décès' : 'Départ';
  $('.lib-debut', f).textContent = d ? 'Le' : 'À partir du';
  const od = $('.options-deces', f);
  od.hidden = !d;
  if (e && ['motif', 'tournee_id', 'debut'].includes(e.target.name)) od.innerHTML = optionsDeces(a);
  const z = $('#resume-absence', f);
  if (!a.debut) { z.textContent = ''; return; }
  if (a.retour && a.retour < a.debut) { z.textContent = 'Le retour est avant le départ'; z.className = 'resume-absence txt-rouge'; return; }
  z.textContent = texteNonFacture(a);
  z.className = `resume-absence ${a.retour && soinsManques(a).aucun ? 'txt-orange' : ''}`;
}

// Liste du menu déroulant : patients vus chaque jour (indépendante des fiches pilulier)
function formListeTournee() {
  const liste = tourneeTriee();
  const lies = new Set(liste.map((t) => t.patient_id).filter(Boolean));
  const horsListe = S.patients.filter((p) => p.statut !== 'arrete' && !lies.has(p.id))
    .filter((p) => !liste.some((t) => t.nom.toUpperCase() === p.nom.toUpperCase() && normaliser(t.prenom) === normaliser(p.prenom)));
  ouvrirSheet('Patients suivis chaque jour', `
    <p class="aide">C'est la liste du menu déroulant des absences. Retirer un patient l'enlève du menu sans effacer ses absences passées.</p>
    <form data-form="tournee">
      <div class="deux">
        <label>Nom *<input name="nom" required autocapitalize="characters" autocomplete="off"></label>
        <label>Prénom<input name="prenom" autocomplete="off"></label>
      </div>
      <button class="btn primaire large" type="submit">＋ Ajouter à la liste</button>
    </form>
    ${horsListe.length ? `<h3>Fiches pilulier absentes de la liste</h3>${horsListe.map((p) => `<button class="ligne-liste bouton-liste" data-action="ajouter-tournee-patient" data-id="${p.id}">
      <div><strong>${esc(nomPatient(p))}</strong></div><span class="mini-action">Ajouter ›</span></button>`).join('')}` : ''}
    <h3>Dans la liste (${liste.filter((t) => t.actif).length})</h3>
    ${liste.map((t) => `<button class="ligne-liste bouton-liste" data-action="editer-tournee" data-id="${t.id}">
      <div><strong class="${t.actif ? '' : 'sous'}">${esc(nomTournee(t))}</strong>${t.actif ? '' : ' <span class="sous">(retiré du menu)</span>'}</div><span class="chevron">›</span></button>`).join('')}`);
}
function formTournee(t) {
  ouvrirSheet('Modifier le patient', `
    <form data-form="tournee" data-id="${t.id}">
      <div class="deux">
        <label>Nom *<input name="nom" required value="${esc(t.nom)}" autocapitalize="characters"></label>
        <label>Prénom<input name="prenom" value="${esc(t.prenom)}"></label>
      </div>
      <label class="interrupteur"><input type="checkbox" name="actif" ${t.actif ? 'checked' : ''}><span>Proposé dans le menu des absences</span></label>
      <button class="btn primaire large" type="submit">Enregistrer</button>
      <button class="btn large" type="button" data-action="liste-tournee">Retour à la liste</button>
    </form>`);
}
async function ajouterTournee(t) {
  const r = await api.saveTournee(t);
  S.tournee = [...(S.tournee || []).filter((x) => x.id !== r.id), r];
  return r;
}

// PDF de la liste en cours pour la secrétaire
function fabriquerPdfAbsences(liste, pans = []) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const L = 297, M = 12;
  const ACCENT = [38, 99, 140], GRIS = [95, 95, 95], VERT = [22, 120, 70], ORANGE = [180, 100, 0];
  doc.setFont('helvetica', 'bold'); doc.setFontSize(17); doc.setTextColor(...ACCENT);
  doc.text(txtPdf(`Feuille de facturation – ${fmt(today())}`), M, 16);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5); doc.setTextColor(...GRIS);
  doc.text(txtPdf(`${CONFIG.CABINET} · absences à ne pas facturer et pansements en cours`), M, 22);
  doc.text(txtPdf(`Envoyée par ${S.moi?.nom || ''}`), L - M, 16, { align: 'right' });
  const statut = (a) => (deces(a) ? 'DÉCÈS : arrêter toute facturation' : closeParDeces(a) ? `Décédé le ${jj(decesDe(a.tournee_id).debut)} : ne plus facturer` : rentre(a) ? 'Rentré' : a.retour ? `Absent, retour prévu le ${jj(a.retour)}` : 'Absence en cours');
  const titreBloc = (t, y) => { doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...ACCENT); doc.text(txtPdf(t), M, y); };
  const deja = (x) => (x.envoyee_le ? `déjà sur la liste du ${jj(localDate(x.envoyee_le))}` : 'nouveau');
  titreBloc('Patients absents : passages à ne pas facturer', 32);
  doc.autoTable({
    startY: 35, margin: { left: M, right: M },
    head: [['Patient', 'Motif', 'Départ', 'Retour', 'Passages à ne pas facturer', 'Statut', 'Remarque']],
    body: !liste.length ? [[{ content: 'Aucun patient absent.', colSpan: 7 }]] : liste.map((a) => [
      txtPdf(nomAbsence(a)), txtPdf(MOTIFS[a.motif]), txtPdf(texteDepart(a, true)), txtPdf(texteRetour(a, true)),
      txtPdf(texteNonFacture(a).replace(/^Ne pas facturer /, '')), txtPdf(statut(a)),
      txtPdf([deja(a), a.remarque].filter(Boolean).join(' · '))
    ]),
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, valign: 'middle', lineColor: [210, 210, 210], lineWidth: 0.2, textColor: 20 },
    headStyles: { fillColor: ACCENT, textColor: 255, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 45, fontStyle: 'bold' }, 1: { cellWidth: 25 }, 2: { cellWidth: 38 }, 3: { cellWidth: 38 }, 4: { cellWidth: 60, fontStyle: 'bold' }, 5: { cellWidth: 32 } },
    didParseCell: (h) => {
      if (h.section !== 'body' || h.column.index !== 5 || !liste.length) return;
      const a = liste[h.row.index];
      h.cell.styles.textColor = deces(a) || closeParDeces(a) ? [180, 35, 35] : rentre(a) ? VERT : a.retour ? 20 : ORANGE;
      h.cell.styles.fontStyle = 'bold';
    }
  });
  let yp = doc.lastAutoTable.finalY + 10;
  if (yp > 175) { doc.addPage(); yp = 18; }
  titreBloc('Pansements en cours : à facturer en plus des soins habituels', yp);
  const statutPan = (p) => (pansementFini(p) ? `Terminé le ${jj(p.fin)} : arrêter la facturation` : p.fin ? `Fin prévue le ${jj(p.fin)}` : 'En cours');
  doc.autoTable({
    startY: yp + 3, margin: { left: M, right: M },
    head: [['Patient', 'Pansement', 'Début', 'Fin', 'Statut', 'Remarque']],
    body: !pans.length ? [[{ content: 'Aucun pansement en cours.', colSpan: 6 }]] : pans.map((p) => [
      txtPdf(nomAbsence(p)), txtPdf(p.soin), fmt(p.debut), p.fin ? fmt(p.fin) : 'en cours', txtPdf(statutPan(p)), txtPdf(deja(p))
    ]),
    styles: { font: 'helvetica', fontSize: 9, cellPadding: 2, valign: 'middle', lineColor: [210, 210, 210], lineWidth: 0.2, textColor: 20 },
    headStyles: { fillColor: ACCENT, textColor: 255, fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 45, fontStyle: 'bold' }, 1: { cellWidth: 80 }, 2: { cellWidth: 24 }, 3: { cellWidth: 24 }, 4: { cellWidth: 60 } },
    didParseCell: (h) => {
      if (h.section !== 'body' || h.column.index !== 4 || !pans.length) return;
      const p = pans[h.row.index];
      h.cell.styles.textColor = pansementFini(p) ? [180, 35, 35] : 20;
      h.cell.styles.fontStyle = 'bold';
    }
  });
  const y = doc.lastAutoTable.finalY + 6;
  doc.setFontSize(8.5); doc.setTextColor(...GRIS);
  doc.text(doc.splitTextToSize(txtPdf("Départ « avant le soin » : le soin de ce moment n'a pas été fait. Retour « avant le soin » : le soin de ce moment a été fait. "
    + "Les passages indiqués sont inclus ; seuls les passages habituels du patient sont concernés. Pansements : à facturer jusqu'à la date de fin incluse. Ce qui est encore en cours figurera à nouveau sur la prochaine feuille."), L - 2 * M), M, Math.min(y, 196));
  return new File([doc.output('blob')], `Feuille secretaire ${fmt(today()).replace(/\//g, '-')}.pdf`, { type: 'application/pdf' });
}
// Partage avec résultat : 'envoye', 'annule' (feuille de partage fermée), 'refuse' (geste trop ancien sur iPhone), 'telecharge'
async function partagerPdfEtat(file, texte = '') {
  if (navigator.canShare?.({ files: [file] })) {
    const donnees = { files: [file], title: file.name.replace(/\.pdf$/, '') };
    if (texte && navigator.canShare({ ...donnees, text: texte })) donnees.text = texte; // WhatsApp : légende du PDF
    try { await navigator.share(donnees); return 'envoye'; }
    catch (e) { if (e.name === 'AbortError') return 'annule'; if (e.name !== 'NotAllowedError') throw e; return 'refuse'; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return 'telecharge';
}
async function suiteEnvoiAbsences(etat, liste, pans = []) {
  if (etat === 'annule') { toast("Envoi annulé : la liste n'a pas changé", 'info'); return; }
  if (etat === 'refuse') {
    S.envoiAbs = { file: S.envoiAbs?.file, texte: S.envoiAbs?.texte, liste, pans };
    ouvrirSheet('Feuille prête', `<p class="aide">${esc(S.envoiAbs.file.name)}</p><button class="btn primaire large btn-whatsapp" data-action="partager-absences-pret">Envoyer sur WhatsApp</button>`);
    return;
  }
  if (etat === 'telecharge' && !confirm("PDF enregistré. Confirmes-tu l'envoi à la secrétaire ? Les patients rentrés ou décédés et les pansements terminés sortiront de la liste en cours.")) return;
  fermerSheet();
  const archives = liste.filter(sortAuProchainEnvoi).map((a) => a.id);
  const finis = pans.filter(pansementFini).map((p) => p.id);
  if (liste.length) {
    const maj = new Map((await api.transmettreAbsences(liste.map((a) => a.id), archives, S.user.id)).map((a) => [a.id, a]));
    S.absences = S.absences.map((a) => maj.get(a.id) || a);
  }
  if (pans.length) {
    const maj = new Map((await api.transmettrePansements(pans.map((p) => p.id), finis, S.user.id)).map((p) => [p.id, p]));
    S.pansements = S.pansements.map((p) => maj.get(p.id) || p);
  }
  const n = archives.length + finis.length;
  toast(n ? `Feuille envoyée · ${n} ligne${n > 1 ? 's' : ''} retirée${n > 1 ? 's' : ''} de la liste` : 'Feuille envoyée');
  S.garderScroll = true; render();
}
// Message qui accompagne le PDF dans WhatsApp : l'essentiel lisible sans ouvrir le fichier,
// les nouveautés depuis la dernière feuille en premier
function resumeWhatsapp(liste, pans) {
  const nom = (x) => nomAbsence(x).replace(/\s+/g, ' ');
  const nf = (a) => texteNonFacture(a).replace(/^Ne pas facturer /, '').replace(/^Décès : plus aucun soin à facturer /, 'plus aucun soin ');
  const nouveau = (x) => (x.envoyee_le ? '' : ' 🆕');
  const lignes = [`*Feuille de facturation du ${fmt(today())}*`, `_Envoyée par ${S.moi?.nom || ''}_`];
  const morts = liste.filter((a) => deces(a));
  const autres = liste.filter((a) => !deces(a));
  if (morts.length) lignes.push('', '*✝ Décès : arrêter toute facturation*', ...morts.map((a) => `• ${nom(a)} : ${nf(a)}${nouveau(a)}`));
  if (autres.length) lignes.push('', '*Absences : ne pas facturer*', ...autres.map((a) => `• ${nom(a)} (${MOTIFS[a.motif].toLowerCase()}) : ${closeParDeces(a) ? `${nf(a)}` : sortAuProchainEnvoi(a) ? `rentré · ${nf(a)}` : nf(a)}${nouveau(a)}`));
  if (pans.length) lignes.push('', '*Pansements : à facturer en plus*', ...pans.map((p) => `• ${nom(p)} : ${p.soin} · ${pansementFini(p) ? `*terminé le ${jj(p.fin)}*` : p.fin ? `jusqu'au ${jj(p.fin)}` : `depuis le ${jj(p.debut)}`}${nouveau(p)}`));
  lignes.push('', '🆕 = nouveau depuis la dernière feuille · détail dans le PDF');
  return lignes.join('\n');
}
async function envoyerPdfAbsences() {
  const liste = enCoursListe(), pans = pansementsEnCours();
  if (!liste.length && !pans.length) { toast('Rien dans la liste en cours', 'info'); return; }
  if (!window.jspdf?.jsPDF?.API?.autoTable) { toast('Préparation du PDF…', 'info'); await prechargerPdf(); }
  const file = fabriquerPdfAbsences(liste, pans);
  const texte = resumeWhatsapp(liste, pans);
  S.envoiAbs = { file, texte, liste, pans };
  await suiteEnvoiAbsences(await partagerPdfEtat(file, texte), liste, pans);
}

// =====================================================================
// Sauvegarde complète : données + scans dans un ZIP, rappel hebdomadaire
// =====================================================================
// Sauvegarde automatique du NAS (chaque nuit) : quand elle est installée, elle remplace le rappel du ZIP hebdomadaire
const nasInstalle = () => !!S.nas?.dernier;
const nasEnRetard = () => nasInstalle() && (!S.nas.dernierOk || Date.now() - new Date(S.nas.dernierOk.created_at).getTime() > 48 * 36e5);
const quandCourt = (iso) => { const d = new Date(iso); const j = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0)) / 864e5);
  return `${j === 0 ? "aujourd'hui" : j === 1 ? 'hier' : `le ${fmt(ymd(d))}`} à ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`; };
function texteNas() {
  if (!nasInstalle()) return 'Sauvegarde automatique du NAS : pas encore installée';
  const o = S.nas.dernierOk, d = S.nas.dernier;
  if (!o) return `Sauvegarde automatique du NAS en échec (${quandCourt(d.created_at)}${d.message ? ` : ${d.message}` : ''})`;
  const base = `Sauvegarde automatique ${quandCourt(o.created_at)} · ${o.fichiers ?? 0} scans · ${o.taille_mo ?? 0} Mo`;
  return d.id !== o.id ? `${base} · échec ${quandCourt(d.created_at)}${d.message ? ` (${d.message})` : ''}` : base;
}
const sauvegardeEnRetard = () => !api?.demo && !S.horsLigne && !nasInstalle() && (!S.sauvegarde.quand || Date.now() - new Date(S.sauvegarde.quand).getTime() > 7 * 864e5);
function texteSauvegarde() {
  const q = S.sauvegarde.quand;
  if (!q) return 'Aucune sauvegarde complète pour l\'instant';
  const j = Math.floor((Date.now() - new Date(q).getTime()) / 864e5);
  return `Dernière sauvegarde ${j === 0 ? "aujourd'hui" : j === 1 ? 'hier' : `il y a ${j} jours`}${S.sauvegarde.par ? ` par ${S.membres.get(S.sauvegarde.par) || 'un membre'}` : ''}`;
}
const nomFichier = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80) || 'sans-nom';
const csv = (lignes) => '\ufeff' + lignes.map((l) => l.map((v) => {
  const x = v === null || v === undefined ? '' : String(v);
  return /[;"\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x;
}).join(';')).join('\r\n');

async function construireSauvegarde(progres) {
  progres('Lecture des données…');
  const d = await api.exportAll();
  const pat = new Map(d.patients.map((p) => [p.id, p]));
  const fichiers = [];
  fichiers.push({ nom: 'LISEZMOI.txt', contenu: [
    `Sauvegarde complète – Cabinet (traitements et piluliers) – ${new Date().toLocaleString('fr-FR')}`, '',
    'traitements.csv : tous les traitements (ouvrir avec Excel ou Numbers), un médicament par ligne.',
    'ordonnances.csv : la liste des ordonnances et leurs fichiers.',
    'scans/ : les ordonnances scannées, rangées par patient.',
    'courriers/ : les courriers de sortie scannés, rangés par patient.',
    'donnees.json : la copie intégrale (fiches, traitements, ordonnances, pharmacies, historique) pour restaurer l\'appli.', '',
    'Les codes des boîtes à clés ne sont volontairement pas dans ce fichier (non chiffré) : ils sont dans la sauvegarde de nuit du NAS.', ''
  ].join('\r\n') });
  fichiers.push({ nom: 'donnees.json', contenu: JSON.stringify(d, null, 1) });
  const nomP = (id) => { const p = pat.get(id); return p ? `${p.nom.toUpperCase()} ${p.prenom || ''}`.trim() : 'Patient supprimé'; };
  fichiers.push({ nom: 'traitements.csv', contenu: csv([
    ['Patient', 'Né(e) le', 'Statut patient', 'Médicament', 'Dosage', 'Forme', 'Matin', 'Midi', 'Soir', 'Nuit', 'Jours', 'Si besoin', 'Hors pilulier', 'Géré par le patient', 'Début', 'Fin', 'Consignes', 'En cours'],
    ...d.lignes.slice().sort((a, b) => nomP(a.patient_id).localeCompare(nomP(b.patient_id)) || ordreLigne(a) - ordreLigne(b)).map((l) => {
      const p = pat.get(l.patient_id) || {};
      return [nomP(l.patient_id), p.date_naissance ? fmt(p.date_naissance) : '', STATUTS[p.statut] || '',
        l.medicament, l.dosage, l.forme, q(l.matin), q(l.midi), q(l.soir), q(l.coucher), joursTexte(l), l.si_besoin,
        l.hors_pilulier ? 'oui' : '', l.gere_patient ? 'oui' : '', l.date_debut ? fmt(l.date_debut) : '', l.date_fin ? fmt(l.date_fin) : '', l.consignes, l.actif ? 'oui' : 'arrêté'];
    })
  ]) });
  const scans = [];
  const lignesOrdo = [['Patient', 'Date', 'Prescripteur', 'Valable jusqu\'au', 'Archivée', 'Fichiers']];
  for (const o of d.ordonnances.slice().sort((a, b) => nomP(a.patient_id).localeCompare(nomP(b.patient_id)) || String(a.date_prescription).localeCompare(String(b.date_prescription)))) {
    const pages = pagesDe(o);
    const noms = pages.map((path, i) => `scans/${nomFichier(nomP(o.patient_id))}/${o.date_prescription || 'sans-date'} ${nomFichier(o.prescripteur || 'ordonnance')}${pages.length > 1 ? ` p${i + 1}` : ''}.${path.endsWith('.pdf') ? 'pdf' : 'jpg'}`);
    pages.forEach((path, i) => scans.push({ path, nom: noms[i] }));
    lignesOrdo.push([nomP(o.patient_id), o.date_prescription ? fmt(o.date_prescription) : '', o.prescripteur, o.date_fin ? fmt(o.date_fin) : '', o.archivee ? 'oui' : '', noms.join(' | ')]);
  }
  fichiers.push({ nom: 'ordonnances.csv', contenu: csv(lignesOrdo) });
  for (const c of d.courriers || []) {
    const pages = c.pages || [];
    pages.forEach((path, i) => scans.push({ path, nom: `courriers/${nomFichier(nomP(c.patient_id))}/${c.date_courrier || 'sans-date'} ${nomFichier(c.etablissement || 'courrier')}${pages.length > 1 ? ` p${i + 1}` : ''}.${path.endsWith('.pdf') ? 'pdf' : 'jpg'}` }));
  }
  const vus = new Set();
  let manquants = 0;
  for (const [i, x] of scans.entries()) {
    progres(`Scans : ${i + 1} sur ${scans.length}…`);
    let nom = x.nom;
    for (let k = 2; vus.has(nom); k++) nom = x.nom.replace(/(\.\w+)$/, ` (${k})$1`);
    vus.add(nom);
    try {
      const rep = await fetch(await urlPhoto(x.path));
      if (!rep.ok) throw new Error(rep.status);
      fichiers.push({ nom, contenu: await rep.blob() });
    } catch { manquants++; }
  }
  progres('Création du fichier…');
  const zip = await creerZip(fichiers);
  return { zip, nbScans: scans.length - manquants, manquants, nbPatients: d.patients.length };
}

async function lancerSauvegarde() {
  ouvrirSheet('Sauvegarde complète', `<div id="etat-sauvegarde"><p class="progression"><span class="roue"></span>Préparation…</p></div>`);
  const zone = () => $('#etat-sauvegarde');
  try {
    const r = await construireSauvegarde((m) => { if (zone()) zone().innerHTML = `<p class="progression"><span class="roue"></span>${esc(m)}</p>`; });
    if (!zone()) return;
    const fichier = new File([r.zip], `sauvegarde-piluliers-${today()}.zip`, { type: 'application/zip' });
    S.fichierSauvegarde = fichier;
    zone().innerHTML = `<div class="bandeau vert">Prêt : ${r.nbPatients} patient${r.nbPatients > 1 ? 's' : ''}, ${r.nbScans} scan${r.nbScans > 1 ? 's' : ''} · ${(fichier.size / 1048576).toFixed(1).replace('.', ',')} Mo</div>
      ${r.manquants ? `<div class="bandeau orange">${r.manquants} scan${r.manquants > 1 ? 's' : ''} introuvable${r.manquants > 1 ? 's' : ''} (fichier supprimé ou réseau coupé).</div>` : ''}
      <button class="btn primaire large" data-action="enregistrer-sauvegarde">Enregistrer le fichier</button>
      <p class="aide">Sur iPhone : choisis « Enregistrer dans Fichiers », puis range-le sur le NAS ou un Drive.</p>`;
  } catch (e) {
    if (zone()) zone().innerHTML = `<div class="bandeau rouge">La sauvegarde a échoué : ${esc(e.message || String(e))}</div>`;
  }
}

async function enregistrerSauvegarde() {
  const f = S.fichierSauvegarde;
  if (!f) throw new Error('Relance la sauvegarde');
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    try { await navigator.share({ files: [f], title: f.name }); }
    catch (e) { if (e.name === 'AbortError') return; throw e; }
  } else {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  try { await api.noterSauvegarde(); S.sauvegarde = { quand: new Date().toISOString(), par: S.user.id }; } catch { /* le fichier est fait */ }
  S.fichierSauvegarde = null;
  fermerSheet();
  toast('Sauvegarde enregistrée');
  render();
}

// =====================================================================
// Ordonnances scannées : accès rapide, pages, visionneuse
// =====================================================================
// Ordonnances en cours que la nouvelle remplace : cochées par défaut si même médecin (ou médecin inconnu)
function blocArchivage(patientId, prescripteur) {
  const anciennes = patientId && patientId !== 'nouveau' ? ordonnancesDe(patientId).filter((o) => !o.archivee) : [];
  if (!anciennes.length) return '';
  const cle = clePrescripteur(prescripteur);
  return `<fieldset class="archivage"><h3>Ordonnances remplacées</h3>
    <p class="aide">Cochées = archivées à l'enregistrement : leurs alertes de renouvellement s'arrêtent.</p>
    ${anciennes.map((o) => { const c = clePrescripteur(o.prescripteur); return `<label class="interrupteur"><input type="checkbox" name="archiver" value="${o.id}" ${!c || !cle || c === cle ? 'checked' : ''}>
      <span>${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''}${o.date_fin ? ` · fin le ${fmt(o.date_fin)}` : ''}</span></label>`; }).join('')}
  </fieldset>`;
}
function majArchivage(f) {
  const z = f?.querySelector('#zone-archivage');
  if (!z) return;
  const pid = f.dataset.form === 'scan' ? S.scan?.patientId : f.dataset.patient;
  z.innerHTML = blocArchivage(pid, f.prescripteur?.value);
}
async function archiverCochees(f) {
  const ids = $$('input[name=archiver]:checked', f).map((c) => c.value);
  for (const id of ids) await api.saveOrdonnance({ id, archivee: true });
  return ids.length;
}

// Accès direct au dernier courrier de sortie (le choix des autres se fait dans la visionneuse)
function boutonCourrier(id) {
  const cs = courriersDe(id).filter((c) => (c.pages || []).length);
  if (!cs.length) return `<button class="btn" data-action="nouveau-courrier" data-patient="${id}">${ICON.courrier} Courrier</button>`;
  return `<button class="btn" data-action="voir-courrier" data-id="${cs[0].id}">${ICON.courrier} Courrier${cs.length > 1 ? `<span class="pastille">${cs.length}</span>` : ''}</button>`;
}
function boutonOrdo(id) {
  const docs = ordosScannees(id);
  if (!docs.length) return `<button class="btn" data-action="nouvelle-ordonnance" data-patient="${id}">${ICON.ordo} Ranger l'ordo.</button>`;
  const enCours = docs.filter((o) => !o.archivee).length;
  return `<button class="btn" data-action="voir-ordonnance" data-patient="${id}">${ICON.ordo} Ordonnance${enCours > 1 ? `<span class="pastille">${enCours}</span>` : ''}</button>`;
}
const iconeOrdo = (id) => (ordosScannees(id).length
  ? `<button class="btn-icone" data-action="voir-ordonnance" data-patient="${id}" aria-label="Voir l'ordonnance scannée">${ICON.ordo}</button>` : '');

const vignettePage = (path, n) => (path.endsWith('.pdf')
  ? `<span class="vignette petite pdf">PDF</span>`
  : `<span class="vignette petite"><img data-photo="${esc(path)}" alt="Page ${n}"></span>`);

function blocPages() {
  const pf = S.pagesForm || { nouvelles: [], retirees: new Set() };
  const existantes = (pf.ordo?.pages_sup || []).filter((x) => !pf.retirees.has(x));
  const debut = 2;
  const lignes = [
    ...existantes.map((path, i) => `<div class="page-ligne">${vignettePage(path, debut + i)}<span>Page ${debut + i}</span>
      <button type="button" class="lien petit rouge" data-action="retirer-page" data-path="${esc(path)}">Retirer</button></div>`),
    ...pf.nouvelles.map((file, i) => `<div class="page-ligne">${file.type === 'application/pdf'
      ? '<span class="vignette petite pdf">PDF</span>' : `<span class="vignette petite"><img src="${URL.createObjectURL(file)}" alt=""></span>`}
      <span>Page ${debut + existantes.length + i} <small class="sous">à enregistrer</small></span>
      <button type="button" class="lien petit rouge" data-action="retirer-page" data-i="${i}">Retirer</button></div>`)
  ];
  return `${lignes.join('')}
    <label class="photo-pick secondaire"><input type="file" name="page_sup" accept="image/*,application/pdf" multiple><span>＋ Ajouter une page (verso, 2ᵉ feuille…)</span></label>`;
}

async function pagesSupFinales(pid, ancienne) {
  const pf = S.pagesForm || { nouvelles: [], retirees: new Set() };
  const gardees = (ancienne?.pages_sup || []).filter((x) => !pf.retirees.has(x));
  const ajoutees = [];
  for (const file of pf.nouvelles) ajoutees.push(await api.uploadPhoto(await compresser(file), `ordonnances/${pid}`));
  return [...gardees, ...ajoutees];
}

function ouvrirVisionneuse(patientId, ordoId) {
  const docs = ordosScannees(patientId);
  if (!docs.length) { toast('Aucune ordonnance scannée pour ce patient', 'info'); return; }
  S.visio = { patientId, ordo: docs.some((o) => o.id === ordoId) ? ordoId : docs[0].id };
  let racine = $('#visio-root');
  if (!racine) { racine = document.createElement('div'); racine.id = 'visio-root'; document.body.appendChild(racine); }
  document.body.classList.add('visio-ouverte');
  rendreVisionneuse();
}
function fermerVisionneuse() {
  if (!S.visio) return;
  S.visio = null;
  const r = $('#visio-root');
  if (r) r.innerHTML = '';
  document.body.classList.remove('visio-ouverte');
  if (S.majEnAttente) setTimeout(appliquerMaj, 0);
}
function rendreVisionneuse() {
  const v = S.visio;
  if (v.type === 'courrier') return rendreVisionneuseCourrier();
  const p = patientById(v.patientId);
  const docs = ordosScannees(v.patientId);
  const o = docs.find((x) => x.id === v.ordo) || docs[0];
  const pages = pagesDe(o);
  const etat = o.archivee ? 'archivée' : o.date_fin ? (o.date_fin < today() ? `échue le ${fmt(o.date_fin)}` : `valable jusqu'au ${fmt(o.date_fin)}`) : 'validité non précisée';
  $('#visio-root').innerHTML = `
    <div class="visio" role="dialog" aria-label="Ordonnance scannée">
      <header class="visio-tete">
        <div><b>${esc(nomPatient(p))}</b><small>Ordonnance du ${fmt(o.date_prescription)}${o.prescripteur ? ` · ${esc(o.prescripteur)}` : ''} · ${esc(etat)}</small></div>
        <button class="btn-icone" data-action="fermer-visio" aria-label="Fermer">✕</button>
      </header>
      ${docs.length > 1 ? `<nav class="visio-choix">${docs.map((x) => `<button class="filtre ${x.id === o.id ? 'actif' : ''} ${x.archivee ? 'archivee' : ''}" data-action="visio-choix" data-ordo="${x.id}">${fmtCourt(x.date_prescription)}${x.prescripteur ? ` · ${esc(x.prescripteur)}` : ''}${x.archivee ? ' · archivée' : ''}</button>`).join('')}</nav>` : ''}
      <div class="visio-pages" id="visio-pages">
        ${pages.map((path, i) => `<figure class="visio-page" data-page="${i}">
          ${pages.length > 1 ? `<figcaption>Page ${i + 1} / ${pages.length}</figcaption>` : ''}
          ${path.endsWith('.pdf') ? `<div class="visio-pdf" data-pdf="${esc(path)}"><p class="progression"><span class="roue"></span>Ouverture du PDF…</p></div>`
            : `<img data-photo="${esc(path)}" alt="Ordonnance, page ${i + 1}">`}
          <button class="lien petit" data-action="visio-agrandir" data-path="${esc(path)}">Ouvrir en plein écran (zoom)</button>
        </figure>`).join('')}
      </div>
      <footer class="visio-pied">
        <button class="btn" data-action="visio-modifier">Modifier</button>
        <button class="btn primaire" data-action="visio-envoyer">Envoyer à la pharmacie</button>
      </footer>
    </div>`;
  chargerPhotos();
  const largeur = Math.min(($('#visio-pages')?.clientWidth || 360) - 24, 900);
  $$('#visio-root [data-pdf]').forEach(async (z) => {
    try {
      const url = await urlPhoto(z.dataset.pdf);
      const n = await rendrePdf(url, z, largeur);
      z.querySelector('.progression')?.remove();
      if (!n) z.innerHTML = '<p class="sous">PDF vide.</p>';
    } catch (e) {
      z.innerHTML = `<p class="sous">Aperçu impossible (${esc(e.message)}). Utilise « Ouvrir en plein écran ».</p>`;
    }
  });
}

// =====================================================================
// Courriers de sortie : scannés page par page, rangés sur la fiche du patient
// =====================================================================
function sectionCourriers(id) {
  const cs = courriersDe(id);
  return `<section class="carte">
    <div class="titre-section"><h2>Courriers de sortie${cs.length ? ` <span class="compteur">${cs.length}</span>` : ''}</h2><button class="btn petit primaire" data-action="nouveau-courrier" data-patient="${id}">＋ Scanner</button></div>
    ${cs.length ? cs.map((c) => { const pg = c.pages || []; return `
      <div class="ordo">
        ${pg.length ? `<button class="vignette ${pg[0].endsWith('.pdf') ? 'pdf' : ''}" data-action="voir-courrier" data-id="${c.id}" aria-label="Afficher le courrier">${pg[0].endsWith('.pdf') ? 'PDF' : `<img data-photo="${esc(pg[0])}" alt="">`}${pg.length > 1 ? `<span class="nb-pages">${pg.length} p.</span>` : ''}</button>`
          : `<button class="vignette vide-photo" data-action="editer-courrier" data-id="${c.id}" aria-label="Ajouter le scan">＋</button>`}
        <div class="ordo-txt" data-action="${pg.length ? 'voir-courrier' : 'editer-courrier'}" data-id="${c.id}">
          <strong>${fmt(c.date_courrier)}${c.etablissement ? ` · ${esc(c.etablissement)}` : ''}</strong>
          ${c.remarque ? `<div class="sous">${esc(c.remarque)}</div>` : ''}
          <div class="sous">${pg.length} page${pg.length > 1 ? 's' : ''}${c.created_by ? ` · rangé par ${esc(quiEst(c.created_by))}` : ''}</div>
        </div>
      </div>`; }).join('') : '<p class="vide">Aucun courrier. Touche « Scanner » au retour d\'hospitalisation pour garder le courrier de sortie sous la main.</p>'}
  </section>`;
}

function blocPagesCourrier() {
  const cf = S.courrierForm || { c: null, nouvelles: [], retirees: new Set() };
  const existantes = (cf.c?.pages || []).filter((x) => !cf.retirees.has(x));
  const lignes = [
    ...existantes.map((path, i) => `<div class="page-ligne">${vignettePage(path, i + 1)}<span>Page ${i + 1}</span>
      <button type="button" class="lien petit rouge" data-action="retirer-page-courrier" data-path="${esc(path)}">Retirer</button></div>`),
    ...cf.nouvelles.map((file, i) => `<div class="page-ligne">${file.type === 'application/pdf'
      ? '<span class="vignette petite pdf">PDF</span>' : `<span class="vignette petite"><img src="${URL.createObjectURL(file)}" alt=""></span>`}
      <span>Page ${existantes.length + i + 1} <small class="sous">à enregistrer</small></span>
      <button type="button" class="lien petit rouge" data-action="retirer-page-courrier" data-i="${i}">Retirer</button></div>`)
  ];
  const n = existantes.length + cf.nouvelles.length;
  return `${lignes.join('')}
    <label class="photo-pick ${n ? 'secondaire' : ''}"><input type="file" name="courrier_pages" accept="image/*,application/pdf" multiple><span>${n ? '＋ Ajouter une page' : 'Photographier le courrier ou choisir un fichier (photo, PDF)'}</span></label>`;
}

function formCourrier(patientId, c = null) {
  const x = c || { date_courrier: today() };
  S.courrierForm = { c, nouvelles: [], retirees: new Set() };
  ouvrirSheet(c ? 'Modifier le courrier' : 'Courrier de sortie', `
    <form data-form="courrier" data-id="${c?.id || ''}" data-patient="${patientId}">
      <div id="pages-courrier">${blocPagesCourrier()}</div>
      <p class="aide">Une photo par page : touche « Ajouter une page » pour la suivante.</p>
      <label>Date du courrier *<input name="date_courrier" type="date" required value="${esc(x.date_courrier)}" max="${today()}"></label>
      <label>Établissement / service<input name="etablissement" value="${esc(x.etablissement)}" list="dl-etab" placeholder="ex. CH Lens, cardiologie"></label>
      ${datalist('dl-etab', (S.courriers || []).map((y) => y.etablissement))}
      <label>Remarque<input name="remarque" value="${esc(x.remarque)}" placeholder="ex. changement de traitement, RDV de contrôle"></label>
      <button class="btn primaire large" type="submit">Enregistrer</button>
      ${c ? `<button class="btn danger large" type="button" data-action="supprimer-courrier" data-id="${c.id}">Supprimer</button>` : ''}
    </form>`);
  chargerPhotos();
}

function ouvrirVisionneuseCourrier(id) {
  const c = (S.courriers || []).find((x) => x.id === id);
  if (!c || !(c.pages || []).length) { toast('Courrier non scanné', 'info'); return; }
  S.visio = { type: 'courrier', patientId: c.patient_id, courrier: id };
  let racine = $('#visio-root');
  if (!racine) { racine = document.createElement('div'); racine.id = 'visio-root'; document.body.appendChild(racine); }
  document.body.classList.add('visio-ouverte');
  rendreVisionneuse();
}
// Pages d'un document dans la visionneuse (photos et PDF), communes aux ordonnances et aux courriers
function rendrePagesVisio(pages, nature) {
  return pages.map((path, i) => `<figure class="visio-page" data-page="${i}">
    ${pages.length > 1 ? `<figcaption>Page ${i + 1} / ${pages.length}</figcaption>` : ''}
    ${path.endsWith('.pdf') ? `<div class="visio-pdf" data-pdf="${esc(path)}"><p class="progression"><span class="roue"></span>Ouverture du PDF…</p></div>`
      : `<img data-photo="${esc(path)}" alt="${nature}, page ${i + 1}">`}
    <button class="lien petit" data-action="visio-agrandir" data-path="${esc(path)}">Ouvrir en plein écran (zoom)</button>
  </figure>`).join('');
}
function rendreVisionneuseCourrier() {
  const v = S.visio;
  const p = patientById(v.patientId);
  const docs = courriersDe(v.patientId).filter((x) => (x.pages || []).length);
  const c = docs.find((x) => x.id === v.courrier) || docs[0];
  if (!c) { fermerVisionneuse(); return; }
  $('#visio-root').innerHTML = `
    <div class="visio" role="dialog" aria-label="Courrier de sortie">
      <header class="visio-tete">
        <div><b>${esc(nomPatient(p))}</b><small>Courrier de sortie du ${fmt(c.date_courrier)}${c.etablissement ? ` · ${esc(c.etablissement)}` : ''}</small></div>
        <button class="btn-icone" data-action="fermer-visio" aria-label="Fermer">✕</button>
      </header>
      ${docs.length > 1 ? `<nav class="visio-choix">${docs.map((x) => `<button class="filtre ${x.id === c.id ? 'actif' : ''}" data-action="visio-choix-courrier" data-id="${x.id}">${fmtCourt(x.date_courrier)}${x.etablissement ? ` · ${esc(x.etablissement)}` : ''}</button>`).join('')}</nav>` : ''}
      <div class="visio-pages" id="visio-pages">${rendrePagesVisio(c.pages, 'Courrier')}</div>
      <footer class="visio-pied">
        <button class="btn" data-action="visio-modifier-courrier">Modifier</button>
        <button class="btn primaire" data-action="partager-courrier">Partager</button>
      </footer>
    </div>`;
  chargerPhotos();
  rendrePdfsVisio();
}
function rendrePdfsVisio() {
  const largeur = Math.min(($('#visio-pages')?.clientWidth || 360) - 24, 900);
  $$('#visio-root [data-pdf]').forEach(async (z) => {
    try {
      const url = await urlPhoto(z.dataset.pdf);
      const n = await rendrePdf(url, z, largeur);
      z.querySelector('.progression')?.remove();
      if (!n) z.innerHTML = '<p class="sous">PDF vide.</p>';
    } catch (e) {
      z.innerHTML = `<p class="sous">Aperçu impossible (${esc(e.message)}). Utilise « Ouvrir en plein écran ».</p>`;
    }
  });
}
// Partage du courrier (au médecin, à une collègue…) par la feuille de partage du téléphone
async function partagerCourrier(id) {
  const c = S.courriers.find((x) => x.id === id);
  const p = patientById(c.patient_id);
  const base = `courrier-sortie-${normaliser(`${p.nom} ${p.prenom}`).replace(/[^a-z0-9]+/g, '-')}-${c.date_courrier}`;
  const fichiers = [];
  for (const [i, path] of c.pages.entries()) {
    const blob = await (await fetch(await urlPhoto(path))).blob();
    const pdf = path.endsWith('.pdf');
    fichiers.push(new File([blob], `${base}${c.pages.length > 1 ? `-p${i + 1}` : ''}.${pdf ? 'pdf' : 'jpg'}`, { type: pdf ? 'application/pdf' : 'image/jpeg' }));
  }
  if (navigator.canShare?.({ files: fichiers })) {
    try { await navigator.share({ files: fichiers, title: `Courrier de sortie – ${nomPatient(p)}` }); } catch (e) { if (e.name !== 'AbortError') throw e; }
    return;
  }
  for (const f of fichiers) await partagerFichier(f);
}

// =====================================================================
// Photos
// =====================================================================
async function urlPhoto(path) {
  // Les liens signés durent 1 h : on les renouvelle au bout de 50 min
  const c = S.photos.get(path);
  if (c && Date.now() - c.t < 50 * 60e3) return c.url;
  try {
    const url = await api.photoUrl(path);
    S.photos.set(path, { url, t: Date.now() });
    return url;
  } catch (e) {
    if (api.demo) throw e;
    return c?.url || `${CONFIG.SUPABASE_URL}/storage/v1/object/sign/documents/${path}`;
  }
}
// Molécule (DCI) de chaque ligne, d'après la base officielle : sert à reconnaître la boîte du générique
const cleLigneMol = (l) => `${l.id}|${l.medicament}|${l.dosage || ''}`;
async function chargerMolecules() {
  try {
    const sansCis = S.lignes.filter((l) => !l.cis && l.medicament && !S.cisDeduit.has(cleLigneMol(l)));
    if (sansCis.length) {
      const r = await api.reconnaitre(sansCis.map((l) => `${l.medicament} ${l.dosage || ''}`));
      sansCis.forEach((l) => S.cisDeduit.set(cleLigneMol(l), null));
      r.forEach((t) => { const l = sansCis[t.ligne - 1]; if (l && !S.cisDeduit.get(cleLigneMol(l))) S.cisDeduit.set(cleLigneMol(l), t.cis); });
    }
    const manquants = [...new Set(S.lignes.map(cisLigne).filter((c) => c && !S.molecules.has(c)))];
    if (!manquants.length) return;
    const res = await api.molecules(manquants);
    manquants.forEach((c) => S.molecules.set(c, ''));
    res.forEach((m) => S.molecules.set(m.cis, moleculeLisible(m.substances)));
    if (res.length) appliquerMaj();
  } catch { /* affichage facultatif */ }
}
const cisLigne = (l) => l.cis || S.cisDeduit.get(cleLigneMol(l)) || null;
function moleculeLisible(substances) {
  const SELS = /^(?:(?:mono|di|tri|hemi|hémi|sesqui)?(?:chlorhydrate|fumarate|hémifumarate|hemifumarate|maléate|maleate|bésilate|besilate|bésylate|tartrate|succinate|sulfate|phosphate|acétate|acetate|citrate|mésilate|mesilate|bromhydrate|lactate|hyclate|carbonate|oxyde|valérate|propionate|dipropionate|furoate|nitrate|gluconate|chlorure|potassium|sodium|calcium|magnésium|magnesium)s?\s+(?:de\s+|d['’]\s*))+/i;
  const SUFFIXES = /\s+(?:sodique|potassique|calcique|magnésique|monohydraté(?:e)?|dihydraté(?:e)?|trihydraté(?:e)?|hémihydraté(?:e)?|anhydre|base)(?=\s|$)/gi;
  const morceaux = String(substances || '').split(/\s*\+\s*/).map((x) => x
    .replace(/,.*$/, '')
    .replace(/\s+\d[\d\s.,]*\s*(?:mg|g|µg|microgrammes?|ui|ml|%|mmol|unités?)?\b.*$/i, '')
    .replace(/^concentrat\s+de\s+/i, '')
    .replace(SELS, '')
    .replace(SUFFIXES, '')
    .trim().toLowerCase()).filter(Boolean);
  return [...new Set(morceaux)].join(' + ');
}
// Rien à afficher quand le nom porte déjà la molécule (Bisoprolol → bisoprolol)
function moleculeDe(l) {
  const m = S.molecules.get(cisLigne(l));
  if (!m) return '';
  const premier = normaliser(l.medicament || '').split(/[^a-z0-9]+/)[0] || '';
  return premier.length > 3 && normaliser(m).includes(premier) ? '' : m;
}

function chargerPhotos() {
  $$('img[data-photo]').forEach(async (img) => {
    try { img.src = await urlPhoto(img.dataset.photo); } catch { /* vignette absente */ }
  });
}
async function compresser(file) {
  if (file.type === 'application/pdf') return file;
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return file; } // format non décodable ici : on garde l'original
  const r = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * r); cv.height = Math.round(bmp.height * r);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.8));
}

// =====================================================================
// Verrou Face ID (WebAuthn, propre à l'appareil)
// =====================================================================
const CLE_VERROU = 'piluliers-verrou';
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const deb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const verrouActif = () => !!localStorage.getItem(CLE_VERROU);

async function activerVerrou() {
  if (!window.PublicKeyCredential || !(await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())) {
    throw new Error("Face ID n'est pas disponible dans ce navigateur");
  }
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    rp: { name: 'Cabinet' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: S.user.email, displayName: S.moi.nom },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000, attestation: 'none'
  } });
  localStorage.setItem(CLE_VERROU, b64(cred.rawId));
}
async function deverrouiller() {
  await navigator.credentials.get({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    allowCredentials: [{ type: 'public-key', id: deb64(localStorage.getItem(CLE_VERROU)) }],
    userVerification: 'required', timeout: 60000
  } });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { S.masqueLe = Date.now(); return; }
  if (S.masqueLe && Date.now() - S.masqueLe > 15e3) (S.horsLigne ? reconnecter() : majArrierePlan()); // retour dans l'appli : on recharge
  if (S.moi && !api?.demo && verrouActif() && S.masqueLe && Date.now() - S.masqueLe > 3 * 60e3) { S.verrouille = true; S.essaiAuto = false; render(); }
});

// =====================================================================
// Actions (clics)
// =====================================================================
const ACTIONS = {
  'fermer-sheet': () => fermerSheet(),
  rafraichir: () => (S.horsLigne ? reconnecter().then(() => toast(S.horsLigne ? 'Toujours hors ligne' : 'À jour', S.horsLigne ? 'err' : ''))
    : rafraichir().then(() => toast('À jour'))),
  filtre: (d) => { S.filtre = d.f; render(); },
  'auth-mode': (d) => { S.authMode = d.mode; S.authMessage = ''; render(); },
  demo: async () => { api = createDemoApi(); await api.signIn(); await connecte(await api.session()); location.hash = '#/accueil'; },
  deconnexion: async () => {
    if (!confirm('Se déconnecter ?')) return;
    const etaitDemo = api.demo;
    S.arretEcoute?.(); S.arretEcoute = null;
    try { localStorage.removeItem(CLE_COPIE); if ('caches' in window) await caches.delete('piluliers-docs-v1'); } catch { /* rien à effacer */ }
    try { await api.signOut(); } catch { /* hors ligne */ }
    reinitialiser();
    if (etaitDemo && S.configure) initApiReelle();
    location.hash = ''; render();
  },
  'nouveau-patient': () => formPatient(),
  'nouvelle-absence': (d) => formAbsence(null, d.tournee || ''),
  'nouveau-deces': () => formAbsence(null, '', 'deces'),

  'editer-absence': (d) => { const a = (S.absences || []).find((x) => x.id === d.id); if (a) formAbsence(a); },
  'supprimer-absence': async (d) => {
    const a = (S.absences || []).find((x) => x.id === d.id);
    if (!a || !confirm(`Supprimer l'absence de ${nomAbsence(a)} (${MOTIFS[a.motif].toLowerCase()} du ${fmt(a.debut)}) ?`)) return;
    await api.deleteAbsence(a.id);
    S.absences = S.absences.filter((x) => x.id !== a.id);
    toast('Absence supprimée'); S.garderScroll = true; render();
  },
  'pdf-absences': () => envoyerPdfAbsences(),
  'nouveau-pansement': () => formPansement(),
  'editer-pansement': (d) => { const p = (S.pansements || []).find((x) => x.id === d.id); if (p) formPansement(p); },
  'supprimer-pansement': async (d) => {
    const p = (S.pansements || []).find((x) => x.id === d.id);
    if (!p || !confirm(`Supprimer le pansement de ${nomAbsence(p)} ? Pour un pansement arrêté, indique plutôt sa date de fin.`)) return;
    await api.deletePansement(p.id);
    S.pansements = S.pansements.filter((x) => x.id !== p.id);
    toast('Pansement supprimé'); S.garderScroll = true; render();
  },
  'remettre-pansement': async (d) => {
    const r = await api.savePansement({ id: d.id, transmise_le: null, transmise_par: null });
    S.pansements = S.pansements.map((p) => (p.id === r.id ? r : p));
    toast('Remis dans la liste en cours'); S.garderScroll = true; render();
  },
  'partager-absences-pret': async () => { if (S.envoiAbs?.file) await suiteEnvoiAbsences(await partagerPdfEtat(S.envoiAbs.file, S.envoiAbs.texte), S.envoiAbs.liste, S.envoiAbs.pans); },
  'remettre-absence': async (d) => {
    const r = await api.saveAbsence({ id: d.id, transmise_le: null, transmise_par: null });
    S.absences = S.absences.map((a) => (a.id === r.id ? r : a));
    toast('Remise dans la liste en cours'); S.garderScroll = true; render();
  },
  'voir-code': (d) => montrerCode(d.id),
  'nouveau-code': (d) => { const p = d.patient && patientById(d.patient); formCode(p ? { libelle: nomPatient(p), patient_ids: [p.id] } : {}); },
  'editer-code': (d) => { const c = S.codes.find((x) => x.id === d.id); if (c) formCode(c); },
  'supprimer-code': async (d) => {
    const c = S.codes.find((x) => x.id === d.id);
    if (!c || !confirm(`Supprimer le code « ${c.libelle} » pour tout le cabinet ?`)) return;
    await api.deleteCode(c.id);
    S.codes = S.codes.filter((x) => x.id !== c.id);
    sauverCopie(); toast('Code supprimé'); S.garderScroll = true; render();
  },
  'liste-tournee': () => formListeTournee(),
  'editer-tournee': (d) => { const t = tourneeById(d.id); if (t) formTournee(t); },
  'ajouter-tournee-patient': async (d) => {
    const p = patientById(d.id);
    await ajouterTournee({ nom: p.nom.toUpperCase(), prenom: p.prenom, patient_id: p.id, actif: true });
    toast(`${nomPatient(p)} ajouté à la liste`); formListeTournee();
  },
  'editer-patient': (d) => formPatient(patientById(d.id)),
  'supprimer-patient': async (d) => {
    const p = patientById(d.id);
    if (!confirm(`Supprimer définitivement ${nomPatient(p)}, ses traitements, ordonnances et piluliers ?`)) return;
    await api.deletePatient(d.id); toast('Patient supprimé'); location.hash = '#/patients'; await rafraichir();
  },
  'nouvelle-ligne': (d) => formLigne(d.patient),
  'details-ligne': (d, el, e) => {
    if (e.target.closest('.med-details')) return;
    S.ouverts.has(d.id) ? S.ouverts.delete(d.id) : S.ouverts.add(d.id);
    const l = S.lignes.find((x) => x.id === d.id);
    if (l) el.outerHTML = carteLigne(l);
  },
  'editer-ligne': (d) => { const l = S.lignes.find((x) => x.id === d.id); formLigne(l.patient_id, l); },
  'arreter-ligne': async (d) => {
    const l = S.lignes.find((x) => x.id === d.id);
    if (!confirm(`Arrêter ${nomLigne(l)} ?`)) return;
    await api.saveLigne({ id: l.id, actif: false, date_fin: l.date_fin && l.date_fin < today() ? l.date_fin : today() });
    toast('Traitement arrêté'); S.garderScroll = true; await rafraichir();
  },
  'suspendre-ligne': (d) => formSuspension(S.lignes.find((x) => x.id === d.id)),
  'duree-suspension': (d, el) => {
    const f = el.closest('form');
    const du = f.suspendu_du.value || today();
    f.suspendu_au.value = addDays(du, Number(d.n) - 1);
  },
  'lever-suspension': async (d) => {
    const l = S.lignes.find((x) => x.id === d.id);
    if (!confirm(`Lever la suspension de ${nomLigne(l)} ? Il reprend dès aujourd'hui dans le pilulier.`)) return;
    await api.saveLigne({ id: l.id, suspendu_du: null, suspendu_au: null, motif_suspension: null });
    fermerSheet(); toast('Suspension levée'); S.garderScroll = true; await rafraichir();
  },
  'reprendre-ligne': async (d) => {
    await api.saveLigne({ id: d.id, actif: true, date_fin: null, suspendu_du: null, suspendu_au: null, motif_suspension: null });
    toast('Traitement repris'); S.garderScroll = true; await rafraichir();
  },
  'supprimer-ligne': async (d) => {
    const l = S.lignes.find((x) => x.id === d.id);
    if (!confirm(`Supprimer ${nomLigne(l)} ? Pour un arrêt de traitement, utilise plutôt « Arrêter ».`)) return;
    await api.deleteLigne(d.id); toast('Supprimé'); S.garderScroll = true; await rafraichir();
  },
  'nouvelle-ordonnance': (d) => formOrdonnance(d.patient),
  'editer-ordonnance': (d) => { const o = S.ordonnances.find((x) => x.id === d.id); formOrdonnance(o.patient_id, o); },
  'supprimer-ordonnance': async (d) => {
    const o = S.ordonnances.find((x) => x.id === d.id);
    if (!confirm('Supprimer cette ordonnance et sa photo ?')) return;
    await api.deleteOrdonnance(o); toast('Ordonnance supprimée'); S.garderScroll = true; await rafraichir();
  },
  validite: (d, el) => {
    const f = el.closest('form');
    const base = f.date_prescription.value || today();
    f.date_fin.value = addDays(addMonths(base, Number(d.mois)), -1);
  },
  'voir-ordonnance': (d) => ouvrirVisionneuse(d.patient, d.ordo),
  'nouveau-courrier': (d) => formCourrier(d.patient),
  'editer-courrier': (d) => { const c = S.courriers.find((x) => x.id === d.id); formCourrier(c.patient_id, c); },
  'voir-courrier': (d) => ouvrirVisionneuseCourrier(d.id),
  'visio-choix-courrier': (d) => { S.visio.courrier = d.id; rendreVisionneuse(); },
  'visio-modifier-courrier': () => { const c = S.courriers.find((x) => x.id === S.visio.courrier); fermerVisionneuse(); formCourrier(c.patient_id, c); },
  'partager-courrier': () => partagerCourrier(S.visio.courrier),
  'retirer-page-courrier': (d) => {
    if (d.path) S.courrierForm.retirees.add(d.path); else S.courrierForm.nouvelles.splice(Number(d.i), 1);
    $('#pages-courrier').innerHTML = blocPagesCourrier(); chargerPhotos();
  },
  'supprimer-courrier': async (d) => {
    const c = S.courriers.find((x) => x.id === d.id);
    if (!confirm('Supprimer ce courrier et ses pages scannées ?')) return;
    await api.deleteCourrier(c); fermerSheet(); toast('Courrier supprimé'); S.garderScroll = true; await rafraichir();
  },
  'note-rapide': (d, el) => {
    const t = el.closest('form').note;
    if (t.value.toLowerCase().includes(d.texte.toLowerCase())) return;
    t.value = t.value.trim() ? `${t.value.trim()} · ${d.texte}` : d.texte;
  },
  'note-delivrance': (d) => {
    const x = S.delivrances.find((y) => y.id === d.id);
    ouvrirSheet('Note sur les médicaments', `
      <form data-form="note-delivrance" data-id="${x.id}">
        <p class="sous">${esc(nomPatient(patientById(x.patient_id)))} · ${x.duree_mois} mois récupérés le ${fmt(x.date_retrait)}</p>
        <label>Note (visible par tout le cabinet)<textarea name="note" rows="3" placeholder="ex. ordonnance à régulariser">${esc(x.note || '')}</textarea></label>
        <div class="suggestions-note">${NOTES_RAPIDES.map((t) => `<button type="button" class="filtre" data-action="note-rapide" data-texte="${esc(t)}">${esc(t)}</button>`).join('')}</div>
        <button class="btn primaire large" type="submit">Enregistrer</button>
        ${x.note ? '<button class="btn large" type="button" data-action="effacer-note">Réglé : effacer la note</button>' : ''}
      </form>`);
  },
  'effacer-note': async (d, el) => {
    const f = el.closest('form');
    await api.majNoteDelivrance(f.dataset.id, null);
    fermerSheet(); toast('Note effacée'); S.garderScroll = true; await rafraichir();
  },
  'fermer-visio': () => fermerVisionneuse(),
  'visio-choix': (d) => { S.visio.ordo = d.ordo; rendreVisionneuse(); },
  'visio-agrandir': async (d) => { window.open(await urlPhoto(d.path), '_blank', 'noopener'); },
  'visio-modifier': () => { const o = S.ordonnances.find((x) => x.id === S.visio.ordo); fermerVisionneuse(); formOrdonnance(o.patient_id, o); },
  'visio-envoyer': () => { const id = S.visio.ordo; fermerVisionneuse(); formEnvoi(id); },
  'retirer-page': (d) => {
    if (d.path) S.pagesForm.retirees.add(d.path); else S.pagesForm.nouvelles.splice(Number(d.i), 1);
    $("#pages-sup").innerHTML = blocPages(); chargerPhotos();
  },
  'voir-photo': async (d) => {
    const url = await urlPhoto(d.path);
    if (d.path.endsWith('.pdf')) { window.open(url, '_blank', 'noopener'); return; }
    ouvrirSheet('Photo', `<img class="photo-pleine" src="${esc(url)}" alt="Document"><a class="btn large" href="${esc(url)}" target="_blank" rel="noopener">Ouvrir en grand</a>`);
  },
  'choisir-med-prop': (d, el) => {
    const m = S.suggestionsProp?.res?.[Number(d.i)];
    const f = el.closest('form');
    if (!m || !f) return;
    const k = d.p;
    f.elements[`p${k}_medicament`].value = titre(m.nom);
    f.elements[`p${k}_dosage`].value = m.dosage || '';
    f.elements[`p${k}_forme`].value = formeDepuisBdpm(m.forme);
    f.elements[`p${k}_cis`].value = m.cis;
    const titreCarte = f.querySelector(`.proposition[data-i="${k}"] .interrupteur b`);
    if (titreCarte) titreCarte.textContent = titre(m.nom);
    f.querySelector(`.suggestions[data-pour="${k}"]`).innerHTML = '';
  },
  'choisir-med': (d) => {
    const m = S.suggestions[Number(d.i)];
    const f = $('form[data-form=ligne]');
    if (!m || !f) return;
    f.medicament.value = titre(m.nom);
    f.dosage.value = m.dosage || '';
    f.forme.value = formeDepuisBdpm(m.forme);
    f.cis.value = m.cis;
    $('#suggestions').innerHTML = '';
    $('#med-officiel').innerHTML = `${infoOfficielle(m.cis)}${m.commercialise ? '' : ' · <b>non commercialisé</b>'}`;
  },
  equivalents: async (d) => {
    const ls = await api.equivalents(d.cis);
    ouvrirSheet('Génériques et princeps', ls.length
      ? `<p class="aide">Même molécule et même dosage : utile pour reconnaître la boîte délivrée par la pharmacie.</p>
        ${ls.map((m) => `<div class="ligne-liste statique"><div><strong>${esc(m.denomination)}</strong>
          <div class="sous">${m.type_generique === 0 ? 'Princeps (médicament de référence)' : 'Générique'}${m.titulaire ? ` · ${esc(m.titulaire)}` : ''}</div></div></div>`).join('')}`
      : '<p class="vide">Pas de groupe générique pour ce médicament.</p>');
  },
  'historique-ligne': async (d) => {
    const l = S.lignes.find((x) => x.id === d.id);
    const js = await api.journalLigne(d.id);
    ouvrirSheet(`Historique · ${nomLigne(l)}`, js.length
      ? `<ul class="journal">${js.map((j) => `<li><span class="sous">${fmt(localDate(j.quand))} ${new Date(j.quand).toTimeString().slice(0, 5)}</span> ${esc(decrireJournal(j))}</li>`).join('')}</ul>`
      : '<p class="vide">Aucun historique.</p>');
  },
  'lire-ordonnance': (d, el) => { const f = el.closest('form'); return f.dataset.form === 'scan' ? lireScan(f) : lireOrdonnance(f); },
  scanner: () => formScan(),
  'nouvelle-pharmacie': () => formPharmacie(),
  'editer-pharmacie': (d) => formPharmacie(pharmacieById(d.id)),
  'envoyer-ordonnance': (d) => formEnvoi(d.id),
  'ajouter-email': () => { const l = $('#liste-emails'); l.insertAdjacentHTML('beforeend', champEmail('', l.children.length)); l.lastElementChild.focus(); },
  'copier-destinataire': async () => {
    const ph = pharmacieById($('#envoi-pharmacie')?.value);
    if (S.envoi?.via === 'sms') {
      if (!numeroSms(ph)) throw new Error('Pas de numéro de portable pour cette pharmacie');
      await navigator.clipboard.writeText(numeroSms(ph));
      toast('Numéro copié');
    } else {
      if (!ph?.email) throw new Error("Pas d'adresse e-mail pour cette pharmacie");
      await navigator.clipboard.writeText(adressesPharmacie(ph).join(', '));
      toast('Adresse copiée');
    }
  },
  recuperation: (d) => formRecuperation(d.patient),
  'choisir-envoi': () => formChoixEnvoi(),
  'notif-on': () => activerNotifications(),
  'notif-off': () => desactiverNotifications(),
  'demande-envoi': (d) => {
    try { localStorage.setItem('piluliers-demande', d.demande); } catch { /* pas grave */ }
    $$('.choix-demande .filtre').forEach((b) => b.classList.toggle('actif', b.dataset.demande === d.demande));
    const o = S.ordonnances.find((x) => x.id === S.envoi.ordoId);
    const f = $('form[data-form=envoi]');
    if (o && f) f.message.value = messageEnvoi(o, patientById(o.patient_id), d.demande);
  },
  'mode-envoi': (d) => {
    S.envoi.via = d.via;
    $$('.choix-envoi .filtre').forEach((b) => b.classList.toggle('actif', b.dataset.via === d.via));
    majAdresseEnvoi();
  },
  'confirmer-envoi': async () => {
    const e = S.envoi;
    await api.marquerEnvoi(e.ordoId, e.pharmacieId, e.via, S.user.id);
    S.envoi = null;
    toast(`Envoi noté ${e.via === 'sms' ? 'par SMS' : 'par e-mail'}`);
    fermerSheet();
    S.garderScroll = true; await rafraichir();
  },
  'envoyer-sms': (d) => formEnvoi(d.id, 'sms'),
  'ocr-ajouter': (d, el) => {
    const f = el.closest('form');
    S.ocr.props = lirePropositions(f);
    S.ocr.props.push({ on: true, manuel: true, statut: 'nouveau', medicament: '', dosage: '', forme: 'comprimé', matin: 0, midi: 0, soir: 0, coucher: 0, si_besoin: null, cis: null });
    rendreOcr();
    $(`[name=p${S.ocr.props.length - 1}_medicament]`)?.focus();
  },
  imprimer: () => window.print(),
  'pdf-plan': (d) => envoyerPdfPlan(d.id),
  'partager-pdf-pret': async () => { if (S.pdfPret && await partagerFichier(S.pdfPret)) fermerSheet(); },
  'verrou-on': async () => { await activerVerrou(); toast('Verrou Face ID activé'); render(); },
  'verrou-off': () => { localStorage.removeItem(CLE_VERROU); toast('Verrou désactivé'); render(); },
  deverrouiller: () => tenterDeverrouillage(false),
  sauvegarder: () => lancerSauvegarde(),
  'enregistrer-sauvegarde': () => enregistrerSauvegarde()
};

// Actions possibles sans réseau (consultation)
const LECTURE_SEULE = new Set(['voir-code', 'defiler', 'fermer-sheet', 'rafraichir', 'filtre', 'details-ligne', 'voir-ordonnance', 'fermer-visio', 'visio-choix',
  'visio-agrandir', 'voir-photo', 'voir-courrier', 'visio-choix-courrier', 'imprimer', 'pdf-plan', 'partager-pdf-pret', 'deverrouiller', 'deconnexion']);
document.addEventListener('click', async (e) => {
  const lien = e.target.closest('a[href]');
  if (lien && !lien.dataset.action) return;
  const el = e.target.closest('[data-action]');
  if (!el) return;
  e.preventDefault();
  const fn = ACTIONS[el.dataset.action];
  if (!fn) return;
  if (S.horsLigne && !LECTURE_SEULE.has(el.dataset.action)) { toast('Hors ligne : consultation seulement. Réessaie avec du réseau.', 'err'); return; }
  if (el.tagName === 'BUTTON') el.disabled = true;
  try { await fn(el.dataset, el, e); } catch (err) { toast(err.message || String(err), 'err'); }
  finally { if (el.isConnected && el.tagName === 'BUTTON') el.disabled = false; }
});

// =====================================================================
// Formulaires (validation)
// =====================================================================
const val = (f, n) => { const v = f.elements[n]?.value?.trim(); return v === '' || v === undefined ? null : v; };

const FORMS = {
  async connexion(f) {
    await api.signIn(val(f, 'email'), f.password.value);
    S.authMessage = '';
    await connecte(await api.session());
  },
  async inscription(f) {
    localStorage.setItem('piluliers-nom', val(f, 'nom'));
    const r = await api.signUp(val(f, 'email'), f.password.value);
    if (r.needsConfirmation) {
      S.authMode = 'connexion';
      S.authMessage = "Compte créé. Ouvre l'e-mail de confirmation reçu, clique sur le lien, puis reviens te connecter ici.";
      render();
    } else await connecte(await api.session());
  },
  async oubli(f) {
    await api.resetPassword(val(f, 'email'));
    S.authMode = 'connexion'; S.authMessage = 'Si un compte existe, un lien de réinitialisation vient de partir par e-mail.'; render();
  },
  async 'nouveau-mdp'(f) {
    await api.updatePassword(f.password.value);
    S.recuperation = false; toast('Mot de passe modifié');
    await connecte(await api.session());
  },
  async rejoindre(f) {
    await api.rejoindre(val(f, 'code'), val(f, 'nom'));
    await connecte(S.user);
  },
  async absence(f) {
    const a = lireAbsence(f);
    if (!a.tournee_id) throw new Error('Choisis le patient');
    if (a.retour && a.retour < a.debut) throw new Error('Le retour est avant le départ');
    if (!deces(a) && a.retour && soinsManques(a).aucun && !confirm('Avec ces horaires, aucun soin n\'est manqué. Enregistrer quand même ?')) return;
    const avant = (S.absences || []).find((x) => x.id === f.dataset.id);
    const corrigee = avant?.transmise_le && Object.keys(a).some((k) => (avant[k] ?? null) !== (a[k] ?? null));
    if (corrigee) Object.assign(a, { transmise_le: null, transmise_par: null });
    const r = await api.saveAbsence({ id: f.dataset.id || undefined, ...a });
    S.absences = [...(S.absences || []).filter((x) => x.id !== r.id), r];
    if (deces(a)) {
      const t = tourneeById(a.tournee_id);
      if (t && f.elements.deces_menu?.checked) await ajouterTournee({ id: t.id, actif: false });
      const p = t?.patient_id ? patientById(t.patient_id) : null;
      if (p && f.elements.deces_fiche?.checked) {
        const maj = await api.savePatient({ id: p.id, statut: 'arrete', statut_depuis: a.debut });
        S.patients = S.patients.map((x) => (x.id === maj.id ? maj : x));
      }
      if (f.elements.deces_pansements?.checked) {
        for (const pa of pansOuverts(a)) {
          const r2 = await api.savePansement({ id: pa.id, fin: a.debut < pa.debut ? pa.debut : a.debut });
          S.pansements = S.pansements.map((x) => (x.id === r2.id ? r2 : x));
        }
      }
    }
    toast(deces(a) ? (corrigee ? 'Décès corrigé : remis dans la liste en cours' : f.dataset.id ? 'Décès modifié' : 'Décès noté : il partira sur la prochaine feuille')
      : corrigee ? 'Absence corrigée : remise dans la liste en cours' : f.dataset.id ? 'Absence modifiée' : 'Absence enregistrée');
    S.garderScroll = true; render();
  },
  async pansement(f) {
    const p = { tournee_id: val(f, 'tournee_id'), soin: val(f, 'soin'), debut: val(f, 'debut'), fin: val(f, 'fin') };
    if (!p.tournee_id) throw new Error('Choisis le patient');
    if (p.fin && p.fin < p.debut) throw new Error('La fin est avant le début');
    const avant = (S.pansements || []).find((x) => x.id === f.dataset.id);
    const corrige = avant?.transmise_le && Object.keys(p).some((k) => (avant[k] ?? null) !== (p[k] ?? null));
    if (corrige) Object.assign(p, { transmise_le: null, transmise_par: null });
    const r = await api.savePansement({ id: f.dataset.id || undefined, ...p });
    S.pansements = [...(S.pansements || []).filter((x) => x.id !== r.id), r];
    toast(corrige ? 'Pansement corrigé : remis dans la liste en cours' : f.dataset.id ? 'Pansement modifié' : 'Pansement enregistré');
    S.garderScroll = true; render();
  },
  async 'code-acces'(f) {
    const c = { id: f.dataset.id || undefined, libelle: val(f, 'libelle'), code: val(f, 'code'), type: val(f, 'type'), patient_ids: [...f.elements.patient_ids.selectedOptions].map((o) => o.value) };
    if (!c.libelle || !c.code) throw new Error('Indique un nom et un code');
    if (!c.id) {
      const double = S.codes.find((x) => x.type === c.type && normaliser(x.libelle) === normaliser(c.libelle));
      if (double) throw new Error(`${double.libelle} a déjà un code : modifie-le plutôt`);
      // Nom choisi dans la liste : le code apparaît aussi sur sa fiche
      if (!c.patient_ids.length) c.patient_ids = S.patients.filter((p) => p.statut !== 'arrete' && normaliser(nomPatient(p)) === normaliser(c.libelle)).map((p) => p.id);
    }
    const r = await api.saveCode(c);
    S.codes = [...S.codes.filter((x) => x.id !== r.id), r];
    sauverCopie(); toast('Code enregistré'); S.garderScroll = true; render();
  },
  async tournee(f) {
    const t = { id: f.dataset.id || undefined, nom: val(f, 'nom').toUpperCase(), prenom: val(f, 'prenom') || '' };
    if (f.dataset.id) t.actif = f.elements.actif.checked;
    else {
      const double = (S.tournee || []).find((x) => x.nom.toUpperCase() === t.nom && normaliser(x.prenom) === normaliser(t.prenom));
      if (double) throw new Error(`${nomTournee(double)} est déjà dans la liste${double.actif ? '' : ' (retiré du menu : touche son nom pour le remettre)'}`);
      t.actif = true;
    }
    await ajouterTournee(t);
    toast(f.dataset.id ? 'Patient modifié' : `${nomTournee(t)} ajouté à la liste`);
    formListeTournee();
    if (route()[0] === 'absences') { S.garderScroll = true; render({ garderSheet: true }); }
  },
  async patient(f) {
    const p = {
      id: f.dataset.id || undefined, nom: val(f, 'nom'), prenom: val(f, 'prenom'), date_naissance: val(f, 'date_naissance'),
      lieu_preparation: val(f, 'lieu_preparation'), statut: val(f, 'statut'), statut_depuis: val(f, 'statut_depuis'),
      medecin: val(f, 'medecin'), pharmacie_id: val(f, 'pharmacie_id'), allergies: val(f, 'allergies'), consignes: val(f, 'consignes')
    };
    if (p.statut !== 'actif' && !p.statut_depuis) p.statut_depuis = today();
    if (p.statut === 'actif') p.statut_depuis = null;
    const r = await api.savePatient(p);
    toast('Fiche enregistrée');
    await rafraichir();
    if (!p.id) location.hash = `#/patient/${r.id}`;
  },
  async suspension(f) {
    const du = val(f, 'suspendu_du'), au = val(f, 'suspendu_au');
    if (!du) throw new Error('Indique la date de début de la suspension');
    if (au && au < du) throw new Error('La date de fin est avant la date de début');
    if (au && au < today()) throw new Error('Cette période est déjà passée');
    await api.saveLigne({ id: f.dataset.id, suspendu_du: du, suspendu_au: au, motif_suspension: val(f, 'motif_suspension') });
    fermerSheet(); toast(du > today() ? `Suspension prévue à partir du ${fmt(du)}` : 'Traitement suspendu'); S.garderScroll = true; await rafraichir();
  },
  async ligne(f) {
    const { jours, jour_mois } = lireFrequence(f);
    const l = {
      id: f.dataset.id || undefined, patient_id: f.dataset.patient,
      medicament: val(f, 'medicament'), dosage: val(f, 'dosage'), forme: val(f, 'forme'),
      matin: Number(val(f, 'matin')), midi: Number(val(f, 'midi')), soir: Number(val(f, 'soir')), coucher: Number(val(f, 'coucher')),
      jours, jour_mois, si_besoin: val(f, 'si_besoin'), date_debut: val(f, 'date_debut'), date_fin: val(f, 'date_fin'),
      ordonnance_id: val(f, 'ordonnance_id'), consignes: val(f, 'consignes'), hors_pilulier: f.hors_pilulier.checked,
      gere_patient: f.gere_patient.checked, cis: val(f, 'cis')
    };
    if (!totalJour(l) && !l.si_besoin && !l.hors_pilulier && !l.gere_patient) throw new Error('Indique une posologie, un « si besoin » ou coche « géré par le patient » ou « hors pilulier »');
    if (l.date_debut && l.date_fin && l.date_fin < l.date_debut) throw new Error('La date de fin est avant la date de début');
    if (!l.id) delete l.id;
    await api.saveLigne(l);
    toast(l.id ? 'Changement validé' : 'Médicament ajouté');
    S.garderScroll = true; await rafraichir();
  },
  async 'choix-envoi'(f, e) {
    const id = f.querySelector('input[name=ordo]:checked')?.value;
    if (!id) throw new Error('Choisis le patient');
    formEnvoi(id, e?.submitter?.dataset.via || 'email');
  },
  async recuperation(f) {
    const pid = f.patient_id.value;
    if (!pid) throw new Error('Choisis le patient');
    const mois = Number(f.querySelector('input[name=duree_mois]:checked')?.value || 1);
    const date_retrait = f.date_retrait.value || today();
    const d = await api.saveDelivrance({ patient_id: pid, date_retrait, duree_mois: mois, date_fin: finRetrait(date_retrait, mois), note: val(f, 'note') });
    // Le patient repart dans le suivi : ses ordonnances en cours retrouvent leur rappel de fin
    for (const o of ordonnancesDe(pid).filter((x) => !x.archivee && x.rappel_actif === false)) await api.saveOrdonnance({ id: o.id, rappel_actif: true });
    toast(`Décompte lancé : médicaments jusqu'au ${fmt(d.date_fin)}`);
    S.garderScroll = true; await rafraichir();
  },
  async courrier(f) {
    const cf = S.courrierForm || { c: null, nouvelles: [], retirees: new Set() };
    const pid = f.dataset.patient;
    const gardees = (cf.c?.pages || []).filter((x) => !cf.retirees.has(x));
    if (!gardees.length && !cf.nouvelles.length) throw new Error('Photographie au moins une page du courrier');
    const ajoutees = [];
    for (const file of cf.nouvelles) ajoutees.push(await api.uploadPhoto(await compresser(file), `courriers/${pid}`));
    const c = { id: f.dataset.id || undefined, patient_id: pid, date_courrier: val(f, 'date_courrier'), etablissement: val(f, 'etablissement'),
      remarque: val(f, 'remarque'), pages: [...gardees, ...ajoutees] };
    if (!c.id) delete c.id;
    await api.saveCourrier(c);
    if (cf.retirees.size) api.supprimerFichiers([...cf.retirees]);
    S.courrierForm = null;
    toast('Courrier enregistré'); S.garderScroll = true; await rafraichir();
  },
  async 'note-delivrance'(f) {
    await api.majNoteDelivrance(f.dataset.id, val(f, 'note'));
    toast('Note enregistrée'); S.garderScroll = true; await rafraichir();
  },
  async ordonnance(f) {
    const o = {
      id: f.dataset.id || undefined, patient_id: f.dataset.patient,
      date_prescription: val(f, 'date_prescription'), prescripteur: val(f, 'prescripteur'),
      date_fin: val(f, 'date_fin'), remarque: val(f, 'remarque')
    };
    if (f.archivee) o.archivee = f.archivee.checked;
    verifierPropositions(f);
    const ancienne = o.id ? S.ordonnances.find((y) => y.id === o.id) : null;
    const fichier = f.photo.files[0];
    if (fichier) o.photo_path = await api.uploadPhoto(await compresser(fichier), `ordonnances/${o.patient_id}`);
    o.pages_sup = await pagesSupFinales(o.patient_id, ancienne);
    if (!o.photo_path && !ancienne?.photo_path && o.pages_sup.length) o.photo_path = o.pages_sup.shift();
    if (!o.id) delete o.id;
    const ordo = await api.saveOrdonnance(o);
    const archivees = await archiverCochees(f);
    const aJeter = [...(S.pagesForm?.retirees || [])];
    if (fichier && ancienne?.photo_path) aJeter.push(ancienne.photo_path);
    if (aJeter.length) api.supprimerFichiers(aJeter);
    S.pagesForm = null;
    const r = await appliquerPropositions(f, o.patient_id, ordo.id);
    S.ocr = null;
    const nArch = archivees ? ` · ${archivees} ancienne${archivees > 1 ? 's' : ''} archivée${archivees > 1 ? 's' : ''}` : '';
    toast((r.n || r.arrets ? `Ordonnance enregistrée, ${r.n + r.arrets} changement${r.n + r.arrets > 1 ? 's' : ''} validé${r.n + r.arrets > 1 ? 's' : ''}` : 'Ordonnance enregistrée') + nArch);
    S.garderScroll = true; await rafraichir();
  },
  async scan(f) {
    if (!S.ocr) throw new Error("Lis d'abord l'ordonnance");
    verifierPropositions(f);
    let pid = S.scan?.patientId;
    if (!pid) throw new Error('Choisis le patient ou crée sa fiche');
    const cree = pid === 'nouveau';
    if (cree) {
      if (!val(f, 'nv_nom') || !val(f, 'nv_prenom')) throw new Error('Indique le nom et le prénom du nouveau patient');
      const p = await api.savePatient({
        nom: val(f, 'nv_nom').toUpperCase(), prenom: val(f, 'nv_prenom'), date_naissance: val(f, 'nv_ddn'),
        medecin: val(f, 'prescripteur'), pharmacie_id: val(f, 'nv_pharmacie'), statut: 'actif', lieu_preparation: 'cabinet'
      });
      pid = p.id;
    }
    const fichier = f.photo.files[0];
    const ordo = await api.saveOrdonnance({
      patient_id: pid, date_prescription: val(f, 'date_prescription'), prescripteur: val(f, 'prescripteur'), date_fin: val(f, 'date_fin'),
      photo_path: fichier ? await api.uploadPhoto(await compresser(fichier), `ordonnances/${pid}`) : null,
      pages_sup: await pagesSupFinales(pid, null)
    });
    S.pagesForm = null;
    const archivees = cree ? 0 : await archiverCochees(f);
    const r = await appliquerPropositions(f, pid, ordo.id);
    S.ocr = null; S.scan = null;
    toast(`${cree ? 'Fiche patient créée · ' : ''}${r.n + r.arrets} changement${r.n + r.arrets > 1 ? 's' : ''} validé${r.n + r.arrets > 1 ? 's' : ''}${archivees ? ` · ${archivees} ancienne${archivees > 1 ? 's' : ''} archivée${archivees > 1 ? 's' : ''}` : ''}`);
    await rafraichir();
    location.hash = `#/patient/${pid}`;
  },
  async pharmacie(f) {
    const emails = [...new Set($$('input[name=email]', f).map((x) => x.value.trim().toLowerCase()).filter(Boolean))];
    const faux = emails.find((x) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x));
    if (faux) throw new Error(`Adresse e-mail incorrecte : ${faux}`);
    const ph = { id: f.dataset.id || undefined, nom: val(f, 'nom'), email: emails.join(', ') || null, sms: val(f, 'sms'), telephone: val(f, 'telephone'), adresse: val(f, 'adresse') };
    if (f.actif) ph.actif = f.actif.checked;
    if (!ph.id) delete ph.id;
    await api.savePharmacie(ph);
    toast('Pharmacie enregistrée'); await rafraichir();
  },
  async envoi(f) {
    const fichiers = S.envoi?.fichiers || [];
    if (!fichiers.length) throw new Error("Le document n'est pas encore prêt");
    const ph = pharmacieById(val(f, 'pharmacie_id'));
    const o = S.ordonnances.find((x) => x.id === f.dataset.ordo);
    const p = patientById(o.patient_id);
    const sujet = `Ordonnance – ${nomPatient(p)} – ${DEMANDES[demandeParDefaut()]?.sujet || ''}`;
    const message = f.message.value;
    const via = S.envoi.via;
    if (via === 'sms' && !numeroSms(ph)) throw new Error('Pas de numéro de portable pour cette pharmacie');
    if (navigator.canShare && navigator.canShare({ files: fichiers })) {
      try { await navigator.share({ files: fichiers, title: sujet, text: message }); }
      catch (e) { if (e.name === 'AbortError') return; throw e; }
    } else if (via === 'sms') {
      fichiers.forEach((fichier) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(fichier); a.download = fichier.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      });
      window.location.href = `sms:${numeroSms(ph)}${/iPhone|iPad|Macintosh/.test(navigator.userAgent) ? '&' : '?'}body=${encodeURIComponent(message)}`;
    } else {
      fichiers.forEach((fichier) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(fichier); a.download = fichier.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      });
      window.location.href = `mailto:${adressesPharmacie(ph).map(encodeURIComponent).join(',')}?subject=${encodeURIComponent(sujet)}&body=${encodeURIComponent(`${message}

(Pièce${fichiers.length > 1 ? 's' : ''} jointe${fichiers.length > 1 ? 's' : ''} : ${fichiers.map((x) => x.name).join(', ')}, enregistrée${fichiers.length > 1 ? 's' : ''} dans Téléchargements)`)}`;
    }
    // On ne note l'envoi qu'une fois confirmé : partager ne garantit pas que le message soit parti
    S.envoi.pharmacieId = ph?.id;
    f.innerHTML = `<div class="confirmation-envoi">
      <p><b>L'ordonnance est-elle bien partie ${via === 'sms' ? 'par SMS' : 'par e-mail'} à ${esc(ph?.nom || 'la pharmacie')} ?</b></p>
      <p class="aide">Une fois noté, tout le cabinet voit qu'elle a été envoyée, par qui et quand.</p>
      <button type="button" class="btn primaire large" data-action="confirmer-envoi">Oui, noter l'envoi</button>
      <button type="button" class="btn large" data-action="fermer-sheet">Non, pas envoyée</button>
    </div>`;
  },
  async 'mon-nom'(f) {
    await api.majMonNom(S.user.id, val(f, 'nom'));
    S.moi.nom = val(f, 'nom'); toast('Nom enregistré'); await rafraichir();
  },
  async code(f) {
    await api.changerCode(val(f, 'code'));
    f.reset(); toast('Code du cabinet changé');
  }
};

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (S.horsLigne && f.dataset.form !== 'connexion') { toast('Hors ligne : enregistrement impossible. Réessaie avec du réseau.', 'err'); return; }
  const bouton = f.querySelector('[type=submit]');
  if (bouton) { bouton.disabled = true; bouton.dataset.txt = bouton.textContent; bouton.textContent = 'Un instant…'; }
  try { await FORMS[f.dataset.form](f, e); } catch (err) { toast(err.message || String(err), 'err'); }
  finally { if (bouton?.isConnected) { bouton.disabled = false; bouton.textContent = bouton.dataset.txt; } }
});

let minuteurMed;
// Suggestions de la base officielle, pour le formulaire médicament comme pour les propositions du scan
const htmlSuggestions = (res, action, extra = '') => res.map((m, i) => `<button type="button" class="suggestion" data-action="${action}" data-i="${i}" ${extra}>
  <b>${esc(m.denomination)}</b>
  <span>${[m.commercialise ? '' : 'non commercialisé', m.type_generique === 0 ? 'princeps' : m.type_generique ? 'générique' : ''].filter(Boolean).join(' · ')}</span>
</button>`).join('') || '<p class="sous">Aucun résultat dans la base officielle : saisie libre possible.</p>';
document.addEventListener('input', (e) => {
  const mp = /^p(\d+)_medicament$/.exec(e.target.name || '');
  if (mp) {
    const i = mp[1];
    const zone = e.target.form?.querySelector(`.suggestions[data-pour="${i}"]`);
    if (!zone) return;
    const cis = e.target.form.elements[`p${i}_cis`];
    if (cis) cis.value = '';
    const texte = e.target.value;
    clearTimeout(minuteurMed);
    if (normaliser(texte).length < 3) { zone.innerHTML = ''; return; }
    minuteurMed = setTimeout(async () => {
      try {
        const res = await api.chercherMedicaments(texte);
        if (e.target.value !== texte) return;
        S.suggestionsProp = { i, res };
        zone.innerHTML = htmlSuggestions(res, 'choisir-med-prop', `data-p="${i}"`);
      } catch (err) { toast(err.message, 'err'); }
    }, 250);
    return;
  }
  if (e.target.name === 'prescripteur' && e.target.form?.querySelector('#zone-archivage')) majArchivage(e.target.form);
  if (e.target.form?.dataset.form === 'recuperation') majFinPrevue();
  if (e.target.form?.dataset.form === 'absence') majResumeAbsence(e.target.form);
  if (e.target.form?.dataset.form === 'choix-envoi' && e.target.name === 'patient_id') majChoixEnvoi(e.target.form);
  if (e.target.id === 'recherche-codes') { S.rechercheCodes = e.target.value; $('#liste-codes').innerHTML = listeCodesHtml(); }
  if (e.target.id === 'recherche') { S.recherche = e.target.value; $('#liste-patients').innerHTML = listePatientsHtml(); }
  if (e.target.id === 'saisie-med') {
    const f = e.target.form;
    if (f.cis.value) { f.cis.value = ''; $('#med-officiel').textContent = 'Saisie libre (non liée à la base officielle).'; }
    const texte = e.target.value;
    clearTimeout(minuteurMed);
    if (normaliser(texte).length < 3) { $('#suggestions').innerHTML = ''; return; }
    minuteurMed = setTimeout(async () => {
      try {
        const res = await api.chercherMedicaments(texte);
        if (e.target.value !== texte) return;
        S.suggestions = res;
        $('#suggestions').innerHTML = htmlSuggestions(res, 'choisir-med');
      } catch (err) { toast(err.message, 'err'); }
    }, 250);
  }
});

document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.reglage) { regler(t.dataset.reglage, t.checked); return; }
  if (t.id === 'prep-debut' || t.id === 'prep-nb') {
    const st = S.prep[route()[1]];
    if (t.id === 'prep-debut' && t.value) st.debut = t.value;
    if (t.id === 'prep-nb') st.nb = Number(t.value);
    S.garderScroll = true; render();
  }
  if (t.name === 'courrier_pages' && t.files.length) {
    S.courrierForm.nouvelles.push(...t.files);
    t.value = '';
    $('#pages-courrier').innerHTML = blocPagesCourrier(); chargerPhotos();
    return;
  }
  if (t.name === 'page_sup' && t.files.length) {
    S.pagesForm.nouvelles.push(...t.files);
    t.value = '';
    $('#pages-sup').innerHTML = blocPages();
    const bouton = t.form?.querySelector('#btn-lire') || $('#btn-lire');
    if (bouton) {
      bouton.hidden = false;
      if (S.ocr) bouton.textContent = 'Relire avec la nouvelle page';
    }
    return;
  }
  if (t.type === 'file' && t.files[0]) {
    const f = t.closest('form');
    const zone = f.querySelector('[data-apercu]');
    if (zone) zone.innerHTML = t.files[0].type === 'application/pdf' ? `<p class="sous">${esc(t.files[0].name)}</p>` : `<img src="${URL.createObjectURL(t.files[0])}" alt="Aperçu">`;
    const bouton = f.querySelector('#btn-lire');
    if (bouton) bouton.hidden = false;
  }
  if (/^p\d+_on$/.test(t.name || '') || /^arret_/.test(t.name || '')) majBoutonOrdo();
  if (t.id === 'envoi-pharmacie') majAdresseEnvoi();
  if (t.form?.dataset.form === 'absence') majResumeAbsence(t.form, e);
  if (t.name === 'frequence') $$('.freq-bloc', t.form).forEach((b) => { b.hidden = b.dataset.freq !== t.value; });
  if (t.id === 'scan-patient' && S.scan) {
    const f = t.form;
    S.ocr.props = lirePropositions(f);
    S.scan.patientId = t.value;
    S.ocr.absents = comparer(S.ocr.props, t.value && t.value !== 'nouveau' ? t.value : null);
    rendrePatientScan();
    rendreOcr();
    majArchivage(f);
  }
});

window.addEventListener('hashchange', () => { fermerVisionneuse(); if (S.moi) render(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.visio) fermerVisionneuse(); });

// =====================================================================
// Messages
// =====================================================================
let minuteurToast;
function toast(msg, type = '') {
  const t = $('#toast');
  t.textContent = msg; t.className = '';
  void t.offsetWidth; // relance l'animation si un message en remplace un autre
  t.className = `visible ${type}`;
  if (type !== 'info') haptique(type === 'err' ? 'erreur' : 'succes');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => { t.className = ''; }, type === 'err' ? 5000 : 2500);
}

demarrer().catch((e) => toast(e.message || String(e), 'err')).finally(finOuverture);
