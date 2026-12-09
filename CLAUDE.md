# CLAUDE.md · APP Reyman

Reglas permanentes del proyecto. Se cumplen siempre, en cada sesión.

## Comunicación
- En español, de tú y con respuestas cortas.
- El dueño no tiene experiencia con terminal: nada de dar pasos por sabidos.

## Qué es
- **APP Reyman**: PWA de gestión de Talleres Reyman, en https://app.talleresreyman.es.
- Node 20 + Fastify + Postgres 16, en Docker en el VPS (`docker-compose.yml`). La app escucha en `127.0.0.1:3010` y la publica con HTTPS el Caddy que ya usa n8n.
- **Multi-taller con datos separados por taller**: todas las tablas cuelgan de `tenant_id`, el taller se reconoce por el dominio (`tenant_domains`) y cada clave de API pertenece a un taller. Nunca mezclar datos entre talleres; toda consulta nueva filtra por `tenant_id`.
- **Roles**: admin, oficina y mecánico. Catálogo de permisos en `server/permisos.js`.
- Documentación técnica completa en `ARQUITECTURA.md`. Mantenla al día con cada cambio.

## Cómo está organizado el código
- Cada módulo son dos ficheros: `server/modules/<id>/routes.js` (servidor) y `web/modules/<id>.js` (pantalla). Se registra en `MODULOS` de `server/index.js` y sus permisos van en `server/permisos.js`.
- Migraciones en `server/migrations/NNN_nombre.sql`, numeradas en orden. Una migración ya aplicada nunca se edita: se crea otra nueva.
- Pruebas: `npm test` con `DATABASE_URL` apuntando a una base vacía.

## n8n y GemiCar
- n8n es el motor de las automatizaciones (WhatsApp, correo, GemiCar, OneDrive…). App → n8n con la cabecera `x-reyman-app`; n8n → app con `x-api-key`.
- **GemiCar queda solo de consulta (30/11/2026): ya no se desarrolla nada nuevo hacia GemiCar y sus menús y botones en la app tienden a desaparecer.**
- **GemiCar es SOLO LECTURA: nunca escribir en su base de datos.** Excepciones aprobadas por el dueño: la situación de la OT (19/11/2026; cola `gemicar_situaciones`, la aplica OFICINA2 con `situacion_app.ps1`) y el albarán con su cliente y coche (20/11/2026; cola `gemicar_albaranes`, lo crea OFICINA2 con `albaran_app.ps1`; nunca facturas), enlazado a su OT (`Albaranes.idOT`, 22/11/2026). Nada más. Los datos llegan desde OFICINA2 al n8n del VPS, y n8n los pasa a la app (`/api/ingest/datasets/...`).

## Reglas de trabajo
1. **Primero en pruebas**: todo cambio se prueba antes en el repositorio `reyman-prueba` (App de prueba) y solo después se pasa a `reyman-app`.
2. **Correos**: los que envía la app salen siempre desde **talleresreyman@gmail.com** (n8n «App Reyman · enviar correo», `enviarCorreo`). Nunca desde Outlook.
3. **Fotos y vídeos**: no se quedan en el VPS. n8n los copia a OneDrive y se borran del VPS cada noche (solo queda la miniatura).
4. **Fichajes**: los mecánicos fichan ellos mismos. Administración no inicia ni para trabajos por ellos; solo corrige o anula después desde la pantalla Fichajes.
5. **Costes**: antes de añadir IA o cualquier cosa con coste mensual, explica el coste estimado y espera la aprobación del dueño. La IA que ya existe pasa por `llamarIA` y respeta los topes del Vigilante.
6. **Manuales**: cada cambio visible para el usuario actualiza el manual del rol afectado (mecánico, oficina, administración) en `server/modules/ayuda/manual.js`.
7. **Despliegue**: las instrucciones van siempre completas: qué archivo, qué comando exacto (en un bloque para copiar y pegar) y en qué orden. Sin saltarse pasos.
   - La forma normal de publicar es, en el VPS: `/opt/reyman-app/deploy/actualizar.sh` (descarga la rama `main` de GitHub, hace copia de la base de datos, reconstruye, aplica migraciones y comprueba que arranca), o el botón «Actualizar el servidor» en Ajustes.
   - Para volver atrás: botón «⏪ Volver a una copia anterior» en Ajustes → Versión, o en el VPS `/opt/reyman-app/deploy/restaurar.sh <copia.dump>` (base de datos + versión de la app de esa copia).
8. **Base de datos**: cualquier cambio que toque la base de datos debe avisarme antes y la actualización debe hacer copia previa (la hace `deploy/actualizar.sh` en `backups/antes-de-actualizar/`, se guardan las 10 últimas; si la copia falla, no actualiza).

## Declaración responsable de la facturación
- Cada cambio en `server/modules/facturacion` que afecte al cumplimiento (cálculo, numeración, registros, envío, PDF de la factura) sube `FAC_VERSION` en `declaracion.js` y añade su fila en `DECLARACIONES` (fecha y cambios). Nunca se borran ni cambian las anteriores.

## Diseño visual — Sistema Reyman (obligatorio)

La App Reyman NO debe parecer una app genérica hecha con IA. Usa siempre esta identidad, sacada de talleresreyman.com y del rótulo del taller.

### Colores (variables CSS, no usar otros)
```css
--reyman-azul:        #005898  /* principal: cabecera, botones primarios, enlaces activos */
--reyman-azul-claro:  #1E69B8  /* hover, iconos, elementos secundarios */
--reyman-noche:       #1B2733  /* barra superior/lateral, pie, fondos oscuros */
--reyman-texto:       #2B2B2B  /* texto principal */
--reyman-gris:        #6B6B6B  /* texto secundario */
--reyman-fondo:       #F5F5F5  /* fondo de la app */
--reyman-blanco:      #FFFFFF  /* tarjetas y formularios */
--ok:      #2E8B3E   /* terminado, aprobado */
--aviso:   #E0A100   /* pendiente, esperando pieza */
--peligro: #C62828   /* urgente, seguridad, rechazado */
```

### Tipografía
- Texto: Open Sans (400/600). Títulos: Poppins (600/700).
- Matrículas y nº de OT: monoespaciada, en negrita, MAYÚSCULAS (ej. 1234 ABC · OT 1-A-2451).
- Líneas de material y mano de obra en MAYÚSCULAS (como en GemiCar).

### Prohibido (estilo genérico de IA)
- Degradados, morados, violetas y fondos con brillos.
- Fuente Inter por defecto, emojis decorativos en la interfaz, sombras exageradas, tarjetas flotando sin motivo.
- Ilustraciones o fotos de stock. Solo fotos reales del taller y de los vehículos.

### Pensada para el taller, no para una oficina
- Mecánicos (móvil/tablet, manos sucias): botones de mínimo 48 px de alto, pocos campos por pantalla, acciones principales abajo y al alcance del pulgar, alto contraste y legible a 1 m.
- La MATRÍCULA es el dato principal de toda ficha: grande, arriba, y que se pueda buscar desde cualquier pantalla.
- Estados de OT con color y texto (nunca solo color): Recibido · En diagnosis · Esperando aprobación · Esperando pieza · En reparación · Terminado · Entregado.
- Recepción: vista de tablero con qué coche está en cada elevador y en qué estado.
- Cliente (enlaces de presupuesto): lenguaje sencillo, de tú, fotos de la avería y botón claro de "Aceptar presupuesto". Lema: "Te contamos las cosas como son": primero el presupuesto, solo se repara lo que el cliente aprueba.

### Componentes
- Bordes redondeados discretos (6 px); botones de acción tipo píldora solo para la acción principal.
- Cabecera azul noche con logo Reyman/CGA a la izquierda y buscador de matrícula siempre visible.
- Tablas densas para oficina; tarjetas grandes para el taller.

### Forma de trabajar el diseño
- Antes de crear o rehacer una pantalla, proponer el diseño (boceto o captura) y esperar mi visto bueno.
- Reutilizar componentes existentes; no inventar un estilo nuevo en cada pantalla.

## Cambios en caliente (la app está en uso en el taller)
- Antes de cada cambio, commit de copia con mensaje "antes: <qué se va a cambiar>".
- Un cambio por encargo. Si el arreglo pide tocar otra cosa, avisar antes.
- Arreglo de fallo = solo el fallo. No rediseñar ni "mejorar" de paso.
- Todo lo nuevo o modificado usa el Sistema Reyman (colores y letras), sin cambiar lógica ajena al encargo.
- En pantallas que ya existen, al cambiar el aspecto no tocar lógica, base de datos, nombres de campos, rutas ni textos. Si hace falta, parar y preguntar.
- Antes de que yo pulse "Actualizar el servidor", enseñarme capturas en móvil y ordenador.
- Al terminar, decir en 2 líneas qué se ha cambiado y cómo deshacerlo.
