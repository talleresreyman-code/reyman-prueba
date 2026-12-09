// Reyman Diag: acceso desde la App Reyman a la app de diagnosis OBD (diag.talleresreyman.es), que va aparte
// (servidor y base de datos propios en el mismo VPS) y comparte con la App Reyman los usuarios y la sesión
// (cookie con dominio .talleresreyman.es, ver auth.js). Aquí: la pestaña que la abre y la búsqueda de OT para Reyman Diag.
import { requiere, requiereApiKey } from '../../auth.js';
import { dataset } from '../taller/routes.js';

export const modulo = { id: 'diag', titulo: 'Diagnosis', corto: 'Diag', icono: 'diag', orden: 28, menu: true, permisos: ['diag.ver'] };

const URL_DIAG = (process.env.DIAG_URL || 'https://diag.talleresreyman.es').replace(/\/$/, '');
const limpia = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

// OT abiertas con el bastidor de la ficha del vehículo (ots_vehiculos) cuando lo hay
export async function otsParaDiag(tenantId) {
  const [d, v] = await Promise.all([dataset(tenantId, 'ots_abiertas'), dataset(tenantId, 'ots_vehiculos')]);
  const fichas = new Map();
  for (const f of ((v && v.filas) || [])) {
    const mat = limpia(f.Matricula || f.MATRICULA);
    const vin = Object.entries(f).find(([k, x]) => /bastidor|vin$/i.test(k) && String(x || '').trim().length >= 11);
    if (mat) fichas.set(mat, vin ? limpia(vin[1]) : '');
  }
  return ((d && d.filas) || []).filter(o => String(o.Estado) === '0').map(o => ({
    ot: String(o.NumOT || o.idOT || ''), id: String(o.idOT || ''), matricula: o.Matricula || '', vin: fichas.get(limpia(o.Matricula)) || '',
    vehiculo: [o.Marca, o.Modelo].filter(Boolean).join(' '), cliente: o.NombreCliente || '', codigoCliente: o.CodigoCliente || '',
    situacion: String(o.idSituacion || ''), telefono: o.Movil || '', averia: o.Averia || '', entrada: o.FechaEntrada || ''
  }));
}

export function registrar(app) {
  // Para el servidor de Reyman Diag (clave de API del taller): OT por bastidor o matrícula
  app.get('/api/diag/ots', { preHandler: requiereApiKey }, async req => {
    const abiertas = await otsParaDiag(req.tenant.id);
    const vin = limpia(req.query.vin), mat = limpia(req.query.matricula);
    const coincidencias = abiertas.filter(o => (vin && o.vin && o.vin === vin) || (mat && limpia(o.matricula) === mat));
    return { ok: true, coincidencias, abiertas };
  });
  // Para la pestaña de la App Reyman
  app.get('/api/diag/acceso', { preHandler: requiere('diag.ver') }, async () => ({ ok: true, url: URL_DIAG }));
}
