// Economía del taller: ventas, margen de recambios, mano de obra frente al coste de personal, clientes, proveedores,
// presupuestos y (con aviso) cobros y pagos pendientes. Datos de GemiCar (economia_*.csv, OFICINA2 → n8n → datasets).
// Solo dirección: permiso economia.ver y, además, solo los usuarios de tenants.config.economia.usuarios.
// La primera persona con permiso que la abre queda como única con acceso (luego puede añadir a otros en Ajustes).
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { dataset } from '../taller/routes.js';
import { pool } from '../../db.js';
import { familiasDe, familiaDe } from '../catalogo/routes.js';
import { asciiUp } from '../materiales/gt.js';

const cfgDe = tenant => Object.assign({ usuarios: [], cobrosFiables: false }, ((tenant && tenant.config) || {}).economia || {});
const puedeVer = (tenant, u) => {
  if (!u || (u.config || {}).prueba || !tiene(u.permisos, 'economia.ver')) return false;
  const us = cfgDe(tenant).usuarios;
  return !us.length || us.map(Number).includes(Number(u.id));
};
export const modulo = { id: 'economia', titulo: 'Economía', corto: 'Economía', icono: 'money', orden: 28, menu: true, permisos: ['economia.ver'], visible: puedeVer };

const n = v => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return Number.isFinite(x) ? x : 0; };
const r2 = v => Math.round(v * 100) / 100;
const pct = (a, b) => b ? Math.round(a / b * 1000) / 10 : null;
const MES = /^\d{4}-\d\d$/;
const mesMas = (mes, k) => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + k, 15)).toISOString().slice(0, 7); };
const hoyMes = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' }).slice(0, 7);
const hoyDia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Madrid' });

async function filas(tenantId, clave) { const d = await dataset(tenantId, clave); return { f: (d && d.filas) || [], en: d ? d.recibido_en : null }; }

// Coste de personal del mes, por persona
export async function personalMes(tenantId, mes) {
  const ps = await all('SELECT * FROM economia_personal WHERE tenant_id=$1 ORDER BY tipo, nombre', [tenantId]);
  return ps.map(p => ({ id: Number(p.id), nombre: p.nombre, tipo: p.tipo, coste: Number(p.coste_mes) || 0, user_id: p.user_id, desde: p.desde, hasta: p.hasta, nota: p.nota,
    cuenta: (!p.desde || p.desde <= mes) && (!p.hasta || p.hasta >= mes) }));
}

// Horas fichadas en OT por usuario en el mes (para el coste por hora real)
export async function fichadasMes(tenantId, mes) {
  const desde = mes + '-01', hasta = mesMas(mes, 1) + '-01';
  const rs = await all(`SELECT user_id, sum(EXTRACT(EPOCH FROM (coalesce(fin, now()) - inicio)) / 3600)::float AS h FROM fichajes
    WHERE tenant_id=$1 AND NOT anulado AND ot_id <> 'NP' AND inicio >= ($2::date AT TIME ZONE 'Europe/Madrid') AND inicio < ($3::date AT TIME ZONE 'Europe/Madrid') GROUP BY user_id`, [tenantId, desde, hasta]);
  return Object.fromEntries(rs.map(r => [r.user_id, r.h]));
}

export async function resumenEconomia(tenant, mesPedido) {
  const t = tenant.id;
  const [V, F, C, P, CO, PR] = await Promise.all(['economia_ventas', 'economia_facturas', 'economia_cobros', 'economia_pagos', 'economia_compras', 'economia_presupuestos'].map(k => filas(t, k)));
  const cfg = cfgDe(tenant);
  // Meses con datos
  const porMes = {};
  const M = mes => (porMes[mes] = porMes[mes] || { mes, albaranes: new Set(), ventas: 0, mo: 0, horas: 0, recambio: 0, conCoste: 0, coste: 0, sinCoste: 0, facturas: 0, baseFact: 0, presu: 0, presuAlb: 0, basePresu: 0, compras: 0 });
  for (const r of V.f) {
    if (!MES.test(r.Mes || '')) continue;
    const m = M(r.Mes); m.albaranes.add(r.IdAlbaran); const b = n(r.Base);
    m.ventas += b;
    if (String(r.EsMO) === '1') { m.mo += b; m.horas += n(r.Unidades); }
    else { m.recambio += b; m.conCoste += n(r.BaseConCoste); m.coste += n(r.Coste); m.sinCoste += n(r.LineasSinCoste); }
  }
  for (const r of F.f) { if (!MES.test(r.Mes || '')) continue; const m = M(r.Mes); m.facturas++; m.baseFact += n(r.Base); }
  for (const r of PR.f) { if (!MES.test(r.Mes || '')) continue; const m = M(r.Mes); m.presu++; m.basePresu += n(r.Base); if (String(r.ConAlbaran) === '1') m.presuAlb++; }
  for (const r of CO.f) { if (!MES.test(r.Mes || '')) continue; M(r.Mes).compras += n(r.Base); }
  const lista = Object.values(porMes).sort((a, b) => a.mes.localeCompare(b.mes)).map(m => {
    const margenPct = pct(m.conCoste - m.coste, m.conCoste);
    return { mes: m.mes, albaranes: m.albaranes.size, ventas: r2(m.ventas), mo: r2(m.mo), horas: r2(m.horas), recambio: r2(m.recambio),
      margenPct, margenRec: margenPct == null ? 0 : r2(m.recambio * margenPct / 100), coberturaCoste: pct(m.conCoste, m.recambio),
      precioHora: m.horas ? r2(m.mo / m.horas) : null, facturas: m.facturas, baseFact: r2(m.baseFact),
      presupuestos: m.presu, presuAlbaran: m.presuAlb, aceptacion: pct(m.presuAlb, m.presu), compras: r2(m.compras) };
  });
  // por defecto, el último mes cerrado (el mes en curso está a medias y las comparaciones engañan)
  const cerrado = mesMas(hoyMes(), -1);
  const mes = MES.test(mesPedido || '') ? mesPedido : (lista.some(x => x.mes === cerrado) ? cerrado : (lista.length ? lista[lista.length - 1].mes : hoyMes()));
  const vacio = { mes, albaranes: 0, ventas: 0, mo: 0, horas: 0, recambio: 0, margenPct: null, margenRec: 0, coberturaCoste: null, precioHora: null, facturas: 0, baseFact: 0, presupuestos: 0, presuAlbaran: 0, aceptacion: null, compras: 0 };
  const de = k => lista.find(x => x.mes === k) || Object.assign({}, vacio, { mes: k });
  const act = de(mes), ant = de(mesMas(mes, -1)), anio = de(mesMas(mes, -12));
  // Año en curso frente al anterior, hasta el mismo mes
  const y = mes.slice(0, 4), mm = mes.slice(5);
  const acum = yy => lista.filter(x => x.mes.slice(0, 4) === yy && x.mes.slice(5) <= mm).reduce((s, x) => ({ ventas: s.ventas + x.ventas, mo: s.mo + x.mo, horas: s.horas + x.horas, margenRec: s.margenRec + x.margenRec }), { ventas: 0, mo: 0, horas: 0, margenRec: 0 });
  const ytd = acum(y), ytdAnt = acum(String(Number(y) - 1));

  // Personal y punto de equilibrio
  const pers = await personalMes(t, mes);
  const fich = await fichadasMes(t, mes);
  const cuentan = pers.filter(p => p.cuenta);
  const costeMec = cuentan.filter(p => p.tipo === 'mecanico').reduce((s, p) => s + p.coste, 0);
  const costeTotal = cuentan.reduce((s, p) => s + p.coste, 0);
  const personal = {
    lista: pers.map(p => Object.assign({}, p, { fichadas: p.user_id ? r2(fich[p.user_id] || 0) : null, costeHoraFichada: p.user_id && fich[p.user_id] ? r2(p.coste / fich[p.user_id]) : null })),
    costeMecanicos: r2(costeMec), costeOficina: r2(cuentan.filter(p => p.tipo !== 'mecanico').reduce((s, p) => s + p.coste, 0)), costeTotal: r2(costeTotal),
    costeHoraVendida: act.horas ? r2(costeMec / act.horas) : null, costeTotalHoraVendida: act.horas ? r2(costeTotal / act.horas) : null,
    coberturaMO: pct(act.mo, costeTotal), coberturaMOMec: pct(act.mo, costeMec),
    // contribución: mano de obra + margen de recambios − personal (antes de alquiler y demás gastos)
    contribucion: r2(act.mo + act.margenRec - costeTotal),
    horasEquilibrio: act.precioHora ? Math.ceil(Math.max(0, costeTotal - act.margenRec) / act.precioHora) : null
  };

  // Clientes (facturación) y proveedores (compras): mes y últimos 12 meses
  const desde12 = mesMas(mes, -11);
  const agrupar = (rs, clave, nombre, campo, filtro) => {
    const g = {};
    for (const r of rs) { if (!filtro(r)) continue; const k = String(r[clave] || r[nombre] || '?'); const o = g[k] = g[k] || { cod: r[clave] || '', nombre: r[nombre] || '', importe: 0, n: 0 }; o.importe += n(r[campo]); o.n++; if (!o.nombre && r[nombre]) o.nombre = r[nombre]; }
    return Object.values(g).map(o => Object.assign(o, { importe: r2(o.importe) })).sort((a, b) => b.importe - a.importe);
  };
  const en12 = r => r.Mes >= desde12 && r.Mes <= mes;
  const clientes12 = agrupar(F.f, 'CodigoCliente', 'Cliente', 'Base', en12);
  const total12 = clientes12.reduce((s, c) => s + c.importe, 0);
  const clientes = { mes: agrupar(F.f, 'CodigoCliente', 'Cliente', 'Base', r => r.Mes === mes).slice(0, 10), doce: clientes12.slice(0, 15), total12: r2(total12),
    top10Pct: pct(clientes12.slice(0, 10).reduce((s, c) => s + c.importe, 0), total12), nClientes12: clientes12.length };
  const proveedores = { mes: agrupar(CO.f, 'Proveedor', 'Proveedor', 'Base', r => r.Mes === mes).slice(0, 12), doce: agrupar(CO.f, 'Proveedor', 'Proveedor', 'Base', en12).slice(0, 15) };

  // Cobros y pagos pendientes (con aviso mientras GemiCar no esté al día)
  const hoy = hoyDia();
  const dias = f => f ? Math.round((Date.parse(hoy) - Date.parse(String(f).slice(0, 10))) / 864e5) : 9999;
  const tramos = rs => { const o = { 'No vencido': 0, '0-30 días': 0, '31-60 días': 0, '61-90 días': 0, 'Más de 90': 0 };
    for (const r of rs) { const d = dias(r.FechaVencimiento), k = d < 0 ? 'No vencido' : d <= 30 ? '0-30 días' : d <= 60 ? '31-60 días' : d <= 90 ? '61-90 días' : 'Más de 90'; o[k] = r2(o[k] + n(r.Importe)); } return o; };
  const cobros = { fiable: !!cfg.cobrosFiables, total: r2(C.f.reduce((s, r) => s + n(r.Importe), 0)), n: C.f.length, tramos: tramos(C.f),
    lista: C.f.map(r => ({ cliente: r.Cliente, cod: r.CodigoCliente, factura: (r.Serie ? r.Serie + '-' : '') + r.NumFactura, vence: r.FechaVencimiento, importe: n(r.Importe), forma: r.FormaPago, dias: dias(r.FechaVencimiento) })).sort((a, b) => b.dias - a.dias).slice(0, 200) };
  const pagos = { fiable: !!cfg.cobrosFiables, total: r2(P.f.reduce((s, r) => s + n(r.Importe), 0)), n: P.f.length, tramos: tramos(P.f),
    lista: P.f.map(r => ({ proveedor: r.Proveedor, factura: r.NumFactura, vence: r.FechaVencimiento, importe: n(r.Importe), dias: dias(r.FechaVencimiento) })).sort((a, b) => b.dias - a.dias).slice(0, 200) };

  return { ok: true, actualizado: V.en, hayDatos: lista.length > 0, mes, enCurso: hoyMes(), meses: lista, actual: act, anterior: ant, anioAnterior: anio,
    ytd: { anio: y, ventas: r2(ytd.ventas), mo: r2(ytd.mo), horas: r2(ytd.horas), margenRec: r2(ytd.margenRec) }, ytdAnterior: { ventas: r2(ytdAnt.ventas), mo: r2(ytdAnt.mo), horas: r2(ytdAnt.horas), margenRec: r2(ytdAnt.margenRec) },
    personal, clientes, proveedores, cobros, pagos, config: { cobrosFiables: !!cfg.cobrosFiables, usuarios: cfg.usuarios } };
}

export function registrar(app) {
  // Solo quien tiene permiso y está en la lista; si la lista está vacía, el primero que entra la ocupa
  async function acceso(req, reply) {
    const u = req.user, c = cfgDe(req.tenant);
    if ((u.config || {}).prueba || !tiene(u.permisos, 'economia.ver')) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    if (!c.usuarios.length) {
      await q(`UPDATE tenants SET config = jsonb_set(config, '{economia}', $1::jsonb) WHERE id=$2`, [JSON.stringify(Object.assign({}, c, { usuarios: [u.id] })), req.tenant.id]);
      limpiarCacheTenants();
      await auditar(req.tenant.id, u.id, 'economia_acceso', { usuarios: [u.nombre], motivo: 'primer acceso' });
      req.tenant.config = Object.assign({}, req.tenant.config, { economia: Object.assign({}, c, { usuarios: [u.id] }) });
    } else if (!c.usuarios.map(Number).includes(Number(u.id))) return reply.code(403).send({ ok: false, error: 'La economía del taller solo la ve dirección' });
  }
  const pre = [requiere('economia.ver'), acceso];

  app.get('/api/economia', { preHandler: pre }, async req => resumenEconomia(req.tenant, String(req.query.mes || '')));
  app.get('/api/economia/analisis', { preHandler: pre }, async req => analisisEconomia(req.tenant, String(req.query.mes || ''), String(req.query.periodo || '12m')));

  // Ajustes: personal (coste mensual), quién tiene acceso y si cobros/pagos de GemiCar ya son fiables
  app.get('/api/economia/ajustes', { preHandler: pre }, async req => {
    const c = cfgDe(req.tenant);
    const us = await all(`SELECT u.id, u.nombre, r.permisos FROM users u JOIN roles r ON r.id=u.role_id WHERE u.tenant_id=$1 AND u.activo ORDER BY u.nombre`, [req.tenant.id]);
    const personal = await all('SELECT id, nombre, tipo, coste_mes::float AS coste, user_id, desde, hasta, nota FROM economia_personal WHERE tenant_id=$1 ORDER BY tipo, nombre', [req.tenant.id]);
    return { ok: true, personal: personal.map(p => Object.assign(p, { id: Number(p.id) })), usuarios: us.map(u => ({ id: u.id, nombre: u.nombre, puede: tiene(u.permisos, 'economia.ver'), acceso: c.usuarios.map(Number).includes(u.id) })), cobrosFiables: !!c.cobrosFiables };
  });
  app.post('/api/economia/personal', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {};
    const nombre = String(b.nombre || '').trim().slice(0, 80);
    if (!nombre) return reply.code(400).send({ ok: false, error: 'Pon el nombre' });
    const tipo = ['mecanico', 'oficina', 'otro'].includes(b.tipo) ? b.tipo : 'mecanico';
    const coste = Math.max(0, n(b.coste));
    const desde = MES.test(b.desde || '') ? b.desde : '2000-01', hasta = MES.test(b.hasta || '') ? b.hasta : null;
    const uid = b.user_id ? Number(b.user_id) : null;
    if (uid && !(await one('SELECT 1 FROM users WHERE id=$1 AND tenant_id=$2', [uid, req.tenant.id]))) return reply.code(400).send({ ok: false, error: 'Usuario no válido' });
    let id = Number(b.id) || 0;
    if (id) {
      const r = await one(`UPDATE economia_personal SET nombre=$1, tipo=$2, coste_mes=$3, user_id=$4, desde=$5, hasta=$6, nota=$7, updated_at=now() WHERE id=$8 AND tenant_id=$9 RETURNING id`, [nombre, tipo, coste, uid, desde, hasta, String(b.nota || '').slice(0, 200), id, req.tenant.id]);
      if (!r) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    } else id = Number((await one(`INSERT INTO economia_personal(tenant_id,nombre,tipo,coste_mes,user_id,desde,hasta,nota) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [req.tenant.id, nombre, tipo, coste, uid, desde, hasta, String(b.nota || '').slice(0, 200)])).id);
    await auditar(req.tenant.id, req.user.id, 'economia_personal', { id, nombre, tipo }); // sin importes en el historial
    return { ok: true, id };
  });
  app.delete('/api/economia/personal/:id', { preHandler: pre }, async (req, reply) => {
    const r = await one('DELETE FROM economia_personal WHERE id=$1 AND tenant_id=$2 RETURNING nombre', [req.params.id, req.tenant.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No encontrado' });
    await auditar(req.tenant.id, req.user.id, 'economia_personal_quitado', { nombre: r.nombre });
    return { ok: true };
  });
  app.post('/api/economia/config', { preHandler: pre }, async (req, reply) => {
    const b = req.body || {}, c = cfgDe(req.tenant);
    const nueva = Object.assign({}, c);
    if (typeof b.cobrosFiables === 'boolean') nueva.cobrosFiables = b.cobrosFiables;
    if (Array.isArray(b.usuarios)) {
      const ids = b.usuarios.map(Number).filter(Boolean);
      if (!ids.includes(Number(req.user.id))) return reply.code(400).send({ ok: false, error: 'No puedes quitarte el acceso a ti mismo' });
      const validos = (await all('SELECT id FROM users WHERE tenant_id=$1 AND id = ANY($2::int[])', [req.tenant.id, ids])).map(r => r.id);
      nueva.usuarios = validos;
    }
    await q(`UPDATE tenants SET config = jsonb_set(config, '{economia}', $1::jsonb) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'economia_config', { cobrosFiables: nueva.cobrosFiables, usuarios: nueva.usuarios });
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Rentabilidad por OT, descuentos de mano de obra y presupuestos perdidos.
// Datos: ots_rentabilidad.csv (líneas de albarán con precio, descuento y coste) y presupuestos_resultado.csv
// (líneas de presupuesto y si se hicieron), los dos de economia.ps1 (13 meses). Periodo: un mes o los 12 meses hasta él.
const POLITICA_DTO_MO = 10; // descuento de mano de obra permitido (%)
const DIAS_PENDIENTE = 30;  // un presupuesto más reciente aún puede aceptarse
const CATS_PRESU = [['Frenos', /FRENO|PASTILL|DISCO/], ['Distribución', /DISTRIB/], ['Neumáticos', /NEUMAT|CUBIERTA/], ['Suspensión', /AMORTIG|SUSPENS|BIELETA|ROTULA|SILENT|BRAZO|COPELA/],
  ['Embrague', /EMBRAG|VOLANTE/], ['Aceite y filtros', /ACEITE|FILTRO/], ['Batería', /BATER/], ['Escobillas', /ESCOBILL/], ['Climatización', /GAS |CLIMA|COMPRESOR|A\/A|R134|R1234/],
  ['Refrigeración', /REFRIG|BOMBA DE AGUA|TERMOST|RADIADOR|ANTICONG/], ['Mano de obra', /^M\.?O\b|MANO DE OBRA/]];
const catPresu = d => { const s = String(d || '').toUpperCase(); for (const [k, re] of CATS_PRESU) if (re.test(s)) return k; return 'Otros'; };

export async function analisisEconomia(tenant, mesPedido, periodo) {
  const t = tenant.id;
  const [R, PR, F] = await Promise.all(['ots_rentabilidad', 'presupuestos_resultado', 'economia_facturas'].map(k => filas(t, k)));
  const meses = [...new Set(R.f.map(r => r.Mes).filter(m => MES.test(m || '')))].sort();
  const mes = MES.test(mesPedido || '') ? mesPedido : (meses.includes(mesMas(hoyMes(), -1)) ? mesMas(hoyMes(), -1) : (meses[meses.length - 1] || hoyMes()));
  const doce = periodo !== 'mes';
  const desde = doce ? mesMas(mes, -11) : mes;
  const enP = m => m >= desde && m <= mes;
  const nombres = {}; for (const r of F.f) if (r.CodigoCliente && r.Cliente) nombres[r.CodigoCliente] = r.Cliente;
  const cli = c => nombres[c] || (c ? 'Cliente ' + c : '');
  const sits = ((tenant.config || {}).taller || {}).situaciones || {};
  const fC = f => String(f || '').slice(0, 10);

  // ---- Rentabilidad por OT ----
  const ots = {}, bajoCoste = [];
  let sinCoste = 0, lineas = 0;
  const mo = { horas: 0, base: 0, bruto: 0, exceso: 0, regalado: 0, horasRegaladas: 0, tarifas: {} };
  const dtoLineas = [], porTramo = {}, porCli = {};
  for (const r of R.f) {
    if (!enP(r.Mes || '')) continue;
    lineas++;
    const k = r.idOT || 'A' + r.IdAlbaran;
    const o = ots[k] = ots[k] || { ot: r.NumOT || ('Alb. ' + r.NumAlbaran), idOT: r.idOT, fecha: r.Fecha, matricula: r.Matricula, marca: r.Marca, cod: r.CodigoCliente, venta: 0, mo: 0, horas: 0, rec: 0, recConCoste: 0, coste: 0, sinCoste: 0, dtoMO: 0, excesoMO: 0 };
    if ((r.Fecha || '') > (o.fecha || '')) o.fecha = r.Fecha;
    const b = n(r.Base), u = n(r.Unidades), pr = n(r.Precio), d = n(r.Descuento);
    o.venta += b;
    if (String(r.EsMO) === '1') {
      o.mo += b; o.horas += u;
      const bruto = u * pr;
      mo.horas += u; mo.base += b; mo.bruto += bruto;
      if (pr > 0) { const tk = r2(pr).toFixed(2); mo.tarifas[tk] = (mo.tarifas[tk] || 0) + u; }
      if (d > 0) o.dtoMO += bruto - b;
      if (d >= 100) { mo.regalado += bruto; mo.horasRegaladas += u; }
      else if (d > POLITICA_DTO_MO && u > 0) {
        const ex = bruto * (d - POLITICA_DTO_MO) / 100;
        o.excesoMO += ex; mo.exceso += ex;
        const tr = d.toLocaleString('es-ES') + ' %'; const x = porTramo[tr] = porTramo[tr] || { tramo: tr, dto: d, lineas: 0, horas: 0, exceso: 0 }; x.lineas++; x.horas += u; x.exceso += ex;
        const c = porCli[r.CodigoCliente || '?'] = porCli[r.CodigoCliente || '?'] || { cod: r.CodigoCliente, nombre: cli(r.CodigoCliente), lineas: 0, horas: 0, exceso: 0, dtos: {} }; c.lineas++; c.horas += u; c.exceso += ex; c.dtos[d] = (c.dtos[d] || 0) + 1;
        dtoLineas.push({ fecha: fC(r.Fecha), ot: o.ot, matricula: r.Matricula, marca: r.Marca, cliente: cli(r.CodigoCliente), desc: r.Descripcion, horas: r2(u), precio: r2(pr), dto: d, exceso: r2(ex) });
      }
    } else {
      o.rec += b;
      if (r.Coste === '' || r.Coste == null) { if (b) { o.sinCoste++; sinCoste++; } }
      else {
        const c = n(r.Coste); o.recConCoste += b; o.coste += c;
        if (c > b + 0.5) bajoCoste.push({ fecha: fC(r.Fecha), ot: o.ot, matricula: r.Matricula, codigo: r.Codigo, desc: r.Descripcion, uds: r2(u), venta: r2(b), coste: r2(c), perdida: r2(c - b) });
      }
    }
  }
  const lista = Object.values(ots).filter(o => Math.abs(o.venta) > 0.5).map(o => {
    const margenRec = o.recConCoste - o.coste, contrib = o.mo + margenRec;
    return { ot: o.ot, idOT: o.idOT, fecha: fC(o.fecha), matricula: o.matricula, marca: o.marca, cliente: cli(o.cod), venta: r2(o.venta), mo: r2(o.mo), horas: r2(o.horas),
      precioHora: o.horas > 0 ? r2(o.mo / o.horas) : null, rec: r2(o.rec), margenRecPct: o.recConCoste > 0 ? pct(margenRec, o.recConCoste) : null,
      contribucion: r2(contrib), contribucionPct: pct(contrib, o.venta), dtoMO: r2(o.dtoMO), excesoMO: r2(o.excesoMO), sinCoste: o.sinCoste };
  });
  const tot = lista.reduce((s, o) => ({ venta: s.venta + o.venta, mo: s.mo + o.mo, horas: s.horas + o.horas, contrib: s.contrib + o.contribucion, rec: s.rec + o.rec }), { venta: 0, mo: 0, horas: 0, contrib: 0, rec: 0 });
  const recCC = Object.values(ots).reduce((s, o) => s + o.recConCoste, 0), costeT = Object.values(ots).reduce((s, o) => s + o.coste, 0);
  const rentabilidad = {
    ots: lista.length, lineas, venta: r2(tot.venta), mo: r2(tot.mo), horas: r2(tot.horas), precioHora: tot.horas ? r2(tot.mo / tot.horas) : null, rec: r2(tot.rec),
    margenRecPct: pct(recCC - costeT, recCC), contribucion: r2(tot.contrib), contribucionPct: pct(tot.contrib, tot.venta), ticket: lista.length ? r2(tot.venta / lista.length) : 0,
    lineasSinCoste: sinCoste,
    lista: lista.sort((a, b) => b.venta - a.venta).slice(0, 400),
    peores: lista.filter(o => o.venta >= 60).sort((a, b) => a.contribucionPct - b.contribucionPct).slice(0, 15),
    bajoCoste: { n: bajoCoste.length, perdida: r2(bajoCoste.reduce((s, x) => s + x.perdida, 0)), lista: bajoCoste.sort((a, b) => b.perdida - a.perdida).slice(0, 40) }
  };

  // ---- Descuentos de mano de obra ----
  const tarifa = Object.entries(mo.tarifas).sort((a, b) => b[1] - a[1])[0];
  const descuentos = {
    politica: POLITICA_DTO_MO, horas: r2(mo.horas), base: r2(mo.base), bruto: r2(mo.bruto), precioHora: mo.horas ? r2(mo.base / mo.horas) : null, tarifa: tarifa ? Number(tarifa[0]) : null,
    descontado: r2(mo.bruto - mo.base), exceso: r2(mo.exceso), lineas: dtoLineas.length, regalado: r2(mo.regalado), horasRegaladas: r2(mo.horasRegaladas),
    tramos: Object.values(porTramo).map(x => Object.assign(x, { horas: r2(x.horas), exceso: r2(x.exceso) })).sort((a, b) => a.dto - b.dto),
    clientes: Object.values(porCli).map(c => ({ cod: c.cod, nombre: c.nombre, lineas: c.lineas, horas: r2(c.horas), exceso: r2(c.exceso), dto: Number(Object.entries(c.dtos).sort((a, b) => b[1] - a[1])[0][0]) })).sort((a, b) => b.exceso - a.exceso).slice(0, 12),
    lista: dtoLineas.sort((a, b) => b.exceso - a.exceso).slice(0, 150)
  };

  // ---- Presupuestos perdidos y aceptaciones parciales ----
  const hoy = hoyDia(), limite = new Date(Date.parse(hoy) - DIAS_PENDIENTE * 864e5).toISOString().slice(0, 10);
  const pres = {};
  for (const r of PR.f) {
    if (!enP(r.Mes || '')) continue;
    const p = pres[r.IdPresupuesto] = pres[r.IdPresupuesto] || { id: r.IdPresupuesto, num: r.NumPresupuesto, fecha: fC(r.Fecha), ot: r.NumOT, idOT: r.idOT, sit: r.SituacionOT, estadoOT: r.EstadoOT, cod: r.CodigoCliente,
      matricula: r.Matricula, marca: r.Marca, modelo: r.Modelo, km: n(r.KM), base: n(r.BasePresupuesto), con: String(r.ConAlbaran) === '1', lineas: [] };
    p.lineas.push({ desc: r.Descripcion, tipo: r.Tipo, base: n(r.BaseLinea), hecha: String(r.LineaHecha) === '1' });
  }
  const tramosP = [['Menos de 300 €', 0, 300], ['300 – 600 €', 300, 600], ['600 – 1.000 €', 600, 1000], ['1.000 – 2.000 €', 1000, 2000], ['Más de 2.000 €', 2000, Infinity]].map(([t, a, b]) => ({ tramo: t, a, b, n: 0, aceptados: 0, perdidos: 0, basePerdida: 0 }));
  const porMarca = {}, parciales = { lineas: 0, base: 0, cats: {}, lista: [] };
  const perdidos = []; let nAc = 0, nPe = 0, nPend = 0, baseAc = 0, basePe = 0;
  for (const p of Object.values(pres)) {
    if (p.base <= 0) continue;
    const pendiente = !p.con && (p.fecha > limite || p.estadoOT === '0');
    if (pendiente) { nPend++; continue; }
    const tr = tramosP.find(x => p.base >= x.a && p.base < x.b); tr.n++;
    const mk = (String(p.marca || '').trim().split(/\s+/)[0] || '—').toUpperCase();
    const m = porMarca[mk] = porMarca[mk] || { marca: mk, n: 0, aceptados: 0, basePerdida: 0 }; m.n++;
    if (p.con) {
      nAc++; baseAc += p.base; tr.aceptados++; m.aceptados++;
      for (const l of p.lineas) if (!l.hecha && l.base > 0) {
        const c = catPresu(l.desc); parciales.lineas++; parciales.base += l.base;
        const x = parciales.cats[c] = parciales.cats[c] || { cat: c, lineas: 0, base: 0 }; x.lineas++; x.base += l.base;
        parciales.lista.push({ fecha: p.fecha, num: p.num, ot: p.ot, matricula: p.matricula, vehiculo: [p.marca, p.modelo].filter(Boolean).join(' '), cliente: cli(p.cod), cat: c, desc: l.desc, base: r2(l.base) });
      }
    } else {
      nPe++; basePe += p.base; tr.perdidos++; tr.basePerdida += p.base; m.basePerdida += p.base;
      perdidos.push({ fecha: p.fecha, num: p.num, ot: p.ot, matricula: p.matricula, vehiculo: [p.marca, p.modelo].filter(Boolean).join(' '), km: p.km || null, cliente: cli(p.cod), base: r2(p.base),
        situacion: ((sits[p.sit] || [])[0]) || (p.sit ? 'Situación ' + p.sit : ''), trabajos: p.lineas.filter(l => l.base > 0).sort((a, b) => b.base - a.base).slice(0, 3).map(l => l.desc) });
    }
  }
  const presupuestos = {
    n: nAc + nPe, aceptados: nAc, perdidos: nPe, pendientes: nPend, aceptacion: pct(nAc, nAc + nPe), baseAceptada: r2(baseAc), basePerdida: r2(basePe), diasPendiente: DIAS_PENDIENTE,
    tramos: tramosP.map(x => ({ tramo: x.tramo, n: x.n, aceptacion: pct(x.aceptados, x.n), perdidos: x.perdidos, basePerdida: r2(x.basePerdida) })),
    marcas: Object.values(porMarca).filter(m => m.n >= (doce ? 10 : 3)).map(m => ({ marca: m.marca, n: m.n, aceptacion: pct(m.aceptados, m.n), basePerdida: r2(m.basePerdida) })).sort((a, b) => b.basePerdida - a.basePerdida).slice(0, 10),
    lista: perdidos.sort((a, b) => b.base - a.base).slice(0, 150),
    parciales: { lineas: parciales.lineas, base: r2(parciales.base), cats: Object.values(parciales.cats).map(x => Object.assign(x, { base: r2(x.base) })).sort((a, b) => b.base - a.base),
      lista: parciales.lista.sort((a, b) => b.base - a.base).slice(0, 100) }
  };

  // ---- Mano de obra por familia (catálogo de trabajos, 22/11/2026) ----
  // Cada línea de M.O. va a la familia de su código de GemiCar (MO001, MO003…); las del código genérico antiguo (MO00, MC…)
  // se reparten por la descripción con las palabras de cada familia. Lo que no se reconoce queda «sin familia».
  const fs = await familiasDe(pool, t).catch(() => []);
  const codsFam = new Set(fs.flatMap(f => f.codigos_gemicar || []));
  const pf = {}, porMesF = {}, sinFam = {};
  let reclas = 0, lineasMO = 0;
  for (const r of R.f) {
    if (String(r.EsMO) !== '1') continue;
    const m = r.Mes || '';
    if (!(m >= mesMas(mes, -11) && m <= mes)) continue;
    const cod = asciiUp(r.Codigo).replace(/\s/g, ''), f = familiaDe(fs, cod, r.Descripcion);
    const b = n(r.Base), u = n(r.Unidades);
    const pm = porMesF[m] = porMesF[m] || {}; const k = f ? f.id : 0;
    pm[k] = pm[k] || { base: 0, horas: 0 }; pm[k].base += b; pm[k].horas += u;
    if (!enP(m)) continue;
    lineasMO++;
    if (f && !codsFam.has(cod)) reclas++;
    const x = pf[k] = pf[k] || { lineas: 0, horas: 0, base: 0, bruto: 0 }; x.lineas++; x.horas += u; x.base += b; x.bruto += u * n(r.Precio);
    if (!f) { const d = String(r.Descripcion || '').trim().toUpperCase().slice(0, 60); const z = sinFam[d] = sinFam[d] || { desc: d, lineas: 0, base: 0 }; z.lineas++; z.base += b; }
  }
  const totMO = Object.values(pf).reduce((a, x) => a + x.base, 0);
  const famSal = f => f ? { id: f.id, nombre: f.nombre, icono: f.icono, codigoMO: f.codigo_mo } : { id: 0, nombre: 'Sin familia', icono: '❔', codigoMO: '' };
  const familias = {
    lineas: lineasMO, reclasificadas: reclas, base: r2(totMO),
    lista: Object.entries(pf).map(([k, x]) => Object.assign(famSal(fs.find(f => String(f.id) === k)), { lineas: x.lineas, horas: r2(x.horas), base: r2(x.base), precioHora: x.horas ? r2(x.base / x.horas) : null, dtoPct: x.bruto ? pct(x.bruto - x.base, x.bruto) : null, pct: pct(x.base, totMO) }))
      .sort((a, b) => b.base - a.base),
    meses: Object.keys(porMesF).sort().map(m => ({ mes: m, fam: Object.fromEntries(Object.entries(porMesF[m]).map(([k, v]) => [k, { base: r2(v.base), horas: r2(v.horas) }])) })),
    sinFamilia: Object.values(sinFam).sort((a, b) => b.base - a.base).slice(0, 25).map(z => Object.assign(z, { base: r2(z.base) }))
  };

  return { ok: true, hayDatos: R.f.length > 0, hayPresupuestos: PR.f.length > 0, actualizado: R.en, mes, periodo: doce ? '12m' : 'mes', desde, meses, rentabilidad, descuentos, presupuestos, familias };
}
