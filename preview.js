// Preescucha de 30 s de una canción pedida, antes de mandarla al Jam de Spotify.
// Usa los fragmentos públicos de iTunes y, si no hay, los de Deezer (Spotify ya no los da a apps nuevas).
import { COUNTRY } from "./config.js?v=31";

function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = "pvcb" + Date.now() + Math.floor(Math.random() * 1000);
    const s = document.createElement("script");
    const t = setTimeout(() => { done(); reject(new Error("timeout")); }, 8000);
    function done() { clearTimeout(t); delete window[cb]; s.remove(); }
    window[cb] = d => { done(); resolve(d || {}); };
    s.onerror = () => { done(); reject(new Error("net")); };
    s.src = url + "&callback=" + cb;
    document.head.appendChild(s);
  });
}
const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
// Elige el resultado cuyo título y artista más se parecen al pedido
function best(list, title, artist) {
  const T = norm(title), Ar = norm(artist).split(" ")[0] || "";
  let top = null, sc = -1;
  for (const x of list) {
    if (!x.url) continue;
    const t = norm(x.title), a = norm(x.artist);
    const s = (t === T ? 3 : t.includes(T) || T.includes(t) ? 2 : 0) + (Ar && a.includes(Ar) ? 2 : 0);
    if (s > sc) { sc = s; top = x; }
  }
  return top;
}
async function fromItunes(title, artist) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(title + " " + artist)}&media=music&entity=song&country=${COUNTRY}&limit=10`;
  let d;
  try { const r = await fetch(url); if (!r.ok) throw 0; d = await r.json(); } catch { d = await jsonp(url); }
  return best((d.results || []).map(x => ({ url: x.previewUrl, title: x.trackName, artist: x.artistName })), title, artist);
}
async function fromDeezer(title, artist) {
  const d = await jsonp(`https://api.deezer.com/search?q=${encodeURIComponent(title + " " + artist)}&limit=10&output=jsonp`);
  return best((d.data || []).map(x => ({ url: x.preview, title: x.title, artist: x.artist && x.artist.name })), title, artist);
}

const cache = new Map();
export async function findPreview(title, artist) {
  const k = title + "|" + artist;
  if (cache.has(k)) return cache.get(k);
  let p = null;
  try { p = await fromItunes(title, artist); } catch {}
  if (!p) { try { p = await fromDeezer(title, artist); } catch {} }
  cache.set(k, p);
  return p; // { url, title, artist } o null
}

// Búsqueda anticipada: al mostrar la lista se buscan las muestras de a una (sin saturar iTunes),
// así al tocar «Escuchar» suena al instante y el navegador no la bloquea.
const warmQ = [], warmSet = new Set(); let warming = false;
export function warmPreview(title, artist) {
  const k = title + "|" + artist; if (cache.has(k) || warmSet.has(k)) return;
  warmSet.add(k); warmQ.push([title, artist]); if (!warming) runWarm();
}
async function runWarm() {
  warming = true;
  while (warmQ.length) { const [t, a] = warmQ.shift(); try { await findPreview(t, a); } catch {} await new Promise(r => setTimeout(r, 400)); }
  warming = false;
}

// Un solo reproductor para todo el panel: tocar otra canción detiene la anterior
const audio = new Audio(); audio.preload = "auto";
// Medio segundo de silencio: se reproduce en el mismo toque para que el navegador "desbloquee" el audio
const SILENT = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
let cur = null; // { btn, key, label }
function reset() { if (cur) { cur.btn.textContent = cur.label; cur.btn.classList.remove("playing"); cur.btn.disabled = false; } cur = null; }
audio.addEventListener("ended", () => { if (audio.src !== SILENT) reset(); });
audio.addEventListener("timeupdate", () => { if (cur && audio.src !== SILENT && audio.duration) cur.btn.textContent = `⏸ ${Math.max(0, Math.ceil(audio.duration - audio.currentTime))} s`; });

async function playUrl(url) { audio.src = url; await audio.play(); }

export async function togglePreview(btn, title, artist, onInfo, key = title + "|" + artist) {
  if (cur && (cur.btn === btn || cur.key === key)) { audio.pause(); reset(); return; }
  audio.pause(); reset();
  cur = { btn, key, label: btn.textContent };
  const k = title + "|" + artist;
  let p, pending;
  if (cache.has(k)) { p = cache.get(k); if (p) pending = playUrl(p.url); } // ya la teníamos: suena dentro del mismo toque
  else { audio.src = SILENT; audio.play().catch(() => {}); btn.disabled = true; btn.textContent = "Buscando…"; p = await findPreview(title, artist); }
  if (!cur || cur.key !== key) return; // el DJ tocó otra mientras buscaba
  btn = cur.btn; btn.disabled = false; // puede ser un botón nuevo si la lista se redibujó
  if (!p) {
    const label = cur.label; cur = null; btn.textContent = "Sin muestra";
    onInfo && onInfo(`No hay muestra de «${title}». Búscala con «Copiar».`, false);
    setTimeout(() => { if (btn.textContent === "Sin muestra") btn.textContent = label; }, 2500);
    return;
  }
  try { await (pending || playUrl(p.url)); }
  catch (e) {
    if (!cur || cur.key !== key) return;
    // Si el archivo de iTunes no se pudo abrir, probar con la muestra de Deezer
    let ok = false;
    if (e && e.name !== "NotAllowedError") { try { const d = await fromDeezer(title, artist); if (d && d.url !== p.url) { await playUrl(d.url); p = d; ok = true; } } catch {} }
    if (!ok) {
      reset();
      onInfo && onInfo(e && e.name === "NotAllowedError"
        ? "Tu navegador bloqueó el sonido. Toca «▶ Escuchar» otra vez (ya quedó lista para sonar al instante)."
        : `No se pudo reproducir la muestra (${(e && e.name) || "error"}). Prueba con «Copiar» y búscala en Spotify.`, false);
      return;
    }
  }
  if (cur && cur.key === key) { cur.btn.classList.add("playing"); cur.btn.textContent = "⏸ 30 s"; }
  onInfo && onInfo(`▶ Muestra de 30 s: ${p.title} – ${p.artist}`, true);
}
// Si la lista se redibuja mientras suena, el botón nuevo toma el estado "sonando"
export function adoptPreview(key, btn) {
  if (!cur || cur.key !== key) return;
  cur.btn = btn;
  if (!audio.paused && audio.src !== SILENT) { btn.classList.add("playing"); btn.textContent = "⏸"; } else { btn.disabled = true; btn.textContent = "Buscando…"; }
}
export function stopPreview() { audio.pause(); reset(); }
