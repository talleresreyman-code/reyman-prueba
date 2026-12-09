// Campos de las fichas (25/11/2026, migración 099). Definición en tenants.config.campos.<entidad> = [{ k, t, tipo, opciones, obligatorio, oficina }]
//   tipo: texto | numero | fecha | sino | lista (con opciones); oficina = solo lo ven oficina y administración (no los mecánicos).
// Valores en la columna `campos` de clientes, vehiculos, proveedores y materiales. Crean campos administración y oficina.
import { one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';

export const ENTIDADES = { cliente: 'clientes', vehiculo: 'vehiculos', proveedor: 'proveedores', material: 'materiales' };
const TIPOS = ['texto', 'numero', 'fecha', 'sino', 'lista'];
const puedeDefinir = p => tiene(p, 'admin.taller') || tiene(p, 'taller.recepcion');
const puedeRellenar = (p, ent) => ent === 'proveedor' ? tiene(p, 'compras.gestionar') : ent === 'material' ? tiene(p, 'materiales.gestionar')
  : ['taller.recepcion', 'citas.gestionar', 'materiales.gestionar', 'facturacion.borradores'].some(k => tiene(p, k));
const verOficina = p => tiene(p, 'taller.ver_clientes');
const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 30);

export function camposDe(tenant, ent, permisos) {
  const l = ((((tenant.config || {}).campos) || {})[ent]) || [];
  return l.filter(c => !c.oficina || !permisos || verOficina(permisos));
}

// Limpia y valida la definición que manda la pantalla
export function limpiarDefinicion(lista) {
  const out = [], vistas = new Set();
  for (const c of (Array.isArray(lista) ? lista : []).slice(0, 40)) {
    const t = String(c.t || '').trim().slice(0, 60);
    if (!t) continue;
    let k = slug(c.k || t); if (!k) continue;
    while (vistas.has(k)) k = (k + '_2').slice(0, 30);
    vistas.add(k);
    const tipo = TIPOS.includes(c.tipo) ? c.tipo : 'texto';
    const opciones = tipo === 'lista' ? (Array.isArray(c.opciones) ? c.opciones : String(c.opciones || '').split(/[\n,]/)).map(x => String(x).trim().slice(0, 60)).filter(Boolean).slice(0, 30) : [];
    if (tipo === 'lista' && !opciones.length) throw Object.assign(new Error('El campo «' + t + '» es una lista: pon sus opciones separadas por comas'), { code: 400 });
    out.push({ k, t, tipo, ...(opciones.length ? { opciones } : {}), obligatorio: !!c.obligatorio, oficina: !!c.oficina });
  }
  return out;
}

// Comprueba y convierte los valores (solo de los campos definidos)
export function limpiarValores(defs, valores, anteriores = {}) {
  const v = { ...anteriores }, errores = [];
  for (const c of defs) {
    if (!(c.k in (valores || {}))) continue;
    let x = valores[c.k];
    if (x === '' || x == null) { delete v[c.k]; continue; }
    if (c.tipo === 'numero') { const n = Number(String(x).replace(/\./g, '').replace(',', '.')); if (!Number.isFinite(n)) { errores.push(c.t + ': tiene que ser un número'); continue; } x = n; }
    else if (c.tipo === 'fecha') { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x))) { errores.push(c.t + ': fecha no válida'); continue; } x = String(x); }
    else if (c.tipo === 'sino') x = x === true || x === 'true' || x === 'si' || x === '1';
    else if (c.tipo === 'lista') { if (!(c.opciones || []).includes(String(x))) { errores.push(c.t + ': elige una de las opciones'); continue; } x = String(x); }
    else x = String(x).trim().slice(0, 500);
    v[c.k] = x;
  }
  for (const c of defs) if (c.obligatorio && (v[c.k] === undefined || v[c.k] === '')) errores.push(c.t + ': es obligatorio');
  return { valores: v, errores };
}

export function registrarCamposFichas(app) {
  const pre = { preHandler: requiere() };
  app.get('/api/campos-fichas', pre, async req => ({ ok: true, puedeDefinir: puedeDefinir(req.user.permisos),
    campos: Object.fromEntries(Object.keys(ENTIDADES).map(e => [e, camposDe(req.tenant, e, req.user.permisos)])) }));
  app.put('/api/campos-fichas/:ent', pre, async (req, reply) => {
    const ent = req.params.ent;
    if (!ENTIDADES[ent]) return reply.code(404).send({ ok: false, error: 'No existe esa ficha' });
    if (!puedeDefinir(req.user.permisos)) return reply.code(403).send({ ok: false, error: 'Solo administración y oficina crean campos' });
    let lista;
    try { lista = limpiarDefinicion((req.body || {}).campos); } catch (e) { return reply.code(e.code || 400).send({ ok: false, error: e.message }); }
    const r = await one('SELECT config FROM tenants WHERE id=$1', [req.tenant.id]);
    const cfg = r.config || {};
    cfg.campos = Object.assign({}, cfg.campos, { [ent]: lista });
    await q('UPDATE tenants SET config=$2 WHERE id=$1', [req.tenant.id, cfg]);
    req.tenant.config = cfg;
    await auditar(req.tenant.id, req.user.id, 'campos_fichas', { ficha: ent, campos: lista.map(c => c.t) });
    return { ok: true, campos: lista };
  });
  app.get('/api/campos-fichas/:ent/:id(^\\d+$)', pre, async (req, reply) => {
    const tabla = ENTIDADES[req.params.ent];
    if (!tabla) return reply.code(404).send({ ok: false, error: 'No existe esa ficha' });
    const r = await one(`SELECT campos FROM ${tabla} WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, Number(req.params.id)]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    const defs = camposDe(req.tenant, req.params.ent, req.user.permisos), vis = new Set(defs.map(c => c.k));
    return { ok: true, campos: defs, valores: Object.fromEntries(Object.entries(r.campos || {}).filter(([k]) => vis.has(k))), puede: puedeRellenar(req.user.permisos, req.params.ent) };
  });
  app.put('/api/campos-fichas/:ent/:id(^\\d+$)', pre, async (req, reply) => {
    const ent = req.params.ent, tabla = ENTIDADES[ent];
    if (!tabla) return reply.code(404).send({ ok: false, error: 'No existe esa ficha' });
    if (!puedeRellenar(req.user.permisos, ent)) return reply.code(403).send({ ok: false, error: 'No tienes permiso para cambiar esta ficha' });
    const r = await one(`SELECT campos FROM ${tabla} WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, Number(req.params.id)]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    const { valores, errores } = limpiarValores(camposDe(req.tenant, ent, req.user.permisos), (req.body || {}).valores || {}, r.campos || {});
    if (errores.length) return reply.code(400).send({ ok: false, error: errores.join(' · ') });
    await q(`UPDATE ${tabla} SET campos=$3 WHERE tenant_id=$1 AND id=$2`, [req.tenant.id, Number(req.params.id), JSON.stringify(valores)]);
    await auditar(req.tenant.id, req.user.id, 'campos_ficha_valores', { ficha: ent, id: Number(req.params.id), campos: Object.keys((req.body || {}).valores || {}) });
    return { ok: true, valores };
  });
}
