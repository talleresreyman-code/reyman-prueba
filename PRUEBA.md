# App Reyman · PRUEBA

Mismo código que la App Reyman (`reyman-app`), en `/opt/reyman-prueba`, puerto 3020, dominio `prueba.talleresreyman.es`, con su propia base de datos y volúmenes.
Sirve para probar los cambios antes de pasarlos a la real (regla 1 de CLAUDE.md).

**Diferencias con `reyman-app` (mantenerlas al copiar el código de la real):**
- `docker-compose.yml`: `name: reyman-prueba`, imagen `reyman-prueba`, volúmenes `reyman-prueba-db` y `reyman-prueba-medios`, puerto `3020`, alias `reyman-prueba`.
- `deploy/*.sh`: puerto 3020 y rutas `/opt/reyman-prueba`.
- `deploy/copiar-datos-reales.sh` (solo aquí).

**Datos:** `sh deploy/copiar-datos-reales.sh` carga la última copia diaria de la real y la desconecta de n8n (WhatsApp, correos, OneDrive, IA), de los avisos al móvil y del banco. La prueba no tiene `FAC_CLAVE_MAESTRA`, así que no puede enviar facturas a Verifacti. Las fotos y vídeos no se copian.

Hasta el 09/12/2026 este repositorio tenía un ensayo de gestión tipo GemiCar (módulo `gestion`, migración `020_gestion.sql`); sigue en el historial de git.
