// Escáner de documentos en el móvil (24/11/2026): foto → busca solo el papel → ajustas las 4 esquinas → lo endereza y lo deja como un
// escaneado (fondo blanco, sombras fuera, texto oscuro) → una o varias páginas. Todo en el móvil, sin coste.
// escanear({ esc, titulo, ayuda, permitirPdf }) → Promise<null | { paginas: [dataURL JPEG] } | { pdf: { base64, tipo, nombre } }>
const MAX_SRC = 2600, MAX_OUT = 2000, MAX_PAG = 8;

function cargarImagen(file) {
  return new Promise((ok, mal) => {
    const url = URL.createObjectURL(file), i = new Image();
    i.onload = () => { URL.revokeObjectURL(url); ok(i); };
    i.onerror = () => { URL.revokeObjectURL(url); mal(new Error('No se pudo abrir la foto')); };
    i.src = url;
  });
}
function aCanvas(img) {
  const k = Math.min(1, MAX_SRC / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c;
}
function girar(c) {
  const r = document.createElement('canvas'); r.width = c.height; r.height = c.width;
  const x = r.getContext('2d'); x.translate(r.width, 0); x.rotate(Math.PI / 2); x.drawImage(c, 0, 0);
  return r;
}

// Esquinas del papel: umbral de Otsu, la zona clara más grande y sus 4 extremos. Si no sale claro, casi toda la foto.
export function detectarEsquinas(c) {
  const k = Math.min(1, 360 / Math.max(c.width, c.height)), w = Math.max(8, Math.round(c.width * k)), h = Math.max(8, Math.round(c.height * k));
  const s = document.createElement('canvas'); s.width = w; s.height = h;
  const sx = s.getContext('2d'); sx.drawImage(c, 0, 0, w, h);
  const px = sx.getImageData(0, 0, w, h).data, n = w * h, g = new Uint8Array(n), hist = new Array(256).fill(0);
  for (let i = 0; i < n; i++) { const v = (px[i * 4] * 299 + px[i * 4 + 1] * 587 + px[i * 4 + 2] * 114) / 1000 | 0; g[i] = v; hist[v]++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, mejor = 0, thr = 128;
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) ** 2; if (v > mejor) { mejor = v; thr = i; } }
  const marca = new Int32Array(n); let mejorId = 0, mejorTam = 0, id = 0;
  const pila = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    if (marca[i] || g[i] <= thr) continue;
    id++; let tam = 0, sp = 0; pila[sp++] = i; marca[i] = id;
    while (sp) { const p = pila[--sp]; tam++; const x = p % w, y = (p / w) | 0;
      if (x > 0 && !marca[p - 1] && g[p - 1] > thr) { marca[p - 1] = id; pila[sp++] = p - 1; }
      if (x < w - 1 && !marca[p + 1] && g[p + 1] > thr) { marca[p + 1] = id; pila[sp++] = p + 1; }
      if (y > 0 && !marca[p - w] && g[p - w] > thr) { marca[p - w] = id; pila[sp++] = p - w; }
      if (y < h - 1 && !marca[p + w] && g[p + w] > thr) { marca[p + w] = id; pila[sp++] = p + w; } }
    if (tam > mejorTam) { mejorTam = tam; mejorId = id; }
  }
  const borde = f => [[c.width * f, c.height * f], [c.width * (1 - f), c.height * f], [c.width * (1 - f), c.height * (1 - f)], [c.width * f, c.height * (1 - f)]];
  if (!mejorId || mejorTam < n * 0.15 || mejorTam > n * 0.97) return borde(0.04);
  let tl = [0, 0, Infinity], tr = [0, 0, -Infinity], br = [0, 0, -Infinity], bl = [0, 0, Infinity];
  for (let p = 0; p < n; p++) {
    if (marca[p] !== mejorId) continue;
    const x = p % w, y = (p / w) | 0;
    if (x + y < tl[2]) tl = [x, y, x + y]; if (x + y > br[2]) br = [x, y, x + y];
    if (x - y > tr[2]) tr = [x, y, x - y]; if (x - y < bl[2]) bl = [x, y, x - y];
  }
  return [tl, tr, br, bl].map(([x, y]) => [x / k, y / k]);
}

// Homografía: punto de la página de salida (x, y) → punto de la foto
function homografia(dst, src) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = dst[i], [u, v] = src[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let i = 0; i < 8; i++) {                       // Gauss con pivote
    let m = i; for (let r = i + 1; r < 8; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    for (let r = 0; r < 8; r++) { if (r === i) continue; const f = A[r][i] / A[i][i]; for (let c = i; c < 8; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; }
  }
  return b.map((v, i) => v / A[i][i]);
}

// Endereza el papel y le da aspecto de escaneado (gris, fondo blanco, sin sombras). Devuelve un dataURL JPEG.
export function escanearPagina(c, esq) {
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let W = Math.max(d(esq[0], esq[1]), d(esq[3], esq[2])), H = Math.max(d(esq[0], esq[3]), d(esq[1], esq[2]));
  const k = Math.min(1, MAX_OUT / Math.max(W, H)); W = Math.max(50, Math.round(W * k)); H = Math.max(50, Math.round(H * k));
  const hm = homografia([[0, 0], [W, 0], [W, H], [0, H]], esq);
  const sw = c.width, sh = c.height, sp = c.getContext('2d').getImageData(0, 0, sw, sh).data;
  const gs = new Uint8ClampedArray(sw * sh);
  for (let i = 0, j = 0; i < gs.length; i++, j += 4) gs[i] = (sp[j] * 299 + sp[j + 1] * 587 + sp[j + 2] * 114) / 1000;
  const g = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = hm[6] * x + hm[7] * y + 1, u = (hm[0] * x + hm[1] * y + hm[2]) / z, v = (hm[3] * x + hm[4] * y + hm[5]) / z;
    const x0 = Math.max(0, Math.min(sw - 2, u | 0)), y0 = Math.max(0, Math.min(sh - 2, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0)), p = y0 * sw + x0;
    g[y * W + x] = (gs[p] * (1 - fx) + gs[p + 1] * fx) * (1 - fy) + (gs[p + sw] * (1 - fx) + gs[p + sw + 1] * fx) * fy;
  }
  // fondo (papel) por bloques: lo más claro de cada bloque, suavizado; dividir por él quita sombras y deja el papel blanco
  const B = 32, bw = Math.ceil(W / B), bh = Math.ceil(H / B), fondo = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    const vals = [];
    for (let y = by * B; y < Math.min(H, by * B + B); y += 2) for (let x = bx * B; x < Math.min(W, bx * B + B); x += 2) vals.push(g[y * W + x]);
    vals.sort((a, b) => a - b); fondo[by * bw + bx] = Math.max(60, vals[Math.floor(vals.length * 0.9)] || 255);
  }
  const fs = new Float32Array(bw * bh);
  for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
    let s = 0, m = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = by + dy, xx = bx + dx; if (yy >= 0 && yy < bh && xx >= 0 && xx < bw) { s += fondo[yy * bw + xx]; m++; } }
    fs[by * bw + bx] = s / m;
  }
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const ox = out.getContext('2d'), im = ox.createImageData(W, H), od = im.data;
  for (let y = 0; y < H; y++) {
    const gy = Math.min(bh - 1, Math.max(0, y / B - 0.5)), y0 = Math.floor(gy), y1 = Math.min(bh - 1, y0 + 1), ty = gy - y0;
    for (let x = 0; x < W; x++) {
      const gx = Math.min(bw - 1, Math.max(0, x / B - 0.5)), x0 = Math.floor(gx), x1 = Math.min(bw - 1, x0 + 1), tx = gx - x0;
      const f = (fs[y0 * bw + x0] * (1 - tx) + fs[y0 * bw + x1] * tx) * (1 - ty) + (fs[y1 * bw + x0] * (1 - tx) + fs[y1 * bw + x1] * tx) * ty;
      let v = Math.min(1, g[y * W + x] / f);
      v = v > 0.9 ? 1 : Math.pow(v / 0.9, 1.7);        // papel blanco y texto más oscuro
      const o = (y * W + x) * 4, c8 = v * 255; od[o] = od[o + 1] = od[o + 2] = c8; od[o + 3] = 255;
    }
  }
  ox.putImageData(im, 0, 0);
  return out.toDataURL('image/jpeg', 0.8);
}

export function escanear({ esc, titulo = '📷 Escanear documento', ayuda = '', permitirPdf = true } = {}) {
  return new Promise(resolver => {
    const capa = document.createElement('div'); capa.className = 'pa-hoja esc-hoja';
    document.body.appendChild(capa);
    const paginas = [];
    let src = null, esq = null, trabajando = false;
    const fin = v => { capa.remove(); resolver(v); };

    function inicio() {
      capa.innerHTML = '<div><h3>' + esc(titulo) + '</h3>' +
        '<p style="color:var(--mut);margin:4px 0 10px">' + (ayuda ? esc(ayuda) + ' ' : '') + 'Pon el papel plano sobre una superficie oscura, entero y con luz. Luego ajustas las esquinas y queda como escaneado.</p>' +
        (paginas.length ? '<div class="esc-pags">' + paginas.map((p, i) => '<div><img src="' + p + '" alt="Página ' + (i + 1) + '"><button class="bt sec mini" data-escquita="' + i + '">🗑</button><small>Pág. ' + (i + 1) + '</small></div>').join('') + '</div>' : '') +
        (paginas.length < MAX_PAG ? '<label class="bt ' + (paginas.length ? 'sec' : 'pri') + '" style="display:block;text-align:center;margin-bottom:8px">📷 ' + (paginas.length ? 'Otra página' : 'Hacer la foto') + '<input type="file" accept="image/*" capture="environment" data-escfoto="1" style="display:none"></label>' +
          '<label class="bt sec" style="display:block;text-align:center;margin-bottom:8px">🖼️ Elegir una foto<input type="file" accept="image/*" data-escfoto="1" style="display:none"></label>' : '') +
        (!paginas.length && permitirPdf ? '<label class="bt sec" style="display:block;text-align:center;margin-bottom:8px">📎 Ya lo tengo en PDF<input type="file" accept="application/pdf" data-escpdf="1" style="display:none"></label>' : '') +
        (paginas.length ? '<button class="bt pri" data-esclisto="1" style="width:100%;margin-top:4px">✅ Listo · ' + paginas.length + ' página' + (paginas.length > 1 ? 's' : '') + '</button>' : '') +
        '<button class="bt sec" data-esccancel="1" style="width:100%;margin-top:8px">Cancelar</button></div>';
    }

    function recorte() {
      const prop = src.width / src.height;
      capa.innerHTML = '<div><h3>✂️ Ajusta las esquinas</h3><p style="color:var(--mut);margin:4px 0 8px">Arrastra los círculos azules a las 4 esquinas del papel.</p>' +
        '<div class="esc-caja" style="max-width:min(100%, calc(62vh * ' + prop.toFixed(4) + '))"><img alt="Foto"><svg class="esc-svg"><polygon></polygon></svg>' +
        [0, 1, 2, 3].map(i => '<i class="esc-h" data-h="' + i + '"></i>').join('') + '</div>' +
        '<div style="display:flex;gap:6px;margin-top:10px"><button class="bt sec" data-escgira="1" style="flex:1">↻ Girar</button><button class="bt sec" data-esctodo="1" style="flex:1">⬜ Toda la foto</button></div>' +
        '<button class="bt pri" data-escok="1" style="width:100%;margin-top:8px">✔ Recortar</button><button class="bt sec" data-escvolver="1" style="width:100%;margin-top:8px">Volver</button></div>';
      const img = capa.querySelector('.esc-caja img');
      img.onload = colocar; img.src = src.toDataURL('image/jpeg', 0.7);
    }
    function colocar() {
      const caja = capa.querySelector('.esc-caja'); if (!caja) return;
      const k = caja.clientWidth / src.width;
      caja.querySelectorAll('.esc-h').forEach(h => { const p = esq[Number(h.dataset.h)]; h.style.left = p[0] * k + 'px'; h.style.top = p[1] * k + 'px'; });
      const svg = caja.querySelector('svg'); svg.setAttribute('viewBox', '0 0 ' + caja.clientWidth + ' ' + caja.clientHeight);
      svg.querySelector('polygon').setAttribute('points', esq.map(p => (p[0] * k).toFixed(1) + ',' + (p[1] * k).toFixed(1)).join(' '));
    }

    async function nuevaFoto(file) {
      trabajando = true;
      try { src = aCanvas(await cargarImagen(file)); esq = detectarEsquinas(src); recorte(); }
      catch (err) { alert(err.message); inicio(); }
      finally { trabajando = false; }
    }

    // arrastrar las esquinas
    let arrastre = null;
    capa.addEventListener('pointerdown', e => {
      const h = e.target.closest('.esc-h'); if (!h) return;
      e.preventDefault(); arrastre = Number(h.dataset.h); h.setPointerCapture(e.pointerId);
    });
    capa.addEventListener('pointermove', e => {
      if (arrastre == null) return;
      const caja = capa.querySelector('.esc-caja'), r = caja.getBoundingClientRect(), k = caja.clientWidth / src.width;
      esq[arrastre] = [Math.max(0, Math.min(src.width, (e.clientX - r.left) / k)), Math.max(0, Math.min(src.height, (e.clientY - r.top) / k))];
      colocar();
    });
    const soltar = () => { arrastre = null; };
    capa.addEventListener('pointerup', soltar); capa.addEventListener('pointercancel', soltar);

    capa.addEventListener('change', async e => {
      const f = e.target.files && e.target.files[0]; if (!f) return;
      if (e.target.dataset.escfoto) return nuevaFoto(f);
      if (e.target.dataset.escpdf) {
        if (f.size > 12 * 1024 * 1024) return alert('El PDF es demasiado grande (máximo 12 MB)');
        const base64 = await new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = mal; r.readAsDataURL(f); });
        return fin({ pdf: { base64, tipo: 'application/pdf', nombre: f.name } });
      }
    });
    capa.addEventListener('click', async e => {
      if (trabajando) return;
      if (e.target === capa || e.target.closest('[data-esccancel]')) return fin(null);
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.esclisto) return fin({ paginas: paginas.slice() });
      if (b.dataset.escquita != null) { paginas.splice(Number(b.dataset.escquita), 1); return inicio(); }
      if (b.dataset.escvolver) return inicio();
      if (b.dataset.escgira) { src = girar(src); esq = detectarEsquinas(src); return recorte(); }
      if (b.dataset.esctodo) { esq = [[0, 0], [src.width, 0], [src.width, src.height], [0, src.height]]; return colocar(); }
      if (b.dataset.escok) {
        trabajando = true; b.disabled = true; b.textContent = '⏳ Escaneando…';
        await new Promise(r => setTimeout(r, 30));
        try { paginas.push(escanearPagina(src, esq)); src = null; inicio(); }
        catch (err) { alert('No se pudo escanear: ' + err.message); b.disabled = false; b.textContent = '✔ Recortar'; }
        finally { trabajando = false; }
      }
    });
    window.addEventListener('resize', () => { if (src) colocar(); });
    inicio();
  });
}
