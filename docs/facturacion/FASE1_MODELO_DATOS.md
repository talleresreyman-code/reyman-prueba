# Facturación + VeriFactu · Fase 1: modelo de datos y reglas

Talleres Reyman · 15/11/2026 · **Solo diseño: sin código ni migraciones.** Pendiente de la revisión de José.
Parte de `FACTURACION_VERIFACTU.md` (documento de diseño general). Cuando José lo apruebe, la fase 2 lo convierte en la migración `050_facturacion.sql`.

---

## 0. Resumen en 10 líneas

1. Las facturas se guardan **separadas de los borradores**. Un borrador se puede editar. Una factura emitida está en otra tabla en la que la base de datos solo deja **añadir**: no deja cambiar ni borrar nada, ni siquiera desde el código.
2. El **número se asigna al emitir**, dentro de la misma operación que crea la factura, con un contador por serie bloqueado mientras se usa. Así no hay huecos ni números repetidos.
3. Lo que se manda a Hacienda (alta, anulación, subsanación) va en una **cola de envíos** aparte. Una factura emitida no se pierde nunca aunque falle el proveedor; se reintenta.
4. **Importes en céntimos enteros**: nada de decimales que redondean mal.
5. Los datos del cliente se **copian dentro de la factura** al emitir: aunque cambien después, la factura sigue diciendo lo que decía.
6. Todo cuelga de `tenant_id` **y además** la base de datos impide ver datos de otro taller (seguridad por filas, RLS), como piloto para el resto de la app.
7. **Pruebas y producción nunca se mezclan**: cada serie es de un entorno, y producción solo la activa José.
8. Las claves del proveedor se guardan **cifradas** en la base de datos, nunca en GitHub.
9. **Hay que cambiar dos cosas que ya existen** antes de facturar en real: el botón «Volver a una copia anterior» y el borrado en cascada de un taller (punto 9).
10. Los avisos van a **Avisos de la app**, no a Telegram.

---

## 1. Tablas

Prefijo `fac_` para todo el módulo. En todas: `tenant_id int NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT`. Es **RESTRICT** y no CASCADE como en el resto de la app: borrar un taller no puede llevarse sus facturas.

### 1.1 Configuración

**`fac_emisores`**: datos fiscales del taller que factura. Normalmente hay uno por taller, pero se permite más de uno (por ejemplo, otra sociedad en el mismo local).

| Campo | Tipo | Nota |
|---|---|---|
| id | serial | |
| tenant_id | int | |
| nif | text | NIF del emisor, validado |
| razon_social | text | |
| nombre_comercial | text | Opcional |
| direccion, cp, municipio, provincia, pais | text | `pais` por defecto ES |
| telefono, email, web | text | Para el PDF |
| registro_mercantil | text | Pie legal del PDF |
| logo_ruta | text | |
| iva_defecto | numeric(5,2) | 21.00 |
| textos | jsonb | Pie del PDF, condiciones, texto LOPD |
| cuentas | jsonb | IBAN para transferencias |
| activo | boolean | |
| creado | timestamptz | |

**`fac_proveedor`**: un registro por emisor y entorno.

| Campo | Tipo | Nota |
|---|---|---|
| id | serial | |
| tenant_id, emisor_id | int | |
| entorno | text | `test` o `prod` |
| proveedor | text | `verifacti` o `b2brouter` |
| clave_cifrada | bytea | AES-256-GCM con la clave maestra del servidor (variable de entorno `FAC_CLAVE_MAESTRA`, fuera de GitHub) |
| clave_pista | text | Últimos 4 caracteres, para reconocerla en pantalla |
| webhook_secreto_cifrado | bytea | Para comprobar que el aviso viene del proveedor |
| opciones | jsonb | URL base, etc. |
| activo | boolean | |

Restricción: un solo proveedor activo por emisor y entorno.

**`fac_entorno`**: un registro por emisor con el entorno en el que se factura (`test` o `prod`), quién lo activó y cuándo.
- El paso a `prod` solo lo hace José, con doble confirmación y doble verificación. Queda en el log.
- Un trigger impide volver de `prod` a `test`.

**`fac_series`**

| Campo | Tipo | Nota |
|---|---|---|
| id | serial | |
| tenant_id, emisor_id | int | |
| entorno | text | `test` o `prod`. Una serie de pruebas no puede emitir en producción ni al revés |
| codigo | text | Por ejemplo `F26`, `R26`, `T26`, `TEST-F26` |
| tipo | text | `ordinaria`, `rectificativa` o `simplificada` |
| formato | text | Por ejemplo `{codigo}-{num:0000}` → `F26-0001` |
| siguiente | int | Próximo número |
| ejercicio | int | Año. Una serie nueva cada año |
| activa | boolean | |

Restricción: `UNIQUE (tenant_id, emisor_id, entorno, codigo, ejercicio)`. `siguiente` solo puede subir: un trigger rechaza que baje.

### 1.2 Borradores (se pueden editar)

**`fac_borradores`**

| Campo | Tipo | Nota |
|---|---|---|
| id | bigserial | |
| tenant_id, emisor_id | int | |
| serie_id | int | Serie prevista |
| tipo_factura | text | F1, F2, R1–R5 (ver 2.2) |
| receptor | jsonb | Datos del cliente (ver 1.4), editables |
| origen | jsonb | OT y albaranes de GemiCar de los que sale (`[{numOT, numAlbaran}]`) |
| fecha_operacion | date | Si es distinta de la de expedición |
| rectifica | jsonb | Solo en rectificativas: factura original, motivo, `S` (sustitución) o `I` (diferencias) |
| descuento_global_pct | numeric(5,2) | |
| observaciones | text | |
| forma_pago, vencimientos | text / jsonb | |
| creado_por, creado, modificado | | |

**`fac_borrador_lineas`**: una fila por línea, con `orden`, `tipo` (`material`, `mano_obra`, `libre` o `suplido`), `referencia`, `descripcion`, `cantidad numeric(12,3)`, `precio_cent bigint` (PVP sin IVA), `dto_pct numeric(5,2)`, `iva_pct numeric(5,2)`, `exencion` (E1–E6 si va exenta) y `origen` (línea de GemiCar).

Un borrador se borra al emitirlo (pasa a ser factura) o si se descarta. Mientras es borrador, no existe para Hacienda.

### 1.3 Facturas emitidas (solo añadir)

**`fac_facturas`**: se crea en el momento de emitir. Un trigger `BEFORE UPDATE OR DELETE` lanza un error siempre, igual que el registro de jornada (`jornada_solo_anadir`).

| Campo | Tipo | Nota |
|---|---|---|
| id | bigserial | |
| tenant_id, emisor_id, serie_id | int | |
| entorno | text | Copiado de la serie |
| numero | text | Número completo, por ejemplo `F26-0001` |
| num_secuencia | int | El número dentro de la serie |
| fecha_expedicion | date | |
| fecha_operacion | date | Opcional |
| tipo_factura | text | F1, F2, R1–R5 |
| emisor | jsonb | Copia fija de `fac_emisores` en ese momento |
| receptor | jsonb | Copia fija del cliente |
| rectifica | jsonb | Factura o facturas originales, tipo `S`/`I` e importes rectificados |
| base_cent, cuota_cent, total_cent | bigint | Totales |
| desglose | jsonb | Por tipo de IVA: `[{iva_pct, base_cent, cuota_cent, calificacion, exencion}]`. Es exactamente lo que se manda a Hacienda |
| origen | jsonb | OT y albaranes |
| forma_pago, vencimientos, observaciones | | |
| huella_contenido | text | SHA-256 de la propia factura (ver 2.4) |
| emitida_por | int | Usuario |
| emitida_en | timestamptz | |

Restricciones:
- `UNIQUE (tenant_id, emisor_id, entorno, serie_id, num_secuencia)`.
- `CHECK (total_cent = base_cent + cuota_cent)`.

**`fac_factura_lineas`**: copia congelada de las líneas, también de solo añadir. Lleva `importe_cent` ya calculado por línea.

**`fac_documentos`**: el PDF emitido, con `ruta` y `sha256` del fichero, y si está o no copiado en OneDrive.
- Solo se añade. Si se regenera (por ejemplo, porque llega el QR más tarde), se añade una versión nueva y la anterior se conserva.

### 1.4 Datos del cliente (`receptor`)

La app **no tiene todavía tablas propias de clientes**: hoy los datos llegan de GemiCar en los datasets. Por eso, en esta fase, el receptor va como copia dentro de la factura:

```
{ "tipo": "nif" | "nie" | "otro_id" | "sin_id",
  "id": "B80489222", "id_tipo_aeat": "02",   // 02 = NIF-IVA, 03 = pasaporte, 04 = doc. oficial país, 06 = otro…
  "nombre": "TREND CARS SL", "direccion": "...", "cp": "...", "municipio": "...", "pais": "ES",
  "email": "...", "telefono": "...", "codigo_gemicar": "5877" }
```

- Se rellena desde los datos de GemiCar, en solo lectura, y oficina puede corregirlo en el borrador.
- Validación de NIF, NIE y CIF con dígito de control.
- Sin NIF solo se permite la factura simplificada (F2).
- **Decisión para José (D1)**: más adelante, cuando la app tenga su propia ficha de clientes (fase 3 de la hoja de ruta), el receptor saldrá de ahí. ¿Lo dejamos así hasta entonces?

### 1.5 Envíos a Hacienda (la cola)

**`fac_registros`**: cada cosa que se manda a Hacienda a través del proveedor. Solo se añade.

| Campo | Tipo | Nota |
|---|---|---|
| id | bigserial | |
| tenant_id, factura_id | | |
| operacion | text | `alta`, `anulacion` o `subsanacion` |
| proveedor | text | Con qué proveedor se envió |
| clave_idempotencia | uuid | Se genera al crear el registro y se manda al proveedor, para que un reintento no cree un duplicado |
| enviado | jsonb | El JSON exacto que se manda |
| creado | timestamptz | |

**`fac_registro_eventos`**: el historial de cada envío. Solo se añade; el estado actual es el último evento.

| Campo | Tipo | Nota |
|---|---|---|
| id | bigserial | |
| tenant_id, registro_id | | |
| estado | text | `pendiente`, `enviado`, `aceptado`, `aceptado_errores`, `rechazado` o `error_envio` |
| respuesta | jsonb | Lo que contesta el proveedor o Hacienda, tal cual |
| huella_aeat | text | Huella encadenada que calcula el proveedor |
| qr_url | text | URL del QR de cotejo de Hacienda |
| codigo_error, mensaje | text | |
| intento | int | Número de reintento |
| via | text | `envio`, `webhook` o `consulta` |
| creado | timestamptz | |

Vista **`fac_estado_actual`**: el último evento de cada registro y de cada factura, para las pantallas.

### 1.6 Cobros

**`fac_cobros`**: cobros parciales o totales.
- Campos: `factura_id`, `fecha`, `importe_cent`, `forma`, `referencia` y `anulado_por` (un cobro mal metido se anula con otro registro, no se borra).
- El estado «cobrada» o «pendiente» se calcula sumando, no se guarda. Así nunca puede descuadrar.

### 1.7 Registro de eventos legal

**`fac_log`**: solo se añade, con trigger. Recoge:
- quién emite, anula, rectifica, reenvía, descarga o envía el PDF;
- quién cambia la configuración o el proveedor, y quién pasa a producción;
- los inicios de sesión de quien factura y los fallos de envío.

Campos: `tenant_id`, `user_id`, `accion`, `factura_id`, `detalle jsonb`, `ip`, `creado`. Cada fila lleva además `huella` = SHA-256(fila anterior + esta fila), una cadena propia que permite demostrar que nadie ha quitado eventos.

Es aparte de la tabla `auditoria` general porque esta tiene que ser inalterable y encadenada.

---

## 2. Reglas

### 2.1 Estados

```
Borrador ──emitir──► Factura EMITIDA ──► registro alta: pendiente → enviado → aceptado
                                                                         ├─► aceptado_errores ─► subsanación
                                                                         └─► rechazado ───────► subsanación
                     Factura EMITIDA ──anular──► registro anulación (la factura sigue existiendo, marcada como anulada)
                     Factura EMITIDA ──rectificar──► NUEVA factura R1–R5 que apunta a la original
```

- **Emitir** hace, en una sola transacción:
  1. bloquear el contador de la serie (`SELECT … FOR UPDATE`);
  2. asignar el número y subir el contador;
  3. calcular los totales;
  4. copiar el emisor y el receptor;
  5. insertar la factura y sus líneas;
  6. crear el registro de alta en estado `pendiente`;
  7. escribir en el log y borrar el borrador.

  O se hace todo o no se hace nada.
- **Enviar** va fuera de la transacción: un proceso de la app recoge los registros pendientes y los manda. Si falla, reintenta con la misma clave de idempotencia y espera cada vez más (1 min, 5, 15, 60…). A los 3 fallos manda un aviso a la app.
- **Subsanar**: se reenvía el registro corregido con el mismo número de factura. Solo se pueden corregir los datos que Hacienda permite subsanar.
- **Anular**: crea un registro de anulación. La factura no desaparece: en pantalla y en el PDF sale como «ANULADA».

### 2.2 Tipos de factura (códigos de Hacienda)

| Código | Cuándo |
|---|---|
| F1 | Factura normal con NIF del cliente |
| F2 | Simplificada (ticket), sin NIF. Límite: 400 € con IVA, **a confirmar con la gestoría** |
| R1 | Rectificativa por error fundado en derecho o por las causas del art. 80 Uno, Dos y Seis LIVA |
| R2 | Rectificativa por concurso de acreedores |
| R3 | Rectificativa por deudas incobrables |
| R4 | Rectificativa por el resto de causas (la más habitual en el taller) |
| R5 | Rectificativa de una simplificada |

Cada rectificativa indica si es por **sustitución (S)** o por **diferencias (I)** y a qué factura o facturas corrige.

La operación normal del taller es: régimen general (clave 01), sujeta y no exenta (S1), IVA 21 %. La app tiene preparados los demás tipos, pero no los ofrece en el día a día.

### 2.3 Importes y redondeo

- Precios e importes en **céntimos enteros** (`bigint`); cantidades con 3 decimales.
- Importe de línea = redondeo(cantidad × precio × (1 − dto línea)), a céntimos y con redondeo al alza desde el medio céntimo.
- Descuento global: se reparte entre las líneas antes de agrupar por IVA.
- Base por tipo de IVA = suma de las líneas de ese tipo. Cuota = redondeo(base × tipo). Total = bases + cuotas.
- **Pendiente de prueba (prueba 9 del documento general)**: comprobar con 50 facturas reales de GemiCar que este cálculo da el mismo total al céntimo. Si GemiCar redondea distinto (por ejemplo, el IVA por línea), se ajusta la regla **antes** de la fase 3.

### 2.4 Huellas

- La **huella encadenada de VeriFactu** la calcula el proveedor y la app la guarda (`huella_aeat`).
- La app guarda además su **propia huella** de cada factura (`huella_contenido`, SHA-256 del JSON canónico de la factura y sus líneas) y la del log. Con eso se puede demostrar en cualquier momento que nada se ha tocado en la base de datos, y no depende del proveedor.

### 2.5 Permisos nuevos (`server/permisos.js`)

| Permiso | Para qué | Admin | Oficina | Mecánico |
|---|---|---|---|---|
| `facturacion.ver` | Ver facturas y su estado | Sí | Sí | No |
| `facturacion.borradores` | Crear y editar borradores | Sí | Sí | No |
| `facturacion.emitir` | Emitir (requiere doble verificación) | Sí | Sí | No |
| `facturacion.cobros` | Apuntar y anular cobros | Sí | Sí | No |
| `facturacion.rectificar` | Rectificar y anular | Sí | No | No |
| `facturacion.config` | Emisor, series, proveedor y claves | Sí | No | No |

**El paso a producción no es un permiso**: los administradores tienen `*` y lo tendrían todos. Va ligado a una lista de personas en la configuración del taller (como «Economía → Ajustes»), con José solo, más doble confirmación.

### 2.6 Separación entre talleres

- Todas las tablas `fac_` llevan `tenant_id`, y todas las consultas lo filtran.
- **Además** se activa la seguridad por filas de Postgres (RLS) en las tablas `fac_`:
  - la app fija el taller de cada petición (`SET LOCAL app.tenant_id`);
  - la base de datos rechaza cualquier fila de otro taller aunque el código se equivoque.
- Es la recomendación número 1 del análisis de comercialización. Empezamos por facturación, que es lo más delicado, y después se extiende al resto.
- Prueba automática: un usuario de un taller intenta leer, emitir y anular facturas de otro, y debe fallar.

---

## 3. Lo que hay que cambiar en la app antes de facturar en real

1. **«⏪ Volver a una copia anterior»** (Ajustes → Versión) y `deploy/restaurar.sh`: hoy vacían la base de datos y cargan una copia vieja. Con facturación eso **borraría facturas ya enviadas a Hacienda** y rompería la numeración.
   - **Propuesta (D2)**: si hay facturas o registros de producción posteriores a la copia, la restauración se bloquea.
   - En su lugar habría una restauración «parcial» que conserve las tablas `fac_`.
   - En el entorno de pruebas se sigue permitiendo.
2. **Borrar un taller**: hoy las tablas usan `ON DELETE CASCADE`. Las tablas `fac_` van con RESTRICT, así que un taller con facturas no se podrá borrar.
3. **Copias**: con facturación en producción, copia de la base de datos **cada hora** fuera del VPS, no solo una vez al día. Si se pierde el VPS, lo enviado a Hacienda se puede recuperar del proveedor, pero los PDF y los cobros no.
4. **Avisos**: el documento general dice Telegram. Se cambia a **Avisos de la app** (categoría `facturacion`, con botones «Reintentar» y «Ver factura»).

---

## 4. De dónde salen las líneas (solo lectura de GemiCar)

Hoy la app recibe de GemiCar:
- los materiales de la OT **sin precio** (`ots_materiales`);
- los presupuestos **con precio** (`presupuestos_ot`).

Para facturar desde el albarán hace falta un dataset nuevo, `albaranes_lineas`, que saque de OFICINA2, en solo lectura, las líneas del albarán: código, descripción, unidades, precio, descuento, IVA y tipo (material o mano de obra).

- Es una ampliación del script que ya existe (`albaranes_ot.ps1`), sin escribir nada en GemiCar.
- En modo pruebas, además, sirve para la prueba 9: comparar los totales de la app con los de GemiCar.

---

## 5. Decisiones para José

| # | Decisión | Propuesta |
|---|---|---|
| D1 | Datos del cliente copiados dentro de la factura hasta que la app tenga ficha propia de clientes | Sí |
| D2 | Bloquear «Volver a una copia anterior» cuando haya facturas reales posteriores a la copia | Sí |
| D3 | Formato de numeración: `F26-0001` (ordinaria), `R26-0001` (rectificativa), `T26-0001` (simplificada), una serie por año | Confirmar con la gestoría |
| D4 | Límite de la factura simplificada | 400 € con IVA; confirmar con la gestoría |
| D5 | Quién puede pasar a producción | Solo José |
| D6 | Activar RLS empezando por facturación | Sí |
| D7 | Dataset nuevo `albaranes_lineas` desde OFICINA2 (solo lectura) | Sí, en la fase 2 |

## 6. Siguiente paso (fase 2)

Cuando José dé el visto bueno:
1. Migración `050_facturacion.sql` con estas tablas, los triggers y RLS. **Toca la base de datos**: aviso antes; la actualización hace la copia previa como siempre.
2. Módulo `server/modules/facturacion/` y `web/modules/facturacion.js` con borradores y PDF, **sin envío a Hacienda** todavía.
3. Pruebas automáticas:
   - numeración con dos usuarios a la vez;
   - inalterabilidad (intentar cambiar o borrar y que falle);
   - redondeos;
   - separación entre talleres.
4. Manual de oficina y administración, y ARQUITECTURA.md.
