# Gestor de citas del taller · Propuesta · 15/11/2026

**Solo propuesta, sin código.** Sustituye a la agenda de hoy: OT en situación 03 en GemiCar, calendario de Outlook «Citas TALLERES REYMAN» y las reglas del asistente de WhatsApp.

## 1. Idea

- **La agenda se llena por horas de trabajo, no por número de coches.**
  - Capacidad del día = turnos de los mecánicos (ya están en Jornada y Plan, con festivos y ausencias) − 2 h de margen. Hoy son unas 20 h.
  - Cada cita ocupa las horas de su motivo (revisión 1 h 20 min, discos y pastillas 1 h 10 min…), sacadas del catálogo de trabajos.
- **Entradas a primera hora**: franja de 8:00 a 9:30, con un tope de coches por franja para que recepción no se colapse.
- **Una sola agenda para todos los canales**: oficina, asistente de WhatsApp, Reyman Connect y la web consultan los mismos huecos.
- **La cita se convierte en OT al recibir el coche** (botón «Recepcionar»), con cliente, coche, motivo y trabajos ya puestos.

## 2. Qué tiene una cita

| Dato | Nota |
|---|---|
| Cliente y vehículo | De las tablas propias. Si es nuevo, alta rápida con matrícula y móvil |
| Motivo | Lista: revisión, cambio de aceite, frenos, diagnosis, pre-ITV, ITV, neumáticos, aire acondicionado, otro. Cada motivo lleva sus trabajos y tiempo base |
| Tipo | **Deja el coche** o **espera en el taller** (cambio de aceite o pre-ITV cortos) |
| Día y hora de entrada | Franja de 8:00 a 9:30, o la hora concreta si espera |
| Horas previstas | Suma de los trabajos; oficina puede ajustarla |
| Coche de sustitución | Solo hay uno: se reserva por días y la agenda no deja darlo dos veces |
| Canal y estado | Pedida (por el cliente) → confirmada → recordada → llegó / no vino / anulada |
| Notas | Lo que cuenta el cliente: ruidos, testigos… |

## 3. Pantalla «Citas» (oficina)

- **Vista de semana y de día**:
  - barra de carga por día (horas citadas frente a capacidad), con colores verde, ámbar y rojo;
  - coches que entran cada día;
  - coche de sustitución ocupado;
  - plazas libres (el taller guarda unos 20 coches).
- **Nueva cita en 3 toques**:
  1. matrícula (encuentra cliente y coche);
  2. motivo;
  3. día (la app propone los primeros huecos que caben).
- **Solicitudes pendientes**: las que llegan del cliente (WhatsApp, Connect, web) esperan a que oficina las confirme con un toque.
- **El día de la cita**: lista de entradas; «Recepcionar» crea la OT y abre la ficha (fotos, km, firma de la OR).
- **Enlace con Plan**: las citas confirmadas cuentan como demanda en la Carga del taller. Así se ve si la semana viene cargada y José recibe con antelación las de diagnosis.

## 4. Avisos al cliente (las plantillas de WhatsApp de cita ya existen)

| Momento | Aviso |
|---|---|
| Al confirmar | Cita confirmada (con o sin coche de sustitución) |
| El día anterior | Recordatorio con botones «Confirmo» o «Necesito cambiarla» |
| Si responde «cambiarla» | Aviso a oficina con los huecos libres ya propuestos |
| Si no viene | Se marca «no vino». Al tercero, aviso a oficina |

- Los avisos de **ITV y de revisión** que ya se envían llevarán un botón «Pedir cita» que abre los huecos libres.

## 5. Canales

- **Oficina**: pantalla Citas.
- **Asistente de WhatsApp (n8n)**: pregunta a la app por los huecos y deja la cita como solicitud. Se mantienen sus reglas actuales; el tope de 4 citas al día se cambia por la capacidad en horas.
- **Reyman Connect y web**: «Pedir cita» → motivo y día preferido → solicitud pendiente.
- **Calendario de Outlook**: deja de hacer falta. Si quieres seguir viéndolo en el móvil, la app publica un calendario de solo lectura para suscribirse.

## 6. Mientras siga GemiCar

- Hoy la cita es una OT en situación 03 en GemiCar, y de ahí salen los avisos de cita.
- **Fase A (ya)**: la pantalla Citas **muestra** las citas de GemiCar (OT en situación 03 con fecha de entrada) con la carga por horas, el coche de sustitución y las plazas. Sin cambiar cómo trabajáis.
- **Fase B (en el Taller demo)**: crear citas en la app, con solicitudes, recordatorios y recepcionar.
- **Fase C (al dejar GemiCar)**: la agenda pasa a ser solo de la app, y los avisos de cita y el asistente leen de aquí.

## 7. Coste

- Sin IA nueva: el asistente de WhatsApp ya existe.
- Los mensajes de WhatsApp de cita y de recordatorio ya se envían hoy; el recordatorio del día anterior añade unos céntimos por cita.
- El calendario para el móvil no tiene coste.

## 8. Decisiones para José

| # | Decisión | Propuesta |
|---|---|---|
| D1 | ¿Confirmar solas las solicitudes que caben, o siempre las confirma oficina? | Al principio siempre oficina; más adelante, solas las sencillas (aceite, revisión) |
| D2 | Coches por franja de entrada | 4 entre 8:00 y 9:30 (como la regla del asistente) |
| D3 | Margen diario | 2 h, como ahora |
| D4 | Motivos y sus tiempos | Partir del catálogo de GemiCar (031/032 revisión…) y que tú los ajustes |
| D5 | Recordatorio el día anterior | Sí, a las 17:00, por WhatsApp |
| D6 | Empezar por la fase A | Sí |
