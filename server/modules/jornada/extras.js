// Horas extra: cálculo mensual (horas fichadas − jornada ordinaria de los días laborables), acumulado anual frente al tope,
// cierre del mes, informe para la gestoría (PDF y Excel, con envío por correo) y resumen mensual de cada trabajador.
import PDFDocument from 'pdfkit';
import { all, one, q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { notificar } from '../../push.js';
import { enviarCorreo } from '../../n8n.js';
import { diaLocal } from '../../horario.js';
import { configJornada, festivos } from './datos.js';
import { hhmm } from './calculo.js';

export const BASE_EXTRAS = { ordinaria: 480, coef: 1.3435, tope: 80, aviso: 70, resumen: 'horas', precios: {}, gestoria: { email: '', dia: 25, mes: 'actual', auto: false } };
export const configExtras = tenant => {
  const c = configJornada(tenant).extras || {};
  return Object.assign({}, BASE_EXTRAS, c, { precios: Object.assign({}, c.precios || {}), gestoria: Object.assign({}, BASE_EXTRAS.gestoria, c.gestoria || {}) });
};
const mesValido = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '');
const finDeMes = mes => { const [y, m] = mes.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const r2 = n => Math.round(n * 100) / 100;
const horasDec = min => (Math.round(min / 60 * 100) / 100).toFixed(2).replace('.', ',');
const euros = n => n == null ? '' : n.toFixed(2).replace('.', ',') + ' €';
const NOMBRE_MES = mes => new Date(mes + '-15T12:00:00Z').toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function diasDe(desde, hasta) {
  const out = []; const d = new Date(desde + 'T12:00:00Z'), f = new Date(hasta + 'T12:00:00Z');
  while (d <= f) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}

// deps: { informe, trabajadores }
export function crearExtras({ informe, trabajadores }) {
  // Cálculo de un mes (hasta hoy si es el mes en curso)
  async function calcularMes(tenant, mes, userIds = null) {
    const cfg = configExtras(tenant);
    const hoy = diaLocal(new Date());
    const desde = mes + '-01';
    let hasta = finDeMes(mes);
    const enCurso = hasta >= hoy && desde <= hoy;
    if (enCurso) hasta = hoy;
    const futuro = desde > hoy;
    let ts = await trabajadores(tenant.id);
    if (userIds) ts = ts.filter(t => userIds.includes(t.id));
    const fest = await festivos(tenant.id);
    const laborables = futuro ? 0 : diasDe(desde, hasta).filter(d => { const w = new Date(d + 'T12:00:00Z').getUTCDay(); return w >= 1 && w <= 5 && !fest.has(d); }).length;
    const inf = ts.length && !futuro ? await informe(tenant.id, ts.map(t => t.id), desde, hasta) : [];
    const porId = Object.fromEntries(inf.map(p => [p.id, p]));
    const cierres = Object.fromEntries((await all('SELECT * FROM jornada_extras_cierres WHERE tenant_id=$1 AND mes=$2', [tenant.id, mes])).map(c => [c.user_id, c]));
    const filas = ts.map(t => {
      const p = porId[t.id];
      const efectivas = p ? p.dias.reduce((a, d) => a + d.efectivas, 0) : 0;
      const ordinaria = laborables * cfg.ordinaria;
      const diferencia = efectivas - ordinaria;
      const extra = Math.max(0, diferencia);
      const precio = cfg.precios[t.id] != null && cfg.precios[t.id] !== '' ? Number(cfg.precios[t.id]) : null;
      const importe = precio != null ? r2(extra / 60 * precio) : null;
      const c = cierres[t.id];
      return { id: t.id, nombre: t.nombre, activo: t.activo, laborables, ordinaria, efectivas, diferencia, extra, precio, importe, coste: importe != null ? r2(importe * cfg.coef) : null,
        dias: p ? p.dias : [],
        cierre: c ? { extra: c.extra_min, efectivas: c.efectivas_min, ordinaria: c.ordinaria_min, laborables: c.laborables, hasta: String(c.hasta instanceof Date ? c.hasta.toISOString() : c.hasta).slice(0, 10), importe: c.importe == null ? null : Number(c.importe), coste: c.coste == null ? null : Number(c.coste), precio: c.precio == null ? null : Number(c.precio), cerrado_en: c.cerrado_en, enviado_en: c.enviado_en, enviado_a: c.enviado_a } : null };
    });
    return { mes, desde, hasta, enCurso, futuro, laborables, filas, cfg, festivos: fest };
  }

  // Acumulado del año hasta el mes (incluido): lo cerrado cuenta como se cerró; lo abierto, como se calcula ahora
  async function acumulado(tenant, mes) {
    const [y, m] = mes.split('-').map(Number);
    const tot = {};
    for (let i = 1; i <= m; i++) {
      const mm = y + '-' + String(i).padStart(2, '0');
      const r = await calcularMes(tenant, mm);
      for (const f of r.filas) tot[f.id] = (tot[f.id] || 0) + (f.cierre ? f.cierre.extra : f.extra);
    }
    return tot;
  }

  async function datosMes(tenant, mes) {
    const r = await calcularMes(tenant, mes);
    const acu = await acumulado(tenant, mes);
    for (const f of r.filas) {
      f.acumulado = acu[f.id] || 0;
      f.ajuste = f.cierre ? f.extra - f.cierre.extra : 0;
    }
    return r;
  }

  async function cerrar(tenant, mes, userId) {
    const r = await calcularMes(tenant, mes);
    for (const f of r.filas) {
      await q(`INSERT INTO jornada_extras_cierres(tenant_id,mes,user_id,hasta,laborables,ordinaria_min,efectivas_min,extra_min,precio,importe,coste,cerrado_por)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT (tenant_id,mes,user_id) DO NOTHING`,
        [tenant.id, mes, f.id, r.hasta, f.laborables, f.ordinaria, f.efectivas, f.extra, f.precio, f.importe, f.coste, userId]);
    }
    await auditar(tenant.id, userId, 'extras_cerrado', { mes });
    return datosMes(tenant, mes);
  }

  // ----- Documentos -----
  function pdfGestoria(tenant, d) {
    return new Promise(resolve => {
      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, info: { Title: 'Horas extraordinarias ' + d.mes, Author: tenant.nombre } });
      const tr = []; doc.on('data', b => tr.push(b)); doc.on('end', () => resolve(Buffer.concat(tr)));
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#1F2732').text('Horas extraordinarias · ' + NOMBRE_MES(d.mes));
      doc.font('Helvetica').fontSize(10).fillColor('#444').text(tenant.nombre + ' · periodo ' + d.desde.split('-').reverse().join('/') + ' a ' + d.hasta.split('-').reverse().join('/') + ' · jornada ordinaria ' + hhmm(d.cfg.ordinaria) + ' h por día laborable (' + d.laborables + ' días)');
      doc.moveDown(0.8);
      const cols = [['Trabajador', 170], ['Días lab.', 55], ['Ordinarias', 65], ['Trabajadas', 65], ['Extra (h)', 60], ['Extra (dec.)', 65], ['Acum. año', 60], ['Precio/h', 60], ['Importe bruto', 75], ['Coste empresa', 80]];
      const x0 = doc.x; let y = doc.y;
      const fila = (vals, b) => { let x = x0; doc.font(b ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#111'); vals.forEach((v, i) => { doc.text(String(v), x + 2, y + 4, { width: cols[i][1] - 4, align: i ? 'right' : 'left' }); x += cols[i][1]; }); y += 20; doc.moveTo(x0, y).lineTo(x, y).strokeColor('#ccc').stroke(); };
      fila(cols.map(c => c[0]), true);
      let tI = 0, tC = 0, tE = 0;
      for (const f of d.filas) {
        const v = f.cierre || f;
        tE += v.extra; tI += v.importe || 0; tC += v.coste || 0;
        fila([f.nombre, v.laborables, hhmm(v.ordinaria), hhmm(v.efectivas), hhmm(v.extra), horasDec(v.extra), hhmm(f.acumulado) + (f.acumulado >= d.cfg.tope * 60 ? ' !' : ''), euros(v.precio), euros(v.importe), euros(v.coste)]);
      }
      fila(['Total', '', '', '', hhmm(tE), horasDec(tE), '', '', euros(r2(tI)), euros(r2(tC))], true);
      doc.moveDown(2); doc.font('Helvetica').fontSize(8.5).fillColor('#555').text('Horas extra = horas efectivas registradas − jornada ordinaria de los días laborables del periodo. Tope legal: ' + d.cfg.tope + ' h al año (art. 35.2 ET). Coste empresa = importe bruto × ' + String(d.cfg.coef).replace('.', ',') + '. Datos del registro de jornada de la App Reyman.', x0, y + 14, { width: 700 });
      doc.end();
    });
  }
  function csvGestoria(d) {
    const c = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const out = [['Trabajador', 'Mes', 'Días laborables', 'Horas ordinarias', 'Horas trabajadas', 'Horas extra', 'Horas extra (decimal)', 'Acumulado año', 'Precio hora', 'Importe bruto', 'Coste empresa'].map(c).join(';')];
    for (const f of d.filas) { const v = f.cierre || f; out.push([f.nombre, d.mes, v.laborables, hhmm(v.ordinaria), hhmm(v.efectivas), hhmm(v.extra), horasDec(v.extra), hhmm(f.acumulado), v.precio == null ? '' : String(v.precio).replace('.', ','), v.importe == null ? '' : String(v.importe).replace('.', ','), v.coste == null ? '' : String(v.coste).replace('.', ',')].map(c).join(';')); }
    return '﻿' + out.join('\r\n');
  }
  // Resumen mensual del trabajador (para entregar con la nómina)
  function pdfTrabajador(tenant, d, f, conImporte) {
    return new Promise(resolve => {
      const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: 'Resumen de horas ' + d.mes + ' · ' + f.nombre, Author: tenant.nombre } });
      const tr = []; doc.on('data', b => tr.push(b)); doc.on('end', () => resolve(Buffer.concat(tr)));
      const hm = t => t ? new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }) : '';
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#1F2732').text('Resumen de horas · ' + NOMBRE_MES(d.mes));
      doc.font('Helvetica').fontSize(10.5).fillColor('#333').text(tenant.nombre + ' · Trabajador: ' + f.nombre);
      doc.moveDown(0.8);
      const cols = [['Día', 110], ['Entrada', 60], ['Salida', 60], ['Pausas', 55], ['Trabajadas', 70], ['Ordinarias', 70], ['Dif.', 60]];
      const x0 = doc.x; let y = doc.y;
      const fila = (vals, b) => { if (y > 770) { doc.addPage(); y = 40; } let x = x0; doc.font(b ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor('#111'); vals.forEach((v, i) => { doc.text(String(v), x + 2, y + 3, { width: cols[i][1] - 4, align: i ? 'right' : 'left' }); x += cols[i][1]; }); y += 17; doc.moveTo(x0, y).lineTo(x, y).strokeColor('#ddd').stroke(); };
      fila(cols.map(c => c[0]), true);
      for (const dd of f.dias) {
        const w = new Date(dd.dia + 'T12:00:00Z').getUTCDay();
        const ord = w >= 1 && w <= 5 && !d.festivos.has(dd.dia) ? d.cfg.ordinaria : 0;
        if (!dd.efectivas && !ord) continue;
        fila([new Date(dd.dia + 'T12:00:00Z').toLocaleDateString('es-ES', { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' }), hm(dd.entrada), hm(dd.salida), hhmm(dd.pausas), hhmm(dd.efectivas), hhmm(ord), hhmm(dd.efectivas - ord)]);
      }
      const v = f.cierre || f;
      y += 12; doc.font('Helvetica-Bold').fontSize(11).fillColor('#1F2732');
      const lineas = ['Días laborables: ' + v.laborables + ' · Jornada ordinaria: ' + hhmm(v.ordinaria) + ' h', 'Horas trabajadas: ' + hhmm(v.efectivas) + ' h', 'Horas extraordinarias del mes: ' + hhmm(v.extra) + ' h (' + horasDec(v.extra) + ')' + (conImporte && v.importe != null ? ' · importe bruto ' + euros(v.importe) : ''), 'Acumulado en el año: ' + hhmm(f.acumulado) + ' h de un máximo de ' + d.cfg.tope + ' h'];
      for (const l of lineas) { doc.text(l, x0, y); y += 17; }
      doc.font('Helvetica').fontSize(8.5).fillColor('#555').text('Según el registro de jornada (art. 34.9 ET). Horas extra = horas efectivas − jornada ordinaria (' + hhmm(d.cfg.ordinaria) + ' h por día laborable).', x0, y + 10, { width: 500 });
      y += 60; doc.fontSize(10).fillColor('#333').text('Recibí, el trabajador:', x0, y); doc.text('Por la empresa:', x0 + 280, y);
      doc.end();
    });
  }

  async function enviar(tenant, mes, userId) {
    const cfg = configExtras(tenant);
    const email = String(cfg.gestoria.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'Pon el correo de la gestoría' };
    let d = await datosMes(tenant, mes);
    if (d.filas.some(f => !f.cierre)) d = await cerrar(tenant, mes, userId);
    const pdf = await pdfGestoria(tenant, d), csv = csvGestoria(d);
    const total = d.filas.reduce((a, f) => a + (f.cierre || f).extra, 0);
    const r = await enviarCorreo(tenant, {
      para: email, asunto: 'Horas extraordinarias ' + NOMBRE_MES(mes) + ' · ' + tenant.nombre,
      texto: 'Buenos días:\n\nOs enviamos las horas extraordinarias de ' + NOMBRE_MES(mes) + ' para incluirlas en la nómina:\n\n' +
        d.filas.filter(f => (f.cierre || f).extra > 0).map(f => '· ' + f.nombre + ': ' + horasDec((f.cierre || f).extra) + ' h (acumulado del año ' + horasDec(f.acumulado) + ' h)').join('\n') +
        '\n\nTotal: ' + horasDec(total) + ' h. Va el detalle en PDF y en Excel.\n\nUn saludo,\n' + tenant.nombre,
      adjuntos: [{ nombre: 'horas-extra-' + mes + '.pdf', tipo: 'application/pdf', datos: pdf }, { nombre: 'horas-extra-' + mes + '.csv', tipo: 'text/csv', datos: Buffer.from(csv) }]
    });
    if (!r.ok) return r;
    await q('UPDATE jornada_extras_cierres SET enviado_en=now(), enviado_a=$1 WHERE tenant_id=$2 AND mes=$3', [email, tenant.id, mes]);
    await auditar(tenant.id, userId, 'extras_enviado', { mes, email });
    return { ok: true, email };
  }

  function registrar(app, { propio }) {
    const admin = { preHandler: requiere('jornada.config') };
    app.get('/api/jornada/extras', admin, async (req, reply) => {
      const mes = mesValido((req.query || {}).mes) ? req.query.mes : diaLocal(new Date()).slice(0, 7);
      const d = await datosMes(req.tenant, mes);
      return { ok: true, mes, desde: d.desde, hasta: d.hasta, enCurso: d.enCurso, laborables: d.laborables, config: d.cfg,
        filas: d.filas.map(f => Object.assign({}, f, { dias: undefined })) };
    });
    app.post('/api/jornada/extras/config', admin, async (req, reply) => {
      const b = req.body || {}, act = configExtras(req.tenant);
      const num = (v, min, max, def) => { const n = Number(String(v).replace(',', '.')); return isFinite(n) && n >= min && n <= max ? n : def; };
      const precios = {};
      for (const [k, v] of Object.entries(b.precios || act.precios)) if (v !== '' && v != null && isFinite(Number(String(v).replace(',', '.')))) precios[k] = r2(Number(String(v).replace(',', '.')));
      const g = Object.assign({}, act.gestoria, b.gestoria || {});
      const email = String(g.email || '').trim().slice(0, 120);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return reply.code(400).send({ ok: false, error: 'El correo de la gestoría no es válido' });
      const nueva = { ordinaria: Math.round(num(b.ordinaria ?? act.ordinaria, 60, 720, 480)), coef: num(b.coef ?? act.coef, 1, 2, 1.3435), tope: num(b.tope ?? act.tope, 1, 400, 80), aviso: num(b.aviso ?? act.aviso, 1, 400, 70),
        resumen: (b.resumen ?? act.resumen) === 'importe' ? 'importe' : 'horas', precios,
        gestoria: { email, dia: Math.round(num(g.dia, 1, 31, 25)), mes: g.mes === 'anterior' ? 'anterior' : 'actual', auto: !!g.auto && !!email } };
      await q(`UPDATE tenants SET config = jsonb_set(config, '{jornada}', coalesce(config->'jornada','{}'::jsonb) || jsonb_build_object('extras', $1::jsonb)) WHERE id=$2`, [JSON.stringify(nueva), req.tenant.id]);
      const { limpiarCacheTenants } = await import('../../tenants.js'); limpiarCacheTenants();
      req.tenant.config = Object.assign({}, req.tenant.config, { jornada: Object.assign({}, (req.tenant.config || {}).jornada, { extras: nueva }) });
      await auditar(req.tenant.id, req.user.id, 'extras_config', { resumen: nueva.resumen, gestoria: nueva.gestoria, tope: nueva.tope });
      return { ok: true, config: nueva };
    });
    app.post('/api/jornada/extras/cerrar', admin, async (req, reply) => {
      const mes = (req.body || {}).mes;
      if (!mesValido(mes)) return reply.code(400).send({ ok: false, error: 'Mes no válido' });
      await cerrar(req.tenant, mes, req.user.id);
      return { ok: true };
    });
    app.post('/api/jornada/extras/reabrir', admin, async (req, reply) => {
      const mes = (req.body || {}).mes;
      if (!mesValido(mes)) return reply.code(400).send({ ok: false, error: 'Mes no válido' });
      const r = await one('SELECT count(*)::int AS n FROM jornada_extras_cierres WHERE tenant_id=$1 AND mes=$2 AND enviado_en IS NOT NULL', [req.tenant.id, mes]);
      if (r.n) return reply.code(409).send({ ok: false, error: 'Ya se envió a la gestoría: no se puede reabrir. La diferencia saldrá como ajuste.' });
      await q('DELETE FROM jornada_extras_cierres WHERE tenant_id=$1 AND mes=$2', [req.tenant.id, mes]);
      await auditar(req.tenant.id, req.user.id, 'extras_reabierto', { mes });
      return { ok: true };
    });
    app.post('/api/jornada/extras/enviar', admin, async (req, reply) => {
      const mes = (req.body || {}).mes;
      if (!mesValido(mes)) return reply.code(400).send({ ok: false, error: 'Mes no válido' });
      const r = await enviar(req.tenant, mes, req.user.id);
      if (!r.ok) return reply.code(502).send(r);
      return r;
    });
    app.get('/api/jornada/extras/exportar.:formato', admin, async (req, reply) => {
      const mes = mesValido((req.query || {}).mes) ? req.query.mes : diaLocal(new Date()).slice(0, 7);
      const d = await datosMes(req.tenant, mes);
      if (req.params.formato === 'pdf') return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'attachment; filename="horas-extra-' + mes + '.pdf"').send(await pdfGestoria(req.tenant, d));
      return reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="horas-extra-' + mes + '.csv"').send(csvGestoria(d));
    });
    app.get('/api/jornada/extras/resumen.pdf', admin, async (req, reply) => {
      const mes = mesValido((req.query || {}).mes) ? req.query.mes : diaLocal(new Date()).slice(0, 7);
      const d = await datosMes(req.tenant, mes);
      const f = d.filas.find(x => x.id === Number((req.query || {}).user));
      if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
      return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'attachment; filename="resumen-horas-' + mes + '-' + f.nombre + '.pdf"').send(await pdfTrabajador(req.tenant, d, f, d.cfg.resumen === 'importe'));
    });
    // El trabajador: su resumen del mes (sin ver a nadie más)
    app.get('/api/jornada/mi-extras', propio, async (req, reply) => {
      const mes = mesValido((req.query || {}).mes) ? req.query.mes : diaLocal(new Date()).slice(0, 7);
      const d = await calcularMes(req.tenant, mes, [req.user.id]);
      const f = d.filas[0];
      if (!f) return { ok: true, mes, fila: null };
      const acu = (await acumulado(req.tenant, mes))[req.user.id] || 0;
      const v = f.cierre || f, conImporte = d.cfg.resumen === 'importe';
      return { ok: true, mes, enCurso: d.enCurso, hasta: d.hasta, tope: d.cfg.tope, fila: { laborables: v.laborables, ordinaria: v.ordinaria, efectivas: v.efectivas, extra: v.extra, acumulado: acu, cerrado: !!f.cierre, importe: conImporte ? v.importe : undefined } };
    });
    app.get('/api/jornada/mi-extras.pdf', propio, async (req, reply) => {
      const mes = mesValido((req.query || {}).mes) ? req.query.mes : diaLocal(new Date()).slice(0, 7);
      const d = await datosMes(req.tenant, mes);
      const f = d.filas.find(x => x.id === req.user.id);
      if (!f) return reply.code(404).send({ ok: false, error: 'No hay datos' });
      return reply.header('Content-Type', 'application/pdf').header('Content-Disposition', 'attachment; filename="resumen-horas-' + mes + '.pdf"').send(await pdfTrabajador(req.tenant, d, f, d.cfg.resumen === 'importe'));
    });
  }

  // Tarea diaria: aviso al acercarse al tope y envío automático a la gestoría el día elegido
  const avisados = new Set();
  async function tareaDiaria(ahora = new Date()) {
    const tenants = await all("SELECT * FROM tenants WHERE activo AND (config->'jornada'->>'activo')::boolean IS TRUE");
    const hoy = diaLocal(ahora), hora = Number(ahora.toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Europe/Madrid' }));
    for (const t of tenants) {
      const cfg = configExtras(t);
      const mes = hoy.slice(0, 7);
      // tope anual
      const acu = await acumulado(t, mes);
      const ts = await trabajadores(t.id);
      for (const u of ts) {
        const h = (acu[u.id] || 0) / 60;
        const nivel = h >= cfg.tope ? 'tope' : h >= cfg.aviso ? 'aviso' : null;
        if (!nivel) continue;
        const clave = t.id + '|' + u.id + '|' + mes.slice(0, 4) + '|' + nivel;
        if (avisados.has(clave)) continue; avisados.add(clave);
        const ya = await one('SELECT 1 FROM avisos WHERE tenant_id=$1 AND ref=$2', [t.id, 'extras-' + clave]);
        if (ya) continue;
        await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema',$2,$3,$4,'Jornada',$5,'[]','pendiente')`,
          [t.id, nivel === 'tope' ? 'urgente' : 'normal', (nivel === 'tope' ? '⛔ ' : '⚠️ ') + u.nombre + ': ' + hhmm(acu[u.id]) + ' h extra en ' + mes.slice(0, 4), 'Tope legal: ' + cfg.tope + ' h al año. ' + (nivel === 'tope' ? 'Ya lo ha alcanzado: las siguientes no se pueden pagar como extra.' : 'Se está acercando al tope.'), 'extras-' + clave]);
      }
      // envío automático
      const g = cfg.gestoria;
      if (!g.auto || !g.email || hora < 9) continue;
      const [y, m] = hoy.split('-').map(Number);
      const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (Number(hoy.slice(8, 10)) !== Math.min(g.dia, ultimo)) continue;
      const objetivo = g.mes === 'anterior' ? new Date(Date.UTC(y, m - 2, 15)).toISOString().slice(0, 7) : mes;
      const env = await one('SELECT 1 FROM jornada_extras_cierres WHERE tenant_id=$1 AND mes=$2 AND enviado_en IS NOT NULL LIMIT 1', [t.id, objetivo]);
      if (env) continue;
      const r = await enviar(t, objetivo, null);
      if (!r.ok) await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,origen,ref,acciones,estado) VALUES ($1,'sistema','urgente',$2,$3,'Jornada',$4,'[]','pendiente') ON CONFLICT DO NOTHING`,
        [t.id, '⛔ No se pudieron enviar las horas extra a la gestoría', r.error || '', 'extras-envio-' + objetivo + '-' + hoy]).catch(() => {});
      else notificar(t, { permiso: 'jornada.config' }, { titulo: '📧 Horas extra enviadas a la gestoría', cuerpo: NOMBRE_MES(objetivo) + ' → ' + g.email, url: '/#/jornada' }).catch(() => {});
    }
  }

  return { registrar, tareaDiaria, calcularMes, datosMes };
}
