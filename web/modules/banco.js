// Banco: conciliación bancaria (solo administración). Se sube el Excel de movimientos de Santander y la app cruza cada
// movimiento con los pagos a proveedores y los cobros de clientes pendientes en GemiCar. Lo dudoso se resuelve aquí a mano.
import { leer, guardar } from '../lib.js';

const dia = d => { const m = String(d || '').match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? m[3] + '/' + m[2] + '/' + m[1] : ''; };
const eur = n => n == null ? '—' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
const dm = d => d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(2, 4) : '';
const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const EST = { pendiente: ['Sin conciliar', 'aviso'], sugerido: ['Revisar', 'aviso'], conciliado: ['Conciliado', 'ok'], categorizado: ['', ''], ignorado: ['Ignorado', ''] };
const REGLA = { factura: 'por nº de factura', importe: 'por importe', suma: 'por suma de varios', matricula: 'por matrícula', cliente: 'por cliente', datafono: 'datáfono' };

export default {
  async mount(el, ctx) {
    const { api, toast, esc } = ctx;
    const st = { pest: leer('bn_pest') || 'tesoreria', res: null, signo: '', q: '', mes: '' };
    const puede = ctx.puede('banco.conciliar');

    async function cargar() {
      el.classList.add('cargando');
      try {
        const r = await api('GET', '/api/banco/resumen');
        if (!r.ok) { el.innerHTML = '<div class="vacio"><b>⚠️</b>' + esc(r.error || 'No se pudo cargar') + '</div>'; return; }
        st.res = r; ctx.insignia('banco', r.estados.pendiente.n + r.estados.sugerido.n, 'amb');
        await pintar();
      } finally { el.classList.remove('cargando'); }
    }

    function cabecera() {
      const r = st.res, es = r.estados, c = r.cuentas[0];
      const anio = new Date().getFullYear(), hasta = new Date().getMonth();
      const conMov = new Set(r.meses.map(m => m.mes));
      let h = '<div class="bn-cab">' + (c ? '<div><b>🏦 ' + esc(c.nombre) + '</b> · ' + esc(c.iban.replace(/(.{4})/g, '$1 ').trim()) + '<br><small>' + c.movimientos + ' movimientos del ' + dm(c.desde) + ' al ' + dm(c.hasta) + (c.saldo != null ? ' · saldo ' + eur(c.saldo) : '') + '</small></div>' : '<div><b>🏦 Banco</b><br><small>Todavía no se ha subido ningún extracto.</small></div>') +
        (puede ? '<div class="bn-bts"><label class="bt pri">📤 Subir extracto<input type="file" id="bnFile" accept=".xlsx" class="fsel"></label>' + (c ? '<button class="bt sec" data-recon="1">🔁 Conciliar otra vez</button>' : '') + '</div>' : '') + '</div>';
      if (c) h += '<div class="bn-meses">' + Array.from({ length: hasta + 1 }, (_, i) => { const k = anio + '-' + String(i + 1).padStart(2, '0'); return '<span class="' + (conMov.has(k) ? 'ok' : 'falta') + '" title="' + (conMov.has(k) ? 'Con movimientos' : 'Falta el extracto de este mes') + '">' + MESES[i] + '</span>'; }).join('') + '</div>';
      if (c) h += '<div class="co-kpi"><div><span>Por revisar</span><b style="color:var(--ambar)">' + (es.pendiente.n + es.sugerido.n) + '</b></div><div><span>Conciliados</span><b style="color:var(--verde)">' + es.conciliado.n + '</b></div>' +
        '<div><span>Sin documento</span><b>' + es.categorizado.n + '</b><small>nóminas, impuestos, tarjeta…</small></div><div><span>Para marcar en GemiCar</span><b>' + (r.paraGemicar.pagos + r.paraGemicar.cobros) + '</b><small>' + r.paraGemicar.pagos + ' pagos · ' + r.paraGemicar.cobros + ' cobros</small></div></div>' +
        '<small style="display:block;color:var(--mut);margin:0 4px 8px">Siguen pendientes ' + r.pendientes.pagos + ' pagos a proveedores (' + eur(r.pendientes.pagosImporte) + ') y ' + r.pendientes.cobros + ' cobros de clientes (' + eur(r.pendientes.cobrosImporte) + ').</small>';
      return h;
    }

    async function pintar() {
      const P = [['tesoreria', '💰 Tesorería'], ['revisar', '🔎 Por revisar'], ['conciliado', '✅ Conciliados'], ['categorizado', '🏷️ Sin documento'], ['todos', '📋 Todos'], ['gemicar', '📝 Para GemiCar'], ['remesas', '📤 Remesas'], ['gestoria', '📦 Gestoría'], ['formas', '⚙️ Formas de pago']].concat(puede ? [['conexion', '🔗 Conexión']] : []);
      if (puede) P.splice(1, 0, ['ia', '🤖 Propuestas IA']);
      el.innerHTML = cabecera() + (st.res.cuentas.length || st.pest === 'conexion' ? '<div class="seg co-tabs">' + P.map(([k, t]) => '<button data-pest="' + k + '" class="' + (st.pest === k ? 'on' : '') + '">' + t + '</button>').join('') + '</div><div id="bnCuerpo"><div class="vacio">Cargando…</div></div>' :
        '<div class="lista"><div class="vacio" style="padding:16px">Descarga en Santander los movimientos de la cuenta en Excel (de 3 en 3 meses si no deja más) y súbelos con «📤 Subir extracto». Se pueden subir varias veces: lo repetido no se duplica.' + (puede ? '<br><br>O conecta el banco para que los movimientos entren solos: <button class="bt sec" data-pest="conexion">🔗 Conexión automática</button>' : '') + '</div></div>');
      const cu = el.querySelector('#bnCuerpo'); if (!cu) return;
      cu.innerHTML = st.pest === 'gemicar' ? await vGemicar() : st.pest === 'tesoreria' ? await vTesoreria() : st.pest === 'remesas' ? await vRemesas() : st.pest === 'formas' ? await vFormas() : st.pest === 'gestoria' ? await vGestoria() : st.pest === 'conexion' ? await vConexion() : st.pest === 'ia' ? await vIA() : await vLista();
    }

    async function vLista() {
      const qs = new URLSearchParams({ estado: st.pest === 'todos' ? '' : st.pest });
      if (st.signo) qs.set('signo', st.signo); if (st.q) qs.set('q', st.q); if (st.mes) qs.set('mes', st.mes);
      const r = await api('GET', '/api/banco/movimientos?' + qs);
      let h = '<div class="co-filtros"><input type="search" id="bnQ" placeholder="Buscar en el concepto" value="' + esc(st.q) + '">' +
        '<div class="chips"><button class="chip' + (!st.signo ? ' on' : '') + '" data-signo="">Todo</button><button class="chip' + (st.signo === 'cargo' ? ' on' : '') + '" data-signo="cargo">➖ Pagos</button><button class="chip' + (st.signo === 'abono' ? ' on' : '') + '" data-signo="abono">➕ Cobros</button>' +
        st.res.meses.map(m => '<button class="chip' + (st.mes === m.mes ? ' on' : '') + '" data-mes="' + m.mes + '">' + MESES[Number(m.mes.slice(5)) - 1] + '</button>').join('') + '</div></div>';
      if (!r.ok) return h + '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      if (!r.movimientos.length) return h + '<div class="lista"><div class="vacio" style="padding:14px">' + (st.pest === 'revisar' ? '¡Todo conciliado! 🎉' : 'Nada con ese filtro.') + '</div></div>';
      return h + '<div class="lista">' + r.movimientos.map(fila).join('') + '</div>' + (r.movimientos.length >= 500 ? '<small style="color:var(--mut)">Se ven los 500 más recientes.</small>' : '');
    }
    const fila = m => {
      const [t, cl] = EST[m.estado] || ['', ''];
      const etq = m.estado === 'categorizado' ? '<span class="etq">' + esc(m.categoria) + '</span>' : m.estado === 'conciliado' ? '<span class="etq ok">✅ ' + (m.automatico ? 'solo' : 'a mano') + '</span>' : '<span class="etq ' + cl + '">' + t + '</span>';
      return '<button class="fila" data-mov="' + m.id + '"><div class="n"><b>' + esc(m.contraparte || m.concepto.slice(0, 60)) + '</b><small>' + dm(m.fecha) + ' · ' + esc(m.concepto.slice(0, 110)) + '</small>' +
        (m.proveedor && m.estado === 'sugerido' ? '<small>🏭 ' + esc(m.proveedor) + ' · ' + esc(m.sugerencia.motivo || '') + '</small>' : m.estado === 'sugerido' && m.sugerencia.motivo ? '<small>💡 ' + esc(m.sugerencia.motivo) + '</small>' : '') + '</div>' +
        '<div style="text-align:right"><b style="color:' + (m.importe < 0 ? 'var(--rojo)' : 'var(--verde)') + '">' + eur(m.importe) + '</b><br>' + etq + '</div></button>';
    };

    async function vGemicar() {
      const r = await api('GET', '/api/banco/gemicar');
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      let h = '<div class="fnota" style="background:var(--bg);color:var(--mut)">Pagados o cobrados según el banco y todavía sin marcar en GemiCar. Márcalos allí con la fecha del banco; cuando GemiCar se actualice desaparecen de aquí.</div>';
      const tabla = (tit, xs, campo, fecha) => '<div class="asis-cab"><h3>' + tit + ' · ' + xs.length + '</h3><b>' + eur(xs.reduce((s, x) => s + x.importe, 0)) + '</b></div><div class="lista">' + (xs.length ? xs.map(x =>
        '<div class="fila"><div class="n"><b>' + esc(x[campo] || '¿?') + '</b><small>Fra. ' + esc(x.factura || '—') + (x.numero ? ' · nº ' + esc(x.numero) : '') + ' · vence ' + dm(x.vencimiento) + '</small></div><div style="text-align:right"><b>' + eur(x.importe) + '</b><br><small>' + fecha + ' ' + dm(x[fecha === 'pagado' ? 'pagadoEl' : 'cobradoEl']) + '</small></div></div>').join('') : '<div class="vacio" style="padding:12px">Nada pendiente.</div>') + '</div>';
      return h + tabla('➖ Pagos a proveedores', r.pagos, 'proveedor', 'pagado') + tabla('➕ Cobros de clientes', r.cobros, 'cliente', 'cobrado');
    }

    async function vTesoreria() {
      const r = await api('GET', '/api/banco/tesoreria');
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      const max = Math.max(...r.semanas.map(s => Math.abs(s.saldo)), 1);
      let h = '<div class="co-kpi"><div><span>Banco' + (r.banco.fecha ? ' (' + dm(r.banco.fecha) + ')' : '') + '</span><b>' + eur(r.banco.saldo) + '</b></div><div><span>Caja</span><b>' + eur(r.caja) + '</b></div><div><span>Total</span><b>' + eur(r.total) + '</b></div>' +
        '<div><span>Vencido sin pagar</span><b style="color:var(--rojo)">' + eur(r.vencidos.pagos) + '</b></div><div><span>Vencido sin cobrar</span><b style="color:var(--ambar)">' + eur(r.vencidos.cobros) + '</b></div></div>';
      h += '<div class="asis-cab"><h3>📅 Próximas 13 semanas</h3><small style="color:var(--mut)">lo vencido va en la primera</small></div><div class="lista" style="padding:8px"><div class="ts-sem"><span class="h l">Semana</span><span class="h">Cobros</span><span class="h">Pagos</span><span class="h">Fijos</span><span class="h">Saldo</span>' +
        r.semanas.map(s => '<span class="l">' + dm(s.desde).slice(0, 5) + '</span><span style="color:var(--verde)">' + (s.cobros ? eur(s.cobros) : '') + '</span><span style="color:var(--rojo)">' + (s.pagos ? eur(s.pagos) : '') + '</span><span style="color:var(--rojo)">' + (s.fijos ? eur(s.fijos) : '') + '</span><span style="font-weight:700;color:' + (s.saldo < 0 ? 'var(--rojo)' : 'inherit') + '">' + eur(s.saldo) + '</span>').join('') + '</div>' +
        '<div style="margin-top:8px">' + r.semanas.map(s => '<div class="co-bar"><span>' + dm(s.desde).slice(0, 5) + '</span><i style="width:' + Math.round(Math.abs(s.saldo) / max * 100) + '%;background:' + (s.saldo < 0 ? 'var(--rojo)' : 'var(--acc)') + '"></i><b>' + eur(s.saldo) + '</b></div>').join('') + '</div></div>';
      if (r.fijos.length) h += '<div class="asis-cab"><h3>🔁 Gastos fijos previstos</h3><small style="color:var(--mut)">sacados del banco</small></div><div class="lista">' + r.fijos.map(f => '<div class="fila"><div class="n"><b>' + esc(f.nombre) + '</b><small>' + dm(f.fecha) + '</small></div><b style="color:var(--rojo)">' + eur(-f.importe) + '</b></div>').join('') + '</div>';
      if (r.cobrosPorCanal.length) h += '<div class="asis-cab"><h3>💶 Por cobrar, según cómo paga el cliente</h3></div><div class="lista">' + r.cobrosPorCanal.map(c => '<div class="fila"><div class="n"><b>' + esc(c.texto) + '</b></div><b>' + eur(c.importe) + '</b></div>').join('') + '</div>';
      return h + '<small style="display:block;color:var(--mut);margin:8px 4px">Saldo previsto = banco + caja + cobros − pagos − gastos fijos, por fecha de vencimiento. Los pagos y cobros salen de GemiCar; lo ya conciliado no cuenta.</small>';
    }

    async function vConexion() {
      const r = await api('GET', '/api/banco/conexion');
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      let h = '<div class="asis-cab"><h3>🔗 Conexión automática con el banco</h3><small style="color:var(--mut)">gratis · solo lectura</small></div>';
      if (!r.maestra) h += '<div class="lista"><div class="vacio" style="padding:12px">⚠️ Falta la clave maestra del servidor (la misma de la facturación). Sin ella no se puede guardar la clave del banco.</div></div>';
      if (r.conectada) {
        const sync = r.ultima_sync ? new Date(r.ultima_sync).toLocaleString('es-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'todavía no';
        h += '<div class="lista"><div class="fila"><div class="n"><b>' + (r.caducada ? '⚠️ ' : '✅ ') + esc(r.banco) + '</b><small>' + r.cuentas.map(c => esc(c.iban.replace(/(.{4})/g, '$1 ').trim())).join(' · ') + '</small></div></div>' +
          '<div class="fila"><div class="n"><b>Permiso del banco</b><small>' + (r.caducada ? '<span style="color:var(--rojo)">caducó el ' + dm(r.valido_hasta) + ': vuelve a conectar</span>' : 'hasta el ' + dm(r.valido_hasta)) + '</small></div></div>' +
          '<div class="fila"><div class="n"><b>Última lectura</b><small>' + sync + ' · se lee sola cada 6 horas' + (r.ultimo_error ? '<br><span style="color:var(--rojo)">' + esc(r.ultimo_error) + '</span>' : '') + '</small></div></div></div>' +
          '<div class="bn-bts" style="margin:8px 4px"><button class="bt pri" data-cxsync="1">🔄 Traer ahora</button><button class="bt sec" data-cxver="1">🔁 Volver a conectar</button><button class="bt sec" data-cxquitar="1">Desconectar</button></div>';
      }
      if (r.configurada && (!r.conectada || st.cxBancos)) {
        const b = await api('GET', '/api/banco/conexion/bancos');
        h += '<div class="lista" style="padding:12px"><b>' + (r.conectada ? 'Volver a conectar' : 'Paso 2 · Conectar el banco') + '</b><p style="margin:6px 0;color:var(--mut)">Te lleva a la página de tu banco para dar el permiso (con la app del banco o la clave de la web). Luego vuelve solo a la app.</p>' +
          (b.ok ? '<select id="cxBanco" style="width:100%;margin-bottom:8px">' + b.bancos.map(n => '<option' + (n === (r.banco || '') || (!r.banco && /santander/i.test(n) && !/consumer|openbank/i.test(n)) ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select><button class="bt pri" data-cxconectar="1">🏦 Conectar</button>'
            : '<span style="color:var(--rojo)">' + esc(b.error || 'No se pudo leer la lista de bancos') + '</span>') + '</div>';
      }
      if (!r.configurada || st.cxClave) {
        h += '<div class="lista" style="padding:12px"><b>Paso 1 · Datos de Enable Banking</b><p style="margin:6px 0;color:var(--mut)">En enablebanking.com crea la aplicación (entorno Production) con esta dirección de vuelta: <code style="user-select:all">' + esc(r.vuelta) + '</code>. Te da un <b>Application ID</b> y descarga un archivo <b>.pem</b>. Luego enlaza tu cuenta con «Link accounts».</p>' +
          '<input id="cxApp" placeholder="Application ID" value="' + esc(r.app_id || '') + '" style="width:100%;margin-bottom:8px"><label class="bt sec">📎 Elegir el archivo .pem<input type="file" id="cxPem" accept=".pem,.key,text/plain" class="fsel"></label> <small id="cxPemN" style="color:var(--mut)">' + (st.cxPem ? '✔ ' + esc(st.cxPemN) : '') + '</small><br><button class="bt pri" style="margin-top:8px" data-cxguardar="1">💾 Guardar</button></div>';
      } else h += '<small style="display:block;color:var(--mut);margin:8px 4px">Aplicación de Enable Banking guardada. <a href="#" data-cxclave="1">Cambiar la clave</a></small>';
      return h + '<small style="display:block;color:var(--mut);margin:8px 4px">La app solo lee los movimientos y el saldo; no puede mover dinero. Lo que ya subiste con el Excel no se duplica, y el Excel se puede seguir subiendo. El banco pide volver a dar el permiso cada 90-180 días; la app avisa antes.</small>';
    }

    async function vIA() {
      clearTimeout(st.tIA);
      const [x, p, ins] = await Promise.all([api('GET', '/api/banco/ia'), api('GET', '/api/banco/ia/propuestas'), api('GET', '/api/banco/ia/instrucciones')]);
      if (!x.ok || !p.ok) return '<div class="vacio">' + esc(x.error || p.error || 'Error') + '</div>';
      st.iaLista = p.propuestas; st.iaSel = st.iaSel || new Set();
      const em = x.enMarcha;
      if (em) { const refrescar = () => { if (st.pest !== 'ia' || !document.body.contains(el)) return; if (document.activeElement && document.activeElement.id === 'iaTxt') { st.tIA = setTimeout(refrescar, 6000); return; } pintar(); }; st.tIA = setTimeout(refrescar, 6000); }
      let h = '<div class="lista" style="padding:12px"><b>🤖 La IA propone, tú decides</b><p style="margin:6px 0;color:var(--mut)">Mira cada movimiento sin conciliar con sus posibles facturas y propone con qué va o en qué categoría. No concilia nada hasta que lo aceptes.</p>' +
        (em ? '<div>Analizando… ' + em.hechos + ' de ' + em.total + ' · ' + em.propuestas + ' propuestas' + (em.ultimoError ? ' · <span style="color:var(--rojo)">' + esc(em.ultimoError) + '</span>' : '') + '</div><button class="bt sec" data-iaparar="1" style="margin-top:6px">⏸ Parar</button>'
          : '<div class="bn-bts"><button class="bt pri" data-iaprop="1"' + (x.sin ? '' : ' disabled') + '>🤖 Proponer con IA' + (x.sin ? ' (' + x.sin + ' sin mirar)' : '') + '</button>' + (x.dudosos ? '<button class="bt sec" data-iaprop="2">🔁 Repasar las ' + x.dudosos + ' dudosas</button>' : '') + '</div>') + '</div>';
      const txt = st.iaTxt != null ? st.iaTxt : (ins.texto || '');
      h += '<details class="lista" style="padding:12px"' + (st.iaIns || !txt ? ' open' : '') + '><summary><b>📝 Indicaciones para la IA</b>' + (txt ? ' <small style="color:var(--mut)">(' + txt.split('\n').filter(l => l.trim()).length + ' líneas)</small>' : '') + '</summary>' +
        '<p style="margin:6px 0;color:var(--mut)">Escribe lo que la IA debe saber, una cosa por línea. Ejemplos: «Los cargos de VISA son la tarjeta de crédito», «Las transferencias de TREND CARS pagan varias facturas del mes juntas», «Lo de RENTING ALD es el renting del coche de cortesía: categoría Otros», «Si dudas entre dos facturas, no propongas nada».</p>' +
        '<textarea id="iaTxt" rows="7" style="width:100%;font:inherit;padding:8px;border:1px solid var(--line);border-radius:9px;background:var(--card);color:var(--ink)" maxlength="6000">' + esc(txt) + '</textarea>' +
        '<div class="bn-bts" style="margin-top:8px"><button class="bt pri" data-iains="1">💾 Guardar indicaciones</button>' + (em ? '' : '<button class="bt sec" data-iaprop="3">🔁 Guardar y repasar todo con ellas</button>') + '</div>' +
        '<small style="color:var(--mut)">«Repasar todo» vuelve a mirar todas las propuestas sin aceptar (no las que descartaste). Gasta IA otra vez.</small></details>';
      if (!p.propuestas.length) return h + '<div class="lista"><div class="vacio" style="padding:12px">' + (em ? 'Las propuestas van apareciendo aquí.' : 'No hay propuestas pendientes.') + '</div></div>';
      const altas = p.propuestas.filter(r => r.seguridad >= 90).length;
      h += '<div class="bn-bts" style="margin:8px 4px;align-items:center"><button class="bt pri" data-iaok="sel">✔ Aceptar marcadas</button>' + (altas ? '<button class="bt sec" data-iaok="90">✔ Aceptar las ' + altas + ' de 90 % o más</button>' : '') +
        '<button class="bt sec" data-iano="sel">✖ Descartar marcadas</button><label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="iaSiempre" style="width:auto"' + (st.iaSiempre ? ' checked' : '') + '> Aprender para la próxima</label></div><div class="lista">';
      h += p.propuestas.map(r => {
        const col = r.seguridad >= 90 ? 'var(--verde)' : r.seguridad >= 70 ? 'var(--ambar)' : 'var(--rojo)';
        const que = r.accion === 'docs' ? r.docs.map(d => '📄 ' + esc(d.texto) + ' · ' + eur(d.importe) + (d.fecha ? ' · ' + dm(d.fecha) : '')).join('<br>') + (r.diferencia ? '<br><span style="color:var(--ambar)">Diferencia ' + eur(r.diferencia) + '</span>' : '')
          : r.accion === 'categoria' ? '🏷️ ' + esc(r.categoria) : '🚫 Ignorar';
        return '<div class="fila" style="align-items:flex-start"><input type="checkbox" data-iasel="' + r.id + '" style="width:auto;margin-top:4px"' + (st.iaSel.has(r.id) ? ' checked' : '') + '><div class="n"><b>' + dm(r.fecha) + ' · ' + esc(r.concepto) + '</b><small>' + que + '<br><i>' + esc(r.motivo) + '</i></small></div>' +
          '<div style="text-align:right;white-space:nowrap"><b style="color:' + (r.importe < 0 ? 'var(--rojo)' : 'var(--verde)') + '">' + eur(r.importe) + '</b><br><small style="color:' + col + ';font-weight:700">' + r.seguridad + ' %</small><br><button class="bt sec" data-iaok="' + r.id + '" style="padding:3px 8px">✔</button> <button class="bt sec" data-iano="' + r.id + '" style="padding:3px 8px">✖</button></div></div>';
      }).join('');
      return h + '</div>';
    }

    async function vRemesas() {
      const r = await api('GET', '/api/banco/remesas');
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      st.remesa = st.remesa || new Set();
      const todos = st.verTodos, lista = r.pagos.filter(p => todos || p.transferencia);
      const elegidos = r.pagos.filter(p => st.remesa.has(p.id)), total = elegidos.reduce((s, p) => s + p.importe, 0);
      let h = '<div class="fnota" style="background:var(--bg);color:var(--mut)">Elige los pagos, genera el archivo y súbelo en Santander Empresas (Pagos → Transferencias → Ficheros / «envío de ficheros»). Cuando llegue el extracto, se concilia solo.</div>';
      h += '<div class="chips"><button class="chip' + (todos ? '' : ' on') + '" data-rtodos="0">Proveedores que pagas por transferencia</button><button class="chip' + (todos ? ' on' : '') + '" data-rtodos="1">Todos los pagos pendientes</button></div>';
      h += '<div class="lista">' + (lista.length ? lista.map(p => '<label class="fila co-lin"><input type="checkbox" data-rp="' + p.id + '"' + (st.remesa.has(p.id) ? ' checked' : '') + (p.ibanOk ? '' : ' disabled') + '><div class="n"><b>' + esc(p.proveedor) + '</b><small>' + (p.factura ? 'Fra. ' + esc(p.factura) + ' · ' : '') + 'vence ' + dm(p.vencimiento) + ' · ' +
        (p.ibanOk ? 'IBAN ' + esc(p.iban) : '<span style="color:var(--rojo)">sin IBAN: ponlo en Compras → Proveedores</span>') + '</small></div><b>' + eur(p.importe) + '</b></label>').join('') : '<div class="vacio" style="padding:12px">No hay pagos pendientes' + (todos ? '' : ' de proveedores que pagues por transferencia (sale del extracto). Mira «Todos».') + '</div>') + '</div>';
      if (puede) h += '<div class="form" style="padding:10px 0"><label>Fecha de ejecución<input type="date" id="rmFecha" value="' + (st.rmFecha || r.hoy) + '" min="' + r.hoy + '"></label><button class="bt pri" data-rgen="1"' + (elegidos.length ? '' : ' disabled') + '>📤 Generar remesa · ' + elegidos.length + ' pagos · ' + eur(total) + '</button></div>';
      if (r.remesas.length) h += '<div class="asis-cab"><h3>Remesas</h3></div><div class="lista">' + r.remesas.map(x => '<div class="fila"><div class="n"><b>' + esc(x.referencia) + '</b><small>' + x.n + ' transferencias · ejecución ' + dm(x.fecha) + ' · ' + ({ generada: 'pendiente de ver en el banco', conciliada: '✅ conciliada', anulada: 'anulada' }[x.estado] || x.estado) + (x.quien ? ' · ' + esc(x.quien) : '') + '</small></div>' +
        '<b>' + eur(x.total) + '</b>' + (x.estado !== 'anulada' ? '<a class="bt sec" style="padding:4px 8px" href="/api/banco/remesas/' + x.id + '/xml" download>⬇️</a>' : '') + (puede && x.estado === 'generada' ? '<button class="bt sec" style="padding:4px 8px" data-ranular="' + x.id + '">✕</button>' : '') + '</div>').join('') + '</div>';
      return h;
    }

    // Paquete trimestral para la gestoría: facturas en PDF (OneDrive) y listados en Excel
    async function vGestoria() {
      const r = await api('GET', '/api/banco/gestoria' + (st.trim ? '?t=' + st.trim : ''));
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      const T = r.trimestre, k = T.clave; st.trim = k;
      const opts = []; { let [a, n] = [new Date().getFullYear(), Math.ceil((new Date().getMonth() + 1) / 3)]; for (let i = 0; i < 8; i++) { opts.push(a + '-' + n); n--; if (!n) { n = 4; a--; } } }
      const lk = (tipo, txt, extra = '') => '<a class="bt sec" style="padding:4px 8px" href="/api/banco/gestoria/listado/' + tipo + '?t=' + k + extra + '" download>⬇️ ' + txt + '</a>';
      const pq = r.paquete, res = (pq && pq.resultado) || {};
      return '<div class="fnota" style="background:var(--bg);color:var(--mut)">Lo que se pasa a la gestoría cada trimestre: las facturas de proveedores en PDF y los Excel de facturas de clientes y de proveedores, cobros, pagos, banco y tarjetas. «Preparar carpeta» lo deja todo junto en OneDrive, en <b>' + esc(T.carpeta) + '</b>.</div>' +
        '<div class="cj-bts"><select id="gsTrim">' + opts.map(o => '<option value="' + o + '"' + (o === k ? ' selected' : '') + '>' + o.replace('-', ' · T') + '</option>').join('') + '</select>' +
        '<button class="bt pri" data-gscarpeta="1">📁 Preparar carpeta en OneDrive</button></div>' +
        (pq ? '<div class="fila" style="margin-bottom:8px"><span>' + ({ pedido: '⏳', hecho: '✅', error: '⚠️' }[pq.estado]) + '</span><div class="n"><b>' + ({ pedido: 'Preparando la carpeta…', hecho: 'Carpeta preparada', error: 'No se pudo preparar' }[pq.estado]) + '</b><small>' +
          new Date(pq.pedido).toLocaleString('es-ES') + (pq.quien ? ' · ' + esc(pq.quien) : '') + (res.copiados ? ' · ' + Object.entries(res.copiados).map(([a, b]) => b + ' ' + a).join(' · ') : '') + (res.error ? ' · ' + esc(res.error) : '') + '</small>' +
          '' + '</div>' +
          (res.carpetaUrl ? '<a class="bt sec" href="' + esc(res.carpetaUrl) + '" target="_blank" rel="noopener">Abrir</a>' : '') + '</div>' : '') +
        '<div class="lista">' +
        '<div class="fila"><span>🧾</span><div class="n"><b>Facturas emitidas · ' + r.emitidas.n + '</b><small>Base ' + eur(r.emitidas.base) + ' · IVA ' + eur(r.emitidas.iva) + ' · total ' + eur(r.emitidas.total) + (r.emitidas.anuladas ? ' · ' + r.emitidas.anuladas + ' anuladas' : '') + '</small></div>' + lk('facturas_emitidas', 'Excel') + '</div>' +
        '<div class="fila"><span>📥</span><div class="n"><b>Facturas recibidas · ' + r.recibidas.n + '</b><small>Base ' + eur(r.recibidas.base) + ' · IVA ' + eur(r.recibidas.iva) + (r.recibidas.retencion ? ' · retenciones ' + eur(r.recibidas.retencion) : '') + ' · total ' + eur(r.recibidas.total) + '</small></div>' + lk('facturas_recibidas', 'Excel') + '</div>' +
        '<div class="fila"><span>💶</span><div class="n"><b>Cobros · ' + r.cobros.n + '</b><small>' + eur(r.cobros.total) + (r.cobros.pendientes ? ' · ' + r.cobros.pendientes + ' sin cobrar' : '') + '</small></div>' + lk('cobros', 'Excel') + '</div>' +
        '<div class="fila"><span>💸</span><div class="n"><b>Pagos · ' + r.pagos.n + '</b><small>' + eur(r.pagos.total) + (r.pagos.pendientes ? ' · ' + r.pagos.pendientes + ' sin pagar' : '') + '</small></div>' + lk('pagos', 'Excel') + '</div>' +
        '<div class="fila"><span>💵</span><div class="n"><b>Caja de efectivo</b><small>Apuntes del trimestre</small></div>' + lk('caja', 'Excel') + '</div>' +
        r.cuentas.map(c => '<div class="fila"><span>' + (c.tipo === 'tarjeta' ? '💳' : '🏦') + '</span><div class="n"><b>Extracto ' + (c.tipo === 'tarjeta' ? 'tarjeta' : 'cuenta') + ' ' + esc(c.nombre || '…' + c.iban.slice(-4)) + ' · ' + c.movimientos + ' movimientos</b><small>' +
          (c.movimientos ? dia(c.primero) + ' → ' + dia(c.ultimo) : 'Sin movimientos subidos de este trimestre') + ' · <a href="#" data-gstipo="' + c.id + '" data-tipo="' + (c.tipo === 'tarjeta' ? 'cuenta' : 'tarjeta') + '">marcar como ' + (c.tipo === 'tarjeta' ? 'cuenta' : 'tarjeta') + '</a></small></div>' +
          (c.movimientos ? lk('extracto', 'Excel', '&cuenta=' + c.id) : '') + '</div>').join('') + '</div>' +
        (r.retenciones.length ? '<div class="asis-cab"><h3>Retenciones en facturas recibidas (111 / 115)</h3></div><div class="lista">' + r.retenciones.map(x => '<div class="fila"><div class="n"><b>' + esc(x.proveedor) + '</b></div><b>' + eur(x.importe) + '</b></div>').join('') + '</div>' : '') +
        '<small style="color:var(--mut);display:block;margin-top:8px">IVA del trimestre (orientativo, lo presenta la gestoría): repercutido ' + eur(r.emitidas.iva) + ' − soportado ' + eur(r.recibidas.iva) + ' = <b>' + eur(Math.round((r.emitidas.iva - r.recibidas.iva) * 100) / 100) + '</b>. Faltan las nóminas para el 111.</small>';
    }

    async function vFormas() {
      const r = await api('GET', '/api/banco/formas');
      if (!r.ok) return '<div class="vacio">' + esc(r.error || 'Error') + '</div>';
      return '<div class="fnota" style="background:var(--bg);color:var(--mut)">Formas de pago de las facturas de GemiCar y por dónde entra el dinero. Sirve para la previsión y para buscar el cobro en la caja, el datáfono o el banco.</div><div class="lista">' +
        (r.formas.length ? r.formas.map(f => '<div class="fila"><div class="n"><b>' + esc(f.forma) + '</b><small>' + f.recibos + ' recibos · pendiente ' + eur(f.pendiente) + '</small></div><select data-forma="' + esc(f.forma) + '"' + (puede ? '' : ' disabled') + '>' +
          Object.entries(r.canales).map(([k, t]) => '<option value="' + k + '"' + (f.canal === k ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></div>').join('') : '<div class="vacio" style="padding:12px">Llegan con los cobros de GemiCar (maestros_app.ps1).</div>') + '</div>' +
        (puede && r.formas.length ? '<button class="bt pri" data-fguardar="1" style="width:100%;margin-top:10px">Guardar</button>' : '');
    }

    async function abrir(id) {
      const r = await api('GET', '/api/banco/movimientos/' + id);
      if (!r.ok) return toast(r.error || 'No se pudo abrir');
      const m = r.movimiento, objetivo = Math.abs(m.importe), esPago = m.importe < 0;
      const capa = document.createElement('div'); capa.className = 'pa-hoja';
      let opciones = r.opciones; const sel = new Set(opciones.filter(o => o.sugerido && opciones.filter(x => x.sugerido).length === 1).map(o => o.id));
      const sumaSel = () => opciones.filter(o => sel.has(o.id)).reduce((s, o) => s + o.importe, 0);
      const pintarH = () => {
        const hecho = ['conciliado', 'categorizado', 'ignorado'].includes(m.estado);
        const suma = Math.round(sumaSel() * 100) / 100, cuadra = Math.abs(suma - objetivo) < 0.005;
        capa.innerHTML = '<div><h3>' + (esPago ? '➖ ' : '➕ ') + eur(m.importe) + ' · ' + dm(m.fecha) + '</h3><small style="color:var(--mut)">' + esc(m.concepto) + '</small>' +
          (m.estado === 'conciliado' ? '<div class="fnota" style="margin-top:8px;background:var(--verdeBg);color:var(--verde)">✅ Conciliado ' + (m.automatico ? 'solo' + (m.sugerencia.regla ? ' (' + (REGLA[m.sugerencia.regla] || m.sugerencia.regla) + ')' : '') : 'a mano') + (m.sugerencia.comision ? ' · comisión del datáfono ' + eur(m.sugerencia.comision) : '') + '</div>' : '') +
          (m.estado === 'categorizado' ? '<div class="fnota" style="margin-top:8px">🏷️ ' + esc(m.categoria) + (m.sugerencia.motivo ? '<br><small>' + esc(m.sugerencia.motivo) + '</small>' : '') + '</div>' : '') +
          (m.estado === 'sugerido' && m.sugerencia.motivo ? '<div class="fnota" style="margin-top:8px">💡 ' + (m.proveedor ? esc(m.proveedor) + ': ' : '') + esc(m.sugerencia.motivo) + '</div>' : '') +
          (r.enlaces.length ? '<div class="asis-cab"><h3>' + (esPago ? 'Paga' : 'Cobra') + '</h3></div><div class="lista">' + r.enlaces.map(x => '<div class="fila"><div class="n"><b>' + esc(x.texto) + '</b><small>vence ' + dm(x.fecha) + (x.enGemicar ? ' · ya marcado en GemiCar' : ' · falta marcarlo en GemiCar') + '</small></div><b>' + eur(x.importe) + '</b></div>').join('') + '</div>' : '') +
          (puede && hecho ? '<button class="bt sec" data-deshacer="1" style="width:100%;margin-top:10px">↩️ Deshacer</button>' : '') +
          (puede && !hecho ? '<div class="asis-cab"><h3>¿Qué ' + (esPago ? 'paga' : 'cobra') + '?</h3><small style="color:var(--mut)">' + (esPago ? 'pagos pendientes a proveedores' : 'recibos pendientes de clientes') + '</small></div>' +
            '<input type="search" id="bnBus" placeholder="Buscar ' + (esPago ? 'proveedor, nº de factura' : 'cliente, nº de factura') + ' o importe" style="width:100%;margin-bottom:6px">' +
            '<div class="lista" id="bnOps">' + (opciones.length ? opciones.map(o => '<label class="fila co-lin"><input type="checkbox" data-op="' + o.id + '"' + (sel.has(o.id) ? ' checked' : '') + '><div class="n"><b>' + esc(o.texto) + (o.sugerido ? ' 💡' : '') + '</b><small>vence ' + dm(o.fecha) + '</small></div><b>' + eur(o.importe) + '</b></label>').join('') : '<div class="vacio" style="padding:12px">Nada con ese importe. Busca arriba.</div>') + '</div>' +
            '<div style="display:flex;gap:8px;align-items:center;margin-top:8px"><small style="flex:1;color:' + (sel.size ? (cuadra ? 'var(--verde)' : 'var(--ambar)') : 'var(--mut)') + '">Elegido ' + eur(suma) + ' de ' + eur(objetivo) + (sel.size && !cuadra ? ' · diferencia ' + eur(objetivo - suma) : '') + '</small>' +
            '<button class="bt pri" data-conc="1"' + (sel.size ? '' : ' disabled') + '>Conciliar (' + sel.size + ')</button></div>' +
            '<div class="asis-cab"><h3>…o no tiene factura</h3></div><div style="display:flex;gap:8px;flex-wrap:wrap"><select id="bnCat" style="flex:1;min-width:160px"><option value="">Elige qué es</option>' + r.categorias.map(c => '<option>' + esc(c) + '</option>').join('') + '</select>' +
            '<button class="bt sec" data-cat="1">Guardar</button><button class="bt sec" data-ign="1">Ignorar</button></div>' +
            (m.contraparte ? '<label class="bn-siempre"><input type="checkbox" id="bnSiempre" checked><span>Recordarlo para «' + esc(m.contraparte) + '»</span></label>' : '') : '') +
          '<button class="bt sec" data-cerrar="1" style="width:100%;margin-top:12px">Cerrar</button></div>';
      };
      pintarH(); document.body.appendChild(capa);
      const enviar = async cuerpo => {
        const s = capa.querySelector('#bnSiempre'); if (s) cuerpo.siempre = s.checked;
        const x = await api('POST', '/api/banco/movimientos/' + id, cuerpo);
        if (!x.ok) return toast(x.error || 'No se pudo guardar');
        toast(x.estado === 'conciliado' ? 'Conciliado' + (x.diferencia ? ' (diferencia ' + eur(x.diferencia) + ')' : '') : x.estado === 'pendiente' ? 'Deshecho' : 'Guardado');
        capa.remove(); cargar();
      };
      let tB = null;
      capa.addEventListener('click', e => {
        if (e.target === capa || e.target.closest('[data-cerrar]')) return capa.remove();
        if (e.target.closest('[data-conc]')) return enviar({ [esPago ? 'pagos' : 'cobros']: [...sel] });
        if (e.target.closest('[data-cat]')) { const v = capa.querySelector('#bnCat').value; if (!v) return toast('Elige qué es'); return enviar({ categoria: v }); }
        if (e.target.closest('[data-ign]')) return enviar({ ignorar: true });
        if (e.target.closest('[data-deshacer]')) return enviar({ deshacer: true });
      });
      capa.addEventListener('change', e => {
        const c = e.target.closest('[data-op]'); if (!c) return;
        c.checked ? sel.add(Number(c.dataset.op)) : sel.delete(Number(c.dataset.op));
        const v = (capa.querySelector('#bnBus') || {}).value; pintarH(); if (v) capa.querySelector('#bnBus').value = v;
      });
      capa.addEventListener('input', e => {
        if (e.target.id !== 'bnBus') return;
        clearTimeout(tB); tB = setTimeout(async () => {
          const v = e.target.value.trim();
          const x = v ? await api('GET', '/api/banco/buscar?tipo=' + (esPago ? 'pago' : 'cobro') + '&q=' + encodeURIComponent(v)) : { ok: true, opciones: r.opciones };
          if (!x.ok) return;
          const elegidas = opciones.filter(o => sel.has(o.id));
          opciones = [...elegidas, ...x.opciones.filter(o => !sel.has(o.id))];
          pintarH(); const i = capa.querySelector('#bnBus'); i.value = v; i.focus();
        }, 350);
      });
    }

    async function subir(file) {
      if (!file) return;
      if (file.size > 8 * 1024 * 1024) return toast('El archivo es muy grande');
      const datos = await new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = ko; fr.readAsDataURL(file); });
      toast('Leyendo el extracto…');
      const r = await api('POST', '/api/banco/extracto', { nombre: file.name, datos });
      if (!r.ok) return toast(r.error || 'No se pudo leer');
      if (r.tarjeta) { toast(r.tarjeta + ': ' + r.nuevos + ' movimientos nuevos (' + dm(r.desde) + '–' + dm(r.hasta) + ')' + (r.repetidos ? ', ' + r.repetidos + ' ya estaban' : '') + '. Van al paquete de la gestoría.'); st.pest = 'gestoria'; return cargar(); }
      toast(r.nuevos + ' movimientos nuevos (' + dm(r.desde) + '–' + dm(r.hasta) + ')' + (r.repetidos ? ', ' + r.repetidos + ' ya estaban' : '') + ' · ' + r.conciliados + ' conciliados solos');
      st.pest = 'revisar'; cargar();
    }

    let tQ = null;
    const onClick = async e => {
      let t;
      if (e.target.closest('[data-gscarpeta]')) {
        const b = e.target.closest('[data-gscarpeta]'); b.disabled = true;
        const x = await api('POST', '/api/banco/gestoria/carpeta', { t: st.trim }); b.disabled = false;
        toast(x.ok ? 'Preparando la carpeta: PDF de proveedores y ' + x.listados + ' listados en Excel. Tarda unos minutos.' : x.error || 'Error'); return pintar();
      }
      if ((t = e.target.closest('[data-gstipo]'))) { e.preventDefault(); const x = await api('POST', '/api/banco/cuentas/' + t.dataset.gstipo, { tipo: t.dataset.tipo }); if (!x.ok) toast(x.error || 'Error'); return pintar(); }
      if ((t = e.target.closest('[data-pest]'))) { st.pest = t.dataset.pest; guardar('bn_pest', st.pest); return pintar(); }
      if ((t = e.target.closest('[data-signo]'))) { st.signo = t.dataset.signo; return pintar(); }
      if ((t = e.target.closest('[data-mes]'))) { st.mes = st.mes === t.dataset.mes ? '' : t.dataset.mes; return pintar(); }
      if ((t = e.target.closest('[data-mov]'))) return abrir(t.dataset.mov);
      if ((t = e.target.closest('[data-rtodos]'))) { st.verTodos = t.dataset.rtodos === '1'; return pintar(); }
      if (e.target.closest('[data-rgen]')) {
        const fecha = el.querySelector('#rmFecha').value;
        const x = await api('POST', '/api/banco/remesas', { pagos: [...st.remesa], fecha });
        if (!x.ok) return toast(x.error || 'No se pudo generar');
        st.remesa = new Set(); toast('Remesa ' + x.referencia + ': ' + x.transferencias + ' transferencias · ' + eur(x.total));
        location.href = '/api/banco/remesas/' + x.id + '/xml'; return pintar();
      }
      if ((t = e.target.closest('[data-ranular]'))) { if (!confirm('¿Anular la remesa? Si ya la subiste al banco, no la anules.')) return; const x = await api('POST', '/api/banco/remesas/' + t.dataset.ranular + '/anular'); if (!x.ok) return toast(x.error || 'Error'); return pintar(); }
      if (e.target.closest('[data-fguardar]')) {
        const formas = {}; el.querySelectorAll('[data-forma]').forEach(s => { formas[s.dataset.forma] = s.value; });
        const x = await api('PUT', '/api/banco/formas', { formas }); toast(x.ok ? 'Guardado' : x.error || 'Error'); return;
      }
      if ((t = e.target.closest('[data-iains]')) || ((t = e.target.closest('[data-iaprop]')) && t.dataset.iaprop === '3')) {
        if (t.dataset.iaprop === '3' && !confirm('¿Guardar las indicaciones y volver a mirar todas las propuestas sin aceptar? Gasta IA otra vez.')) return;
        t.disabled = true;
        const g = await api('PUT', '/api/banco/ia/instrucciones', { texto: (el.querySelector('#iaTxt') || {}).value || '' });
        if (!g.ok) { t.disabled = false; return toast(g.error || 'No se pudo guardar'); }
        st.iaTxt = null; st.iaIns = false;
        if (t.dataset.iaprop === '3') { const x = await api('POST', '/api/banco/ia/proponer', { todas: true }); if (!x.ok) toast(x.error || 'Error'); else toast('Guardadas. Repasando con las nuevas indicaciones…'); }
        else toast('Indicaciones guardadas: se usan desde la próxima propuesta');
        return pintar();
      }
      if ((t = e.target.closest('[data-iaprop]'))) { t.disabled = true; const x = await api('POST', '/api/banco/ia/proponer', t.dataset.iaprop === '2' ? { otraVez: true } : {}); if (!x.ok) toast(x.error || 'Error'); return pintar(); }
      if (e.target.closest('[data-iaparar]')) { await api('POST', '/api/banco/ia/proponer', { parar: true }); toast('Se para al acabar la tanda en curso'); return pintar(); }
      if ((t = e.target.closest('[data-iaok]')) || (t = e.target.closest('[data-iano]'))) {
        const v = t.dataset.iaok || t.dataset.iano, ok = !!t.dataset.iaok;
        const ids = v === 'sel' ? [...st.iaSel] : v === '90' ? st.iaLista.filter(r => r.seguridad >= 90).map(r => r.id) : [Number(v)];
        if (!ids.length) return toast('Marca alguna propuesta');
        if (ids.length > 1 && !confirm((ok ? '¿Aceptar ' : '¿Descartar ') + ids.length + ' propuestas?')) return;
        t.disabled = true;
        const x = await api('POST', '/api/banco/ia/' + (ok ? 'aceptar' : 'descartar'), { ids, siempre: !!st.iaSiempre });
        ids.forEach(i => st.iaSel.delete(i));
        toast(!x.ok ? x.error || 'Error' : ok ? x.hechos + ' conciliados' + (x.fallos.length ? ' · ' + x.fallos.length + ' no se pudieron (ya estaban cogidos)' : '') : x.descartadas + ' descartadas');
        return cargar();
      }
      if (e.target.closest('[data-cxguardar]')) {
        const app_id = (el.querySelector('#cxApp') || {}).value || '';
        if (!st.cxPem) return toast('Elige el archivo .pem');
        const x = await api('POST', '/api/banco/conexion/clave', { app_id, pem: st.cxPem });
        if (!x.ok) return toast(x.error || 'No se pudo guardar');
        st.cxPem = null; st.cxClave = false; toast('Guardado'); return pintar();
      }
      if (e.target.closest('[data-cxclave]')) { e.preventDefault(); st.cxClave = true; return pintar(); }
      if (e.target.closest('[data-cxver]')) { st.cxBancos = true; return pintar(); }
      if ((t = e.target.closest('[data-cxconectar]'))) {
        t.disabled = true;
        const x = await api('POST', '/api/banco/conexion/conectar', { banco: el.querySelector('#cxBanco').value });
        t.disabled = false;
        if (!x.ok) return toast(x.error || 'No se pudo conectar');
        location.href = x.url; return;
      }
      if ((t = e.target.closest('[data-cxsync]'))) {
        t.disabled = true; toast('Leyendo el banco…');
        const x = await api('POST', '/api/banco/conexion/actualizar');
        toast(x.ok ? x.nuevos + ' movimientos nuevos' + (x.conciliados ? ' · ' + x.conciliados + ' conciliados solos' : '') : x.error || 'Error'); return cargar();
      }
      if (e.target.closest('[data-cxquitar]')) {
        if (!confirm('¿Quitar el permiso del banco? Los movimientos que ya entraron se quedan.')) return;
        const x = await api('POST', '/api/banco/conexion/desconectar'); toast(x.ok ? 'Desconectado' : x.error || 'Error'); return pintar();
      }
      if (e.target.closest('[data-recon]')) { const x = await api('POST', '/api/banco/reconciliar'); toast(x.ok ? x.conciliados + ' conciliados · ' + x.sugeridos + ' para revisar' : x.error || 'Error'); return cargar(); }
    };
    const onChange = e => {
      if (e.target.id === 'gsTrim') { st.trim = e.target.value; return pintar(); }
      if (e.target.id === 'bnFile') return subir(e.target.files[0]);
      if (e.target.dataset && e.target.dataset.iasel) { const i = Number(e.target.dataset.iasel); e.target.checked ? st.iaSel.add(i) : st.iaSel.delete(i); return; }
      if (e.target.id === 'iaSiempre') { st.iaSiempre = e.target.checked; return; }
      if (e.target.id === 'cxPem' && e.target.files[0]) { const f = e.target.files[0]; f.text().then(txt => { st.cxPem = txt; st.cxPemN = f.name; const n = el.querySelector('#cxPemN'); if (n) n.textContent = '✔ ' + f.name; }); return; }
      const c = e.target.closest('[data-rp]');
      if (c) { st.remesa = st.remesa || new Set(); c.checked ? st.remesa.add(Number(c.dataset.rp)) : st.remesa.delete(Number(c.dataset.rp)); const f = el.querySelector('#rmFecha'); st.rmFecha = f ? f.value : st.rmFecha; return pintar(); }
      if (e.target.id === 'rmFecha') st.rmFecha = e.target.value;
    };
    const onInput = e => { if (e.target.id === 'iaTxt') { st.iaTxt = e.target.value; st.iaIns = true; return; } if (e.target.id === 'bnQ') { clearTimeout(tQ); tQ = setTimeout(() => { st.q = e.target.value.trim(); pintar().then(() => { const i = el.querySelector('#bnQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 400); } };
    el.addEventListener('click', onClick); el.addEventListener('change', onChange); el.addEventListener('input', onInput);
    await cargar();
    return { destroy() { clearTimeout(st.tIA); el.removeEventListener('click', onClick); el.removeEventListener('change', onChange); el.removeEventListener('input', onInput); } };
  }
};
