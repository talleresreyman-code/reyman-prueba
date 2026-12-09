// Histórico de GemiCar (25/11/2026): facturas de venta para consultar después del apagado (migración 098).
// Llegan como maestros «facturas_venta» y «facturas_venta_lineas» (cierre_gemicar.ps1, SELECT * de Facturas y LFacturas):
// se guardan los campos conocidos y la fila entera en `datos`. Importar dos veces lo mismo no duplica nada.
import { limpio, fecha, num } from './importador.js';

const ORIGEN = 'gemicar';
const de = (f, ...ks) => { for (const k of ks) { if (f[k] != null && limpio(f[k]) !== '') return f[k]; } return ''; };
const cent = v => Math.round(num(v) * 100);

async function facturasVenta(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(de(f, 'IdFactura', 'idFactura'));
    if (!id) { res.saltados++; continue; }
    const idCli = limpio(de(f, 'idCliente', 'IdCliente'));
    const cli = idCli ? (await c.query('SELECT id FROM clientes WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3', [t, ORIGEN, idCli])).rows[0] : null;
    const idOT = limpio(de(f, 'idOT', 'IdOT'));
    const ot = idOT && idOT !== '0' ? (await c.query("SELECT id FROM ots WHERE tenant_id=$1 AND ((origen='gemicar' AND origen_id=$2) OR origen_id=$3)", [t, idOT, 'gc:' + idOT])).rows[0] : null;
    const base = cent(de(f, 'BaseImp1')) + cent(de(f, 'BaseImp2')) + cent(de(f, 'BaseImp3'));
    const iva = cent(de(f, 'TIva1')) + cent(de(f, 'TIva2')) + cent(de(f, 'TIva3'));
    const r = await c.query(`INSERT INTO gemicar_facturas(tenant_id, origen_id, serie, numero, fecha, cliente_id, cliente_nombre, nif, ot_ref, ot_id, base_cent, iva_cent, total_cent, datos)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      ON CONFLICT (tenant_id, origen_id) DO UPDATE SET serie=EXCLUDED.serie, numero=EXCLUDED.numero, fecha=EXCLUDED.fecha, cliente_id=EXCLUDED.cliente_id,
        cliente_nombre=EXCLUDED.cliente_nombre, nif=EXCLUDED.nif, ot_ref=EXCLUDED.ot_ref, ot_id=EXCLUDED.ot_id, base_cent=EXCLUDED.base_cent, iva_cent=EXCLUDED.iva_cent,
        total_cent=EXCLUDED.total_cent, datos=EXCLUDED.datos, importado_en=now() RETURNING (xmax = 0) AS nuevo`,
      [t, id, limpio(de(f, 'Serie')), limpio(de(f, 'NumFactura', 'Numero')), (fecha(de(f, 'FechaFactura', 'Fecha')) || '').slice(0, 10) || null, cli ? cli.id : null,
        limpio(de(f, 'NombreCliente')).slice(0, 200), limpio(de(f, 'CIF', 'NIF', 'CifCliente')).toUpperCase().slice(0, 20), idOT === '0' ? '' : idOT, ot ? ot.id : null,
        base, iva, cent(de(f, 'TFactura', 'Total')) || base + iva, JSON.stringify(f)]);
    r.rows[0].nuevo ? res.nuevos++ : res.actualizados++;
  }
}

async function facturasVentaLineas(c, t, filas, res) {
  const fac = new Map();
  for (const f of filas) {
    const id = limpio(de(f, 'idLinea', 'IdLinea')), idF = limpio(de(f, 'idFactura', 'IdFactura'));
    if (!id || !idF) { res.saltados++; continue; }
    if (!fac.has(idF)) fac.set(idF, ((await c.query('SELECT id FROM gemicar_facturas WHERE tenant_id=$1 AND origen_id=$2', [t, idF])).rows[0] || {}).id || null);
    const fid = fac.get(idF);
    if (!fid) { res.sin_relacion++; continue; }
    const r = await c.query(`INSERT INTO gemicar_factura_lineas(tenant_id, factura_id, origen_id, referencia, descripcion, unidades, precio, dto_pct, iva_pct, datos)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      ON CONFLICT (tenant_id, origen_id) DO UPDATE SET factura_id=EXCLUDED.factura_id, referencia=EXCLUDED.referencia, descripcion=EXCLUDED.descripcion, unidades=EXCLUDED.unidades,
        precio=EXCLUDED.precio, dto_pct=EXCLUDED.dto_pct, iva_pct=EXCLUDED.iva_pct, datos=EXCLUDED.datos RETURNING (xmax = 0) AS nuevo`,
      [t, fid, id, limpio(de(f, 'CodigoArticulo', 'Codigo')).toUpperCase().slice(0, 60), limpio(de(f, 'Descripcion')).slice(0, 500), num(de(f, 'Unidades')), num(de(f, 'Precio')),
        num(de(f, 'Descuento')), de(f, 'PorcentajeIva') !== '' ? num(de(f, 'PorcentajeIva')) : 21, JSON.stringify(f)]);
    r.rows[0].nuevo ? res.nuevos++ : res.actualizados++;
  }
}

export const TIPOS_HISTORICO = { facturas_venta: facturasVenta, facturas_venta_lineas: facturasVentaLineas };
