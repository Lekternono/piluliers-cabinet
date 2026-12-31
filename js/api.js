// Accès aux données — version Supabase
import { normaliser } from './ocr.js';

export function createApi(url, key) {
  const sb = window.supabase.createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, storageKey: 'piluliers-auth' }
  });

  const ok = ({ data, error }) => {
    if (error) throw new Error(traduireErreur(error.message));
    return data;
  };

  return {
    demo: false,

    async session() {
      const { data } = await sb.auth.getSession();
      return data.session ? { id: data.session.user.id, email: data.session.user.email } : null;
    },
    onAuthChange(cb) {
      sb.auth.onAuthStateChange((evt, session) => cb(evt, session ? { id: session.user.id, email: session.user.email } : null));
    },
    async signIn(email, password) {
      ok(await sb.auth.signInWithPassword({ email, password }));
    },
    async signUp(email, password) {
      const data = ok(await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin } }));
      return { needsConfirmation: !data.session };
    },
    async resetPassword(email) {
      ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin }));
    },
    async updatePassword(password) {
      ok(await sb.auth.updateUser({ password }));
    },
    async signOut() {
      await sb.auth.signOut();
    },

    async moi(userId) {
      return ok(await sb.from('membres').select('*').eq('user_id', userId).maybeSingle());
    },
    async rejoindre(code, nom) {
      ok(await sb.rpc('rejoindre_cabinet', { p_code: code, p_nom: nom }));
    },
    async membres() {
      return ok(await sb.from('membres').select('*').order('nom'));
    },
    async majMonNom(userId, nom) {
      ok(await sb.from('membres').update({ nom }).eq('user_id', userId));
    },
    async changerCode(code) {
      ok(await sb.rpc('changer_code_cabinet', { p_nouveau: code }));
    },

    async patients() {
      return ok(await sb.from('patients').select('*').order('nom').order('prenom'));
    },
    async savePatient(p) {
      const { id, created_at, updated_at, updated_by, ...champs } = p;
      if (id) return ok(await sb.from('patients').update(champs).eq('id', id).select().single());
      return ok(await sb.from('patients').insert(champs).select().single());
    },
    async deletePatient(id) {
      ok(await sb.from('patients').delete().eq('id', id));
    },

    async delivrances() {
      return ok(await sb.from('delivrances').select('*').order('date_retrait', { ascending: false }).limit(2000));
    },
    async saveDelivrance(d) {
      return ok(await sb.from('delivrances').insert(d).select().single());
    },
    async majNoteDelivrance(id, note) {
      return ok(await sb.from('delivrances').update({ note }).eq('id', id).select().single());
    },
    async deleteDelivrance(id) {
      ok(await sb.from('delivrances').delete().eq('id', id));
    },
    async pharmacies() {
      return ok(await sb.from('pharmacies').select('*').order('nom'));
    },
    async savePharmacie(ph) {
      const { id, created_at, ...champs } = ph;
      if (id) return ok(await sb.from('pharmacies').update(champs).eq('id', id).select().single());
      return ok(await sb.from('pharmacies').insert(champs).select().single());
    },
    async marquerEnvoi(ordonnanceId, pharmacieId, via, userId) {
      ok(await sb.from('ordonnances').update({ envoyee_le: new Date().toISOString(), envoyee_a: pharmacieId || null, envoyee_via: via, envoyee_par: userId }).eq('id', ordonnanceId));
    },

    async lignes() {
      return ok(await sb.from('lignes').select('*').order('created_at'));
    },
    async saveLigne(l) {
      const { id, created_at, modifie_par, modifie_le, valide_par, valide_le, statut_validation, ...champs } = l;
      if (id) return ok(await sb.from('lignes').update(champs).eq('id', id).select().single());
      return ok(await sb.from('lignes').insert(champs).select().single());
    },
    async deleteLigne(id) {
      ok(await sb.from('lignes').delete().eq('id', id));
    },

    async ordonnances() {
      return ok(await sb.from('ordonnances').select('*').order('date_prescription', { ascending: false }));
    },
    async saveOrdonnance(o) {
      const { id, created_at, created_by, ...champs } = o;
      if (id) return ok(await sb.from('ordonnances').update(champs).eq('id', id).select().single());
      return ok(await sb.from('ordonnances').insert(champs).select().single());
    },
    async deleteOrdonnance(o) {
      ok(await sb.from('ordonnances').delete().eq('id', o.id));
      const pages = [o.photo_path, ...(o.pages_sup || [])].filter(Boolean);
      if (pages.length) await sb.storage.from('documents').remove(pages);
    },
    async courriers() {
      return ok(await sb.from('courriers').select('*').order('date_courrier', { ascending: false }));
    },
    async saveCourrier(c) {
      const { id, created_at, created_by, ...champs } = c;
      if (id) return ok(await sb.from('courriers').update(champs).eq('id', id).select().single());
      return ok(await sb.from('courriers').insert(champs).select().single());
    },
    async deleteCourrier(c) {
      ok(await sb.from('courriers').delete().eq('id', c.id));
      if (c.pages?.length) await sb.storage.from('documents').remove(c.pages);
    },
    // Absences (feuille de facturation) et liste des patients vus chaque jour
    async tournee() {
      return ok(await sb.from('patients_tournee').select('*').order('nom').order('prenom'));
    },
    async saveTournee(t) {
      const { id, created_at, created_by, updated_at, updated_by, ...champs } = t;
      if (id) return ok(await sb.from('patients_tournee').update(champs).eq('id', id).select().single());
      return ok(await sb.from('patients_tournee').insert(champs).select().single());
    },
    async absences() {
      return ok(await sb.from('absences').select('*').order('debut', { ascending: false }).limit(5000));
    },
    async saveAbsence(a) {
      const { id, created_at, created_by, updated_at, updated_by, ...champs } = a;
      if (id) return ok(await sb.from('absences').update(champs).eq('id', id).select().single());
      return ok(await sb.from('absences').insert(champs).select().single());
    },
    // Envoi à la secrétaire : toutes les absences de la liste sont marquées envoyées, les patients rentrés sortent de la liste
    async transmettreAbsences(ids, idsRentres, userId) {
      const quand = new Date().toISOString();
      ok(await sb.from('absences').update({ envoyee_le: quand }).in('id', ids));
      if (idsRentres.length) ok(await sb.from('absences').update({ transmise_le: quand, transmise_par: userId }).in('id', idsRentres));
      return ok(await sb.from('absences').select('*').in('id', ids));
    },
    async pansements() {
      return ok(await sb.from('pansements').select('*').order('debut', { ascending: false }).limit(3000));
    },
    async savePansement(p) {
      const { id, created_at, created_by, updated_at, updated_by, ...champs } = p;
      if (id) return ok(await sb.from('pansements').update(champs).eq('id', id).select().single());
      return ok(await sb.from('pansements').insert(champs).select().single());
    },
    async deletePansement(id) {
      ok(await sb.from('pansements').delete().eq('id', id));
    },
    async transmettrePansements(ids, idsFinis, userId) {
      const quand = new Date().toISOString();
      ok(await sb.from('pansements').update({ envoyee_le: quand }).in('id', ids));
      if (idsFinis.length) ok(await sb.from('pansements').update({ transmise_le: quand, transmise_par: userId }).in('id', idsFinis));
      return ok(await sb.from('pansements').select('*').in('id', ids));
    },
    // Codes des boîtes à clés, portails et matériel (hors journal et hors ZIP, volontairement)
    async codes() {
      return ok(await sb.from('codes_acces').select('*').order('libelle'));
    },
    async saveCode(c) {
      const { id, ...champs } = c;
      if (id) return ok(await sb.from('codes_acces').update(champs).eq('id', id).select().single());
      return ok(await sb.from('codes_acces').insert(champs).select().single());
    },
    async deleteCode(id) {
      ok(await sb.from('codes_acces').delete().eq('id', id));
    },
    async deleteAbsence(id) {
      ok(await sb.from('absences').delete().eq('id', id));
    },
    async supprimerFichiers(paths) {
      try { if (paths.length) await sb.storage.from('documents').remove(paths); } catch { /* fichier déjà absent */ }
    },

    // Changements faits par les collègues, en direct (filtrés par les règles d'accès)
    ecouter(cb) {
      const canal = sb.channel('cabinet-' + Math.random().toString(36).slice(2));
      for (const table of ['patients', 'lignes', 'ordonnances', 'pharmacies', 'membres', 'delivrances', 'courriers', 'patients_tournee', 'absences', 'pansements', 'codes_acces']) {
        canal.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => cb(p));
      }
      canal.subscribe();
      return () => { try { sb.removeChannel(canal); } catch { /* déjà fermé */ } };
    },
    async molecules(cis) {
      return ok(await sb.from('medicaments_ref').select('cis, substances').in('cis', cis));
    },

    async journal(patientId) {
      return ok(await sb.from('journal').select('*').eq('patient_id', patientId).order('quand', { ascending: false }).limit(80));
    },
    async journalLigne(ligneId) {
      return ok(await sb.from('journal').select('*').eq('enreg_id', ligneId).order('quand', { ascending: false }).limit(60));
    },

    async signaler(etape, message) {
      try {
        await sb.from('diagnostics').insert({ etape, message: String(message || '').slice(0, 2000), appareil: navigator.userAgent.slice(0, 300) });
      } catch { /* ne jamais bloquer pour un diagnostic */ }
    },

    async chercherMedicaments(texte) {
      const q = normaliser(texte);
      if (q.length < 3) return [];
      return ok(await sb.rpc('chercher_medicaments', { p_q: q, p_n: 12 }));
    },
    async equivalents(cis) {
      return ok(await sb.rpc('equivalents_medicament', { p_cis: cis }));
    },
    async reconnaitre(lignes) {
      return ok(await sb.rpc('reconnaitre_medicaments', { p_lignes: lignes.map(normaliser) }));
    },

    async uploadPhoto(blob, dossier) {
      const pdf = blob.type === 'application/pdf';
      const path = `${dossier}/${crypto.randomUUID()}.${pdf ? 'pdf' : 'jpg'}`;
      ok(await sb.storage.from('documents').upload(path, blob, { contentType: pdf ? 'application/pdf' : 'image/jpeg', upsert: false }));
      return path;
    },
    async photoUrl(path) {
      const data = ok(await sb.storage.from('documents').createSignedUrl(path, 3600));
      return data.signedUrl;
    },

    async exportAll() {
      const [patients, lignes, ordonnances, membres, pharmacies, journal, delivrances, courriers, patients_tournee, absences, pansements] = await Promise.all([
        this.patients(), this.lignes(), this.ordonnances(), this.membres(), this.pharmacies(),
        sb.from('journal').select('*').order('quand', { ascending: false }).limit(20000).then(ok), this.delivrances(), this.courriers(),
        this.tournee(), this.absences(), this.pansements()
      ]);
      return { exporte_le: new Date().toISOString(), membres, patients, lignes, ordonnances, pharmacies, delivrances, courriers, patients_tournee, absences, pansements, journal };
    },
    async clePubliqueNotifications() {
      return ok(await sb.rpc('cle_publique_notifications'));
    },
    async abonner(a) {
      ok(await sb.from('abonnements_push').upsert(a, { onConflict: 'endpoint' }));
    },
    async desabonner(endpoint) {
      ok(await sb.from('abonnements_push').delete().eq('endpoint', endpoint));
    },
    async etatSauvegarde() {
      const r = ok(await sb.rpc('etat_sauvegarde'));
      return r?.[0] || { quand: null, par: null };
    },
    // Sauvegarde automatique du NAS : dernier passage et dernier passage réussi
    async etatSauvegardeNas() {
      const [dernier, dernierOk] = await Promise.all([
        sb.from('sauvegardes_nas').select('*').order('created_at', { ascending: false }).limit(1).then(ok),
        sb.from('sauvegardes_nas').select('*').eq('ok', true).order('created_at', { ascending: false }).limit(1).then(ok)
      ]);
      return { dernier: dernier[0] || null, dernierOk: dernierOk[0] || null };
    },
    async noterSauvegarde() {
      ok(await sb.rpc('noter_sauvegarde'));
    }
  };
}

function traduireErreur(m) {
  if (!m) return 'Erreur inconnue';
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou mot de passe incorrect';
  if (/Email not confirmed/i.test(m)) return 'E-mail pas encore confirmé : clique sur le lien reçu par mail';
  if (/User already registered/i.test(m)) return 'Un compte existe déjà avec cet e-mail';
  if (/Password should be at least/i.test(m)) return 'Mot de passe trop court (8 caractères minimum)';
  if (/rate limit/i.test(m)) return 'Trop de tentatives, réessaie dans quelques minutes';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Pas de connexion Internet';
  if (/row-level security|permission denied/i.test(m)) return 'Accès refusé';
  return m;
}
