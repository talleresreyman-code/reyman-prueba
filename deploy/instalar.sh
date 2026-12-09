#!/bin/sh
# Instalación de la App Reyman en el VPS (ejecutar desde la carpeta del proyecto)
#   sh deploy/instalar.sh
set -e
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  echo "· Creando .env con contraseñas nuevas…"
  PASS=$(openssl rand -hex 24)
  cp .env.example .env
  sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$PASS/" .env
fi

echo "· Construyendo y arrancando contenedores…"
docker compose up -d --build

echo "· Esperando a la base de datos…"
sleep 5
docker compose exec -T app node server/cli.js migrate

if ! grep -q '^VAPID_PUBLIC_KEY=.\+' .env; then
  echo "· Generando claves de notificaciones push…"
  docker compose exec -T app node server/cli.js vapid > /tmp/vapid.txt
  PUB=$(grep VAPID_PUBLIC_KEY /tmp/vapid.txt | cut -d= -f2)
  PRIV=$(grep VAPID_PRIVATE_KEY /tmp/vapid.txt | cut -d= -f2)
  sed -i "s#^VAPID_PUBLIC_KEY=.*#VAPID_PUBLIC_KEY=$PUB#; s#^VAPID_PRIVATE_KEY=.*#VAPID_PRIVATE_KEY=$PRIV#" .env
  rm -f /tmp/vapid.txt
  docker compose up -d
fi

if ! docker compose exec -T db psql -U reyman -tAc "select 1 from tenants where slug='reyman'" | grep -q 1; then
  echo "· Creando el taller y los usuarios iniciales…"
  docker compose exec -T app node server/cli.js crear-taller reyman "Talleres Reyman" app.talleresreyman.es
  docker compose exec -T app node server/cli.js crear-usuario reyman jose "José" admin 10
  docker compose exec -T app node server/cli.js crear-usuario reyman alba "Alba" oficina
  docker compose exec -T app node server/cli.js crear-usuario reyman bryhan "Bryhan" mecanico 8
  docker compose exec -T app node server/cli.js crear-usuario reyman alex "Alex" mecanico 9
  echo "· Clave para n8n (cópiala y pásasela a Claude):"
  docker compose exec -T app node server/cli.js crear-clave reyman n8n
fi

(crontab -l 2>/dev/null | grep -qF "$(pwd)/deploy/backup.sh") || (crontab -l 2>/dev/null; echo "17 3 * * * sh $(pwd)/deploy/backup.sh >/dev/null 2>&1") | crontab -
echo "✅ App Reyman funcionando en http://127.0.0.1:3020"
