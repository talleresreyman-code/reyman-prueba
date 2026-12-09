// Importador de GemiCar → tablas propias de la app (clientes, vehículos, titulares, trabajos, OT, trabajos y líneas de OT).
// Solo LEE lo que manda OFICINA2 (maestros_app.ps1, solo SELECT en GemiCar). Llega por n8n a /api/ingest/datasets/maestro_<tipo>.
// Reglas aprobadas por José el 15/11/2026: docs/DISENO_CLIENTES_VEHICULOS_OT.md (punto 3).
// Cada envío es un lote (≤ 3.000 filas); importar dos veces lo mismo no duplica nada (origen + origen_id).
import { pool, one, q } from '../../db.js';
import { requiere } from '../../auth.js';
import { TIPOS_COMPRAS, despuesCompras } from '../compras/importador.js';
import { TIPOS_MATERIALES, enlazar } from '../materiales/importador.js';
import { TIPOS_HISTORICO } from './historico-gemicar.js';

const ORIGEN = 'gemicar';
const LETRAS = 'TRWAGMYFPDXBNJZSQVHLCKE';

// ---------- Reglas de limpieza ----------
export const limpio = s => String(s == null ? '' : s).trim();
export const mayus = s => limpio(s).toUpperCase().replace(/\s+/g, ' ');
const sinSep = s => limpio(s).toUpperCase().replace(/[\s\-.\/]/g, '');
export const fecha = s => { const t = limpio(s); return /^\d{4}-\d{2}-\d{2}/.test(t) && !t.startsWith('1900') ? t : null; };
export const dia = s => { const f = fecha(s); return f ? f.slice(0, 10) : null; };
export const entero = s => { const n = parseInt(String(s).replace(',', '.'), 10); return Number.isFinite(n) ? n : null; };
export const num = s => { const n = parseFloat(String(s).replace(',', '.')); return Number.isFinite(n) ? n : 0; };
export const si = s => ['1', 'true', 'True', 'TRUE', 's', 'S'].includes(limpio(s));

function cifValido(c) {
  // Letra inicial + 7 dígitos + control (dígito o letra)
  const d = c.slice(1, 8);
  let pares = 0, impares = 0;
  for (let i = 0; i < 7; i++) {
    const n = +d[i];
    if (i % 2 === 1) pares += n; else { const x = n * 2; impares += Math.floor(x / 10) + (x % 10); }
  }
  const ctrl = (10 - ((pares + impares) % 10)) % 10;
  const fin = c[8];
  return fin === String(ctrl) || fin === 'JABCDEFGHI'[ctrl];
}

// NIF: devuelve { nif, tipo, estado } según las reglas aprobadas
export function reglaNif(valor) {
  const s = sinSep(valor);
  if (!s) return { nif: '', tipo: 'sin', estado: 'pendiente' };
  let m;
  if ((m = s.match(/^(\d{8})([A-Z])$/))) return { nif: s, tipo: 'dni', estado: LETRAS[+m[1] % 23] === m[2] ? 'ok' : 'revisar' };
  if ((m = s.match(/^([XYZ])(\d{7})([A-Z])$/))) return { nif: s, tipo: 'nie', estado: LETRAS[+('XYZ'.indexOf(m[1]) + m[2]) % 23] === m[3] ? 'ok' : 'revisar' };
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(s)) return { nif: s, tipo: 'cif', estado: cifValido(s) ? 'ok' : 'revisar' };
  // DNI al que le falta el cero inicial y la letra cuadra → se corrige solo
  if ((m = s.match(/^(\d{6,7})([A-Z])$/))) {
    const n = m[1].padStart(8, '0');
    if (LETRAS[+n % 23] === m[2]) return { nif: n + m[2], tipo: 'dni', estado: 'ok' };
    return { nif: s, tipo: 'dni', estado: 'revisar' };
  }
  // Solo números: se calcula la letra y queda pendiente de verificar
  if ((m = s.match(/^(\d{6,8})$/))) { const n = m[1].padStart(8, '0'); return { nif: n + LETRAS[+n % 23], tipo: 'dni', estado: 'pendiente' }; }
  return { nif: s, tipo: 'otro', estado: 'revisar' };
}

// Teléfonos: el primer móvil va a «movil» (+34…), el primer fijo a «telefono»
export function telefonos(...valores) {
  let movil = '', fijo = '';
  for (const v of valores) {
    let d = String(v || '').replace(/\D/g, '');
    if (d.length === 13 && d.startsWith('0034')) d = d.slice(4);
    if (d.length === 11 && d.startsWith('34')) d = d.slice(2);
    if (d.length !== 9) continue;
    if (/^[67]/.test(d)) { if (!movil) movil = '+34' + d; } else if (/^[89]/.test(d) && !fijo) fijo = d;
  }
  return { movil, telefono: fijo };
}

export function normMatricula(m) {
  const s = sinSep(m);
  const tipo = /^\d{4}[BCDFGHJKLMNPRSTVWXYZ]{3}$/.test(s) ? 'actual'
    : /^[A-Z]{1,2}\d{4}[A-Z]{0,2}$/.test(s) ? 'antigua'
      : /^[EHPRCST]\d{4}[A-Z]{3}$/.test(s) ? 'especial' : 'extranjera';
  return { matricula: s, tipo };
}

// Marcas: equivalencias de partida (la lista se amplía desde la app)
const EQUIVALENCIAS = {
  'MERCEDES': 'MERCEDES-BENZ', 'MERCEDES BENZ': 'MERCEDES-BENZ', 'MB': 'MERCEDES-BENZ',
  'VW': 'VOLKSWAGEN', 'WV': 'VOLKSWAGEN', 'V W': 'VOLKSWAGEN', 'VOLKSWAGUEN': 'VOLKSWAGEN', 'WOLKSWAGEN': 'VOLKSWAGEN',
  'CITROËN': 'CITROEN', 'LAND-ROVER': 'LAND ROVER', 'LANDROVER': 'LAND ROVER', 'ALFA-ROMEO': 'ALFA ROMEO', 'ALFAROMEO': 'ALFA ROMEO', 'ALFA ROMERO': 'ALFA ROMEO',
  'SSANG YONG': 'SSANGYONG', 'MINI COOPER': 'MINI', 'CHEVROLET DAEWOO': 'CHEVROLET', 'CRYSLER': 'CHRYSLER', 'CRYSLER JEEP': 'JEEP',
  'HYUNDAY': 'HYUNDAI', 'MISUB ITSHI': 'MITSUBISHI', 'MISUBISCHI': 'MITSUBISHI', 'MISUBISHI': 'MITSUBISHI', 'MIUSUBISY': 'MITSUBISHI', 'MITSUBISI': 'MITSUBISHI',
  'PORCHE': 'PORSCHE', 'RENAUTL': 'RENAULT', 'RENOULT': 'RENAULT', 'PEUGOT': 'PEUGEOT', 'TOYOTO': 'TOYOTA', 'SKODDA': 'SKODA',
  'JAGUAR LAND ROVER LIMIT': 'JAGUAR', 'JAGUAR LAND ROVER LIMITED': 'JAGUAR', 'MICRO COMPACT CAR': 'SMART', 'FORD-CNG-TECHNIK': 'FORD'
};
// Marcas conocidas: si el texto empieza por una de ellas (p. ej. «AUDI A4», «FORD FIESTA»), se queda la marca
const CONOCIDAS = ['ALFA ROMEO', 'LAND ROVER', 'MERCEDES-BENZ', 'AIXAM', 'AUDI', 'BMW', 'CHEVROLET', 'CHRYSLER', 'CITROEN', 'CUPRA', 'DACIA', 'DAEWOO', 'DAF', 'DODGE', 'DS', 'FIAT', 'FORD',
  'HONDA', 'HYUNDAI', 'INFINITI', 'ISUZU', 'IVECO', 'JAGUAR', 'JEEP', 'KIA', 'LANCIA', 'LEXUS', 'MAN', 'MASERATI', 'MAZDA', 'MG', 'MINI', 'MITSUBISHI', 'NISSAN', 'OPEL', 'PEUGEOT',
  'PORSCHE', 'RENAULT', 'ROVER', 'SAAB', 'SEAT', 'SKODA', 'SMART', 'SSANGYONG', 'SUBARU', 'SUZUKI', 'TESLA', 'TOYOTA', 'VOLKSWAGEN', 'VOLVO', 'BYD', 'MG ROVER'].sort((a, b) => b.length - a.length);
export function normMarca(texto) {
  let n = mayus(texto).replace(/^[^A-Z0-9]+/, '');
  if (!n) return '';
  if (EQUIVALENCIAS[n]) return EQUIVALENCIAS[n];
  for (const [k, v] of Object.entries(EQUIVALENCIAS)) if (n.startsWith(k + ' ') && k.length >= 2) return v;
  for (const b of CONOCIDAS) if (n === b || n.startsWith(b + ' ')) return b === 'MG ROVER' ? 'MG' : b;
  return n;
}
const COMBUSTIBLE = { 1: 'diesel', 2: 'electrico', 3: 'gasolina', 4: 'glp', 5: 'gnc', 6: 'hidrogeno', 7: 'hibrido' };

async function marcaId(c, tenantId, cache, texto) {
  const n = normMarca(texto);
  if (!n) return null;
  if (cache.has(n)) return cache.get(n);
  let r = (await c.query('SELECT id FROM marcas WHERE tenant_id=$1 AND (nombre=$2 OR $2 = ANY(variantes))', [tenantId, n])).rows[0];
  if (!r) r = (await c.query('INSERT INTO marcas(tenant_id, nombre) VALUES ($1,$2) ON CONFLICT (tenant_id, nombre) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id', [tenantId, n])).rows[0];
  // la variante original queda apuntada para la próxima vez
  const orig = mayus(texto);
  if (orig !== n) await c.query('UPDATE marcas SET variantes = array_append(variantes, $3) WHERE tenant_id=$1 AND id=$2 AND NOT ($3 = ANY(variantes))', [tenantId, r.id, orig]);
  cache.set(n, r.id);
  return r.id;
}

// Busca por origen y sigue la cadena de fusiones hasta la ficha que queda
export async function resolver(c, tabla, tenantId, origenId) {
  if (!limpio(origenId)) return null;
  if (tabla === 'ots') { const o = (await c.query('SELECT id FROM ots WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3', [tenantId, ORIGEN, String(origenId)])).rows[0]; return o ? o.id : null; }
  let r = (await c.query(`SELECT id, fusionado_en FROM ${tabla} WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3`, [tenantId, ORIGEN, String(origenId)])).rows[0];
  for (let i = 0; r && r.fusionado_en && i < 10; i++) r = (await c.query(`SELECT id, fusionado_en FROM ${tabla} WHERE id=$1`, [r.fusionado_en])).rows[0];
  return r ? r.id : null;
}
export async function porOrigen(c, tabla, tenantId, origenId) {
  return (await c.query(`SELECT * FROM ${tabla} WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3`, [tenantId, ORIGEN, String(origenId)])).rows[0] || null;
}
// INSERT o UPDATE por origen_id. Devuelve 'nuevo' | 'actualizado'
export async function guardar(c, tabla, tenantId, origenId, datos, existente) {
  const cols = Object.keys(datos);
  if (existente) {
    await c.query(`UPDATE ${tabla} SET ${cols.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1`, [existente.id, ...cols.map(k => datos[k])]);
    return 'actualizado';
  }
  const r = await c.query(`INSERT INTO ${tabla}(tenant_id, origen, origen_id, ${cols.join(', ')}) VALUES ($1,$2,$3,${cols.map((_, i) => '$' + (i + 4)).join(',')}) RETURNING id`, [tenantId, ORIGEN, String(origenId), ...cols.map(k => datos[k])]);
  return { nuevo: r.rows[0].id };
}

// Campos cambiados en la app (taller/fichas.js): si GemiCar no ha tocado la ficha después, se respetan
function respetarApp(datos, marcas, modGemicar) {
  if (!marcas || !marcas.app_editado || !Array.isArray(marcas.app_campos)) return;
  if (modGemicar && modGemicar > marcas.app_editado) return;   // GemiCar la cambió después: manda GemiCar
  for (const k of marcas.app_campos) { delete datos[k]; if (datos.datos_extra) delete datos.datos_extra[k]; }
}
// ---------- Importadores por tipo ----------
async function clientes(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idCliente); if (!id) { res.saltados++; continue; }
    const n = reglaNif(f.CIF);
    const tel = telefonos(f.Telefono, f.Telefono2);
    const nombre = mayus(f.NombreCliente) || 'SIN NOMBRE';
    const generico = /PARTICULAR PARA CITA/i.test(nombre);
    const pais = mayus(f.PaisCliente);
    const datos = {
      codigo: limpio(f.CodigoCliente) || 'G' + id,
      tipo: generico ? 'sin_identificar' : (n.tipo === 'cif' || si(f.TipoPersona) ? 'empresa' : 'particular'),
      nombre, nif: n.nif, nif_tipo: n.tipo, nif_estado: n.estado,
      direccion: mayus(f.DireccionCliente), cp: limpio(f.CPostalCliente), poblacion: mayus(f.PoblacionCliente), provincia: mayus(f.ProvinciaCliente),
      pais: !pais || /^ESPA/.test(pais) ? 'ES' : pais.slice(0, 40),
      movil: tel.movil, telefono: tel.telefono,
      email: /@/.test(f.EmailCliente || '') ? limpio(f.EmailCliente).toLowerCase() : '',
      forma_pago: limpio(f.idFormaPago), iban: sinSep(f.Iban),
      factura_agrupada: si(f.AgruparAlbaranes), bloqueado: si(f.CLIENTEBLOQUEADO),
      observaciones: limpio(f.Observaciones).slice(0, 4000),
      alta_en: fecha(f.FechaAlta) || new Date().toISOString(), modificado_en: new Date().toISOString()
    };
    const ex = await porOrigen(c, 'clientes', t, id);
    if (ex) respetarApp(datos, ex.gemicar, fecha(f.FechaModificacion));
    // el código de cliente puede chocar con otro (cliente dado de alta en la app con ese número)
    if (!ex) {
      const choque = (await c.query('SELECT 1 FROM clientes WHERE tenant_id=$1 AND codigo=$2', [t, datos.codigo])).rows[0];
      if (choque) datos.codigo = 'G' + id;
    }
    const r = await guardar(c, 'clientes', t, id, datos, ex);
    r === 'actualizado' ? res.actualizados++ : res.nuevos++;
    if (n.estado === 'revisar') res.revisar++;
  }
}

async function contactos(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idContacto); const cli = await resolver(c, 'clientes', t, f.idCliente);
    if (!id || !cli) { res.saltados++; continue; }
    const tel = telefonos(f.Movil, f.Telefono);
    const r = await guardar(c, 'cliente_contactos', t, id, { cliente_id: cli, nombre: mayus(f.Nombre), movil: tel.movil, telefono: tel.telefono, email: /@/.test(f.eMail || '') ? limpio(f.eMail).toLowerCase() : '', notas: limpio(f.Comentarios) }, await porOrigen(c, 'cliente_contactos', t, id));
    r === 'actualizado' ? res.actualizados++ : res.nuevos++;
  }
}

// Vehículos: si la matrícula ya está en otro coche activo, se unifica en él (dato más reciente, campo a campo)
async function aplicarAlMaestro(c, maestroId, datos, mod, res) {
  const m = (await c.query('SELECT * FROM vehiculos WHERE id=$1', [maestroId])).rows[0];
  if (!m) return;
  const modM = (m.datos_extra || {}).gemicar_mod || '';
  const masNuevo = (mod || '') >= modM;
  const cambia = {};
  for (const k of ['bastidor', 'marca_id', 'modelo', 'combustible', 'fecha_matriculacion', 'ultima_itv']) {
    const v = datos[k];
    if (v == null || v === '') continue;
    if (m[k] == null || m[k] === '' || masNuevo) cambia[k] = v;
  }
  const extra = { ...(m.datos_extra || {}) };
  for (const [k, v] of Object.entries(datos.datos_extra || {})) if (v && (masNuevo || !extra[k])) extra[k] = v;
  if (masNuevo) extra.gemicar_mod = mod;
  // bastidores distintos (los dos completos): se unifica igual, pero queda para revisar
  if (datos.bastidor && m.bastidor && datos.bastidor.length === 17 && m.bastidor.length === 17 && datos.bastidor !== m.bastidor) {
    const aviso = 'Bastidor distinto al unificar: ' + m.bastidor + ' / ' + datos.bastidor;
    extra.revisar = Array.from(new Set([...(extra.revisar || []), aviso]));
    res.revisar++;
  }
  cambia.datos_extra = extra;
  cambia.modificado_en = new Date().toISOString();
  const cols = Object.keys(cambia);
  await c.query(`UPDATE vehiculos SET ${cols.map((k, i) => `${k}=$${i + 2}`).join(', ')} WHERE id=$1`, [maestroId, ...cols.map(k => cambia[k])]);
}

async function vehiculos(c, t, filas, res) {
  const cache = new Map();
  for (const f of filas) {
    const id = limpio(f.idVehiculo); const mt = normMatricula(f.Matricula);
    if (!id || !mt.matricula) { res.saltados++; continue; }
    const bast = sinSep(f.Bastidor).replace(/[^A-Z0-9]/g, '');
    const mod = fecha(f.FechaModificacion) || fecha(f.FechaAlta) || '';
    const datos = {
      matricula: mt.matricula, matricula_tipo: mt.tipo, bastidor: bast,
      marca_id: await marcaId(c, t, cache, f.Marca), modelo: mayus(f.Modelo),
      combustible: COMBUSTIBLE[limpio(f.idTipoCombustible)] || '',
      fecha_matriculacion: dia(f.FechaVenta), ultima_itv: dia(f.FechaUltimaITV),
      datos_extra: { llave: limpio(f.CodigoLlave), radio: limpio(f.CodigoRadio), color: mayus(f.Color), neumaticos: limpio(f.MedidaNeumatico), motor: limpio(f.NumMotor), gemicar_mod: mod },
      alta_en: fecha(f.FechaAlta) || new Date().toISOString(), modificado_en: new Date().toISOString()
    };
    const ex = await porOrigen(c, 'vehiculos', t, id);
    if (ex && !ex.fusionado_en) {
      const exx = ex.datos_extra || {};
      respetarApp(datos, exx, mod);
      // datos que solo pone la app (plan, marcas de lo cambiado…) no se pierden
      datos.datos_extra = { ...exx, ...datos.datos_extra };
      if (exx.app_editado && !(mod > exx.app_editado)) datos.datos_extra.gemicar_mod = exx.gemicar_mod || mod;
    }
    const otro = (await c.query('SELECT id FROM vehiculos WHERE tenant_id=$1 AND matricula=$2 AND baja_en IS NULL AND fusionado_en IS NULL AND id <> $3', [t, mt.matricula, ex ? ex.id : 0])).rows[0];
    if (ex && ex.fusionado_en) {
      // ya unificado: solo se pasan los datos al coche que queda
      await guardar(c, 'vehiculos', t, id, { ...datos }, ex);
      await aplicarAlMaestro(c, ex.fusionado_en, datos, mod, res);
      res.actualizados++;
    } else if (otro) {
      // matrícula repetida: este registro queda unido al coche que ya existe
      if (ex) await c.query('UPDATE vehiculos SET fusionado_en=$2 WHERE id=$1', [ex.id, otro.id]);
      else await c.query(`INSERT INTO vehiculos(tenant_id, origen, origen_id, matricula, matricula_tipo, bastidor, marca_id, modelo, datos_extra, fusionado_en) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [t, ORIGEN, id, datos.matricula, datos.matricula_tipo, datos.bastidor, datos.marca_id, datos.modelo, datos.datos_extra, otro.id]);
      await aplicarAlMaestro(c, otro.id, datos, mod, res);
      res.unificados++;
    } else {
      const r = await guardar(c, 'vehiculos', t, id, datos, ex);
      r === 'actualizado' ? res.actualizados++ : res.nuevos++;
    }
  }
}

async function titulares(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idVehiculoClientes);
    const veh = await resolver(c, 'vehiculos', t, f.idVehiculo), cli = await resolver(c, 'clientes', t, f.idCliente);
    if (!id || !veh || !cli) { res.saltados++; continue; }
    const baja = si(f.Baja);
    const ex = (await c.query('SELECT * FROM vehiculo_clientes WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3', [t, ORIGEN, id])).rows[0];
    // si ya hay otra relación activa igual (por coches o clientes unificados), esta queda cerrada
    const dup = (await c.query('SELECT id FROM vehiculo_clientes WHERE tenant_id=$1 AND vehiculo_id=$2 AND cliente_id=$3 AND papel=$4 AND hasta IS NULL AND id <> $5', [t, veh, cli, 'titular', ex ? ex.id : 0])).rows[0];
    const hasta = baja || dup ? (ex && ex.hasta) || new Date().toISOString().slice(0, 10) : null;
    if (ex) { await c.query('UPDATE vehiculo_clientes SET vehiculo_id=$2, cliente_id=$3, hasta=$4 WHERE id=$1', [ex.id, veh, cli, hasta]); res.actualizados++; }
    else { await c.query('INSERT INTO vehiculo_clientes(tenant_id, origen, origen_id, vehiculo_id, cliente_id, papel, hasta) VALUES ($1,$2,$3,$4,$5,$6,$7)', [t, ORIGEN, id, veh, cli, 'titular', hasta]); res.nuevos++; }
  }
}

// GemiCar guarda las horas del catálogo como hora del día: 01:25 = 1 h 25 min
const minutosDeHora = s => { const m = limpio(s).match(/(\d{1,2}):(\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : 0; };

async function trabajos(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idTrabajo); if (!id) { res.saltados++; continue; }
    let codigo = limpio(f.Codigo) || 'T' + id;
    const ex = await porOrigen(c, 'trabajos_catalogo', t, id);
    if (!ex && (await c.query('SELECT 1 FROM trabajos_catalogo WHERE tenant_id=$1 AND codigo=$2', [t, codigo])).rows[0]) codigo = codigo + '#' + id;
    const r = await guardar(c, 'trabajos_catalogo', t, id, { codigo: ex ? ex.codigo : codigo, descripcion: mayus(f.Descripcion), minutos: minutosDeHora(f.HorasEstipuladas), precio_cent: Math.round(num(f.Precio) * 100), activo: !si(f.BajaTrabajo) }, ex);
    r === 'actualizado' ? res.actualizados++ : res.nuevos++;
  }
}

async function ots(c, t, filas, res) {
  for (const f of filas) {
    const id = limpio(f.idOT); const numero = entero(f.NumOrden);
    if (!id || numero == null) { res.saltados++; continue; }
    const datos = {
      serie: limpio(f.Serie) || 'A', numero,
      cliente_id: await resolver(c, 'clientes', t, f.idCliente), vehiculo_id: await resolver(c, 'vehiculos', t, f.idVehiculo),
      km: entero(f.Km), entrada: fecha(f.FechaEntrada), prevista: fecha(f.FechaPrevistaEntrega), reparacion: fecha(f.FechaReparacion),
      averia: limpio(f.Averias).slice(0, 8000), observaciones: limpio(f.Observaciones).slice(0, 8000), observaciones_internas: limpio(f.OtrasObservaciones).slice(0, 8000),
      situacion: limpio(f.idSituacionesOt), prioridad: entero(f.PrioridadVehiculoOT) || 0, llave: limpio(f.NumLlave), deposito: limpio(f.Deposito),
      estado: limpio(f.Estado) === '0' ? 'abierta' : 'cerrada', modificado_en: new Date().toISOString()
    };
    if (!datos.cliente_id || !datos.vehiculo_id) res.sin_relacion++;
    const ex = await porOrigen(c, 'ots', t, id);
    // mismo número que otra OT que no viene de GemiCar (creada en la app): no se pisa, queda para revisar
    const choque = (await c.query('SELECT id FROM ots WHERE tenant_id=$1 AND serie=$2 AND numero=$3 AND id <> $4', [t, datos.serie, numero, ex ? ex.id : 0])).rows[0];
    if (choque) { res.saltados++; res.revisar++; continue; }
    const r = await guardar(c, 'ots', t, id, datos, ex);
    r === 'actualizado' ? res.actualizados++ : res.nuevos++;
  }
}

async function otTrabajos(c, t, filas, res) {
  const cat = new Map();
  for (const f of filas) {
    const id = limpio(f.idManoObra); const ot = await resolver(c, 'ots', t, f.idOt);
    if (!id || !ot) { res.saltados++; continue; }
    let trab = null;
    if (limpio(f.idTrabajo)) { if (!cat.has(f.idTrabajo)) cat.set(f.idTrabajo, (await c.query('SELECT id, codigo FROM trabajos_catalogo WHERE tenant_id=$1 AND origen=$2 AND origen_id=$3', [t, ORIGEN, limpio(f.idTrabajo)])).rows[0] || null); trab = cat.get(f.idTrabajo); }
    const r = await guardar(c, 'ot_trabajos', t, id, {
      ot_id: ot, trabajo_id: trab ? trab.id : null, codigo: trab ? trab.codigo : '', descripcion: mayus(f.descripcionTrabajo),
      minutos: entero(f.MinutosDeseados) || entero(f.MinutosFacturados) || 0, estado: limpio(f.Estado) === '1' ? 'hecho' : 'pendiente', orden: entero(f.Prioridad) || 0
    }, await porOrigen(c, 'ot_trabajos', t, id));
    r === 'actualizado' ? res.actualizados++ : res.nuevos++;
  }
}

// Líneas de albarán de cada OT. El lote trae TODAS las líneas de las OT que contiene: las importadas antes que ya no
// vienen (borradas en GemiCar) se dan de baja.
async function otLineas(c, t, filas, res) {
  const vistas = new Map(); // ot_id → [origen_id]
  for (const f of filas) {
    const id = limpio(f.idLinea); const ot = await resolver(c, 'ots', t, f.idOT);
    if (!id || !ot) { res.saltados++; continue; }
    const tipoArt = limpio(f.TipoArticulo).toUpperCase();
    const ref = limpio(f.CodigoArticulo);
    const precio = num(f.Precio);
    const iva = limpio(f.PorcentajeIva) !== '' ? num(f.PorcentajeIva) : (limpio(f.IvaAlbaran) !== '' ? num(f.IvaAlbaran) : 21);
    const oid = 'alb:' + id;
    const r = await guardar(c, 'ot_lineas', t, oid, {
      ot_id: ot, tipo: tipoArt === 'MO' ? 'mano_obra' : (!ref && precio === 0 ? 'libre' : 'material'),
      referencia: ref.toUpperCase(), descripcion: mayus(f.Descripcion), tipo_articulo: tipoArt, unidades: num(f.Unidades), precio_cent: Math.round(precio * 100),
      dto_pct: num(f.Descuento), iva_pct: iva, orden: entero(f.idLinea) || 0, baja_en: null
    }, await porOrigen(c, 'ot_lineas', t, oid));
    r === 'actualizado' ? res.actualizados++ : res.nuevos++;
    if (!vistas.has(ot)) vistas.set(ot, []);
    vistas.get(ot).push(oid);
  }
  for (const [ot, ids] of vistas) {
    const b = await c.query("UPDATE ot_lineas SET baja_en=now() WHERE tenant_id=$1 AND ot_id=$2 AND origen=$3 AND origen_id LIKE 'alb:%' AND baja_en IS NULL AND NOT (origen_id = ANY($4))", [t, ot, ORIGEN, ids]);
    res.bajas += b.rowCount;
  }
}

// ---------- Después de cada lote ----------
// Clientes con el mismo NIF → se unifican en la ficha con la OT más reciente
async function unificarNif(c, t, res) {
  const g = (await c.query(`
    SELECT nif, array_agg(id ORDER BY ult DESC NULLS LAST, id DESC) AS ids FROM (
      SELECT cl.id, cl.nif, (SELECT max(o.entrada) FROM ots o WHERE o.tenant_id=cl.tenant_id AND o.cliente_id=cl.id) AS ult
      FROM clientes cl WHERE cl.tenant_id=$1 AND cl.nif <> '' AND cl.nif_estado <> 'revisar' AND cl.fusionado_en IS NULL AND cl.baja_en IS NULL AND cl.tipo <> 'sin_identificar'
    ) x GROUP BY nif HAVING count(*) > 1`, [t])).rows;
  for (const { ids } of g) {
    const [queda, ...resto] = ids;
    await c.query('UPDATE clientes SET fusionado_en=$2 WHERE id = ANY($1)', [resto, queda]);
    await c.query('UPDATE ots SET cliente_id=$2 WHERE tenant_id=$3 AND cliente_id = ANY($1)', [resto, queda, t]);
    await c.query('UPDATE vehiculo_clientes SET cliente_id=$2 WHERE tenant_id=$3 AND cliente_id = ANY($1) AND NOT EXISTS (SELECT 1 FROM vehiculo_clientes v2 WHERE v2.tenant_id=vehiculo_clientes.tenant_id AND v2.vehiculo_id=vehiculo_clientes.vehiculo_id AND v2.cliente_id=$2 AND v2.papel=vehiculo_clientes.papel AND v2.hasta IS NULL)', [resto, queda, t]);
    await c.query("UPDATE vehiculo_clientes SET hasta=current_date WHERE tenant_id=$2 AND cliente_id = ANY($1) AND hasta IS NULL", [resto, t]);
    await c.query('UPDATE cliente_contactos SET cliente_id=$2 WHERE tenant_id=$3 AND cliente_id = ANY($1)', [resto, queda, t]);
    res.unificados += resto.length;
  }
}
// Últimos km de cada coche, de su OT más reciente
async function kmVehiculos(c, t) {
  await c.query(`UPDATE vehiculos v SET km_ultimo=x.km, km_fecha=x.entrada::date FROM (
      SELECT DISTINCT ON (vehiculo_id) vehiculo_id, km, entrada FROM ots WHERE tenant_id=$1 AND vehiculo_id IS NOT NULL AND km > 0 AND entrada IS NOT NULL ORDER BY vehiculo_id, entrada DESC
    ) x WHERE v.id=x.vehiculo_id AND v.tenant_id=$1 AND (v.km_fecha IS NULL OR v.km_fecha <= x.entrada::date)`, [t]);
}

const TIPOS = { clientes, contactos, vehiculos, titulares, trabajos, ots, ot_trabajos: otTrabajos, ot_lineas: otLineas, ...TIPOS_COMPRAS, ...TIPOS_MATERIALES, ...TIPOS_HISTORICO };

export async function importarMaestro(tenantId, tipo, filas) {
  const fn = TIPOS[tipo];
  if (!fn) return { ok: false, error: 'Tipo desconocido: ' + tipo };
  // GemiCar apagado: ya no entra nada de OT (las abiertas son de la app); el resto (histórico) aún se acepta
  if (['ots', 'ot_trabajos', 'ot_lineas'].includes(tipo) && await (await import('./routes.js')).gemicarApagado(tenantId))
    return { ok: true, tipo, filas: (filas || []).length, nuevos: 0, actualizados: 0, ignorado: 'GemiCar apagado' };
  if (!Array.isArray(filas) || !filas.length) return { ok: false, error: 'Sin filas' };
  if (filas.length > 5000) return { ok: false, error: 'Lote demasiado grande (máximo 5.000 filas)' };
  const res = { tipo, filas: filas.length, nuevos: 0, actualizados: 0, unificados: 0, revisar: 0, saltados: 0, sin_relacion: 0, bajas: 0 };
  const c = await pool.connect();
  const t0 = Date.now();
  try {
    await c.query('BEGIN');
    await fn(c, tenantId, filas, res);
    if (tipo === 'clientes' || tipo === 'ots') await unificarNif(c, tenantId, res);
    if (tipo === 'ots') { await kmVehiculos(c, tenantId); res.ot_compras = (await (await import('../compras/auto.js')).pendientesOT(c, tenantId)).lineas; }
    if (TIPOS_COMPRAS[tipo] || tipo === 'ot_lineas') await despuesCompras(c, tenantId, tipo, res);
    // materiales: enlace de las líneas de compra y venta con su material (y alta de los que faltan)
    if (['articulos', 'albaranes_prov_lineas', 'ot_lineas'].includes(tipo)) res.materiales_creados = (await enlazar(c, tenantId)).creados;
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    c.release();
    return { ok: false, tipo, error: e.message };
  }
  c.release();
  res.segundos = Math.round((Date.now() - t0) / 100) / 10;
  // Resumen de la última importación de cada tipo (Ajustes → Importación de GemiCar)
  await q(`INSERT INTO datasets(tenant_id, clave, filas, recibido_en) VALUES ($1,'importacion_maestros', jsonb_build_array($2::jsonb), now())
    ON CONFLICT (tenant_id, clave) DO UPDATE SET filas = (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM jsonb_array_elements(datasets.filas) e WHERE e->>'tipo' <> $3) || jsonb_build_array($2::jsonb), recibido_en=now()`,
    [tenantId, JSON.stringify({ ...res, fecha: new Date().toISOString() }), tipo]);
  return { ok: true, ...res };
}

// Totales y lo que queda por revisar (para Ajustes y para la pantalla «Datos por revisar»)
export async function estadoImportacion(tenantId) {
  const d = await one("SELECT filas FROM datasets WHERE tenant_id=$1 AND clave='importacion_maestros'", [tenantId]);
  const tot = await one(`SELECT
      (SELECT count(*) FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL) AS clientes,
      (SELECT count(*) FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NOT NULL) AS clientes_unificados,
      (SELECT count(*) FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND nif_estado='revisar') AS nif_revisar,
      (SELECT count(*) FROM clientes WHERE tenant_id=$1 AND fusionado_en IS NULL AND nif_estado='pendiente' AND nif <> '') AS nif_pendiente,
      (SELECT count(*) FROM vehiculos WHERE tenant_id=$1 AND fusionado_en IS NULL) AS vehiculos,
      (SELECT count(*) FROM vehiculos WHERE tenant_id=$1 AND fusionado_en IS NOT NULL) AS vehiculos_unificados,
      (SELECT count(*) FROM vehiculos WHERE tenant_id=$1 AND fusionado_en IS NULL AND datos_extra ? 'revisar') AS vehiculos_revisar,
      (SELECT count(*) FROM marcas WHERE tenant_id=$1) AS marcas,
      (SELECT count(*) FROM ots WHERE tenant_id=$1) AS ots,
      (SELECT count(*) FROM ots WHERE tenant_id=$1 AND estado='abierta') AS ots_abiertas,
      (SELECT count(*) FROM ot_lineas WHERE tenant_id=$1 AND baja_en IS NULL) AS ot_lineas`, [tenantId]);
  return { ultimas: (d && d.filas) || [], totales: tot };
}

// Ajustes → «Importación de GemiCar»: totales y última importación de cada tipo
export function registrarImportador(app) {
  app.get('/api/taller/importacion', { preHandler: requiere('admin.taller') }, async req => ({ ok: true, ...await estadoImportacion(req.tenant.id) }));
}
