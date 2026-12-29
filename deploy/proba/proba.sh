#!/usr/bin/env bash
# Próba generalna wdrożenia: deploy/compose.yaml bez zmian, za Traefikiem z HTTPS, z pocztą wymagającą szyfrowania
# i magazynem S3, a potem kopia i odtworzenie na pustym serwerze według docs/wdrozenie.md. Wszystko lokalnie i na
# wymyślonych danych. Uruchamia ją CI (.github/workflows/obraz.yml); opis: docs/rozwoj.md, „Próba wdrożenia”.
#
#   proba.sh start      stos z obrazu PROBA_IMAGE (domyślnie life-os:proba)
#   proba.sh kopia      kopia do S3; sprawdza też, że błąd wysyłki kończy się błędem
#   proba.sh awaria     usuwa bazę i pliki serwera, stawia pusty stos
#   proba.sh odtworz    pobiera kopię z S3 i odtwarza bazę
#   proba.sh koniec     usuwa wszystko
set -euo pipefail

repo=$(cd "$(dirname "$0")/../.." && pwd)
export PROBA_DIR=${PROBA_DIR:-/tmp/life-os-proba}
export PROBA_HTTPS_PORT=${PROBA_HTTPS_PORT:-18443} PROBA_MAIL_PORT=${PROBA_MAIL_PORT:-18025}
project=life-os-proba
s3=life-os-proba-s3
domain=life.test

compose() {
  docker compose -p "$project" --env-file "$PROBA_DIR/stos.env" \
    -f "$repo/deploy/compose.yaml" -f "$repo/deploy/proba/compose.yaml" "$@"
}
backup() { sh "$repo/deploy/backup.sh" "$PROBA_DIR/kopia.env" "$@"; }
health() { curl -s -o /dev/null -w '%{http_code}' --cacert "$PROBA_DIR/certy/ca.pem" --resolve "$domain:$PROBA_HTTPS_PORT:127.0.0.1" "https://$domain:$PROBA_HTTPS_PORT/zdrowie"; }
expect_health() {
  for _ in $(seq 30); do
    [ "$(health)" = "$1" ] && { echo "/zdrowie: $1"; return; }
    sleep 1
  done
  echo "/zdrowie nie odpowiada $1" >&2
  return 1
}
fail() { echo "$1" >&2; exit 1; }

certificates() {
  mkdir -p "$PROBA_DIR/certy"
  cd "$PROBA_DIR/certy"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -keyout ca.key -out ca.pem -subj "/CN=Life OS proba" 2>/dev/null
  openssl req -newkey rsa:2048 -nodes -keyout serwer.key -out serwer.csr -subj "/CN=$domain" 2>/dev/null
  printf 'subjectAltName=DNS:%s,DNS:poczta.test\n' "$domain" > san
  openssl x509 -req -in serwer.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -extfile san -out serwer.pem 2>/dev/null
  # Czytają je procesy bez roota w kontenerach.
  chmod 755 "$PROBA_DIR" . && chmod 644 ca.pem serwer.pem serwer.key
  cd "$repo"
}

# Uzupełnia deploy/.env.example tak, jak robi się to w panelu. Brak zmiennej na liście to błąd listy.
variables() {
  cp "$repo/deploy/.env.example" "$PROBA_DIR/stos.env"
  chmod 600 "$PROBA_DIR/stos.env"
  local pair name
  for pair in "LIFE_OS_IMAGE=${PROBA_IMAGE:-life-os:proba}" "APP_DOMAIN=$domain" "BETTER_AUTH_SECRET=$(openssl rand -base64 32)" \
    "POSTGRES_PASSWORD=$(openssl rand -hex 32)" "LIFE_MIGRATION_PASSWORD=$(openssl rand -hex 32)" \
    "LIFE_AUTH_PASSWORD=$(openssl rand -hex 32)" "LIFE_APP_PASSWORD=$(openssl rand -hex 32)" \
    "ADMIN_EMAILS=admin@example.test" "SMTP_URL=smtp://life-os:proba@poczta.test:1025" "MAIL_FROM=Life OS <life-os@example.test>"; do
    name=${pair%%=*}
    grep -q "^$name=" "$PROBA_DIR/stos.env" || fail "Brak $name w deploy/.env.example"
    grep -v "^$name=" "$PROBA_DIR/stos.env" > "$PROBA_DIR/stos.nowy" || true
    printf '%s\n' "$pair" >> "$PROBA_DIR/stos.nowy"
    mv "$PROBA_DIR/stos.nowy" "$PROBA_DIR/stos.env"
  done
}

storage() {
  local gateway
  gateway=$(docker network inspect bridge -f '{{(index .IPAM.Config 0).Gateway}}')
  mkdir -p "$PROBA_DIR/s3/kopie"
  docker run -d --name "$s3" -p "$gateway:19000:9000" -v "$PROBA_DIR/s3:/magazyn" rclone/rclone:1.76.1 \
    serve s3 /magazyn --addr :9000 --auth-key klucz,sekret-proby >/dev/null
  cat > "$PROBA_DIR/kopia.env" <<EOF
COMPOSE_PROJECT=$project
S3_ENDPOINT=http://$gateway:19000
S3_BUCKET=kopie
S3_ACCESS_KEY_ID=klucz
S3_SECRET_ACCESS_KEY=sekret-proby
S3_PROVIDER=Rclone
BACKUP_DIR=$PROBA_DIR/kopie
EOF
  # Na serwerze klucz prywatny jest tylko w menedżerze haseł.
  age-keygen -o "$PROBA_DIR/klucz-prywatny" 2>/dev/null
  echo "AGE_RECIPIENT=$(age-keygen -y "$PROBA_DIR/klucz-prywatny")" >> "$PROBA_DIR/kopia.env"
  chmod 600 "$PROBA_DIR/kopia.env"
}

case ${1:-} in
  start)
    [ ! -e "$PROBA_DIR/stos.env" ] || fail "Próba już trwa. Najpierw: proba.sh koniec"
    mkdir -p "$PROBA_DIR"
    certificates
    variables
    storage
    compose up -d --wait --wait-timeout 180 db app traefik poczta
    expect_health 200
    # Awaria bazy: 503 z aplikacji, a po powrocie bazy aplikacja wstaje sama.
    compose stop db
    expect_health 503
    compose start db
    expect_health 200
    ;;
  kopia)
    # Stara kopia w S3 i lokalnie: rotacja ma ją usunąć.
    mkdir -p "$PROBA_DIR/s3/kopie/life-os" "$PROBA_DIR/kopie"
    for old in life-os-20200101T000000Z.dump life-os-20200101T000000Z.dump.age; do
      echo stara > "$PROBA_DIR/s3/kopie/life-os/$old"
      echo stara > "$PROBA_DIR/kopie/$old"
      touch -d '40 days ago' "$PROBA_DIR/s3/kopie/life-os/$old" "$PROBA_DIR/kopie/$old"
    done
    backup
    backup lista
    [ -z "$(find "$PROBA_DIR/s3" "$PROBA_DIR/kopie" -name '*20200101*')" ] || fail "Stara kopia nie zniknęła"
    # W S3 tylko zaszyfrowane pliki; zwykły zrzut zaczyna się od PGDMP, a zaszyfrowany od nagłówka age.
    for file in "$PROBA_DIR"/s3/kopie/life-os/*; do
      [ "$(head -c 21 "$file")" = age-encryption.org/v1 ] || fail "Niezaszyfrowany plik w S3: $file"
    done
    # Bez klucza publicznego nic nie wychodzi: jawna kopia tylko na wyraźne życzenie.
    sed '/^AGE_RECIPIENT=/d' "$PROBA_DIR/kopia.env" > "$PROBA_DIR/zla.env"
    if sh "$repo/deploy/backup.sh" "$PROBA_DIR/zla.env" >/dev/null 2>&1; then fail "Kopia bez AGE_RECIPIENT udała się"; fi
    # Zły klucz S3 musi dać błąd: inaczej cron wysłałby sygnał „kopia zrobiona”.
    sed 's/^S3_SECRET_ACCESS_KEY=.*/S3_SECRET_ACCESS_KEY=zly/' "$PROBA_DIR/kopia.env" > "$PROBA_DIR/zla.env"
    if sh "$repo/deploy/backup.sh" "$PROBA_DIR/zla.env" >/dev/null 2>&1; then fail "Kopia ze złym kluczem S3 udała się"; fi
    echo "Zły klucz S3: błąd, jak powinno być"
    ;;
  awaria)
    compose down -v
    rm -rf "$PROBA_DIR/kopie"
    compose up -d --wait --wait-timeout 180 db app traefik poczta
    expect_health 200
    ;;
  odtworz)
    # Kroki z docs/wdrozenie.md, „Odtwarzanie”.
    db=$project-db-1
    docker stop "$project-app-1" >/dev/null
    name=$(backup lista | awk '{print $NF}' | sort | head -1)
    [ -n "$name" ] || fail "Brak kopii w S3"
    backup pobierz "$name"
    age-keygen 2>/dev/null | grep '^AGE' > "$PROBA_DIR/obcy-klucz"
    if backup odszyfruj "$name" < "$PROBA_DIR/obcy-klucz" 2>/dev/null; then fail "Obcy klucz otworzył kopię"; fi
    grep '^AGE' "$PROBA_DIR/klucz-prywatny" | backup odszyfruj "$name"
    name=${name%.age}
    docker exec "$db" psql -U postgres -d postgres -v ON_ERROR_STOP=1 \
      -c 'DROP DATABASE life_os WITH (FORCE)' -c 'CREATE DATABASE life_os'
    docker exec "$db" sh /docker-entrypoint-initdb.d/10-life-os.sh
    docker exec -i "$db" pg_restore --username=postgres --dbname=life_os \
      --exit-on-error --single-transaction < "$PROBA_DIR/kopie/$name"
    compose up -d --wait --wait-timeout 180 db app traefik poczta
    expect_health 200
    password=$(sed -n 's/^LIFE_APP_PASSWORD=//p' "$PROBA_DIR/stos.env")
    docker exec "$db" psql "postgresql://life_app:$password@127.0.0.1/life_os" -c 'select count(*) from tasks'
    ;;
  logi) compose logs --no-color --tail 200 ;;
  koniec)
    [ -e "$PROBA_DIR/stos.env" ] && compose down -v --remove-orphans
    docker rm -f "$s3" >/dev/null 2>&1 || true
    rm -rf "$PROBA_DIR"
    ;;
  *) sed -n '2,12p' "$0"; exit 1 ;;
esac
