// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-blue; icon-glyph: car;

/*
 * ===============================================================
 *  REYMAN WIDGET · App Reyman en la pantalla del iPhone / iPad
 *  Talleres Reyman · Scriptable
 * ===============================================================
 *
 *  Un solo script para todos los widgets. Qué enseña cada widget se
 *  elige en el "Parameter" del widget (mantén pulsado el widget →
 *  Editar widget → Parameter):
 *
 *    resumen     → lo más importante según tu rol (por defecto)
 *    taller      → coches en el taller por estado
 *    avisos      → avisos pendientes y urgentes
 *    fichajes    → quién está trabajando ahora y en qué
 *    mio         → mi trabajo en marcha y mis coches (mecánicos)
 *    indicadores → productividad del mes frente al objetivo
 *
 *  Tamaños: pequeño, mediano, grande, extra grande (iPad) y los de
 *  la pantalla de bloqueo (círculo, rectángulo y línea).
 *
 *  Primera vez: abre este script dentro de Scriptable y pega el
 *  código de widget que te da la App Reyman (Ajustes → 📱 Widgets).
 *  Sin código funciona en MODO DEMO con datos de ejemplo.
 */

// ---------------------------------------------------------------
// Configuración
// ---------------------------------------------------------------
const APP_URL = "https://app.talleresreyman.es";
const API_URL = APP_URL + "/api/widget";
const KEY_TOKEN = "reyman_widget_token";
const CACHE_FILE = "reyman_widget_cache.json";
const REFRESCO_MIN = 10;          // iOS decide al final; esto es lo que pedimos
const DATOS_VIEJOS_MIN = 45;      // a partir de aquí se marca "sin actualizar"

// Colores de Reyman (azul del logo) con versión oscura
const C = {
  azul: new Color("#1B5CA8"),
  azulOsc: new Color("#123E73"),
  gris: new Color("#9AA5B1"),
  fondo: Color.dynamic(new Color("#FFFFFF"), new Color("#0F1A2A")),
  fondo2: Color.dynamic(new Color("#EEF3FA"), new Color("#18263B")),
  texto: Color.dynamic(new Color("#14202E"), new Color("#F2F5F9")),
  suave: Color.dynamic(new Color("#5B6775"), new Color("#9FB0C3")),
  verde: new Color("#1E9E5A"),
  ambar: new Color("#E39B17"),
  rojo: new Color("#D64545"),
  blanco: Color.white(),
};

// Grupos del taller (los mismos que en la App Reyman): icono, color y orden
const ESTILO = {
  rep: { s: "wrench.and.screwdriver.fill", c: C.azul, o: 1 },
  par: { s: "pause.circle.fill", c: C.ambar, o: 2 },
  aca: { s: "checkmark.seal.fill", c: C.verde, o: 3 },
  hoy: { s: "calendar", c: C.azulOsc, o: 4 },
  pru: { s: "drop.fill", c: C.gris, o: 5 },
  trend: { s: "doc.text.fill", c: C.gris, o: 6 },
};
function estados(t) {
  return ((t && t.grupos) || []).map(g => {
    const e = ESTILO[g.k] || { s: "circle.fill", c: C.gris, o: 9 };
    return { k: g.k, t: g.t, n: g.n, s: e.s, c: e.c, o: e.o };
  }).sort((a, b) => a.o - b.o);
}
const grupo = (t, k) => { const g = ((t && t.grupos) || []).find(x => x.k === k); return g ? g.n : null; };

// ---------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------
const familia = config.widgetFamily || "medium";
let modo = ((args.widgetParameter || "") + "").trim().toLowerCase() || "resumen";

if (config.runsInApp && !config.runsInWidget) {
  await menuApp();
} else {
  const res = await cargarDatos();
  const w = await construir(res, familia, modo);
  Script.setWidget(w);
}
Script.complete();

// ---------------------------------------------------------------
// Menú al abrir el script en la app Scriptable
// ---------------------------------------------------------------
async function menuApp() {
  const tieneToken = Keychain.contains(KEY_TOKEN);
  const a = new Alert();
  a.title = "Reyman Widget";
  a.message = tieneToken
    ? "Conectado a la App Reyman."
    : "Sin código: los widgets salen en MODO DEMO.";
  a.addAction(tieneToken ? "Cambiar código de widget" : "Pegar código de widget");
  a.addAction("Ver widget pequeño");
  a.addAction("Ver widget mediano");
  a.addAction("Ver widget grande");
  if (tieneToken) a.addDestructiveAction("Quitar código (modo demo)");
  a.addCancelAction("Cerrar");
  const r = await a.presentSheet();
  if (r === -1) return;

  if (r === 0) return pedirToken();
  if (tieneToken && r === 4) {
    Keychain.remove(KEY_TOKEN);
    borrarCache();
    return aviso("Listo", "Código quitado. Los widgets vuelven al modo demo.");
  }

  const fam = ["", "small", "medium", "large"][r];
  const m = await elegirModo();
  if (!m) return;
  const res = await cargarDatos();
  const w = await construir(res, fam, m);
  if (fam === "small") await w.presentSmall();
  else if (fam === "medium") await w.presentMedium();
  else await w.presentLarge();
}

async function elegirModo() {
  const modos = ["resumen", "taller", "avisos", "fichajes", "mio", "indicadores"];
  const a = new Alert();
  a.title = "¿Qué quieres ver?";
  a.message = "Es lo mismo que pondrás en «Parameter» al añadir el widget.";
  modos.forEach(m => a.addAction(m));
  a.addCancelAction("Cancelar");
  const r = await a.presentSheet();
  return r === -1 ? null : modos[r];
}

async function pedirToken() {
  const a = new Alert();
  a.title = "Código de widget";
  a.message = "En la App Reyman: Ajustes → 📱 Widgets → «Crear código». Cópialo y pégalo aquí. Solo da acceso de lectura y lo puedes anular desde la app.";
  a.addSecureTextField("rw_…", Pasteboard.paste() && /^rw_/.test(Pasteboard.paste()) ? Pasteboard.paste() : "");
  a.addAction("Guardar");
  a.addCancelAction("Cancelar");
  if ((await a.present()) === -1) return;
  const t = (a.textFieldValue(0) || "").trim();
  if (!/^rw_[A-Za-z0-9_-]{20,}$/.test(t)) {
    return aviso("Código no válido", "Debe empezar por rw_ y tener al menos 20 caracteres más.");
  }
  Keychain.set(KEY_TOKEN, t);
  borrarCache();
  const prueba = await pedirApi(t);
  if (prueba.ok) {
    aviso("Conectado ✅", "Hola " + (prueba.datos.usuario || "") + ". Ya puedes añadir los widgets a la pantalla de inicio.");
  } else {
    aviso("Guardado, pero no conecta", prueba.error || "Revisa la conexión y vuelve a probar.");
  }
}

async function aviso(titulo, texto) {
  const a = new Alert();
  a.title = titulo;
  a.message = texto;
  a.addAction("OK");
  await a.present();
}

// ---------------------------------------------------------------
// Datos: API → caché → demo
// ---------------------------------------------------------------
async function cargarDatos() {
  if (!Keychain.contains(KEY_TOKEN)) return { datos: demo(), demo: true };
  const token = Keychain.get(KEY_TOKEN);
  const r = await pedirApi(token);
  if (r.ok) {
    guardarCache(r.datos);
    return { datos: r.datos };
  }
  const cache = leerCache();
  if (cache) return { datos: cache, viejo: true, error: r.error };
  return { datos: null, error: r.error };
}

async function pedirApi(token) {
  try {
    const req = new Request(API_URL);
    req.headers = { Authorization: "Bearer " + token, Accept: "application/json" };
    req.timeoutInterval = 12;
    const j = await req.loadJSON();
    const st = req.response ? req.response.statusCode : 0;
    if (st === 401) return { ok: false, error: "Código anulado o caducado. Crea otro en la app." };
    if (st !== 200 || !j || !j.ok) return { ok: false, error: (j && j.error) || ("Error " + st) };
    j._recibido = Date.now();
    return { ok: true, datos: j };
  } catch (e) {
    return { ok: false, error: "Sin conexión" };
  }
}

function fm() {
  try { return FileManager.local(); } catch (e) { return null; }
}
function rutaCache() {
  const f = fm();
  return f ? f.joinPath(f.cacheDirectory(), CACHE_FILE) : null;
}
function guardarCache(d) {
  try { fm().writeString(rutaCache(), JSON.stringify(d)); } catch (e) {}
}
function leerCache() {
  try {
    const p = rutaCache();
    if (p && fm().fileExists(p)) return JSON.parse(fm().readString(p));
  } catch (e) {}
  return null;
}
function borrarCache() {
  try { const p = rutaCache(); if (p && fm().fileExists(p)) fm().remove(p); } catch (e) {}
}

// ---------------------------------------------------------------
// Construcción del widget
// ---------------------------------------------------------------
async function construir(res, fam, m) {
  const w = new ListWidget();
  w.backgroundColor = C.fondo;
  w.refreshAfterDate = new Date(Date.now() + REFRESCO_MIN * 60000);

  const d = res.datos;
  const acc = fam.indexOf("accessory") === 0;

  if (!d) {
    if (acc) return accesorioError(w, fam);
    cabecera(w, fam, null, res);
    w.addSpacer();
    texto(w, "No hay datos", 15, true, C.texto);
    texto(w, res.error || "Sin conexión", 12, false, C.suave);
    w.addSpacer();
    w.url = APP_URL;
    return w;
  }

  if (m === "resumen") m = modoPorRol(d, fam);
  if (!puedeVer(d, m)) m = modoPorRol(d, fam);

  w.url = urlModo(m);

  if (acc) return accesorio(w, fam, m, d);

  w.setPadding(fam === "small" ? 12 : 14, 14, 12, 14);
  cabecera(w, fam, d, res, m);
  w.addSpacer(fam === "small" ? 6 : 8);

  if (m === "taller") vistaTaller(w, fam, d);
  else if (m === "avisos") vistaAvisos(w, fam, d);
  else if (m === "fichajes") vistaFichajes(w, fam, d);
  else if (m === "mio") vistaMio(w, fam, d);
  else if (m === "indicadores") vistaIndicadores(w, fam, d);
  else vistaPanel(w, fam, d);

  w.addSpacer();
  pie(w, fam, d, res);
  return w;
}

function modoPorRol(d, fam) {
  if (d.mio && (!d.taller || d.rol === "mecanico")) return "mio";
  if (fam === "small") return d.avisos && d.avisos.urgentes > 0 ? "avisos" : "taller";
  return "panel";
}

function puedeVer(d, m) {
  const mapa = { taller: "taller", avisos: "avisos", fichajes: "fichajes", mio: "mio", indicadores: "indicadores", panel: "taller" };
  return !mapa[m] || !!d[mapa[m]];
}

function urlModo(m) {
  if (m === "fichajes") return APP_URL + "/fichajes";
  if (m === "avisos") return APP_URL + "/#/avisos";
  if (m === "indicadores") return APP_URL + "/#/indicadores";
  return APP_URL + "/#/taller";
}

// ---------------------------------------------------------------
// Piezas comunes
// ---------------------------------------------------------------
function cabecera(w, fam, d, res, m) {
  const s = w.addStack();
  s.centerAlignContent();
  const ic = s.addImage(SFSymbol.named("car.fill").image);
  ic.imageSize = new Size(14, 14);
  ic.tintColor = C.azul;
  s.addSpacer(5);
  const t = s.addText(fam === "small" ? "REYMAN" : "TALLERES REYMAN");
  t.font = Font.heavySystemFont(fam === "small" ? 12 : 13);
  t.textColor = C.azul;
  s.addSpacer();
  if (res.demo) {
    etiqueta(s, "DEMO", C.ambar);
  } else if (res.viejo) {
    etiqueta(s, "SIN ACTUALIZAR", C.rojo);
  } else if (m && fam !== "small") {
    const titulos = { taller: "Taller", avisos: "Avisos", fichajes: "Ahora mismo", mio: "Mi trabajo", indicadores: "Indicadores", panel: "Hoy" };
    const x = s.addText(titulos[m] || "");
    x.font = Font.semiboldSystemFont(12);
    x.textColor = C.suave;
  }
}

function etiqueta(s, txt, color) {
  const e = s.addStack();
  e.backgroundColor = color;
  e.cornerRadius = 4;
  e.setPadding(1, 5, 1, 5);
  const t = e.addText(txt);
  t.font = Font.boldSystemFont(9);
  t.textColor = C.blanco;
}

function pie(w, fam, d, res) {
  const s = w.addStack();
  s.centerAlignContent();
  const base = d._recibido || (d.actualizado ? Date.parse(d.actualizado) : Date.now());
  const t = s.addText((fam === "small" ? "" : "Actualizado ") + hora(new Date(base)));
  t.font = Font.systemFont(9);
  const viejo = Date.now() - base > DATOS_VIEJOS_MIN * 60000;
  t.textColor = viejo ? C.rojo : C.suave;
  if (fam !== "small" && d.usuario) {
    s.addSpacer();
    const u = s.addText(d.usuario);
    u.font = Font.systemFont(9);
    u.textColor = C.suave;
  }
}

function texto(c, txt, tam, negrita, color, lineas) {
  const t = c.addText(String(txt == null ? "" : txt));
  t.font = negrita ? Font.boldSystemFont(tam) : Font.systemFont(tam);
  t.textColor = color || C.texto;
  t.lineLimit = lineas || 1;
  t.minimumScaleFactor = 0.7;
  return t;
}

function cifra(c, num, tam, color) {
  const t = c.addText(String(num == null ? "–" : num));
  t.font = Font.boldRoundedSystemFont(tam);
  t.textColor = color || C.texto;
  t.minimumScaleFactor = 0.6;
  return t;
}

function caja(c, fondo) {
  const s = c.addStack();
  s.layoutVertically();
  s.backgroundColor = fondo || C.fondo2;
  s.cornerRadius = 10;
  s.setPadding(7, 9, 7, 9);
  return s;
}

function simbolo(c, nombre, tam, color) {
  const sym = SFSymbol.named(nombre);
  const i = c.addImage((sym || SFSymbol.named("circle")).image);
  i.imageSize = new Size(tam, tam);
  i.tintColor = color || C.azul;
  return i;
}

function hora(dt) {
  const f = new DateFormatter();
  f.locale = "es_ES";
  f.dateFormat = "HH:mm";
  return f.string(dt);
}

function minutosDesde(iso) {
  if (!iso) return 0;
  return Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
}

function duracion(min) {
  if (min < 60) return min + " min";
  const h = Math.floor(min / 60), r = min % 60;
  return h + " h" + (r ? " " + String(r).padStart(2, "0") : "");
}

function colorTiempo(min, previsto) {
  if (!previsto) return C.suave;
  if (min > previsto) return C.rojo;
  if (min > previsto * 0.85) return C.ambar;
  return C.verde;
}

function barra(c, frac, ancho, color, alto) {
  alto = alto || 6;
  frac = Math.max(0, Math.min(1, frac || 0));
  const ctx = new DrawContext();
  ctx.size = new Size(ancho, alto);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const fondo = new Path();
  fondo.addRoundedRect(new Rect(0, 0, ancho, alto), alto / 2, alto / 2);
  ctx.addPath(fondo);
  ctx.setFillColor(new Color("#9AA5B1", 0.3));
  ctx.fillPath();
  if (frac > 0) {
    const p = new Path();
    p.addRoundedRect(new Rect(0, 0, Math.max(alto, ancho * frac), alto), alto / 2, alto / 2);
    ctx.addPath(p);
    ctx.setFillColor(color);
    ctx.fillPath();
  }
  const img = c.addImage(ctx.getImage());
  img.imageSize = new Size(ancho, alto);
  return img;
}

function anillo(frac, tam, color, grosor) {
  frac = Math.max(0, Math.min(1, frac || 0));
  const ctx = new DrawContext();
  ctx.size = new Size(tam, tam);
  ctx.opaque = false;
  ctx.respectScreenScale = true;
  const cx = tam / 2, cy = tam / 2, r = tam / 2 - grosor / 2;
  const puntos = (desde, hasta) => {
    const p = new Path();
    const n = Math.max(2, Math.round(80 * (hasta - desde)));
    for (let i = 0; i <= n; i++) {
      const a = -Math.PI / 2 + 2 * Math.PI * (desde + (hasta - desde) * i / n);
      const pt = new Point(cx + r * Math.cos(a), cy + r * Math.sin(a));
      i ? p.addLine(pt) : p.move(pt);
    }
    return p;
  };
  ctx.setLineWidth(grosor);
  ctx.setStrokeColor(new Color("#9AA5B1", 0.3));
  ctx.addPath(puntos(0, 1));
  ctx.strokePath();
  if (frac > 0) {
    ctx.setStrokeColor(color);
    ctx.addPath(puntos(0, frac));
    ctx.strokePath();
  }
  return ctx.getImage();
}

// ---------------------------------------------------------------
// Vista: TALLER
// ---------------------------------------------------------------
function vistaTaller(w, fam, d) {
  const t = d.taller || {};
  if (fam === "small") {
    const s = w.addStack();
    s.layoutVertically();
    cifra(s, t.en_taller, 40, C.azul);
    texto(s, "coches en el taller", 11, false, C.suave);
    w.addSpacer(6);
    estados(t).slice(0, 3).forEach(e => filaMini(w, e));
    return;
  }

  const fila = w.addStack();
  fila.centerAlignContent();
  const izq = fila.addStack();
  izq.layoutVertically();
  cifra(izq, t.en_taller, fam === "medium" ? 38 : 46, C.azul);
  texto(izq, "en el taller", 11, false, C.suave);
  fila.addSpacer(12);

  const rejilla = fila.addStack();
  rejilla.layoutVertically();
  const r1 = rejilla.addStack(); r1.spacing = 6;
  const r2 = rejilla.addStack(); r2.spacing = 6;
  rejilla.spacing = 6;
  const es = estados(t);
  es.slice(0, 2).forEach(e => tarjetaEstado(r1, e));
  es.slice(2, 4).forEach(e => tarjetaEstado(r2, e));

  if (fam !== "medium" && Array.isArray(t.retrasados) && t.retrasados.length) {
    w.addSpacer(10);
    texto(w, "Entrega prevista pasada", 12, true, C.rojo);
    w.addSpacer(3);
    t.retrasados.slice(0, fam === "extraLarge" ? 8 : 5).forEach(o => lineaCoche(w, o, C.rojo));
  }
}

function filaMini(w, e) {
  const s = w.addStack();
  s.centerAlignContent();
  simbolo(s, e.s, 10, e.c);
  s.addSpacer(4);
  texto(s, e.t, 11, false, C.texto);
  s.addSpacer();
  texto(s, e.n == null ? "–" : e.n, 12, true, e.c);
}

function tarjetaEstado(fila, e) {
  const b = fila.addStack();
  b.layoutVertically();
  b.backgroundColor = C.fondo2;
  b.cornerRadius = 9;
  b.setPadding(5, 8, 5, 8);
  b.size = new Size(92, 0);
  const a = b.addStack();
  a.centerAlignContent();
  simbolo(a, e.s, 11, e.c);
  a.addSpacer(4);
  cifra(a, e.n, 17, e.c);
  texto(b, e.t, 9, false, C.suave);
}

function lineaCoche(c, o, color) {
  const s = c.addStack();
  s.centerAlignContent();
  const m = s.addText(o.matricula || "—");
  m.font = Font.semiboldMonospacedSystemFont(11);
  m.textColor = color || C.texto;
  s.addSpacer(6);
  texto(s, [o.modelo, o.situacion].filter(Boolean).join(" · "), 11, false, C.suave);
  s.addSpacer();
  if (o.dias != null) texto(s, o.dias + " d", 10, true, color || C.suave);
}

// ---------------------------------------------------------------
// Vista: AVISOS
// ---------------------------------------------------------------
function vistaAvisos(w, fam, d) {
  const a = d.avisos || {};
  const urgColor = a.urgentes > 0 ? C.rojo : C.verde;

  const s = w.addStack();
  s.centerAlignContent();
  const izq = s.addStack();
  izq.layoutVertically();
  cifra(izq, a.pendientes, fam === "small" ? 36 : 40, C.azul);
  texto(izq, "pendientes", 11, false, C.suave);
  s.addSpacer(fam === "small" ? 8 : 16);
  const der = s.addStack();
  der.layoutVertically();
  cifra(der, a.urgentes, fam === "small" ? 24 : 28, urgColor);
  texto(der, "urgentes", 11, false, C.suave);

  if (fam === "small") return;

  w.addSpacer(8);
  const max = fam === "medium" ? 2 : fam === "large" ? 7 : 10;
  const lista = (a.ultimos || []).slice(0, max);
  if (!lista.length) {
    texto(w, "Nada pendiente 👌", 12, false, C.suave);
    return;
  }
  lista.forEach(x => {
    const f = w.addStack();
    f.centerAlignContent();
    simbolo(f, x.prioridad === "urgente" ? "exclamationmark.circle.fill" : "bell.fill", 11, x.prioridad === "urgente" ? C.rojo : C.azul);
    f.addSpacer(5);
    texto(f, x.titulo, 12, x.prioridad === "urgente", C.texto);
    f.addSpacer();
    texto(f, x.categoria || "", 10, false, C.suave);
    w.addSpacer(3);
  });
}

// ---------------------------------------------------------------
// Vista: FICHAJES (quién está trabajando)
// ---------------------------------------------------------------
function vistaFichajes(w, fam, d) {
  const f = d.fichajes || {};
  const enMarcha = f.en_marcha || [];
  const sin = f.sin_fichar || [];

  if (fam === "small") {
    cifra(w, enMarcha.length, 38, C.verde);
    texto(w, "trabajando ahora", 11, false, C.suave);
    w.addSpacer(4);
    if (sin.length) texto(w, "Sin fichar: " + sin.join(", "), 10, true, C.rojo, 2);
    else texto(w, "Todos fichados", 10, false, C.verde);
    return;
  }

  const max = fam === "medium" ? 3 : fam === "large" ? 7 : 10;
  if (!enMarcha.length) texto(w, "Nadie con un trabajo en marcha", 12, false, C.suave);
  enMarcha.slice(0, max).forEach(x => {
    const min = minutosDesde(x.desde);
    const r = w.addStack();
    r.centerAlignContent();
    const n = r.addText(x.nombre || "");
    n.font = Font.boldSystemFont(12);
    n.textColor = C.texto;
    n.lineLimit = 1;
    r.addSpacer(6);
    const m = r.addText(x.matricula || (x.ot === "NP" ? "Sin OT" : ""));
    m.font = Font.semiboldMonospacedSystemFont(11);
    m.textColor = C.azul;
    r.addSpacer(6);
    texto(r, x.trabajo || "", 11, false, C.suave);
    r.addSpacer();
    texto(r, duracion(min) + (x.previsto_min ? " / " + duracion(x.previsto_min) : ""), 11, true, colorTiempo(min, x.previsto_min));
    w.addSpacer(4);
  });
  if (sin.length) {
    w.addSpacer(4);
    texto(w, "Sin fichar: " + sin.join(", "), 11, true, C.rojo, 2);
  }
}

// ---------------------------------------------------------------
// Vista: MI TRABAJO (mecánico)
// ---------------------------------------------------------------
function vistaMio(w, fam, d) {
  const mio = d.mio || {};
  const t = mio.trabajo_en_marcha;

  const bloque = caja(w, t ? C.fondo2 : C.fondo2);
  if (t) {
    const min = minutosDesde(t.desde);
    const a = bloque.addStack();
    a.centerAlignContent();
    simbolo(a, "play.circle.fill", 14, C.verde);
    a.addSpacer(5);
    const m = a.addText(t.matricula || (t.ot === "NP" ? "Sin OT" : "—"));
    m.font = Font.boldMonospacedSystemFont(fam === "small" ? 14 : 16);
    m.textColor = C.texto;
    if (fam !== "small") {
      a.addSpacer(6);
      texto(a, t.modelo || "", 12, false, C.suave);
    }
    texto(bloque, t.trabajo || "", fam === "small" ? 11 : 12, false, C.texto, fam === "small" ? 2 : 1);
    bloque.addSpacer(4);
    const col = colorTiempo(min, t.previsto_min);
    const b = bloque.addStack();
    b.centerAlignContent();
    texto(b, duracion(min), 13, true, col);
    if (t.previsto_min) {
      texto(b, " / " + duracion(t.previsto_min), 11, false, C.suave);
      if (fam !== "small") {
        b.addSpacer(8);
        barra(b, min / t.previsto_min, fam === "medium" ? 120 : 170, col, 6);
      }
    }
  } else {
    const a = bloque.addStack();
    a.centerAlignContent();
    simbolo(a, "pause.circle.fill", 14, C.ambar);
    a.addSpacer(5);
    texto(a, "Sin trabajo en marcha", 13, true, C.ambar);
    texto(bloque, "Toca para fichar", 11, false, C.suave);
  }

  if (fam === "small") return;

  w.addSpacer(8);
  const coches = mio.coches || [];
  texto(w, "Mis coches · " + coches.length, 12, true, C.azul);
  w.addSpacer(3);
  const max = fam === "medium" ? 2 : fam === "large" ? 7 : 10;
  coches.slice(0, max).forEach(o => { lineaCoche(w, o); w.addSpacer(2); });

  if (fam !== "medium" && mio.hoy_min != null) {
    w.addSpacer(6);
    texto(w, "Fichado hoy: " + duracion(mio.hoy_min), 11, false, C.suave);
  }
}

// ---------------------------------------------------------------
// Vista: INDICADORES
// ---------------------------------------------------------------
function vistaIndicadores(w, fam, d) {
  const i = d.indicadores || {};
  const obj = i.objetivo || 85;
  const p = i.productividad;
  const col = p == null ? C.suave : p >= obj ? C.verde : p >= (i.ambar || 75) ? C.ambar : C.rojo;

  const s = w.addStack();
  s.centerAlignContent();
  const tam = fam === "small" ? 70 : 84;
  const marco = s.addStack();
  marco.size = new Size(tam, tam);
  marco.backgroundImage = anillo(p == null ? 0 : p / 100, tam, col, 8);
  marco.centerAlignContent();
  marco.layoutVertically();
  marco.addSpacer();
  const fila = marco.addStack();
  fila.addSpacer();
  cifra(fila, p == null ? "–" : Math.round(p) + "%", fam === "small" ? 17 : 20, col);
  fila.addSpacer();
  marco.addSpacer();

  if (fam === "small") {
    w.addSpacer(4);
    texto(w, "Productividad · obj. " + obj + "%", 10, false, C.suave);
    return;
  }

  s.addSpacer(14);
  const der = s.addStack();
  der.layoutVertically();
  der.spacing = 3;
  texto(der, "Productividad " + (i.periodo || "del mes"), 12, true, C.texto);
  texto(der, "Objetivo " + obj + "%", 11, false, C.suave);
  if (i.horas_vendidas != null) texto(der, "Vendidas " + num(i.horas_vendidas) + " h · Presencia " + num(i.horas_presencia) + " h", 11, false, C.suave);
  if (i.ocupacion != null) texto(der, "Ocupación " + Math.round(i.ocupacion) + "% · Eficiencia " + Math.round(i.eficiencia) + "%", 11, false, C.suave);

  if (fam !== "medium" && Array.isArray(i.mecanicos)) {
    w.addSpacer(10);
    i.mecanicos.slice(0, fam === "extraLarge" ? 10 : 6).forEach(m => {
      const r = w.addStack();
      r.centerAlignContent();
      const n = r.addText(m.nombre || "");
      n.font = Font.systemFont(12);
      n.textColor = C.texto;
      n.lineLimit = 1;
      r.addSpacer();
      const c2 = m.productividad == null ? C.suave : m.productividad >= obj ? C.verde : m.productividad >= (i.ambar || 75) ? C.ambar : C.rojo;
      barra(r, (m.productividad || 0) / 100, 110, c2, 6);
      r.addSpacer(6);
      texto(r, m.productividad == null ? "–" : Math.round(m.productividad) + "%", 11, true, c2);
      w.addSpacer(4);
    });
  }
}

function num(x) {
  if (x == null) return "–";
  return (Math.round(x * 10) / 10).toString().replace(".", ",");
}

// ---------------------------------------------------------------
// Vista: PANEL (resumen de oficina/administración)
// ---------------------------------------------------------------
function vistaPanel(w, fam, d) {
  const t = d.taller || {};
  const a = d.avisos || {};
  const f = d.fichajes || {};

  const fila = w.addStack();
  fila.spacing = 6;
  bloqueCifra(fila, "car.2.fill", t.en_taller, "en taller", C.azul);
  bloqueCifra(fila, "bell.badge.fill", a.pendientes, a.urgentes ? a.urgentes + " urgentes" : "avisos", a.urgentes ? C.rojo : C.azul);
  bloqueCifra(fila, "person.2.fill", f.en_marcha ? f.en_marcha.length : null, "trabajando", C.verde);
  if (fam !== "medium" && d.indicadores) {
    const p = d.indicadores.productividad;
    const obj = d.indicadores.objetivo || 85;
    bloqueCifra(fila, "gauge.with.dots.needle.50percent", p == null ? null : Math.round(p) + "%", "productiv.", p == null ? C.suave : p >= obj ? C.verde : C.ambar);
  }

  if (fam === "medium") {
    w.addSpacer(8);
    const urg = (a.ultimos || []).find(x => x.prioridad === "urgente");
    const sin = f.sin_fichar || [];
    if (urg) {
      const r = w.addStack(); r.centerAlignContent();
      simbolo(r, "exclamationmark.circle.fill", 11, C.rojo); r.addSpacer(4);
      texto(r, urg.titulo, 11, true, C.rojo);
    } else if (sin.length) {
      texto(w, "Sin fichar: " + sin.join(", "), 11, true, C.rojo);
    } else {
      const est = estados(t).map(e => e.t + " " + e.n).join(" · ");
      texto(w, est, 11, false, C.suave);
    }
    return;
  }

  // Grande / iPad: estados + quién trabaja + avisos
  w.addSpacer(10);
  const est = w.addStack();
  est.spacing = 6;
  estados(t).forEach(e => {
    const b = est.addStack();
    b.backgroundColor = C.fondo2;
    b.cornerRadius = 8;
    b.setPadding(4, 7, 4, 7);
    b.centerAlignContent();
    simbolo(b, e.s, 10, e.c);
    b.addSpacer(3);
    texto(b, e.n, 12, true, e.c);
    b.addSpacer(3);
    texto(b, e.t, 9, false, C.suave);
  });

  const columnas = fam === "extraLarge";
  const cuerpo = w.addStack();
  cuerpo.layoutHorizontally();
  cuerpo.topAlignContent();
  const c1 = cuerpo.addStack(); c1.layoutVertically();
  if (columnas) cuerpo.addSpacer(18);
  const c2 = columnas ? cuerpo.addStack() : c1;
  c2.layoutVertically();

  c1.addSpacer(10);
  texto(c1, "Trabajando ahora", 12, true, C.azul);
  c1.addSpacer(3);
  const em = f.en_marcha || [];
  if (!em.length) texto(c1, "Nadie con trabajo en marcha", 11, false, C.suave);
  em.slice(0, columnas ? 8 : 4).forEach(x => {
    const min = minutosDesde(x.desde);
    const r = c1.addStack(); r.centerAlignContent();
    texto(r, x.nombre, 11, true, C.texto);
    r.addSpacer(5);
    const m = r.addText(x.matricula || (x.ot === "NP" ? "Sin OT" : ""));
    m.font = Font.semiboldMonospacedSystemFont(10); m.textColor = C.azul;
    r.addSpacer();
    texto(r, duracion(min), 10, true, colorTiempo(min, x.previsto_min));
    c1.addSpacer(2);
  });
  if ((f.sin_fichar || []).length) texto(c1, "Sin fichar: " + f.sin_fichar.join(", "), 10, true, C.rojo, 2);

  c2.addSpacer(10);
  texto(c2, "Avisos", 12, true, C.azul);
  c2.addSpacer(3);
  const ul = (a.ultimos || []).slice(0, columnas ? 8 : 3);
  if (!ul.length) texto(c2, "Nada pendiente 👌", 11, false, C.suave);
  ul.forEach(x => {
    const r = c2.addStack(); r.centerAlignContent();
    simbolo(r, x.prioridad === "urgente" ? "exclamationmark.circle.fill" : "bell.fill", 10, x.prioridad === "urgente" ? C.rojo : C.azul);
    r.addSpacer(4);
    texto(r, x.titulo, 11, x.prioridad === "urgente", C.texto);
    c2.addSpacer(2);
  });
}

function bloqueCifra(fila, sym, valor, etiquetaTxt, color) {
  const b = fila.addStack();
  b.layoutVertically();
  b.backgroundColor = C.fondo2;
  b.cornerRadius = 10;
  b.setPadding(6, 8, 6, 8);
  const a = b.addStack();
  a.centerAlignContent();
  simbolo(a, sym, 11, color);
  a.addSpacer();
  cifra(b, valor, 22, color);
  texto(b, etiquetaTxt, 9, false, C.suave);
}

// ---------------------------------------------------------------
// Pantalla de bloqueo (accesorios)
// ---------------------------------------------------------------
function accesorio(w, fam, m, d) {
  const t = d.taller || {};
  const a = d.avisos || {};
  const mio = d.mio || {};
  const tm = mio.trabajo_en_marcha;

  if (fam === "accessoryInline") {
    let s;
    if (m === "mio") s = tm ? "🔧 " + (tm.matricula || "Sin OT") + " · " + duracion(minutosDesde(tm.desde)) : "⏸ Sin trabajo en marcha";
    else if (m === "avisos") s = "🔔 " + (a.pendientes || 0) + " avisos" + (a.urgentes ? " · " + a.urgentes + " urg." : "");
    else s = "🚗 " + (t.en_taller ?? "–") + " en taller · " + (grupo(t, "aca") ?? 0) + " acabados";
    w.addText(s);
    return w;
  }

  if (fam === "accessoryCircular") {
    w.addAccessoryWidgetBackground = true;
    let valor, sym;
    if (m === "mio") { valor = tm ? Math.round(minutosDesde(tm.desde)) + "'" : "—"; sym = tm ? "play.fill" : "pause.fill"; }
    else if (m === "avisos") { valor = a.urgentes || a.pendientes || 0; sym = a.urgentes ? "exclamationmark" : "bell.fill"; }
    else if (m === "indicadores" && d.indicadores) { valor = Math.round(d.indicadores.productividad || 0) + "%"; sym = "gauge"; }
    else { valor = t.en_taller ?? "–"; sym = "car.fill"; }
    w.addSpacer();
    const s1 = w.addStack(); s1.addSpacer();
    const i = s1.addImage(SFSymbol.named(sym).image); i.imageSize = new Size(12, 12); i.tintColor = Color.white();
    s1.addSpacer();
    const s2 = w.addStack(); s2.addSpacer();
    const x = s2.addText(String(valor)); x.font = Font.boldRoundedSystemFont(16); x.minimumScaleFactor = 0.5;
    s2.addSpacer();
    w.addSpacer();
    return w;
  }

  // accessoryRectangular
  const h = w.addStack();
  h.centerAlignContent();
  const ic = h.addImage(SFSymbol.named("car.fill").image);
  ic.imageSize = new Size(11, 11);
  h.addSpacer(3);
  const tt = h.addText("REYMAN");
  tt.font = Font.boldSystemFont(11);

  if (m === "mio") {
    if (tm) {
      const l1 = w.addText((tm.matricula || "Sin OT") + " · " + duracion(minutosDesde(tm.desde)) + (tm.previsto_min ? "/" + duracion(tm.previsto_min) : ""));
      l1.font = Font.semiboldSystemFont(13);
      const l2 = w.addText(tm.trabajo || ""); l2.font = Font.systemFont(11); l2.lineLimit = 1;
    } else {
      const l1 = w.addText("Sin trabajo en marcha"); l1.font = Font.semiboldSystemFont(13);
      const l2 = w.addText((mio.coches || []).length + " coches asignados"); l2.font = Font.systemFont(11);
    }
  } else if (m === "avisos") {
    const l1 = w.addText((a.pendientes || 0) + " avisos · " + (a.urgentes || 0) + " urgentes"); l1.font = Font.semiboldSystemFont(13);
    const u = (a.ultimos || [])[0];
    if (u) { const l2 = w.addText(u.titulo); l2.font = Font.systemFont(11); l2.lineLimit = 1; }
  } else {
    const l1 = w.addText((t.en_taller ?? "–") + " en taller · " + (grupo(t, "aca") ?? 0) + " acabados"); l1.font = Font.semiboldSystemFont(13);
    const l2 = w.addText((grupo(t, "rep") ?? 0) + " en reparación · " + (a.urgentes || 0) + " urgentes"); l2.font = Font.systemFont(11); l2.lineLimit = 1;
  }
  return w;
}

function accesorioError(w, fam) {
  if (fam === "accessoryCircular") w.addAccessoryWidgetBackground = true;
  w.addText(fam === "accessoryInline" ? "Reyman: sin datos" : "Sin datos");
  return w;
}

// ---------------------------------------------------------------
// Datos de ejemplo (modo demo)
// ---------------------------------------------------------------
function demo() {
  const hace = m => new Date(Date.now() - m * 60000).toISOString();
  return {
    ok: true,
    demo: true,
    usuario: "Demo",
    rol: "admin",
    actualizado: new Date().toISOString(),
    taller: {
      en_taller: 14,
      grupos: [
        { k: "rep", t: "En reparación", n: 5 }, { k: "par", t: "Parados", n: 4 }, { k: "pru", t: "En prueba / lavado", n: 1 },
        { k: "trend", t: "Trend Cars / informe", n: 1 }, { k: "aca", t: "Acabados", n: 3 }, { k: "hoy", t: "Entran hoy", n: 4 },
      ],
      retrasados: [
        { matricula: "1234KLM", modelo: "Mercedes Clase A", situacion: "Espera recambio", dias: 3 },
        { matricula: "5678HGT", modelo: "Seat León", situacion: "En reparación", dias: 1 },
      ],
    },
    avisos: {
      pendientes: 7, urgentes: 1,
      ultimos: [
        { titulo: "Cliente confirma cita lunes 9:00", prioridad: "urgente", categoria: "WhatsApp" },
        { titulo: "Llegan recambios RM · 6169HGC", prioridad: "normal", categoria: "Recambios" },
        { titulo: "Presupuesto pendiente de enviar", prioridad: "normal", categoria: "Presup. / OT" },
        { titulo: "Nuevo correo de proveedor", prioridad: "normal", categoria: "Correo" },
      ],
    },
    fichajes: {
      en_marcha: [
        { nombre: "Bryhan", matricula: "6169HGC", trabajo: "Sustituir kit distribución", desde: hace(95), previsto_min: 180 },
        { nombre: "Alex", matricula: "0712KWV", trabajo: "Revisión anual", desde: hace(70), previsto_min: 60 },
      ],
      sin_fichar: [],
    },
    mio: {
      trabajo_en_marcha: { matricula: "6169HGC", modelo: "Peugeot 308", trabajo: "Sustituir kit distribución", desde: hace(95), previsto_min: 180 },
      coches: [
        { matricula: "6169HGC", modelo: "Peugeot 308", situacion: "En reparación" },
        { matricula: "4521JBC", modelo: "Renault Clio", situacion: "Entra hoy" },
      ],
      hoy_min: 210,
    },
    indicadores: {
      periodo: "noviembre", productividad: 79, objetivo: 85, ambar: 75,
      horas_vendidas: 61.5, horas_presencia: 78, ocupacion: 88, eficiencia: 90,
      mecanicos: [
        { nombre: "Bryhan", productividad: 86 },
        { nombre: "Alex", productividad: 74 },
        { nombre: "José", productividad: 81 },
      ],
    },
  };
}
