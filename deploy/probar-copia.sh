#!/bin/sh
# Prueba de que las copias de seguridad sirven (checklist legal 6.3).
# Restaura la última copia diaria (o la que se le pase) en una base APARTE (reyman_prueba_copia), compara el número de
# filas de las tablas principales con la base buena y borra la base de prueba. La base buena no se toca.
# Uso en el VPS:  /opt/reyman-prueba/deploy/probar-copia.sh            (la última copia diaria de backups/ o, si no hay, la de antes de actualizar)
#                 /opt/reyman-prueba/deploy/probar-copia.sh <fichero>  (una copia concreta: .sql.gz o .dump)
set -e
cd "$(dirname "$0")/.."
COPIA="${1:-$(ls -1t backups/reyman-*.sql.gz 2>/dev/null | head -1)}"
# sin copia diaria todavía: la última que hizo la actualización
[ -n "$COPIA" ] || COPIA=$(ls -1t backups/antes-de-actualizar/reyman-*.dump 2>/dev/null | head -1)
if [ -z "$COPIA" ] || [ ! -f "$COPIA" ]; then echo "✗ No encuentro ninguna copia en backups/ (¿está la copia diaria en marcha?)"; exit 1; fi
echo "→ Copia que se prueba: $COPIA ($(du -h "$COPIA" | cut -f1), $(date -r "$COPIA" '+%d/%m/%Y %H:%M'))"
PSQL="docker compose exec -T db psql -U reyman -qAt"
PRUEBA=reyman_prueba_copia
$PSQL -d postgres -c "DROP DATABASE IF EXISTS $PRUEBA" -c "CREATE DATABASE $PRUEBA" >/dev/null
echo "→ Restaurando en una base aparte ($PRUEBA)…"
ERRORES=/tmp/probar-copia-errores.txt
case "$COPIA" in
  *.sql.gz) gunzip -c "$COPIA" | docker compose exec -T db psql -U reyman -q -d $PRUEBA >/dev/null 2>"$ERRORES" || true ;;
  *.dump)   docker compose exec -T db pg_restore -U reyman -d $PRUEBA --no-owner < "$COPIA" 2>"$ERRORES" || true ;;
  *) echo "✗ Formato de copia desconocido"; $PSQL -d postgres -c "DROP DATABASE IF EXISTS $PRUEBA"; exit 1 ;;
esac
NERR=$(grep -c "ERROR" "$ERRORES" 2>/dev/null || true)
echo ""
printf "%-22s %12s %12s\n" "Tabla" "En la copia" "Ahora"
MAL=0
for T in tenants users clientes vehiculos ots ot_lineas documentos documentos_registro auditoria jornada_marcajes presupuestos_rapidos fac_facturas; do
  C=$($PSQL -d $PRUEBA -c "SELECT count(*) FROM $T" 2>/dev/null || echo "—")
  A=$($PSQL -d reyman -c "SELECT count(*) FROM $T" 2>/dev/null || echo "—")
  printf "%-22s %12s %12s\n" "$T" "$C" "$A"
  if [ "$C" = "—" ] && [ "$A" != "—" ]; then MAL=1; fi
  if [ "$C" = "0" ] && [ "$A" != "0" ] && [ "$A" != "—" ]; then MAL=1; fi
done
$PSQL -d postgres -c "DROP DATABASE IF EXISTS $PRUEBA" >/dev/null
echo ""
if [ "$MAL" = "0" ] && [ "${NERR:-0}" = "0" ]; then
  echo "✓ LA COPIA SIRVE: se ha restaurado entera sin errores. Las cifras de «Ahora» pueden ser algo mayores (lo hecho desde la copia)."
else
  echo "✗ ATENCIÓN: la copia NO se ha restaurado bien ($NERR errores). Primeros errores:"
  head -5 "$ERRORES"
  exit 1
fi
echo "  (La base de prueba ya está borrada. La base buena no se ha tocado.)"
