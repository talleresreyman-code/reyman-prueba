# Qué lee la App Reyman de GemiCar · inventario 15/11/2026

Todo llega desde OFICINA2, con scripts en solo lectura, pasando por n8n. Dentro de la app, la mayoría se lee con una sola función, `dataset(taller, clave)`: unas 45 llamadas repartidas en 14 ficheros. Esa función es el punto donde se pondrá la «capa de fuentes» (GemiCar o propia).

## Dentro de la app

| Dato (clave) | Qué contiene | Lo usan | Lo sustituye |
|---|---|---|---|
| `ots_abiertas` | OT abiertas: número, matrícula, cliente, móvil, situación, fechas | Taller, Avisos, Tiempos, Plan/Carga, IA de carga, Fotos, Biblioteca, Revisiones, Widget, Mantenimiento, Informes. También dispara los avisos de situación y el historial de situaciones | OT propias |
| `ots_trabajos` | Líneas de trabajo (mano de obra) de cada OT | Fichajes, Plan, Informes | Líneas de OT propias |
| `ots_vehiculos` | Bastidor, marca, modelo y km de los coches de las OT | Taller, Diag, Revisiones, Mantenimiento, Informes | Vehículos propios |
| `ots_detalle` | km, fechas, estado de recambios, coche de sustitución | Taller, Carga | OT propias |
| `ots_materiales` | Piezas de la OT, sin precio | Ficha de la OT, Informes | Líneas de OT propias |
| `recambios_ot` | Pedidos a proveedor por OT | Taller | Compras propias |
| `ots_albaranes` | Albaranes de cada OT | Taller | Albaranes propios |
| `presupuestos_ot`, `presupuestos_app` | Presupuestos con líneas y precios | Taller, Informes | Presupuestos propios |
| `situaciones_ot` | Nombres y colores de las situaciones | Configuración del taller | Situaciones propias (ya se guardan en la app) |
| `historial_vehiculos` | Historial de albaranes de los coches con OT abierta | Libro de mantenimiento | Historial propio + importación |
| `historial_mant` | Revisiones de todos los vehículos (4 años) | Supervisión de mantenimientos | Historial propio + importación |
| `ots_horas_vendidas` | Mano de obra facturada por OT y mes | Indicadores | Facturación propia |
| `economia_ventas`, `_facturas`, `_cobros`, `_pagos`, `_compras`, `_presupuestos`, `ots_rentabilidad`, `presupuestos_resultado` | Economía, últimos 25 meses | Economía, informes con importes | Facturación, cobros y compras propios |

## Fuera de la app (n8n y OneDrive)

- `vehiculos_clientes.csv` y `proxima_itv.csv`: el asistente de WhatsApp, los avisos de ITV y los avisos de revisión.
- PDF de GemiCar (OR, PRE, ALB, FACT) en la carpeta del cliente en OneDrive: envío de documentos por WhatsApp y aviso de coche terminado.
- Informes Autel: cruce por OT y bastidor.

## Lo que ya es propio de la app (no depende de GemiCar)

Usuarios y roles, fichajes por trabajo, jornada, avisos, fotos y vídeos, personal, biblioteca, revisiones (inspecciones), Diag, Vigilante IA, notas de OT, historial de situaciones y planificación.

## Conclusión

Para que la app funcione sin GemiCar hacen falta, en este orden:

1. **Clientes y vehículos.**
2. **OT con líneas**: trabajos y materiales.
3. **Presupuestos.**
4. **Albaranes.**
5. **Facturación**, que ya está en diseño.
6. **Compras y recambios.**

Con los puntos 1 y 2 se cubre el 80 % de lo que hoy se lee de GemiCar, porque `ots_abiertas`, `ots_trabajos` y `ots_vehiculos` alimentan casi todos los módulos.
