// ✍️ Puesto de firma (24/11/2026; motor en segundo plano desde el 25/11/2026): panel del puesto de firma con la Wacom STU.
// Desde el 01/12/2026 también un móvil, iPad o tablet puede ser puesto de firma (se firma con el dedo).
// El trabajo lo hace firma-puesto.js, que sigue funcionando aunque se cierre esta pantalla, se cambie de pestaña o se
// minimice Chrome, mientras haya cualquier pestaña de la app abierta en el PC. Aquí se activa el puesto en este PC
// (una vez), se ve el estado de SigCaptX y la Wacom, la firma en directo, las últimas firmas y se hace la prueba.
import { hora } from '../lib.js';
import { estadoPuesto as st, suscribir, ponerVista, activarPuesto, cambiarNombre, cancelarActual, comprobarAhora, probar, ESTADOS } from '../firma-puesto.js';

export default {
  async mount(el, ctx) {
    const { esc } = ctx;
    el.innerHTML = '<style>' +
      '.fp-cab{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}.fp-cab>div{background:var(--card);border-radius:12px;padding:10px 12px;flex:1 1 200px}' +
      '.fp-cab small{color:var(--mut);display:block}.fp-act{background:var(--card);border-radius:14px;padding:16px;margin-bottom:12px}' +
      '.fp-act h2{margin:0 0 4px;font-size:22px}.fp-txt{white-space:pre-wrap;margin:8px 0;font-size:16px}' +
      '.fp-vista{position:relative;display:inline-block;max-width:100%;border:2px solid var(--line);border-radius:8px;background:#fff;line-height:0}' +
      '.fp-vista canvas{width:640px;max-width:100%;height:auto}.fp-vista canvas+canvas{position:absolute;left:0;top:0}' +
      '.fp-aviso{color:var(--rojo);font-weight:700;min-height:1.4em}.fp-ult .fila{display:flex;gap:8px;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line)}' +
      '.fp-ok{color:var(--verde)}.fp-mal{color:var(--rojo)}.fp-lista{margin:6px 0 0;padding-left:20px}.fp-lista li{margin:4px 0}</style>' +
      '<div class="fp-cab" id="fpCab"></div><div id="fpAct"></div><div class="fp-ult" id="fpUlt"></div>';
    const $ = id => el.querySelector('#' + id);
    let firmandoId = null;   // para no repintar la vista en directo mientras se firma

    // vista en el monitor: la misma pantalla de la Wacom (al doble) y la tinta encima
    const vista = {
      botones: null,
      empezar(fondo) {
        const caja = $('fpVista'); if (!caja) return;
        const W = fondo.width, H = fondo.height, k = 2;
        const a = document.createElement('canvas'); a.width = W * k; a.height = H * k;
        a.getContext('2d').drawImage(fondo, 0, 0, W * k, H * k);
        const b = document.createElement('canvas'); b.width = W * k; b.height = H * k;
        caja.innerHTML = ''; caja.appendChild(a); caja.appendChild(b);
        this.g = b.getContext('2d'); this.g.lineWidth = 2.4; this.g.lineCap = 'round'; this.g.strokeStyle = '#1a4fd6';
        this.W = W * k; this.H = H * k; this.btnY = Math.floor(H * 6 / 7) * k;
        b.style.cursor = 'pointer';
        b.onclick = e => {   // botones de la pantalla también con el ratón
          const r = b.getBoundingClientRect(), x = (e.clientX - r.left) * this.W / r.width, y = (e.clientY - r.top) * this.H / r.height;
          if (y < this.btnY || !this.botones) return;
          const i = x < this.W - 2 * Math.floor(this.W / 3) ? 0 : x < this.W - Math.floor(this.W / 3) ? 1 : 2;
          this.botones(i);
        };
      },
      punto(x, y, nuevo) { if (!this.g) return; if (nuevo) { this.g.beginPath(); this.g.moveTo(x * this.W, y * this.H); } else { this.g.lineTo(x * this.W, y * this.H); this.g.stroke(); } },
      borrar() { if (this.g) this.g.clearRect(0, 0, this.W, this.H); },
      aviso(txt) { const a = $('fpAviso'); if (a) { a.textContent = txt; setTimeout(() => { if (a.textContent === txt) a.textContent = ''; }, 3000); } }
    };

    function pintarCab() {
      const ok = v => v ? '<b class="fp-ok">✅</b>' : '<b class="fp-mal">❌</b>';
      if (st.activo && st.tipo === 'pantalla') {
        $('fpCab').innerHTML = '<div><small>Este dispositivo</small><b>' + esc(st.puesto) + '</b> <button class="bt sec" data-fpnom="1">Cambiar nombre</button></div>' +
          '<div><small>Cómo se firma</small><b class="fp-ok">✅</b> Con el dedo en esta pantalla</div>' +
          '<div><small>Firmas en cola</small><b>' + st.pendientes + '</b>' + (!st.ocupado ? ' <button class="bt sec" data-fpprueba="1">🧪 Probar</button>' : '') + '</div>';
        return;
      }
      $('fpCab').innerHTML =
        '<div><small>Este PC</small>' + (st.activo ? '<b>' + esc(st.puesto) + '</b> <button class="bt sec" data-fpnom="1">Cambiar nombre</button>' : '<b>No es puesto de firma</b>') + '</div>' +
        '<div><small>Programa de la Wacom (STU SigCaptX)</small>' + ok(st.servicio) + ' ' + (st.servicio ? 'Conectado' : esc(st.error || 'Sin comprobar')) + '</div>' +
        '<div><small>Wacom</small>' + ok(st.wacom) + ' ' + (st.wacom ? 'Conectada' + (st.modelo ? ' (' + esc(st.modelo) + ')' : '') : 'No se encuentra') + '</div>' +
        (st.activo ? '<div><small>Firmas en cola</small><b>' + st.pendientes + '</b>' + (!st.ocupado && st.servicio && st.wacom ? ' <button class="bt sec" data-fpprueba="1">🧪 Probar la Wacom</button>' : '') + '</div>' : '');
    }
    function pintarAct() {
      const s = st.ocupado ? st.actual : null;
      if (s) {
        if (firmandoId === s.id + ':' + st.inicioFirma) return;
        firmandoId = s.id + ':' + st.inicioFirma;
        $('fpAct').innerHTML = '<div class="fp-act"><h2>✍️ ' + esc(s.titulo || 'Firma') + '</h2>' +
          (s.firmante ? '<div><small style="color:var(--mut)">Firma:</small> <b>' + esc(s.firmante) + '</b></div>' : '') +
          (s.texto ? '<div class="fp-txt">' + esc(s.texto) + '</div>' : '') +
          '<div class="fp-txt"><b>Firme en la Wacom y pulse «Aceptar».</b></div>' +
          '<div class="fp-vista" id="fpVista"><div style="padding:20px;line-height:1.4;color:#555">La firma se ve aquí en directo.</div></div><div class="fp-aviso" id="fpAviso"></div>' +
          '<button class="bt sec" data-fpcancel="1" style="margin-top:8px">Cancelar esta firma</button></div>';
        return;
      }
      firmandoId = null;
      if (!st.activo) {
        $('fpAct').innerHTML = '<div class="fp-act"><h2>📱 Usar este móvil, iPad o tablet para firmar</h2>' +
          '<div class="fp-txt">El cliente firma con el dedo en esta pantalla. Desde cualquier otro dispositivo, en el recuadro de firma de cualquier documento (recepción, presupuesto, entrega, coche de cortesía…), pulsa «📲 Firmar en…» y elige este dispositivo.</div>' +
          '<ul class="fp-lista"><li>Deja la app abierta en este dispositivo (en cualquier pantalla). Cuando llegue una firma, sale sola a pantalla completa.</li>' +
          '<li>Mientras está activado, la pantalla no se apaga sola (si el navegador lo permite).</li></ul>' +
          '<label class="rcp-l" style="margin-top:10px">Nombre de este dispositivo<input id="fpNombreP" value="' + esc(st.tipo === 'pantalla' && st.puesto !== 'OFICINA 3' ? st.puesto : 'iPad recepción') + '"></label>' +
          '<button class="bt pri" data-fpactp="1" style="margin-top:8px">📱 Usar este dispositivo para firmar</button></div>' +
          '<div class="fp-act"><h2>🖊️ Usar este PC con la Wacom como puesto de firma</h2>' +
          '<div class="fp-txt">Actívalo solo en el PC que tiene la Wacom enchufada (en Reyman, OFICINA 3).</div>' +
          '<ul class="fp-lista"><li>Una vez activado, el puesto <b>trabaja solo</b> mientras haya abierta cualquier pestaña de la app en este PC: en cualquier pantalla, aunque cambies de pestaña o minimices Chrome.</li>' +
          '<li>Solo usa la Wacom mientras alguien firma; GemiCar la sigue pudiendo usar.</li></ul>' +
          '<label class="rcp-l" style="margin-top:10px">Nombre de este PC<input id="fpNombre" value="' + esc(st.puesto || 'OFICINA 3') + '"></label>' +
          '<button class="bt pri" data-fpact="1" style="margin-top:8px">✅ Usar este PC con la Wacom</button> ' +
          '<button class="bt sec" data-fpcomp="1" style="margin-top:8px">Comprobar la Wacom</button></div>';
        return;
      }
      const r = st.resultado;
      if (st.tipo === 'pantalla') {
        $('fpAct').innerHTML = '<div class="fp-act"><h2>' + (!st.enMarcha ? '🟡 Puesto en otra pestaña' : '🟢 Listo para firmar') + '</h2>' +
          '<div class="fp-txt" style="color:var(--mut)">' + (!st.enMarcha ? 'Ya hay otra pestaña de la app haciendo de puesto en este dispositivo.'
            : 'Deja la app abierta en este dispositivo. Cuando alguien mande una firma a «' + esc(st.puesto) + '», saldrá aquí a pantalla completa para que el cliente firme con el dedo.') + '</div>' +
          (r ? '<div class="fp-txt">' + esc(r.txt) + '</div>' + (r.firma ? '<img src="' + r.firma + '" style="max-width:320px;background:#fff;border-radius:8px;padding:6px">' : '') : '') +
          '<details style="margin-top:10px"><summary>Para que no se pare</summary><ul class="fp-lista">' +
          '<li>No cierres la app ni bloquees el dispositivo: si se bloquea o se apaga la pantalla, las firmas esperan hasta que lo vuelvas a abrir (como mucho 10 min).</li>' +
          '<li>En iPad o iPhone: Ajustes → Pantalla y brillo → Bloqueo automático → Nunca (mientras se use para firmar).</li>' +
          '<li>Mejor añadir la app a la pantalla de inicio (Compartir → «Añadir a pantalla de inicio»).</li></ul></details>' +
          '<button class="bt sec" data-fpdes="1" style="margin-top:10px">Dejar de usar este dispositivo para firmar</button></div>';
        return;
      }
      const listo = st.servicio && st.wacom;
      $('fpAct').innerHTML = '<div class="fp-act"><h2>' + (!st.enMarcha ? '🟡 Puesto en otra pestaña' : listo ? '🟢 Puesto listo' : '🔴 Puesto sin Wacom') + '</h2>' +
        '<div class="fp-txt" style="color:var(--mut)">' + (!st.enMarcha
          ? 'Ya hay otra pestaña de la app haciendo de puesto en este PC. Si la cierras, esta toma el relevo sola.'
          : listo ? 'Puedes cerrar esta pantalla o usar la app para otras cosas: el puesto sigue funcionando mientras haya una pestaña de la app abierta en este PC. Cuando alguien pida una firma, saldrá en la Wacom y un aviso abajo a la izquierda.'
            : 'Comprueba que la Wacom está enchufada a este PC y que STU SigCaptX está instalado. Si Chrome pregunta si esta web puede acceder a dispositivos de la red local, pulsa «Permitir».') + '</div>' +
        (r ? '<div class="fp-txt">' + esc(r.txt) + '</div>' + (r.firma ? '<img src="' + r.firma + '" style="max-width:320px;background:#fff;border-radius:8px;padding:6px">' : '') : '') +
        '<details style="margin-top:10px"><summary>Para que no se pare nunca</summary><ul class="fp-lista">' +
        '<li>Chrome → ⋮ → Configuración → Rendimiento → «Mantener siempre activos estos sitios» → Añadir: <b>app.talleresreyman.es</b>.</li>' +
        '<li>Chrome → Configuración → Al iniciar → «Abrir una página específica»: <b>app.talleresreyman.es</b> (así, al encender el PC, el puesto arranca solo).</li>' +
        '<li>No cierres todas las pestañas de la app: con una abierta (aunque sea minimizada) basta.</li></ul></details>' +
        '<button class="bt sec" data-fpdes="1" style="margin-top:10px">Dejar de usar este PC como puesto</button></div>';
    }
    function pintarUlt() {
      $('fpUlt').innerHTML = st.activo && st.ultimas.length ? '<h3 style="margin:6px 0">Últimas 24 h</h3>' + st.ultimas.map(s => '<div class="fila"><span>' + esc(hora(s.creado)) + ' · ' + esc(s.titulo) +
        (s.quien ? ' <small style="color:var(--mut)">(pidió ' + esc(s.quien) + ')</small>' : '') + '</span><span>' + (ESTADOS[s.estado] || esc(s.estado)) + '</span></div>').join('') : '';
    }
    const pintar = () => { pintarCab(); pintarAct(); pintarUlt(); };

    el.addEventListener('click', async e => {
      if (e.target.closest('[data-fpnom]')) { const n = prompt('Nombre de este puesto (el PC de la Wacom)', st.puesto); if (n) cambiarNombre(n); }
      if (e.target.closest('[data-fpact]')) activarPuesto(true, (el.querySelector('#fpNombre') || {}).value, 'wacom');
      if (e.target.closest('[data-fpactp]')) activarPuesto(true, (el.querySelector('#fpNombreP') || {}).value, 'pantalla');
      if (e.target.closest('[data-fpdes]') && confirm('¿Dejar de usar este ' + (st.tipo === 'pantalla' ? 'dispositivo' : 'PC') + ' como puesto de firma? Las firmas pedidas ya no llegarán aquí.')) activarPuesto(false);
      if (e.target.closest('[data-fpcomp]')) { e.target.disabled = true; await comprobarAhora(); }
      if (e.target.closest('[data-fpprueba]')) probar();
      if (e.target.closest('[data-fpcancel]')) cancelarActual();
    });

    ponerVista(vista);
    const quitar = suscribir(pintar);
    pintar();
    if (!st.activo || st.tipo !== 'pantalla') comprobarAhora();
    return { destroy() { quitar(); ponerVista(null); } };
  }
};
