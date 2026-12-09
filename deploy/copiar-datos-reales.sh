#!/bin/sh
# SOLO APP DE PRUEBA: carga en la base de la prueba la última copia diaria de la App Reyman real
# y la desconecta de todo lo que sale fuera (n8n: WhatsApp, correos, OneDrive, IA; avisos al móvil; banco).
# La facturación con Verifacti tampoco sale: la prueba no tiene FAC_CLAVE_MAESTRA y no puede descifrar las claves.
# Uso en el VPS:  sh /opt/reyman-prueba/deploy/copiar-datos-reales.sh [copia.sql.gz]
set -e
cd "$(dirname "$0")/.."
case "$(pwd)" in */reyman-prueba) ;; *) echo "✗ Esto solo se ejecuta en la app de prueba (/opt/reyman-prueba)"; exit 1 ;; esac
COPIA="${1:-$(ls -1t /opt/reyman-app/backups/reyman-*.sql.gz 2>/dev/null | head -1)}"
[ -n "$COPIA" ] && [ -f "$COPIA" ] || { echo "✗ No encuentro ninguna copia diaria en /opt/reyman-app/backups"; exit 1; }
echo "→ Copia que se carga: $COPIA"
# La prueba nunca debe poder descifrar las claves de facturación ni del banco de la real
sed -i '/^FAC_CLAVE_MAESTRA=/d' .env
sed -i 's/^DEFAULT_TENANT=.*/DEFAULT_TENANT=reyman/' .env
grep -q '^DEFAULT_TENANT=' .env || echo 'DEFAULT_TENANT=reyman' >> .env
mkdir -p backups
docker compose up -d db
sleep 5
echo "→ Guardando cómo estaba la prueba en backups/…"
docker compose exec -T db pg_dump -U reyman reyman | gzip > "backups/prueba-antes-de-copiar-$(date +%F_%H-%M).sql.gz"
docker compose stop app 2>/dev/null || true
PSQL="docker compose exec -T db psql -U reyman -d reyman -q -v ON_ERROR_STOP=1"
echo "→ Vaciando la base de la prueba y cargando la copia…"
$PSQL -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;" >/dev/null
# Los roles no van en la copia: fac_app (migración 083) tiene que existir antes de cargarla
$PSQL -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'fac_app') THEN CREATE ROLE fac_app NOLOGIN NOBYPASSRLS; END IF; END \$\$;" >/dev/null
gunzip -c "$COPIA" | $PSQL >/dev/null
echo "→ Desconectando todo lo que sale fuera…"
$PSQL <<'SQL'
UPDATE tenants SET config = config - 'n8n';
DELETE FROM push_subs;
DELETE FROM push_nativo;
DELETE FROM push_apns;
DELETE FROM banco_conexiones;
INSERT INTO tenant_domains(domain, tenant_id) SELECT 'prueba.talleresreyman.es', id FROM tenants WHERE slug='reyman' ON CONFLICT (domain) DO NOTHING;
SQL
# Comprobación: si queda algo conectado, se para aquí
QUEDA=$($PSQL -At -c "SELECT (SELECT count(*) FROM tenants WHERE config ? 'n8n') + (SELECT count(*) FROM push_subs) + (SELECT count(*) FROM push_nativo) + (SELECT count(*) FROM push_apns) + (SELECT count(*) FROM banco_conexiones)")
[ "$QUEDA" = "0" ] || { echo "✗ ATENCIÓN: algo sigue conectado ($QUEDA). No arranques la prueba y avisa."; exit 1; }
echo "✓ Datos copiados y prueba desconectada de n8n, avisos al móvil y banco."
echo "  Ahora: sh deploy/actualizar.sh --forzar"
