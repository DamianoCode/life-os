#!/bin/sh
# Kopia bazy Life OS: pg_dump (format custom) do S3 (np. Cloudflare R2) z rotacją. Główna ścieżka kopii:
# uruchamiaj na serwerze z crona jako root. Opis i odtwarzanie: docs/wdrozenie.md, „Kopie zapasowe”.
#
#   sh backup.sh /etc/life-os-backup.env               zrzut, wysyłka, rotacja
#   sh backup.sh /etc/life-os-backup.env lista         kopie w S3
#   sh backup.sh /etc/life-os-backup.env pobierz PLIK  kopia z S3 do BACKUP_DIR (do odtworzenia)
#
# Plik ze zmiennymi (chmod 600, właściciel root):
#   COMPOSE_PROJECT       nazwa projektu Compose (w Dokploy: nazwa aplikacji, np. life-os-abc123)
#   S3_ENDPOINT           np. https://<id-konta>.r2.cloudflarestorage.com
#   S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY
#   S3_PREFIX             katalog w kubełku (domyślnie life-os)
#   S3_PROVIDER           dostawca w rclone (domyślnie Cloudflare; AWS, Minio, Other…)
#   KEEP_DAYS             ile dni trzymać kopie w S3 (domyślnie 30)
#   BACKUP_DIR            lokalny katalog kopii (domyślnie /var/backups/life-os, trzyma 3 dni)
#   BACKUP_HEARTBEAT_URL  opcjonalny adres monitora „heartbeat”, wywoływany po udanej kopii (brak sygnału = alarm)
set -eu

env_file=${1:-/etc/life-os-backup.env}
action=${2:-kopia}
# shellcheck disable=SC1090
. "$env_file"
: "${S3_ENDPOINT:?}" "${S3_BUCKET:?}" "${S3_ACCESS_KEY_ID:?}" "${S3_SECRET_ACCESS_KEY:?}"
prefix=${S3_PREFIX:-life-os}
keep_days=${KEEP_DAYS:-30}
dir=${BACKUP_DIR:-/var/backups/life-os}
rclone_image=rclone/rclone:1.76.1

umask 077
mkdir -p "$dir"

export RCLONE_CONFIG_S3_TYPE=s3
export RCLONE_CONFIG_S3_PROVIDER="${S3_PROVIDER:-Cloudflare}"
export RCLONE_CONFIG_S3_ENDPOINT="$S3_ENDPOINT"
export RCLONE_CONFIG_S3_ACCESS_KEY_ID="$S3_ACCESS_KEY_ID"
export RCLONE_CONFIG_S3_SECRET_ACCESS_KEY="$S3_SECRET_ACCESS_KEY"
# Token z uprawnieniami tylko do obiektów nie może sprawdzać ani zakładać kubełka.
export RCLONE_CONFIG_S3_NO_CHECK_BUCKET=true
# `-e NAZWA` bez wartości: klucze nie trafiają do listy procesów ani do historii powłoki.
rclone() {
  mount=$1
  shift
  docker run --rm -v "$dir:/data:$mount" \
    -e RCLONE_CONFIG_S3_TYPE -e RCLONE_CONFIG_S3_PROVIDER -e RCLONE_CONFIG_S3_ENDPOINT \
    -e RCLONE_CONFIG_S3_ACCESS_KEY_ID -e RCLONE_CONFIG_S3_SECRET_ACCESS_KEY -e RCLONE_CONFIG_S3_NO_CHECK_BUCKET \
    "$rclone_image" --retries 3 --low-level-retries 3 "$@"
}

case $action in
  lista)
    rclone ro lsl "s3:$S3_BUCKET/$prefix/"
    exit 0
    ;;
  pobierz)
    name=${3:?Podaj nazwę pliku z listy}
    case $name in life-os-*.dump) ;; *) echo "Nieznana nazwa pliku: $name" >&2; exit 1 ;; esac
    # Bez daty z S3: stara kopia z datą sprzed 3 dni nie zniknie przy najbliższej rotacji.
    rclone rw copyto --local-no-set-modtime "s3:$S3_BUCKET/$prefix/$name" "/data/$name"
    echo "Pobrano $dir/$name"
    exit 0
    ;;
  kopia) ;;
  *) echo "Nieznane polecenie: $action (kopia, lista, pobierz)" >&2; exit 1 ;;
esac

: "${COMPOSE_PROJECT:?}"
container=$(docker ps -q --filter "label=com.docker.compose.project=$COMPOSE_PROJECT" \
  --filter label=com.docker.compose.service=db)
[ -n "$container" ] || { echo "Brak działającej usługi db w projekcie $COMPOSE_PROJECT" >&2; exit 1; }

file="life-os-$(date -u +%Y%m%dT%H%M%SZ).dump"
# Zawsze, także po błędzie zrzutu albo wysyłki: bez niedokończonego pliku i bez lokalnych kopii starszych niż 3 dni.
cleanup() {
  rm -f "$dir/$file.part"
  find "$dir" -name 'life-os-*.dump' -mtime +3 -delete
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP

# Superużytkownik postgres i pełne uprawnienia (bez --no-acl): tabele mają wymuszone RLS, a role aplikacji
# dostają dostęp przez GRANT-y z migracji, których po odtworzeniu nikt nie powtórzy.
docker exec "$container" pg_dump --username=postgres --dbname=life_os --format=custom > "$dir/$file.part"
mv "$dir/$file.part" "$dir/$file"

rclone ro copyto "/data/$file" "s3:$S3_BUCKET/$prefix/$file"
rclone ro delete --min-age "${keep_days}d" --include "life-os-*.dump" "s3:$S3_BUCKET/$prefix/"

echo "Kopia $file wysłana do s3:$S3_BUCKET/$prefix/"
if [ -n "${BACKUP_HEARTBEAT_URL:-}" ]; then
  curl -fsS -m 10 --retry 3 -o /dev/null "$BACKUP_HEARTBEAT_URL" || echo "Nie udało się wysłać sygnału heartbeat" >&2
fi
