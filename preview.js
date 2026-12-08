// Preescucha de 30 s de una canción pedida, antes de mandarla al Jam de Spotify.
// Usa los fragmentos públicos de iTunes y, si no hay, los de Deezer (Spotify ya no los da a apps nuevas).
import { COUNTRY } from "./config.js?v=25";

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

// Un solo reproductor para todo el panel: tocar otra canción detiene la anterior
const audio = new Audio(); audio.preload = "none";
let cur = null; // { btn, label }
function reset() { if (cur) { cur.btn.textContent = cur.label; cur.btn.classList.remove("playing"); cur.btn.disabled = false; } cur = null; }
audio.addEventListener("ended", reset);
audio.addEventListener("timeupdate", () => { if (cur && audio.duration) cur.btn.textContent = `⏸ ${Math.max(0, Math.ceil(audio.duration - audio.currentTime))} s`; });

export async function togglePreview(btn, title, artist, onInfo, key = title + "|" + artist) {
  if (cur && (cur.btn === btn || cur.key === key)) { audio.pause(); reset(); return; }
  audio.pause(); reset();
  cur = { btn, key, label: btn.textContent }; btn.disabled = true; btn.textContent = "Buscando…";
  const p = await findPreview(title, artist);
  if (!cur || cur.key !== key) return; // el DJ tocó otra mientras buscaba
  btn = cur.btn; btn.disabled = false; // puede ser un botón nuevo si la lista se redibujó
  if (!p) {
    const label = cur.label; cur = null; btn.textContent = "Sin muestra";
    onInfo && onInfo(`No hay muestra de «${title}». Búscala con «Copiar».`, false);
    setTimeout(() => { if (btn.textContent === "Sin muestra") btn.textContent = label; }, 2500);
    return;
  }
  audio.src = p.url;
  try { await audio.play(); if (cur && cur.key === key) { cur.btn.classList.add("playing"); cur.btn.textContent = "⏸ 30 s"; } onInfo && onInfo(`▶ Muestra de 30 s: ${p.title} – ${p.artist}`, true); }
  catch { reset(); onInfo && onInfo("El navegador no dejó reproducir la muestra. Toca de nuevo.", false); }
}
// Si la lista se redibuja mientras suena, el botón nuevo toma el estado "sonando"
export function adoptPreview(key, btn) {
  if (!cur || cur.key !== key) return;
  cur.btn = btn;
  if (!audio.paused) { btn.classList.add("playing"); btn.textContent = "⏸"; } else { btn.disabled = true; btn.textContent = "Buscando…"; }
}
export function stopPreview() { audio.pause(); reset(); }
