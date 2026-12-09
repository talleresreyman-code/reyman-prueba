# OT → presupuesto → albarán → factura, compras a proveedores y contabilidad · Diseño · 15/11/2026

**Solo diseño, sin código.** Sigue a `DISENO_CLIENTES_VEHICULOS_OT.md` (aprobado) y encaja con el diseño de facturación que hace la otra sesión (`FACTURACION_VERIFACTU.md`, tablas `fac_`). Las cifras salen de la base de GemiCar exportada el 15/11/2026.

## 0. Resumen

- **Un solo hilo por coche:** cita → OT → presupuesto → trabajos y piezas → albarán → factura → cobro. Cada paso nace del anterior, sin volver a teclear nada.
- **Las líneas de la OT son la base de todo.** El presupuesto, el albarán y la factura son copias congeladas de esas líneas en un momento dado.
- **Las compras se atan a la OT.** En GemiCar ya se apunta la OT en el 68 % de las líneas de compra de 2025–2026. Con eso la app da el **coste real y el margen de cada OT**.
- **Contabilidad: no hacemos un programa de contabilidad.** Hacemos los libros de IVA, la exportación para la gestoría y los datos de los modelos. La gestoría sigue con su programa.

## 1. Lo que hay hoy en GemiCar (por año, 2025)

| Documento | Cantidad | Nota |
|---|---|---|
| OT | ~1.500 | Una serie (A) |
| Presupuestos | ~1.400 | Aceptados la mitad; casi todos con OT |
| Albaranes de venta | ~1.300 | El 89 % es un albarán por OT; algunas OT tienen 2 o 3 |
| Facturas emitidas | ~1.300 | El 98 % es una factura por albarán; las flotas agrupan hasta 5 o más |
| Albaranes de proveedor | ~2.900 | Repuestos Miguel ~55 %, Tollohe, Neumáticos Andrés, ITV, VW, Star Madrid, Würth… |
| Facturas de proveedor | ~670 | 174 con retención (servicios profesionales) |
| Recibos (cobros) y pagos | 12.888 y 6.841 en total | Hoy no se marcan al día |

## 2. El hilo de venta

```
Cita ─► OT (recepción, OR firmada)
          │
          ├─► Presupuesto (versión 1, 2…) ─► el cliente acepta línea a línea (enlace o WhatsApp)
          │         └─ las líneas aceptadas pasan a la OT como «aprobadas»
          │
          ├─► Trabajos (fichajes) y piezas (pedido → albarán de proveedor con la OT)
          │
          ├─► Albarán de venta (lo hecho; se puede editar hasta facturar)
          │
          └─► Factura (1 albarán o varios: flotas) ─► Cobro (efectivo, tarjeta, Bizum, transferencia, recibo)
```

### 2.1 Presupuestos

- **`presupuestos`**:
  - número (`PRE 26xxxx`, como ahora), OT, versión, validez (días) y canal de envío;
  - estado: `borrador` → `enviado` → `aceptado`, `aceptado en parte`, `rechazado` o `caducado`;
  - quién y cuándo lo envía o acepta, motivo del rechazo y PDF.
- **`presupuesto_lineas`**: copia de las líneas de la OT en ese momento, con `aceptada` (sí, no o sin respuesta) por línea.
- **Reglas**:
  - material y mano de obra en MAYÚSCULAS;
  - al cliente, el material a PVP sin descuento;
  - **la diagnosis siempre se cobra**: si la OT tiene trabajo de diagnosis, el presupuesto lleva su línea y no se puede quitar sin permiso de administración.
- **Aceptación online**: ya existe el área de cliente y los avisos 014 y 026. La respuesta del cliente marca las líneas y avisa a oficina en Avisos.
- **Recordatorios de presupuestos no aceptados**: los que ya hace n8n pasan a leer de aquí.

### 2.2 Albaranes de venta

- **`albaranes`**:
  - número (`ALB 26_26xxxx`), OT (puede estar vacía en una venta de mostrador), cliente, fecha y km;
  - estado: `abierto` → `cerrado` → `facturado` o `anulado`;
  - `factura_id` cuando se factura.
- **`albaran_lineas`**: copia de las líneas aprobadas y hechas de la OT. Material con su compra enlazada, para sacar el margen.
- Se puede corregir mientras no esté facturado. Desde que se factura queda bloqueado: cualquier cambio va por factura rectificativa.
- Aviso de «coche terminado» con el albarán en PDF: lo mismo que hoy, pero generado por la app y sin depender de que el PDF esté en OneDrive.

### 2.3 Facturas (diseño de la otra sesión)

- Desde aquí solo se le pasa a facturación el **borrador**: cliente y líneas de uno o varios albaranes (`fac_borradores.origen`).
- Al emitir, los albaranes quedan `facturado` y apuntan a la factura.
- **Una sola regla de importes y redondeo** (`importes.js`) para presupuesto, albarán y factura, para que no haya céntimos de diferencia entre documentos. Antes hay que sacar la regla exacta de GemiCar (en el 15 % de las líneas el importe no sale de la fórmula simple).
- Todas las series registradas, sin excepciones (ver `ANALISIS_GEMICAR_IMPORTACION.md`, punto 3).

### 2.4 Cobros

- **`cobros`**: factura, fecha, importe, forma (efectivo, tarjeta, Bizum, transferencia o recibo) y referencia del banco. Las anulaciones se hacen con otro apunte, nunca borrando.
- **Vencimientos** por factura según la forma de pago del cliente (flotas a 30 o 60 días).
- **Pendientes de cobro** en Economía y aviso de vencidos en Avisos.
- Pago por enlace (Bizum o tarjeta) más adelante, con estudio de coste del TPV.

## 3. Compras a proveedores

| Paso | Tabla | De dónde sale |
|---|---|---|
| Proveedores | `proveedores` | NIF (con las mismas comprobaciones que los clientes), forma de pago, vencimientos, si aplica retención y su porcentaje, cuenta contable y canal (Docnet B2B, portal, teléfono) |
| Pedido | `pedidos_proveedor` + líneas | Desde la OT: «pedir estas piezas». En GemiCar se usa poco (129 pedidos) |
| Albarán de proveedor | `albaranes_proveedor` + líneas | **Automático para Repuestos Miguel**: ya existe el lector de albaranes en n8n. El resto a mano o con foto + lector. Cada línea con su OT |
| Factura de proveedor | `facturas_proveedor` | Agrupa albaranes y comprueba que los importes cuadran. Base, IVA soportado, retención, vencimientos y el PDF |
| Pago | `pagos` | Vencimientos y pagos (transferencia, recibo, tarjeta), con aviso de los que vencen |

- **Coste real por OT** = piezas compradas con esa OT + horas fichadas × coste/hora del mecánico. Sale en la ficha de la OT, solo para administración, y en Economía.
- **Avisos útiles**:
  - pieza pedida sin albarán a los 2 días;
  - albarán de proveedor sin OT;
  - factura de proveedor que no cuadra con sus albaranes;
  - devolución pendiente de abono.
- **Stock**: el taller compra casi todo por OT. Propongo controlar stock **solo de consumibles** (aceite, filtros habituales, escobillas…), con aviso de mínimo. **Decisión D3.**

## 4. Contabilidad

Propuesta: **la app no lleva la contabilidad**, pero deja todo listo para la gestoría.

- **Libros registro de IVA**: facturas emitidas y recibidas, por trimestre, exportables.
- **Datos de los modelos**:
  - 303 (IVA);
  - 111 (retenciones de profesionales y nóminas: las nóminas las sigue llevando la gestoría);
  - 115 (alquiler: se mete a mano, no sale de la app);
  - 347 (clientes y proveedores con más de 3.005,06 € al año).
- **Exportación de asientos** en el formato del programa de la gestoría (A3, Sage, Contasol…). **Decisión D4: ¿qué programa usa la gestoría?**
- **Plan de cuentas mínimo**, configurable:
  - ventas 700 / 705;
  - compras 600 / 607;
  - IVA 472 / 477;
  - clientes 430 y proveedores 400 (una subcuenta por cliente o proveedor si la gestoría lo quiere);
  - retenciones 4751;
  - caja 570 y bancos 572.
- **Bancos** (más adelante): importar el extracto (Norma 43 o Excel) y casar cobros y pagos. Es lo que hoy no se hace en GemiCar.

## 5. Orden propuesto

1. **Presupuestos y albaranes de venta** sobre las líneas de la OT, en el Taller demo. Reyman sigue con GemiCar e importando.
2. **Compras**: proveedores, albaranes de proveedor (Repuestos Miguel automático) y coste real por OT. Esto **ya sirve en Reyman con GemiCar en marcha**: no factura nada y da el margen por OT.
3. **Facturación** (otra sesión), conectada a los albaranes.
4. **Cobros y pagos** con vencimientos y avisos.
5. **Libros de IVA y exportación a la gestoría.**
6. **Corte**: Reyman deja GemiCar al empezar un trimestre, tras unas semanas en paralelo.

## 6. Para coordinar con la sesión de facturación

- Los albaranes son el origen de los borradores de factura (`fac_borradores.origen = [{albaran_id}]`).
- Un único módulo de importes y redondeo para todos los documentos.
- Las migraciones de esta parte llevarán número a partir del 052, y la de facturación debe ir en la 051 (la 050 ya está usada).
- Los datos del cliente de la factura salen de la tabla `clientes` (con `nif_estado`) y se copian dentro de la factura al emitir.

## 7. Decisiones para José

| # | Decisión | Propuesta |
|---|---|---|
| D1 | Numeración de presupuestos y albaranes | Igual que ahora (`PRE 26xxxx`, `ALB 26_26xxxx`), serie nueva cada año |
| D2 | ¿Se edita el albarán después de cerrado? | Sí, mientras no esté facturado, quedando en el historial |
| D3 | Stock | Solo consumibles, con mínimos |
| D4 | Programa de contabilidad de la gestoría | Preguntar a la gestoría |
| D5 | ¿Quién ve el coste y el margen por OT? | Solo administración |
| D6 | Primer paso | Presupuestos y albaranes en el Taller demo y, en paralelo, compras con coste por OT en Reyman |
