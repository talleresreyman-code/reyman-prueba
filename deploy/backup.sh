#!/bin/sh
# Copia de seguridad diaria de la base de datos de la App Reyman (se guardan 14 días)
set -e
cd "$(dirname "$0")/.."
mkdir -p backups
docker compose exec -T db pg_dump -U reyman reyman | gzip > "backups/prueba-$(date +%F).sql.gz"
find backups -name 'prueba-*.sql.gz' -mtime +14 -delete
