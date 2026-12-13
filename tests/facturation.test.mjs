// Tests du calcul des passages à ne pas facturer (js/facturation.js)
// Lancer avant chaque mise en ligne :  node tests/facturation.test.mjs
// Rappel : départ « avant » = soin non fait ; départ « après » = soin fait ;
//          retour « avant » = soin fait ; retour « après » = soin non fait.
import { soinsManques, nbPassagesManques, passageSuivant, passagePrecedent, aVerifier } from '../js/facturation.js';

let ok = 0, ko = 0;
const egal = (nom, obtenu, attendu) => {
  const a = JSON.stringify(obtenu), b = JSON.stringify(attendu);
  if (a === b) ok++; else { ko++; console.error(`✗ ${nom}\n    obtenu  : ${a}\n    attendu : ${b}`); }
};
const abs = (debut, debut_moment, debut_soin, retour = null, retour_moment = null, retour_soin = null, extra = {}) =>
  ({ debut, debut_moment, debut_soin, retour, retour_moment, retour_soin, ...extra });
const P = (d, m) => ({ d, m });

// ── Passages voisins (changements de jour, de mois, d'année, d'heure) ──
egal('suivant matin → midi', passageSuivant(P('2026-12-10', 0)), P('2026-12-10', 1));
egal('suivant soir → matin du lendemain', passageSuivant(P('2026-12-10', 2)), P('2026-12-11', 0));
egal('suivant soir fin de mois', passageSuivant(P('2026-11-30', 2)), P('2026-12-01', 0));
egal('suivant soir 31 décembre', passageSuivant(P('2026-12-31', 2)), P('2027-01-01', 0));
egal('suivant soir 28 février 2027', passageSuivant(P('2027-02-28', 2)), P('2027-03-01', 0));
egal('suivant soir 28 février 2028 (bissextile)', passageSuivant(P('2028-02-28', 2)), P('2028-02-29', 0));
egal('suivant passage à l\'heure d\'été', passageSuivant(P('2027-03-27', 2)), P('2027-03-28', 0));
egal('suivant passage à l\'heure d\'hiver', passageSuivant(P('2026-10-24', 2)), P('2026-10-25', 0));
egal('précédent matin → soir de la veille', passagePrecedent(P('2026-12-01', 0)), P('2026-11-30', 2));
egal('précédent 1er janvier', passagePrecedent(P('2027-01-01', 0)), P('2026-12-31', 2));
egal('précédent soir → midi', passagePrecedent(P('2026-12-10', 2)), P('2026-12-10', 1));

// ── Départ : quel est le premier passage non facturé ──
egal('départ matin avant le soin', soinsManques(abs('2026-12-10', 'matin', 'avant')).premier, P('2026-12-10', 0));
egal('départ matin après le soin', soinsManques(abs('2026-12-10', 'matin', 'apres')).premier, P('2026-12-10', 1));
egal('départ midi avant le soin', soinsManques(abs('2026-12-10', 'midi', 'avant')).premier, P('2026-12-10', 1));
egal('départ midi après le soin', soinsManques(abs('2026-12-10', 'midi', 'apres')).premier, P('2026-12-10', 2));
egal('départ soir avant le soin', soinsManques(abs('2026-12-10', 'soir', 'avant')).premier, P('2026-12-10', 2));
egal('départ soir après le soin → lendemain matin', soinsManques(abs('2026-12-10', 'soir', 'apres')).premier, P('2026-12-11', 0));
egal('retour non connu : pas de dernier passage', soinsManques(abs('2026-12-10', 'matin', 'avant')).dernier, null);
egal('retour non connu : pas de décompte', nbPassagesManques(abs('2026-12-10', 'matin', 'avant')), null);

// ── Retour : quel est le dernier passage non facturé ──
egal('retour matin avant le soin → soir de la veille', soinsManques(abs('2026-12-10', 'matin', 'avant', '2026-12-12', 'matin', 'avant')).dernier, P('2026-12-11', 2));
egal('retour matin après le soin → ce matin', soinsManques(abs('2026-12-10', 'matin', 'avant', '2026-12-12', 'matin', 'apres')).dernier, P('2026-12-12', 0));
egal('retour midi avant le soin → ce matin', soinsManques(abs('2026-12-10', 'matin', 'avant', '2026-12-12', 'midi', 'avant')).dernier, P('2026-12-12', 0));
egal('retour soir après le soin → ce soir', soinsManques(abs('2026-12-10', 'matin', 'avant', '2026-12-12', 'soir', 'apres')).dernier, P('2026-12-12', 2));

// ── Nombre de passages non facturés ──
egal('un jour entier (matin avant → lendemain matin avant)', nbPassagesManques(abs('2026-12-10', 'matin', 'avant', '2026-12-11', 'matin', 'avant')), 3);
egal('vacances du matin après au lundi soir après', nbPassagesManques(abs('2026-12-01', 'matin', 'apres', '2026-12-07', 'soir', 'apres')), 20);
egal('consultation : seulement le midi', nbPassagesManques(abs('2026-12-17', 'midi', 'avant', '2026-12-17', 'soir', 'avant')), 1);
egal('consultation : seulement le matin', nbPassagesManques(abs('2026-12-17', 'matin', 'avant', '2026-12-17', 'midi', 'avant')), 1);
egal('parti après le soin, revenu avant le suivant : aucun', soinsManques(abs('2026-12-17', 'matin', 'apres', '2026-12-17', 'midi', 'avant')).aucun, true);
egal('… et zéro passage', nbPassagesManques(abs('2026-12-17', 'matin', 'apres', '2026-12-17', 'midi', 'avant')), 0);
egal('parti et revenu au même moment, avant le soin : aucun', soinsManques(abs('2026-12-17', 'midi', 'avant', '2026-12-17', 'midi', 'avant')).aucun, true);
egal('parti avant, revenu après le même soin : 1 passage', nbPassagesManques(abs('2026-12-17', 'midi', 'avant', '2026-12-17', 'midi', 'apres')), 1);
egal('nuit du soir après au matin avant : aucun', soinsManques(abs('2026-12-17', 'soir', 'apres', '2026-12-18', 'matin', 'avant')).aucun, true);
egal('nuit du soir avant au matin après : 2 passages', nbPassagesManques(abs('2026-12-17', 'soir', 'avant', '2026-12-18', 'matin', 'apres')), 2);
egal('hospitalisation sur fin de mois', nbPassagesManques(abs('2026-11-29', 'soir', 'avant', '2026-12-02', 'midi', 'avant')), 8);
egal('hospitalisation sur fin d\'année', nbPassagesManques(abs('2026-12-30', 'matin', 'avant', '2027-01-02', 'matin', 'avant')), 9);
egal('hospitalisation sur 29 février', nbPassagesManques(abs('2028-02-28', 'matin', 'avant', '2028-03-01', 'matin', 'avant')), 6);
egal('hospitalisation sur changement d\'heure', nbPassagesManques(abs('2027-03-27', 'matin', 'avant', '2027-03-29', 'matin', 'avant')), 6);
egal('long séjour : 30 jours pleins', nbPassagesManques(abs('2026-11-01', 'matin', 'avant', '2026-12-01', 'matin', 'avant')), 90);
egal('moment absent : traité comme le matin', soinsManques({ debut: '2026-12-10', debut_soin: 'avant' }).premier, P('2026-12-10', 0));

// ── Décès : pas de retour, facturation arrêtée à partir du passage suivant le dernier soin ──
egal('décès soir après le soin', soinsManques(abs('2026-12-12', 'soir', 'apres', null, null, null, { motif: 'deces' })), { premier: P('2026-12-13', 0), dernier: null, aucun: false });
egal('décès matin avant le soin', soinsManques(abs('2026-12-12', 'matin', 'avant', null, null, null, { motif: 'deces' })).premier, P('2026-12-12', 0));

// ── Rappel « absence à vérifier » (7 jours sans retour) ──
const ouverte = (debut, extra = {}) => ({ motif: 'hospitalisation', debut, retour: null, ...extra });
egal('6 jours : pas encore', aVerifier(ouverte('2026-12-07'), '2026-12-13'), false);
egal('7 jours : à vérifier', aVerifier(ouverte('2026-12-06'), '2026-12-13'), true);
egal('vérifiée il y a 3 jours : pas encore', aVerifier(ouverte('2026-11-20', { verifiee_le: '2026-12-10' }), '2026-12-13'), false);
egal('vérifiée il y a 7 jours : de nouveau', aVerifier(ouverte('2026-11-20', { verifiee_le: '2026-12-06' }), '2026-12-13'), true);
egal('retour connu : jamais', aVerifier(ouverte('2026-11-01', { retour: '2026-12-20' }), '2026-12-13'), false);
egal('décès : jamais', aVerifier(ouverte('2026-11-01', { motif: 'deces' }), '2026-12-13'), false);
egal('absence à venir : jamais', aVerifier(ouverte('2026-12-20'), '2026-12-13'), false);
egal('déjà transmise : jamais', aVerifier(ouverte('2026-11-01', { transmise_le: '2026-12-01T10:00:00Z' }), '2026-12-13'), false);

console.log(`${ko ? '✗' : '✓'} ${ok}/${ok + ko} tests réussis`);
process.exit(ko ? 1 : 0);
