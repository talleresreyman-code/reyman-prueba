// 🤖 Consultar la avería a Claude (03/12/2026): desde la pestaña Diagnosis de la OT, prepara la consulta técnica con los datos
// del coche, la avería, las notas y trabajos de la OT y el texto de los informes de Autel, la copia al portapapeles y abre el chat
// de Claude que use el taller (p. ej. el proyecto «REYMAN - Averías»; el enlace se guarda en este dispositivo).
// Sin coste para la app: la consulta va por la cuenta de Claude de quien la hace, no por llamarIA.
import { esc } from './lib.js';

const CLAVE = 'rey_consulta_ia_url';
const PDFJS = '/vendor/pdfjs/';
let pdfjs = null;
function cargarPdfjs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (pdfjs) return pdfjs;
  pdfjs = new Promise((ok, ko) => {
    const s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = () => { pdfjs = null; ko(new Error('sin pdf.js')); };
    document.head.appendChild(s);
  });
  return pdfjs;
}
const leer = () => { try { return localStorage.getItem(CLAVE) || ''; } catch (e) { return ''; } };
const guardar = v => { try { localStorage.setItem(CLAVE, v); } catch (e) {} };

// Texto de un PDF (por líneas), como mucho «max» caracteres
export async function textoPdf(url, max) {
  const lib = await cargarPdfjs();
  const doc = await lib.getDocument({ url, withCredentials: true }).promise;
  let txt = '';
  for (let p = 1; p <= doc.numPages && txt.length < max; p++) {
    const c = await (await doc.getPage(p)).getTextContent();
    let y = null, linea = '';
    for (const it of c.items) {
      const yy = Math.round(it.transform[5]);
      if (y !== null && Math.abs(yy - y) > 2) { if (linea.trim()) txt += linea.replace(/\s+/g, ' ').trim() + '\n'; linea = ''; }
      linea += it.str + ' '; y = yy;
    }
    if (linea.trim()) txt += linea.replace(/\s+/g, ' ').trim() + '\n';
  }
  return txt.length > max ? txt.slice(0, max) + '\n[… informe recortado]' : txt;
}

const fecha = s => { const m = String(s || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };

// o: la OT de /api/taller; ficha: /api/taller/:ot/ficha; autel: lista de informes de la OT
export async function consultarIA(ctx, o, ficha, autel) {
  const capa = document.createElement('div'); capa.className = 'pa-hoja'; capa.style.zIndex = 60;
  capa.innerHTML = '<div><h3>🤖 Consulta técnica a Claude</h3><div id="ciaCuerpo" class="vacio" style="padding:14px">Preparando la consulta' + (autel && autel.length ? ' y leyendo los informes de Autel' : '') + '…</div>' +
    '<button class="bt sec" data-ciax="1" style="width:100%;margin-top:8px">Cerrar</button></div>';
  document.body.appendChild(capa);
  capa.addEventListener('click', e => { if (e.target === capa || e.target.closest('[data-ciax]')) capa.remove(); });

  const v = (ficha && ficha.vehiculo) || {};
  const campo = re => (((o.vehiculo && o.vehiculo.campos) || []).find(c => re.test(c.t)) || {}).v || '';
  const l = [];
  l.push('Consulta técnica de taller. Usa la skill diagnostico-reyman: causas probables por orden, comprobaciones para acotar la avería, casos documentados en este código de motor y, si procede, reparación y piezas.');
  l.push('');
  l.push('## Vehículo');
  l.push('- Matrícula: ' + (o.mat || v.matricula || ''));
  l.push('- Marca y modelo: ' + [v.marca || o.marca, v.modelo || o.modelo, v.version].filter(Boolean).join(' '));
  const motor = v.motor_codigo || v.motor || campo(/motor/i);
  if (motor) l.push('- Motor: ' + motor);
  if (v.combustible) l.push('- Combustible: ' + v.combustible);
  const vin = v.bastidor || campo(/bastidor|vin/i);
  if (vin) l.push('- Bastidor (VIN): ' + vin);
  if (v.fecha_matriculacion) l.push('- Matriculación: ' + fecha(v.fecha_matriculacion));
  const km = o.kmEntrada || o.km || v.km_ultimo;
  if (km) l.push('- Km: ' + Number(km).toLocaleString('de-DE'));
  l.push('');
  l.push('## Avería / lo que pide el cliente');
  l.push(String(o.averia || '(sin descripción)').trim());
  const notas = (o.notas || []).filter(n => n.texto);
  if (notas.length) { l.push(''); l.push('## Notas del taller'); notas.forEach(n => l.push('- ' + (n.quien ? n.quien + ': ' : '') + String(n.texto).trim())); }
  if ((o.trabajos || []).length) { l.push(''); l.push('## Trabajos de la OT'); o.trabajos.forEach(t => l.push('- ' + t.t + (t.terminado ? ' (hecho)' : ''))); }
  const vis = ((ficha && ficha.visitas) || []).filter(x => !x.esta).slice(0, 6);
  if (vis.length) { l.push(''); l.push('## Últimas visitas'); vis.forEach(x => l.push('- ' + fecha(x.entrada) + (x.km ? ' · ' + Number(x.km).toLocaleString('de-DE') + ' km' : '') + ' · ' + [x.averia, x.trabajos].filter(Boolean).join(' · ').replace(/\s+/g, ' ').slice(0, 160))); }
  // Informes de Autel: el texto de los 2 más recientes
  const avisos = [];
  for (const a of (autel || []).slice(0, 2)) {
    try {
      const t = await textoPdf('/api/taller/' + encodeURIComponent(o.id) + '/autel/' + encodeURIComponent(a.id) + '/ver?n=' + encodeURIComponent(a.nombre || 'Autel.pdf'), 7000);
      if (t.trim()) { l.push(''); l.push('## Diagnosis Autel · ' + (a.tipo || 'Informe') + (a.fecha ? ' · ' + fecha(a.fecha) : '')); l.push(t.trim()); }
    } catch (e) { avisos.push('No se pudo leer «' + (a.nombre || 'informe') + '»'); }
  }
  l.push(''); l.push('## Mi pregunta'); l.push('');
  const texto = l.join('\n');

  const url = leer();
  const c = capa.querySelector('#ciaCuerpo'); c.className = ''; c.style.padding = '0';
  c.innerHTML = (avisos.length ? '<div class="otf-estado tarde" style="margin-bottom:6px"><div>⚠️ ' + avisos.map(esc).join('<br>') + '</div></div>' : '') +
    '<small style="color:var(--mut)">Escribe tu pregunta al final. Al pulsar el botón se copia todo y se abre Claude: allí pega con Ctrl+V (en el móvil, mantén pulsado → Pegar).</small>' +
    '<textarea id="ciaTxt" rows="14" style="width:100%;margin-top:6px;font-size:13px;font-family:ui-monospace,Menlo,Consolas,monospace">' + esc(texto) + '</textarea>' +
    '<label class="rcp-l" style="margin-top:6px">Enlace del chat de Claude (p. ej. el proyecto «REYMAN - Averías»)<input id="ciaUrl" placeholder="https://claude.ai/project/…" value="' + esc(url) + '"></label>' +
    '<button class="bt pri" data-ciaok="1" style="width:100%;margin-top:8px">📋 Copiar y abrir Claude</button>';
  const ta = c.querySelector('#ciaTxt');
  setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollTop = ta.scrollHeight; }, 50);
  c.querySelector('[data-ciaok]').addEventListener('click', () => {
    let u = c.querySelector('#ciaUrl').value.trim() || 'https://claude.ai/new';
    if (!/^https:\/\/claude\.ai\//.test(u)) return ctx.toast('El enlace tiene que ser de claude.ai');
    guardar(u);
    const t = ta.value;
    // en un chat nuevo, Claude acepta el texto en el enlace (?q=); en un proyecto se pega
    const abre = /claude\.ai\/new\/?$/.test(u) && t.length < 6000 ? u.replace(/\/$/, '') + '?q=' + encodeURIComponent(t) : u;
    // primero se copia (con la app delante) y luego se abre Claude
    let copiado = false;
    ta.select(); try { copiado = document.execCommand('copy'); } catch (e) {}
    try { navigator.clipboard.writeText(t).catch(() => {}); copiado = true; } catch (e) {}
    window.open(abre, '_blank', 'noopener');
    ctx.toast(copiado ? '📋 Consulta copiada: pégala en Claude' : 'No se pudo copiar: selecciona el texto y cópialo');
    if (copiado) capa.remove();
  });
}
