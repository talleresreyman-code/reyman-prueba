# Clientes, vehículos y OT propios · Diseño · 15/11/2026

**Solo diseño, sin código ni migraciones.** Es el paso 1 y 2 para que la App Reyman funcione sin GemiCar (ver `LECTURAS_GEMICAR.md` y `ANALISIS_GEMICAR_IMPORTACION.md`).

Mientras Reyman siga con GemiCar:
- el importador rellena estas tablas cada noche, solo leyendo de GemiCar;
- las pantallas pasan poco a poco a leer de aquí;
- el Taller demo y los talleres nuevos las usan directamente.

Reglas generales:
- Todas las tablas llevan `tenant_id` (`ON DELETE RESTRICT`) y seguridad por filas (RLS), como facturación.
- Nada se borra de verdad: se da de baja (`baja_en`) y queda en el historial.
- Cada cambio queda en la tabla `auditoria`: quién, cuándo, valor anterior y valor nuevo.
- Los registros importados guardan `origen` (`gemicar`) y `origen_id` (el id en GemiCar) para no duplicarse al volver a importar.

---

## 1. Tablas

### `clientes`

| Campo | Nota |
|---|---|
| id, tenant_id | |
| codigo | Número de cliente visible. Al importar se mantiene el de GemiCar |
| tipo | `particular` o `empresa` |
| nombre | Nombre o razón social, en MAYÚSCULAS como en GemiCar |
| nombre_comercial | Opcional |
| nif, nif_tipo | `dni`, `nie`, `cif`, `pasaporte`, `otro` o `sin` |
| nif_estado | `ok` (formato y letra), `aeat` (verificado en Hacienda, con fecha), `pendiente`, `revisar` |
| direccion, cp, poblacion, provincia, pais | `pais` en código ISO (ES) |
| movil, telefono, email | El móvil se guarda como +34XXXXXXXXX |
| forma_pago_id, iban | |
| factura_agrupada | Flotas: agrupan albaranes en una factura |
| bloqueado, motivo_bloqueo | |
| consentimientos | jsonb: WhatsApp, correo, comunicaciones comerciales, con fecha y canal |
| observaciones | |
| origen, origen_id, fusionado_en | Si dos fichas se fusionan, la que se quita apunta a la que queda |
| alta_en, baja_en | |

**`cliente_contactos`**: personas de contacto (nombre, móvil, correo, cargo). Sustituye a `Contactos` y a la segunda dirección de GemiCar.

### `vehiculos`

| Campo | Nota |
|---|---|
| id, tenant_id | |
| matricula | Normalizada: sin espacios ni guiones y en mayúsculas. Única por taller entre los activos |
| matricula_tipo | `actual`, `antigua`, `extranjera`, `especial` (agrícola, ciclomotor…) |
| bastidor | 17 caracteres. Se avisa si está repetido |
| marca_id | Lista cerrada de marcas (ver 2.3) |
| modelo, version, motor_codigo | Modelo libre; código de motor para buscar casos documentados |
| combustible | gasolina, diésel, híbrido, híbrido enchufable, eléctrico, GLP, GNC |
| fecha_matriculacion | La `FechaVenta` de GemiCar |
| km_ultimo, km_fecha | Últimos km conocidos (OT, Diag o Connect) |
| ultima_itv, proxima_itv | |
| plan_mantenimiento | jsonb: cada cuántos km y meses (de GemiCar, 145 coches) |
| datos_extra | Código de llave, de radio, color, neumáticos… |
| origen, origen_id, fusionado_en, alta_en, baja_en | |

**`vehiculo_clientes`**: relación coche ↔ cliente.
- Campos: `vehiculo_id`, `cliente_id`, `papel` (`titular`, `conductor` o `pagador`), `desde` y `hasta`.
- Cubre los 715 coches con dos titulares y los cambios de dueño sin perder el historial.

### `ots`

| Campo | Nota |
|---|---|
| id, tenant_id | |
| serie, numero | Mismo formato que GemiCar (`A-261369`) |
| cliente_id, vehiculo_id | |
| km | |
| entrada, prevista, reparacion, salida | Fechas |
| averia | Lo que dice el cliente |
| observaciones, observaciones_internas | |
| situacion | Los mismos códigos que GemiCar (03, 06, 09, 10, 13, 14, 026, 041…). Las automatizaciones siguen igual |
| prioridad, llave, deposito | |
| coche_sustitucion_id | |
| estado | `abierta`, `cerrada` o `anulada` |
| origen, origen_id | |

**`ot_trabajos`**: código del catálogo, descripción, horas previstas, mecánico asignado y estado. Los fichajes de la app ya se enlazan aquí.

**`ot_lineas`**:
- Campos: `tipo` (`material`, `mano_obra` o `libre`), referencia, descripción, unidades, precio, descuento, IVA y proveedor.
- Material y mano de obra en MAYÚSCULAS, como en GemiCar.
- Son la base del presupuesto y del albarán.

**`trabajos_catalogo`**: los 197 trabajos de GemiCar, con código, descripción y horas. GemiCar guarda las horas como hora del día (01:25 = 1 h 25 min) y se convierten al importar.

**`marcas`**: lista cerrada con el nombre oficial y sus variantes (MERCEDES y MERCEDES BENZ → MERCEDES-BENZ).

---

## 2. Herramientas para meter datos bien

### 2.1 Clientes

- **NIF**:
  - comprueba el formato y la letra al momento; avisa y propone la corrección (por ejemplo, el cero que falta delante);
  - **consulta en la AEAT** (nombre y NIF) al dar de alta y antes de la primera factura. Gratis; necesita el certificado del taller o que lo ofrezca el proveedor de VeriFactu, a confirmar.
- **Duplicados**: al dar de alta, busca el mismo NIF, el mismo móvil o un nombre parecido, y propone «¿Es este cliente?».
- **Móvil**: se normaliza a +34 y se comprueba que es un móvil (6 o 7). Es el que usan WhatsApp y los avisos.
- **Correo**: comprobación de formato y aviso si el dominio está mal escrito (por ejemplo, gmial.com).
- **Código postal**: rellena la población y la provincia solas.
- **Mayúsculas**: nombre y dirección se guardan en MAYÚSCULAS, como en GemiCar.

### 2.2 Vehículos

- **Matrícula**:
  - reconoce el formato (actual, antigua, extranjera);
  - **si ya existe en el taller, abre ese coche** en vez de crear otro.
- **Bastidor**:
  - comprueba los 17 caracteres y los caracteres prohibidos (I, O y Q);
  - **saca la marca y el año del propio bastidor**, con el decodificador que ya tiene Reyman Diag;
  - si ese bastidor ya está en otro coche, avisa.
- **Marca**: se elige de la lista cerrada, con autocompletar. No se puede escribir libre. Así no vuelven las 101 variantes.
- **Modelo**: libre, pero sugiere los modelos que ya hay en el taller para esa marca.
- **Km**: avisa si son menos que en la última visita o si hay un salto imposible.
- **Desde Reyman Diag**: al conectar el coche se leen el bastidor y los km y se proponen para la ficha.

### 2.3 Herramientas de mantenimiento de datos (administración y oficina)

- **Fusionar** dos clientes o dos vehículos:
  - se elige cuál queda y se escoge campo a campo;
  - las OT, los coches y los documentos pasan al que queda, y queda registrado en el historial;
  - se puede deshacer.
- **Pantalla «Datos por revisar»**:
  - NIF pendientes o mal formados, matrículas y bastidores repetidos, clientes sin móvil y coches sin titular;
  - ordenada por la fecha de la última OT, para que se arregle primero lo que se usa;
  - es el mismo listado que el Excel de revisión, pero dentro de la app y siempre al día.
- **Lista de marcas**: administración añade marcas y variantes.

### 2.4 Consulta de matrícula en la DGT (opcional, con coste)

- Hay servicios de pago que, con la matrícula, devuelven la marca, el modelo, el bastidor y la fecha de matriculación.
- **Uso real en Reyman** (artículo 0300000700 «PETICION MATRICULAS» de Geminis, 0,20 € cada una sin IVA):
  - 2.761 consultas desde 2019;
  - en 2026, 579 consultas hasta el 15/11, que son 115,80 €. Al año serán unas 650 consultas, unos 130 €.
- **Se incluirá** para cuando se deje GemiCar, con un botón «Buscar por matrícula» en el alta del vehículo. Antes, estudio de proveedores y precio por consulta para elegir.

---

## 3. Importador desde GemiCar (reglas aprobadas el 15/11/2026)

- **NIF**:
  - si a un DNI le falta el cero inicial y la letra cuadra, se corrige solo;
  - si no tiene letra, se calcula y queda `pendiente`;
  - si tiene la letra mal o un formato raro, queda en `revisar`;
  - si está vacío, queda como `sin`.
- **NIF repetido**: se fusiona en la ficha con la OT más reciente; se conservan los dos `origen_id`.
- **Matrícula repetida**: se unifica en un solo vehículo, campo a campo con el dato más reciente, y se rellenan los vacíos con el antiguo. Si los bastidores son distintos, se revisa a mano (los 2 casos actuales son erratas y se unifican).
- **Marcas**: tabla de equivalencias.
- **Cliente genérico** («PARTICULAR PARA CITA/PRESUPUESTO», 652 coches): se importa como cliente especial «Sin identificar». Sus coches no reciben avisos.
- **Para que funcione igual que hoy**:
  - cada noche importa todo;
  - cada pocos minutos, solo lo que ha cambiado (OT abiertas), como ahora;
  - todo en solo lectura de GemiCar.
- **Resultado de cada importación** (en Ajustes): cuántos registros han entrado, cuántos se han actualizado y cuántos han quedado para revisar.

## 4. Cómo se pasa a usar sin romper nada

1. Se crean las tablas y el importador. Las pantallas siguen leyendo de GemiCar como hoy.
2. Se comprueba durante una o dos semanas que lo importado cuadra con GemiCar.
3. Pantalla a pantalla, se pasa a leer de las tablas propias: primero Taller y Avisos, después Plan, Tiempos, Revisiones, Diag…
4. El Taller demo se crea sin GemiCar y con altas a mano, para probar las herramientas del punto 2.
5. El día del cambio de Reyman, se deja de importar.

## 5. Para decidir

| # | Decisión | Propuesta |
|---|---|---|
| D1 | Consulta del NIF en la AEAT: con el certificado del taller o a través del proveedor de VeriFactu | Lo confirmo con Verifacti antes de decidir |
| D2 | Consulta de matrícula | Sí, para cuando se deje GemiCar. Coste de referencia: 0,20 € cada una en GemiCar (~130 €/año). Antes, estudio de proveedores |
| D3 | Quién puede fusionar clientes y vehículos | Administración y oficina, quedando registrado |
| D4 | Datos del cliente que ve el mecánico | Igual que hoy: nombre sí; teléfono y dirección no |

## 6. Siguiente paso

**Aprobado por José el 15/11/2026.** Siguiente:
1. Migración con las tablas de este documento. **Toca la base de datos de la app**: aviso antes, y la actualización hace la copia previa.
2. Importador y pantalla «Datos por revisar».
3. Pruebas automáticas:
   - reglas de NIF y matrícula;
   - fusión y deshacer;
   - separación entre talleres;
   - importar dos veces sin duplicar.
4. Manual de oficina y administración, y ARQUITECTURA.md.
