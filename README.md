# App Reyman

Aplicación de gestión de Talleres Reyman: módulos (Avisos, Taller, Ajustes…), usuarios con PIN y roles, notificaciones push. Preparada para varios talleres. Ver **ARQUITECTURA.md**.

## Instalar en el servidor
```sh
git clone <repo> reyman-app && cd reyman-app
sh deploy/instalar.sh
```

## Desarrollo
```sh
npm install
DATABASE_URL=postgres://usuario@localhost/reyman COOKIE_SECURE=false node server/index.js
npm test   # con DATABASE_URL apuntando a una base vacía de pruebas
```

## Comandos útiles (dentro del contenedor: `docker compose exec app …`)
- `node server/cli.js crear-usuario reyman <usuario> "<Nombre>" <admin|oficina|mecanico> [situaciones]`
- `node server/cli.js crear-clave reyman n8n`
- `node server/cli.js config-n8n reyman <url webhook> <clave>`

## Actualizar a la última versión

En el VPS:

```
/opt/reyman-app/deploy/actualizar.sh
```

Descarga los cambios de GitHub, reconstruye la app, aplica las migraciones y comprueba que arranca. No toca el `.env` ni los datos.
