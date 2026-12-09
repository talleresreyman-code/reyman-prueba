// Campos de las fichas (25/11/2026): «🧩 Más datos» de un cliente, coche, proveedor o material, y la hoja para crear los campos.
const NOMBRE = { cliente: 'Clientes', vehiculo: 'Vehículos', proveedor: 'Proveedores', material: 'Materiales' };
const TIPO = { texto: 'Texto', numero: 'Número', fecha: 'Fecha', sino: 'Sí / No', lista: 'Lista de opciones' };
const capaNueva = () => { const c = document.createElement('div'); c.className = 'pa-hoja'; document.body.appendChild(c); return c; };

// Rellenar los campos propios de una ficha
export async function hojaCamposFicha({ api, esc, toast }, ent, id, titulo = '') {
  const r = await api('GET', '/api/campos-fichas/' + ent + '/' + id).catch(() => null);
  if (!r || !r.ok) return toast((r && r.error) || 'No se pudieron cargar los datos', 'err');
  const capa = capaNueva();
  const campo = c => {
    const v = r.valores[c.k], dis = r.puede ? '' : ' disabled', id_ = 'cf_' + c.k;
    const et = esc(c.t) + (c.obligatorio ? ' *' : '');
    if (c.tipo === 'sino') return '<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="' + id_ + '"' + (v ? ' checked' : '') + dis + ' style="width:20px;height:20px">' + et + '</label>';
    if (c.tipo === 'lista') return '<label>' + et + '<select id="' + id_ + '"' + dis + '><option value="">—</option>' + (c.opciones || []).map(o => '<option' + (v === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select></label>';
    const tp = c.tipo === 'fecha' ? 'date' : 'text', im = c.tipo === 'numero' ? ' inputmode="decimal"' : '';
    return '<label>' + et + '<input type="' + tp + '" id="' + id_ + '" value="' + esc(v == null ? '' : String(v).replace('.', c.tipo === 'numero' ? ',' : '.')) + '"' + im + dis + '></label>';
  };
  capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">🧩 Más datos' + (titulo ? ' · ' + esc(titulo) : '') + '</h3><button class="bt sec mini" data-cfx="1">✕</button></div>' +
    (r.campos.length ? '<div class="form">' + r.campos.map(campo).join('') + '</div>' + (r.puede ? '<button class="bt pri" data-cfok="1" style="width:100%;margin-top:10px">💾 Guardar</button>' : '')
      : '<div class="vacio" style="padding:14px">Todavía no hay campos propios para esta ficha.<br><small>Se crean en 👥 Clientes → «🧩 Campos de las fichas».</small></div>') + '</div>';
  capa.addEventListener('click', async e => {
    if (e.target === capa || e.target.closest('[data-cfx]')) return capa.remove();
    if (!e.target.closest('[data-cfok]')) return;
    const valores = {};
    for (const c of r.campos) { const x = capa.querySelector('#cf_' + c.k); valores[c.k] = c.tipo === 'sino' ? x.checked : x.value.trim(); }
    const g = await api('PUT', '/api/campos-fichas/' + ent + '/' + id, { valores }).catch(() => ({ ok: false, error: 'Sin conexión' }));
    if (!g.ok) return toast(g.error || 'No se pudo guardar', 'err');
    toast('Guardado'); capa.remove();
  });
}

// Crear y ordenar los campos de cada ficha (administración y oficina)
export async function hojaDefinirCampos({ api, esc, toast }) {
  const r = await api('GET', '/api/campos-fichas').catch(() => null);
  if (!r || !r.ok) return toast((r && r.error) || 'No se pudo abrir', 'err');
  if (!r.puedeDefinir) return toast('Solo administración y oficina crean campos', 'err');
  const capa = capaNueva();
  let ent = 'cliente';
  const lista = JSON.parse(JSON.stringify(r.campos));
  const pintar = () => {
    const l = lista[ent];
    capa.innerHTML = '<div><div style="display:flex;align-items:center;gap:8px"><h3 style="flex:1">🧩 Campos de las fichas</h3><button class="bt sec mini" data-dfx="1">✕</button></div>' +
      '<small style="color:var(--mut)">Datos propios que se guardan en cada ficha (salen en «🧩 Más datos» y se pueden buscar). La app no hace nada automático con ellos.</small>' +
      '<div class="chips" style="margin:8px 0">' + Object.keys(NOMBRE).map(k => '<button class="chip' + (k === ent ? ' on' : '') + '" data-dfe="' + k + '">' + NOMBRE[k] + ' (' + lista[k].length + ')</button>').join('') + '</div>' +
      '<div class="lista">' + (l.map((c, i) => '<div class="fila" style="flex-wrap:wrap;gap:6px">' +
        '<input data-dft="' + i + '" value="' + esc(c.t) + '" placeholder="Nombre del campo" style="flex:2;min-width:140px">' +
        '<select data-dftp="' + i + '" style="flex:1;min-width:110px">' + Object.entries(TIPO).map(([k, t]) => '<option value="' + k + '"' + (c.tipo === k ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
        (c.tipo === 'lista' ? '<input data-dfo="' + i + '" value="' + esc((c.opciones || []).join(', ')) + '" placeholder="Opciones, separadas por comas" style="flex:3;min-width:180px">' : '') +
        '<label style="display:flex;gap:4px;align-items:center;font-size:12px"><input type="checkbox" data-dfob="' + i + '"' + (c.obligatorio ? ' checked' : '') + '>Obligatorio</label>' +
        '<label style="display:flex;gap:4px;align-items:center;font-size:12px"><input type="checkbox" data-dfof="' + i + '"' + (c.oficina ? ' checked' : '') + '>Solo oficina</label>' +
        '<button class="bt sec mini" data-dfm="' + i + '|-1"' + (i ? '' : ' disabled') + '>▲</button><button class="bt sec mini" data-dfm="' + i + '|1"' + (i < l.length - 1 ? '' : ' disabled') + '>▼</button>' +
        '<button class="bt sec mini" data-dfq="' + i + '">🗑</button></div>').join('') || '<div class="vacio" style="padding:10px">Ningún campo todavía.</div>') + '</div>' +
      '<button class="bt sec" data-dfn="1" style="width:100%;margin-top:8px">➕ Añadir campo</button>' +
      '<button class="bt pri" data-dfok="1" style="width:100%;margin-top:8px">💾 Guardar los campos de ' + NOMBRE[ent] + '</button>' +
      '<small style="display:block;color:var(--mut);margin-top:6px">Si quitas un campo, los datos ya escritos no se borran: vuelven a salir si lo creas otra vez con el mismo nombre.</small></div>';
  };
  const leer = () => {
    capa.querySelectorAll('[data-dft]').forEach(x => { lista[ent][+x.dataset.dft].t = x.value; });
    capa.querySelectorAll('[data-dfo]').forEach(x => { lista[ent][+x.dataset.dfo].opciones = x.value.split(',').map(s => s.trim()).filter(Boolean); });
  };
  capa.addEventListener('change', e => {
    const tp = e.target.closest('[data-dftp]'); if (tp) { leer(); lista[ent][+tp.dataset.dftp].tipo = tp.value; return pintar(); }
    const ob = e.target.closest('[data-dfob]'); if (ob) lista[ent][+ob.dataset.dfob].obligatorio = ob.checked;
    const of = e.target.closest('[data-dfof]'); if (of) lista[ent][+of.dataset.dfof].oficina = of.checked;
  });
  capa.addEventListener('click', async e => {
    let t;
    if (e.target === capa || e.target.closest('[data-dfx]')) return capa.remove();
    if ((t = e.target.closest('[data-dfe]'))) { leer(); ent = t.dataset.dfe; return pintar(); }
    if (e.target.closest('[data-dfn]')) { leer(); lista[ent].push({ t: '', tipo: 'texto' }); pintar(); const xs = capa.querySelectorAll('[data-dft]'); if (xs.length) xs[xs.length - 1].focus(); return; }
    if ((t = e.target.closest('[data-dfq]'))) { leer(); lista[ent].splice(+t.dataset.dfq, 1); return pintar(); }
    if ((t = e.target.closest('[data-dfm]'))) { leer(); const [i, d] = t.dataset.dfm.split('|').map(Number), j = i + d, l = lista[ent]; [l[i], l[j]] = [l[j], l[i]]; return pintar(); }
    if (e.target.closest('[data-dfok]')) {
      leer();
      const g = await api('PUT', '/api/campos-fichas/' + ent, { campos: lista[ent].filter(c => String(c.t || '').trim()) }).catch(() => ({ ok: false, error: 'Sin conexión' }));
      if (!g.ok) return toast(g.error || 'No se pudo guardar', 'err');
      lista[ent] = g.campos; toast('Campos de ' + NOMBRE[ent] + ' guardados'); pintar();
    }
  });
  pintar();
}
