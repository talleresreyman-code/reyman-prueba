# App Reyman · Arquitectura (copia de PRUEBA)

> Este repositorio es una **copia separada** de `reyman-app` para probar la gestión tipo GemiCar. Se instala en `/opt/reyman-prueba`, proyecto Docker `reyman-prueba`, puerto 3020, dominio `prueba.talleresreyman.es`, taller `prueba`. No comparte base de datos, volúmenes ni n8n con la App Reyman. Ver **PRUEBA.md**.

Una sola aplicación para todo el taller. Cada persona entra con su PIN y ve los **módulos** que su **rol** le permite. Está preparada para dar servicio a **varios talleres**, cada uno con sus datos separados.

## Piezas

```
 Móvil / PC (app instalable, PWA)
        │  https://app.talleresreyman.es
        ▼
 App Reyman (Node + Fastify)  ──────►  Postgres (base de datos propia)
        ▲  │
        │  └─ acciones de botones ─────►  n8n (webhook "App Reyman · acciones")
        └──── avisos, datos GemiCar ◄────  n8n (flujos existentes)
```

- **n8n sigue siendo el motor.** Las automatizaciones (WhatsApp, correo, GemiCar, albaranes…) no cambian. Envían a la app lo que hay que mostrar y la app le pide a n8n que ejecute las acciones.
- **La app guarda solo lo suyo**: talleres, usuarios, roles, sesiones, avisos, suscripciones de notificaciones y las copias de datos que le manda n8n (CSV de GemiCar, festivos).

## Varios talleres

- Tabla `tenants`. Todas las tablas cuelgan de `tenant_id`.
- El taller se reconoce por el **dominio** (`tenant_domains`). Si el dominio no está dado de alta, se usa `DEFAULT_TENANT`.
- Las **claves de API** (para n8n) pertenecen a un taller: lo que entra con esa clave solo va a ese taller.
- La configuración de cada taller (`tenants.config`) incluye la marca, el horario, las situaciones de GemiCar y los grupos del taller, y la URL y la clave del webhook de n8n.

## Usuarios, roles y permisos

- Cada usuario tiene un rol y su propia configuración: situaciones de GemiCar "suyas" y `solo_horario`, la desconexión digital en las notificaciones.
- Los roles tienen una lista de permisos. `*` significa todo y `avisos.*` todo el módulo.
- El catálogo de permisos está en `server/permisos.js`.
- Roles por defecto: **admin** (todo), **oficina** (avisos y taller completo) y **mecánico** (sus coches, sin clientes ni parados).
- Los permisos de cada rol se cambian desde **Ajustes → Roles y permisos**.
- El PIN se guarda con scrypt. Tras 5 fallos el usuario queda bloqueado 15 minutos.
- La sesión dura 60 días y viaja en una cookie httpOnly.

## Módulos

Cada módulo está en dos ficheros:

| Parte | Fichero | Qué contiene |
|---|---|---|
| Servidor | `server/modules/<id>/routes.js` | `modulo` (id, título, icono, orden, permisos que lo muestran) y `registrar(app)` con sus rutas |
| Pantalla | `web/modules/<id>.js` | `export default { mount(el, ctx) }`; devuelve `{ destroy() }` |

Para añadir un módulo nuevo:
1. Crea los dos ficheros.
2. Añádelo a `MODULOS` en `server/index.js`.
3. Declara sus permisos en `server/permisos.js`.

El menú se construye solo con los módulos que el usuario puede ver.

El contexto `ctx` que recibe cada módulo incluye:
- `api`, `toast` y `esc`.
- `yo` (usuario) y `taller` (configuración pública).
- `puede(permiso)` e `insignia(id, n)`.

Módulos actuales:
- **Avisos**: centro de avisos con botones de acción.
- **Taller**: Mis coches y todos los coches, desde GemiCar. Fichas plegadas (se abren tocando la matrícula; la que está en marcha, abierta), buscador por matrícula, OT, marca, modelo, avería o cliente, y la situación sin código de GemiCar para los mecánicos. **Notas de la OT** (`ot_notas`, `POST /api/taller/:ot/nota`) y **✅ Terminado** (`POST /api/taller/:ot/terminado`): aviso a oficina en Presup. / OT (ref `term:<idOT>`, no se duplica) con la nota del mecánico; para el fichaje en marcha en ese coche. Cada coche muestra sus **materiales de la OT** (`ots_materiales.csv`: líneas de albarán de GemiCar, sumadas por pieza; las anulaciones restan y lo que queda a cero no sale). Nunca se usan los del presupuesto. n8n reenvía a la app cada recepción de OFICINA2 (cambie o no, así el Vigilante sabe que los datos llegan).
- **Fichajes** (fichaje por trabajo). Desde Taller, el mecánico pulsa ▶ Empezar en el coche y elige **obligatoriamente** el trabajo (línea de la OT de GemiCar).
  - Solo puede tener un trabajo en marcha: al empezar otro, el anterior se para solo.
  - Al llegar al tiempo previsto de la línea, le llega una notificación para que pare o cambie de trabajo.
  - A las **15:55** (`tenants.config.tiempos.cierre`) se para solo lo que siga en marcha (`cierre='auto'`) y administración recibe un aviso. Lo empezado después de esa hora se para a las 4 horas.
  - Pantalla Fichajes, solo para administración (acceso directo en `app.talleresreyman.es/fichajes`):
    - **Día**: quién está en marcha, los tramos y las correcciones.
    - **Informe**: cualquier periodo, por mecánico y por trabajo, con lo previsto frente a lo fichado y exportación a Excel.
    - **Registro**: tabla `fichajes_log`, de solo añadir (un *trigger* impide modificarla o borrarla). Guarda cada empezar, cambio, parar, parada automática, aviso de tiempo, alta manual, corrección, anulación y exportación, con la IP y el dispositivo.
  - Los fichajes no se borran nunca: se anulan, y otro *trigger* bloquea el borrado.
- **Modo tablet** (`server/modules/tablet`, tabla `tablets`, `sessions.tablet_id`). Tablet compartida del taller con la app completa (Taller, fichar trabajos, notas, fotos).
  - Se autoriza en Ajustes → 📱 Tablets (`admin.usuarios`): enlace `/tablet#tab_…` (y QR) que se abre una vez; el navegador guarda la marca y la envía en la cabecera `x-tablet`.
  - En la tablet solo entran los usuarios sin verificación en dos pasos (mecánicos). Sesión de 12 h, solo una abierta por tablet (entrar cierra la anterior), sin suscripción push y empezando siempre en Taller.
  - La app cierra la sesión tras el tiempo sin tocar de la tablet (60 s–5 min, por defecto 90 s) con aviso «¿Sigues ahí?» 15 s antes; no corta una subida de fotos y se para mientras la cámara está abierta. Pide al navegador que no apague la pantalla (Wake Lock).
  - Quitar la tablet invalida al momento su sesión. Las entradas quedan en el historial con el nombre de la tablet.
  - Es distinto de `/terminal` (solo fichaje de jornada).
- **Fotos y vídeos de las OT** (`server/modules/medios`, `web/medios-ot.js`). Botón «📷 Fotos y vídeos» en cada coche de Taller.
  - Suben todos (permiso `taller.fotos`); las fotos se reducen en el móvil a 2048 px y los vídeos (máx. 1 min) se comprimen en el servidor con ffmpeg a 720p.
  - Al subirlas quedan en el volumen `reyman-medios` (`MEDIOS_DIR=/data/medios`), tabla `ot_medios`. Cada noche a las 4:13 n8n («App Reyman · fotos de las OT a OneDrive») las copia a `01_TALLERES REYMAN/FOTOS OT/<año>/<OT> <matrícula>/` y el original se borra del VPS (solo queda la miniatura). Si después alguien lo abre, la app lo pide a n8n (webhook `reyman-app-medio`, «App Reyman · traer foto de OneDrive») y lo guarda hasta la limpieza de la noche siguiente.
  - Enviar al cliente (`taller.fotos_enviar`, oficina): abre WhatsApp con el móvil del cliente de la OT y un enlace `/m/<token>` (página pública sin datos del cliente). Marcar «📎 Para el presupuesto»: n8n lo lee en `GET /api/ingest/medios?ot=&presupuesto=1`.
  - Borrar: el que la subió en las primeras 24 h, u oficina/administración (`taller.fotos_borrar`); queda en el historial y la copia de OneDrive se conserva. A los 2 años se borran también las miniaturas.
- **Jornada** (registro de jornada, art. 34.9 ET). Oculto para todos salvo administración hasta activarlo en Jornada → Configuración (`tenants.config.jornada.activo`).
  - Fichan Entrar · Pausa · Vuelvo · Salir desde la tarjeta de Taller (móvil), desde la **tablet del taller** (`/terminal`, autorizada con un enlace de un solo uso; nombre + PIN en cada fichaje) o sin conexión (cola en el móvil; se guarda la hora del dispositivo y del servidor).
  - Con la jornada activa no se puede empezar un trabajo estando fuera o en pausa; la pausa y la salida paran el trabajo en marcha.
  - Tablas de solo añadir (`jornada_marcajes`, `jornada_correcciones`, `jornada_conformidades`, `jornada_accesos`) encadenadas con huella SHA-256; un *trigger* impide tocarlas. Cada noche se verifica la cadena y se purgan los registros de más de 4 años.
  - Correcciones solo por oficina/administración, con motivo obligatorio; el original se conserva y el trabajador da su conformidad (o no, con comentario) desde Mi registro.
  - Incidencias automáticas: sin salida, sin entrada, pausa sin cerrar, fuera de horario, desfase sin conexión, fuera del taller.
  - Geolocalización opcional (solo «en el taller sí/no» al fichar), apagada por defecto: requiere informar antes a la plantilla (art. 90 LOPDGDD).
  - Horarios teóricos por trabajador (L–J 8 h y V 7 h por defecto) para calcular horas extra; informes y exportación a PDF y Excel.
  - **Horario por turnos** (`jornada_calendario.horario`): hora de entrada y salida por día, una semana fija o dos alternas (A/B desde un lunes). Da las horas teóricas, la incidencia «llegada tarde» (+10 min), el recordatorio de fichar (+5 min) y el turno en Hoy.
  - **Horas extra** (`extras.js`, pestaña solo para `jornada.config`): horas fichadas del mes − jornada ordinaria (8 h × días laborables). Precio por trabajador, coste empresa (× 1,3435), acumulado anual frente al tope de 80 h (aviso a las 70 h), cierre mensual (`jornada_extras_cierres`; lo corregido después sale como ajuste), informe PDF/Excel y envío a la gestoría por correo (n8n «App Reyman · enviar correo», webhook `reyman-app-correo`, desde Gmail talleresreyman@gmail.com), manual o automático el día elegido. Cada trabajador ve su resumen del mes en Mi registro (con o sin importe, según el ajuste) y lo descarga en PDF.
  - Acceso de la **Inspección de Trabajo** en `/inspeccion` con código de un solo uso, caducidad y revocación; todo lo que consulta o exporta queda registrado.
- **Indicadores de taller** (`server/modules/indicadores`, `web/modules/indicadores.js`; permisos `indicadores.ver` —administración y oficina, nunca mecánicos— e `indicadores.config`).
  - Ocupación = fichado en OT ÷ presencia; eficiencia = vendidas ÷ fichado en OT; productividad = vendidas ÷ presencia (objetivo 85 %, ámbar desde 75 %; configurable).
  - **Fichado**: fichajes de la app. El tiempo sin OT se ficha con `ot_id='NP'` y una actividad (`NO_PRODUCTIVO` en tiempos: espera de recambio, limpieza, repaso/garantía, ayuda, prueba, formación, otros con comentario obligatorio). Cuenta como «sin OT» y sale desglosado.
  - **Vendidas**: `ots_horas_vendidas.csv` de OFICINA2 (artículos de tipo MO de los albaranes, LAlbaranes, por fecha de albarán, igual que la «Estadística de ventas de artículos» de GemiCar filtrada por tipo MO; el tipo de trabajo es el código MO001…MO008/MO5; las anulaciones restan y los albaranes sin OT cuentan para el taller). Llega por la recepción de n8n a `/api/ingest/datasets/ots_horas_vendidas` y se guarda en `indicadores_vendidas`; cada envío sustituye los meses que trae. Las horas de cada OT se reparten entre los mecánicos según lo fichado en ella; las de OT sin fichajes cuentan para el taller («sin fichar»).
  - **Presencia**: turnos de Jornada (`jornada_calendario`) − festivos − `indicadores_ausencias` (vacaciones, bajas, permisos). Solo hasta hoy. Para meses sin turnos se puede poner a mano la presencia del taller (`indicadores_meses.presencia_h`), junto al coste de personal.
  - Pantallas: resumen (comparado con el periodo anterior), por mecánico (gráfico semanal y sin OT), evolución 12 meses con la línea del objetivo, OT con desvío (fichado > vendido en más del 25 % o de 0,5 h, mínimo 15 min) y facturación de mano de obra (vendidas × 56,50 € frente al coste de personal). Filtros: mes, semana, fechas, mecánico y tipo de trabajo.
  - Exportación a Excel (CSV) de OT y fichajes, PDF del mes e informe mensual por correo el día 1 (desde Gmail vía n8n) al correo configurado o al de administración. El primer mes desde `config.indicadores.inicio` sale «datos en periodo de adaptación».
- **Ayuda** (botón ❓ de la cabecera, fuera del menú de abajo; `server/modules/ayuda`, `web/modules/ayuda.js`; para todos). Manual en tres versiones (mecánico, oficina, administración) con una sola fuente (`server/modules/ayuda/manual.js`: cada capítulo y sección dice en qué versiones sale). Cada uno ve la suya; oficina también la del mecánico y administración las tres. Buscador, capítulos desplegables y PDF generado al momento (`/api/ayuda/manual.pdf?version=`). **Al añadir o cambiar una pantalla, actualiza `manual.js`.**
- **Vigilante IA** (`server/modules/vigilante`, pestaña 🛡️ Vigilante de Ajustes, permiso `admin.vigilante`). Se activa entero o por sectores (`tenants.config.vigilante`).
  - **Reglas sin IA ni coste**, cada 5 min: *sistema* (flujos de n8n con 3+ errores en 24 h o programados que no se ejecutan —los envía cada 30 min el flujo «Vigilante · estado de n8n» como dataset `n8n_estado`, con la credencial «n8n API vigilante»—, n8n sin informar +2 h, CSV de GemiCar que no llegan en horario, urgentes sin atender +2 h, 10+ avisos de +3 días), *OT* (días en 07 espera recambio, parados, sin presupuesto, acabados sin avisar o sin recoger, 05 sin mecánico, entrega prevista pasada; los días se cuentan desde que la app ve la OT en esa situación, tabla `vigilante_ot`) y *fichajes* (sin fichar a las 10:00, trabajos por encima del umbral sobre lo previsto). Umbrales configurables.
  - Cada problema es un aviso de la categoría **Vigilante** con tres botones que resuelve la propia app (no van a n8n): 👍 Útil, 🔕 Esto no (silencia ese caso) y ⛔ Este tipo no (silencia la regla). No se duplica mientras siga abierto; si deja de pasar, se cierra solo; si vuelve antes de 24 h no se repite. Máximo 15 avisos nuevos por revisión.
  - **IA solo para redactar**: resumen del día (L-V desde las 7:50, en «Para saber hoy») e informe semanal (lunes desde las 8:20). Modelo por tarea (Haiku o Sonnet). La app llama a n8n («App Reyman · IA del vigilante», webhook `reyman-app-ia`, clave propia «Anthropic-vigilante»), que devuelve texto y tokens; el coste queda en `vigilante_gasto`. Antes de cada llamada se comprueban los topes de gasto mensual (USD) y de llamadas diarias; al llegar, la IA se para y sale un aviso, y las reglas siguen.
- **Asistente**: interruptor de IA total y contactos especiales del asistente de WhatsApp. Los datos viven en n8n; la app los lee y cambia a través del webhook.
- **Ajustes**: usuarios, permisos e **Historial** (tabla `auditoria`: entradas, PIN, botones, avisos, IA total, contactos y cambios de usuarios).

## Mi área (comunicados y documentos del personal)

Módulo `personal` (pestaña «Mi área», todos los usuarios). Tablas: `comunicados`, `comunicado_destinos` (leído, correo enviado/error, `doc_id`), `personal_docs`.
- Comunicados: `POST /api/personal/comunicados` (permiso `personal.gestionar`), a todos (`para_todos`, los destinatarios se fijan al enviar) o a una lista, ahora o programado (`enviarProgramados()` cada minuto). Llegan a la app (push) y por correo (texto + HTML, remitente «App Talleres Reyman», con pie que indica que se envía desde la app).
- Documentos: `POST /api/personal/docs` (PDF o JPG/PNG → PDF, máx. 12 MB) a uno o varios trabajadores; cada uno recibe su copia. `firma_tipo`: no / conformidad / recibi. Se crea un comunicado de tipo `documento` (el correo avisa sin adjuntar).
- Firma: `POST /api/personal/docs/:id/firmar` exige haber abierto el documento (`visto_en`), casilla y firma PNG; comprueba la huella del original y con pdf-lib estampa un pie en cada página y añade una hoja de firma (firma, fecha, IP, dispositivo, SHA-256 del original). Se guarda `hash_firmado`, copia por correo al trabajador con CC al taller, aviso a quien gestiona, historial.
- Archivos en `MEDIOS_DIR/personal/<tenant>/<user>/`. n8n («App Reyman · documentos del personal a OneDrive», cada hora en el minuto 27) usa `/api/ingest/personal/pendientes`, `/:id/archivo?version=` y `/:id/copiado` y los deja en `01_TALLERES REYMAN/PERSONAL TRABAJADORES/<nombre>/<tipo>/`. Si falta en el VPS se trae de OneDrive por `reyman-app-medio`.
- Migración 013 deja programado el comunicado de presentación de la app (2/11/2026 8:00, a todos, con correo).

## Verificación en dos pasos

Módulo `seguridad`. La necesitan quienes tienen `admin.usuarios` o `personal.gestionar` (administración y oficina); se puede desactivar por taller con `config.seguridad.dobleFactor = false`.
- Tras el PIN la sesión nace con `sessions.mfa_ok=false` (salvo cookie `rey_conf` de dispositivo de confianza, 30 días, tabla `dispositivos_confianza`). `requiere()` devuelve 403 `{mfa:true}` hasta verificar; solo las rutas con `{ sinMfa: true }` (`/api/yo`, `/api/2fa*`) funcionan antes.
- Métodos: TOTP propio (RFC 6238, SHA-1, 6 cifras, 30 s, ventana ±1, sin reutilizar paso) con QR (`qrcode`) y enlace `otpauth://`, o código por correo (10 min, 1 por minuto). 8 códigos de recuperación de un solo uso (solo se guarda su huella). 5 fallos → 15 min de bloqueo.
- Rutas: `GET /api/2fa`, `POST /api/2fa/configurar/{app,correo,confirmar}`, `POST /api/2fa/{verificar,correo,recuperacion,cambiar}`, `GET /api/2fa/mio`, `DELETE /api/2fa/dispositivos`, `POST /api/admin/usuarios/:id/reiniciar-2fa`. CLI: `reiniciar-2fa <slug> <usuario>`.
- Al desplegar la migración 014 todas las sesiones de administración y oficina quedan pendientes de verificar.

## Documentos del taller

Módulo `biblioteca` (pestaña «📚 Documentos», todos los usuarios). Tabla `biblioteca`. Todos consultan y suben (`POST /api/biblioteca`, JSON con base64, máx. 25 MB: PDF, imágenes, Word, Excel, texto, MP4); quien lo subió o `biblioteca.gestionar` (oficina/administración) puede cambiar (`PATCH`) o quitar (`DELETE`, borrado lógico). Archivos en `MEDIOS_DIR/biblioteca/`; n8n («App Reyman · documentos a OneDrive», minuto 27 de cada hora) los copia a `01_TALLERES REYMAN/DOCUMENTACION TALLER/<tipo>/` con `/api/ingest/biblioteca/{pendientes,:id/archivo,:id/copiado}`; si faltan en el VPS se traen de OneDrive por `reyman-app-medio`. Un documento puede ir asociado a una OT abierta (`ot_id`, migración 017): en Taller la ficha muestra «📚 Documentos · n» (`GET /api/biblioteca?ot=`) y permite subir uno ya asociado.

**Datos del vehículo**: `ots_vehiculos.csv` (script `oficina2/ots_vehiculos.ps1`, L-V cada 15 min, todas las columnas de la tabla de vehículos de GemiCar para los coches con OT abierta) llega como dataset `ots_vehiculos`; `/api/taller` añade a cada OT `vehiculo: {campos, otros}` reconociendo las columnas por nombre (`CAMPOS_VEHICULO`); códigos de llave/radio/arranque, póliza, aseguradora y franquicia solo con `taller.ver_clientes`.

## Acuerdo de uso

- `server/modules/acuerdo` y `web/acuerdo.js`. Cada usuario que no sea administración firma el acuerdo la primera vez que entra (y otra vez si se sube `VERSION`): dos casillas (compromiso de uso y confidencialidad; información de protección de datos), elección de dispositivo (móvil personal con consentimiento, o de la empresa) y firma con el dedo.
- Se guarda en `acuerdos_uso` (huella SHA-256 del texto, IP y navegador) y se genera un PDF que se envía por correo (Gmail del taller, n8n «App Reyman · enviar correo») al correo del trabajador (Ajustes → Usuarios) con copia a talleresreyman@gmail.com; sin correo, va solo al taller. En Ajustes → Usuarios se ve si está firmado, con PDF y botón de reenviar.

## Integración con n8n

Todas las llamadas de n8n a la app llevan la cabecera `x-api-key`. Las llamadas de la app a n8n llevan la cabecera `x-reyman-app`.

| Dirección | Endpoint | Para qué |
|---|---|---|
| n8n → app | `POST /api/ingest/avisos` | Crear un aviso (`categoria, prioridad, titulo, detalle, matricula, telefono, origen, ref, acciones[{t,d}]`). Si llega otro pendiente con el mismo `ref`, se actualiza en vez de duplicarse. Los urgentes envían push a quien tenga `avisos.push`. |
| n8n → app | `POST /api/ingest/avisos/resolver` | `{ref, quien}`: marca como hecho lo resuelto desde Telegram. |
| n8n → app | `POST /api/ingest/datasets/<clave>` | Datos tabulares: CSV en texto, `{contenido}` o `{filas}`. Claves: `ots_abiertas`, `ots_trabajos`, `festivos`. Al cambiar `ots_abiertas`, el mecánico recibe una notificación cuando una OT entra en su situación. |
| app → n8n | `POST <tenants.config.n8n.url>` | `{tipo:'accion_aviso', aviso_id, ref, data, quien}`. n8n ejecuta el mismo subflujo que el botón de Telegram y responde `{ok, msg}`. |
| app → n8n | `POST <tenants.config.n8n.url>` | Pantalla Asistente: `asistente_estado` (responde `{modo, contactos}`), `asistente_modo {activo}`, `asistente_alta {telefono, nombre, clase}`, `asistente_baja {telefono}`. |
| n8n → app | `GET /api/ingest/copia` | Copia completa de la base de datos (`pg_dump`). Solo con la clave del taller principal. n8n la guarda cada noche en OneDrive. |

## Versión y actualizaciones desde la app

- `deploy/actualizar.sh` escribe `server/version.txt` (commit, fecha, mensaje) antes de construir; la app lo enseña en **Ajustes → Versión** y en `GET /api/version`.
- El mismo script da de alta en cron `deploy/vigilante.sh` (cada minuto, en el servidor, como root). El vigilante mira GitHub cada 5 min y deja `deploy/estado/disponible.txt`; si un administrador pulsa «Actualizar el servidor» (`admin.actualizar`), la app deja `deploy/estado/pedido` y el vigilante ejecuta `actualizar.sh` y guarda `resultado.txt` y `ultima.log`. La app nunca ejecuta nada en el servidor: solo deja avisos en esa carpeta (montada en `/data/actualizador`).
- Cada móvil u ordenador comprueba `/api/version` cada 30 s: si el servidor tiene otra versión muestra «Hay una versión nueva · Actualizar»; si administración pulsa «Forzar recarga en todos» (`tenants.config.app.forzarRecarga`), se recargan solos.

## Despliegue

- `docker-compose.yml` levanta la app y Postgres 16. La app solo escucha en `127.0.0.1:3010` y el proxy del VPS la publica con HTTPS.
- `deploy/instalar.sh` hace la primera instalación: genera contraseñas y claves VAPID, aplica migraciones, crea el taller y los usuarios, y genera la clave para n8n.
- `deploy/actualizar.sh` descarga la última versión de GitHub (rama `main`), reconstruye y comprueba que arranca. Es la forma normal de publicar cambios.
- `deploy/backup.sh` hace la copia diaria de la base de datos dentro del VPS y guarda 14 días.
- Copia **fuera del VPS**: el flujo de n8n «App Reyman · copia diaria a OneDrive» (3:41) guarda una copia por día de la semana y una mensual en `01_TALLERES REYMAN/COPIAS APP REYMAN`. Para restaurar: `docker compose exec -T db pg_restore -U reyman -d reyman --clean < copia.dump`.
- Las migraciones están en `server/migrations/NNN_nombre.sql`, se aplican en orden al arrancar y nunca se editan una vez aplicadas.

## Pruebas

`DATABASE_URL=postgres://…/base_vacia npm test` prueba lo siguiente:
- Login y bloqueo por fallos.
- Módulos por rol.
- Aislamiento entre talleres.
- Deduplicación de avisos.
- Resolver por ref.
- Taller: filtrado por rol.
- Administración.

## Enviar documentos al cliente (OR, PRE, ALB, FACT)
- Ficha de la OT en Taller → «📤 Enviar OR / PRE / ALB / FACT al cliente» (permiso `taller.docs_enviar`, oficina y admin).
- La app llama al webhook n8n `reyman-app-docs-cliente` (flujo 9Vljmo1jlzruebEm, clave `x-reyman-app`) con `accion` listar | ver | enviar y el `CodigoCliente` de la OT.
- n8n lee la carpeta `01_TALLERES REYMAN/<año>/CLIENTES/<cód>_…` de OneDrive. Solo envía archivos que estén en esa carpeta.
- Envío: si el cliente escribió en las últimas 24 h, va el PDF con texto «Talleres Reyman · …»; si no, la plantilla aprobada `documento_cliente` (cabecera documento). Queda en Conversaciones WhatsApp, en las notas de la OT y en el historial.
- Móvil: columna `Movil` de ots_abiertas (se antepone 34). Se marcan como «Esta OT» la OR con el mismo número y el PRE de `DocPresupuesto`.

## Economía del taller
- Pestaña «💶 Economía» (módulo `economia`, permiso `economia.ver`; ningún rol base lo tiene salvo administración `*`). Además, solo los usuarios de `tenants.config.economia.usuarios`: el primero con permiso que la abre se queda como único (luego puede dar acceso a otros desde ⚙️).
- Datos: `oficina2/economia.ps1` (solo lectura de GemiCar1, L-V 16:35) envía 6 CSV (`economia_ventas|facturas|cobros|pagos|compras|presupuestos.csv`, últimos 25 meses) a `gemicar-subida`; el flujo de recepción los reenvía directamente a `/api/ingest/datasets/<clave>` sin pasar por OneDrive ni por la tabla de recepción.
- Margen de recambios: coste de la línea de compra enlazada (LPAlbaranes) → precio medio del movimiento de almacén → precio medio de entrada del artículo; si el coste es más de 3 veces lo vendido, se marca como dudoso y no cuenta.
- Coste de personal en `economia_personal` (por persona y mes; cruza con fichajes si tiene usuario). Los importes no van al historial.
- Cobros y pagos pendientes salen con aviso hasta marcar en ⚙️ que GemiCar está al día (`config.economia.cobrosFiables`).

## Gestión (solo en la App de prueba)
- Módulo `gestion` (`server/modules/gestion/routes.js`, `web/modules/gestion.js`, cálculo compartido en `web/gestion-calculo.js`). Permisos `gestion.ver` y `gestion.editar` (administración y oficina; los mecánicos no lo ven).
- Tablas `g_*` (migración 020): `g_clientes`, `g_vehiculos`, `g_vehiculo_clientes` (historial de propietarios), `g_ot`, `g_ot_trabajos`, `g_documentos` (P presupuesto, A albarán, F factura) y `g_documento_lineas`, `g_articulos`, `g_citas`, `g_catalogos`, `g_contadores` (serie APP), `g_importaciones`. Todo por `tenant_id`; `gemicar_id` + `origen` ('gemicar' | 'app').
- Carga: `oficina2/importar_gemicar_prueba.ps1` (solo SELECT sobre GemiCar) → `POST /api/ingest/gestion/<tabla>[?tipo=]` con `x-api-key`, bloques de 2.000 filas, `INSERT … ON CONFLICT` (repetible). Tablas: catalogo, clientes, vehiculos, propietarios, ot, trabajos, articulos, documentos, lineas, citas.
- Totales como `SP_RECALCULA_FACTURA` de GemiCar: por tipo de IVA, dto. especial de cabecera, recargo de equivalencia (tabla Iva de GemiCar si está cargada), redondeo por grupo. El servidor recalcula siempre lo que se guarda.
- Desde la app: alta de clientes, vehículos (y cambio de propietario), OT (serie APP), presupuestos (crear, editar, aceptar, pasar a albarán). No se crean facturas. Si se cambia la situación o los datos de una OT de GemiCar, `editado_app` evita que la siguiente carga lo pise.
