// Conciliación bancaria (17/11/2026, migración 059). Sin IA: reglas sobre el concepto del banco.
//  - Extracto de Santander en Excel («MovimientosCuenta»): leerExtractoSantander.
//  - Cada movimiento se clasifica (tipo, contraparte) y se intenta cruzar:
//      cargos  → pagos a proveedores pendientes (pagos_proveedor): proveedor por el nombre del concepto (o lo aprendido),
//                y el pago por nº de factura del concepto, importe exacto o suma de varios pagos;
//      abonos  → recibos de clientes pendientes (cobros_cliente): por nº de factura, matrícula o nombre del cliente;
//                el datáfono, por la suma de los cobros con tarjeta de esos días (importe bruto de la liquidación);
//      el resto (impuestos, Seguridad Social, nóminas, préstamo, tarjeta…) se queda «categorizado».
//  - Lo seguro se concilia solo; si hay dudas queda «sugerido» con las opciones; lo demás «pendiente».
//  - Nada se escribe en GemiCar: la app lo da por pagado/cobrado y saca la lista para marcarlo allí.
import { leerXlsx } from '../../xlsx.js';

export const sinAcentos = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');
export const normTxt = s => sinAcentos(s).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
const STOP = new Set(['SL', 'SLU', 'SA', 'SAU', 'SCL', 'CB', 'SLL', 'SOCIEDAD', 'LIMITADA', 'ANONIMA', 'UNIPERSONAL', 'DE', 'DEL', 'LA', 'LAS', 'LOS', 'EL', 'Y', 'EN',
  'ESPANA', 'ESPAGNE', 'SPAIN', 'IBERIA', 'GRUPO', 'COMERCIALIZADORA', 'SERVICIOS', 'SERVICIO', 'CIA', 'COMPANIA', 'HISPANIA', 'SUCURSAL']);
export const tokens = s => normTxt(s).split(' ').filter(w => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
const cent = v => Math.round((Number(v) || 0) * 100);
const numES = s => { const x = String(s || '').replace(/\s|EUR/gi, ''); if (!x) return null; const n = Number(x.replace(/\./g, '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
const fechaES = s => { const m = String(s || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };
const sumar = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const diaTxt = d => d ? (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10)) : null;
const dias = (a, b) => Math.round((new Date(a + 'T12:00:00Z') - new Date(b + 'T12:00:00Z')) / 864e5);

// ---------- Extracto ----------
export function leerExtractoSantander(buf) {
  const filas = leerXlsx(buf);
  const txt = v => v == null ? '' : String(v).trim();
  let iban = '', cab = -1;
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const f = filas[i].map(txt);
    for (const v of f) if (/^ES\d{2}[\d ]{20,}$/.test(v)) iban = v.replace(/\s/g, '');
    if (f[0] === 'Fecha Operación' || f[0] === 'Fecha Operacion') { cab = i; break; }
  }
  if (cab < 0) {
    const t = leerTarjetaSantander(filas);
    if (t) return t;
    throw new Error('No reconozco el extracto: tiene que ser el Excel de movimientos de Santander (de la cuenta o de la tarjeta)');
  }
  const nom = filas[cab].map(txt), ix = k => nom.findIndex(x => sinAcentos(x).toLowerCase() === k);
  const c = { fecha: 0, valor: ix('fecha valor'), concepto: ix('concepto'), importe: ix('importe'), saldo: ix('saldo'), codigo: ix('codigo'), doc: ix('numero de documento'), r1: ix('referencia 1'), r2: ix('referencia 2') };
  const movs = [];
  for (const f of filas.slice(cab + 1)) {
    const fecha = fechaES(txt(f[c.fecha])); if (!fecha) continue;
    const imp = typeof f[c.importe] === 'number' ? f[c.importe] : numES(f[c.importe]);
    if (imp == null) continue;
    const saldo = typeof f[c.saldo] === 'number' ? f[c.saldo] : numES(f[c.saldo]);
    movs.push({ fecha, fecha_valor: fechaES(txt(f[c.valor])), concepto: txt(f[c.concepto]).replace(/\s+/g, ' '), importe_cent: cent(imp), saldo_cent: saldo == null ? null : cent(saldo),
      codigo: txt(f[c.codigo]), documento: txt(f[c.doc]), ref1: txt(f[c.r1]), ref2: txt(f[c.r2]) });
  }
  if (!movs.length) throw new Error('El extracto no trae movimientos');
  return { iban, movs };
}
// Excel de movimientos de una tarjeta de Santander: cabecera con «Nº tarjeta» y tabla Fecha · Hora · Concepto · Situación · Importe.
// Solo se guardan los 4 últimos dígitos de la tarjeta.
function leerTarjetaSantander(filas) {
  const txt = v => v == null ? '' : String(v).trim();
  let num = '', tipoT = '', cab = -1;
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const f = filas[i].map(txt), j = f.findIndex(v => /^N[ºo°] ?tarjeta$/i.test(v));
    if (j >= 0 && filas[i + 1]) num = txt(filas[i + 1][j]).replace(/\D/g, '');
    const k = f.findIndex(v => /^Tipo tarjeta$/i.test(v)); if (k >= 0 && filas[i + 1]) tipoT = txt(filas[i + 1][k]);
    if (f[0] === 'Fecha' && f.includes('Concepto') && f.includes('Importe')) { cab = i; break; }
  }
  if (cab < 0 || !num) return null;
  const nom = filas[cab].map(txt), ix = k => nom.findIndex(x => sinAcentos(x).toLowerCase() === k);
  const c = { hora: ix('hora'), concepto: ix('concepto'), situacion: ix('situacion'), importe: ix('importe') };
  const movs = [];
  for (const f of filas.slice(cab + 1)) {
    const fecha = fechaES(txt(f[0])); if (!fecha) continue;
    const imp = typeof f[c.importe] === 'number' ? f[c.importe] : numES(f[c.importe]);
    if (imp == null) continue;
    const sit = txt(f[c.situacion]);
    if (/anulad/i.test(sit)) continue;
    movs.push({ fecha, fecha_valor: null, concepto: txt(f[c.concepto]).replace(/\s+/g, ' '), importe_cent: cent(imp), saldo_cent: null, codigo: '', documento: '', ref1: txt(f[c.hora]), ref2: sit });
  }
  if (!movs.length) throw new Error('El extracto de la tarjeta no trae movimientos');
  const ult = num.slice(-4);
  return { iban: 'TARJETA-' + ult, tarjeta: true, nombre: 'Tarjeta ' + (tipoT ? tipoT.toLowerCase() + ' ' : '') + '····' + ult, movs };
}
export const huellaDe = m => [m.fecha, m.importe_cent, m.saldo_cent == null ? '' : m.saldo_cent, normTxt(m.concepto)].join('|');

// ---------- Clasificar ----------
export function clasificar(m) {
  const c = m.concepto, cod = m.codigo, imp = m.importe_cent;
  let x;
  const contra = (x = c.match(/^Recibo (.+?)(?:,? N[ºo°] ?Recibo|, Concepto|$)/i)) ? x[1]
    : (x = c.match(/^Transferencia A Favor De (.+?) Concepto/i)) ? x[1]
    : (x = c.match(/^Transferencia (?:Inmediata )?De (.+?)(?:, Concepto|$)/i)) ? x[1]
    : (x = c.match(/^(?:Pago Movil En|Compra Internet En|Devolucion Compra En|Compra) (.+?),/i)) ? x[1]
    : (x = c.match(/^(?:Transferencia )?Bizum (?:De|A Favor De|Recibido De|Enviado A) (.+?)(?:,? Concepto|$)/i)) ? x[1]
    : (x = c.match(/^Ingreso En Efectivo De (.+?)\s+En Suc/i)) ? x[1] : '';
  let tipo = 'otro';
  if (/^Liquidacion Efectuada/i.test(c) || cod === '135' && imp > 0 && /Liquidacion/i.test(c)) tipo = 'datafono';
  else if (/Tgss|Seguridad Social/i.test(c)) tipo = 'seguridad_social';
  else if (/^(Domiciliacion )?Impuesto|A\.?e\.?a\.?t|Retenciones E Ing|Agencia Tributaria/i.test(c) || cod === '070') tipo = 'impuesto';
  else if (/Liquidacion Periodica Prestamo|Prestamo/i.test(c)) tipo = 'prestamo';
  else if (/Liquidacion De Las Tarjetas/i.test(c)) tipo = 'tarjeta_credito';
  else if (/^Recibo /i.test(c)) tipo = imp < 0 ? 'recibo' : 'devolucion';
  else if (/Bizum/i.test(c)) tipo = imp > 0 ? 'bizum_recibido' : 'bizum_enviado';
  else if (/^Transferencia A Favor De/i.test(c) || cod === '072') tipo = 'transferencia_emitida';
  else if (/^Transferencia/i.test(c) || cod === '071') tipo = imp > 0 ? 'transferencia_recibida' : 'transferencia_emitida';
  else if (/^(Pago Movil En|Compra|Devolucion Compra)/i.test(c) || cod === '136') tipo = 'tarjeta';
  else if (/^Ingreso En Efectivo/i.test(c) || cod === '043') tipo = 'efectivo';
  else if (/Reintegro|Disposicion (De )?Efectivo|Retirada De Efectivo|Cajero/i.test(c) && imp < 0) tipo = 'retirada';
  else if (/Comision|Mantenimiento/i.test(c) || cod === '100') tipo = 'comision';
  return { tipo, contraparte: contra.replace(/\s+/g, ' ').trim() };
}
// Lo que se queda categorizado sin buscar documento (no hay factura en GemiCar)
const CATEGORIA_DE_TIPO = { seguridad_social: 'Seguridad Social', impuesto: 'Impuestos', prestamo: 'Préstamo', tarjeta_credito: 'Tarjeta de crédito', comision: 'Comisiones del banco', efectivo: 'Ingreso de efectivo', retirada: 'Retirada de efectivo', tarjeta: 'Compras con tarjeta' };

// Números que aparecen en el concepto (facturas): 26/261021 → 261021; 260470, 472 → 260470 y 260472; A/328603 → 328603
export function numerosDe(txt) {
  const out = new Set(); let prev = null;
  const t = String(txt || '').replace(/\b26\s*[\/\-]\s*(?=\d{6}\b)/g, ' ');
  for (const m of t.matchAll(/\d+/g)) {
    const n = m[0];
    if (n.length >= 4 && n.length <= 12) { out.add(n.replace(/^0+/, '')); if (n.length === 6) prev = n; }
    else if (n.length === 3 && prev) out.add(prev.slice(0, 3) + n);
  }
  return out;
}
const RE_MAT = /\b(\d{4})\s?-?([BCDFGHJKLMNPRSTVWXYZ]{3})\b/gi;
export const matriculasDe = txt => [...new Set([...sinAcentos(txt).toUpperCase().matchAll(RE_MAT)].map(m => m[1] + m[2]))];
const parecido = (a, b) => { // tokens del nombre (b) que están en el texto del banco (a)
  const tb = tokens(b); if (!tb.length) return 0;
  const ta = new Set(tokens(a));
  return tb.filter(w => ta.has(w) || [...ta].some(x => x.length >= 5 && w.length >= 5 && (x.startsWith(w) || w.startsWith(x)))).length / tb.length;
};

// Combinación de importes que suma exactamente el objetivo (máx. 14 candidatos); devuelve [] si no hay o si hay más de una
function sumaExacta(cands, objetivo, max = 14) {
  const xs = cands.slice(0, max), sols = [];
  const ir = (i, suma, elegidos) => {
    if (sols.length > 1) return;
    if (suma === objetivo && elegidos.length) { sols.push([...elegidos]); return; }
    if (i >= xs.length || suma > objetivo) return;
    elegidos.push(xs[i]); ir(i + 1, suma + Number(xs[i].importe_cent), elegidos); elegidos.pop();
    ir(i + 1, suma, elegidos);
  };
  ir(0, 0, []);
  return sols.length === 1 ? sols[0] : [];
}

// ---------- Conciliar ----------
// c: cliente de pg (dentro de una transacción). ids: movimientos a revisar (por defecto, todos los pendientes/sugeridos)
export async function conciliar(c, t, ids = null) {
  const par = [t]; if (ids) par.push(ids);
  const movs = (await c.query(`SELECT * FROM banco_movimientos WHERE tenant_id=$1 AND estado IN ('pendiente','sugerido') ${ids ? 'AND id = ANY($2)' : ''} ORDER BY fecha, id`, par)).rows;
  const res = { revisados: movs.length, conciliados: 0, categorizados: 0, sugeridos: 0 };
  if (!movs.length) return res;
  const provs = (await c.query('SELECT id, nombre, nif FROM proveedores WHERE tenant_id=$1 AND fusionado_en IS NULL', [t])).rows;
  const alias = new Map((await c.query('SELECT texto, proveedor_id, categoria FROM banco_alias WHERE tenant_id=$1', [t])).rows.map(a => [a.texto, a]));
  // también los ya marcados en GemiCar (recientes): el movimiento del banco se concilia con ellos si no hay uno pendiente
  const desdeHist = sumar(movs[0].fecha, -200);
  const pagos = (await c.query(`SELECT g.id, g.proveedor_id, g.importe_cent, g.vencimiento::text AS vencimiento, g.emision::text AS emision, g.pagado, f.ref_proveedor, f.numero AS fra_num
    FROM pagos_proveedor g LEFT JOIN facturas_proveedor f ON f.id=g.factura_id
    WHERE g.tenant_id=$1 AND g.baja_en IS NULL AND (NOT g.pagado OR coalesce(g.vencimiento, g.emision) >= $2::date) AND g.importe_cent > 0 AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.pago_id=g.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.pago_id=g.id AND k.anulado_en IS NULL)
    ORDER BY g.vencimiento NULLS LAST, g.id`, [t, desdeHist])).rows;
  const cobros = (await c.query(`SELECT r.id, r.factura, r.serie, r.cliente, r.forma_pago, r.importe_cent, r.vencimiento::text AS vencimiento, r.emision::text AS emision, r.pagado, v.matricula
    FROM cobros_cliente r LEFT JOIN ots o ON o.tenant_id=r.tenant_id AND o.origen='gemicar' AND o.origen_id=r.ot_ref LEFT JOIN vehiculos v ON v.id=o.vehiculo_id
    WHERE r.tenant_id=$1 AND r.baja_en IS NULL AND (NOT r.pagado OR coalesce(r.emision, r.vencimiento) >= $2::date) AND r.importe_cent > 0 AND NOT EXISTS (SELECT 1 FROM banco_enlaces e WHERE e.cobro_id=r.id) AND NOT EXISTS (SELECT 1 FROM caja_movimientos k WHERE k.cobro_id=r.id AND k.anulado_en IS NULL)
    ORDER BY r.vencimiento NULLS LAST, r.id`, [t, desdeHist])).rows;
  const usadosP = new Set(), usadosC = new Set();
  // ingresos y retiradas de la caja sin unir al banco, y remesas de transferencias generadas
  const caja = (await c.query(`SELECT id, tipo, importe_cent, (fecha AT TIME ZONE 'Europe/Madrid')::date::text AS dia FROM caja_movimientos
    WHERE tenant_id=$1 AND anulado_en IS NULL AND banco_mov_id IS NULL AND tipo IN ('ingreso_banco','retirada_banco')`, [t])).rows;
  const remesas = (await c.query(`SELECT id, total_cent, fecha_ejecucion::text AS fecha FROM remesas WHERE tenant_id=$1 AND estado='generada'`, [t])).rows;
  const lineasRem = remesas.length ? (await c.query(`SELECT l.remesa_id, l.pago_id, l.beneficiario, l.importe_cent FROM remesa_lineas l WHERE l.remesa_id = ANY($1)`, [remesas.map(r => r.id)])).rows : [];
  const usadosK = new Set();

  const enlazar = async (m, campo, xs, sugerencia) => {
    for (const x of xs) {
      await c.query(`INSERT INTO banco_enlaces(tenant_id, movimiento_id, ${campo}, importe_cent) VALUES ($1,$2,$3,$4)`, [t, m.id, x.id, x.importe_cent]);
      (campo === 'pago_id' ? usadosP : usadosC).add(x.id);
    }
    await c.query(`UPDATE banco_movimientos SET estado='conciliado', automatico=true, sugerencia=$2, hecho_en=now() WHERE id=$1`, [m.id, JSON.stringify(sugerencia || {})]);
    res.conciliados++;
  };
  const marcar = (m, estado, extra = {}) => {
    if (estado === 'sugerido') res.sugeridos++;
    if (estado === 'categorizado') res.categorizados++;
    return c.query(`UPDATE banco_movimientos SET estado=$2, categoria=$3, proveedor_id=$4, sugerencia=$5, automatico=$6 WHERE id=$1`,
      [m.id, estado, extra.categoria || '', extra.proveedor_id || null, JSON.stringify(extra.sugerencia || {}), estado === 'categorizado']);
  };

  for (const m of movs) {
    const { tipo, contraparte } = clasificar(m);
    if (tipo !== m.tipo || contraparte !== m.contraparte) await c.query('UPDATE banco_movimientos SET tipo=$2, contraparte=$3 WHERE id=$1', [m.id, tipo, contraparte]);
    const clave = normTxt(contraparte), al = clave ? alias.get(clave) : null;
    const concepto = m.concepto, objetivo = Math.abs(Number(m.importe_cent));
    // efectivo: el ingreso/retirada que se apuntó en la caja (mismo importe, ±5 días)
    if (tipo === 'efectivo' || tipo === 'retirada') {
      const k = caja.find(x => !usadosK.has(x.id) && x.tipo === (tipo === 'efectivo' ? 'ingreso_banco' : 'retirada_banco') && Number(x.importe_cent) === objetivo && Math.abs(dias(x.dia, m.fecha)) <= 5);
      if (k) {
        usadosK.add(k.id);
        await c.query('UPDATE caja_movimientos SET banco_mov_id=$2 WHERE id=$1', [k.id, m.id]);
        await c.query(`UPDATE banco_movimientos SET estado='conciliado', automatico=true, categoria=$2, sugerencia=$3, hecho_en=now() WHERE id=$1`, [m.id, CATEGORIA_DE_TIPO[tipo], JSON.stringify({ regla: 'caja' })]);
        res.conciliados++; continue;
      }
    }
    // remesa de transferencias: el cargo por el total de una remesa generada (o una de sus transferencias)
    if (m.importe_cent < 0 && remesas.length) {
      const rem = remesas.find(r => Number(r.total_cent) === objetivo && dias(m.fecha, r.fecha) >= -3 && dias(m.fecha, r.fecha) <= 10);
      if (rem) {
        const ps = lineasRem.filter(l => l.remesa_id === rem.id && l.pago_id && !usadosP.has(l.pago_id)).map(l => ({ id: l.pago_id, importe_cent: l.importe_cent }));
        await c.query("UPDATE remesas SET estado='conciliada', banco_mov_id=$2 WHERE id=$1", [rem.id, m.id]);
        remesas.splice(remesas.indexOf(rem), 1);
        await enlazar(m, 'pago_id', ps, { regla: 'remesa' }); continue;
      }
      const lin = lineasRem.find(l => l.pago_id && !usadosP.has(l.pago_id) && Number(l.importe_cent) === objetivo && parecido(contraparte, l.beneficiario) >= 0.6);
      if (lin) { await enlazar(m, 'pago_id', [{ id: lin.pago_id, importe_cent: lin.importe_cent }], { regla: 'remesa' }); continue; }
    }
    // categoría aprendida para esta contraparte
    if (al && al.categoria && !al.proveedor_id) { await marcar(m, 'categorizado', { categoria: al.categoria }); continue; }

    if (m.importe_cent < 0) {
      // ----- pagos a proveedores -----
      let prov = al && al.proveedor_id ? provs.find(p => p.id === al.proveedor_id) : null;
      if (!prov && contraparte) {
        const sc = provs.map(p => ({ p, s: parecido(contraparte, p.nombre) })).filter(x => x.s >= 0.6).sort((a, b) => b.s - a.s);
        if (sc.length && (sc.length === 1 || sc[0].s > sc[1].s)) prov = sc[0].p;
      }
      if (!prov) {
        if (CATEGORIA_DE_TIPO[tipo]) { await marcar(m, 'categorizado', { categoria: CATEGORIA_DE_TIPO[tipo] }); continue; }
        if (tipo === 'transferencia_emitida' && /T\.? ?Reyman|N[oó]mina|Paga Extra/i.test(concepto)) { await marcar(m, 'categorizado', { categoria: 'Nóminas' }); continue; }
        await marcar(m, 'pendiente'); continue;
      }
      const todos = pagos.filter(g => g.proveedor_id === prov.id && !usadosP.has(g.id) && (!g.vencimiento || (g.vencimiento <= sumar(m.fecha, 60) && g.vencimiento >= sumar(m.fecha, -365))));
      const pend = todos.filter(g => !g.pagado);
      const nums = numerosDe(concepto);
      // primero entre los pendientes; si no, entre los ya marcados como pagados en GemiCar
      const intentar = async (lista, gem) => {
        const extra = { proveedor: prov.nombre, yaEnGemicar: gem || undefined };
        // a) nº de factura en el concepto
        const porFra = lista.filter(g => [g.ref_proveedor, g.fra_num].some(r => { const n = String(r || '').replace(/\D/g, '').replace(/^0+/, ''); return n.length >= 4 && [...nums].some(x => x === n || x.endsWith(n) || n.endsWith(x) && x.length >= 5); }));
        if (porFra.length && porFra.reduce((s, g) => s + Number(g.importe_cent), 0) === objetivo) { await enlazar(m, 'pago_id', porFra, { regla: 'factura', ...extra }); return true; }
        // b) un pago con el importe exacto (el de vencimiento más cercano)
        const exactos = lista.filter(g => Number(g.importe_cent) === objetivo).sort((a, b) => Math.abs(dias(a.vencimiento || m.fecha, m.fecha)) - Math.abs(dias(b.vencimiento || m.fecha, m.fecha)));
        if (exactos.length && Math.abs(dias(exactos[0].vencimiento || m.fecha, m.fecha)) <= 75) { await enlazar(m, 'pago_id', [exactos[0]], { regla: 'importe', ...extra }); return true; }
        // c) varios pagos que suman el importe
        const combo = sumaExacta(lista.filter(g => Number(g.importe_cent) < objetivo), objetivo);
        if (combo.length) { await enlazar(m, 'pago_id', combo, { regla: 'suma', ...extra }); return true; }
        return false;
      };
      if (await intentar(pend, false)) continue;
      if (await intentar(todos.filter(g => g.pagado), true)) continue;
      await marcar(m, 'sugerido', { proveedor_id: prov.id, sugerencia: { proveedor: prov.nombre, pagos: pend.slice(0, 12).map(g => g.id), motivo: pend.length ? 'Ningún pago pendiente da ese importe' : 'No hay pagos pendientes de este proveedor (¿factura sin meter en GemiCar?)' } });
      continue;
    }

    // ----- cobros de clientes -----
    if (tipo === 'datafono') {
      // la liquidación trae el bruto en la referencia 2 (el importe es el neto, ya sin comisión)
      const bruto = cent(numES(m.ref2) || 0) || objetivo;
      const tarj = cobros.filter(r => !usadosC.has(r.id) && /TARJ|TPV|DATAF|VISA/.test(r.forma_pago) && (r.emision || r.vencimiento) && (r.emision || r.vencimiento) <= m.fecha && (r.emision || r.vencimiento) >= sumar(m.fecha, -5));
      const combo = sumaExacta(tarj, bruto, 16);
      if (combo.length) { await enlazar(m, 'cobro_id', combo, { regla: 'datafono', bruto: bruto / 100, comision: (bruto - objetivo) / 100 }); continue; }
      await marcar(m, 'categorizado', { categoria: 'Datáfono', sugerencia: { bruto: bruto / 100, comision: (bruto - objetivo) / 100, cobros: tarj.slice(0, 16).map(r => r.id), motivo: 'No encuentro los cobros con tarjeta que suman ' + (bruto / 100).toFixed(2).replace('.', ',') + ' €' } });
      continue;
    }
    if (CATEGORIA_DE_TIPO[tipo]) { await marcar(m, 'categorizado', { categoria: CATEGORIA_DE_TIPO[tipo] }); continue; }
    const nums = numerosDe(concepto), mats = matriculasDe(concepto);
    const suma = xs => xs.reduce((s, r) => s + Number(r.importe_cent), 0);
    const intentarC = async (lista, gem) => {
      const extra = gem ? { yaEnGemicar: true } : {};
      const porFra = lista.filter(r => { const n = String(r.factura || '').replace(/^0+/, ''); return n.length >= 3 && nums.has(n); });
      const porMat = lista.filter(r => r.matricula && mats.includes(r.matricula));
      const porNombre = contraparte ? lista.filter(r => parecido(contraparte, r.cliente) >= 0.6) : [];
      if (porFra.length && suma(porFra) === objetivo) { await enlazar(m, 'cobro_id', porFra, { regla: 'factura', ...extra }); return null; }
      const cand = [...new Map([...porFra, ...porMat, ...porNombre].map(r => [r.id, r])).values()];
      const exactos = cand.filter(r => Number(r.importe_cent) === objetivo);
      if (exactos.length === 1) { await enlazar(m, 'cobro_id', exactos, { regla: porMat.includes(exactos[0]) ? 'matricula' : porFra.includes(exactos[0]) ? 'factura' : 'cliente', ...extra }); return null; }
      const combo = cand.length ? sumaExacta(cand, objetivo) : [];
      if (combo.length) { await enlazar(m, 'cobro_id', combo, { regla: 'suma', ...extra }); return null; }
      return cand;
    };
    const libres = cobros.filter(r => !usadosC.has(r.id) && !r.pagado);
    const cand = await intentarC(libres, false);
    if (cand === null) continue;
    if ((await intentarC(cobros.filter(r => !usadosC.has(r.id) && r.pagado), true)) === null) continue;
    // sin pistas: mismo importe en un solo cobro de los últimos 4 meses → solo sugerencia
    const mismo = libres.filter(r => Number(r.importe_cent) === objetivo && (r.emision || '') >= sumar(m.fecha, -120));
    const sug = cand.length ? cand : mismo;
    if (sug.length) { await marcar(m, 'sugerido', { sugerencia: { cobros: sug.slice(0, 12).map(r => r.id), motivo: cand.length ? 'El importe no cuadra con los recibos de ese cliente' : 'Mismo importe que un recibo pendiente' } }); continue; }
    await marcar(m, 'pendiente');
  }
  return res;
}

export const diaDe = diaTxt;
