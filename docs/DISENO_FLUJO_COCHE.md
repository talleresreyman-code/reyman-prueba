# Flujo completo de un coche: de la solicitud de cita a la reseña · Diseño · 15/11/2026

**Solo diseño, sin código.** Sustituye a la parte de citas de `DISENO_CITAS.md` y une ese documento con `DISENO_CLIENTES_VEHICULOS_OT.md` y `DISENO_DOCUMENTOS_COMPRAS_CONTABILIDAD.md`.

## 0. Principio: la cita es una pre-OT

- Desde que el cliente pide cita **existe la OT**, en fase «pre-OT».
- **Una sola ficha acompaña al coche** de principio a fin. No se copian datos de la cita a la OT: la ficha va cambiando de fase.
- Desde la pre-OT ya se ve **todo**:
  - datos del cliente;
  - ficha completa del vehículo;
  - libro de mantenimiento;
  - visitas anteriores;
  - materiales usados en ese coche;
  - fotos e informes de Autel y Diag anteriores;
  - presupuestos pendientes;
  - próxima revisión e ITV.
- **Cada cambio de fase queda apuntado** (quién, cuándo y cuánto ha durado). Así se sabe dónde se pierde el tiempo.

## 1. Las fases

| # | Fase | Quién | Qué pasa | Aviso al cliente |
|---|---|---|---|---|
| 0 | **Solicitud** (de cita o de presupuesto) | Cliente, asistente u oficina | Se crea la OT con su número. Pide cita o presupuesto por WhatsApp, Connect, web, teléfono o desde un aviso de ITV o revisión. La app reconoce al cliente y al coche por el móvil y la matrícula | «Hemos recibido tu solicitud» |
| 1 | **Pre-OT (cita confirmada)** | Oficina | Día y hora de entrada, horas previstas, coche de sustitución. Ficha completa a la vista. **Sugerencias**: «le toca revisión», «ITV en 30 días», «presupuesto de frenos sin aceptar de marzo» | Cita confirmada |
| 2 | **Presupuesto previo** (opcional) | Oficina o José | Presupuesto antes de que llegue el coche. El cliente acepta por línea. **Si acepta, se piden las piezas para que estén al llegar** | Presupuesto con botones; recordatorio si no contesta |
| 3 | **Recordatorio** | Automático | El día antes: «Confirmo» o «Necesito cambiarla» | Recordatorio |
| 4 | **Recepción (pre-OT → OT)** | Recepción | km, combustible, fotos del estado (golpes previos), número de llave, objetos, contacto preferido. **OR firmada en la tablet**, con el presupuesto o la renuncia firmada a él. Entrega del coche de sustitución (km y combustible) | «Tu coche está en el taller» con la OR |
| 5 | **Diagnóstico e inspección** | Mecánico (José si es diagnosis) | Reyman Diag, inspección con fotos y semáforo verde, ámbar y rojo. Lo que se encuentra va a un presupuesto nuevo | Presupuesto ampliado con fotos; el cliente acepta por línea |
| 6 | **Esperando** | Automático | Respuesta del cliente o pieza: el coche queda «parado», con el motivo y el tiempo que lleva | Recordatorio de presupuesto; «tu pieza llega el…» |
| 7 | **Reparación** | Mecánicos | Reparto en Plan, fichaje por trabajo, piezas desde el albarán del proveedor, fotos. Si aparece algo nuevo, vuelve a la fase 5 | — |
| 8 | **Control de calidad y prueba** | Mecánico o jefe de taller | Lista de comprobación: todos los trabajos aprobados hechos, sin fichajes abiertos, averías borradas con registro, prueba en carretera con km de salida y llegada, niveles, piezas sustituidas guardadas para el cliente | — |
| 9 | **Lavado** (si procede) | Taller | Según el cliente o el tipo de trabajo; casilla «lavado hecho» | — |
| 10 | **Cierre** | Oficina | Albarán con lo hecho, informe para el cliente (IA, ya existe), libro de mantenimiento actualizado, **próxima revisión calculada** (fecha y km) | — |
| 11 | **Aviso de terminado** | Automático al cerrar | Albarán, informe, importe, **enlace de pago** y propuesta de hora de recogida | «Tu coche está listo» |
| 12 | **Factura y pago** | Oficina | Factura del albarán. Pago por enlace, tarjeta, efectivo o Bizum. **Flotas**: sale sin pagar y se factura agrupado | Factura por WhatsApp o correo |
| 13 | **Entrega** | Recepción | Explicación del trabajo, entrega de piezas sustituidas si las quiere, devolución del coche de sustitución (km, combustible, daños) y firma de entrega | — |
| 14 | **Posventa** | Automático | A los 3 días, «¿todo bien con tu coche?». Petición de reseña o encuesta (lo que hoy hace la situación 13). Garantía registrada. La próxima revisión entra en la supervisión de mantenimientos | Seguimiento y reseña |
| ↺ | **Vuelta a empezar** | Automático | Aviso de revisión o ITV con botón «Pedir cita» → fase 0 | — |

**Anulaciones**:
- una cita anulada queda «anulada» con el motivo, sin borrarse;
- el cliente que no viene queda como «no vino»;
- un presupuesto rechazado queda con su motivo, para el análisis de presupuestos no aceptados.

## 2. Lo que mejora respecto a hoy

1. **Piezas antes de que llegue el coche** cuando hay presupuesto previo aceptado: menos días de coche parado.
2. **Fotos de recepción y OR firmada**: se acaban las discusiones por golpes o por trabajos no autorizados.
3. **Coche parado con motivo y contador** (cliente o pieza): aviso a oficina a las 24 h sin respuesta y a los 2 días sin pieza.
4. **Control de calidad antes de avisar**: no se avisa «terminado» con un fichaje abierto o un trabajo aprobado sin hacer.
5. **Pago antes de llegar**: el enlace va con el aviso de terminado y la recogida se hace en un minuto.
6. **Posventa**: seguimiento a los 3 días antes de pedir la reseña. Si algo va mal, salta a oficina y no a Google.
7. **El círculo se cierra solo**: la próxima revisión calculada al cerrar alimenta los avisos de mantenimiento, y esos avisos generan solicitudes de cita.
8. **Tiempos de cada fase**: en Indicadores se ve cuánto se espera de media a clientes, piezas, lavado o recogida.
9. **El cliente ve su fase** en Reyman Connect y el asistente de WhatsApp contesta con la fase real.

## 3. Normativa de talleres que la app cubre de serie

- **Presupuesto previo obligatorio**, salvo renuncia expresa del cliente por escrito: va firmada en la OR (fase 4).
- **Resguardo de depósito** del vehículo: la OR firmada.
- **Piezas sustituidas** a disposición del cliente: casilla en el control de calidad y en la entrega.
- **Garantía mínima de las reparaciones** (3 meses o 2.000 km): fecha y km de fin en cada albarán, con aviso si el coche vuelve dentro de garantía.
- Hay que revisar con la gestoría o un abogado la norma concreta de la Comunidad de Madrid antes de dar los textos por buenos.

## 4. Cambios en los datos (para cuando se apruebe)

- `ots.fase`: solicitud, pre_ot, recepcion, diagnostico, esperando, reparacion, calidad, lavado, cierre, terminado, facturado, entregado, posventa, anulada o no_vino.
  - `estado` (abierta, cerrada o anulada) sigue existiendo para lo de siempre.
- `ots.motivo_espera`: cliente o pieza, con fecha de inicio.
- **`ot_fases`**: historial de fases (OT, fase, desde, quién y nota). Solo se añade, nunca se borra.
- **`ot_comprobaciones`**: listas de recepción, calidad y entrega, con quién y cuándo. Las fotos van con los medios que ya existen.
- **`citas`** no es una tabla aparte: son los campos de la pre-OT (entrada prevista, horas previstas, tipo «deja el coche» o «espera», coche de sustitución, canal y confirmaciones).
- **Número de OT** (decidido por José el 15/11/2026): se asigna **al crear la OT**, como en GemiCar. En Reyman se crea OT para todo, también para un presupuesto sin saber si el coche vendrá. Por eso la pre-OT puede nacer de una solicitud de cita **o de una petición de presupuesto**, y si el coche no llega a venir, se cierra como «no vino» o «presupuesto no aceptado».

## 5. Mientras siga GemiCar

- Las 27 situaciones de GemiCar se emparejan con estas fases. Hay que hacer la tabla juntos.
- Mientras tanto, la app muestra la fase que corresponde a cada situación y los avisos actuales siguen funcionando igual.
- Las fases nuevas que no existen en GemiCar se apuntan solo en la app: fotos de recepción, control de calidad, lavado, entrega y posventa. **Se pueden empezar a usar ya en Reyman**, sin esperar al corte.

### 5.1 Situaciones de GemiCar → fases de la app (propuesta)

Las situaciones de GemiCar mezclan tres cosas: **la fase**, **el mecánico asignado** y **cómo se factura**. En la app van separadas: fase, mecánico y forma de facturar (normal o a final de mes en las flotas), más marcas sueltas como «informe para la flota».

| GemiCar | Fase en la app | Además |
|---|---|---|
| 00 FICHAJES | OT interna (no es un coche) | Tiempos no productivos |
| 01 PENDIENTE CONFIRMAR CITA · 02 PENDIENTE CONFIRMAR FECHA | Solicitud | |
| 03 CITA CONFIRMADA (las 3 variantes) | Pre-OT confirmada | Las variantes pasan a ser marcas: con coche de sustitución, recordatorio confirmado |
| 04 HACER PRESUPUESTO · 041 REV PRESUPUESTO Y ENVIAR | Presupuesto (por hacer o en revisión) | 041 → revisión de José |
| 14 PRE ENVIADO / SIN ACEPTAR | Esperando al cliente (coche fuera) | |
| 141 PRE NO ACEPTADO / SIN RESPUESTA | Cerrada: presupuesto no aceptado | Motivo para el análisis de no aceptados |
| 05 EN REPARACIÓN / TALLER | Reparación (sin asignar) | |
| 051 / 052 / 053 EN REP (Bryhan, Alex, José) | Reparación | Mecánico asignado: es un dato de la OT, no una situación |
| 06 VEH PARADO / PRESUPUESTO | Esperando: presupuesto por hacer (coche dentro) | |
| 061 VEH PARADO / PRESU ENVIADO | Esperando al cliente (coche dentro) | |
| 07 VEH PARADO / ESPERA RECAMBIO | Esperando pieza | |
| 08 EN PRUEBA / EN LAVADO | Control de calidad y prueba → lavado | Dos fases separadas |
| 09 ACABADO / ALBARÁN / AVISAR | Cierre | |
| 10 ACABADO / FACTURAR / ENTREGAR | Terminado (avisado) | |
| 11 FACTURAR FINAL DE MES | Terminado | Flota: factura agrupada a final de mes |
| 12 FACTURAR S92 | Terminado | La serie 92 no existirá en la app (ver el criterio de series en `ANALISIS_GEMICAR_IMPORTACION.md`) |
| 13 SEGUIMIENTO POSTVENTA | Posventa | |
| 15 VEHÍCULOS DE TALLER REYMAN | OT interna | Coches propios |
| 16 CERRADOS | Entregado / cerrada | |
| 081 TREND CARS / INFORME | Reparación | Marca «informe para la flota» |
| 053 EN REP ÁNGEL | — | Ya no trabaja en el taller: se retira |

### 5.2 Situaciones nuevas, sin GemiCar (decidido por José el 01/12/2026)

La situación solo dice **en qué paso está el coche**. Lo demás son datos de la OT: **mecánico** (uno por OT), **coche de sustitución**, **cita reconfirmada**, **coche dentro o fuera** (sale de la recepción firmada), **flota a fin de mes** (dato del cliente) e **informe para la flota** (marca).

| Nueva | Junta | Cómo queda |
|---|---|---|
| 01 PENDIENTE DE CITA | 01, 02 | Dato «confirma: oficina / cliente». Las citas del asistente entran con «confirma oficina» |
| 03 CITA CONFIRMADA | las tres 03 (ids 4, 5, 25) | Casillas «coche de sustitución» y «reconfirmada» (se marca sola con «Allí estaré») |
| 04 PRESUPUESTO | 04, 041, 06 | Botón «Listo para revisar» (aviso a José, lo que era 041). Dentro/fuera por la recepción |
| 14 PRESUPUESTO ENVIADO | 14, 061 | Dentro/fuera por la recepción |
| 05 EN REPARACIÓN | 05, 051, 052, 053 | Un solo mecánico por OT, campo «Mecánico» (recepción, ficha o Plan); cambiarlo no cambia la situación. «Mis coches» por ese campo |
| 07 ESPERA RECAMBIO | 07 | Igual |
| 08 CALIDAD, PRUEBA Y LAVADO | 08 | Igual |
| 09 TERMINADO | 09, 10, 11, 12 | El aviso al cliente espera al albarán previo (si tarda, aviso a oficina). Fin de mes = dato de la flota. Sin serie 92 |

Dejan de ser situaciones:
- 141 y 16: formas de cerrar la OT (entregado, no vino, presupuesto no aceptado con motivo).
- 00 y 15: tipo de OT «OT interna».
- 081 Trend Cars: marca «informe para la flota» con su tarea en Avisos.
- 13 Posventa: incidencia en Avisos; si el coche vuelve, se reabre en 05 con la marca «garantía».

Avisos automáticos:
- Cita confirmada con sustitución: por la casilla, no por la situación 5.
- Recordatorio de 48 h: no sale si está reconfirmada; antes lo decidía la situación 25.
- En reparación: igual, al entrar en 05 con la recepción firmada. Cambiar de mecánico no repite el aviso.
- Presupuesto enviado y recordatorios (7 días fuera / 23,5 h dentro): por dentro/fuera, no por 14/061.
- Revisar presupuesto: con el botón «Listo para revisar».
- Terminado: al entrar en 09, con el albarán previo de la app.
- Reseña y encuesta: al cerrar como «entregado».

Las OT abiertas pasan solas a lo nuevo (051 → mecánico Bryhan, 03 con sustitución → casilla, 11 → dato de flota…).

## 6. Decisiones para José

| # | Decisión | Propuesta |
|---|---|---|
| D1 | Número de OT | **Decidido**: al crear la OT, que se crea para todo (también para un presupuesto sin cita) |
| D2 | Señal o pago a cuenta con el presupuesto previo | No por ahora |
| D3 | Prueba en carretera | **Decidido**: obligatoria salvo en trabajos de la lista «sin prueba» (por ejemplo, cambio de escobillas) |
| D4 | Lavado | **Decidido**: obligatorio en las inspecciones 031 y 032; en los demás trabajos se decide en cada OT (margen, tipo de cliente, detalle comercial) |
| D5 | Seguimiento posventa | A los 3 días, antes de la reseña |
| D6 | Tabla de situaciones de GemiCar ↔ fases | Propuesta en el punto 5.1, pendiente de que José la revise |
| D7 | Por dónde empezar | **Decidido**: 1) ficha completa en la pre-OT y la OT; 2) recepción con fotos y OR firmada; 3) control de calidad y entrega; 4) solicitudes de cita por canales |
| D8 | Agenda de citas | **Hecho 17/11/2026**: la cita es la OT de GemiCar en 01/02 (por confirmar) y 03 (con día y hora). La app añade motivo, tipo, horas, coche de sustitución, hueco propuesto, respuesta del cliente, no vino y anulada (módulo Citas, migración 056). `ProgramacionVehiculos` no se usa: no se rellena |
