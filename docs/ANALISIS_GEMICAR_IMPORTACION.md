# Análisis de la base de GemiCar para independizar la App Reyman · 15/11/2026

Fuente: copia GEMICAR_LECTURA restaurada el 15/11/2026 a las 20:25 (portátil), exportada con `oficina2/exportar_gemicar_claude.ps1`, en solo lectura. 208 tablas.

## 1. Cifras

| Dato | Total | Lo que importa |
|---|---|---|
| Clientes | 2.752 | 1.083 con OT en los últimos 3 años |
| Vehículos | 4.663 | 1.900 con OT en los últimos 3 años |
| OT | 17.588 (desde 2005) | 1.547 en 2026; 88 abiertas |
| Presupuestos | 11.242 (78.602 líneas) | ~1.500 al año; el 50 % aceptados |
| Albaranes | 17.352 (122.847 líneas) | El 89 % es un albarán por OT |
| Facturas | 16.609 (122.331 líneas) | ~1.300 al año |
| Artículos | 89.867 | La mayoría son referencias de recambio |
| Recibos y pagos | 12.888 y 6.841 | Cobros de clientes y pagos a proveedores |

Crecimiento: las OT pasan de 450 al año en 2012 a 1.547 en 2026. La base completa cabe de sobra en la app (unos 100 MB en CSV).

## 2. Calidad de los datos (lo que el importador tiene que limpiar)

**Clientes**
- Identificación:
  - 1.695 DNI, 444 CIF y 252 NIE válidos de forma;
  - 343 con formato raro y 18 vacíos → se importan marcados como «revisar NIF».
- **19 NIF repetidos**, que son clientes duplicados → listado para que oficina decida si se fusionan.
- 2.130 con móvil y solo 733 con correo.
- El país está escrito de cuatro formas (vacío, ESPAÑA, España, «ESPAÑA ») → se normaliza a ES.
- 18 bloqueados; 7 agrupan albaranes en factura (las flotas).

**Vehículos**
- 4.240 con bastidor de 17 caracteres; el resto, vacío o incompleto.
- Matrículas: 3.889 actuales, 536 antiguas y 238 raras (agrícolas, extranjeras o mal escritas).
- **13 matrículas repetidas** → listado para revisar.
- 101 marcas escritas de formas distintas (MERCEDES y MERCEDES-BENZ, por ejemplo) → tabla de equivalencias.
- La fecha de última ITV solo está rellena en 88 coches: la ITV seguirá saliendo de las OT (códigos ITVDL e ITVGC), como ahora.

**OT**
- Una sola serie (A) y un solo taller. Casi todas con km.
- 3.286 sin situación (las antiguas).

## 3. VeriFactu en GemiCar

- Desde el 03/09/2025, GemiCar **genera** los registros VeriFactu: 1.711 facturas con huella y QR, en la tabla `RegistroFacturas`.
- **No los envía a Hacienda.** Lo ha confirmado GemiCar a José (15/11/2026). Talleres Reyman no está obligado hasta 2028.
- Sirve de referencia: se puede comparar lo que GemiCar genera con lo que generaría la app para las mismas facturas.

**Series de GemiCar**: 01 (mecánica antigua), una serie por año (18–26), 85–93, y 03 y FR para las rectificativas. Las de años cerrados están bloqueadas.

**Criterio para la facturación de la App Reyman**: todas las series que emita la app quedan registradas igual: con numeración correlativa, huella y log. No habrá series fuera del registro. La ley antifraude (Ley 11/2021) ya prohíbe hoy los programas que permiten llevar facturación paralela; la multa puede llegar a 150.000 € por ejercicio para quien fabrica el programa y a 50.000 € para quien lo usa. Si se quiere vender la app, este punto no admite excepciones. El histórico de GemiCar se importa solo como consulta.

**Redondeo** (para la prueba 9 de facturación):
- En las facturas de 2025–2026, el total = base + IVA cuadra en el 100 %.
- Pero en el 15 % de las líneas el importe no sale de la fórmula simple (unidades × precio − descuento).
- Hay líneas al 0 % (tasas de ITV y suplidos) mezcladas con líneas al 21 %.
- Hay que estudiar la regla exacta de GemiCar antes de facturar en la app.

## 4. Propuesta de tablas propias (fases 1 y 2 de la independencia)

Todas con `tenant_id` y los datos de cada taller separados.

| Tabla | De qué tabla de GemiCar sale | Notas |
|---|---|---|
| `clientes` | Clientes (+ DireccionCliente, Contactos) | Datos fiscales, móvil, correo, consentimientos de WhatsApp y correo, bloqueo, factura agrupada. Guarda `origen_id` (el idCliente de GemiCar) para no duplicar |
| `vehiculos` | Vehiculos | Matrícula normalizada, bastidor, marca normalizada, modelo, combustible, km y fecha de primera matriculación |
| `vehiculo_titulares` | VehiculosClientes | Un coche puede cambiar de dueño: se guarda el histórico |
| `ots` | OT | Número, cliente, vehículo, km, fechas, avería, situación, prioridad, llave y coche de sustitución |
| `ot_trabajos` | TrabajosOT / lTrabajosOT | Trabajos previstos y su tiempo. Los fichajes de la app ya existen |
| `ot_lineas` | LPresupuestos / LAlbaranes | Material y mano de obra en MAYÚSCULAS, como en GemiCar |
| `presupuestos`, `albaranes` | Presupuestos / Albaranes y sus líneas | Fase siguiente |

**Cómo se usan mientras siga GemiCar**
- Reyman sigue con GemiCar como fuente.
- El importador rellena estas tablas cada noche: solo lee de GemiCar y actualiza en la app usando `origen_id`.
- Las pantallas pasan a leer de las tablas propias.
- El día del cambio, simplemente se deja de importar.
- El Taller demo y los talleres nuevos usan las tablas propias directamente.

## 5. Segunda exportación (15/11/2026, 21:18)

- **Coche ↔ cliente** (VehiculosClientes, 5.498 filas):
  - 3.844 coches con un titular;
  - 715 con dos titulares activos y 61 con tres o más (empresa y conductor, o el dueño anterior sin dar de baja);
  - 43 coches sin ningún titular.
  - → En la app, la relación coche-cliente tendrá un papel (titular, conductor o pagador) y fecha de baja.
- El cliente 1 tiene 652 coches: es el genérico «PARTICULAR PARA CITA/PRESUPUESTO». El cliente 3659 tiene 310 (una flota).
- En 2025–2026 solo hay 8 de 3.073 OT en las que el cliente no es titular del coche.
- Direcciones: casi todos los clientes tienen una sola (8 tienen dos). Hay 179 contactos en 145 clientes.
- **Trabajos**:
  - catálogo de 197 trabajos con código (031/032 de inspección, 113 de discos y pastillas…);
  - el tiempo estipulado se guarda como hora del día (01:25 = 1 h 25 min) y se convierte al importar;
  - 14.512 trabajos de OT, 1.725 con operario asignado.
- **Planes de mantenimiento de GemiCar**: 145 coches tienen plan (km, meses, última y próxima revisión). Sirve para la supervisión de mantenimientos.
- **VeriFactu**: los 1.711 registros tienen `VerifactuEnviado = 0`. Queda confirmado que no se han enviado.

## 5 bis. Reglas del importador (propuesta del 15/11/2026, pendiente de OK)

- **NIF**:
  - si a un DNI le falta el cero inicial y la letra cuadra, se corrige solo (160 clientes);
  - si no tiene letra, la app la calcula y lo marca «pendiente de verificar» (127);
  - si tiene la letra mal o un formato raro, queda marcado para revisar (84);
  - si está vacío, el cliente queda sin NIF y solo se le puede hacer factura simplificada (18).
- **NIF repetido**: se fusionan en una sola ficha, la de la OT más reciente. Se conservan los dos números de cliente de GemiCar.
- **Verificación en la app**: letra de control al momento; consulta en la AEAT al dar de alta y antes de facturar (certificado del taller o proveedor VeriFactu, a confirmar).
- **Matrícula repetida** (decidido por José): se unifican en un solo vehículo, campo a campo con el dato más reciente, y se rellenan los vacíos con el antiguo. Si los bastidores son distintos, se revisa a mano; en los 2 casos actuales es una errata «VWV»/«WVW» y también se unifican.
- **Marcas**: tabla de equivalencias (pestaña «Marcas» del Excel de revisión).

## 6. Siguiente paso

1. Segunda exportación (punto 5).
2. Listados para que oficina los revise: NIF repetidos, matrículas repetidas, NIF raros y equivalencias de marcas.
3. Diseño detallado de las tablas `clientes`, `vehiculos` y `ots` y del importador.
   - **Toca la base de datos de la app**: aviso antes, como siempre.
   - Se prueba primero en el Taller demo.
