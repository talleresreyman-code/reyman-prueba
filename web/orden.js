// Hoja para ordenar una lista (▲▼, quitar, poner, ocultar): la barra de abajo (app.js) y las pestañas de la OT (taller.js).
// Lista ordenable (▲▼ y quitar/poner/ocultar) que usan la barra de abajo y las pestañas de la OT
export function hojaOrden({ api, toast, esc, admin = false }, { titulo, nota, items, abajo, ocultos = [], max = 0, conOcultar = true, restoTxt = 'En «Más»', alGuardar, alRol }) {
  // items: [{ id, t, ic }]; abajo: ids elegidos en orden; ocultos: ids ocultos
  let A = abajo.filter(id => items.some(x => x.id === id)), O = ocultos.filter(id => items.some(x => x.id === id) && !A.includes(id));
  const capa = document.createElement('div'); capa.className = 'pa-hoja hoja-orden';
  const fila = (x, zona, i) => '<div class="ho-fila' + (zona === 'o' ? ' off' : '') + '"><span class="ic">' + (x.ic || '') + '</span><span class="tx">' + esc(x.t) + '</span>' +
    (zona === 'a' ? '<button class="bt sec mini" data-houp="' + i + '"' + (i ? '' : ' disabled') + '>▲</button><button class="bt sec mini" data-hodown="' + i + '"' + (i < A.length - 1 ? '' : ' disabled') + '>▼</button><button class="bt sec mini" data-hoquita="' + x.id + '" title="Quitar">✕</button>'
      : zona === 'm' ? '<button class="bt sec mini" data-hopon="' + x.id + '">➕</button>' + (conOcultar ? '<button class="bt sec mini" data-hooculta="' + x.id + '" title="Ocultar">🙈</button>' : '')
      : '<button class="bt sec mini" data-homuestra="' + x.id + '" title="Volver a enseñar">👁</button>') + '</div>';
  const pintar = () => {
    const resto = items.filter(x => !A.includes(x.id) && !O.includes(x.id));
    capa.innerHTML = '<div><div class="mm-cab"><h3>' + esc(titulo) + '</h3><button class="bt sec" data-hocerrar="1">✕</button></div>' + (nota ? '<small class="mm-nota">' + nota + '</small>' : '') +
      '<div class="otf-tit">En este orden' + (max ? ' <small>(' + A.length + ' de ' + max + ')</small>' : '') + '</div>' + (A.map((id, i) => fila(items.find(x => x.id === id), 'a', i)).join('') || '<div class="vacio" style="padding:8px">Ninguno</div>') +
      (resto.length ? '<div class="otf-tit">' + esc(restoTxt) + '</div>' + resto.map(x => fila(x, 'm')).join('') : '') +
      (O.length ? '<div class="otf-tit">Ocultos</div>' + O.map(id => fila(items.find(x => x.id === id), 'o')).join('') : '') +
      '<button class="bt pri" data-hook="1" style="width:100%;margin-top:10px">💾 Guardar</button>' +
      '<button class="bt sec" data-horol="1" style="width:100%;margin-top:6px">↩️ Volver al de mi rol</button>' +
      (alRol && admin ? '<div class="otf-tit">Administración</div><div style="display:flex;gap:6px"><select id="hoRol" style="flex:1"><option value="">Rol…</option></select><button class="bt sec" data-hofijar="1">Fijar para ese rol</button></div><small class="mm-nota">Será el orden de quien tenga ese rol y no haya cambiado el suyo.</small>' : '') + '</div>';
    const sel = capa.querySelector('#hoRol');
    if (sel) api('GET', '/api/admin/usuarios').then(r => { if (r && r.ok) sel.innerHTML = '<option value="">Rol…</option>' + r.roles.map(x => '<option value="' + esc(x.clave) + '">' + esc(x.nombre) + '</option>').join(''); }).catch(() => {});
  };
  pintar();
  capa.addEventListener('click', async e => {
    let t;
    if (e.target === capa || e.target.closest('[data-hocerrar]')) return capa.remove();
    if ((t = e.target.closest('[data-houp]'))) { const i = +t.dataset.houp; [A[i - 1], A[i]] = [A[i], A[i - 1]]; return pintar(); }
    if ((t = e.target.closest('[data-hodown]'))) { const i = +t.dataset.hodown; [A[i + 1], A[i]] = [A[i], A[i + 1]]; return pintar(); }
    if ((t = e.target.closest('[data-hoquita]'))) { A = A.filter(id => id !== t.dataset.hoquita); return pintar(); }
    if ((t = e.target.closest('[data-hopon]'))) { if (max && A.length >= max) return toast('Como mucho ' + max + '. Quita uno antes.'); A.push(t.dataset.hopon); return pintar(); }
    if ((t = e.target.closest('[data-hooculta]'))) { O.push(t.dataset.hooculta); return pintar(); }
    if ((t = e.target.closest('[data-homuestra]'))) { O = O.filter(id => id !== t.dataset.homuestra); return pintar(); }
    if (e.target.closest('[data-hook]')) { if (await alGuardar(A, O)) { capa.remove(); toast('Guardado'); } return; }
    if (e.target.closest('[data-horol]')) { if (await alGuardar(null, null)) { capa.remove(); toast('Vuelves al orden de tu rol'); } return; }
    if (e.target.closest('[data-hofijar]')) {
      const rol = (capa.querySelector('#hoRol') || {}).value; if (!rol) return toast('Elige el rol');
      const r = await alRol(rol, A, O); toast(r && r.ok ? r.msg : (r && r.error) || 'No se pudo');
    }
  });
  document.body.appendChild(capa);
}
