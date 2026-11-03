#!/bin/sh
# Instalación de la App Reyman · PRUEBA en el VPS (ejecutar desde /opt/reyman-prueba)
#   sh deploy/instalar.sh
# Es una copia separada: no toca la App Reyman de producción (/opt/reyman-app), ni su base de datos, ni n8n.
set -e
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "· Creando .env con contraseñas nuevas…"
  PASS=$(openssl rand -hex 24)
  cp .env.example .env
  sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$PASS/" .env
fi

echo "· Construyendo y arrancando contenedores (proyecto reyman-prueba)…"
docker compose up -d --build

echo "· Esperando a la base de datos…"
sleep 5
docker compose exec -T app node server/cli.js migrate

if ! grep -q '^VAPID_PUBLIC_KEY=.\+' .env; then
  echo "· Generando claves de notificaciones push…"
  docker compose exec -T app node server/cli.js vapid > /tmp/vapid-prueba.txt
  PUB=$(grep VAPID_PUBLIC_KEY /tmp/vapid-prueba.txt | cut -d= -f2)
  PRIV=$(grep VAPID_PRIVATE_KEY /tmp/vapid-prueba.txt | cut -d= -f2)
  sed -i "s#^VAPID_PUBLIC_KEY=.*#VAPID_PUBLIC_KEY=$PUB#; s#^VAPID_PRIVATE_KEY=.*#VAPID_PRIVATE_KEY=$PRIV#" .env
  rm -f /tmp/vapid-prueba.txt
  docker compose up -d
fi

if ! docker compose exec -T db psql -U reyman -tAc "select 1 from tenants where slug='prueba'" | grep -q 1; then
  echo "· Creando el taller de prueba y el usuario de administración…"
  docker compose exec -T app node server/cli.js crear-taller prueba "Talleres Reyman · PRUEBA" prueba.talleresreyman.es
  docker compose exec -T app node server/cli.js crear-usuario prueba jose "José" admin
  echo "· Clave para cargar los datos de GemiCar (guárdala para el script importar_gemicar_prueba.ps1):"
  docker compose exec -T app node server/cli.js crear-clave prueba importador
fi

(crontab -l 2>/dev/null | grep -q reyman-prueba/deploy/backup.sh) || (crontab -l 2>/dev/null; echo "47 3 * * * sh $(pwd)/deploy/backup.sh >/dev/null 2>&1") | crontab -
echo "✅ App Reyman PRUEBA funcionando en http://127.0.0.1:3020"
