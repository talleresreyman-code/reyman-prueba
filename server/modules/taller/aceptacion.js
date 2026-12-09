// Aceptación del presupuesto por el cliente (17/11/2026, migración 061).
// Al enviar el informe por IA de una OT que tiene presupuesto en GemiCar (y el coche no está terminado), se crea un enlace
// /pa/<token> que va en el mismo mensaje (WhatsApp, correo y en el PDF). El cliente marca qué trabajos acepta (o todo, o nada),
// queda registrado con fecha, hora, IP y navegador, y a oficina le llega un aviso para pasarlo a GemiCar (solo lectura).
// Validez: 12 días hábiles (RD 1457/1986). Si se vuelve a enviar, el enlace anterior queda «sustituido».
import crypto from 'node:crypto';
import { all, one, q, pool } from '../../db.js';
import { config } from '../../config.js';
import { notificar } from '../../push.js';
import { empresa, archivoDataUrl } from '../../empresa.js';
import { requiere, auditar } from '../../auth.js';
import { dataset } from './routes.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = c => (Number(c) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const fechaES = d => new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Madrid' });
export function diasHabiles(desde, n) {
  const d = new Date(desde); let k = 0;
  while (k < n) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) k++; }
  return d.toISOString().slice(0, 10);
}
export const urlAceptacion = token => config.urlPublica + '/pa/' + token;

// Crea el enlace para un informe que se va a enviar. presupuestos = presupuestosOT(o) del informe. Devuelve null si no toca.
export async function prepararAceptacion(tenant, o, inf, userId, presupuestos) {
  if (inf.estado_reparacion === 'terminada') return null;
  // los presupuestos del informe (uno o varios, «261550,261549»); si no dice, el de la OT o el único
  const nums = String(inf.presupuesto || '').split(',').map(x => x.trim()).filter(Boolean);
  let ps = nums.length ? presupuestos.filter(x => nums.includes(x.num)) : [presupuestos.find(x => x.deLaOT) || (presupuestos.length === 1 ? presupuestos[0] : null)].filter(Boolean);
  ps = ps.filter(p => !p.aceptado && p.lineas.length);
  if (!ps.length) return null;
  const varios = ps.length > 1;
  let i = 0;
  const lineas = ps.flatMap(p => p.lineas.map(l => Object.assign({ i: i++, t: l.t, u: l.u, importe: Math.round(Number(l.importe) * 100), mo: !!l.mo }, varios ? { pre: p.num } : {})));
  const num = ps.map(p => p.num).join(' + ');
  // el enlace anterior de estos presupuestos queda sustituido
  await q(`UPDATE presupuesto_aceptaciones SET estado='sustituido' WHERE tenant_id=$1 AND ot_id=$2 AND tipo='presupuesto' AND estado='pendiente' AND (presupuesto = ANY($3) OR presupuesto=$4 OR presupuesto LIKE ANY($5))`,
    [tenant.id, String(o.idOT), ps.map(p => p.num), num, ps.map(p => '%' + p.num + '%')]);
  const token = crypto.randomBytes(18).toString('base64url');
  const docs = [];
  try { const { emitirPresupuestoGemicar } = await import('../archivo/documentos.js'); for (const p of ps) { const d = await emitirPresupuestoGemicar(tenant, userId ? { id: userId } : null, o.idOT, p.num).catch(() => null); if (d) docs.push(docRef(d)); } } catch (e) { /* sin PDF: queda la foto de las líneas */ }
  await q(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, informe_id, ot_id, ot_num, matricula, vehiculo, cliente, presupuesto, lineas, base_cent, total_cent, caduca, creado_por, documentos, condiciones)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [tenant.id, token, inf.id, String(o.idOT), o.NumOT || '', o.Matricula || '', [o.Marca, o.Modelo].filter(Boolean).join(' '), o.NombreCliente || '', num, JSON.stringify(lineas),
      ps.reduce((x, p) => x + Math.round(Number(p.base || 0) * 100), 0), ps.reduce((x, p) => x + Math.round(Number(p.total || 0) * 100), 0), diasHabiles(new Date(), 12), userId || null, JSON.stringify(docs), await condicionesDe(tenant)]);
  return { url: urlAceptacion(token), presupuesto: num, token };
}
// Presupuesto de la app (24/11/2026): enlace para que el cliente lo acepte al enviárselo por WhatsApp.
// o = fila de ots_abiertas de la OT. Devuelve null si ya está respondido, anulado o sin líneas.
const docRef = d => d ? { id: Number(d.id), numero: d.numero, version: d.version, sha256: d.sha256 } : null;
const condicionesDe = async tenant => { const { configDocumentos } = await import('../archivo/molde.js'); return String(configDocumentos(tenant).condicionesPresupuesto || ''); };
export async function prepararAceptacionApp(tenant, presId, o, userId, { doc = null, telefono = '' } = {}) {
  const p = await one('SELECT * FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [presId, tenant.id]);
  if (!p || p.estado === 'anulado' || (p.respuesta && p.respuesta !== 'pendiente')) return null;
  const num = (x, d = 0) => { const n = Number(x); return Number.isFinite(n) ? n : d; };
  // las líneas automáticas (SIGAUS y similares) van con su material: no se eligen por separado
  const lineas = (p.lineas || []).filter(l => !l.auto).map((l, i) => ({ i, t: String(l.desc || l.ref || '').trim(), u: num(l.uds, 1), importe: Math.round(num(l.uds, 1) * num(l.precio) * (1 - num(l.dto) / 100) * 100), mo: l.tipo === 'mo', uid: l.uid || '' }));
  if (!lineas.length) return null;
  await q(`UPDATE presupuesto_aceptaciones SET estado='sustituido' WHERE tenant_id=$1 AND pres_id=$2 AND estado='pendiente'`, [tenant.id, p.id]);
  const token = crypto.randomBytes(18).toString('base64url'), caduca = diasHabiles(new Date(), 12);
  // la versión exacta del PDF que se envía (la que acepta el cliente)
  if (!doc) { const { emitirPresupuesto } = await import('../archivo/documentos.js'); doc = await emitirPresupuesto(tenant, userId ? { id: userId } : null, p.id).catch(() => null); }
  await q(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, ot_id, ot_num, matricula, vehiculo, cliente, presupuesto, lineas, base_cent, total_cent, caduca, creado_por, pres_id, documentos, condiciones, telefono)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [tenant.id, token, String(o.idOT), o.NumOT || '', o.Matricula || p.matricula || '', [o.Marca, o.Modelo].filter(Boolean).join(' ') || p.vehiculo || '', o.NombreCliente || '', doc ? doc.numero : String(p.numero),
      JSON.stringify(lineas), Number(p.base_cent) || 0, Number(p.total_cent) || 0, caduca, userId || null, p.id, JSON.stringify(doc ? [docRef(doc)] : []), await condicionesDe(tenant), String(telefono || '')]);
  return { url: urlAceptacion(token), token, presupuesto: String(p.numero), caducaTxt: fechaES(caduca + 'T12:00:00') };
}

// El cliente responde en el enlace de un presupuesto de la app: queda como respuesta del presupuesto (con la evidencia),
// lo no aceptado no pasa a Trabajos y lo aceptado sí; después, el material que falta y el hueco (despuesDeAceptar)
export async function respuestaApp(a, estado, si, extra) {
  const p = await one('SELECT * FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [a.pres_id, a.tenant_id]);
  if (!p || p.estado === 'anulado') return null;
  const ls = a.lineas || [];
  const noUid = ls.filter(l => !si.has(l.i) && l.uid).map(l => String(l.uid));
  const sin = [...new Set([...(Array.isArray(p.sin_trabajo) ? p.sin_trabajo : []).map(String).filter(u => !ls.some(l => String(l.uid) === u)), ...noUid])];
  const resp = estado === 'rechazado' ? 'rechazado' : 'aceptado';
  const nota = ('Desde el enlace' + (estado === 'parcial' ? ': acepta ' + si.size + ' de ' + ls.length + ' líneas' : '') + (extra.comentario ? ' · «' + extra.comentario + '»' : '')).slice(0, 500);
  const evid = { online: true, aceptacion_id: Number(a.id), respondido_en: new Date().toISOString(), ip: extra.ip, dispositivo: extra.navegador, lineas_aceptadas: ls.filter(l => si.has(l.i)).map(l => l.t), no_aceptadas: noUid };
  await q(`UPDATE presupuestos_rapidos SET respuesta=$3, respuesta_en=now(), respuesta_por=NULL, respuesta_nota=$4, respuesta_firmante=$5, respuesta_evidencia=$6, sin_trabajo=$7, modificado_en=now() WHERE id=$1 AND tenant_id=$2`,
    [p.id, a.tenant_id, resp, nota, extra.nombre || '', JSON.stringify(evid), JSON.stringify(sin)]);
  await (await import('./trabajos-pre.js')).trabajosDesdePresupuesto(a.tenant_id, p.id).catch(() => {});
  if (resp === 'aceptado') return (await import('./tras-aceptar.js')).despuesDeAceptar(a.tenant_id, p.id, { online: true }).catch(() => null);
  return null;
}

// La última aceptación vigente de un informe (para ponerla en el PDF)
export async function aceptacionDeInforme(informeId) {
  return one(`SELECT token, caduca, estado FROM presupuesto_aceptaciones WHERE informe_id=$1 AND estado <> 'sustituido' ORDER BY id DESC LIMIT 1`, [informeId]);
}

async function mediosDe(a) {
  const ids = (Array.isArray(a.medios) ? a.medios : []).map(Number).filter(Boolean);
  const sel = `SELECT id, token, tipo, nota, momento FROM ot_medios WHERE tenant_id=$1 AND borrado_en IS NULL AND estado='listo'`;
  if (ids.length) return all(sel + ' AND id = ANY($2) ORDER BY id', [a.tenant_id, ids]).catch(() => []);
  if (a.tipo === 'ampliacion') return [];
  return all(sel + ` AND ot_id=$2 AND (momento IN ('diagnostico','recepcion') OR en_presupuesto) ORDER BY (momento='diagnostico') DESC, id DESC LIMIT 12`, [a.tenant_id, String(a.ot_id)]).catch(() => []);
}
function pagina(tenant, a, logo, hecho, extra = {}) {
  const emp = empresa(tenant), ls = a.lineas || [], resp = a.respuesta || {};
  const caducado = new Date(a.caduca + 'T23:59:59') < new Date();
  const abierto = !caducado && ['pendiente', 'aceptado', 'parcial', 'rechazado'].includes(a.estado);
  const estadoTxt = { aceptado: '✅ Has aceptado el presupuesto', parcial: '✅ Has aceptado parte del presupuesto', rechazado: 'Nos has indicado que no aceptas el presupuesto', sustituido: 'Este enlace ya no es válido: te hemos enviado uno más reciente.' }[a.estado];
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Presupuesto ${esc(a.matricula)} · ${esc(emp.nombre)}</title>
<style>
:root{--azul:#005898;--ink:#1f2732;--mut:#667;--line:#e3e7ee;--ok:#1f8a4c;--bg:#f4f6fa}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink)}
.w{max-width:640px;margin:0 auto;padding:16px}.cab{display:flex;align-items:center;gap:12px;margin-bottom:12px}.cab img{max-height:46px;max-width:160px}
.c{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:12px}h1{font-size:19px;margin:0 0 4px;color:var(--azul)}small,.mut{color:var(--mut)}
.l{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--line)}.l:last-child{border:0}.l input{width:22px;height:22px;margin-top:2px;flex:0 0 auto}
.l .t{flex:1}.l b{white-space:nowrap}.mo{font-size:11px;background:#eef3fa;color:var(--azul);border-radius:6px;padding:1px 6px;margin-left:4px}
.tot{display:flex;justify-content:space-between;font-weight:700;padding-top:8px}
button{font:inherit;border:0;border-radius:12px;padding:14px;width:100%;font-weight:700;font-size:16px;cursor:pointer;margin-top:8px}
.pri{background:var(--ok);color:#fff}.sec{background:#e9eef6;color:var(--azul)}.no{background:#fff;color:#b3261e;border:1px solid #f0c9c6}
input[type=text],textarea{width:100%;font:inherit;padding:10px;border:1px solid var(--line);border-radius:10px}.aviso{background:#eaf7ef;color:var(--ok);border-radius:12px;padding:12px;font-weight:600}
.legal{font-size:12px;color:var(--mut);line-height:1.45}
.doc{display:block;padding:10px;border:1px solid var(--line);border-radius:10px;color:var(--azul);text-decoration:none;font-weight:600;margin-top:6px}
.gal{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px}.gal a{display:flex;flex-direction:column;gap:3px;text-decoration:none;color:var(--mut)}.gal img,.gal .vid{width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:8px;background:#1F2732}.gal .vid{display:grid;place-items:center;color:#fff;font-size:26px}.gal small{font-size:11px}
.cond{font-size:12.5px;line-height:1.45;background:#f7f9fc;border:1px solid var(--line);border-radius:10px;padding:10px;margin-top:12px}.cond p{margin:4px 0 0}
.acepto{display:flex;gap:10px;align-items:flex-start;margin-top:12px;font-weight:600;padding:10px;border:2px solid var(--line);border-radius:10px}.acepto input{width:24px;height:24px;flex:0 0 auto;margin:0}.acepto.mal{border-color:#b3261e;background:#fdecea}
.pr{font-size:11px;border-radius:6px;padding:1px 6px;margin-left:4px}.pr-u{background:#fdecea;color:#b3261e}.pr-r{background:#fff4e5;color:#8a4b00}.pr-e{background:#eef3fa;color:#556}
</style></head><body><div class="w">
<div class="cab">${logo ? `<img src="${logo}" alt="">` : `<b style="font-size:18px;color:var(--azul)">${esc(emp.nombre)}</b>`}</div>
<div class="c"><h1>${a.tipo === 'ampliacion' ? 'Avería encontrada en tu' : 'Presupuesto de tu'} ${esc(a.vehiculo || 'vehículo')}</h1><small>${esc(a.matricula)} · OT ${esc(a.ot_num)}${a.tipo === 'ampliacion' ? '' : (String(a.presupuesto).includes('+') ? ' · presupuestos ' : ' · presupuesto ') + esc(a.presupuesto)}</small>
${a.motivo ? `<p style="margin:10px 0 0">${esc(a.motivo)}</p>` : ''}${a.tipo === 'ampliacion' ? '<p class="mut" style="margin:8px 0 0;font-size:13px">Durante la reparación hemos encontrado esto. No lo repararemos sin tu conformidad.</p>' : ''}</div>
${(a.documentos || []).length ? `<div class="c"><div class="mut" style="margin-bottom:6px">${a.tipo === 'ampliacion' ? 'Detalle de la ampliación' : 'El presupuesto completo, tal como lo vas a aceptar'}:</div>${(a.documentos || []).map(d => `<a class="doc" href="/pa/${esc(a.token)}/doc/${Number(d.id)}" target="_blank" rel="noopener">📄 ${esc(d.numero || 'Presupuesto')}${d.version > 1 ? ' · versión ' + Number(d.version) : ''} (PDF)</a>`).join('')}</div>` : ''}
${(extra.medios || []).length ? `<div class="c"><div class="mut" style="margin-bottom:6px">📷 Fotos y vídeos de tu coche</div><div class="gal">${extra.medios.map(m => `<a href="/m/${esc(m.token)}" target="_blank" rel="noopener">${m.tipo === 'video' ? '<span class="vid">▶</span>' : `<img src="/m/${esc(m.token)}/archivo" alt="" loading="lazy">`}<small>${esc({ recepcion: 'Recepción', diagnostico: 'Diagnóstico', final: 'Final' }[m.momento] || '')}${m.nota ? (m.momento ? ' · ' : '') + esc(m.nota) : ''}</small></a>`).join('')}</div></div>` : ''}
${hecho || estadoTxt ? `<div class="c aviso">${esc(hecho || estadoTxt)}${a.respondido_en ? `<br><small>${fechaES(a.respondido_en)}</small>` : ''}</div>` : ''}
<form class="c" id="f"><div class="mut" style="margin-bottom:6px">${abierto ? 'Marca los trabajos que quieres que hagamos:' : 'Trabajos del presupuesto:'}</div>
${ls.map((l, k) => `${l.pre && (k === 0 || ls[k - 1].pre !== l.pre) ? `<div style="margin:10px 0 2px;font-weight:700;color:var(--azul)">Presupuesto ${esc(l.pre)}</div>` : ''}<label class="l"><input type="checkbox" name="l" value="${l.i}" ${resp[l.i] === false ? '' : 'checked'} ${abierto ? '' : 'disabled'}><span class="t">${esc(l.t)}${l.mo ? '<span class="mo">mano de obra</span>' : ''}${l.prio ? `<span class="pr pr-${l.prio}">${{ u: 'Urgente', r: 'Recomendable', e: 'Puede esperar' }[l.prio] || ''}</span>` : ''}${l.u && l.u !== 1 ? ` <small>· ${String(l.u).replace('.', ',')} ud.</small>` : ''}</span><b>${eur(l.importe)}</b></label>`).join('')}
<div class="tot"><span>Total del presupuesto</span><span>${eur(a.total_cent)}</span></div><small>Los importes de cada línea son sin IVA; el total lleva el IVA incluido.</small>
${abierto ? `<div style="margin-top:12px"><input type="text" name="nombre" placeholder="Tu nombre (opcional)" value="${esc(a.nombre)}"></div>
<div style="margin-top:8px"><textarea name="comentario" rows="2" placeholder="¿Algo que quieras decirnos? (opcional)">${esc(a.comentario)}</textarea></div>
${a.condiciones ? `<div class="cond"><b>Condiciones</b><p>${esc(a.condiciones)}</p></div>` : ''}
<label class="acepto" id="lAc"><input type="checkbox" name="acepto"> <span>He leído y acepto el ${a.tipo === 'ampliacion' ? 'presupuesto de la ampliación' : 'presupuesto'} y sus condiciones</span></label>
<button type="button" class="pri" data-r="todo">✅ Acepto todo el presupuesto</button>
<button type="button" class="sec" data-r="marcados">Acepto solo lo marcado</button>
<button type="button" class="no" data-r="nada">No acepto el presupuesto</button>` : ''}
</form>
<div class="legal">Presupuesto válido hasta el ${fechaES(a.caduca + 'T12:00:00')}. Al aceptarlo autorizas a ${esc(emp.razon || emp.nombre)} a hacer los trabajos aceptados. Si durante la reparación aparece una avería que no estaba prevista, te avisaremos antes de repararla. Tu respuesta queda registrada con la fecha y la hora. ${emp.telefono ? 'Dudas: ' + esc(emp.telefono) + '.' : ''}</div>
</div>
<script>
document.querySelectorAll('[data-r]').forEach(b=>b.onclick=async()=>{
  const f=document.getElementById('f'),r=b.dataset.r;
  if(r==='nada'&&!confirm('¿Seguro que no aceptas el presupuesto?'))return;
  const marcados=[...f.querySelectorAll('[name=l]')].filter(x=>r==='todo'||(r==='marcados'&&x.checked)).map(x=>Number(x.value));
  if(r==='marcados'&&!marcados.length)return alert('Marca al menos un trabajo, o pulsa «No acepto el presupuesto».');
  const ac=f.acepto;if(r!=='nada'&&ac&&!ac.checked){const l=document.getElementById('lAc');l.classList.add('mal');l.scrollIntoView({block:'center',behavior:'smooth'});return alert('Para aceptar, marca la casilla «He leído y acepto el presupuesto y sus condiciones».');}
  b.disabled=true;
  const res=await fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({aceptadas:marcados,nombre:f.nombre.value,comentario:f.comentario.value,acepto:!!(f.acepto&&f.acepto.checked)})}).then(x=>x.json()).catch(()=>({ok:false}));
  if(!res.ok){b.disabled=false;return alert(res.error||'No se ha podido guardar. Prueba otra vez o llámanos.');}
  location.reload();
});
</script></body></html>`;
}

// Lo que el cliente no acepta queda como «trabajo aplazado» para recordárselo (cuando vuelva el coche o pasado un tiempo)
const DIAS_RECORDAR = { u: 15, r: 60, e: 180 };
async function guardarAplazados(a, rechazadas) {
  await q(`DELETE FROM trabajos_aplazados WHERE aceptacion_id=$1 AND estado='pendiente'`, [a.id]);
  for (const l of rechazadas) {
    const prio = ['u', 'r', 'e'].includes(l.prio) ? l.prio : 'r';
    const d = new Date(); d.setDate(d.getDate() + DIAS_RECORDAR[prio]);
    await q(`INSERT INTO trabajos_aplazados(tenant_id, aceptacion_id, linea, ot_id, ot_num, matricula, vehiculo, cliente, texto, importe_cent, prio, recordar_en) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [a.tenant_id, a.id, l.i, a.ot_id, a.ot_num, String(a.matricula || '').replace(/[\s-]/g, '').toUpperCase(), a.vehiculo, a.cliente, l.t, Number(l.importe) || 0, prio, d.toISOString().slice(0, 10)]);
  }
}

// Lo que pasa cuando el cliente responde en el enlace: aviso a oficina, nota en la OT, aplazados, presupuesto de la app
// (trabajos, material, hueco), ampliación → presupuesto y justificante. También lo usa la recuperación de respuestas sin procesar.
export async function trasResponder(a, estado, si, { nombre = '', comentario = '', ip = '', navegador = '', log = (e, m) => console.error(m, e) } = {}) {
  const ls = a.lineas || [];
  const t = await one('SELECT * FROM tenants WHERE id=$1', [a.tenant_id]);
  const acept = ls.filter(l => si.has(l.i)), rech = ls.filter(l => !si.has(l.i));
  const suma = xs => eur(xs.reduce((s, l) => s + Number(l.importe), 0));
  const P = a.tipo === 'ampliacion' ? 'Avería oculta' : 'Presupuesto';
  // presupuesto de la app: la respuesta queda en el presupuesto y se preparan los trabajos, el material y el hueco
  // (25/11/2026: antes se calculaba después del texto del aviso y cortaba todo: ni aviso, ni nota, ni trabajos)
  const tras = a.pres_id ? await respuestaApp(a, estado, si, { nombre, comentario, ip, navegador }).catch(e => { log(e, 'respuesta presupuesto app'); return null; }) : null;
  const titulo = { aceptado: '✅ ' + P + ' ACEPTADO', parcial: '🟡 ' + P + ' aceptado EN PARTE', rechazado: '❌ ' + P + ' NO aceptado' }[estado] + ' · ' + (a.matricula || 'OT ' + a.ot_num);
  const detalle = [a.vehiculo, a.cliente, 'OT ' + a.ot_num + ' · presupuesto ' + a.presupuesto].filter(Boolean).join(' · ') +
    (acept.length ? '\n\nAcepta (' + suma(acept) + ' sin IVA):\n' + acept.map(l => '• ' + l.t + (l.pre ? ' (PRE ' + l.pre + ')' : '')).join('\n') : '') +
    (rech.length && estado !== 'rechazado' ? '\n\nNO acepta (' + suma(rech) + ' sin IVA):\n' + rech.map(l => '• ' + l.t + (l.pre ? ' (PRE ' + l.pre + ')' : '')).join('\n') : '') +
    (comentario ? '\n\nComentario: ' + comentario : '') + (nombre ? '\nFirma: ' + nombre : '') +
    (a.tipo === 'ampliacion' ? '\n\nAvisa al mecánico y pásalo a GemiCar.' : a.pres_id ? (estado === 'rechazado' ? '' : '\n\nYa está en la app: la mano de obra aceptada está en Trabajos de la OT para fichar.' + (tras && tras.resumen ? '\n' + tras.resumen : '')) : '\n\nPásalo a GemiCar (aceptación del presupuesto y situación de la OT).');
  const ref = 'pres:' + a.ot_id + ':' + a.presupuesto;
  const ya = await one(`SELECT id FROM avisos WHERE tenant_id=$1 AND ref=$2 AND estado='pendiente'`, [a.tenant_id, ref]);
  const acc = JSON.stringify((tras && tras.acciones) || []);   // presupuesto de la app: confirmar hueco y pasar de situación
  if (ya) await q('UPDATE avisos SET titulo=$2, detalle=$3, acciones=$4, created_at=now() WHERE id=$1', [ya.id, titulo, detalle, acc]);
  const avId = ya ? ya.id : (await one(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,'presupuestos','urgente',$2,$3,$4,'Presupuesto online',$5,$6,'pendiente') RETURNING id`,
    [a.tenant_id, titulo, detalle, a.matricula || '', ref, acc])).id;
  await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,NULL,'nota',$5)`,
    [a.tenant_id, a.ot_id, a.ot_num, a.matricula, '🧾 El cliente ' + { aceptado: 'ha ACEPTADO el presupuesto ' + a.presupuesto, parcial: 'ha aceptado EN PARTE el presupuesto ' + a.presupuesto + ' (' + acept.length + ' de ' + ls.length + ' líneas)', rechazado: 'NO acepta el presupuesto ' + a.presupuesto }[estado] + ' desde el enlace' + (comentario ? ': «' + comentario.slice(0, 200) + '»' : '')]).catch(() => {});
  await guardarAplazados(a, rech).catch(() => {});
  await notificar(t, { permiso: 'avisos.push' }, { titulo, cuerpo: [a.vehiculo, a.cliente].filter(Boolean).join(' · '), url: '/#/avisos', tag: 'aviso-' + avId }).catch(() => {});
  // ampliación aceptada: pasa a un presupuesto de la app ya aceptado (trabajos para fichar, material y albarán)
  if (a.tipo === 'ampliacion' && estado !== 'rechazado') await ampliacionAPresupuesto(t, a.id).catch(e => log(e, 'ampliación a presupuesto'));
  // justificante de la respuesta en PDF al cliente por WhatsApp (en segundo plano)
  if (estado !== 'rechazado') setImmediate(() => justificanteYEnvio(t, a.id).catch(e => log(e, 'justificante')));
  return estado;
}

// Respuestas del enlace que quedaron sin procesar (25/11/2026: el fallo de ese día cortaba el proceso tras guardar la respuesta):
// respondidas en los últimos 15 días y sin su aviso. Se procesan una vez (el aviso hace de marca).
export async function recuperarRespuestas(log = (e, m) => console.error(m, e)) {
  const rs = await all(`SELECT a.*, to_char(a.caduca,'YYYY-MM-DD') AS caduca FROM presupuesto_aceptaciones a
    WHERE a.estado IN ('aceptado','parcial','rechazado') AND a.medio='enlace' AND a.respondido_en > now() - interval '15 days'
      AND NOT EXISTS (SELECT 1 FROM avisos v WHERE v.tenant_id=a.tenant_id AND v.ref = 'pres:' || a.ot_id || ':' || a.presupuesto AND v.created_at >= a.respondido_en - interval '2 minutes')
      AND NOT EXISTS (SELECT 1 FROM ot_notas n WHERE n.tenant_id=a.tenant_id AND n.ot_id=a.ot_id AND n.texto LIKE '🧾 El cliente %' AND n.created_at >= a.respondido_en - interval '2 minutes')
    ORDER BY a.respondido_en`).catch(e => { log(e, 'recuperar respuestas'); return []; });
  let n = 0;
  for (const a of rs) {
    const resp = a.respuesta || {};
    const si = new Set((a.lineas || []).filter(l => resp[l.i] === true).map(l => l.i));
    try { await trasResponder(a, a.estado, si, { nombre: a.nombre || '', comentario: a.comentario || '', ip: a.ip || '', navegador: a.navegador || '', log }); n++; }
    catch (e) { log(e, 'recuperar respuesta ' + a.id); }
  }
  // ampliaciones aceptadas que no llegaron a pasar a presupuesto (falló al responder): se reintentan
  const amps = await all(`SELECT a.id, a.tenant_id FROM presupuesto_aceptaciones a WHERE a.tipo='ampliacion' AND a.estado IN ('aceptado','parcial')
    AND a.ampliacion_pres_id IS NULL AND a.respondido_en BETWEEN now() - interval '15 days' AND now() - interval '5 minutes'`).catch(e => { log(e, 'recuperar ampliaciones'); return []; });
  for (const a of amps) {
    const t = await one('SELECT * FROM tenants WHERE id=$1', [a.tenant_id]);
    if (t && await ampliacionAPresupuesto(t, a.id).catch(e => { log(e, 'recuperar ampliación ' + a.id); return null; })) n++;
  }
  return n;
}

export function registrarAceptacion(app) {
  const buscar = token => one(`SELECT a.*, to_char(a.caduca,'YYYY-MM-DD') AS caduca FROM presupuesto_aceptaciones a WHERE a.token=$1`, [String(token || '')]);
  app.get('/pa/:token', async (req, reply) => {
    const a = await buscar(req.params.token);
    reply.header('X-Robots-Tag', 'noindex').header('Cache-Control', 'no-store').type('text/html; charset=utf-8');
    if (!a) return reply.code(404).send('<!doctype html><meta charset="utf-8"><p style="font-family:sans-serif;padding:20px">Este enlace no existe o ha caducado.</p>');
    const t = await one('SELECT * FROM tenants WHERE id=$1', [a.tenant_id]);
    if (!a.visto_en) await q('UPDATE presupuesto_aceptaciones SET visto_en=now() WHERE id=$1', [a.id]);
    return pagina(t, a, await archivoDataUrl(t, 'logo').catch(() => null), null, { medios: await mediosDe(a) });
  });
  // El PDF exacto que acepta el cliente (o su justificante), desde el enlace
  app.get('/pa/:token/doc/:id(^\\d+$)', async (req, reply) => {
    const a = await buscar(req.params.token);
    const id = Number(req.params.id);
    const ok = a && ((a.documentos || []).some(d => Number(d.id) === id) || Number(a.justificante_id) === id || Number(a.ampliacion_doc_id) === id);
    if (!ok) return reply.code(404).send({ ok: false, error: 'No existe' });
    const doc = await one('SELECT * FROM documentos WHERE id=$1 AND tenant_id=$2', [id, a.tenant_id]);
    if (!doc) return reply.code(404).send({ ok: false, error: 'No existe' });
    const { servir } = await import('../archivo/emitir.js');
    return servir(reply, Object.assign(Object.create(req), { tenant: { id: a.tenant_id }, user: null }), doc);
  });

  app.post('/pa/:token', async (req, reply) => {
    const a = await buscar(req.params.token);
    if (!a) return reply.code(404).send({ ok: false, error: 'Este enlace no existe' });
    if (a.estado === 'sustituido') return reply.code(400).send({ ok: false, error: 'Este enlace ya no es válido: usa el último que te hemos enviado' });
    if (new Date(a.caduca + 'T23:59:59') < new Date()) return reply.code(400).send({ ok: false, error: 'El presupuesto ha caducado. Llámanos y te lo actualizamos.' });
    const b = req.body || {}, ls = a.lineas || [];
    const si = new Set((Array.isArray(b.aceptadas) ? b.aceptadas : []).map(Number).filter(i => ls.some(l => l.i === i)));
    const respuesta = Object.fromEntries(ls.map(l => [l.i, si.has(l.i)]));
    const estado = si.size === 0 ? 'rechazado' : si.size === ls.length ? 'aceptado' : 'parcial';
    const nombre = String(b.nombre || '').trim().slice(0, 120), comentario = String(b.comentario || '').trim().slice(0, 1000);
    // para aceptar (todo o en parte) hay que marcar «He leído y acepto el presupuesto y sus condiciones»
    if (si.size && b.acepto !== true && a.condiciones) return reply.code(400).send({ ok: false, error: 'Para aceptar, marca la casilla «He leído y acepto el presupuesto y sus condiciones».' });
    await q(`UPDATE presupuesto_aceptaciones SET estado=$2, respuesta=$3, nombre=$4, comentario=$5, respondido_en=now(), ip=$6, navegador=$7, acepta_condiciones=$8, medio='enlace' WHERE id=$1`,
      [a.id, estado, JSON.stringify(respuesta), nombre, comentario, String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60), String(req.headers['user-agent'] || '').slice(0, 300), si.size > 0 && b.acepto === true]);
    await trasResponder(a, estado, si, { nombre, comentario, ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 60),
      navegador: String(req.headers['user-agent'] || '').slice(0, 300), log: (e, m) => req.log.error(e, m) });
    return { ok: true, estado };
  });

  // En la app: lo que ha respondido el cliente en cada envío de esta OT
  app.get('/api/taller/:ot/aceptaciones', { preHandler: requiere('taller.docs_enviar') }, async req => {
    const rs = await all(`SELECT a.*, to_char(a.caduca,'YYYY-MM-DD') AS caduca, u.nombre AS quien FROM presupuesto_aceptaciones a LEFT JOIN users u ON u.id=a.creado_por
      WHERE a.tenant_id=$1 AND a.ot_id=$2 ORDER BY a.id DESC LIMIT 10`, [req.tenant.id, String(req.params.ot)]);
    return { ok: true, aceptaciones: rs.map(a => ({ id: Number(a.id), tipo: a.tipo, motivo: a.motivo, presupuesto: a.presupuesto, estado: a.estado, enviado: a.creado_en, quien: a.quien || '', visto: a.visto_en, respondido: a.respondido_en, caduca: a.caduca,
      nombre: a.nombre, comentario: a.comentario, total: Number(a.total_cent) / 100, url: urlAceptacion(a.token),
      lineas: (a.lineas || []).map(l => ({ i: l.i, t: l.t, prio: l.prio || '', importe: Number(l.importe) / 100, mo: l.mo, acepta: a.respuesta && a.respuesta[l.i] !== undefined ? a.respuesta[l.i] : null })) })) };
  });

  // Prioridad de cada línea (urgente, recomendable, puede esperar) mientras el cliente no ha contestado
  app.put('/api/taller/:ot/aceptaciones/:id/prioridades', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const a = await one(`SELECT * FROM presupuesto_aceptaciones WHERE tenant_id=$1 AND ot_id=$2 AND id=$3`, [req.tenant.id, String(req.params.ot), Number(req.params.id)]);
    if (!a) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (a.estado === 'sustituido') return reply.code(400).send({ ok: false, error: 'Este envío ya está sustituido por otro' });
    const pr = (req.body || {}).prios || {};
    const lineas = (a.lineas || []).map(l => Object.assign({}, l, ['u', 'r', 'e'].includes(pr[l.i]) ? { prio: pr[l.i] } : pr[l.i] === '' ? { prio: undefined } : {}));
    await q('UPDATE presupuesto_aceptaciones SET lineas=$2 WHERE id=$1', [a.id, JSON.stringify(lineas)]);
    return { ok: true };
  });

  // Avería oculta: ampliación del presupuesto que se manda al cliente (48 h) para que dé su conformidad por el enlace
  app.post('/api/taller/:ot/ampliacion', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const t = req.tenant, b = req.body || {};
    const o = ((((await dataset(t.id, 'ots_abiertas')) || {}).filas) || []).find(x => String(x.idOT) === String(req.params.ot));
    if (!o) return reply.code(404).send({ ok: false, error: 'Ese coche ya no está abierto en GemiCar' });
    const motivo = String(b.motivo || '').trim().slice(0, 1000);
    if (!motivo) return reply.code(400).send({ ok: false, error: 'Explica qué habéis encontrado' });
    const lineas = (Array.isArray(b.lineas) ? b.lineas : []).map(l => ({ t: String(l.t || '').trim().toUpperCase().slice(0, 200), importe: Math.round((Number(String(l.importe ?? '').replace(',', '.')) || 0) * 100), mo: !!l.mo, prio: ['u', 'r', 'e'].includes(l.prio) ? l.prio : 'u', u: 1 }))
      .filter(l => l.t && l.importe > 0).slice(0, 30).map((l, i) => Object.assign({ i }, l));
    if (!lineas.length) return reply.code(400).send({ ok: false, error: 'Pon al menos un trabajo con su importe' });
    const base = lineas.reduce((x, l) => x + l.importe, 0), iva = Number(b.iva ?? 21);
    const n = (await one(`SELECT count(*)::int AS n FROM presupuesto_aceptaciones WHERE tenant_id=$1 AND ot_id=$2 AND tipo='ampliacion'`, [t.id, String(o.idOT)])).n + 1;
    const token = crypto.randomBytes(18).toString('base64url');
    // fotos y vídeos de la OT que se enseñan con la ampliación (opcionales)
    const pedidos = (Array.isArray(b.medios) ? b.medios : []).map(Number).filter(Boolean).slice(0, 12);
    const medios = pedidos.length ? (await all(`SELECT id FROM ot_medios WHERE tenant_id=$1 AND ot_id=$2 AND borrado_en IS NULL AND id = ANY($3)`, [t.id, String(o.idOT), pedidos])).map(x => Number(x.id)) : [];
    const { normTel, recordarTel } = await import('./telefonos.js');
    const tel = normTel(b.telefono || o.Movil);
    const r = await one(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, ot_id, ot_num, matricula, vehiculo, cliente, presupuesto, lineas, base_cent, total_cent, caduca, creado_por, tipo, motivo, condiciones, medios, telefono)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'ampliacion',$14,$15,$16,$17) RETURNING id`,
      [t.id, token, String(o.idOT), o.NumOT || '', o.Matricula || '', [o.Marca, o.Modelo].filter(Boolean).join(' '), o.NombreCliente || '', 'AMPL-' + n, JSON.stringify(lineas), base, Math.round(base * (1 + iva / 100)), diasHabiles(new Date(), 12), req.user.id, motivo,
        await condicionesDe(t), JSON.stringify(medios), tel || '']);
    // PDF de la ampliación en el archivo (lo que ve y acepta el cliente)
    const { emitirAmpliacion, enviarDocumentoWhatsApp } = await import('../archivo/documentos.js');
    const doc = await emitirAmpliacion(t, req.user, r.id, req).catch(e => { req.log.error(e, 'PDF de la ampliación'); return null; });
    if (doc) await q('UPDATE presupuesto_aceptaciones SET ampliacion_doc_id=$2, documentos=$3 WHERE id=$1', [r.id, doc.id, JSON.stringify([docRef(doc)])]);
    const url = urlAceptacion(token);
    const texto = `Hola${o.NombreCliente ? ' ' + String(o.NombreCliente).split(/[ ,]/)[0].replace(/^./, c => c.toUpperCase()).replace(/(?<=.)./g, c => c.toLowerCase()) : ''}, te escribimos de ${empresa(t).nombre} por tu ${[o.Marca, o.Modelo].filter(Boolean).join(' ') || 'coche'} (${o.Matricula}).\n\nDurante la reparación hemos encontrado: ${motivo}\n\nNo lo repararemos sin tu conformidad. Aquí tienes el detalle y el importe; marca lo que quieres que hagamos:\n${url}\n\nCualquier duda, llámanos.\n${empresa(t).firmaTexto || ''}`.trim();
    // se manda sola por WhatsApp (PDF + texto con el enlace); si no se puede, queda para copiar y mandarla a mano
    let envio = null;
    const porCorreo = b.canal === 'correo';   // 04/12/2026: también por correo (PDF adjunto + enlace)
    if (porCorreo && b.enviar !== false && doc && !(req.user.config || {}).prueba) {
      const { enviarDocumentoCorreo } = await import('../archivo/documentos.js');
      envio = await enviarDocumentoCorreo(t, doc, { para: b.email, asunto: 'Ampliación del presupuesto · ' + (o.Matricula || '') + ' · ' + empresa(t).nombre, texto: texto.replace(/\*/g, ''), user: req.user, req });
      if (envio.ok) await q('UPDATE presupuesto_aceptaciones SET enviado_en=now() WHERE id=$1', [r.id]);
    } else if (b.enviar !== false && doc && tel && !(req.user.config || {}).prueba) {
      envio = await enviarDocumentoWhatsApp(t, doc, { telefono: tel, codCliente: o.CodigoCliente, etiqueta: 'ampliación del presupuesto AMPL-' + n + ' de tu vehículo ' + (o.Matricula || '') + ' (para aceptarla o no, entra en ' + url + ' )',
        texto, otRef: String(o.idOT), otNum: o.NumOT || '', matricula: o.Matricula || '', cliente: o.NombreCliente || '', quien: req.user.nombre, userId: req.user.id });
      if (envio.ok) { await q('UPDATE presupuesto_aceptaciones SET enviado_en=now() WHERE id=$1', [r.id]); await recordarTel(t.id, o, tel, req.user.id).catch(() => {}); }
    }
    await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'envio',$6)`,
      [t.id, String(o.idOT), o.NumOT || '', o.Matricula || '', req.user.id, '🔎 Avería oculta ' + (envio && envio.ok ? 'enviada al cliente por ' + (porCorreo ? 'correo (' + envio.para + ')' : 'WhatsApp') : 'preparada') + ' (AMPL-' + n + '): ' + motivo.slice(0, 200) + ' · ' + (base / 100).toLocaleString('es-ES', { minimumFractionDigits: 2 }) + ' € sin IVA' + (medios.length ? ' · ' + medios.length + ' fotos/vídeos' : '')]).catch(() => {});
    await auditar(t.id, req.user.id, 'ampliacion', { ot: o.NumOT, mat: o.Matricula, base: base / 100, enviada: !!(envio && envio.ok), medios: medios.length });
    return { ok: true, id: Number(r.id), url, texto, enviado: !!(envio && envio.ok), envioError: envio && !envio.ok ? envio.error : (!porCorreo && !tel ? 'La OT no tiene móvil del cliente' : ''), canal: porCorreo ? 'correo' : 'whatsapp', pdf: doc ? '/api/archivo/' + doc.id + '/pdf' : null,
      whatsapp: tel ? 'https://wa.me/' + tel + '?text=' + encodeURIComponent(texto) : '' };
  });

  // Trabajos aplazados de un coche (por la matrícula de la OT) y cerrarlos
  app.get('/api/taller/:ot/aplazados', { preHandler: requiere('taller.docs_enviar') }, async req => {
    const o = ((((await dataset(req.tenant.id, 'ots_abiertas')) || {}).filas) || []).find(x => String(x.idOT) === String(req.params.ot));
    const mat = String((o && o.Matricula) || req.query.mat || '').replace(/[\s-]/g, '').toUpperCase();
    const rs = mat ? await all(`SELECT * FROM trabajos_aplazados WHERE tenant_id=$1 AND matricula=$2 AND estado='pendiente' ORDER BY prio, creado_en`, [req.tenant.id, mat]) : [];
    return { ok: true, aplazados: rs.map(x => ({ id: Number(x.id), texto: x.texto, importe: Number(x.importe_cent) / 100, prio: x.prio, ot: x.ot_num, fecha: x.creado_en })) };
  });
  app.post('/api/taller/aplazados/:id', { preHandler: requiere('taller.docs_enviar') }, async (req, reply) => {
    const est = (req.body || {}).estado;
    if (!['hecho', 'descartado', 'pendiente'].includes(est)) return reply.code(400).send({ ok: false, error: 'Estado no válido' });
    const r = await one(`UPDATE trabajos_aplazados SET estado=$3, cerrado_por=$4, cerrado_en=CASE WHEN $3='pendiente' THEN NULL ELSE now() END WHERE tenant_id=$1 AND id=$2 RETURNING id`, [req.tenant.id, Number(req.params.id), est, req.user.id]);
    if (!r) return reply.code(404).send({ ok: false, error: 'No existe' });
    return { ok: true };
  });
}

// Tarea periódica: avisar cuando vuelve un coche con trabajos aplazados, y recordar los que tocan
const PRIO_TXT = { u: 'urgente', r: 'recomendable', e: 'puede esperar' };
async function avisoAplazados(t, ref, categoria, titulo, detalle, matricula) {
  const ya = await one(`SELECT id FROM avisos WHERE tenant_id=$1 AND ref=$2`, [t, ref]);
  if (ya) return;
  await q(`INSERT INTO avisos(tenant_id,categoria,prioridad,titulo,detalle,matricula,origen,ref,acciones,estado) VALUES ($1,$2,'normal',$3,$4,$5,'Trabajos aplazados',$6,'[]','pendiente')`, [t, categoria, titulo, detalle, matricula, ref]);
}
export async function revisarAplazados(tenant) {
  const t = tenant.id;
  const pend = await all(`SELECT * FROM trabajos_aplazados WHERE tenant_id=$1 AND estado='pendiente'`, [t]);
  if (!pend.length) return;
  const abiertas = ((((await dataset(t, 'ots_abiertas')) || {}).filas) || []).filter(o => o.Estado === '0');
  const porMat = new Map(); for (const o of abiertas) porMat.set(String(o.Matricula || '').replace(/[\s-]/g, '').toUpperCase(), o);
  const grupos = new Map(); for (const x of pend) (grupos.get(x.matricula) || grupos.set(x.matricula, []).get(x.matricula)).push(x);
  const hoy = new Date().toISOString().slice(0, 10);
  for (const [mat, xs] of grupos) {
    const o = porMat.get(mat), lista = xs.map(x => '• ' + x.texto + ' (' + PRIO_TXT[x.prio] + ', ' + (Number(x.importe_cent) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2 }) + ' € sin IVA, OT ' + x.ot_num + ')').join('\n');
    if (o && xs.some(x => x.ot_id !== String(o.idOT) && x.avisado_ot !== String(o.idOT))) {
      await avisoAplazados(t, 'apl:' + mat + ':' + o.idOT, 'presupuestos', '🕗 ' + mat + ' ha vuelto y tiene trabajos aplazados', 'OT ' + o.NumOT + '. Ofréceselos al cliente:\n' + lista, mat);
      await q(`UPDATE trabajos_aplazados SET avisado_ot=$2 WHERE id = ANY($1)`, [xs.map(x => x.id), String(o.idOT)]);
    } else if (!o) {
      const toca = xs.filter(x => x.recordar_en && String(x.recordar_en instanceof Date ? x.recordar_en.toISOString() : x.recordar_en).slice(0, 10) <= hoy && !x.recordado_en);
      if (toca.length) {
        await avisoAplazados(t, 'aplr:' + mat + ':' + hoy, 'clientes', '📞 Llamar a ' + (toca[0].cliente || mat) + ': trabajos aplazados de ' + mat, (toca[0].vehiculo || '') + '\n' + toca.map(x => '• ' + x.texto + ' (' + PRIO_TXT[x.prio] + ')').join('\n') + '\n\nOfrécele cita para hacerlos.', mat);
        await q(`UPDATE trabajos_aplazados SET recordado_en=now() WHERE id = ANY($1)`, [toca.map(x => x.id)]);
      }
    }
  }
}

// Justificante de la aceptación: PDF en el archivo y por WhatsApp al teléfono del enlace (o al móvil de la OT). Queda apuntado.
export async function justificanteYEnvio(tenant, acId, user = null) {
  const { emitirJustificante, enviarDocumentoWhatsApp } = await import('../archivo/documentos.js');
  const doc = await emitirJustificante(tenant, user, acId);
  if (!doc) return null;
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE id=$1', [acId]);
  const o = ((((await dataset(tenant.id, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === String(a.ot_id)) || {};
  const tel = a.telefono || o.Movil || '';
  const P = a.tipo === 'ampliacion' ? 'la ampliación' : 'el presupuesto';
  const r = await enviarDocumentoWhatsApp(tenant, doc, { telefono: tel, codCliente: o.CodigoCliente, etiqueta: 'justificante de tu respuesta a ' + P + ' ' + a.presupuesto + ' de tu vehículo ' + (a.matricula || ''),
    texto: 'Te enviamos el justificante de tu respuesta a ' + P + ' ' + a.presupuesto + ' de tu vehículo ' + (a.matricula || '') + '. Gracias por tu confianza.', otRef: String(a.ot_id), otNum: a.ot_num, matricula: a.matricula, cliente: o.NombreCliente || a.cliente, userId: user ? user.id : null });
  await q('UPDATE presupuesto_aceptaciones SET justificante_enviado=$2 WHERE id=$1', [acId, r.ok ? 'enviado' : r.error === 'sin móvil' ? 'sin_movil' : ('error: ' + r.error).slice(0, 200)]);
  await q(`INSERT INTO ot_notas(tenant_id,ot_id,ot_num,matricula,user_id,tipo,texto) VALUES ($1,$2,$3,$4,$5,'nota',$6)`, [tenant.id, String(a.ot_id), a.ot_num, a.matricula, user ? user.id : null,
    '🧾 Justificante de aceptación ' + doc.numero + (r.ok ? ' enviado por WhatsApp' : ' guardado (no se pudo enviar: ' + r.error + ')')]).catch(() => {});
  return { doc, envio: r };
}

// Aceptación en el taller (firma en pantalla) o comunicada a oficina (sin firma): mismo registro que la del enlace
export async function registrarAceptacionTaller(tenant, user, presId, { firma = '', firmante = '', nota = '', acepto = false, ip = '', navegador = '' } = {}) {
  const t = tenant.id;
  const p = await one('SELECT * FROM presupuestos_rapidos WHERE id=$1 AND tenant_id=$2', [presId, t]);
  if (!p) return null;
  const ot = p.ot_id ? await one('SELECT * FROM ots WHERE id=$1 AND tenant_id=$2', [p.ot_id, t]) : null;
  const ref = ot ? (ot.origen === 'app' ? String(900000000 + ot.id) : String(ot.origen_id || '')) : '';
  const o = ref ? (((((await dataset(t, 'ots_abiertas')) || {}).filas) || []).find(f => String(f.idOT) === ref) || {}) : {};
  const { emitirPresupuesto } = await import('../archivo/documentos.js');
  const doc = await emitirPresupuesto(tenant, user, p.id).catch(() => null);
  const num = x => { const n = Number(x); return Number.isFinite(n) ? n : 0; };
  const fuera = new Set((Array.isArray(p.sin_trabajo) ? p.sin_trabajo : []).map(String));
  const lineas = (p.lineas || []).filter(l => !l.auto).map((l, i) => ({ i, t: String(l.desc || l.ref || '').trim(), u: num(l.uds) || 1, importe: Math.round(num(l.uds) * num(l.precio) * (1 - num(l.dto) / 100) * 100), mo: l.tipo === 'mo', uid: l.uid || '' }));
  const respuesta = Object.fromEntries(lineas.map(l => [l.i, !fuera.has(String(l.uid))]));
  const crypto2 = await import('node:crypto');
  await q(`UPDATE presupuesto_aceptaciones SET estado='sustituido' WHERE tenant_id=$1 AND pres_id=$2 AND estado='pendiente'`, [t, p.id]);
  const r = await one(`INSERT INTO presupuesto_aceptaciones(tenant_id, token, ot_id, ot_num, matricula, vehiculo, cliente, presupuesto, lineas, base_cent, total_cent, caduca, creado_por, pres_id,
      documentos, condiciones, acepta_condiciones, medio, telefono, estado, respuesta, nombre, comentario, respondido_en, ip, navegador, firma_sha256)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,current_date,$12,$13,$14,$15,$16,$17,$18,'aceptado',$19,$20,$21,now(),$22,$23,$24) RETURNING id`,
    [t, crypto2.randomBytes(18).toString('base64url'), ref, o.NumOT || p.ot_num || '', o.Matricula || p.matricula || '', [o.Marca, o.Modelo].filter(Boolean).join(' ') || p.vehiculo || '', o.NombreCliente || '',
      doc ? doc.numero : String(p.numero), JSON.stringify(lineas), Number(p.base_cent) || 0, Number(p.total_cent) || 0, user ? user.id : null, p.id, JSON.stringify(doc ? [docRef(doc)] : []),
      await condicionesDe(tenant), !!acepto, firma ? 'taller' : 'oficina', String(o.Movil || '').replace(/\D/g, ''), JSON.stringify(respuesta), String(firmante || '').slice(0, 120), String(nota || '').slice(0, 500),
      String(ip || '').slice(0, 60), String(navegador || '').slice(0, 300), firma ? crypto2.createHash('sha256').update(firma).digest('hex') : '']);
  if (ref) setImmediate(() => justificanteYEnvio(tenant, r.id, user).catch(() => {}));
  return r.id;
}

// Ampliación (avería oculta) aceptada → presupuesto de la app ya aceptado con lo aceptado (trabajos, material y albarán)
export async function ampliacionAPresupuesto(tenant, acId) {
  const a = await one('SELECT * FROM presupuesto_aceptaciones WHERE id=$1 AND tenant_id=$2', [acId, tenant.id]);
  if (!a || a.tipo !== 'ampliacion' || a.ampliacion_pres_id || !['aceptado', 'parcial'].includes(a.estado)) return null;
  const ot = Number(a.ot_id) >= 900000000 ? await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='app' AND id=$2", [tenant.id, Number(a.ot_id) - 900000000])
    : await one("SELECT * FROM ots WHERE tenant_id=$1 AND origen='gemicar' AND origen_id=$2", [tenant.id, String(a.ot_id)]);
  const resp = a.respuesta || {};
  const ls = (a.lineas || []).filter(l => resp[l.i] !== false);
  if (!ls.length) return null;
  const { asciiUp } = await import('../materiales/gt.js');
  const lineas = ls.map(l => ({ tipo: l.mo ? 'mo' : 'libre', ref: '', desc: asciiUp(l.t).slice(0, 200), uds: 1, precio: Math.round(Number(l.importe || 0)) / 100, dto: 0, iva: 21, uid: Math.random().toString(36).slice(2, 10) }));
  const base = lineas.reduce((x, l) => x + Math.round(l.precio * 100), 0);
  const evid = { online: true, ampliacion: a.presupuesto, aceptacion_id: Number(a.id), respondido_en: a.respondido_en, ip: a.ip, dispositivo: a.navegador };
  // En una transacción: la ampliación se reserva (FOR UPDATE, una sola vez aunque llegue dos veces a la vez) y el número
  // sale con el mismo bloqueo que los presupuestos nuevos (880000 + taller), así no se repite
  const c = await pool.connect();
  let p;
  try {
    await c.query('BEGIN');
    if ((await c.query('SELECT ampliacion_pres_id FROM presupuesto_aceptaciones WHERE id=$1 FOR UPDATE', [a.id])).rows[0].ampliacion_pres_id) { await c.query('ROLLBACK'); return null; }
    await c.query('SELECT pg_advisory_xact_lock($1)', [880000 + tenant.id]);
    const n = Math.max(Number((await c.query('SELECT COALESCE(max(numero),0)+1 AS n FROM presupuestos_rapidos WHERE tenant_id=$1', [tenant.id])).rows[0].n) || 1, Number(((tenant.config || {}).numeracion || {}).preSiguiente) || 0);
    p = (await c.query(`INSERT INTO presupuestos_rapidos(tenant_id, numero, ot_id, ot_num, matricula, vehiculo, titulo, lineas, base_cent, total_cent, notas, respuesta, respuesta_en, respuesta_nota, respuesta_firmante, respuesta_evidencia, fecha_prevista)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'aceptado',now(),$12,$13,$14,(SELECT prevista::date FROM ots WHERE id=$15::int)) RETURNING id`,
    [tenant.id, n, ot ? ot.id : null, a.ot_num || '', a.matricula || '', a.vehiculo || '', 'Ampliación ' + a.presupuesto, JSON.stringify(lineas), base, Math.round(base * 1.21), a.motivo || '',
      'Aceptada desde el enlace de la ampliación ' + a.presupuesto, a.nombre || '', JSON.stringify(evid), ot ? ot.id : null])).rows[0];
    await c.query('UPDATE presupuesto_aceptaciones SET ampliacion_pres_id=$2 WHERE id=$1', [a.id, p.id]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  await (await import('./trabajos-pre.js')).trabajosDesdePresupuesto(tenant.id, p.id).catch(() => {});
  await (await import('./tras-aceptar.js')).despuesDeAceptar(tenant.id, p.id).catch(() => {});
  return p.id;
}
