// Motor de reels de PROGRAMA TU MUSICA (formato historia 1080x1920, 30 fps), hecho en el propio celular.
// Las plantillas (estilos) están en reel-templates.js. Todo se dibuja en un <canvas>, cuadro por cuadro,
// con los cortes, golpes y textos sincronizados al tempo (BPM) de la plantilla o de la pista de audio.
// Salida: MP4 H.264 con WebCodecs + mp4-muxer (más rápido que tiempo real, sin saltos de cuadros);
// si el navegador no lo permite, se graba en tiempo real con MediaRecorder (MP4 o WebM).
import { TEMPLATES, getTemplate } from "./reel-templates.js?v=39";
export { TEMPLATES };

const W = 1080, H = 1920, FPS = 30;
const MUX_URL = "https://cdn.jsdelivr.net/npm/mp4-muxer@5.1.3/+esm";
const LB = 150; // alto de las franjas de cine (overlay "letterbox")

// ---------- utilidades ----------
const clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const lerp = (a, b, t) => a + (b - a) * t;
const E = {
  out: t => 1 - Math.pow(1 - clamp(t), 3),
  in: t => Math.pow(clamp(t), 3),
  inOut: t => { t = clamp(t); return t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; },
  back: t => { t = clamp(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  expo: t => { t = clamp(t); return t === 1 ? 1 : 1 - Math.pow(2, -10 * t); }
};
function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
const mk = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
const loadImg = src => new Promise((ok, ko) => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => ok(i); i.onerror = ko; i.src = src; });
// Todas las letras de los reels en Times New Roman (se conserva el peso y la cursiva de cada plantilla)
const FAMILY = "'Times New Roman', Times, 'Liberation Serif', Tinos, serif";
// Mensajes de cada foto: letra con serifas más fina (Playfair Display cursiva), más pequeña y abajo para no tapar caras
const CAPFONT = "italic 700 {s}px CAPFAM", CAPFAM = "'Playfair Display', Georgia, 'Times New Roman', serif";
const fnt = (tpl, s) => tpl.includes("CAPFAM") ? tpl.replace("{s}", Math.round(s)).replace("CAPFAM", CAPFAM)
  : tpl.replace("{s}", Math.round(s)).replace(/(\d+px)\s.*$/,"$1 " + FAMILY);
const yieldNow = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });
const DEG = Math.PI / 180;

export function reelSupported() {
  return !!(window.VideoEncoder || (window.MediaRecorder && HTMLCanvasElement.prototype.captureStream));
}

// ---------- fotos: color, versión desenfocada y canales RGB ----------
function prepPhoto(img, g) {
  const s = Math.min(1, 1440 / Math.max(img.width, img.height));
  const w = Math.round(img.width * s), h = Math.round(img.height * s);
  const c = mk(w, h), x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(img, 0, 0, w, h);
  if (g) {
    const con = g.contrast ?? 1, sat = g.sat ?? 1, warm = g.warm ?? 0, lift = g.lift ?? 0;
    const d = x.getImageData(0, 0, w, h), a = d.data;
    for (let i = 0; i < a.length; i += 4) {
      let r = a[i] / 255, gg = a[i + 1] / 255, b = a[i + 2] / 255;
      r = (lift + r * (1 - lift) - .5) * con + .5; gg = (lift + gg * (1 - lift) - .5) * con + .5; b = (lift + b * (1 - lift) - .5) * con + .5;
      const l = .299 * r + .587 * gg + .114 * b;
      r = (l + (r - l) * sat) * (1 + warm); gg = (l + (gg - l) * sat) * (1 + warm * .25); b = (l + (b - l) * sat) * (1 - warm * .8);
      a[i] = r * 255; a[i + 1] = gg * 255; a[i + 2] = b * 255;
    }
    x.putImageData(d, 0, 0);
  }
  const mid = mk(Math.max(16, Math.round(w / 6)), Math.max(16, Math.round(h / 6)));
  mid.getContext("2d").drawImage(c, 0, 0, mid.width, mid.height);
  const sm = mk(Math.max(8, Math.round(w / 28)), Math.max(8, Math.round(h / 28)));
  sm.getContext("2d").drawImage(mid, 0, 0, sm.width, sm.height);
  return { c, w, h, sm, portrait: h / w >= 1.55, ch: null }; // solo las fotos casi 9:16 van a pantalla completa; las demás se ven enteras
}
function channels(P) {
  if (!P.ch) P.ch = [[255, 0, 0], [0, 255, 0], [0, 0, 255]].map(([r, g, b]) => {
    const c = mk(P.w, P.h), x = c.getContext("2d");
    x.drawImage(P.c, 0, 0); x.globalCompositeOperation = "multiply"; x.fillStyle = `rgb(${r},${g},${b})`; x.fillRect(0, 0, P.w, P.h);
    return c;
  });
  return P.ch;
}
// Dibuja src cubriendo la caja (bx,by,bw,bh), con zoom s, desplazamiento y giro alrededor del centro
function drawCover(x, src, sw, sh, bx, by, bw, bh, s = 1, dx = 0, dy = 0, rot = 0) {
  const k = Math.max(bw / sw, bh / sh) * s, dw = sw * k, dh = sh * k;
  x.save(); x.translate(bx + bw / 2 + dx, by + bh / 2 + dy); if (rot) x.rotate(rot);
  x.drawImage(src, -dw / 2, -dh / 2, dw, dh); x.restore();
}
function rrect(x, X, Y, w, h, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + w, Y, X + w, Y + h, r); x.arcTo(X + w, Y + h, X, Y + h, r); x.arcTo(X, Y + h, X, Y, r); x.arcTo(X, Y, X + w, Y, r); x.closePath(); }

// Movimientos de cámara por foto (k = avance 0..1 dentro de la foto)
const MOTION = {
  zoomIn: k => ({ s: 1.04 + .12 * k }),
  zoomOut: k => ({ s: 1.18 - .12 * k }),
  panL: k => ({ s: 1.14, dx: 45 - 90 * k }),
  panR: k => ({ s: 1.14, dx: -45 + 90 * k }),
  panUp: k => ({ s: 1.14, dy: 60 - 120 * k }),
  tilt: k => ({ s: 1.12 + .04 * k, rot: (-1.2 + 2.4 * k) * DEG }),
  punch: k => ({ s: 1.06 + .22 * (1 - E.expo(k * 2.5)) + .04 * k }),
  sway: k => ({ s: 1.02 + .04 * k, rot: Math.sin(k * Math.PI * 2) * 2.2 * DEG }),
  velocity: k => ({ s: 1.04 }) // rampa de velocidad al ritmo: se completa en renderSeg
};

// ---------- textos animados ----------
function fitSize(x, str, font, maxW, size, min = 22) {
  while (size > min) { x.font = fnt(font, size); if (x.measureText(str).width <= maxW) break; size -= 2; }
  return size;
}
function wrapFit(x, str, font, maxW, size, maxLines = 3, min = 40) {
  for (; size >= min; size -= 4) {
    x.font = fnt(font, size);
    const words = str.split(/\s+/), lines = []; let cur = "";
    for (const w of words) { const t = cur ? cur + " " + w : w; if (x.measureText(t).width <= maxW || !cur) cur = t; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur);
    if (lines.length <= maxLines && lines.every(l => x.measureText(l).width <= maxW)) return { size, lines };
  }
  return { size: min, lines: [str] };
}
// o: {font,size,color,t,style,outT,stagger,glow,spacing,stroke,strokeColor,accent,accent2,r}
function animText(x, str, cx, y, o) {
  const t = o.t; if (t < 0) return;
  const outQ = o.outT != null ? clamp((t - o.outT) / .25) : 0; if (outQ >= 1) return;
  const size = o.size, chars = Array.from(str), sp = o.spacing || 0, style = o.style || "rise", st = o.stagger ?? .035;
  x.save();
  x.font = fnt(o.font, size); x.textBaseline = "alphabetic"; x.textAlign = "left";
  const ws = chars.map(c => x.measureText(c).width);
  let gS = 1, gA = 1, gDy = 0, track = 0, jit = 0;
  if (style === "stamp") { const p = clamp(t / .2); gS = 1 + 1.2 * (1 - E.out(p)); gA = clamp(t / .08); }
  if (style === "fadeup") { const p = E.out(t / .9); gA = p; gDy = (1 - p) * 40; gS = 1 + (1 - p) * .06; }
  if (style === "glitch") { jit = t < .5 ? 1 - t / .5 : 0; gA = t < .3 && o.r && o.r() < .3 ? .25 : 1; }
  gA *= 1 - outQ; gDy -= outQ * 30;
  const perChar = style === "rise" || style === "pop" || sp > 0;
  const tw = perChar ? ws.reduce((a, b) => a + b, 0) + (sp + track) * (chars.length - 1) : x.measureText(str).width;
  const x0 = o.align === "left" ? cx : cx - tw / 2;
  if (gS !== 1) { x.translate(cx, y - size * .35); x.scale(gS, gS); x.translate(-cx, -(y - size * .35)); }
  const passes = style === "glitch" && jit > 0
    ? [{ c: o.accent, ox: -18 * jit - 4, comp: "lighter" }, { c: o.accent2, ox: 18 * jit + 4, comp: "lighter" }, { c: o.color, ox: 0 }]
    : [{ c: o.color, ox: 0 }];
  for (const ps of passes) {
    let px = x0 + ps.ox + (jit && o.r ? (o.r() - .5) * 30 * jit : 0);
    x.globalCompositeOperation = ps.comp || "source-over";
    if (o.glow && !ps.comp) { x.shadowColor = o.glow; x.shadowBlur = o.glowBlur || 28; } else x.shadowBlur = 0;
    if (!perChar) {
      if (gA > .002) {
        x.globalAlpha = gA;
        if (o.stroke) { x.lineWidth = o.stroke; x.strokeStyle = o.strokeColor || "#000"; x.lineJoin = "round"; x.strokeText(str, px, y + gDy); }
        x.fillStyle = ps.c; x.fillText(str, px, y + gDy);
      }
      continue;
    }
    for (let i = 0; i < chars.length; i++) {
      let a = gA, dy = gDy, sc = 1;
      if (style === "rise") { const p = E.out((t - i * st) / .45); a *= p; dy += (1 - p) * size * .55; }
      if (style === "pop") { const l2 = t - i * st; sc = l2 <= 0 ? 0 : E.back(l2 / .35); a *= clamp(l2 / .1); }
      if (a > .002 && sc > .001) {
        x.globalAlpha = a;
        const ccx = px + ws[i] / 2, ccy = y - size * .35;
        if (sc !== 1) { x.save(); x.translate(ccx, ccy); x.scale(sc, sc); x.translate(-ccx, -ccy); }
        if (o.stroke) { x.lineWidth = o.stroke; x.strokeStyle = o.strokeColor || "#000"; x.lineJoin = "round"; x.strokeText(chars[i], px, y + dy); }
        x.fillStyle = ps.c; x.fillText(chars[i], px, y + dy);
        if (sc !== 1) x.restore();
      }
      px += ws[i] + sp + track;
    }
  }
  x.restore();
}

// ---------- audio opcional: tempo y fase de los golpes ----------
// iPhone (Safari) solo deja sonar el audio si se activa dentro del mismo toque del usuario.
// unlockAudio() se llama en el toque (antes de cualquier espera) y deja un contexto de audio activo para todo el reel.
let sharedAC = null;
function getAC() {
  if (sharedAC && sharedAC.state !== "closed") return sharedAC;
  const AC = window.AudioContext || window.webkitAudioContext; sharedAC = new AC(); return sharedAC;
}
export function unlockAudio() {
  // iPhone: tipo "reproducción" para que el modo silencio no apague la música del reel
  try { if (navigator.audioSession) navigator.audioSession.type = "playback"; } catch {}
  try {
    const ac = getAC();
    if (ac.state !== "running") ac.resume().catch(() => {});
    const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0);
  } catch {}
}
async function loadAudio(a, total0) {
  const res = await fetch(a.src); if (!res.ok) throw new Error("audio");
  const buf = await res.arrayBuffer();
  const ac = getAC();
  const ab = await new Promise((ok, ko) => { const p = ac.decodeAudioData(buf, ok, ko); if (p && p.catch) p.catch(ko); });
  const sr = ab.sampleRate, L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L;
  const start = Math.max(0, a.start || 0), s0 = Math.floor(start * sr), hop = 512;
  const n = Math.floor(Math.min(L.length - s0, 30 * sr) / hop);
  const env = new Float32Array(n), on = new Float32Array(n);
  let lp = 0; const al = 1 - Math.exp(-2 * Math.PI * 150 / sr);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = 0; j < hop; j++) { const k = s0 + i * hop + j, v = (L[k] + R[k]) * .5; lp += al * (v - lp); acc += lp * lp; }
    env[i] = Math.sqrt(acc / hop); if (i) on[i] = Math.max(0, env[i] - env[i - 1]);
  }
  const fr = sr / hop;
  let bpm = a.bpm || a.near; // near = tempo aproximado: se afina alrededor de ese valor
  if (!bpm) {
    let best = -1;
    for (let b = 80; b <= 160; b += .5) {
      const lag = fr * 60 / b, l0 = Math.floor(lag), f = lag - l0; let sc = 0;
      for (let i = 0; i + l0 + 1 < n; i++) sc += on[i] * (on[i + l0] * (1 - f) + on[i + l0 + 1] * f);
      sc *= Math.exp(-.5 * Math.pow((b - 118) / 40, 2));
      if (sc > best) { best = sc; bpm = b; }
    }
  }
  // Afina tempo y fase juntos: el par que mejor cae sobre los golpes de todo el fragmento
  const comb = (per, p) => { let sc = 0; for (let k = p; k < n - 1; k += per) { const i = Math.floor(k), f = k - i; sc += on[i] * (1 - f) + on[i + 1] * f; } return sc; };
  let ph = 0, bs = -1, bb = bpm;
  const lo = a.bpm ? a.bpm : bpm - 1.5, hi = a.bpm ? a.bpm : bpm + 1.5;
  for (let b2 = lo; b2 <= hi + 1e-9; b2 += .05) {
    const per = fr * 60 / b2;
    for (let p = 0; p < per; p += .25) { const sc = comb(per, p); if (sc > bs) { bs = sc; ph = p; bb = b2; } }
  }
  bpm = Math.round(bb * 100) / 100;
  return { ab, sr, bpm, first: start + ph / fr };
}
function slicePCM(au, total) {
  const { ab, sr, first } = au, n = Math.round(total * sr), s0 = Math.round(first * sr);
  const L0 = ab.getChannelData(0), R0 = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L0;
  const L = new Float32Array(n), R = new Float32Array(n), fi = .03 * sr, fo = 1.2 * sr;
  for (let i = 0; i < n; i++) {
    const g = Math.min(1, i / fi, (n - i) / fo);
    L[i] = (L0[s0 + i] || 0) * g; R[i] = (R0[s0 + i] || 0) * g;
  }
  return { L, R, sr, n };
}

// ---------- construcción del reel ----------
async function fontsReady() {
  try {
    await Promise.all(["800 80px Archivo", "600 40px Archivo", "italic 700 80px 'Playfair Display'"].map(f => document.fonts.load(f)));
  } catch {}
}

export async function buildReel(srcs, opts = {}) {
  const tpl = getTemplate(opts.template);
  const C = tpl.colors, A = tpl.accents || {}, T = tpl.text;
  await fontsReady();
  const imgs = await Promise.all(srcs.map(loadImg));
  const P = imgs.map(i => prepPhoto(i, tpl.grade));
  const title = opts.title || "", subtitle = opts.subtitle || "", reelNo = opts.reelNo || 1;
  const handle = opts.handle || "", dj = opts.dj || "";
  const CAPS = Array.isArray(opts.captions) && opts.captions.length ? opts.captions : T.caps; // mensaje del reel (config.js) o frases de la plantilla
  const showReelNo = !!opts.showReelNo, brand = opts.brand || ""; // apagados: el usuario no quiere "REEL #N" ni la marca en el video
  const [tMain, ...tRest] = title.split(" - "); const tSub = tRest.join(" - ");
  const seed = (opts.seed ?? reelNo * 7777) + tpl.id.length * 131;
  const R0 = rng(seed);

  let audio = null, bpm = tpl.bpm, audioErr = "";
  if (opts.audio && opts.audio.src) {
    for (let k = 0; k < 2 && !audio; k++) { try { audio = await loadAudio(opts.audio); bpm = audio.bpm; } catch (e) { audio = null; audioErr = "no cargó la canción (" + ((e && (e.message || e.name)) || "error") + ")"; } } // un reintento si falla la descarga
  }
  const SPB = 60 / bpm;

  // Línea de tiempo en tiempos (beats): portada, fotos, cierre
  const segs = []; let b = tpl.introBeats;
  segs.push({ kind: "intro", img: 0, b0: 0, b1: b, motion: "zoomIn" });
  P.forEach((_, i) => { const L = tpl.pattern[i % tpl.pattern.length]; segs.push({ kind: "photo", img: i, i, b0: b, b1: b + L, motion: tpl.motions[i % tpl.motions.length] }); b += L; });
  // Cierre con texto solo si se pide (opts.outro). Si no, la última foto se alarga y el video termina con un fundido.
  const outroLines = Array.isArray(opts.outro) && opts.outro.length ? opts.outro : null;
  if (outroLines) { segs.push({ kind: "outro", img: P.length - 1, b0: b, b1: b + tpl.outroBeats, motion: "zoomIn" }); b += tpl.outroBeats; }
  else { const ext = Math.max(2, Math.round(tpl.outroBeats / 2)); segs[segs.length - 1].b1 += ext; b += ext; }
  segs.forEach((s, j) => {
    s.t0 = s.b0 * SPB; s.t1 = s.b1 * SPB;
    s.trans = j ? tpl.transitions[(j - 1) % tpl.transitions.length] : null;
    s.d = { dir: R0() < .5 ? 1 : -1, axis: R0() < .7 ? "x" : "y" };
  });
  const total = b * SPB, TD = Math.min(tpl.transBeats * SPB, 1.5), FADE = Math.min(1, SPB * 2);
  const hudEnd = outroLines ? segs[segs.length - 1].t0 : total - FADE;

  // Lienzos
  const cv = mk(W, H), ctx = cv.getContext("2d");
  const LA = mk(W, H), LB2 = mk(W, H), la = LA.getContext("2d"), lb = LB2.getContext("2d");
  const MID = mk(270, 480), SM = mk(68, 120), mx = MID.getContext("2d"), sx = SM.getContext("2d");
  for (const c of [ctx, la, lb, mx, sx]) { c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high"; }
  const ZB = mk(540, 960), zbx = ZB.getContext("2d"); // copia reducida para el desenfoque de zoom
  const PX = mk(540, 960), pxx = PX.getContext("2d"); // para la transición "pixel"
  const blurOf = src => { mx.drawImage(src, 0, 0, 270, 480); sx.drawImage(MID, 0, 0, 68, 120); return SM; };

  // Precalculados: viñeta, grano, partículas
  const vig = mk(W, H); { const v = vig.getContext("2d"), g = v.createRadialGradient(W / 2, H / 2, H * .3, W / 2, H / 2, H * .78); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.6)"); v.fillStyle = g; v.fillRect(0, 0, W, H); }
  const grain = mk(256, 256); { const g = grain.getContext("2d"), d = g.createImageData(256, 256); for (let i = 0; i < d.data.length; i += 4) { const v = 128 + (R0() - .5) * 150; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }
  const grainPat = ctx.createPattern(grain, "repeat");
  const sparks = Array.from({ length: 70 }, () => ({ x: R0() * W, y: R0() * H, v: 40 + R0() * 90, r: 2 + R0() * 5, p: R0() * 6 }));
  const confCols = [C.accent, C.accent2, "#ffffff", "#ff3d7f", "#ffd400"];
  const confetti = Array.from({ length: 90 }, () => ({ x: R0() * W, y: R0() * H, v: 120 + R0() * 220, w: 12 + R0() * 12, h: 20 + R0() * 16, rs: 2 + R0() * 6, ph: R0() * 6, c: confCols[Math.floor(R0() * confCols.length)] }));
  const bokeh = Array.from({ length: 16 }, () => ({ x: R0() * W, y: R0() * H, r: 50 + R0() * 120, v: 18 + R0() * 40, a: .06 + R0() * .14, c: R0() < .5 ? C.accent : "#ffffff", ph: R0() * 6 }));
  const eqSeed = Array.from({ length: 32 }, () => R0());

  // ----- capas de foto -----
  function drawFull(x, s, Pp, m, rgbA, lt) {
    const dim = s.kind === "intro" ? .5 : s.kind === "outro" ? .3 + .35 * E.out(lt / .8) : 0;
    const blurA = s.kind === "intro" ? 1 : s.kind === "outro" ? .9 * E.out(lt / 1.2) : 0;
    if (!Pp.portrait || blurA > 0) {
      drawCover(x, Pp.sm, Pp.sm.width, Pp.sm.height, 0, 0, W, H, 1.15 * m.s, 0, 0, 0);
      if (!Pp.portrait) { x.fillStyle = "rgba(0,0,0,.3)"; x.fillRect(0, 0, W, H); }
    }
    if (blurA < 1) {
      x.save(); x.globalAlpha = 1 - blurA;
      if (Pp.portrait) {
        const zs = 1 + Math.min(.14, (m.s - 1) * .5); // zoom suave: las caras no se salen del cuadro
        const paint = (src, ox) => drawCover(x, src, Pp.w, Pp.h, 0, 0, W, H, zs, m.dx + ox, m.dy, m.rot);
        if (rgbA > 1) { const ch = channels(Pp); x.fillStyle = "#000"; x.fillRect(0, 0, W, H); x.globalCompositeOperation = "lighter"; paint(ch[0], -rgbA); paint(ch[1], 0); paint(ch[2], rgbA); }
        else paint(Pp.c, 0);
      } else {
        const fit = Math.min(W * .92 / Pp.w, H * .7 / Pp.h), bw = Pp.w * fit, bh = Pp.h * fit, cs = 1 + Math.min(.06, (m.s - 1) * .35); // foto entera, sin recorte
        x.translate(W / 2 + m.dx * .5, H * .45 + m.dy * .5); x.rotate(m.rot || 0); x.scale(cs, cs);
        x.shadowColor = "rgba(0,0,0,.55)"; x.shadowBlur = 50; x.shadowOffsetY = 20;
        rrect(x, -bw / 2, -bh / 2, bw, bh, 26); x.fillStyle = "#000"; x.fill(); x.shadowColor = "transparent";
        x.save(); rrect(x, -bw / 2, -bh / 2, bw, bh, 26); x.clip();
        const paint = (src, ox) => drawCover(x, src, Pp.w, Pp.h, -bw / 2, -bh / 2, bw, bh, 1, ox, 0, 0);
        if (rgbA > 1) { const ch = channels(Pp); x.globalCompositeOperation = "lighter"; paint(ch[0], -rgbA); paint(ch[1], 0); paint(ch[2], rgbA); }
        else paint(Pp.c, 0);
        x.restore();
        if (tpl.id === "gala") { x.lineWidth = 4; x.strokeStyle = C.accent; rrect(x, -bw / 2, -bh / 2, bw, bh, 26); x.stroke(); }
      }
      x.restore();
    }
    if (dim) { x.fillStyle = `rgba(0,0,0,${dim})`; x.fillRect(0, 0, W, H); }
    if (s.kind === "photo") { // sombra inferior para que el texto se lea
      const g = x.createLinearGradient(0, H * .55, 0, H); g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0,.6)");
      x.fillStyle = g; x.fillRect(0, H * .55, W, H * .45);
    }
  }
  function drawSunburst(x, t) {
    const g = x.createLinearGradient(0, 0, W * .3, H); g.addColorStop(0, C.bg); g.addColorStop(1, C.bg2); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.save(); x.translate(W / 2, H * .46); x.rotate(t * .12); x.fillStyle = "rgba(255,255,255,.1)";
    for (let i = 0; i < 18; i++) { const a = i * Math.PI / 9; x.beginPath(); x.moveTo(0, 0); x.arc(0, 0, 2300, a, a + Math.PI / 18); x.closePath(); x.fill(); }
    x.restore();
  }
  function drawPolaroid(x, s, Pp, m, lt, k, t) {
    drawSunburst(x, t);
    if (s.kind !== "photo") return;
    const cw = 880, pad = 34, iw = cw - pad * 2, ih = Math.round(iw * clamp(Pp.h / Pp.w, .7, 1.25)), chh = ih + pad + 200; // ventana con la forma de la foto: casi sin recorte
    const tilt = (s.i % 2 ? 1 : -1) * 2.5 * DEG, cs = 1 + (m.s - 1) * .5;
    x.save(); x.translate(W / 2 + m.dx, H * .47 + m.dy); x.rotate(tilt + (m.rot || 0)); x.scale(cs, cs);
    x.shadowColor = "rgba(60,20,0,.45)"; x.shadowBlur = 50; x.shadowOffsetY = 24;
    x.fillStyle = "#fffdf7"; rrect(x, -cw / 2, -chh / 2, cw, chh, 12); x.fill(); x.shadowColor = "transparent";
    x.save(); x.beginPath(); x.rect(-iw / 2, -chh / 2 + pad, iw, ih); x.clip();
    drawCover(x, Pp.c, Pp.w, Pp.h, -iw / 2, -chh / 2 + pad, iw, ih, 1 + .03 * clamp(k));
    x.restore();
    x.save(); x.translate(0, -chh / 2 + 4); x.rotate(-3 * DEG); x.fillStyle = "rgba(0,194,168,.75)"; x.fillRect(-90, -24, 180, 48); x.restore(); // cinta
    const cap = CAPS[s.i % CAPS.length];
    if (cap) {
      const { size: sz, lines } = wrapFit(x, cap, CAPFONT, iw - 40, T.size, 2, 34);
      const cy = -chh / 2 + pad + ih + 100 - (lines.length - 1) * sz * .42; // el texto queda en el borde blanco, sin tapar la foto
      lines.forEach((ln, li) => animText(x, ln, 0, cy + li * sz * 1.08, { font: CAPFONT, size: sz, color: C.ink, style: "pop", t: lt - .15 - li * .12, outT: (s.t1 - s.t0) - .2 - li * .12, stagger: .025 }));
    }
    x.restore();
  }

  // ----- textos de portada, frases y cierre -----
  const col = n => C[n] || n;
  function drawIntro(x, lt) {
    const onBg = tpl.layout === "polaroid";
    const st = T.intro, maxW = W - 160;
    let y = H * (showReelNo || dj || handle ? .27 : .33);
    if (subtitle) animText(x, subtitle.toUpperCase(), W / 2, y, { font: "700 {s}px Archivo", size: 34, color: onBg ? C.text : C.accent, spacing: 6, style: "rise", t: lt - .1, stagger: .012 });
    const { size, lines } = wrapFit(x, tpl.id === "recuerdos" ? tMain.toLowerCase().replace(/(^|\s)\S/g, c => c.toUpperCase()) : tMain.toUpperCase(), tpl.fonts.title, maxW, tpl.id === "club" ? 120 : 104, 4, 52);
    y += 70 + size;
    lines.forEach((ln, i) => animText(x, ln, W / 2, y + i * size * 1.08, {
      font: tpl.fonts.title, size, color: C.text, style: st, t: lt - .3 - i * .16, stagger: .02, r: Rf,
      accent: C.accent, accent2: C.accent2, glow: onBg ? "rgba(90,20,0,.6)" : tpl.id === "club" ? "rgba(0,229,255,.55)" : "rgba(0,0,0,.5)"
    }));
    y += (lines.length - 1) * size * 1.08 + 40;
    if (tSub) { y += 100; const ss = fitSize(x, tSub, tpl.fonts.script, maxW, 96); animText(x, tSub, W / 2, y, { font: tpl.fonts.script, size: ss, color: onBg ? "#fff" : C.accent, style: "fadeup", t: lt - .9, glow: onBg ? "rgba(90,20,0,.6)" : "rgba(0,0,0,.4)" }); }
    // chip "REEL #N" en el tiempo 2 (solo si se pide)
    const tc = lt - 2 * SPB;
    if (showReelNo && tc > 0) {
      const p = E.back(tc / .4), txt = `REEL #${reelNo}`; x.save(); x.font = fnt("800 {s}px Archivo", 44);
      const w = x.measureText(txt).width + 70, cy = H * .72;
      x.translate(W / 2, cy); x.scale(p, p); x.globalAlpha = clamp(tc / .15);
      x.fillStyle = onBg ? "#fff" : C.accent; rrect(x, -w / 2, -42, w, 84, 42); x.fill();
      x.fillStyle = onBg ? C.bg : "#111"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(txt, 0, 3); x.restore();
    }
    if (dj) animText(x, dj, W / 2, H * .82, { font: tpl.fonts.script, size: 64, color: C.text, style: "fadeup", t: lt - 3 * SPB });
    if (handle) animText(x, handle, W / 2, H * .82 + 64, { font: "600 {s}px Archivo", size: 34, color: onBg ? C.text : C.soft, style: "fadeup", t: lt - 3 * SPB - .2 });
  }
  // Texto "kinetic" (tipo CapCut): cada palabra entra de golpe en un pulso y la palabra que suena va resaltada
  function drawKinetic(x, cap, lt, dur, font, y0) {
    if (lt < 0) return;
    const str = T.upper ? cap.toUpperCase() : cap;
    const { size, lines } = wrapFit(x, str, font, W - 140, T.size, 2, 40);
    x.save(); x.font = fnt(font, size); x.textBaseline = "alphabetic"; x.textAlign = "left"; x.lineJoin = "round";
    const sp = x.measureText(" ").width, words = [];
    lines.forEach((ln, li) => {
      const ws = ln.split(" "), widths = ws.map(w => x.measureText(w).width);
      let px = W / 2 - (widths.reduce((a, b) => a + b, 0) + sp * (ws.length - 1)) / 2;
      ws.forEach((w, wi) => { words.push({ w, x: px, wd: widths[wi], li }); px += widths[wi] + sp; });
    });
    const n = words.length, step = Math.min(SPB, Math.max(.12, (dur - .35) / n));
    const top = y0 - (lines.length - 1) * size * .55, outQ = clamp((lt - (dur - .16)) / .16);
    const curI = Math.min(n - 1, Math.floor(lt / step));
    words.forEach((o, i) => {
      const wt = lt - i * step; if (wt < 0) return;
      const sc = 1 + .55 * (1 - E.out(wt / .16)), y = top + o.li * size * 1.06, cx = o.x + o.wd / 2, cy = y - size * .35;
      x.save(); x.globalAlpha = clamp(wt / .05) * (1 - outQ);
      x.translate(cx, cy - outQ * 40); x.scale(sc, sc); x.translate(-cx, -cy);
      if (T.stroke) { x.lineWidth = T.stroke; x.strokeStyle = T.strokeColor || "#000"; x.strokeText(o.w, o.x, y); }
      x.shadowColor = T.glow || "transparent"; x.shadowBlur = 24;
      x.fillStyle = i === curI ? C.accent : col(T.color); x.fillText(o.w, o.x, y);
      x.restore();
    });
    x.restore();
  }
  function drawCaption(x, s, lt) {
    const cap = CAPS[s.i % CAPS.length]; if (!cap) return;
    const dur = s.t1 - s.t0, font = CAPFONT, maxW = W - 140, y0 = H * (T.y || .86);
    // franja oscura suave abajo para que el mensaje se lea sin tapar la foto
    if (lt >= 0 && lt < dur) { const a = clamp(lt / .3) * clamp((dur - lt) / .3), g = x.createLinearGradient(0, H * .7, 0, H);
      g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(0,0,0," + (.6 * a).toFixed(3) + ")"); x.fillStyle = g; x.fillRect(0, H * .7, W, H * .3); }
    if (T.style === "kinetic") return drawKinetic(x, cap, lt, dur, font, y0);
    const base = { font, color: col(T.color), style: T.style, glow: T.glow, r: Rf, accent: C.accent, accent2: C.accent2, stroke: T.stroke, strokeColor: T.strokeColor };
    if (T.byBeat) {
      const { size: sz, lines } = wrapFit(x, T.upper ? cap.toUpperCase() : cap, font, maxW, T.size, 2, 40);
      const top = y0 - (lines.length - 1) * sz * .55;
      lines.forEach((w, i) => { const st = i * SPB * Math.min(1, dur / SPB / lines.length); animText(x, w, W / 2, top + i * sz * 1.05, { ...base, size: sz, t: lt - st, outT: dur - .12 - st }); });
    } else {
      const { size: sz, lines } = wrapFit(x, cap, font, maxW, T.size, 2, 40);
      const top = y0 - (lines.length - 1) * sz * 1.08;
      lines.forEach((ln, li) => animText(x, ln, W / 2, top + li * sz * 1.08, { ...base, size: sz, t: lt - .12 - li * .15, outT: dur - .25 }));
    }
  }
  function drawOutro(x, lt) {
    const onBg = tpl.layout === "polaroid", lines = outroLines || [];
    const font = tpl.id === "club" ? tpl.fonts.title : tpl.fonts.script;
    const sz = Math.min(...lines.map(l => fitSize(x, l, font, W - 160, 140)));
    lines.forEach((l, i) => animText(x, tpl.id === "club" ? l.toUpperCase() : l, W / 2, H * (handle ? .33 : brand ? .4 : .45) + i * sz * 1.1, {
      font, size: sz, color: C.text, style: T.intro === "glitch" ? "stamp" : T.intro, t: lt - .15 - i * .2, r: Rf,
      glow: onBg ? "rgba(90,20,0,.6)" : tpl.id === "club" ? "rgba(255,43,214,.6)" : "rgba(0,0,0,.5)"
    }));
    const t2 = lt - 2 * SPB;
    if (handle) {
      animText(x, "Sigue a", W / 2, H * .55, { font: "600 {s}px Archivo", size: 42, color: onBg ? C.text : C.soft, style: "fadeup", t: t2 });
      const beatEnv = Math.exp(-((lt / SPB) % 1) * SPB * 7), hs = fitSize(x, handle, "800 {s}px Archivo", W - 160, 78);
      x.save(); const pul = t2 > .5 ? 1 + .05 * beatEnv : 1; x.translate(W / 2, H * .62); x.scale(pul, pul); x.translate(-W / 2, -H * .62);
      animText(x, handle, W / 2, H * .62, { font: "800 {s}px Archivo", size: hs, color: onBg ? "#fff" : C.accent, style: "pop", t: t2 - .2, stagger: .02, glow: onBg ? "rgba(90,20,0,.6)" : undefined });
      x.restore();
    }
    const t3 = lt - (handle ? 4 : 2) * SPB, by = handle ? H * .74 : H * .6;
    if (brand) animText(x, brand, W / 2, by, { font: "800 {s}px Archivo", size: 40, color: onBg ? C.text : C.accent, spacing: 6, style: "rise", t: t3, stagger: .015 });
    if (dj) animText(x, dj, W / 2, by + 70, { font: "600 {s}px Archivo", size: 36, color: onBg ? C.text : C.soft, style: "fadeup", t: t3 - .3 });
  }

  // ----- un segmento completo (foto + movimiento + golpes + textos) -----
  let Rf = R0;
  function renderSeg(x, s, t) {
    const lt = t - s.t0, dur = s.t1 - s.t0, k = clamp(lt / dur, -.3, 1.3), Pp = P[s.img];
    const m = { s: 1, dx: 0, dy: 0, rot: 0, ...MOTION[s.motion](k) };
    let rgbA = 0, zb = 0;
    if (s.kind === "photo" && lt >= 0 && lt < dur) {
      const lbt = lt / SPB, tb = (lbt - Math.floor(lbt)) * SPB, env = Math.exp(-tb * 9);
      if (A.punch) m.s *= 1 + A.punch * env;
      if (A.shake) { m.dx += (Rf() - .5) * 2 * A.shake * env; m.dy += (Rf() - .5) * 2 * A.shake * env; }
      if (A.rgb) rgbA = A.rgb * env;
      if (A.jump) m.dy -= A.jump * Math.sin(Math.PI * clamp(tb / (SPB * .45)));
      if (s.motion === "velocity") { // acelera de golpe en cada pulso y frena (rampa de velocidad)
        const fb = lbt - Math.floor(lbt); m.s = 1.04 + .05 * (Math.floor(lbt) + E.expo(fb * 1.7)); zb = Math.max(zb, .045 * Math.exp(-tb * 10));
      }
      if (A.zoomBlur) zb = Math.max(zb, A.zoomBlur * env);
    }
    x.save();
    x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
    if (tpl.layout === "polaroid") drawPolaroid(x, s, Pp, m, lt, k, t); else drawFull(x, s, Pp, m, rgbA, lt);
    if (zb > .006) { // desenfoque de zoom (ecos de la propia imagen hacia afuera)
      zbx.drawImage(x.canvas, 0, 0, ZB.width, ZB.height); // copia fija: los ecos no se acumulan
      x.save(); for (let i = 1; i <= 3; i++) { const sc = 1 + zb * i; x.globalAlpha = .2 / i; x.drawImage(ZB, W / 2 - W * sc / 2, H / 2 - H * sc / 2, W * sc, H * sc); } x.restore();
    }
    if (s.kind === "intro") drawIntro(x, lt);
    else if (s.kind === "outro") drawOutro(x, lt);
    else if (tpl.layout !== "polaroid") drawCaption(x, s, lt);
    x.restore();
  }

  // ----- transiciones (componen dos capas ya dibujadas) -----
  const scaled = (x, L, s, rot = 0, a = 1) => { x.save(); x.globalAlpha = a; x.translate(W / 2, H / 2); if (rot) x.rotate(rot); x.scale(s, s); x.drawImage(L, -W / 2, -H / 2); x.restore(); };
  const TR = {
    fade: (x, a, b, p) => { x.drawImage(a, 0, 0); x.globalAlpha = E.inOut(p); x.drawImage(b, 0, 0); x.globalAlpha = 1; },
    whip: (x, a, b, p, d) => {
      const e = E.inOut(p), ax = d.axis === "x", size = ax ? W : H, off = e * size, bl = Math.sin(Math.PI * p) * 260, N = 7;
      const draw = (L, base) => { for (let i = 0; i < N; i++) { x.globalAlpha = 1 / (i + 1); const o = (base + (i / (N - 1) - .5) * bl) * d.dir; x.drawImage(L, ax ? o : 0, ax ? 0 : o); } x.globalAlpha = 1; };
      draw(a, -off); draw(b, size - off);
    },
    zoom: (x, a, b, p) => {
      const N = 5;
      if (p < .5) { const q = E.in(p * 2); for (let i = 0; i < N; i++) scaled(x, a, 1 + q * 1.3 + i * q * .09, 0, 1 / (i + 1)); }
      else { const q = 1 - E.out((p - .5) * 2); for (let i = 0; i < N; i++) scaled(x, b, 1 + q * 1.3 + i * q * .09, 0, 1 / (i + 1)); }
      const f = Math.pow(1 - Math.abs(p - .5) * 2, 2) * .45; if (f > .01) { x.fillStyle = `rgba(255,255,255,${f})`; x.fillRect(0, 0, W, H); }
    },
    spin: (x, a, b, p, d) => {
      const N = 5;
      if (p < .5) { const q = E.in(p * 2); for (let i = 0; i < N; i++) scaled(x, a, 1 + q * .7, d.dir * (q * .6 + i * q * .05), 1 / (i + 1)); }
      else { const q = 1 - E.out((p - .5) * 2); for (let i = 0; i < N; i++) scaled(x, b, 1 + q * .7, -d.dir * (q * .6 + i * q * .05), 1 / (i + 1)); }
    },
    iris: (x, a, b, p) => {
      x.drawImage(a, 0, 0); const r = E.inOut(p) * Math.hypot(W, H) / 2 * 1.03;
      if (r > 1) { x.save(); x.beginPath(); x.arc(W / 2, H / 2, r, 0, Math.PI * 2); x.clip(); x.drawImage(b, 0, 0); x.restore(); }
      x.save(); x.strokeStyle = C.accent; x.lineWidth = 14 * (1 - p) + 3; x.globalAlpha = 1 - p * .6; x.shadowColor = C.accent; x.shadowBlur = 30;
      x.beginPath(); x.arc(W / 2, H / 2, Math.max(1, r), 0, Math.PI * 2); x.stroke(); x.restore();
    },
    bars: (x, a, b, p) => {
      x.drawImage(a, 0, 0); const n = 6, bw = W / n;
      for (let j = 0; j < n; j++) {
        const pj = E.inOut((p - j * .06) / (1 - .06 * (n - 1))); if (pj <= 0) continue;
        const h = H * pj, y = j % 2 ? 0 : H - h;
        x.save(); x.beginPath(); x.rect(j * bw, y, bw + 1, h); x.clip(); x.drawImage(b, 0, 0); x.restore();
        if (pj < 1) { x.fillStyle = C.accent; x.fillRect(j * bw, j % 2 ? h - 6 : H - h, bw + 1, 6); }
      }
    },
    leak: (x, a, b, p) => {
      TR.fade(x, a, b, p);
      const cx = lerp(-250, W + 250, p), g = x.createRadialGradient(cx, H * .42, 0, cx, H * .42, 1150);
      g.addColorStop(0, C.accent); g.addColorStop(.35, "rgba(255,140,40,.55)"); g.addColorStop(1, "rgba(255,140,40,0)");
      x.save(); x.globalCompositeOperation = "screen"; x.globalAlpha = Math.sin(Math.PI * p) * .85; x.fillStyle = g; x.fillRect(0, 0, W, H); x.restore();
    },
    glitch: (x, a, b, p) => {
      const base = p < .5 ? a : b, s = 1 - Math.abs(p - .5) * 2; x.drawImage(base, 0, 0);
      for (let i = 0; i < 12; i++) { const y = Rf() * H, h = 16 + Rf() * 170, dx = (Rf() - .5) * 260 * s; x.drawImage(base, 0, y, W, h, dx, y, W, h); }
      x.save(); x.globalCompositeOperation = "screen";
      for (let i = 0; i < 5; i++) { x.globalAlpha = .35 * s; x.fillStyle = i % 2 ? C.accent : C.accent2; x.fillRect(0, Rf() * H, W, 6 + Rf() * 40); }
      x.restore();
      if (s > .7) { x.fillStyle = `rgba(255,255,255,${(s - .7) * 1.2})`; x.fillRect(0, 0, W, H); }
    },
    slideUp: (x, a, b, p) => {
      const e = E.inOut(p); x.drawImage(a, 0, -e * H * .3); x.fillStyle = `rgba(0,0,0,${.5 * e})`; x.fillRect(0, 0, W, H);
      const y = H * (1 - E.back(p)); x.save(); x.shadowColor = "rgba(0,0,0,.5)"; x.shadowBlur = 60; x.drawImage(b, 0, y); x.restore();
    },
    slideL: (x, a, b, p, d) => {
      const e = E.inOut(p); x.drawImage(a, -e * W * .3 * d.dir, 0); x.fillStyle = `rgba(0,0,0,${.5 * e})`; x.fillRect(0, 0, W, H);
      const xx = W * (1 - E.back(p)) * d.dir; x.save(); x.translate(W / 2 + xx, H / 2); x.rotate((1 - E.out(p)) * 6 * DEG * d.dir); x.shadowColor = "rgba(0,0,0,.5)"; x.shadowBlur = 60; x.drawImage(b, -W / 2, -H / 2); x.restore();
    },
    pop: (x, a, b, p, d) => {
      x.drawImage(a, 0, 0); x.fillStyle = `rgba(0,0,0,${.35 * clamp(p * 2)})`; x.fillRect(0, 0, W, H);
      if (p > 0) scaled(x, b, Math.max(.001, E.back(p)), (1 - E.out(p)) * -14 * DEG * d.dir, clamp(p * 4));
    },
    // cubo 3D: la foto gira como la cara de un cubo
    cube: (x, a, b, p, d) => {
      const e = E.inOut(p), S = 1 - .14 * Math.sin(Math.PI * p), wa = W * (1 - e), wb = W - wa, L = d.dir > 0;
      x.fillStyle = "#000"; x.fillRect(0, 0, W, H);
      x.save(); x.translate(W / 2, H / 2); x.scale(S, S); x.translate(-W / 2, -H / 2);
      const ax = L ? 0 : wb, bx = L ? wa : 0;
      if (wa > 1) { x.drawImage(a, ax, 0, wa, H); x.fillStyle = `rgba(0,0,0,${.65 * e})`; x.fillRect(ax, 0, wa, H); }
      if (wb > 1) { x.drawImage(b, bx, 0, wb, H); x.fillStyle = `rgba(0,0,0,${.65 * (1 - e)})`; x.fillRect(bx, 0, wb, H); }
      x.restore();
    },
    // corte en diagonal con una línea de luz
    slash: (x, a, b, p, d) => {
      const e = E.inOut(p), ang = 20 * DEG * d.dir, big = Math.hypot(W, H), edge = lerp(-big / 2, big / 2, e);
      x.drawImage(a, -e * 90 * d.dir, 0);
      x.save(); x.translate(W / 2, H / 2); x.rotate(ang); x.beginPath(); x.rect(-big, -big, big + edge, 2 * big); x.clip(); x.rotate(-ang);
      const s2 = 1.15 - .15 * e; x.scale(s2, s2); x.drawImage(b, -W / 2, -H / 2); x.restore();
      x.save(); x.translate(W / 2, H / 2); x.rotate(ang); x.globalAlpha = Math.sin(Math.PI * p); x.fillStyle = "#fff"; x.shadowColor = C.accent; x.shadowBlur = 50; x.fillRect(edge - 7, -big, 14, 2 * big); x.restore();
    },
    // la foto se parte en dos (arriba y abajo) y deja ver la siguiente
    split: (x, a, b, p) => {
      const e = E.in(clamp(p * 1.15)); scaled(x, b, 1.3 - .3 * E.out(p));
      x.drawImage(a, 0, 0, W, H / 2, 0, -e * H / 2, W, H / 2); x.drawImage(a, 0, H / 2, W, H / 2, 0, H / 2 + e * H / 2, W, H / 2);
      if (e > 0 && e < 1) { x.fillStyle = C.accent; x.fillRect(0, H / 2 - e * H / 2 - 5, W, 5); x.fillRect(0, H / 2 + e * H / 2, W, 5); }
    },
    // destello blanco con empujón de zoom
    flash: (x, a, b, p) => {
      const q = 1 - Math.abs(2 * p - 1); scaled(x, p < .5 ? a : b, 1 + .1 * q);
      x.fillStyle = `rgba(255,255,255,${Math.pow(q, 1.4)})`; x.fillRect(0, 0, W, H);
    },
    // ===== Transiciones estilo CapCut (v39): rápidas, con desenfoque de movimiento, destellos y sacudidas =====
    // Zoom con giro: la foto se lanza hacia la cámara, destello, y la nueva aterriza con rebote
    zoomIn: (x, a, b, p, d) => {
      const N = 6;
      if (p < .5) { const q = E.in(p * 2); for (let i = 0; i < N; i++) scaled(x, a, 1 + q * 1.9 + i * q * .13, d.dir * q * .09, 1 / (i + 1)); }
      else { const r = (p - .5) * 2, q = 1 - E.out(r); for (let i = 0; i < N; i++) scaled(x, b, 1 + q * 1.4 + i * q * .1 - .04 * Math.sin(Math.PI * r), -d.dir * q * .09, 1 / (i + 1)); }
      const f = Math.pow(1 - Math.abs(p - .5) * 2, 3) * .75; if (f > .01) { x.fillStyle = `rgba(255,255,255,${f})`; x.fillRect(0, 0, W, H); }
    },
    // Empuje con desenfoque: las dos fotos se deslizan juntas a toda velocidad (aceleración exponencial)
    pushBlur: (x, a, b, p, d) => {
      const e = p < .5 ? Math.pow(2, 20 * p - 10) / 2 : (2 - Math.pow(2, -20 * p + 10)) / 2;
      const ax = d.axis === "x", size = ax ? W : H, off = e * size, bl = Math.sin(Math.PI * p) * size * .22, N = 8;
      const draw = (L, base) => { for (let i = 0; i < N; i++) { x.globalAlpha = 1 / (i + 1); const o = (base + (i / (N - 1) - .5) * bl) * d.dir; x.drawImage(L, ax ? o : 0, ax ? 0 : o); } x.globalAlpha = 1; };
      draw(a, -off); draw(b, size - off);
      const g = Math.sin(Math.PI * p); if (g > .3) { x.save(); x.globalCompositeOperation = "lighter"; x.globalAlpha = .12 * g; x.drawImage(b, 24 * g, 0); x.drawImage(b, -24 * g, 0); x.restore(); }
    },
    // Volteo 3D: la foto gira como una tarjeta y por detrás aparece la siguiente
    flip3d: (x, a, b, p, d) => {
      const e = E.inOut(p), ang = e * Math.PI, c = Math.cos(ang), L = c > 0 ? a : b, sx = Math.max(.002, Math.abs(c)), S = 1 - .2 * Math.sin(Math.PI * p);
      x.drawImage(blurOf(c > 0 ? a : b), 0, 0, W, H); x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(0, 0, W, H);
      x.save(); x.translate(W / 2, H / 2); x.scale(S, S); x.transform(sx, .16 * Math.sin(ang) * d.dir * (c > 0 ? 1 : -1), 0, 1, 0, 0);
      x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 60; x.drawImage(L, -W / 2, -H / 2); x.shadowColor = "transparent";
      x.fillStyle = `rgba(0,0,0,${(.6 * (1 - sx)).toFixed(3)})`; x.fillRect(-W / 2, -H / 2, W, H); x.restore();
    },
    // Sacudida: corte seco en el golpe con temblor de cámara, doble imagen y destello
    shakeCut: (x, a, b, p) => {
      const L = p < .5 ? a : b, q = p < .5 ? E.in(p * 2) : 1 - E.out((p - .5) * 2), amp = 80 * q;
      x.save(); x.translate(W / 2 + (Rf() - .5) * 2 * amp, H / 2 + (Rf() - .5) * 2 * amp); x.rotate((Rf() - .5) * .08 * q); const sc = 1 + .14 * q; x.scale(sc, sc);
      x.drawImage(L, -W / 2, -H / 2);
      if (q > .05) { x.globalCompositeOperation = "lighter"; x.globalAlpha = .2 * q; x.drawImage(L, -W / 2 + 34 * q, -H / 2); x.drawImage(L, -W / 2 - 34 * q, -H / 2 + 10 * q); }
      x.restore();
      const f = Math.pow(1 - Math.abs(p - .5) * 2, 6) * .85; if (f > .01) { x.fillStyle = `rgba(255,255,255,${f})`; x.fillRect(0, 0, W, H); }
    },
    // Quemado de película: una luz naranja y blanca "quema" la foto y deja ver la siguiente
    filmBurn: (x, a, b, p, d) => {
      x.drawImage(a, 0, 0); const m = clamp((p - .35) / .3); if (m > 0) { x.globalAlpha = m * m * (3 - 2 * m); x.drawImage(b, 0, 0); x.globalAlpha = 1; }
      const q = Math.sin(Math.PI * p); if (q < .01) return;
      x.save(); x.globalCompositeOperation = "screen";
      for (let i = 0; i < 2; i++) {
        const cx = d.dir > 0 ? lerp(-200, W + 200, p * (i ? .8 : 1)) : lerp(W + 200, -200, p * (i ? .8 : 1)), cy = H * (i ? .25 : .7) - p * H * .15, r = 500 + 1500 * q;
        const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        g.addColorStop(0, `rgba(255,250,225,${q})`); g.addColorStop(.25, `rgba(255,175,60,${.9 * q})`); g.addColorStop(.6, `rgba(210,50,10,${.5 * q})`); g.addColorStop(1, "rgba(120,0,0,0)");
        x.fillStyle = g; x.fillRect(0, 0, W, H);
      }
      x.restore();
      const w = Math.pow(q, 3) * .55; if (w > .01) { x.fillStyle = `rgba(255,244,220,${w})`; x.fillRect(0, 0, W, H); }
    },
    // Barrido de luz: una franja brillante en diagonal cruza la pantalla y cambia la foto a su paso
    lightSweep: (x, a, b, p, d) => {
      const e = E.inOut(p), big = Math.hypot(W, H), ang = -28 * DEG * d.dir, edge = lerp(-big / 2 - 300, big / 2 + 300, e);
      x.drawImage(a, 0, 0);
      x.save(); x.translate(W / 2, H / 2); x.rotate(ang); x.beginPath(); x.rect(-big, -big, big + edge, 2 * big); x.clip(); x.rotate(-ang); x.drawImage(b, -W / 2, -H / 2); x.restore();
      x.save(); x.translate(W / 2, H / 2); x.rotate(ang); x.globalCompositeOperation = "screen";
      const g = x.createLinearGradient(edge - 320, 0, edge + 120, 0); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(.75, C.accent); g.addColorStop(.92, "rgba(255,255,255,.95)"); g.addColorStop(1, "rgba(255,255,255,0)");
      x.globalAlpha = Math.sin(Math.PI * p); x.fillStyle = g; x.fillRect(edge - 320, -big, 440, 2 * big); x.restore();
    },
    // Estrella: la nueva foto se abre desde el centro con forma de estrella dorada que gira
    starWipe: (x, a, b, p) => {
      x.drawImage(a, 0, 0); const r = E.in(p) * 2700, rot = p * 1.4;
      const star = () => { x.beginPath(); for (let i = 0; i < 10; i++) { const rr = i % 2 ? r * .45 : r, an = rot + i * Math.PI / 5 - Math.PI / 2; x.lineTo(W / 2 + rr * Math.cos(an), H / 2 + rr * Math.sin(an)); } x.closePath(); };
      if (r > 2) { x.save(); star(); x.clip(); x.drawImage(b, 0, 0); x.restore();
        x.save(); star(); x.strokeStyle = C.accent; x.lineWidth = 12; x.shadowColor = C.accent; x.shadowBlur = 40; x.globalAlpha = 1 - p * .5; x.stroke(); x.restore(); }
    },
    // Pixelado: la foto se deshace en cuadritos y se rearma ya cambiada
    pixel: (x, a, b, p) => {
      const q = 1 - Math.abs(p - .5) * 2, L = p < .5 ? a : b, bs = 2 + Math.round(Math.pow(q, 1.4) * 70);
      if (q < .04) { x.drawImage(L, 0, 0); return; }
      const w = Math.max(1, Math.round(W / bs)), h = Math.max(1, Math.round(H / bs));
      pxx.imageSmoothingEnabled = true; pxx.clearRect(0, 0, w, h); pxx.drawImage(L, 0, 0, w, h);
      x.save(); x.imageSmoothingEnabled = false; x.drawImage(PX, 0, 0, w, h, 0, 0, W, H); x.restore();
      const f = Math.pow(q, 8) * .5; if (f > .01) { x.fillStyle = `rgba(255,255,255,${f})`; x.fillRect(0, 0, W, H); }
    },
    // Giro con desenfoque: gira y se aleja con estela, la nueva entra girando al revés
    spinBlur: (x, a, b, p, d) => {
      const N = 7;
      if (p < .5) { const q = E.in(p * 2); for (let i = 0; i < N; i++) scaled(x, a, 1 + q * .9, d.dir * (q * 1.1 + i * q * .07), 1 / (i + 1)); }
      else { const q = 1 - E.out((p - .5) * 2); for (let i = 0; i < N; i++) scaled(x, b, 1 + q * .9, -d.dir * (q * 1.1 + i * q * .07), 1 / (i + 1)); }
      const f = Math.pow(1 - Math.abs(p - .5) * 2, 4) * .5; if (f > .01) { x.fillStyle = `rgba(255,255,255,${f})`; x.fillRect(0, 0, W, H); }
    },
    // Elástico: la foto sale estirándose de lado y la nueva entra con rebote
    stretch: (x, a, b, p, d) => {
      x.drawImage(blurOf(p < .5 ? a : b), 0, 0, W, H);
      if (p < .5) { const q = E.in(p * 2); for (let i = 0; i < 4; i++) { x.save(); x.globalAlpha = 1 / (i + 1); x.translate(W / 2 - d.dir * (q * W * 1.1 + i * q * 40), H / 2); x.scale(1 + .7 * q, 1 - .2 * q); x.drawImage(a, -W / 2, -H / 2); x.restore(); } }
      else { const r = (p - .5) * 2, q = 1 - E.back(r); for (let i = 0; i < 4; i++) { x.save(); x.globalAlpha = 1 / (i + 1); x.translate(W / 2 + d.dir * (q * W * 1.1 + i * q * 40), H / 2); const sq = .12 * Math.sin(Math.PI * r); x.scale(1 + .5 * Math.max(0, q) - sq, 1 - .15 * Math.max(0, q) + sq); x.drawImage(b, -W / 2, -H / 2); x.restore(); } }
    },
    blur: (x, a, b, p) => {
      TR.fade(x, a, b, p); const k = Math.sin(Math.PI * p);
      if (k > .02) { const s = blurOf(cv); x.save(); x.globalAlpha = Math.min(1, k * 1.15); x.drawImage(s, 0, 0, W, H); x.restore(); }
    }
  };

  // ----- capas encima de todo -----
  function overlays(x, t, cur) {
    const ov = tpl.overlays || [];
    for (const o of ov) {
      if (o === "vignette") x.drawImage(vig, 0, 0);
      else if (o === "grain") { x.save(); x.globalAlpha = .07; x.globalCompositeOperation = "overlay"; x.translate(-Rf() * 256, -Rf() * 256); x.fillStyle = grainPat; x.fillRect(0, 0, W + 256, H + 256); x.restore(); }
      else if (o === "sparks") { for (const s of sparks) { const yy = (s.y + s.v * t) % H, a = .3 + .35 * Math.sin(t * 3 + s.p); x.fillStyle = `rgba(255,214,80,${a})`; x.beginPath(); x.arc(s.x, yy, s.r, 0, Math.PI * 2); x.fill(); } }
      else if (o === "leaks") {
        x.save(); x.globalCompositeOperation = "screen"; x.globalAlpha = .22;
        for (let i = 0; i < 2; i++) { const cx = W * (.5 + .55 * Math.sin(t * .35 + i * 2.4)), cy = H * (.3 + .4 * Math.cos(t * .27 + i * 1.7)), g = x.createRadialGradient(cx, cy, 0, cx, cy, 900); g.addColorStop(0, i ? "#ff8a3c" : C.accent); g.addColorStop(1, "rgba(0,0,0,0)"); x.fillStyle = g; x.fillRect(0, 0, W, H); }
        x.restore();
      }
      else if (o === "bokeh") {
        x.save(); x.globalCompositeOperation = "lighter";
        for (const k of bokeh) { const y = ((k.y - k.v * t) % (H + 300) + H + 300) % (H + 300) - 150, xx = k.x + Math.sin(t * .5 + k.ph) * 40, g = x.createRadialGradient(xx, y, 0, xx, y, k.r); g.addColorStop(0, k.c); g.addColorStop(1, "rgba(0,0,0,0)"); x.globalAlpha = k.a; x.fillStyle = g; x.beginPath(); x.arc(xx, y, k.r, 0, Math.PI * 2); x.fill(); }
        x.restore();
      }
      else if (o === "confetti") {
        for (const c of confetti) { const y = (c.y + c.v * t) % (H + 80) - 40, xx = c.x + Math.sin(t * 1.5 + c.ph) * 30; x.save(); x.translate(xx, y); x.rotate(t * c.rs * .4 + c.ph); x.scale(Math.cos(t * c.rs + c.ph), 1); x.fillStyle = c.c; x.fillRect(-c.w / 2, -c.h / 2, c.w, c.h); x.restore(); }
      }
      else if (o === "eq" && cur.kind === "photo") {
        const lbt = t / SPB, env = Math.exp(-(lbt - Math.floor(lbt)) * SPB * 6), n = 32, gw = W * .62, bw = gw / n, x0 = (W - gw) / 2, base = H - 140;
        const g = x.createLinearGradient(0, base - 90, 0, base); g.addColorStop(0, C.accent2); g.addColorStop(1, C.accent); x.fillStyle = g; x.globalAlpha = .85;
        for (let i = 0; i < n; i++) { const v = .5 + .5 * Math.sin(t * (3 + eqSeed[i] * 5) + i), h = 8 + (.25 + .75 * v) * (.35 + .65 * env) * 90 * (.5 + eqSeed[i] * .5); x.fillRect(x0 + i * bw + 2, base - h, bw - 4, h); }
        x.globalAlpha = 1;
      }
    }
  }
  function hud(x, t, cur) {
    if (cur.kind !== "photo") return;
    const a = clamp((t - segs[1].t0) / .5) * (1 - clamp((t - (hudEnd - .3)) / .3));
    if (a <= 0) return;
    const onBg = tpl.layout === "polaroid", lbox = (tpl.overlays || []).includes("letterbox");
    x.save(); x.globalAlpha = a; x.textAlign = "center"; x.textBaseline = "middle";
    const top = lbox ? LB / 2 : tpl.id === "gala" ? 112 : 96, ev = tMain.toUpperCase();
    const s1 = fitSize(x, ev, "800 {s}px Archivo", W - 220, 28, 18); x.font = fnt("800 {s}px Archivo", s1);
    x.fillStyle = onBg ? "#fff" : C.accent; x.fillText(ev, W / 2, top);
    x.font = fnt("600 {s}px Archivo", 28); x.fillStyle = onBg ? "#fff" : C.soft;
    const bot = lbox ? H - LB / 2 : tpl.id === "gala" ? H - 100 : H - 80;
    if (handle || dj) x.fillText(`${handle}${handle && dj ? "  ·  " : ""}${dj}`, W / 2, bot);
    x.restore();
  }
  function goldFrame(x, t) {
    const p = E.inOut(t / 1.6), m = 44, per = 2 * (W - 2 * m) + 2 * (H - 2 * m);
    x.save(); x.strokeStyle = C.accent; x.lineWidth = 4; x.globalAlpha = .9; x.setLineDash([per * p, per]); x.strokeRect(m, m, W - 2 * m, H - 2 * m); x.setLineDash([]);
    x.lineWidth = 1.5; x.globalAlpha = .5 * p; x.strokeRect(m + 14, m + 14, W - 2 * m - 28, H - 2 * m - 28); x.restore();
  }

  // ----- un cuadro completo -----
  function frame(t, fi = 0) {
    Rf = rng(seed + fi * 7919 + 1);
    let j = segs.findIndex(s => t < s.t1); if (j < 0) j = segs.length - 1;
    const cur = segs[j];
    let a = null, b2 = null, p = 0, trn = null;
    if (j > 0 && t - cur.t0 < TD / 2) { a = segs[j - 1]; b2 = cur; p = (t - cur.t0 + TD / 2) / TD; trn = cur; }
    else if (j < segs.length - 1 && cur.t1 - t < TD / 2) { a = cur; b2 = segs[j + 1]; p = (t - cur.t1 + TD / 2) / TD; trn = b2; }
    // libera los canales RGB de las fotos que ya no están en pantalla (memoria del celular)
    const keep = a ? [a.img, b2.img] : [cur.img];
    P.forEach((q, i) => { if (q.ch && !keep.includes(i)) { q.ch.forEach(c => { c.width = c.height = 0; }); q.ch = null; } });
    ctx.save(); ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    if (a) { renderSeg(la, a, t); renderSeg(lb, b2, t); ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H); (TR[trn.trans] || TR.fade)(ctx, LA, LB2, clamp(p), trn.d); }
    else renderSeg(ctx, cur, t);
    ctx.restore();
    // destello en el corte
    if (A.flashOnCut && j > 0 && cur.kind === "photo") { const e = Math.exp(-(t - cur.t0) * 9) * A.flashOnCut; if (e > .01 && t >= cur.t0) { ctx.fillStyle = `rgba(255,255,255,${e})`; ctx.fillRect(0, 0, W, H); } }
    overlays(ctx, t, cur);
    if ((tpl.overlays || []).includes("letterbox")) { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, LB); ctx.fillRect(0, H - LB, W, LB); }
    hud(ctx, t, cur);
    if ((tpl.overlays || []).includes("goldFrame")) goldFrame(ctx, t);
    if (!outroLines) { const f = E.inOut((t - (total - FADE)) / FADE); if (f > 0) { ctx.fillStyle = `rgba(0,0,0,${f})`; ctx.fillRect(0, 0, W, H); } }
  }

  return { canvas: cv, total, frame, segs, bpm, audio, audioErr, tpl };
}

// ---------- codificación ----------
async function pickAvc() {
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42e028", "avc1.640032"]) {
    try { const r = await VideoEncoder.isConfigSupported({ codec, width: W, height: H, bitrate: 8_000_000, framerate: FPS }); if (r.supported) return codec; } catch {}
  }
  return null;
}
async function encodeWebCodecs(R, onProgress) {
  if (!window.VideoEncoder || !window.VideoFrame) throw new Error("nowc");
  const codec = await pickAvc(); if (!codec) throw new Error("noavc");
  let pcm = null, aac = false;
  if (R.audio) {
    pcm = slicePCM(R.audio, R.total);
    const okAac = async sr => { try { return !!(window.AudioEncoder && (await AudioEncoder.isConfigSupported({ codec: "mp4a.40.2", sampleRate: sr, numberOfChannels: 2, bitrate: 192000 })).supported); } catch { return false; } };
    aac = await okAac(pcm.sr);
    if (!aac && pcm.sr !== 48000 && await okAac(48000)) { pcm = resamplePCM(pcm, 48000); aac = true; } // algunos equipos solo codifican AAC a 48 kHz
    if (!aac) throw new Error("noaac");
  }
  const { Muxer, ArrayBufferTarget } = await import(MUX_URL);
  const muxer = new Muxer({
    target: new ArrayBufferTarget(), fastStart: "in-memory", firstTimestampBehavior: "offset",
    video: { codec: "avc", width: W, height: H, frameRate: FPS },
    ...(pcm ? { audio: { codec: "aac", numberOfChannels: 2, sampleRate: pcm.sr } } : {})
  });
  let err = null;
  if (pcm) {
    let nAud = 0;
    // Si el equipo no entrega la "ficha" del AAC (AudioSpecificConfig), la armamos: sin ella el MP4 queda con audio que no suena
    const FI = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000].indexOf(pcm.sr);
    const asc = new Uint8Array([(2 << 3) | (FI >> 1), ((FI & 1) << 7) | (2 << 3)]);
    const ae = new AudioEncoder({ output: (c, m) => {
      if (!nAud && FI >= 0 && !(m && m.decoderConfig && m.decoderConfig.description))
        m = { ...(m || {}), decoderConfig: { codec: "mp4a.40.2", sampleRate: pcm.sr, numberOfChannels: 2, description: asc } };
      nAud++; muxer.addAudioChunk(c, m);
    }, error: e => err = e });
    ae.configure({ codec: "mp4a.40.2", sampleRate: pcm.sr, numberOfChannels: 2, bitrate: 192000, aac: { format: "aac" } });
    const F = 4096;
    for (let i = 0; i < pcm.n; i += F) {
      const n = Math.min(F, pcm.n - i), data = new Float32Array(n * 2);
      data.set(pcm.L.subarray(i, i + n), 0); data.set(pcm.R.subarray(i, i + n), n);
      const ad = new AudioData({ format: "f32-planar", sampleRate: pcm.sr, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round(i / pcm.sr * 1e6), data });
      ae.encode(ad); ad.close();
    }
    await ae.flush(); ae.close();
    if (err || !nAud) throw err || new Error("noaudio"); // sin audio codificado: se graba por el otro camino, con música
  }
  const ve = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => err = e });
  ve.configure({ codec, width: W, height: H, bitrate: 8_000_000, framerate: FPS, latencyMode: "quality" });
  const N = Math.round(R.total * FPS);
  for (let i = 0; i < N; i++) {
    if (err) throw err;
    R.frame(i / FPS, i);
    const f = new VideoFrame(R.canvas, { timestamp: Math.round(i * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
    ve.encode(f, { keyFrame: i % (FPS * 2) === 0 }); f.close();
    while (ve.encodeQueueSize > 3) await new Promise(r => setTimeout(r, 2));
    if (i % 4 === 0) { onProgress && onProgress(i / N); await yieldNow(); }
  }
  await ve.flush(); ve.close(); if (err) throw err;
  muxer.finalize();
  return { blob: new Blob([muxer.target.buffer], { type: "video/mp4" }), ext: "mp4" };
}
function resamplePCM(p, sr) {
  const n = Math.round(p.n * sr / p.sr), L = new Float32Array(n), R = new Float32Array(n), k = p.sr / sr;
  for (let i = 0; i < n; i++) { const x = i * k, j = Math.floor(x), f = x - j; L[i] = (p.L[j] || 0) * (1 - f) + (p.L[j + 1] || 0) * f; R[i] = (p.R[j] || 0) * (1 - f) + (p.R[j + 1] || 0) * f; }
  return { L, R, sr, n };
}
function pickType(withAudio) {
  // Con música solo sirven formatos que lleven audio (un "codecs=avc1" sin mp4a deja el video mudo)
  const types = withAudio
    ? ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    : ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  return types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
}
async function encodeRealtime(R, onProgress) {
  R.frame(0, 0);
  const type = pickType(!!R.audio), stream = R.canvas.captureStream(FPS);
  let ac = null, srcNode = null;
  if (R.audio) {
    ac = getAC(); try { await ac.resume(); } catch {} // ya desbloqueado en el toque (unlockAudio)
    R.acState = ac.state;
    const pcm = slicePCM(R.audio, R.total), buf = ac.createBuffer(2, pcm.n, pcm.sr);
    buf.getChannelData(0).set(pcm.L); buf.getChannelData(1).set(pcm.R);
    srcNode = ac.createBufferSource(); srcNode.buffer = buf; const dst = ac.createMediaStreamDestination(); srcNode.connect(dst);
    dst.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
  }
  const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 8_000_000 } : { videoBitsPerSecond: 8_000_000 });
  const chunks = []; rec.ondataavailable = e => e.data && e.data.size && chunks.push(e.data);
  const done = new Promise(ok => rec.onstop = ok);
  rec.start(250); if (srcNode) srcNode.start();
  const t0 = performance.now();
  await new Promise(resolve => {
    const id = setInterval(() => {
      const t = (performance.now() - t0) / 1000;
      if (t >= R.total) { clearInterval(id); R.frame(R.total - .001, Math.round(R.total * FPS)); resolve(); return; }
      R.frame(t, Math.round(t * FPS)); onProgress && onProgress(t / R.total);
    }, 1000 / FPS);
  });
  rec.stop(); await done;
  stream.getTracks().forEach(t => t.stop()); if (srcNode) try { srcNode.disconnect(); } catch {} // el contexto queda abierto para el próximo reel
  const mime = (rec.mimeType || type || "video/webm").split(";")[0];
  R.recType = type || rec.mimeType || "?"; R.audioTracks = stream.getAudioTracks().length;
  return { blob: new Blob(chunks, { type: mime }), ext: mime.includes("mp4") ? "mp4" : "webm" };
}

// API principal. opts: {template, title, subtitle, reelNo, captions:[...], outro:[líneas de cierre, opcional], handle, dj, audio:{src,start,bpm}, onProgress}
export async function makeReel(srcs, opts = {}) {
  if (!reelSupported()) throw new Error("unsupported");
  const R = await buildReel(srcs, opts);
  // info: diagnóstico que se muestra al invitado (si el reel lleva música y por qué camino se grabó)
  const info = { music: !!R.audio, why: R.audioErr || (opts.audio ? "" : "este estilo no tiene canción") };
  const canB = !!(window.MediaRecorder && HTMLCanvasElement.prototype.captureStream);
  let outA = null;
  try {
    outA = await encodeWebCodecs(R, opts.onProgress); info.path = "A";
    if (!R.audio) return { ...outA, info };
    // Autoprueba: el celular "escucha" el video terminado. Si la música no suena, se graba por el otro camino.
    const lv = await audioLevel(outA.blob); info.chkA = lv;
    if (+lv > 0.005 || !canB) return { ...outA, info }; // "?" = el iPhone no pudo leer ese audio: también se rehace
    info.fallback = lv === "?" ? "A ilegible" : "A mudo";
  } catch (e) {
    if (!canB) throw e;
    info.fallback = (e && (e.message || e.name)) || "error";
  }
  opts.onProgress && opts.onProgress(0);
  const out = await encodeRealtime(R, opts.onProgress);
  info.path = "B"; info.ac = R.acState || ""; info.rec = R.recType; info.tracks = R.audioTracks;
  if (R.audio) {
    const lv = await audioLevel(out.blob); info.chkB = lv;
    if (R.acState && R.acState !== "running") { info.music = false; info.why = "el iPhone bloqueó el audio (" + R.acState + ")"; }
    else if (!R.audioTracks) { info.music = false; info.why = "la grabación no tomó el audio"; }
    else if (lv !== "?" && +lv <= 0.005) { info.music = false; info.why = "el audio quedó en silencio"; }
  }
  return { ...out, info };
}
// Nivel de sonido de un video ya grabado (RMS de la pista de audio). "?" si el equipo no puede analizarlo.
async function audioLevel(blob) {
  try {
    const buf = await blob.arrayBuffer(), ac = getAC();
    const ab = await Promise.race([
      new Promise((ok, ko) => { const p = ac.decodeAudioData(buf, ok, ko); if (p && p.catch) p.catch(ko); }),
      new Promise((_, ko) => setTimeout(() => ko(new Error("tiempo")), 20000))
    ]);
    const d = ab.getChannelData(0); let s = 0, n = 0;
    for (let i = 0; i < d.length; i += 11) { s += d[i] * d[i]; n++; }
    return n ? Math.sqrt(s / n).toFixed(3) : "0";
  } catch { return "?"; }
}

// Miniatura de una plantilla (para el selector): un cuadro de la primera foto, como imagen JPEG
export async function previewReel(srcs, opts = {}, w = 216) {
  const R = await buildReel(srcs.slice(0, 1), { ...opts, audio: null }); // la miniatura no necesita la música
  const s = R.segs[1]; R.frame(s.t0 + (s.t1 - s.t0) * .55, 7);
  const c = mk(w, Math.round(w * H / W)); const x = c.getContext("2d"); x.imageSmoothingQuality = "high";
  x.drawImage(R.canvas, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", .82);
}
