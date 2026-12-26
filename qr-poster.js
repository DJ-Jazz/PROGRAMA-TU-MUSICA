// Póster del QR estilo Canva (1080 × 1350, formato vertical de Instagram).
// Dibuja el QR con puntos redondeados, esquinas suaves y una nota musical al centro, más el título, el texto y el Instagram.
// Necesita la librería qrcodejs (window.QRCode) cargada en la página.

const GOLD = "#ff7ac8", GOLD2 = "#ffc4e8", GOLD3 = "#e0409f", INK = "#ffffff", MUTE = "#e6dcff", BG = "#160a45";

function qrMatrix(text) {
  const tmp = document.createElement("div");
  const q = new window.QRCode(tmp, { text, width: 64, height: 64, correctLevel: window.QRCode.CorrectLevel.H });
  const m = q._oQRCode, n = m.getModuleCount();
  return { n, dark: (r, c) => m.isDark(r, c) };
}
const rr = (x, X, y, w, h, r) => { x.beginPath(); x.roundRect(X, y, w, h, r); };
function goldGrad(x, x0, y0, x1, y1) { const g = x.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, GOLD3); g.addColorStop(.35, GOLD); g.addColorStop(.55, GOLD2); g.addColorStop(.75, GOLD); g.addColorStop(1, GOLD3); return g; }
function fitFont(x, text, weight, size, family, maxW) { let s = size; do { x.font = `${weight} ${s}px ${family}`; s -= 2; } while (x.measureText(text).width > maxW && s > 10); return s + 2; }
// Texto con letras espaciadas (canvas no tiene letter-spacing en todos los navegadores)
function spaced(x, text, cx, y, gap) { const ws = [...text].map(ch => x.measureText(ch).width); const W = ws.reduce((a, b) => a + b, 0) + gap * (ws.length - 1); let px = cx - W / 2; x.textAlign = "left"; [...text].forEach((ch, i) => { x.fillText(ch, px, y); px += ws[i] + gap; }); x.textAlign = "center"; }

function drawQR(x, M, X, Y, S) {
  const { n, dark } = M, cell = S / n, inFinder = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);
  const logo = Math.ceil(n * 0.22) | 1, lo = (n - logo) / 2; // zona libre del centro (corrección H)
  x.fillStyle = BG;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (!dark(r, c) || inFinder(r, c)) continue;
    if (r >= lo - .5 && r < lo + logo && c >= lo - .5 && c < lo + logo) continue;
    // puntos redondeados que se unen con sus vecinos para que se lea bien
    const px = X + c * cell, py = Y + r * cell, rad = cell * .42;
    rr(x, px + cell * .06, py + cell * .06, cell * .88, cell * .88, rad); x.fill();
    if (c + 1 < n && dark(r, c + 1) && !inFinder(r, c + 1)) x.fillRect(px + cell * .5, py + cell * .06, cell, cell * .88);
    if (r + 1 < n && dark(r + 1, c) && !inFinder(r + 1, c)) x.fillRect(px + cell * .06, py + cell * .5, cell * .88, cell);
  }
  // Esquinas (ojos) redondeadas: marco negro y centro dorado oscuro con borde negro
  [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([r, c]) => {
    const px = X + c * cell, py = Y + r * cell;
    x.fillStyle = BG; rr(x, px, py, cell * 7, cell * 7, cell * 1.5); x.fill();
    x.fillStyle = "#fff"; rr(x, px + cell, py + cell, cell * 5, cell * 5, cell * 1.4); x.fill();
    x.fillStyle = BG; rr(x, px + cell * 2, py + cell * 2, cell * 3, cell * 3, cell); x.fill();
  });
  // Nota musical al centro, en un círculo dorado
  const cx = X + S / 2, cy = Y + S / 2, R = cell * logo / 2 * .92;
  x.fillStyle = "#fff"; x.beginPath(); x.arc(cx, cy, R + cell * .6, 0, Math.PI * 2); x.fill();
  x.fillStyle = goldGrad(x, cx - R, cy - R, cx + R, cy + R); x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.fill();
  x.fillStyle = BG; x.font = `800 ${Math.round(R * 1.25)}px Archivo, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("♫", cx, cy + R * .06); x.textBaseline = "alphabetic";
}

function igIcon(x, cx, cy, s) {
  const g = x.createLinearGradient(cx - s / 2, cy + s / 2, cx + s / 2, cy - s / 2);
  g.addColorStop(0, "#feda75"); g.addColorStop(.3, "#fa7e1e"); g.addColorStop(.6, "#d62976"); g.addColorStop(1, "#4f5bd5");
  x.fillStyle = g; rr(x, cx - s / 2, cy - s / 2, s, s, s * .28); x.fill();
  x.strokeStyle = "#fff"; x.lineWidth = s * .09; x.beginPath(); x.arc(cx, cy, s * .22, 0, Math.PI * 2); x.stroke();
  rr(x, cx - s * .33, cy - s * .33, s * .66, s * .66, s * .2); x.stroke();
  x.fillStyle = "#fff"; x.beginPath(); x.arc(cx + s * .19, cy - s * .19, s * .05, 0, Math.PI * 2); x.fill();
}

export async function makeQrPoster({ url, eventName, instagram }) {
  try { await Promise.all(["800 80px Archivo", "600 40px Archivo", "italic 700 60px 'Playfair Display'"].map(f => document.fonts.load(f))); } catch {}
  const W = 1080, H = 1350, c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d");
  x.textAlign = "center";
  // Fondo: azul, violeta y rosado con brillo arriba y abajo
  { const bg = x.createLinearGradient(0, 0, W, H); bg.addColorStop(0, "#1d2fd6"); bg.addColorStop(.38, "#3a17a0"); bg.addColorStop(.66, "#5e1799"); bg.addColorStop(1, "#c41c7e"); x.fillStyle = bg; } x.fillRect(0, 0, W, H);
  let g = x.createRadialGradient(W / 2, 140, 20, W / 2, 140, 700); g.addColorStop(0, "rgba(255,122,200,.22)"); g.addColorStop(1, "rgba(255,122,200,0)"); x.fillStyle = g; x.fillRect(0, 0, W, H);
  g = x.createRadialGradient(W / 2, H + 60, 20, W / 2, H + 60, 620); g.addColorStop(0, "rgba(255,122,200,.18)"); g.addColorStop(1, "rgba(255,122,200,0)"); x.fillStyle = g; x.fillRect(0, 0, W, H);
  // Surcos de vinilo detrás del QR
  x.save(); x.translate(W / 2, 800); x.strokeStyle = "rgba(255,122,200,.07)"; x.lineWidth = 2;
  for (let r = 300; r < 760; r += 16) { x.beginPath(); x.arc(0, 0, r, 0, Math.PI * 2); x.stroke(); } x.restore();
  // Destellos dorados
  let s = 11; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 70; i++) { const px = rnd() * W, py = rnd() * H, sz = 1 + rnd() * 3.2; if (px > 150 && px < 930 && py > 430 && py < 1170) continue; x.fillStyle = `rgba(255,${190 + rnd() * 60 | 0},240,${.25 + rnd() * .55})`; x.beginPath(); x.arc(px, py, sz, 0, Math.PI * 2); x.fill(); }
  [[92, 470, 22], [988, 520, 18], [90, 1080, 18], [990, 1110, 24]].forEach(([px, py, sz]) => { x.fillStyle = "rgba(255,196,232,.75)"; x.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rad = k % 2 ? sz * .22 : sz; x.lineTo(px + Math.cos(a) * rad, py + Math.sin(a) * rad); } x.closePath(); x.fill(); });
  // Marco dorado doble
  x.strokeStyle = goldGrad(x, 0, 0, W, H); x.lineWidth = 4; rr(x, 28, 28, W - 56, H - 56, 34); x.stroke();
  x.globalAlpha = .45; x.lineWidth = 1.5; rr(x, 42, 42, W - 84, H - 84, 26); x.stroke(); x.globalAlpha = 1;

  // Sin Instagram al pie, el contenido baja un poco para quedar centrado
  if (!instagram) x.translate(0, 58);

  // Nombre del evento (igual que antes): nombre en dorado y «Bienvenidos» debajo
  const [ev1, ev2] = String(eventName || "").split(" - ");
  x.fillStyle = GOLD; fitFont(x, ev1, 800, 30, "Archivo, sans-serif", W - 260); spaced(x, (ev1 || "").toUpperCase(), W / 2, 98, 5);
  if (ev2) { x.fillStyle = INK; x.font = "600 24px Archivo, sans-serif"; spaced(x, ev2.toUpperCase(), W / 2, 136, 9); }
  // Título: logo de AVC MUSIC + nombre
  const logo = await new Promise(ok => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = "logo-avc.jpg"; });
  const t1 = "AVC ", t2 = "MUSIC", D = logo ? 140 : 0, sep = logo ? 30 : 0;
  x.font = "800 108px Archivo, sans-serif";
  const a1 = x.measureText(t1).width, a2 = x.measureText(t2).width, lx = W / 2 - (D + sep + a1 + a2) / 2, sx = lx + D + sep, ly = 230;
  if (logo) {
    x.save(); rr(x, lx, ly - D / 2, D, D, 26); x.clip(); x.drawImage(logo, lx, ly - D / 2, D, D); x.restore();
    x.strokeStyle = "#fff"; x.lineWidth = 4; rr(x, lx, ly - D / 2, D, D, 26); x.stroke();
  }
  x.textAlign = "left"; x.shadowColor = "rgba(255,122,200,.35)"; x.shadowBlur = 24;
  x.fillStyle = INK; x.fillText(t1, sx, 268); x.fillStyle = goldGrad(x, sx + a1, 190, sx + a1 + a2, 270); x.fillText(t2, sx + a1, 268);
  x.shadowBlur = 0; x.textAlign = "center";
  // Texto nuevo, en una cinta dorada
  const msg = "Escanea y participa en el sorteo";
  x.font = "italic 700 46px 'Playfair Display', Georgia, serif"; const mw = Math.min(W - 160, x.measureText(msg).width + 90);
  x.fillStyle = "rgba(255,122,200,.12)"; rr(x, W / 2 - mw / 2, 312, mw, 78, 39); x.fill();
  x.strokeStyle = "rgba(255,122,200,.6)"; x.lineWidth = 2; rr(x, W / 2 - mw / 2, 312, mw, 78, 39); x.stroke();
  x.fillStyle = INK; fitFont(x, msg, "italic 700", 46, "'Playfair Display', Georgia, serif", mw - 60); x.fillText(msg, W / 2, 366);

  // Tarjeta blanca del QR con borde dorado y brillo
  const S = 600, cardP = 44, cw = S + cardP * 2, cx0 = W / 2 - cw / 2, cy0 = 438;
  x.shadowColor = "rgba(255,122,200,.55)"; x.shadowBlur = 60; x.fillStyle = "#fff"; rr(x, cx0, cy0, cw, cw, 44); x.fill(); x.shadowBlur = 0;
  x.strokeStyle = goldGrad(x, cx0, cy0, cx0 + cw, cy0 + cw); x.lineWidth = 10; rr(x, cx0 - 9, cy0 - 9, cw + 18, cw + 18, 52); x.stroke();
  drawQR(x, qrMatrix(url), cx0 + cardP, cy0 + cardP, S);
  // Etiqueta «ESCANÉAME» sobre el borde inferior de la tarjeta
  const tagW = 300, ty = cy0 + cw - 4;
  x.fillStyle = goldGrad(x, W / 2 - tagW / 2, ty, W / 2 + tagW / 2, ty + 56); rr(x, W / 2 - tagW / 2, ty - 26, tagW, 56, 28); x.fill();
  x.fillStyle = BG; x.font = "800 26px Archivo, sans-serif"; spaced(x, "ESCANÉAME", W / 2, ty + 11, 6);

  // Instagram al pie (opcional)
  if (!instagram) return c;
  const ig = "@" + String(instagram || "").replace(/^@/, ""), iy = 1236;
  x.font = "800 46px Archivo, sans-serif"; const iw = x.measureText(ig).width, isz = 58, gap = 20, tot = isz + gap + iw, ix = W / 2 - tot / 2;
  igIcon(x, ix + isz / 2, iy - 15, isz); x.textAlign = "left"; x.fillStyle = INK; x.fillText(ig, ix + isz + gap, iy); x.textAlign = "center";
  x.fillStyle = MUTE; x.font = "600 22px Archivo, sans-serif"; spaced(x, "SÍGUEME EN INSTAGRAM", W / 2, iy + 46, 5);
  return c;
}
