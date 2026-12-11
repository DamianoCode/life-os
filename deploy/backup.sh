#!/bin/sh
# Kopia bazy Life OS: pg_dump (format custom) do S3 (np. Cloudflare R2) z rotacją. Uruchamiaj na serwerze z crona
# jako root, gdy kopie panelu nie wystarczają. Opis i odtwarzanie: docs/wdrozenie.md, „Kopie zapasowe”.
#
#   sh backup.sh /etc/life-os-backup.env
#
# Plik ze zmiennymi (chmod 600):
#   COMPOSE_PROJECT       nazwa projektu Compose (w Dokploy: nazwa aplikacji, np. life-os-abc123)
#   S3_ENDPOINT           np. https://<id-konta>.r2.cloudflarestorage.com
#   S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
#   S3_PREFIX             katalog w kubełku (domyślnie life-os)
#   S3_PROVIDER           dostawca w rclone (domyślnie Cloudflare; AWS, Minio, Other…)
#   KEEP_DAYS             ile dni trzymać kopie w S3 (domyślnie 30)
#   BACKUP_DIR            lokalny katalog kopii (domyślnie /var/backups/life-os, trzyma 3 dni)
set -eu

env_file=${1:-/etc/life-os-backup.env}
# shellcheck disable=SC1090
. "$env_file"
: "${COMPOSE_PROJECT:?}" "${S3_ENDPOINT:?}" "${S3_BUCKET:?}" "${S3_ACCESS_KEY_ID:?}" "${S3_SECRET_ACCESS_KEY:?}"
prefix=${S3_PREFIX:-life-os}
keep_days=${KEEP_DAYS:-30}
dir=${BACKUP_DIR:-/var/backups/life-os}
rclone_image=rclone/rclone:1.76.1

container=$(docker ps -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" \
  --filter label=com.docker.compose.service=db)
[ -n "$container" ] || { echo "Brak działającej usługi db w projekcie $COMPOSE_PROJECT" >&2; exit 1; }

umask 077
mkdir -p "$dir"
file="life-os-$(date -u +%Y%m%dT%H%M%SZ).dump"
# Superużytkownik postgres: tabele mają wymuszone RLS, więc zrzut jako właściciel tabel nie byłby pełny.
docker exec "$container" pg_dump --username=postgres --dbname=life_os --format=custom > "$dir/$file.part"
mv "$dir/$file.part" "$dir/$file"

export RCLONE_CONFIG_S3_TYPE=s3
export RCLONE_CONFIG_S3_PROVIDER="${S3_PROVIDER:-Cloudflare}"
export RCLONE_CONFIG_S3_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_S3_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_S3_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
# Token z uprawnieniami tylko do obiektów nie może sprawdzać ani zakładać kubełka.
export RCLONE_CONFIG_S3_NO_CHECK_BUCKET=true
# `-e NAZWA` bez wartości: klucze nie trafiają do listy procesów.
rclone() {
  docker run --rm -v "$dir:/data:ro" \
    -e RCLONE_CONFIG_S3_TYPE -e RCLONE_CONFIG_S3_PROVIDER -e RCLONE_CONFIG_S3_ENDPOINT \
    -e RCLONE_CONFIG_S3_ACCESS_KEY_ID -e RCLONE_CONFIG_S3_SECRET_ACCESS_KEY -e RCLONE_CONFIG_S3_NO_CHECK_BUCKET \
    "$rclone_image" "$@"
}
rclone copyto "/data/$file" "s3:$S3_BUCKET/$prefix/$file"
rclone delete --min-age "${keep_days}d" --include "life-os-*.dump" "s3:$S3_BUCKET/$prefix/"

find "$dir" -name 'life-os-*.dump' -mtime +3 -delete
echo "Kopia $file wysłana do s3:$S3_BUCKET/$prefix/"
