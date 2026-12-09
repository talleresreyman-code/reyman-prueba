#!/bin/sh
# Vuelve la App Reyman a una copia de seguridad anterior: la base de datos Y la versión de la app de ese momento.
# Uso en el VPS:  /opt/reyman-prueba/deploy/restaurar.sh <nombre-de-la-copia.dump>
# También lo lanza el vigilante cuando un administrador lo pide en Ajustes → Versión → «Volver a una copia anterior».
# Pasos:
#   1) comprueba la copia antes de tocar nada
#   2) guarda una copia de cómo está todo ahora (backups/antes-de-restaurar/, 10 últimas) para poder deshacer
#   3) para la app y restaura la base de datos (todo o nada: si falla, se queda como estaba)
#   4) vuelve el código a la versión de la copia (el commit que va detrás de «-de-» en el nombre)
#   5) reconstruye y comprueba que arranca
# Todo va dentro de una función para que sh lea el script entero antes de empezar (el paso 4 cambia este fichero).

COPIAS_A_GUARDAR=10

falla() { echo "✗ $1"; exit 1; }

principal() {
  cd "$(dirname "$0")/.." || exit 1
  NOMBRE=$(basename "${1:-}")
  case "$NOMBRE" in reyman-*-de-*.dump) ;; *) falla "Falta el nombre de la copia o no es válido: «$NOMBRE»" ;; esac
  COPIA=""
  for D in backups/antes-de-actualizar backups/antes-de-restaurar; do
    [ -f "$D/$NOMBRE" ] && COPIA="$D/$NOMBRE"
  done
  [ -n "$COPIA" ] || falla "No existe la copia $NOMBRE"
  VERSION=$(echo "$NOMBRE" | sed -n 's/^reyman-[0-9_-]*-de-\([0-9a-f]\{7,40\}\)-.*/\1/p')
  [ -n "$VERSION" ] || falla "No se sabe de qué versión es la copia $NOMBRE"
  git cat-file -e "$VERSION^{commit}" 2>/dev/null || git fetch --quiet origin main || true
  git cat-file -e "$VERSION^{commit}" 2>/dev/null || falla "No se encuentra la versión $VERSION de la app"
  ACTUAL=$(git rev-parse --short HEAD)
  [ -n "$(docker compose ps -q db 2>/dev/null)" ] || falla "La base de datos no está en marcha"

  echo "→ Copia elegida: $COPIA"
  echo "→ Versión de la app de esa copia: $VERSION ($(git log -1 --format=%s "$VERSION" | cut -c1-120))"

  # 1) Pasar la copia a SQL y comprobar que está completa antes de tocar nada
  echo "→ Comprobando la copia…"
  SQL="$COPIA.restaurar.sql"
  if ! docker compose exec -T db pg_restore -f - < "$COPIA" > "$SQL" || ! tail -n 5 "$SQL" | grep -q "PostgreSQL database dump complete"; then
    rm -f "$SQL"
    falla "La copia está dañada o incompleta. No se ha tocado nada."
  fi

  # 1b) Facturación real (VERI*FACTU): si hay facturas reales posteriores a la copia, no se vuelve atrás (se perderían facturas
  #     ya enviadas a Hacienda y se rompería la numeración)
  FECHA=$(echo "$NOMBRE" | sed -n 's/^reyman-\([0-9]\{4\}-[0-9]\{2\}-[0-9]\{2\}\)_\([0-9]\{2\}\)-\([0-9]\{2\}\)-\([0-9]\{2\}\)-de-.*/\1 \2:\3:\4/p')
  [ -n "$FECHA" ] || { rm -f "$SQL"; falla "No se sabe la fecha de la copia $NOMBRE"; }
  NFAC=$(docker compose exec -T db psql -U reyman -d reyman -tAc "SELECT CASE WHEN to_regclass('public.fac_facturas') IS NULL THEN 0 ELSE (SELECT count(*) FROM fac_facturas WHERE entorno='prod' AND emitida_en > '$FECHA'::timestamptz) END" 2>/dev/null | tr -d '[:space:]')
  if [ "$NFAC" != "0" ]; then
    rm -f "$SQL"
    falla "Hay facturas reales posteriores a la copia (${NFAC:-no se pudo comprobar}): no se puede volver atrás. No se ha tocado nada."
  fi

  # 2) Copia de cómo está ahora, por si hay que deshacer
  echo "→ Guardando una copia de cómo está todo ahora (por si hay que deshacer)…"
  mkdir -p backups/antes-de-restaurar
  SEG="backups/antes-de-restaurar/reyman-$(date +%Y-%m-%d_%H-%M-%S)-de-$ACTUAL-antes-de-restaurar.dump"
  if docker compose exec -T db pg_dump -U reyman -Fc reyman > "$SEG.tmp" && [ -s "$SEG.tmp" ]; then
    mv "$SEG.tmp" "$SEG"
    echo "✓ Copia de ahora guardada: $SEG"
  else
    rm -f "$SEG.tmp" "$SQL"
    falla "No se pudo hacer la copia de cómo está ahora. No se ha tocado nada."
  fi
  ls -1t backups/antes-de-restaurar/reyman-*.dump 2>/dev/null | tail -n +$((COPIAS_A_GUARDAR + 1)) | while read -r VIEJA; do rm -f "$VIEJA"; done

  # 3) Restaurar la base de datos, todo en una sola transacción
  echo "→ Parando la app…"
  docker compose stop app
  echo "→ Restaurando la base de datos…"
  if ! { echo 'SET client_min_messages TO warning; DROP SCHEMA public CASCADE; CREATE SCHEMA public;'; cat "$SQL"; } | docker compose exec -T db psql -U reyman -d reyman -q -v ON_ERROR_STOP=1 --single-transaction > /dev/null; then
    rm -f "$SQL"
    echo "✗ Falló la restauración. La base de datos se ha quedado como estaba. Vuelvo a arrancar la app."
    docker compose start app
    exit 1
  fi
  rm -f "$SQL"
  echo "✓ Base de datos restaurada."

  # 4) Volver el código a la versión de la copia
  echo "→ Volviendo la app a la versión $VERSION…"
  git reset --hard --quiet "$VERSION"
  AHORA=$(git rev-parse --short HEAD)
  printf 'commit=%s\nfecha=%s\nmensaje=%s\ninstalada=%s\n' "$AHORA" "$(git log -1 --format=%cI)" "$(git log -1 --format=%s | tr '\r\n' '  ' | cut -c1-200)" "$(date -Iseconds)" > server/version.txt

  # 5) Reconstruir y comprobar
  echo "→ Construyendo y arrancando…"
  docker compose up -d --build
  docker image prune -f >/dev/null 2>&1 || true
  echo "→ Comprobando que arranca…"
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if (curl -fsS http://127.0.0.1:3020/api/health 2>/dev/null || wget -qO- http://127.0.0.1:3020/api/health 2>/dev/null) | grep -q '"ok":true'; then
      echo "✓ App Reyman restaurada a la copia $NOMBRE (versión $AHORA) y funcionando."
      echo "  Para deshacer, restaura la copia $(basename "$SEG")"
      exit 0
    fi
    sleep 5
  done
  echo "✗ La app no responde. Últimos registros:"
  docker compose logs --tail=40 app
  exit 1
}

principal "$@"
