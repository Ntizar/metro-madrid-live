/* Bilbao a pie · piloto de estación caminable del gemelo digital del Metro de Madrid
   Geografía: catálogo funcional r2 (andenes y cotas de railhead, estimadas).
   Todo lo demás —anchuras, acabados, mobiliario, señalética— es reconstrucción paramétrica
   declarada como tal. Cero assets externos: texturas y rótulos se generan en canvas.

   Escena en metros, mismo marco que el catálogo: x = este, y = cota, z = norte. */
(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const aviso = (t) => { const e = $('error'); e.style.display = 'block'; e.textContent = t; };
  if (!window.THREE) { aviso('No se pudo cargar three.js. Revisá la conexión y recargá.'); return; }

  /* ------------------------------------------------------------------ *
   *  Constantes de la reconstrucción (declaradas, no medidas)
   * ------------------------------------------------------------------ */
  const M = {
    anchoAnden: 4.6,      // m, andén lateral
    bordeAnden: 1.55,     // m del eje de vía al borde del andén
    alturaAnden: 1.05,    // m del railhead a la rasante del andén
    anchoVia: 3.0,        // m de plataforma de vía
    gauge: 1.435,         // ancho de vía Madrid
    altoGalería: 4.1,     // m del andén al techo
    ojo: 1.66,            // altura de ojos del jugador
    velocidad: 3.1,
    correr: 6.4,
    pasoMax: 0.55,
  };

  const COLOR_LINEA = { '1': '#2DBEF0', '2': '#ED1C24', '3': '#FFD000', '4': '#B65518', '5': '#8FD400', '6': '#A0A5AB', '7': '#EE7518', '8': '#EC82B1', '9': '#A60084', '10': '#4A9FE6', '11': '#009B3A', '12': '#A49800', 'R': '#8AB4E8' };

  const S = { escena: null, camara: null, renderer: null, reloj: null, suelos: [], muros: [], relojFps: 0, fps: 0 };
  // regiones caminables: la física no adivina, sale del mismo dato que la geometría
  const REG = [];
  function regAABB(x0, x1, z0, z1, y, nombre) { REG.push({ tipo: 'aabb', x0, x1, z0, z1, y, nombre }); }
  function regRampa(cx, cz, rot, ht, hu, y0, y1, nombre) { REG.push({ tipo: 'rampa', cx, cz, rot, ht, hu, y0, y1, nombre }); }
  function alturaEn(x, z, yRef) {
    let mejor = null;
    const tope = (yRef === undefined) ? Infinity : yRef + 0.8;
    for (let i = 0; i < REG.length; i++) {
      const r = REG[i];
      let y = null;
      if (r.tipo === 'aabb') {
        if (x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) y = r.y;
      } else {
        const dx = x - r.cx, dz = z - r.cz;
        const cos = Math.cos(r.rot), sin = Math.sin(r.rot);
        const t = dx * sin + dz * cos;        // a lo largo del eje
        const u = dx * cos - dz * sin;        // a lo ancho
        if (Math.abs(t) <= r.ht && Math.abs(u) <= r.hu) {
          const f = (t + r.ht) / (2 * r.ht);
          y = r.y0 + (r.y1 - r.y0) * f;
        }
      }
      if (y !== null && y <= tope && (mejor === null || y > mejor)) mejor = y;
    }
    return mejor;
  }
  const datos = { estacion: null };

  /* ------------------------------------------------------------------ *
   *  Texturas procedurales con altura → normal y rugosidad
   *  (todo se genera aquí: el color no basta, la luz necesita relieve)
   * ------------------------------------------------------------------ */
  function lienzo(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    return [c, c.getContext('2d')];
  }
  function tex(c, rx = 1, ry = 1, opciones) {
    const o = opciones || {};
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.colorSpace = (o.srgb === false) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.anisotropy = Math.min(o.aniso || 8, S.renderer.capabilities.getMaxAnisotropy());
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  }
  // Normal map a partir de un lienzo de alturas (Sobel envolvente)
  function mapaNormal(cvAlturas, fuerza) {
    const w = cvAlturas.width, h = cvAlturas.height;
    const datos = cvAlturas.getContext('2d').getImageData(0, 0, w, h).data;
    const [cv, ctx] = lienzo(w, h);
    const salida = ctx.createImageData(w, h), s = salida.data;
    const f = fuerza === undefined ? 2.2 : fuerza;
    const H = (x, y) => {
      x = (x + w) % w; y = (y + h) % h;
      return datos[(y * w + x) * 4] / 255;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (H(x + 1, y) - H(x - 1, y)) * f;
        const dy = (H(x, y + 1) - H(x, y - 1)) * f;
        let nx = -dx, ny = -dy, nz = 1;
        const l = Math.hypot(nx, ny, nz) || 1;
        const i4 = (y * w + x) * 4;
        s[i4] = ((nx / l) * 0.5 + 0.5) * 255;
        s[i4 + 1] = ((ny / l) * 0.5 + 0.5) * 255;
        s[i4 + 2] = ((nz / l) * 0.5 + 0.5) * 255;
        s[i4 + 3] = 255;
      }
    }
    ctx.putImageData(salida, 0, 0);
    return cv;
  }
  function mapaRugosidad(cvAlturas, pulido, rugoso) {
    const w = cvAlturas.width, h = cvAlturas.height;
    const datos = cvAlturas.getContext('2d').getImageData(0, 0, w, h).data;
    const [cv, ctx] = lienzo(w, h);
    const salida = ctx.createImageData(w, h), s = salida.data;
    for (let i = 0; i < datos.length; i += 4) {
      const a = datos[i] / 255;                    // 1 = resalte, 0 = junta
      const v = (rugoso - (rugoso - pulido) * a) * 255;
      s[i] = s[i + 1] = s[i + 2] = v; s[i + 3] = 255;
    }
    ctx.putImageData(salida, 0, 0);
    return cv;
  }

  function ruido(ctx, w, h, amt) {
    const img = ctx.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * amt;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    ctx.putImageData(img, 0, 0);
  }
  function ruidoSuave(ctx, w, h, radio, alfa, tono) {
    if (String(tono).indexOf(',') < 0) tono = tono + ',' + tono + ',' + tono;
    for (let i = 0; i < 220; i++) {
      const x = Math.random() * w, y = Math.random() * h, r = radio * (0.5 + Math.random());
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(' + tono + ',' + alfa + ')');
      g.addColorStop(1, 'rgba(' + tono + ',0)');
      ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }

  // ---------- Terrazzo pulido de andén (baldosas de 80 cm) ----------
  function terrazzo() {
    const T = 1024, N = 4, s = T / N;          // 4×4 losas
    const [cv, x] = lienzo(T, T);
    const [cvA, xa] = lienzo(T, T);            // alturas
    x.fillStyle = '#9a9c9e'; x.fillRect(0, 0, T, T);
    xa.fillStyle = '#c8c8c8'; xa.fillRect(0, 0, T, T);
    const trozos = ['#6e7276', '#8d9195', '#b9bdc0', '#dcdedf', '#4c5054', '#a2a6a9'];
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        // base de la losa, con tono propio
        const g = 150 + Math.random() * 22;
        x.fillStyle = 'rgb(' + (g | 0) + ',' + ((g + 1) | 0) + ',' + ((g + 2) | 0) + ')';
        x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
        // árido del terrazzo
        for (let k = 0; k < 720; k++) {
          const px = i * s + 6 + Math.random() * (s - 12);
          const py = j * s + 6 + Math.random() * (s - 12);
          const r = 1.1 + Math.random() * 3.4;
          x.fillStyle = trozos[(Math.random() * trozos.length) | 0];
          x.globalAlpha = 0.35 + Math.random() * 0.45;
          x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
          xa.fillStyle = 'rgb(' + ((190 + Math.random() * 40) | 0) + ',0,0)';
          xa.beginPath(); xa.arc(px, py, r, 0, 7); xa.fill();
        }
        x.globalAlpha = 1;
        // junta rehundida
        x.fillStyle = 'rgba(58,60,62,.75)';
        x.fillRect(i * s, j * s, s, 5);
        x.fillRect(i * s, j * s, 5, s);
        xa.fillStyle = '#1e1e1e';
        xa.fillRect(i * s, j * s, s, 5);
        xa.fillRect(i * s, j * s, 5, s);
      }
    }
    ruidoSuave(x, T, T, 90, 0.16, '90,92,94');
    ruidoSuave(x, T, T, 40, 0.2, '215,217,218');
    ruido(x, T, T, 10);
    return { color: cv, altura: cvA };
  }

  // ---------- Cerámica blanca de pared (30×60) con bisel ----------
  function ceramica() {
    const T = 1024, cx = 8, cy = 4;             // 8 columnas × 4 filas por losa
    const w = T / cx, h = T / cy;
    const [cv, x] = lienzo(T, T);
    const [cvA, xa] = lienzo(T, T);
    x.fillStyle = '#c9ccce'; x.fillRect(0, 0, T, T);   // junta
    xa.fillStyle = '#252525'; xa.fillRect(0, 0, T, T);
    for (let i = 0; i < cx; i++) {
      for (let j = 0; j < cy; j++) {
        const g = 236 + Math.random() * 12;
        x.fillStyle = 'rgb(' + (g | 0) + ',' + (g | 0) + ',' + ((g - 3) | 0) + ')';
        x.fillRect(i * w + 3, j * h + 3, w - 6, h - 6);
        // bisel: borde claro arriba, sombra abajo
        const gr = x.createLinearGradient(0, j * h + 3, 0, j * h + h - 3);
        gr.addColorStop(0, 'rgba(255,255,255,.55)');
        gr.addColorStop(0.12, 'rgba(255,255,255,0)');
        gr.addColorStop(0.88, 'rgba(0,0,0,0)');
        gr.addColorStop(1, 'rgba(0,0,0,.16)');
        x.fillStyle = gr; x.fillRect(i * w + 3, j * h + 3, w - 6, h - 6);
        xa.fillStyle = '#e6e6e6'; xa.fillRect(i * w + 3, j * h + 3, w - 6, h - 6);
        xa.strokeStyle = '#8a8a8a'; xa.lineWidth = 3;
        xa.strokeRect(i * w + 3, j * h + 3, w - 6, h - 6);
      }
    }
    ruidoSuave(x, T, T, 70, 0.05, '150,155,160');
    ruido(x, T, T, 5);
    return { color: cv, altura: cvA };
  }

  // ---------- Granito del zócalo ----------
  function granito(base) {
    const T = 512;
    const [cv, x] = lienzo(T, T);
    x.fillStyle = 'rgb(' + base + ',' + base + ',' + (base + 2) + ')';
    x.fillRect(0, 0, T, T);
    for (let i = 0; i < 5200; i++) {
      const g = base - 24 + Math.random() * 62;
      x.fillStyle = 'rgba(' + (g | 0) + ',' + (g | 0) + ',' + ((g + 2) | 0) + ',' + (0.25 + Math.random() * 0.5) + ')';
      x.fillRect(Math.random() * T, Math.random() * T, 1 + Math.random() * 2.4, 1 + Math.random() * 2.4);
    }
    ruidoSuave(x, T, T, 50, 0.12, '240,240,240');
    return cv;
  }

  // ---------- Franja podotáctil, con resalte real ----------
  function podotactil() {
    const T = 512, n = 8, s = T / n;
    const [cv, x] = lienzo(T, T);
    const [cvA, xa] = lienzo(T, T);
    x.fillStyle = '#d8a81a'; x.fillRect(0, 0, T, T);
    xa.fillStyle = '#3a3a3a'; xa.fillRect(0, 0, T, T);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const px = i * s + s / 2, py = j * s + s / 2, r = s * 0.26;
        const g = x.createRadialGradient(px - r * 0.3, py - r * 0.3, 0, px, py, r);
        g.addColorStop(0, '#f6d76a'); g.addColorStop(0.7, '#d8a81a'); g.addColorStop(1, '#a87d0c');
        x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
        xa.fillStyle = '#ffffff'; xa.beginPath(); xa.arc(px, py, r, 0, 7); xa.fill();
      }
    }
    ruidoSuave(x, T, T, 30, 0.18, '90,80,40');
    ruido(x, T, T, 8);
    return { color: cv, altura: cvA };
  }

  // ---------- Hormigón visto (forjados y túneles) ----------
  function hormigon(base) {
    const T = 512;
    const [cv, x] = lienzo(T, T);
    const [cvA, xa] = lienzo(T, T);
    x.fillStyle = 'rgb(' + base + ',' + (base + 2) + ',' + (base + 4) + ')';
    x.fillRect(0, 0, T, T);
    xa.fillStyle = '#b4b4b4'; xa.fillRect(0, 0, T, T);
    ruidoSuave(x, T, T, 70, 0.16, String(base - 40));
    ruidoSuave(x, T, T, 30, 0.14, String(base + 40));
    // poros y coqueras
    for (let i = 0; i < 260; i++) {
      const px = Math.random() * T, py = Math.random() * T, r = 0.8 + Math.random() * 2.2;
      x.fillStyle = 'rgba(0,0,0,' + (0.12 + Math.random() * 0.2) + ')';
      x.beginPath(); x.arc(px, py, r, 0, 7); x.fill();
      xa.fillStyle = '#2a2a2a'; xa.beginPath(); xa.arc(px, py, r, 0, 7); xa.fill();
    }
    // junta de encofrado
    x.strokeStyle = 'rgba(0,0,0,.28)'; x.lineWidth = 3;
    x.beginPath(); x.moveTo(0, T / 2); x.lineTo(T, T / 2); x.stroke();
    xa.strokeStyle = '#3a3a3a'; xa.lineWidth = 4;
    xa.beginPath(); xa.moveTo(0, T / 2); xa.lineTo(T, T / 2); xa.stroke();
    ruido(x, T, T, 14);
    return { color: cv, altura: cvA };
  }

  // ---------- Manchas y pátina (decales con alfa) ----------
  function texMancha(tipo) {
    const T = 512;
    const [cv, x] = lienzo(T, T);
    const centros = [];
    const n = tipo === 'rodadura' ? 34 : 16;
    for (let i = 0; i < n; i++) {
      centros.push({
        x: T / 2 + (Math.random() - 0.5) * T * (tipo === 'rodadura' ? 0.28 : 0.62),
        y: T / 2 + (Math.random() - 0.5) * T * 0.82,
        r: (tipo === 'rodadura' ? 26 : 40) + Math.random() * (tipo === 'rodadura' ? 50 : 110),
        a: 0.10 + Math.random() * 0.24
      });
    }
    centros.forEach((c) => {
      const g = x.createRadialGradient(c.x, c.y, 0, c.x, c.y, c.r);
      g.addColorStop(0, 'rgba(26,24,22,' + c.a + ')');
      g.addColorStop(0.55, 'rgba(30,28,26,' + c.a * 0.5 + ')');
      g.addColorStop(1, 'rgba(30,28,26,0)');
      x.fillStyle = g; x.fillRect(c.x - c.r, c.y - c.r, c.r * 2, c.r * 2);
    });
    ruido(x, T, T, 12);
    return cv;
  }

  // ---------- Acero cepillado ----------
  function acero() {
    const T = 512;
    const [cv, x] = lienzo(T, T);
    x.fillStyle = '#b6bec6'; x.fillRect(0, 0, T, T);
    for (let i = 0; i < 2600; i++) {
      const y = Math.random() * T, g = 150 + Math.random() * 90;
      x.strokeStyle = 'rgba(' + (g | 0) + ',' + ((g + 4) | 0) + ',' + ((g + 8) | 0) + ',' + (0.15 + Math.random() * 0.4) + ')';
      x.lineWidth = 0.6 + Math.random();
      x.beginPath(); x.moveTo(0, y); x.lineTo(T, y + (Math.random() - 0.5) * 2); x.stroke();
    }
    return cv;
  }

  // Fachada con ventanas, para dar escala en la calle
  function texFachada() {
    const [c, x] = lienzo(512, 512);
    x.fillStyle = '#6f6a63'; x.fillRect(0, 0, 512, 512);
    const cols = 8, filas = 10, cw = 512 / cols, ch = 512 / filas;
    for (let i = 0; i < cols; i++) for (let j = 0; j < filas; j++) {
      const g = 62 + Math.random() * 46;
      x.fillStyle = `rgb(${g | 0},${(g + 8) | 0},${(g + 16) | 0})`;
      x.fillRect(i * cw + cw * 0.22, j * ch + ch * 0.2, cw * 0.56, ch * 0.5);
      x.fillStyle = 'rgba(255,238,200,' + (Math.random() < 0.22 ? 0.55 : 0.06) + ')';
      x.fillRect(i * cw + cw * 0.22, j * ch + ch * 0.2, cw * 0.56, ch * 0.5);
      x.strokeStyle = 'rgba(30,28,26,.55)'; x.lineWidth = 2;
      x.strokeRect(i * cw + cw * 0.22, j * ch + ch * 0.2, cw * 0.56, ch * 0.5);
    }
    ruido(x, 512, 512, 14);
    return c;
  }

  // Cielo de atardecer (esfera)
  function texCielo() {
    const [c, x] = lienzo(64, 512);
    const g = x.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#12253c'); g.addColorStop(0.42, '#2b3f57'); g.addColorStop(0.68, '#6b5a52');
    g.addColorStop(0.86, '#a97a5b'); g.addColorStop(1, '#2b2622');
    x.fillStyle = g; x.fillRect(0, 0, 64, 512);
    return c;
  }

  // Asfalto de calle
  function texAsfalto() {
    const [c, x] = lienzo(512, 512);
    x.fillStyle = '#3a3f45'; x.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 2600; i++) {
      const g = 40 + Math.random() * 90;
      x.fillStyle = `rgba(${g},${g + 2},${g + 5},${Math.random() * 0.5})`;
      x.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
    ruido(x, 512, 512, 26);
    return c;
  }

  // Cielo/entorno para reflejos (equirectangular)
  function texEntorno() {
    const [c, x] = lienzo(1024, 512);
    const g = x.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#16222f'); g.addColorStop(0.45, '#0d151e'); g.addColorStop(0.55, '#080c11'); g.addColorStop(1, '#05070a');
    x.fillStyle = g; x.fillRect(0, 0, 1024, 512);
    for (let i = 0; i < 26; i++) {
      const px = Math.random() * 1024, py = 40 + Math.random() * 150, r = 20 + Math.random() * 90;
      const rg = x.createRadialGradient(px, py, 0, px, py, r);
      rg.addColorStop(0, 'rgba(150,200,255,.5)'); rg.addColorStop(1, 'rgba(150,200,255,0)');
      x.fillStyle = rg; x.fillRect(px - r, py - r, r * 2, r * 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  // Rótulo de estación (fondo oscuro, nombre y línea)
  function texRotulo(nombre, lineas) {
    const W = 1024, H = 256;
    const [c, x] = lienzo(W, H);
    x.fillStyle = '#101820'; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(255,255,255,.14)'; x.lineWidth = 6; x.strokeRect(3, 3, W - 6, H - 6);
    x.fillStyle = '#f2f6fa';
    x.font = '600 96px Inter, Helvetica, Arial, sans-serif';
    x.textBaseline = 'middle';
    x.fillText(nombre, 44, H / 2 + 4);
    let px = W - 44;
    lineas.slice().reverse().forEach((l) => {
      const col = COLOR_LINEA[l] || '#888';
      const w = 84;
      x.fillStyle = col; x.fillRect(px - w, 54, w, 148);
      x.fillStyle = '#08101a'; x.font = '700 84px Inter, Helvetica, Arial, sans-serif';
      x.textAlign = 'center'; x.fillText(l, px - w / 2, H / 2 + 6); x.textAlign = 'left';
      px -= w + 12;
    });
    return c;
  }

  // Cartel colgante: destino + flecha
  function texCartel(destino, linea) {
    const W = 1024, H = 192;
    const [c, x] = lienzo(W, H);
    x.fillStyle = '#0e161f'; x.fillRect(0, 0, W, H);
    x.fillStyle = COLOR_LINEA[linea] || '#888'; x.fillRect(0, 0, 16, H);
    x.fillStyle = '#eaf1f8'; x.font = '600 74px Inter, Helvetica, Arial, sans-serif'; x.textBaseline = 'middle';
    x.fillText('↑  ' + destino, 56, H / 2 + 2);
    x.font = '500 40px Inter, Helvetica, Arial, sans-serif'; x.fillStyle = 'rgba(234,241,248,.55)';
    x.textAlign = 'right'; x.fillText('L' + linea, W - 44, H / 2 + 2);
    return c;
  }

  // Lateral de coche: blanco, banda azul, ventanas y puertas
  function texCoche(linea) {
    const W = 2048, H = 512;
    const [c, x] = lienzo(W, H);
    const [cA, xA] = lienzo(W, H);
    xA.fillStyle = '#d8d8d8'; xA.fillRect(0, 0, W, H);
    x.fillStyle = '#eef1f3'; x.fillRect(0, 0, W, H);
    // pátina: la mitad baja se ensucia
    const gs = x.createLinearGradient(0, H * 0.55, 0, H);
    gs.addColorStop(0, 'rgba(70,64,58,0)'); gs.addColorStop(0.75, 'rgba(70,64,58,.16)'); gs.addColorStop(1, 'rgba(58,52,46,.34)');
    x.fillStyle = gs; x.fillRect(0, H * 0.55, W, H * 0.45);
    // banda azul y filete rojo
    x.fillStyle = '#1a3b6d'; x.fillRect(0, H * 0.62, W, H * 0.16);
    x.fillStyle = '#c8102e'; x.fillRect(0, H * 0.78, W, H * 0.035);
    // ventanas
    const nv = 7;
    for (let i = 0; i < nv; i++) {
      const w = W / nv * 0.62, px = (i + 0.5) * (W / nv) - w / 2;
      x.fillStyle = '#20303f';
      x.beginPath(); x.roundRect(px, H * 0.18, w, H * 0.3, 10); x.fill();
      xA.fillStyle = '#2a2a2a';
      xA.beginPath(); xA.roundRect(px, H * 0.18, w, H * 0.3, 10); xA.fill();
      x.fillStyle = 'rgba(150,200,235,.22)';
      x.beginPath(); x.roundRect(px + 6, H * 0.2, w * 0.3, H * 0.26, 8); x.fill();
    }
    // puertas
    [0.18, 0.5, 0.82].forEach((f) => {
      const w = W * 0.075, px = W * f - w / 2;
      x.fillStyle = '#d7dbdf'; x.fillRect(px, H * 0.1, w, H * 0.72);
      xA.fillStyle = '#f0f0f0'; xA.fillRect(px, H * 0.1, w, H * 0.72);
      xA.fillStyle = '#222'; xA.fillRect(px + w * 0.16, H * 0.16, w * 0.68, H * 0.3);
      x.strokeStyle = '#9aa1a8'; x.lineWidth = 4; x.strokeRect(px, H * 0.1, w, H * 0.72);
      x.fillStyle = '#20303f'; x.fillRect(px + w * 0.16, H * 0.16, w * 0.68, H * 0.3);
    });
    // rótulo de línea y logotipo
    x.fillStyle = COLOR_LINEA[linea] || '#2DBEF0';
    x.fillRect(W * 0.02, H * 0.66, 84, 56);
    x.fillStyle = '#08101a'; x.font = '700 44px Inter, Arial'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(linea, W * 0.02 + 42, H * 0.66 + 30);
    x.fillStyle = '#5b6672'; x.font = '600 30px Inter, Arial'; x.textAlign = 'left';
    x.fillText('Metro de Madrid', W * 0.06, H * 0.7);
    ruido(x, W, H, 6);
    return { color: c, altura: cA };
  }

  /* ------------------------------------------------------------------ *
   *  Materiales
   * ------------------------------------------------------------------ */
  const MAT = {};
  // mismo material con la textura escalada a la superficie real (una losa = 3,2 m)
  function conRepeat(mat, rx, ry) {
    const m = mat.clone();
    ['map', 'normalMap', 'roughnessMap', 'emissiveMap'].forEach((k) => {
      if (m[k]) { const t = m[k].clone(); t.needsUpdate = true; t.repeat.set(rx, ry); m[k] = t; }
    });
    return m;
  }
  function prepararMateriales() {
    const env = texEntorno();
    S.escena.environment = env;

    const tz = terrazzo();
    MAT.anden = new THREE.MeshStandardMaterial({
      map: tex(tz.color, 6, 22),
      normalMap: tex(mapaNormal(tz.altura, 3.0), 6, 22, { srgb: false }),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: tex(mapaRugosidad(tz.altura, 0.30, 0.9), 6, 22, { srgb: false }),
      roughness: 1, metalness: 0.06, color: 0xc8ccd0, envMap: env, envMapIntensity: 0.55
    });

    const cm = ceramica();
    MAT.alborde = new THREE.MeshStandardMaterial({
      map: tex(cm.color, 10, 1),
      normalMap: tex(mapaNormal(cm.altura, 2.4), 10, 1, { srgb: false }),
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughnessMap: tex(mapaRugosidad(cm.altura, 0.16, 0.62), 10, 1, { srgb: false }),
      roughness: 1, metalness: 0.04, envMap: env, envMapIntensity: 0.75
    });

    MAT.zocalo = new THREE.MeshStandardMaterial({
      map: tex(granito(62), 1, 1), roughness: 0.42, metalness: 0.1, envMap: env, envMapIntensity: 0.5
    });

    const pt = podotactil();
    MAT.podotactil = new THREE.MeshStandardMaterial({
      map: tex(pt.color, 1, 40),
      normalMap: tex(mapaNormal(pt.altura, 4.0), 1, 40, { srgb: false }),
      normalScale: new THREE.Vector2(1, 1),
      roughness: 0.72, metalness: 0.05, envMap: env, envMapIntensity: 0.25
    });

    const hc = hormigon(126);
    MAT.pared = new THREE.MeshStandardMaterial({
      map: tex(hc.color, 3, 1),
      normalMap: tex(mapaNormal(hc.altura, 1.6), 3, 1, { srgb: false }),
      roughness: 0.9, metalness: 0.02, color: 0xc9ced4, envMap: env, envMapIntensity: 0.25
    });
    const ht = hormigon(92);
    MAT.bóveda = new THREE.MeshStandardMaterial({
      map: tex(ht.color, 6, 1),
      normalMap: tex(mapaNormal(ht.altura, 1.4), 6, 1, { srgb: false }),
      roughness: 0.94, metalness: 0.02, color: 0xaeb5bd, envMap: env, envMapIntensity: 0.16
    });
    MAT.hormigon = new THREE.MeshStandardMaterial({
      map: tex(hc.color, 2, 1),
      normalMap: tex(mapaNormal(hc.altura, 1.5), 2, 1, { srgb: false }),
      roughness: 0.88, metalness: 0.02, color: 0xbcc2c8, envMap: env, envMapIntensity: 0.2
    });
    MAT.asfalto = new THREE.MeshStandardMaterial({ map: tex(texAsfalto(), 24, 24), roughness: 0.95, color: 0x6a7078 });

    const ac = tex(acero(), 2, 2);
    MAT.acero = new THREE.MeshStandardMaterial({ map: ac, roughness: 0.28, metalness: 0.85, envMap: env, envMapIntensity: 1.1 });
    MAT.balbastro = new THREE.MeshStandardMaterial({ map: ac, roughness: 0.35, metalness: 0.75, color: 0xc9d0d7, envMap: env, envMapIntensity: 1.0 });
    MAT.rail = new THREE.MeshStandardMaterial({ color: 0x9aa1a8, roughness: 0.18, metalness: 0.95, envMap: env, envMapIntensity: 1.3 });
    MAT.travesa = new THREE.MeshStandardMaterial({ color: 0x5f6469, roughness: 0.88 });
    MAT.balasto = new THREE.MeshStandardMaterial({
      map: tex(hormigon(78).color, 2, 30),
      normalMap: tex(mapaNormal(hormigon(78).altura, 1.8), 2, 30, { srgb: false }),
      roughness: 0.96, color: 0x8f959b
    });
    MAT.luz = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf2f7ff, emissiveIntensity: 3.4, roughness: 1 });
    MAT.negro = new THREE.MeshStandardMaterial({ color: 0x0a0e13, roughness: 0.9 });
    MAT.vidrio = new THREE.MeshPhysicalMaterial({ color: 0xbcd6e6, roughness: 0.05, metalness: 0, transmission: 0.9, thickness: 0.4, transparent: true, opacity: 0.32 });
    MAT.madera = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.62, metalness: 0.03, envMap: env, envMapIntensity: 0.3 });
    MAT.fachada = new THREE.MeshStandardMaterial({ map: tex(texFachada(), 3, 2), roughness: 0.85, color: 0xcfc8bf, envMap: env, envMapIntensity: 0.2 });
    MAT.linea = {};
    Object.keys(COLOR_LINEA).forEach((l) => {
      MAT.linea[l] = new THREE.MeshStandardMaterial({
        color: new THREE.Color(COLOR_LINEA[l]), roughness: 0.42, metalness: 0.1,
        emissive: new THREE.Color(COLOR_LINEA[l]), emissiveIntensity: 0.18, envMap: env, envMapIntensity: 0.4
      });
    });
  }

  /* ------------------------------------------------------------------ *
   *  Utilidades de geometría
   * ------------------------------------------------------------------ */
  function caja(w, h, d, mat, x, y, z, rot = 0, siSuelo = false, siMuro = false) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); m.rotation.y = rot;
    m.castShadow = !!siMuro; m.receiveShadow = true;
    S.escena.add(m);
    if (siSuelo) S.suelos.push(m);
    if (siMuro) S.muros.push(m);
    return m;
  }
  function plano(w, d, mat, x, y, z, rot = 0) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = rot;
    m.position.set(x, y, z); S.escena.add(m); S.suelos.push(m);
    return m;
  }
  function cartelTexto(canvas, w, h, x, y, z, rot) {
    const t = tex(canvas, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ map: t, roughness: 0.6, metalness: 0.1, emissive: 0x223344, emissiveIntensity: 0.35 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(x, y, z); m.rotation.y = rot; S.escena.add(m);
    return m;
  }

  // Eje de un andén del catálogo: p0 → p1 en planta, con su cota de railhead
  function ejeDeAnden(a) {
    const p = a.path;
    const p0 = p[0], p1 = p[p.length - 1];
    const dx = p1[0] - p0[0], dz = p1[2] - p0[2];
    const L = Math.hypot(dx, dz);
    const dir = [dx / L, dz / L];
    return {
      id: a.id, linea: a.l, cota: a.cota, largo: L, dir,
      p0: [p0[0], p0[2]], p1: [p1[0], p1[2]],
      centro: [(p0[0] + p1[0]) / 2, (p0[2] + p1[2]) / 2],
      rumbo: Math.atan2(dir[0], dir[1]),
    };
  }

  /* ------------------------------------------------------------------ *
   *  Estación: dos andenes laterales, vías al centro, galería y túnel
   * ------------------------------------------------------------------ */
  function construirLinea(a, b) {
    const A = ejeDeAnden(a), B = ejeDeAnden(b);
    const largo = Math.min(A.largo, B.largo);
    const rot = Math.atan2(A.dir[0], A.dir[1]);       // giro del eje en three (y)
    // normal al eje
    const n = [A.dir[1], -A.dir[0]];
    // separación real entre ejes de vía
    const sep = Math.hypot(B.centro[0] - A.centro[0], B.centro[1] - A.centro[1]);
    const medio = sep / 2;
    const c = [(A.centro[0] + B.centro[0]) / 2, (A.centro[1] + B.centro[1]) / 2];
    const rH = A.cota;                                  // railhead
    const yAnden = rH + M.alturaAnden;                  // rasante de andén
    const yTecho = yAnden + M.altoGalería;
    const W = 2 * (medio + M.bordeAnden + M.anchoAnden); // anchura total de la caja

    const L = largo + 8;                                // la caja se come 4 m de túnel en cada boca

    // suelo de vías (entre andenes)
    caja(2 * medio + 2 * M.bordeAnden, 0.5, L, MAT.balasto, c[0], rH - 0.32, c[1], rot, true);
    regRampa(c[0], c[1], rot, L / 2, medio + M.bordeAnden, rH - 0.3, rH - 0.3, 'vias-' + A.linea);

    // vías: dos carriles + traviesas
    [A, B].forEach((t) => {
      const d = t.dir, nrm = [d[1], -d[0]];
      [-1, 1].forEach((s) => {
        caja(0.075, 0.17, L, MAT.rail, t.centro[0] + nrm[0] * (M.gauge / 2) * s, rH - 0.085, t.centro[1] + nrm[1] * (M.gauge / 2) * s, rot);
      });
      // traviesas
      const geo = new THREE.BoxGeometry(2.5, 0.13, 0.24);
      const inst = new THREE.InstancedMesh(geo, MAT.travesa, Math.floor(L / 0.65));
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
      for (let i = 0; i < inst.count; i++) {
        const t0 = -L / 2 + i * 0.65;
        m4.compose(new THREE.Vector3(t.centro[0] + d[0] * t0, rH - 0.24, t.centro[1] + d[1] * t0), q, new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(i, m4);
      }
      inst.instanceMatrix.needsUpdate = true; S.escena.add(inst);
    });

    // andenes laterales
    [A, B].forEach((t, idx) => {
      const fuera = idx === 0 ? 1 : -1;                 // hacia fuera desde el centro
      const off = medio + M.bordeAnden + M.anchoAnden / 2;
      const px = c[0] + n[0] * off * fuera, pz = c[1] + n[1] * off * fuera;
      // losa
      caja(M.anchoAnden, 0.95, largo, conRepeat(MAT.anden, M.anchoAnden / 3.2, largo / 3.2), px, yAnden - 0.475, pz, rot, true, true);
      regRampa(px, pz, rot, largo / 2, M.anchoAnden / 2, yAnden, yAnden, 'anden-' + t.id);
      // borde: nariz + podotáctil + línea blanca
      const offBorde = medio + M.bordeAnden + 0.3;
      const bx = c[0] + n[0] * offBorde * fuera, bz = c[1] + n[1] * offBorde * fuera;
      caja(0.62, 0.03, largo, MAT.podotactil, bx, yAnden + 0.016, bz, rot);
      caja(0.16, 0.05, largo, MAT.negro, c[0] + n[0] * (medio + M.bordeAnden - 0.05) * fuera, yAnden + 0.02, c[1] + n[1] * (medio + M.bordeAnden - 0.05) * fuera, rot);
      // pared trasera (alicatado) y banda de color
      const offPared = medio + M.bordeAnden + M.anchoAnden + 0.16;
      const wx = c[0] + n[0] * offPared * fuera, wz = c[1] + n[1] * offPared * fuera;
      caja(0.32, yTecho - yAnden, largo, conRepeat(MAT.alborde, largo / 2.4, (yTecho - yAnden) / 2.4), wx, (yTecho + yAnden) / 2, wz, rot, false, true);
      // zócalo de granito y cornisa de luz indirecta
      caja(0.1, 0.3, largo, conRepeat(MAT.zocalo, largo / 2, 0.3), c[0] + n[0] * (offPared - 0.24) * fuera, yAnden + 0.15, c[1] + n[1] * (offPared - 0.24) * fuera, rot);
      caja(0.08, 0.16, largo, MAT.luz, c[0] + n[0] * (offPared - 0.26) * fuera, yTecho - 0.35, c[1] + n[1] * (offPared - 0.26) * fuera, rot);
      caja(0.06, 0.34, largo, MAT.linea[t.linea], c[0] + n[0] * (offPared - 0.19) * fuera, yAnden + 2.25, c[1] + n[1] * (offPared - 0.19) * fuera, rot);
      // pátina: rodaduras y manchas sobre el andén, roña en la base del muro
      const matMancha = new THREE.MeshBasicMaterial({ map: tex(texMancha('rodadura'), 1, 1), transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.MultiplyBlending });
      const matMancha2 = new THREE.MeshBasicMaterial({ map: tex(texMancha('grano'), 1, 1), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.MultiplyBlending });
      for (let k = 0; k < 7; k++) {
        const t0 = -largo / 2 + 8 + Math.random() * (largo - 16);
        const u0 = (Math.random() - 0.5) * (M.anchoAnden - 1.6);
        const mx = c[0] + n[0] * (medio + M.bordeAnden + M.anchoAnden / 2 + u0) * fuera + t.dir[0] * t0;
        const mz = c[1] + n[1] * (medio + M.bordeAnden + M.anchoAnden / 2 + u0) * fuera + t.dir[1] * t0;
        const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.4 + Math.random() * 4, 2 + Math.random() * 3), k % 2 ? matMancha : matMancha2);
        pl.rotation.x = -Math.PI / 2; pl.rotation.z = Math.random() * Math.PI;
        pl.position.set(mx, yAnden + 0.004, mz);
        S.escena.add(pl);
      }
      // roña en la base del muro
      const matRonha = new THREE.MeshBasicMaterial({ map: tex(texMancha('grano'), 1, 1), transparent: true, opacity: 0.45, depthWrite: false, blending: THREE.MultiplyBlending });
      const ronha = new THREE.Mesh(new THREE.PlaneGeometry(largo, 0.55), matRonha);
      ronha.position.set(c[0] + n[0] * (offPared - 0.2) * fuera, yAnden + 0.27, c[1] + n[1] * (offPared - 0.2) * fuera);
      ronha.rotation.y = rot + (fuera > 0 ? -Math.PI / 2 : Math.PI / 2);
      S.escena.add(ronha);

      // banco y papelera cada 22 m
      for (let k = -1; k <= 1; k++) {
        const t0 = k * 22;
        const bx2 = c[0] + n[0] * (offPared - 0.62) * fuera + t.dir[0] * t0;
        const bz2 = c[1] + n[1] * (offPared - 0.62) * fuera + t.dir[1] * t0;
        // asiento + respaldo + patas (mobiliario, no cajas sueltas)
        caja(1.8, 0.09, 0.46, MAT.madera, bx2, yAnden + 0.45, bz2, rot);
        caja(1.8, 0.42, 0.08, MAT.madera, bx2 + n[0] * 0.2 * fuera, yAnden + 0.66, bz2 + n[1] * 0.2 * fuera, rot);
        [-0.75, 0.75].forEach((s2) => {
          caja(0.07, 0.45, 0.4, MAT.acero, bx2 + t.dir[0] * s2, yAnden + 0.22, bz2 + t.dir[1] * s2, rot);
        });
        // papelera
        const pi = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.22, 0.78, 12), MAT.acero);
        pi.position.set(bx2 + t.dir[0] * 1.6, yAnden + 0.39, bz2 + t.dir[1] * 1.6);
        S.escena.add(pi); S.muros.push(pi);
      }
      // rótulo grande en la pared
      const rt = texRotulo(datos.estacion.estacion, datos.estacion.lineas);
      [(-1), 0, 1].forEach((k) => {
        const sx = c[0] + n[0] * (offPared - 0.2) * fuera + t.dir[0] * (k * 26);
        const sz = c[1] + n[1] * (offPared - 0.2) * fuera + t.dir[1] * (k * 26);
        const m = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 1.1), new THREE.MeshStandardMaterial({ map: tex(rt, 1, 1), emissiveMap: tex(rt, 1, 1), emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.55 }));
        m.position.set(sx, yAnden + 2.9, sz);
        m.rotation.y = rot + (fuera > 0 ? -Math.PI / 2 : Math.PI / 2);
        S.escena.add(m);
      });
    });

    // techo en cuatro paños, con hueco para el lucernario del vestíbulo
    const rel = [datos.pozo[0] - c[0], datos.pozo[1] - c[1]];
    const tp = rel[0] * A.dir[0] + rel[1] * A.dir[1];
    const up = rel[0] * n[0] + rel[1] * n[1];
    const huecoT = 9.0, huecoU = 10.0;
    function pañoTe(T0, T1, U0, U1) {
      const dt = T1 - T0, du = U1 - U0;
      if (dt < 0.2 || du < 0.2) return;
      caja(du, 0.4, dt, MAT.bóveda,
        c[0] + A.dir[0] * ((T0 + T1) / 2) + n[0] * ((U0 + U1) / 2),
        yTecho + 0.2,
        c[1] + A.dir[1] * ((T0 + T1) / 2) + n[1] * ((U0 + U1) / 2),
        rot, false, true);
    }
    pañoTe(-L / 2, tp - huecoT, -W / 2, W / 2);
    pañoTe(tp + huecoT, L / 2, -W / 2, W / 2);
    pañoTe(tp - huecoT, tp + huecoT, -W / 2, up - huecoU);
    pañoTe(tp - huecoT, tp + huecoT, up + huecoU, W / 2);
    for (let t0 = -largo / 2 + 5; t0 < largo / 2; t0 += 7) {
      [-1, 1].forEach((s) => {
        const ox = medio + M.bordeAnden + M.anchoAnden / 2;
        caja(0.34, 0.08, 4.2, MAT.luz, c[0] + n[0] * ox * s + A.dir[0] * t0, yTecho - 0.06, c[1] + n[1] * ox * s + A.dir[1] * t0, rot);
      });
    }
    // tapas de boca: muro con dos huecos de túnel
    function muroBoca(t0) {
      const w = W, h = (yTecho + 0.4) - (rH - 0.6);
      const s = new THREE.Shape();
      s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath();
      [-1, 1].forEach((sd) => {
        const agujero = new THREE.Path();
        agujero.absarc(sd * medio, 2.55, 2.85, 0, Math.PI * 2, true);
        s.holes.push(agujero);
      });
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.45, bevelEnabled: false });
      const m = new THREE.Mesh(g, MAT.pared);
      m.position.set(c[0] + A.dir[0] * t0, rH - 0.6, c[1] + A.dir[1] * t0);
      m.rotation.y = rot;
      S.escena.add(m); S.muros.push(m);
    }
    muroBoca(-(largo / 2 + 0.2));
    muroBoca(largo / 2 + 0.2);
    // túnel que se pierde en negro, con su suelo y una luz de cola
    [-1, 1].forEach((s2) => {
      const t0 = s2 * (largo / 2 + 0.4);
      const boca = new THREE.Mesh(new THREE.CylinderGeometry(2.8, 2.8, 40, 22, 1, true), MAT.bóveda);
      boca.rotation.z = Math.PI / 2; boca.rotation.y = rot;
      boca.position.set(c[0] + A.dir[0] * (t0 + s2 * 20), rH + 2.05, c[1] + A.dir[1] * (t0 + s2 * 20));
      boca.material = MAT.bóveda.clone(); boca.material.side = THREE.BackSide;
      S.escena.add(boca);
      const sueloTunel = new THREE.Mesh(new THREE.PlaneGeometry(5.6, 40), MAT.balasto);
      sueloTunel.rotation.x = -Math.PI / 2; sueloTunel.rotation.z = rot;
      sueloTunel.position.set(c[0] + A.dir[0] * (t0 + s2 * 20), rH - 0.3, c[1] + A.dir[1] * (t0 + s2 * 20));
      S.escena.add(sueloTunel);
      const señal = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), new THREE.MeshStandardMaterial({ color: 0xff2a2a, emissive: 0xff2020, emissiveIntensity: 5 }));
      señal.position.set(c[0] + A.dir[0] * (t0 + s2 * 36), rH + 1.3, c[1] + A.dir[1] * (t0 + s2 * 36));
      S.escena.add(señal);

    });

    // carteles colgantes
    for (let k = -1; k <= 1; k += 2) {
      const t0 = k * 18;
      const px = c[0] + A.dir[0] * t0, pz = c[1] + A.dir[1] * t0;
      const cv = texCartel(k < 0 ? 'A salida / vestíbulo' : 'Chamartín', A.linea);
      const mac = new THREE.MeshStandardMaterial({ map: tex(cv, 1, 1), emissiveMap: tex(cv, 1, 1), emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.6, side: THREE.DoubleSide });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 0.62), mac);
      m.position.set(px, yAnden + 3.0, pz); m.rotation.y = rot + Math.PI / 2;
      S.escena.add(m);
    }

    // luces reales: unas pocas, baratas
    [-18, 18].forEach((k, idx) => {
      const l = new THREE.PointLight(0xdcecff, 26, 52, 2);
      l.position.set(c[0] + A.dir[0] * k, yTecho - 1.0, c[1] + A.dir[1] * k);
      if (idx === 0) {
        l.castShadow = true;
        l.shadow.mapSize.set(2048, 2048);
        l.shadow.radius = 4;
        l.shadow.bias = -0.0012;
        l.shadow.camera.near = 0.5; l.shadow.camera.far = 46;
        l.shadow.intensity = 0.55;
      }
      S.escena.add(l);
    });
    // luz con dirección: sin ella los mapas de normal no se leen
    const rasante = new THREE.DirectionalLight(0xd6e8ff, 0.85);
    rasante.position.set(c[0] + A.dir[0] * 10, yTecho - 0.4, c[1] + A.dir[1] * 10);
    rasante.target.position.set(c[0], yAnden, c[1]);
    S.escena.add(rasante); S.escena.add(rasante.target);
    S.escena.add(new THREE.HemisphereLight(0x9fc4e8, 0x161a1f, 0.45));
    S.escena.add(new THREE.AmbientLight(0xa8bcd0, 0.22));

    return { A, B, c, rot, n, medio, rH, yAnden, yTecho, largo, W };
  }

  /* ------------------------------------------------------------------ *
   *  Tren parado en la vía (coche a coche, todo procedural)
   * ------------------------------------------------------------------ */
  function construirTren(t, linea, separacion, nCoches) {
    const tc = texCoche(linea);
    const matLateral = new THREE.MeshStandardMaterial({
      map: tex(tc.color, 1, 1),
      normalMap: tex(mapaNormal(tc.altura, 2.6), 1, 1, { srgb: false }),
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: tex(mapaRugosidad(tc.altura, 0.18, 0.55), 1, 1, { srgb: false }),
      roughness: 1, metalness: 0.25, envMap: MAT.acero.envMap, envMapIntensity: 0.9
    });
    const matBlanco = new THREE.MeshStandardMaterial({ color: 0xeef1f3, roughness: 0.4, metalness: 0.06 });
    const matTecho = new THREE.MeshStandardMaterial({ color: 0xc3c9ce, roughness: 0.6, metalness: 0.2 });
    const matVentana = new THREE.MeshStandardMaterial({ color: 0x18262f, roughness: 0.12, metalness: 0.6 });
    const matFaro = new THREE.MeshStandardMaterial({ color: 0xfff6e0, emissive: 0xfff2cf, emissiveIntensity: 3 });
    const matBajo = new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.9 });
    const largoCoche = 12.9, hueco = 0.7, alto = 3.15, ancho = 2.45;
    const rot = Math.atan2(t.dir[0], t.dir[1]);
    const d = t.dir, nr = [t.dir[1], -t.dir[0]];
    const total = nCoches * (largoCoche + hueco);

    for (let i = 0; i < nCoches; i++) {
      const s = -total / 2 + i * (largoCoche + hueco) + largoCoche / 2;
      const cx = t.centro[0] + d[0] * s, cz = t.centro[1] + d[1] * s;
      const yBase = t.cota + 0.95;
      // caja del coche
      const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(ancho, alto, largoCoche), [
        matLateral, matLateral, matTecho, matBajo, matBlanco, matBlanco
      ]);
      cuerpo.position.set(cx, yBase + alto / 2, cz); cuerpo.rotation.y = rot;
      S.escena.add(cuerpo); S.muros.push(cuerpo);
      // techo redondeado
      const techo = new THREE.Mesh(new THREE.CylinderGeometry(ancho / 2, ancho / 2, largoCoche, 16, 1, false, 0, Math.PI), matTecho);
      techo.rotation.z = Math.PI / 2; techo.rotation.y = rot;
      techo.scale.set(1, 1, 0.28);
      techo.position.set(cx, yBase + alto, cz);
      S.escena.add(techo);
      // faldón y bogies
      const falda = new THREE.Mesh(new THREE.BoxGeometry(ancho - 0.35, 0.55, largoCoche - 1.4), matBajo);
      falda.position.set(cx, t.cota + 0.62, cz); falda.rotation.y = rot;
      S.escena.add(falda);
      [-1, 1].forEach((b) => {
        const bog = new THREE.Mesh(new THREE.BoxGeometry(ancho - 0.5, 0.45, 2.6), matBajo);
        bog.position.set(cx + d[0] * b * largoCoche * 0.31, t.cota + 0.45, cz + d[1] * b * largoCoche * 0.31);
        bog.rotation.y = rot; S.escena.add(bog);
      });
      // cabina: frente con faros en el primer coche
      if (i === 0) {
        const frente = new THREE.Mesh(new THREE.BoxGeometry(ancho - 0.12, alto * 0.82, 0.5), matBlanco);
        const fx = cx + d[0] * (largoCoche / 2 + 0.2), fz = cz + d[1] * (largoCoche / 2 + 0.2);
        frente.position.set(fx, yBase + alto * 0.42, fz); frente.rotation.y = rot;
        S.escena.add(frente);
        [-0.62, 0.62].forEach((s2) => {
          const f = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), matFaro);
          f.position.set(fx + nr[0] * s2 + d[0] * 0.28, yBase + 0.75, fz + nr[1] * s2 + d[1] * 0.28);
          S.escena.add(f);
        });
        const parabrisas = new THREE.Mesh(new THREE.PlaneGeometry(ancho - 0.5, 1.05), matVentana);
        parabrisas.position.set(fx + d[0] * 0.27, yBase + 2.05, fz + d[1] * 0.27);
        parabrisas.rotation.y = rot + Math.PI / 2;
        S.escena.add(parabrisas);
      }
    }
    // rótulo de destino colgando encima del tren
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.5), new THREE.MeshStandardMaterial({ map: tex(texCartel('Chamartín', linea), 1, 1), roughness: 0.55, emissive: 0x0f1a24, emissiveIntensity: 0.7, side: THREE.DoubleSide }));
    m.position.set(t.centro[0] + d[0] * 9, t.cota + 5.4, t.centro[1] + d[1] * 9);
    m.rotation.y = rot + Math.PI / 2;
    S.escena.add(m);
  }

  /* ------------------------------------------------------------------ *
   *  Rampas y escaleras
   * ------------------------------------------------------------------ */
  function regRampaDe(x0, y0, z0, x1, y1, z1, ancho, nombre) {
    const L = Math.hypot(x1 - x0, z1 - z0);
    regRampa((x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(x1 - x0, z1 - z0), L / 2, ancho / 2, y0, y1, nombre || 'rampa');
  }

  function rampa(x0, y0, z0, x1, y1, z1, ancho, mat, conPasos) {
    regRampaDe(x0, y0, z0, x1, y1, z1, ancho, 'rampa');
    const dx = x1 - x0, dz = z1 - z0, dy = y1 - y0;
    const Lh = Math.hypot(dx, dz), L = Math.hypot(Lh, dy);
    const rot = Math.atan2(dx, dz);
    const incl = Math.atan2(dy, Lh);
    const m = new THREE.Mesh(new THREE.BoxGeometry(ancho, 0.35, L), mat);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2 - 0.17, (z0 + z1) / 2);
    m.rotation.y = rot; m.rotation.x = -incl;
    S.escena.add(m); S.suelos.push(m);
    if (conPasos) {
      const n = Math.max(2, Math.round(dy / 0.17));
      const dir = [dx / Lh, dz / Lh];
      const geo = new THREE.BoxGeometry(ancho, 0.17, Lh / n);
      const inst = new THREE.InstancedMesh(geo, mat, n);
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        const f = (i + 0.5) / n;
        m4.compose(
          new THREE.Vector3(x0 + dx * f, y0 + dy * (i / n) + 0.085, z0 + dz * f),
          q, new THREE.Vector3(1, 1, 1));
        inst.setMatrixAt(i, m4);
      }
      inst.instanceMatrix.needsUpdate = true; S.escena.add(inst);
    }
    return m;
  }

  /* ------------------------------------------------------------------ *
   *  Vestíbulo + acceso desde la calle
   * ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------ *
   *  Vestíbulo (entresuelo) y acceso desde la calle
   * ------------------------------------------------------------------ */
  function construirVestibulo(L1) {
    const { c, rot, n, yAnden, tp, up, A } = L1;
    const yV = yAnden + 6.6;              // forjado del vestíbulo
    const yCalle = datos.calle;
    const p = (t, u) => [c[0] + A.dir[0] * t + n[0] * u, c[1] + A.dir[1] * t + n[1] * u];

    // forjado del vestíbulo: anillo alrededor del hueco de escaleras
    const T0 = tp - 15, T1 = tp + 15, U0 = up - 13, U1 = up + 13;
    const hT0 = tp - 9, hT1 = tp + 9, hU0 = up - 10, hU1 = up + 10;
    [
      [T0, T1, hU1, U1], [T0, T1, U0, hU0],
      [T0, hT0, hU0, hU1], [hT1, T1, hU0, hU1]
    ].forEach(([a, b, d, e]) => {
      const m = p((a + b) / 2, (d + e) / 2);
      caja(e - d, 0.55, b - a, conRepeat(MAT.anden, (e - d) / 3.2, (b - a) / 3.2), m[0], yV - 0.27, m[1], rot, true, true);
      regRampa(m[0], m[1], rot, (b - a) / 2, (e - d) / 2, yV, yV, 'vestibulo');
    });

    // muros perimetrales del vestíbulo (deja abierto el lado de los andenes)
    [[T0, T1, U1, U1 + 0.35], [T0, T1, U0 - 0.35, U0], [T0 - 0.35, T0, U0, U1]].forEach(([a, b, d, e]) => {
      const m = p((a + b) / 2, (d + e) / 2);
      caja(e - d, 3.6, b - a, MAT.alborde, m[0], yV + 1.8, m[1], rot, false, true);
    });

    // columnas del entresuelo
    [[hT0, hU0], [hT0, hU1], [hT1, hU0], [hT1, hU1]].forEach(([t, u]) => {
      const m = p(t, u);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, yV - yAnden, 0.9), MAT.alborde);
      col.position.set(m[0], (yV + yAnden) / 2 - 0.27, m[1]);
      S.escena.add(col); S.muros.push(col);
    });

    // faldón: cierra el canto del hueco entre el techo del andén y el forjado del vestíbulo
    [
      [hT0 - 0.35, hT0, hU0, hU1], [hT1, hT1 + 0.35, hU0, hU1],
      [hT0 - 0.35, hT1 + 0.35, hU0 - 0.35, hU0], [hT0 - 0.35, hT1 + 0.35, hU1, hU1 + 0.35]
    ].forEach(([a, b, d, e]) => {
      const m = p((a + b) / 2, (d + e) / 2);
      caja(e - d, yV - L1.yTecho + 0.6, b - a, MAT.alborde, m[0], (yV + L1.yTecho) / 2, m[1], rot, false, true);
    });

    // techo del vestíbulo (anillo, con el hueco del pozo)
    [[T0, T1, hU1, U1], [T0, T1, U0, hU0], [T0, hT0, hU0, hU1], [hT1, T1, hU0, hU1]].forEach(([a, b, d, e]) => {
      const m = p((a + b) / 2, (d + e) / 2);
      caja(e - d, 0.35, b - a, MAT.bóveda, m[0], yV + 3.45, m[1], rot, false, true);
    });

    // luminarias del vestíbulo
    for (let k = -2; k <= 2; k++) {
      const m = p(tp + k * 5, up - 11.5);
      caja(3.4, 0.08, 0.42, MAT.luz, m[0], yV + 3.28, m[1], rot);
      const m2 = p(tp + k * 5, up + 11.5);
      caja(3.4, 0.08, 0.42, MAT.luz, m2[0], yV + 3.28, m2[1], rot);
    }
    {
      const m = p(tp, up);
      const l = new THREE.PointLight(0xdcecff, 40, 34, 2);
      l.position.set(m[0], yV + 2.6, m[1]); S.escena.add(l);
    }

    // tornos y taquilla
    for (let k = -2; k <= 2; k++) {
      if (k === 0) continue;
      const m = p(tp + 11.5, up + k * 1.35);
      caja(0.55, 1.05, 0.95, MAT.acero, m[0], yV + 0.52, m[1], rot, false, true);
    }
    const rt = texRotulo(datos.estacion.estacion, datos.estacion.lineas);
    [up - 12.6, up + 12.6].forEach((u) => {
      const m = p(tp, u);
      const mm = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshStandardMaterial({ map: tex(rt, 1, 1), roughness: 0.55, emissive: 0x16222e, emissiveIntensity: 0.5 }));
      mm.position.set(m[0], yV + 2.2, m[1]);
      mm.rotation.y = rot + (u > up ? Math.PI : 0);
      S.escena.add(mm);
    });

    // escaleras del vestíbulo a cada andén
    const uAndenA = L1.medio + M.bordeAnden + M.anchoAnden / 2;
    [1, -1].forEach((s2) => {
      const u = up + uAndenA * s2;
      const a = p(tp + 9, u), b = p(tp + 9 - 11.6, u);
      rampa(a[0], yV - 0.3, a[1], b[0], yAnden, b[1], 2.4, MAT.hormigon, true);
      const railA = p(tp + 9, u + 1.3 * s2), railB = p(tp + 9 - 11.6, u + 1.3 * s2);
      caja(0.06, 0.95, 11.6, MAT.balbastro, (railA[0] + railB[0]) / 2, (yV + yAnden) / 2 + 0.2, (railA[1] + railB[1]) / 2, rot);
    });

    // pozo a la calle: hueco alineado con la calle, seis tramos en zigzag
    const alto = yCalle - yV;
    const nT = 8, dY = alto / nT;
    const run = dY / Math.tan(30 * Math.PI / 180);
    const X = datos.pozo[0], Z = datos.pozo[1];
    // muros del pozo (caja alineada con la calle)
    const PX0 = X - 5.2, PX1 = X + 5.2, PZ0 = Z - 6.4, PZ1 = Z + 6.4;
    const grosor = 0.4, hMuro = alto + 0.6;
    [[PX0 - grosor, PX0, PZ0 - grosor, PZ1 + grosor], [PX1, PX1 + grosor, PZ0 - grosor, PZ1 + grosor],
     [PX0, PX1, PZ0 - grosor, PZ0], [PX0, PX1, PZ1, PZ1 + grosor]].forEach(([a, b, d, e]) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(b - a, hMuro, e - d), MAT.hormigon);
      m.position.set((a + b) / 2, yV + hMuro / 2, (d + e) / 2);
      S.escena.add(m);
    });
    // tramos: bajan alternando el lado, con meseta en cada rellano
    for (let i2 = 0; i2 < nT; i2++) {
      const yIni = yCalle - i2 * dY, yFin = yCalle - (i2 + 1) * dY;
      const xl = X;
      const zIni = i2 % 2 === 0 ? Z + 3.6 : Z - 3.6;
      const zFin = i2 % 2 === 0 ? Z - 3.6 : Z + 3.6;
      rampa(xl, yIni, zIni, xl, yFin, zFin, 9.8, MAT.hormigon, true);
      // meseta del rellano al final del tramo
      const zRe = i2 % 2 === 0 ? Z - 4.6 : Z + 4.6;
      caja(9.8, 0.4, 2.4, MAT.hormigon, xl, yFin - 0.2, zRe, 0, true, true);
      regAABB(xl - 4.9, xl + 4.9, zRe - 1.2, zRe + 1.2, yFin, 'rellano');
    }
    // franja de llegada a la calle en los dos bordes del hueco
    regAABB(PX0, PX1, Z + 3.6, Z + 6.6, yCalle, 'boca-sur');
    regAABB(PX0, PX1, Z - 6.6, Z - 2.6, yCalle, 'boca-norte');
    caja(10.4, 0.22, 3.0, MAT.hormigon, X, yCalle - 0.11, Z + 5.1, 0, false, true);
    caja(10.4, 0.22, 4.0, MAT.hormigon, X, yCalle - 0.11, Z - 4.6, 0, false, true);
    [0.18, 0.55].forEach((f) => {
      const l = new THREE.PointLight(0xffe6c4, 16, 26, 2);
      l.position.set(X, yV + (yCalle - yV) * f, Z); S.escena.add(l);
    });

    // boca de calle: marquesina, peto y tótem (alineados con la calle)
    const q = [X, Z];
    const matChapa = new THREE.MeshStandardMaterial({ color: 0xd9dee3, roughness: 0.55, metalness: 0.25, envMap: MAT.acero.envMap, envMapIntensity: 0.5 });
    const marq = new THREE.Mesh(new THREE.BoxGeometry(11.4, 0.34, 9.4), matChapa);
    marq.position.set(X, yCalle + 3.3, Z - 1.2); S.escena.add(marq);
    const plafon = new THREE.Mesh(new THREE.BoxGeometry(10.6, 0.06, 8.6), MAT.luz);
    plafon.position.set(X, yCalle + 3.09, Z - 1.2); S.escena.add(plafon);
    const luzBoca = new THREE.PointLight(0xfff3dc, 34, 24, 2);
    luzBoca.position.set(X, yCalle + 2.5, Z - 1.2); S.escena.add(luzBoca);
    [[-4.9, -5.3], [4.9, -5.3], [-4.9, 2.9], [4.9, 2.9]].forEach(([ox, oz]) => {
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 3.3, 10), MAT.acero);
      col.position.set(X + ox, yCalle + 1.65, Z + oz); S.escena.add(col);
    });
    // banda con el rombo y el nombre, retroiluminada en las dos caras
    const [cB, xB] = lienzo(1024, 192);
    xB.fillStyle = '#0b1420'; xB.fillRect(0, 0, 1024, 192);
    xB.save(); xB.translate(96, 96); xB.beginPath();
    xB.moveTo(0, -56); xB.lineTo(56, 0); xB.lineTo(0, 56); xB.lineTo(-56, 0); xB.closePath();
    xB.fillStyle = '#e7252c'; xB.fill();
    xB.fillStyle = '#fff'; xB.font = '700 46px Inter, Arial'; xB.textAlign = 'center'; xB.textBaseline = 'middle';
    xB.fillText('M', 0, 2); xB.restore();
    xB.fillStyle = '#f2f6fa'; xB.font = '600 92px Inter, Arial'; xB.textBaseline = 'middle';
    xB.fillText('Bilbao', 190, 100);
    xB.font = '500 44px Inter, Arial'; xB.fillStyle = '#8fa2b5'; xB.fillText('L1  ·  L4', 700, 102);
    const texB = tex(cB, 1, 1);
    const matBanda = new THREE.MeshStandardMaterial({ map: texB, emissiveMap: texB, emissive: 0xffffff, emissiveIntensity: 0.85, roughness: 0.5 });
    [[Z - 5.85, Math.PI], [Z + 3.45, 0]].forEach(([z, giro]) => {
      const b = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.15), matBanda);
      b.position.set(X, yCalle + 2.6, z); b.rotation.y = giro;
      S.escena.add(b);
    });
    // peto de vidrio en los dos lados largos del hueco
    [[PX0 - 0.06], [PX1 + 0.06]].forEach(([x]) => {
      const v = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.15, PZ1 - PZ0), MAT.vidrio);
      v.position.set(x, yCalle + 0.5, (PZ0 + PZ1) / 2); S.escena.add(v);
    });
    // tótem con el rombo, en la esquina
    const cvT = (function () {
      const [c2, x2] = lienzo(256, 512);
      x2.fillStyle = '#0b1420'; x2.fillRect(0, 0, 256, 512);
      x2.save(); x2.translate(128, 140); x2.beginPath();
      x2.moveTo(0, -86); x2.lineTo(86, 0); x2.lineTo(0, 86); x2.lineTo(-86, 0); x2.closePath();
      x2.fillStyle = '#e7252c'; x2.fill();
      x2.fillStyle = '#fff'; x2.font = '700 70px Inter, Arial'; x2.textAlign = 'center'; x2.textBaseline = 'middle';
      x2.fillText('M', 0, 3); x2.restore();
      x2.fillStyle = '#eaf1f8'; x2.font = '600 52px Inter, Arial'; x2.textAlign = 'center';
      x2.fillText('Bilbao', 128, 292);
      x2.font = '500 32px Inter, Arial'; x2.fillStyle = '#93a4b6'; x2.fillText('L1 · L4', 128, 340);
      return c2;
    })();
    const texTT = tex(cvT, 1, 1);
    const matTotem = new THREE.MeshStandardMaterial({ map: texTT, emissiveMap: texTT, emissive: 0xffffff, emissiveIntensity: 0.5, roughness: 0.5 });
    const matAceroP = new THREE.MeshStandardMaterial({ color: 0x9aa3ac, roughness: 0.4, metalness: 0.6, envMap: MAT.acero.envMap, envMapIntensity: 0.6 });
    const totem = new THREE.Mesh(new THREE.BoxGeometry(1.5, 3, 0.34), [matAceroP, matAceroP, matAceroP, matAceroP, matTotem, matTotem]);
    totem.position.set(X - 7.2, yCalle + 1.5, Z + 4.2); S.escena.add(totem);
    const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 3, 10), matAceroP);
    poste.position.set(X - 7.2, yCalle + 1.5, Z + 4.2); S.escena.add(poste);

    return { yV, q };
  }

  /* ------------------------------------------------------------------ *
   *  Calle
   * ------------------------------------------------------------------ */
  function construirCalle(yCalle) {
    // cielo
    const cielo = new THREE.Mesh(
      new THREE.SphereGeometry(420, 24, 16),
      new THREE.MeshBasicMaterial({ map: tex(texCielo(), 1, 1), side: THREE.BackSide, fog: false })
    );
    cielo.position.set(datos.pozo[0], yCalle, datos.pozo[1]);
    S.escena.add(cielo);

    // asfalto
    [[-160, -160, 160, -6.6], [-160, 6.6, 160, 160], [-160, -6.6, -5.4, 6.6], [5.4, -6.6, 160, 6.6]]
      .forEach(([x0, z0, x1, z1]) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), MAT.asfalto);
        m.rotation.x = -Math.PI / 2;
        m.position.set(datos.pozo[0] + (x0 + x1) / 2, yCalle, datos.pozo[1] + (z0 + z1) / 2);
        S.escena.add(m); S.suelos.push(m);
      });
    // acera elevada 12 cm en la manzana de la boca
    const matAcera = new THREE.MeshStandardMaterial({ color: 0xa9a49b, roughness: 0.9 });
    const AX = 46, AZ = 40, HX = 5.4, HZ = 6.6;
    [[-AX / 2, -AZ / 2, HX, -HZ], [HX, -AZ / 2, AX / 2, -HZ], [-AX / 2, HZ, AX / 2, AZ / 2], [-AX / 2, -HZ, -HX, HZ]]
      .forEach(([x0, z0, x1, z1]) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.12, z1 - z0), matAcera);
        m.position.set(datos.pozo[0] + (x0 + x1) / 2, yCalle + 0.06, datos.pozo[1] + (z0 + z1) / 2);
        S.escena.add(m); S.suelos.push(m);
        regAABB(datos.pozo[0] + x0, datos.pozo[0] + x1, datos.pozo[1] + z0, datos.pozo[1] + z1, yCalle + 0.12, 'acera');
      });
    // bordillo
    const bordillo = new THREE.Mesh(new THREE.BoxGeometry(46.4, 0.2, 40.4), new THREE.MeshStandardMaterial({ color: 0x8d8880, roughness: 0.95 }));
    bordillo.position.set(datos.pozo[0], yCalle + 0.02, datos.pozo[1]);
    S.escena.add(bordillo);

    // manzana: volúmenes con fachada, sin inventar el skyline de Bilbao
    [[-46, -34, 26, 21], [40, 30, 30, 17], [-34, 52, 22, 15], [52, -42, 24, 24]].forEach(([ox, oz, w, h]) => {
      const m = caja(w, h, w, MAT.fachada, datos.pozo[0] + ox, yCalle + h / 2, datos.pozo[1] + oz);
      m.material = MAT.fachada;
    });

    // luces de calle
    const sol = new THREE.DirectionalLight(0xffd9b0, 2.1);
    sol.position.set(datos.pozo[0] - 70, yCalle + 60, datos.pozo[1] + 70);
    S.escena.add(sol);
    S.escena.add(new THREE.HemisphereLight(0x9fc0e8, 0x4a423c, 1.5));
    [[-9, -6]].forEach(([ox, oz]) => {
      const l = new THREE.PointLight(0xffd9a8, 14, 30, 2);
      l.position.set(datos.pozo[0] + ox, yCalle + 5, datos.pozo[1] + oz);
      S.escena.add(l);
      const poste = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 5.2, 8), MAT.acero);
      poste.position.set(datos.pozo[0] + ox, yCalle + 2.6, datos.pozo[1] + oz);
      S.escena.add(poste);
    });
  }

  /* ------------------------------------------------------------------ *
   *  Jugador en primera persona
   * ------------------------------------------------------------------ */
  const jug = {
    pos: new THREE.Vector3(), yaw: 0, pitch: 0, vel: new THREE.Vector3(),
    teclas: {}, activo: false, suelo: 0, mirando: false, toque: null,
  };
  const rayBajo = new THREE.Raycaster();
  const rayFrente = new THREE.Raycaster();

  function alturaSuelo(x, y, z) {
    return alturaEn(x, z, y);
  }

  function moverJugador(dt) {
    if (!jug.activo) return;
    const vel = (jug.teclas.ShiftLeft || jug.teclas.ShiftRight) ? M.correr : M.velocidad;
    let fx = 0, fz = 0;
    if (jug.teclas.KeyW || jug.teclas.ArrowUp) fz += 1;
    if (jug.teclas.KeyS || jug.teclas.ArrowDown) fz -= 1;
    if (jug.teclas.KeyA || jug.teclas.ArrowLeft) fx -= 1;
    if (jug.teclas.KeyD || jug.teclas.ArrowRight) fx += 1;
    if (jug.toque) { fx += jug.toque.x; fz += jug.toque.z; }
    const mag = Math.min(1, Math.hypot(fx, fz));
    if (mag > 0.01) {
      fx /= Math.hypot(fx, fz); fz /= Math.hypot(fx, fz);
      const sen = Math.sin(jug.yaw), cos = Math.cos(jug.yaw);
      const dx = (fx * cos - fz * sen) * vel * dt;
      const dz = (-fx * sen - fz * cos) * vel * dt;
      const nx = jug.pos.x + dx, nz = jug.pos.z + dz;
      const yNuevo = alturaEn(nx, nz, jug.suelo);
      if (yNuevo !== null && Math.abs(yNuevo - jug.suelo) <= 0.75) {
        jug.pos.x = nx; jug.pos.z = nz;
        jug.suelo += (yNuevo - jug.suelo) * Math.min(1, dt * 18);
        jug.subiendo = yNuevo > jug.suelo;
      }
    }
    // sin suelo: se cae hasta el elemento más bajo que haya debajo
    const bajo = alturaEn(jug.pos.x, jug.pos.z, jug.suelo);
    if (bajo !== null && Math.abs(bajo - jug.suelo) > 0.75 && bajo < jug.suelo) {
      jug.suelo = bajo;
    }
    jug.pos.y = jug.suelo + M.ojo;
    if (jug.pos.y < -34) reaparecer();

    S.camara.position.copy(jug.pos);
    S.camara.rotation.set(0, 0, 0);
    S.camara.rotateY(jug.yaw); S.camara.rotateX(jug.pitch);
    const t = performance.now() / 1000;
    S.camara.position.y += mag > 0.1 ? Math.sin(t * 9) * 0.02 : 0;
  }

  function reaparecer() {
    jug.pos.set(L1ref.c[0], L1ref.yAnden + M.ojo, L1ref.c[1] + 6);
    jug.suelo = L1ref.yAnden;
  }

  /* ------------------------------------------------------------------ *
   *  Arranque
   * ------------------------------------------------------------------ */
  let L1ref = null;

  async function arrancar() {
    datos.estacion = await (await fetch('datos/bilbao.json')).json();
    const a21 = datos.estacion.andenes.find((a) => a.id === '21');
    const a22 = datos.estacion.andenes.find((a) => a.id === '22');
    const a116 = datos.estacion.andenes.find((a) => a.id === '116');
    const a117 = datos.estacion.andenes.find((a) => a.id === '117');

    S.escena = new THREE.Scene();
    S.escena.background = new THREE.Color(0x05080c);
    S.escena.fog = new THREE.FogExp2(0x05080c, 0.0075);
    S.camara = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 900);

    S.renderer = new THREE.WebGLRenderer({ canvas: $('lienzo'), antialias: true, powerPreference: 'high-performance' });
    S.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.4));
    S.renderer.setSize(innerWidth, innerHeight, false);
    S.renderer.outputColorSpace = THREE.SRGBColorSpace;
    S.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    S.renderer.toneMappingExposure = 1.02;
    S.renderer.shadowMap.enabled = true;
    S.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    prepararMateriales();

    datos.calle = 22.6;   // pozo_y del catálogo (boca a calle)
    datos.pozo = [-450.0, 10.7];

    const L1 = construirLinea(a21, a22);
    const ejeTren = ejeDeAnden(a22);
    construirTren(ejeTren, '1', 4.36, 5);
    L1ref = L1;
    if (a116 && a117) construirLinea(a116, a117);
    construirVestibulo(L1);
    construirCalle(datos.calle);

    // arranque del jugador: en la calle, junto a la boca
    jug.pos.set(datos.pozo[0] + 2.5, datos.calle + M.ojo, datos.pozo[1] + 15);
    jug.suelo = datos.calle;
    jug.yaw = 0;
    jug.activo = true;

    $('carga').classList.add('oculto');
    engancharControles();
    S.reloj = new THREE.Clock();
    S.renderer.setAnimationLoop(bucle);
    if (window.__piloto) window.__piloto.listo = true;
  }

  function bucle() {
    const dt = Math.min(0.05, S.reloj.getDelta());
    moverJugador(dt);
    S.renderer.render(S.escena, S.camara);
    S.relojFps += dt;
    if (S.relojFps > 0.5) { S.fps = Math.round(1 / dt); S.relojFps = 0; actualizarHud(); }
  }

  let ultimoSitio = '';
  function actualizarHud() {
    const cota = jug.pos.y - M.ojo;
    const bajo = datos.calle - cota;
    $('prof').textContent = (bajo > 0.5 ? '−' + bajo.toFixed(0) + ' m' : 'calle');
    $('profTxt').textContent = bajo > 0.5 ? 'bajo la calle' : 'nivel de calle';
    let sitio = 'Calle · a pie de boca';
    if (bajo > 4 && bajo < 14) sitio = 'Vestíbulo';
    else if (bajo >= 14) sitio = 'Andén · L1';
    if (sitio !== ultimoSitio) { $('sitio').textContent = sitio; ultimoSitio = sitio; }
  }

  /* ------------------------------------------------------------------ *
   *  Controles
   * ------------------------------------------------------------------ */
  function engancharControles() {
    const canvas = $('lienzo');
    $('entrar').addEventListener('click', () => {
      $('inicio').classList.add('oculto');
      document.body.classList.add('enJuego');
      canvas.requestPointerLock && canvas.requestPointerLock();
    });
    document.addEventListener('pointerlockchange', () => {
      jug.mirando = document.pointerLockElement === canvas;
      if (!jug.mirando) document.body.classList.remove('enJuego');
    });
    canvas.addEventListener('click', () => { if (!jug.mirando) canvas.requestPointerLock(); });
    document.addEventListener('mousemove', (e) => {
      if (!jug.mirando) return;
      jug.yaw -= e.movementX * 0.0022;
      jug.pitch = Math.max(-1.35, Math.min(1.35, jug.pitch - e.movementY * 0.0022));
    });
    document.addEventListener('keydown', (e) => { jug.teclas[e.code] = true; if (['Space', 'KeyW', 'KeyS'].includes(e.code)) e.preventDefault(); });
    document.addEventListener('keyup', (e) => { jug.teclas[e.code] = false; });
    addEventListener('resize', () => {
      S.camara.aspect = innerWidth / innerHeight; S.camara.updateProjectionMatrix();
      S.renderer.setSize(innerWidth, innerHeight, false);
    });
    // táctil: joystick izquierdo + arrastre para mirar
    let idJoystick = null, origen = null;
    canvas.addEventListener('touchstart', (e) => {
      [...e.changedTouches].forEach((t) => {
        if (t.clientX < innerWidth * 0.45 && idJoystick === null) { idJoystick = t.identifier; origen = { x: t.clientX, y: t.clientY }; }
      });
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      [...e.changedTouches].forEach((t) => {
        if (t.identifier === idJoystick && origen) {
          const dx = (t.clientX - origen.x) / 60, dy = (t.clientY - origen.y) / 60;
          jug.toque = { x: Math.max(-1, Math.min(1, dx)), z: Math.max(-1, Math.min(1, -dy)) };
        } else if (origen === null || t.identifier !== idJoystick) {
          jug.yaw -= 0.004 * (t.clientX - (t.__lx || t.clientX)); jug.pitch = Math.max(-1.2, Math.min(1.2, jug.pitch - 0.004 * (t.clientY - (t.__ly || t.clientY))));
          t.__lx = t.clientX; t.__ly = t.clientY;
        }
      });
    }, { passive: true });
    canvas.addEventListener('touchend', () => { idJoystick = null; origen = null; jug.toque = null; }, { passive: true });
  }

  /* hook de verificación */
  window.__piloto = {
    listo: false,
    fps: () => S.fps,
    estado: () => ({ cota: +(jug.pos.y - M.ojo).toFixed(2), x: +jug.pos.x.toFixed(1), z: +jug.pos.z.toFixed(1), suelos: S.suelos.length, muros: S.muros.length, objetos: S.escena.children.length, fps: S.fps }),
    irA: (x, y, z, yaw) => { jug.pos.set(x, y + M.ojo, z); jug.suelo = y; if (yaw !== undefined) jug.yaw = yaw; },
    cotaAnden: () => L1ref ? L1ref.yAnden : null,
    paso: (dt) => moverJugador(dt),
    tecla: (code, on) => { jug.teclas[code] = !!on; },
    suelo: (x, y, z) => alturaSuelo(x, y, z),
    vista: (yaw, pitch) => { jug.yaw = yaw; jug.pitch = pitch; },
    bloqueo: (x, y, z, dx, dz) => {
      const dir = new THREE.Vector3(dx, 0, dz).normalize();
      const out = [];
      [0.55, 1.25].forEach((alto) => {
        const r = new THREE.Raycaster(new THREE.Vector3(x, y + alto, z), dir);
        r.far = 0.55;
        r.intersectObjects(S.muros, false).forEach((h) => out.push({ alto, d: +h.distance.toFixed(2), p: h.object.position.toArray().map((v) => +v.toFixed(1)), mat: h.object.material && h.object.material.type }));
      });
      return JSON.stringify(out);
    },
    centro: () => L1ref ? L1ref.c : null,
  };

  arrancar().catch((e) => { console.error(e); aviso('Fallo al montar la estación: ' + e.message); });
})();
