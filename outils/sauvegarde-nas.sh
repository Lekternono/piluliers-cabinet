#!/bin/bash
# =====================================================================
# Piluliers du cabinet : installation de la sauvegarde automatique sur le NAS Synology
# À lancer une seule fois, en SSH sur le NAS :  sudo bash sauvegarde-nas.sh
# Crée /volume1/backups/piluliers/ avec :
#   sauvegarde.sh  : le script lancé chaque nuit par le Planificateur de tâches
#   .config        : les accès (lisible par root uniquement)
#   base/          : copie de la base chaque jour (60 jours) + une par mois (10 ans)
#   comptes/       : comptes de connexion des infirmiers (60 jours)
#   fichiers/      : tous les scans (ordonnances, courriers), jamais effacés
#   journaux/      : un compte rendu par nuit (90 jours)
# Aucun mot de passe n'est écrit dans ce fichier : il les demande à l'installation.
# =====================================================================
set -u
BASE=/volume1/backups/piluliers
REF=gvkpxtoznrfawmtftzvz
S3_ENDPOINT="https://$REF.storage.supabase.co/storage/v1/s3"
S3_REGION=eu-west-3
BUCKET=documents

vert() { printf '\033[32m%s\033[0m\n' "$*"; }
rouge() { printf '\033[31m%s\033[0m\n' "$*"; }
titre() { printf '\n\033[1m%s\033[0m\n' "$*"; }

[ "$(id -u)" = "0" ] || { rouge "Lance le script avec sudo : sudo bash $0"; exit 1; }
DOCKER=$(command -v docker || echo /usr/local/bin/docker)
[ -x "$DOCKER" ] || { rouge "Docker introuvable : installe Container Manager depuis le Centre de paquets."; exit 1; }
[ -d /volume1/backups ] || { rouge "Le dossier partagé « backups » n'existe pas sur /volume1."; exit 1; }

titre "1/4  Accès à la base"
echo "Colle la chaîne « Session pooler » (Supabase › Connect › Session pooler), puis Entrée :"
echo "  elle ressemble à postgresql://postgres.$REF:[YOUR-PASSWORD]@aws-1-eu-west-3.pooler.supabase.com:5432/postgres"
read -r URI
PG_USER=$(echo "$URI" | sed -E 's#^postgres(ql)?://([^:]+):.*$#\2#')
PG_HOST=$(echo "$URI" | sed -E 's#^.*@([^:/]+).*$#\1#')
PG_PORT=$(echo "$URI" | sed -E 's#^.*@[^:/]+:([0-9]+).*$#\1#')
PG_DB=$(echo "$URI" | sed -E 's#^.*/([^/?]+)(\?.*)?$#\1#')
[ "$PG_PORT" = "$URI" ] && PG_PORT=5432
case "$PG_USER" in postgres.$REF) ;; *) rouge "Chaîne non reconnue (utilisateur « $PG_USER »). Copie bien la chaîne Session pooler."; exit 1;; esac
read -r -s -p "Mot de passe de la base (il ne s'affiche pas) : " PG_PASSWORD; echo

titre "2/4  Accès aux scans"
echo "Supabase › Storage › S3 › New access key : colle les deux valeurs."
read -r -p "Access key ID : " S3_KEY
read -r -s -p "Secret access key (ne s'affiche pas) : " S3_SECRET; echo

mkdir -p "$BASE"/{base/quotidien,base/mensuel,comptes,fichiers,journaux}
umask 077
cat > "$BASE/.config" <<CONF
PG_HOST='$PG_HOST'
PG_PORT='$PG_PORT'
PG_USER='$PG_USER'
PG_DB='$PG_DB'
PG_PASSWORD='$PG_PASSWORD'
PGPASSWORD='$PG_PASSWORD'
RCLONE_S3_PROVIDER='Other'
RCLONE_S3_ENDPOINT='$S3_ENDPOINT'
RCLONE_S3_REGION='$S3_REGION'
RCLONE_S3_ACCESS_KEY_ID='$S3_KEY'
RCLONE_S3_SECRET_ACCESS_KEY='$S3_SECRET'
RCLONE_S3_FORCE_PATH_STYLE='true'
CONF
chmod 600 "$BASE/.config"

titre "3/4  Écriture du script de chaque nuit"
SCRIPT="$BASE/sauvegarde.sh"
cat > "$SCRIPT" <<'SCRIPT_FIN'
#!/bin/bash
# Sauvegarde nocturne de l'appli Piluliers (lancé par le Planificateur de tâches DSM, utilisateur root)
BASE=/volume1/backups/piluliers
set -a; . "$BASE/.config"; set +a
DOCKER=$(command -v docker || echo /usr/local/bin/docker)
DATE=$(date +%Y-%m-%d)
GARDER_JOURS=60
exec > >(tee -a "$BASE/journaux/$DATE.log") 2>&1
echo "=== Sauvegarde du $(date '+%d/%m/%Y %H:%M') ==="
PGOPTS=(-h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB")
MSG=""

# 1. Base de données (tables, règles d'accès, historique)
DUMP="$BASE/base/quotidien/piluliers_$DATE.sql.gz"
if "$DOCKER" run --rm --network host -e PGPASSWORD postgres:17 pg_dump "${PGOPTS[@]}" -n public --no-owner | gzip > "$DUMP" \
   && [ "$(stat -c %s "$DUMP")" -gt 5000 ]; then
  BASE_OK=true; echo "Base : OK ($(du -h "$DUMP" | cut -f1))"
  [ "$(date +%d)" = "01" ] && cp "$DUMP" "$BASE/base/mensuel/" && echo "Copie mensuelle conservée 10 ans"
else
  BASE_OK=false; MSG="échec sauvegarde base"; rm -f "$DUMP"; echo "Base : ÉCHEC"
fi
find "$BASE/base/quotidien" -name 'piluliers_*.sql.gz' -mtime +$GARDER_JOURS -delete
find "$BASE/base/mensuel" -name 'piluliers_*.sql.gz' -mtime +3660 -delete

# 2. Comptes de connexion des infirmiers (pour restaurer sans recréer les comptes)
COMPTES="$BASE/comptes/comptes_$DATE.sql.gz"
if "$DOCKER" run --rm --network host -e PGPASSWORD postgres:17 pg_dump "${PGOPTS[@]}" --data-only -t auth.users -t auth.identities | gzip > "$COMPTES" \
   && [ "$(stat -c %s "$COMPTES")" -gt 500 ]; then
  echo "Comptes : OK"
else
  rm -f "$COMPTES"; MSG="$MSG comptes non copiés"; echo "Comptes : ÉCHEC (non bloquant)"
fi
find "$BASE/comptes" -name 'comptes_*.sql.gz' -mtime +$GARDER_JOURS -delete

# 3. Scans : copie de tout ce qui est nouveau ; rien n'est jamais effacé sur le NAS
if "$DOCKER" run --rm --network host -e RCLONE_S3_PROVIDER -e RCLONE_S3_ENDPOINT -e RCLONE_S3_REGION -e RCLONE_S3_ACCESS_KEY_ID \
     -e RCLONE_S3_SECRET_ACCESS_KEY -e RCLONE_S3_FORCE_PATH_STYLE -v "$BASE/fichiers:/data" \
     rclone/rclone:latest copy :s3:documents /data/documents; then
  FICH_OK=true; echo "Scans : OK"
else
  FICH_OK=false; MSG="$MSG échec copie scans"; echo "Scans : ÉCHEC"
fi
NB=$(find "$BASE/fichiers" -type f 2>/dev/null | wc -l | tr -d ' ')
MO=$(du -sm "$BASE" | cut -f1)

# 4. Compte rendu visible dans l'appli (Réglages › Sauvegarde)
OK=false; $BASE_OK && $FICH_OK && OK=true
MSG=$(echo "$MSG" | tr -d "'" | xargs)
if "$DOCKER" run --rm --network host -e PGPASSWORD postgres:17 psql "${PGOPTS[@]}" -q -c \
   "insert into public.sauvegardes_nas(ok,base_ok,fichiers_ok,fichiers,taille_mo,message) values ($OK,$BASE_OK,$FICH_OK,$NB,$MO,nullif('$MSG',''));"; then
  echo "Compte rendu : enregistré dans l'appli"
else
  echo "Compte rendu : ÉCHEC d'écriture"
fi
find "$BASE/journaux" -name '*.log' -mtime +90 -delete
echo "Terminé : base=$BASE_OK scans=$FICH_OK ($NB fichiers, $MO Mo au total)"
$OK
SCRIPT_FIN
chmod 700 "$SCRIPT"
chmod 700 "$BASE"

titre "4/4  Tests et première sauvegarde (le premier lancement télécharge les outils, 1 à 3 minutes)"
export PGPASSWORD="$PG_PASSWORD"
if N=$("$DOCKER" run --rm --network host -e PGPASSWORD postgres:17 psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" -tA \
        -c "select count(*) from public.patients" 2>/tmp/pil_err); then
  vert "✓ Connexion à la base ($N fiches patients)"
else
  rouge "✗ Connexion à la base impossible :"; sed 's/^/   /' /tmp/pil_err | tail -3
  echo "   Vérifie le mot de passe et la chaîne Session pooler, puis relance ce script."; exit 1
fi
set -a; . "$BASE/.config"; set +a
if NBS=$("$DOCKER" run --rm --network host -e RCLONE_S3_PROVIDER -e RCLONE_S3_ENDPOINT -e RCLONE_S3_REGION -e RCLONE_S3_ACCESS_KEY_ID \
          -e RCLONE_S3_SECRET_ACCESS_KEY -e RCLONE_S3_FORCE_PATH_STYLE rclone/rclone:latest lsf -R --files-only :s3:documents 2>/tmp/pil_err | wc -l) \
   && [ "$NBS" -gt 0 ]; then
  vert "✓ Accès aux scans ($NBS fichiers)"
else
  rouge "✗ Accès aux scans impossible :"; sed 's/^/   /' /tmp/pil_err | tail -3
  echo "   Vérifie la clé S3 (Access key ID et Secret), puis relance ce script."; exit 1
fi
if bash "$SCRIPT"; then
  vert "✓ Première sauvegarde réussie. Elle apparaît dans l'appli : Réglages › Sauvegarde."
  echo
  echo "Reste à créer la tâche planifiée (voir la fiche) : script à lancer chaque nuit :"
  echo "   bash $SCRIPT"
else
  rouge "✗ La première sauvegarde a échoué : voir $BASE/journaux/$(date +%Y-%m-%d).log"; exit 1
fi
