#!/bin/sh
# Copia de seguridad diaria de la base de datos de la App Reyman (se guardan 14 días)
# Si la copia sale mal (vacía o cortada) no se guarda, no se borra ninguna copia antigua y el script termina con error.
set -e
cd "$(dirname "$0")/.."
mkdir -p backups
F="backups/reyman-$(date +%F).sql.gz"
rm -f "$F.tmp"
# pg_dump escribe al final «PostgreSQL database dump complete»: sin esa línea la copia está cortada
if docker compose exec -T db pg_dump -U reyman reyman > "$F.sql.tmp" && tail -n 5 "$F.sql.tmp" | grep -q "PostgreSQL database dump complete" && gzip -c "$F.sql.tmp" > "$F.tmp"; then
  rm -f "$F.sql.tmp"
  mv "$F.tmp" "$F"
else
  rm -f "$F.sql.tmp" "$F.tmp"
  echo "✗ La copia de la base de datos ha fallado. No se ha borrado ninguna copia antigua." >&2
  exit 1
fi
find backups -maxdepth 1 -name 'reyman-*.sql.gz' -mtime +14 -delete
