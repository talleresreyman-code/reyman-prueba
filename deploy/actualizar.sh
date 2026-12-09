#!/bin/sh
# Actualiza la App Reyman a la última versión de GitHub (rama main) y la reinicia.
# Uso en el VPS:  /opt/reyman-prueba/deploy/actualizar.sh
# Antes de reconstruir guarda una copia de la base de datos en backups/antes-de-actualizar/ (se conservan las 10 últimas).
# Si la copia falla, no actualiza nada.
# Las migraciones de la base de datos se aplican solas al arrancar. El .env y los datos no se tocan.
# Todo va dentro de una función para que sh lea el script entero antes de empezar:
# el «git reset» de abajo cambia este mismo fichero mientras se está ejecutando.

COPIAS_DIR=backups/antes-de-actualizar
COPIAS_A_GUARDAR=10

copia_previa() {
  # $1 = commit de antes, $2 = commit nuevo
  mkdir -p "$COPIAS_DIR"
  if [ -z "$(docker compose ps -q db 2>/dev/null)" ]; then
    echo "⚠ La base de datos no está en marcha: no se hace copia previa (¿primera instalación?)."
    return 0
  fi
  echo "→ Copia de seguridad de la base de datos antes de actualizar…"
  FICHERO="$COPIAS_DIR/reyman-$(date +%Y-%m-%d_%H-%M-%S)-de-$1-a-$2.dump"
  if docker compose exec -T db pg_dump -U reyman -Fc reyman > "$FICHERO.tmp" && [ -s "$FICHERO.tmp" ]; then
    mv "$FICHERO.tmp" "$FICHERO"
    echo "✓ Copia guardada: $FICHERO ($(du -h "$FICHERO" | cut -f1))"
  else
    rm -f "$FICHERO.tmp"
    return 1
  fi
  # Conservar solo las últimas
  ls -1t "$COPIAS_DIR"/reyman-*.dump 2>/dev/null | tail -n +$((COPIAS_A_GUARDAR + 1)) | while read -r VIEJA; do rm -f "$VIEJA"; done
  return 0
}

principal() {
  set -e
  cd "$(dirname "$0")/.."
  echo "→ Descargando la última versión…"
  git fetch --quiet origin main
  ANTES=$(git rev-parse --short HEAD)
  git reset --hard --quiet origin/main
  AHORA=$(git rev-parse --short HEAD)
  # Carpeta compartida con la app (botón «Actualizar» de Ajustes → Versión) y vigilante en cron, cada minuto
  mkdir -p deploy/estado && chmod 777 deploy/estado
  chmod +x deploy/vigilante.sh 2>/dev/null || true
  if ! crontab -l 2>/dev/null | grep -qF "$(pwd)/deploy/vigilante.sh"; then
    (crontab -l 2>/dev/null; echo "* * * * * sh $(pwd)/deploy/vigilante.sh >/dev/null 2>&1") | crontab -
    echo "→ Activado el actualizador desde la app (Ajustes → Versión)."
  fi
  # Copia diaria de la base de datos en el VPS (3:17, se guardan 14 días): se da de alta si falta
  if ! crontab -l 2>/dev/null | grep -qF "$(pwd)/deploy/backup.sh"; then
    (crontab -l 2>/dev/null; echo "17 3 * * * sh $(pwd)/deploy/backup.sh >/dev/null 2>&1") | crontab -
    echo "→ Activada la copia diaria de la base de datos (cada noche a las 3:17)."
  fi
  # Prueba mensual de que la copia se puede restaurar (día 2 a las 4:23): se da de alta si falta
  if ! crontab -l 2>/dev/null | grep -qF "$(pwd)/deploy/probar-copia-mensual.sh"; then
    (crontab -l 2>/dev/null; echo "23 4 2 * * sh $(pwd)/deploy/probar-copia-mensual.sh >/dev/null 2>&1") | crontab -
    echo "→ Activada la prueba mensual de restauración de la copia (día 2 de cada mes a las 4:23)."
  fi
  # Versión que se ve en la app
  NUEVA_VERSION=0
  [ -f server/version.txt ] && grep -q "^commit=$AHORA$" server/version.txt || NUEVA_VERSION=1
  printf 'commit=%s\nfecha=%s\nmensaje=%s\ninstalada=%s\n' "$AHORA" "$(git log -1 --format=%cI)" "$(git log -1 --format=%s | tr '\r\n' '  ' | cut -c1-200)" "$(date -Iseconds)" > server/version.txt.nueva
  if [ "$NUEVA_VERSION" = 1 ]; then mv server/version.txt.nueva server/version.txt; else rm -f server/version.txt.nueva; fi
  if [ "$ANTES" = "$AHORA" ] && [ "$1" != "--forzar" ] && [ "$NUEVA_VERSION" = 0 ]; then
    echo "✓ Ya estaba al día ($AHORA). Nada que hacer."
    exit 0
  fi
  echo "→ Cambios: $ANTES → $AHORA"
  git log --oneline "$ANTES..$AHORA" 2>/dev/null | sed 's/^/   /' || true
  if ! copia_previa "$ANTES" "$AHORA"; then
    # Sin copia no se actualiza: el código vuelve a como estaba y la app sigue funcionando igual
    git reset --hard --quiet "$ANTES"
    rm -f server/version.txt
    echo "✗ No se pudo hacer la copia de la base de datos. No se ha actualizado nada (sigue la versión $ANTES)."
    exit 1
  fi
  echo "→ Construyendo y reiniciando…"
  docker compose up -d --build
  docker image prune -f >/dev/null 2>&1 || true
  echo "→ Comprobando que arranca…"
  for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
    if (curl -fsS http://127.0.0.1:3020/api/health 2>/dev/null || wget -qO- http://127.0.0.1:3020/api/health 2>/dev/null) | grep -q '"ok":true'; then
      echo "✓ App Reyman actualizada y funcionando ($AHORA)."
      exit 0
    fi
    sleep 5
  done
  echo "✗ La app no responde. Últimos registros:"
  docker compose logs --tail=40 app
  exit 1
}

principal "$@"
