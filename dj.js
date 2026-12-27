import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, query, orderBy, onSnapshot, doc, updateDoc, setDoc, writeBatch, getDocs, getDoc, serverTimestamp, arrayUnion, arrayRemove } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, EVENT_NAME, REEL_SIZE, PLAYLIST_ORDERS, PLAYLIST_MOVES, QR_URL } from "./config.js?v=58";
import { spEnabled, spConnected, spConnect, spDisconnect, spHandleRedirect, spQueue, spCanCovers, spSetCovers, spReorder, spMove } from "./spotify.js?v=58";
import { togglePreview, stopPreview, adoptPreview, warmPreview } from "./preview.js?v=58";
import { makeIndex, matchSong } from "./coincide.js?v=58";
import { saveDir, loadDir, allowed, copySongs } from "./copiar.js?v=58";
import { makeQrPoster } from "./qr-poster.js?v=58";

const $ = id => document.getElementById(id);
$("ev").textContent = EVENT_NAME;
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let all = [], tab = "pending", seen = null, unsub = [], tick = null;
let photos = [], reelIds = [], ptab = "pending";
const pdata = new Map(); // id -> data URL ya descargada
const guestUrl = new URL("./", location.href).href;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function ago(ts) {
  if (!ts) return "ahora";
  const m = Math.floor((Date.now() - ts.toMillis()) / 60000);
  return m < 1 ? "ahora" : m < 60 ? `hace ${m} min` : `hace ${Math.floor(m / 60)} h ${m % 60} min`;
}

// ---------- Sesión ----------
$("login").addEventListener("submit", async e => {
  e.preventDefault(); $("lmsg").textContent = "";
  try { await signInWithEmailAndPassword(auth, $("em").value.trim(), $("pw").value); $("pw").value = ""; }
  catch { $("lmsg").textContent = "Correo o contraseña incorrectos."; }
});
$("out").addEventListener("click", () => signOut(auth));

onAuthStateChanged(auth, u => {
  unsub.forEach(f => f()); unsub = []; clearInterval(tick);
  const logged = !!u && !u.isAnonymous;
  $("login").hidden = logged; $("panel").hidden = !logged; $("topActs").hidden = !logged;
  if (!logged) return;
  seen = null;
  unsub.push(onSnapshot(query(collection(db, "requests"), orderBy("firstAt", "asc")), snap => {
    all = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    render();
  }, err => {
    $("pmsg").className = "msg err";
    $("pmsg").textContent = err.code === "permission-denied" ? "Esta cuenta no tiene permiso de DJ. Revisa el UID en las reglas de Firestore." : "Sin conexión con la lista. Revisa el internet.";
  }));
  unsub.push(onSnapshot(doc(db, "settings", "main"), s => { $("openSw").checked = !s.exists() || s.data().open !== false; }, () => {}));
  unsub.push(onSnapshot(collection(db, "photos"), snap => {
    photos = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.at?.toMillis() || 0) - (b.at?.toMillis() || 0));
    renderPhotos();
  }, () => { $("phPmsg").className = "msg err"; $("phPmsg").textContent = "No se pudieron leer las fotos. ¿Publicaste las reglas nuevas de Firestore?"; }));
  unsub.push(onSnapshot(doc(db, "settings", "reels"), s => { reelIds = (s.exists() && s.data().ids) || []; renderPhotos(); }, () => {}));
  tick = setInterval(render, 30000);
});

// ---------- Mi música: chulo verde en las canciones que el DJ sí tiene ----------
// Solo se leen los NOMBRES de los archivos y se guardan en este navegador; la música no se sube a ninguna parte.
const MUSK = "ptc-musica", AUDIO = /\.(mp3|wav|flac|m4a|aiff?|aac|ogg|wma|mp4)$/i;
let music = null, musIndex = null; const haveCache = new Map();
function setMusic(m) {
  music = m; musIndex = m ? makeIndex(m.files) : null; haveCache.clear();
  $("musInfo").textContent = m ? `🎵 Comparando con ${m.files.length.toLocaleString("es-CO")} archivos de «${m.name}» · revisado el ${new Date(m.at).toLocaleString("es-CO", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}` : "Toca «Revisar mi música» y elige tu unidad AVC MUSIC para ver un chulo verde en las canciones que tienes.";
}
try { setMusic(JSON.parse(localStorage.getItem(MUSK))); } catch { setMusic(null); }
function haveOf(r) { if (!haveCache.has(r.id)) haveCache.set(r.id, matchSong(musIndex, r.title, r.artist)); return haveCache.get(r.id); }
function haveTag(r) {
  if (!musIndex) return null;
  const h = haveOf(r), d = el("div", "have " + h.level);
  d.appendChild(el("b", null, { si: "✓ La tienes", quiza: "? Revisar artista", no: "✕ No la encontré" }[h.level]));
  const base = p => p.split(/[\\/]/).pop();
  if (h.options && h.options.length > 1) { // varias versiones con ese título: el DJ elige cuál agregar
    const sel = el("select", "havesel"); sel.setAttribute("aria-label", "Elegir versión de " + r.title);
    h.options.forEach(p => { const o = el("option", null, base(p)); o.value = p; sel.appendChild(o); });
    sel.value = h.file; sel.addEventListener("change", () => { h.file = sel.value; h.files = [sel.value]; inFolder.delete(r.id); cpNote.delete(r.id); render(); });
    d.appendChild(sel);
  } else if (h.file) { d.append(" " + base(h.file)); d.title = h.file; }
  return d;
}
function saveMusic(name, files) {
  files = files.filter(f => AUDIO.test(f) && !/(^|[\\/])\._/.test(f));
  if (!files.length) { $("musInfo").textContent = "No encontré música en esa carpeta. Elige otra."; return; }
  const m = { name, at: Date.now(), files };
  let kept = true; try { localStorage.setItem(MUSK, JSON.stringify(m)); } catch { kept = false; }
  setMusic(m); render();
  if (!kept) $("musInfo").textContent += " (no se pudo guardar: al recargar tendrás que elegirla otra vez)";
}
async function walk(dir, path, out) {
  try {
    for await (const [n, h] of dir.entries()) {
      if (h.kind === "directory") await walk(h, path + n + "/", out);
      else { out.push(path + n); if (out.length % 500 === 0) $("musInfo").textContent = `Leyendo nombres… ${out.length} archivos`; }
    }
  } catch { /* carpeta del sistema sin permiso: se salta */ }
}
async function pickMusic() { // true si se leyó la unidad
  if (!window.showDirectoryPicker) { $("musPick").click(); return false; }
  let dir; try { dir = await showDirectoryPicker({ id: "musica", mode: "read" }); }
  catch { $("musAlt").hidden = false; return false; } // cancelado, o el navegador no permite elegir la unidad completa
  $("musAlt").hidden = true; srcDir = dir; saveDir("musica", dir);
  $("musBtn").disabled = true; const out = [];
  try { await walk(dir, "", out); saveMusic(dir.name && dir.name !== "\\" ? dir.name : "tu unidad", out); } finally { $("musBtn").disabled = false; }
  return !!musIndex;
}
$("musBtn").addEventListener("click", pickMusic);
$("musPick").addEventListener("change", e => {
  const list = [...e.target.files], fs = list.map(f => f.webkitRelativePath || f.name); e.target.value = "";
  if (!fs.length) return;
  $("musAlt").hidden = true; srcDir = new Map(list.map((f, i) => [fs[i], f]));
  saveMusic(fs[0].split("/")[0] || "tu unidad", fs);
});
$("musAlt").addEventListener("click", () => $("musPick").click());

// ---------- Copiar a la carpeta: las verdes y las amarillas (todas menos las descartadas) ----------
let srcDir = null, dstDir = null;
const cpSay = (t, k = "") => { $("cpInfo").textContent = t; $("cpInfo").className = "msg " + k; };
async function pickDst() { dstDir = await showDirectoryPicker({ id: "desfile", mode: "readwrite", startIn: "documents" }); await saveDir("destino", dstDir); }
const CPK = "ptc-copiadas", cpNote = new Map(); let cpBusy = false, inFolder = new Set();
try { inFolder = new Set(JSON.parse(localStorage.getItem(CPK) || "[]")); } catch {}
async function copyRows(list, tell) {
  if (cpBusy) return;
  if (!window.showDirectoryPicker) return tell("Para copiar, abre este panel en Chrome o Edge en el computador.", "err");
  cpBusy = true; $("cpBtn").disabled = true;
  try {
    if (!musIndex) {
      tell("Elige tu unidad AVC MUSIC (solo la primera vez)…");
      if (!await pickMusic()) return tell("Falta elegir la unidad. Si el navegador no te dejó, usa «Elegir la unidad de otra forma», arriba de la lista.", "err");
    }
    const rows = list.map(r => ({ r, h: haveOf(r) })), miss = rows.filter(x => x.h.level === "no").map(x => x.r.title);
    const songs = rows.filter(x => x.h.level !== "no").map(x => ({ id: x.r.id, title: x.r.title, files: x.h.files }));
    if (!songs.length) return tell(list.length === 1 ? "No la encontré en tu unidad." : "No hay canciones para copiar.", "err");
    srcDir = srcDir || await loadDir("musica");
    if (!srcDir) { tell("Elige de nuevo tu unidad AVC MUSIC…"); if (!await pickMusic()) return tell("Falta elegir la unidad AVC MUSIC.", "err"); }
    if (!(srcDir instanceof Map) && !await allowed(srcDir, "read")) return tell("Falta tu permiso para leer la unidad. Toca el botón otra vez y acepta.", "err");
    dstDir = dstDir || await loadDir("destino");
    if (!dstDir) { tell("Elige la carpeta donde quieres las copias (MUSIC DESFILE AUTOS CLASICOS)."); await pickDst(); }
    if (!await allowed(dstDir, "readwrite")) return tell("Falta tu permiso para guardar en la carpeta. Toca el botón otra vez y acepta.", "err");
    try { await dstDir.values().next(); } catch { dstDir = null; await saveDir("destino", null); return tell("No encuentro la carpeta de destino. Toca el botón para elegirla de nuevo.", "err"); }
    const o = await copySongs(songs, srcDir, dstDir, (i, n, t) => tell(`Copiando${n > 1 ? ` ${i} de ${n}` : ""}: ${t}…`));
    songs.forEach(x => { if (o.failed.includes(x.title)) inFolder.delete(x.id); else inFolder.add(x.id); });
    try { localStorage.setItem(CPK, JSON.stringify([...inFolder])); } catch {}
    if (list.length === 1) return o.failed.length ? tell("No se pudo copiar. Revisa que la unidad esté conectada.", "err") : tell(o.had.length ? `Ya estaba en «${dstDir.name}»` : `Copiada a «${dstDir.name}»`, "ok");
    const p = [`📁 «${dstDir.name}»: ${o.copied.length} ${o.copied.length === 1 ? "copiada" : "copiadas"}${o.copied.length ? " (" + o.copied.join(", ") + ")" : ""}`];
    if (o.had.length) p.push(`${o.had.length} ya ${o.had.length === 1 ? "estaba" : "estaban"}`);
    if (miss.length) p.push(`sin encontrar: ${miss.join(", ")}`);
    if (o.failed.length) p.push(`no se pudo copiar: ${o.failed.join(", ")}. Revisa que la unidad esté conectada`);
    tell(p.join(" · "), o.failed.length ? "err" : "ok");
  } catch (e) {
    tell(e.name === "AbortError" ? "Copia cancelada: no elegiste carpeta." : e.name === "SecurityError" || e.name === "NotAllowedError" ? "Unidad lista. Toca el botón una vez más para elegir la carpeta." : "No se pudo copiar. Revisa que la unidad esté conectada e intenta de nuevo.", "err");
  } finally { cpBusy = false; $("cpBtn").disabled = false; render(); }
}
$("cpBtn").addEventListener("click", () => copyRows(all.filter(r => r.status !== "discarded"), cpSay));

// ---------- Lista ----------
const ACTS = {
  // «✓ Sonó» ya no se toca a mano: al enviar al Jam la canción pasa sola a «Sonaron».
  // Solo se muestra si Spotify no está configurado (sin Jam no hay otra forma de marcarla).
  pending:   [["played", "✓ Sonó"], ["later", "Más tarde"], ["discarded", "Descartar"]],
  later:     [["played", "✓ Sonó"], ["pending", "A pendientes"], ["discarded", "Descartar"]],
  played:    [["pending", "Volver a pendientes"]],
  discarded: [["pending", "Restaurar"]]
};

function render() {
  const counts = { pending: 0, later: 0, played: 0, discarded: 0 };
  all.forEach(r => counts[r.status] = (counts[r.status] || 0) + 1);
  Object.keys(counts).forEach(k => $("n-" + k).textContent = counts[k]);
  document.title = counts.pending ? `(${counts.pending}) Panel DJ` : "Panel DJ";

  const hideE = $("hideE").checked;
  let rows = all.filter(r => r.status === tab && !(hideE && r.explicit));
  if ($("sort").value === "votes") rows.sort((a, b) => b.count - a.count || (a.firstAt?.toMillis() || 0) - (b.firstAt?.toMillis() || 0));
  if (tab === "played") rows.reverse();

  const fresh = new Set();
  if (seen) all.forEach(r => { if (!seen.has(r.id)) fresh.add(r.id); });
  seen = new Set(all.map(r => r.id));

  const ul = $("list"); ul.replaceChildren();
  if (!rows.length) { ul.appendChild(el("li", "empty", tab === "pending" ? "Aún no hay pedidos. Muestra el QR a los invitados 🎶" : "Nada por aquí.")); return; }
  rows.forEach(r => {
    const li = el("li", "item req" + (fresh.has(r.id) ? " new" : ""));
    const img = el("img"); img.src = r.artwork || ""; img.alt = ""; img.loading = "lazy";
    const box = el("div");
    const tt = el("div", "t", r.title); if (r.explicit) tt.appendChild(el("span", "badge", "E"));
    const meta = el("div", "meta");
    meta.appendChild(el("span", "votes", `×${r.count}`));
    meta.append(`${r.genre ? r.genre + " · " : ""}${ago(r.firstAt)}`);
    box.append(tt, el("div", "a", r.artist), meta);
    const hv = haveTag(r); if (hv) box.appendChild(hv);
    if (r.names && r.names.length) box.appendChild(el("div", "notes", "💬 " + r.names.slice(-3).join(" · ")));
    if (cpNote.has(r.id)) { const n = cpNote.get(r.id); box.appendChild(el("div", "cpnote " + n.k, n.t)); }
    const acts = el("div", "acts");
    if (r.status !== "discarded") { const pv = el("button", "pvbtn", "▶ Escuchar"); pv.type = "button"; pv.dataset.pv = r.id; adoptPreview(r.id, pv); if (r.status === "pending" || r.status === "later") warmPreview(r.title, r.artist); acts.appendChild(pv); }
    if (spEnabled() && (r.status === "pending" || r.status === "later")) {
      const sp = el("button", "spbtn" + (r.jam ? " done" : ""), r.jam ? "✓ En el Jam" : "Enviar al Jam");
      sp.type = "button"; sp.dataset.jam = r.id; acts.appendChild(sp);
    }
    if (r.status !== "discarded" && (!musIndex || haveOf(r).level !== "no")) {
      const fb = el("button", "ghost cpbtn" + (inFolder.has(r.id) ? " done" : ""), inFolder.has(r.id) ? "✓ En la carpeta" : "📁 A la carpeta");
      fb.type = "button"; fb.dataset.cp = r.id; fb.disabled = cpBusy; acts.appendChild(fb);
    }
    ACTS[r.status].filter(([st]) => !(st === "played" && spEnabled())).forEach(([st, label], i) => {
      const b = el("button", i ? "ghost" : null, label); b.type = "button"; b.dataset.id = r.id; b.dataset.st = st; acts.appendChild(b);
    });
    li.append(img, box, acts); ul.appendChild(li);
  });
}

$("list").addEventListener("click", async e => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.pv) { const r = all.find(x => x.id === b.dataset.pv); if (r) togglePreview(b, r.title, r.artist, (t, ok) => say(t, ok), r.id); return; }
  if (b.dataset.cp) { const r = all.find(x => x.id === b.dataset.cp); if (r) copyRows([r], (t, k = "") => { cpNote.set(r.id, { t, k }); render(); }); return; }
  if (b.dataset.jam) { stopPreview(); sendToJam(b); return; }
  if (b.dataset.id) {
    b.disabled = true;
    try { await updateDoc(doc(db, "requests", b.dataset.id), b.dataset.st === "played" ? { status: "played", playedAt: serverTimestamp() } : { status: b.dataset.st }); }
    catch { b.disabled = false; $("pmsg").className = "msg err"; $("pmsg").textContent = "No se pudo actualizar. Revisa la conexión."; }
  }
});

document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
  tab = b.dataset.tab;
  document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-pressed", x === b));
  render();
}));
$("sort").addEventListener("change", render);
$("hideE").addEventListener("change", render);
$("openSw").addEventListener("change", e => setDoc(doc(db, "settings", "main"), { open: e.target.checked }, { merge: true }).catch(() => {}));

// ---------- Borrar todo ----------
$("clearBtn").addEventListener("click", () => { $("confirm").returnValue = ""; $("confirm").showModal(); });
$("confirm").addEventListener("close", async () => {
  if ($("confirm").returnValue !== "ok") return;
  if (all.length) downloadHistory("respaldo-antes-de-borrar"); // nunca se pierde el historial
  const snap = await getDocs(collection(db, "requests"));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
  $("pmsg").className = "msg ok"; $("pmsg").textContent = "Lista borrada.";
});

// ---------- Historial de la fiesta (CSV para Excel) ----------
// Guarda todos los pedidos: quién votó (cuántas personas), si se mandó al Jam y a qué hora, si sonó, géneros…
const hhmm = ts => ts && ts.toDate ? ts.toDate().toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
const dstr = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const ESTADO = { pending: "Pendiente", later: "Más tarde", played: "Sonó", discarded: "Descartada" };
function historyCSV() {
  const rows = [...all].sort((a, b) => (a.firstAt?.toMillis() || 0) - (b.firstAt?.toMillis() || 0));
  const q = v => { const t = String(v ?? ""); return /[";\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const out = [["#", "Canción", "Artista", "Género", "Personas que la pidieron", "Estado", "Enviada al Jam", "Hora del primer pedido", "Hora del último voto", "Hora enviada al Jam", "Hora en que sonó", "Explícita", "Dedicatorias"].join(";")];
  rows.forEach((r, i) => out.push([i + 1, r.title, r.artist, r.genre, r.count, ESTADO[r.status] || r.status, r.jam ? "Sí" : "No",
    hhmm(r.firstAt), hhmm(r.lastAt), hhmm(r.jamAt), hhmm(r.playedAt), r.explicit ? "Sí" : "No", (r.names || []).join(" | ")].map(q).join(";")));
  // Resumen al final
  const people = new Set(rows.flatMap(r => r.voters || [])).size, votes = rows.reduce((a, r) => a + (r.count || 0), 0);
  const gen = {}; rows.forEach(r => { const g = r.genre || "Sin género"; gen[g] = (gen[g] || 0) + (r.count || 0); });
  const art = {}; rows.forEach(r => { art[r.artist] = (art[r.artist] || 0) + (r.count || 0); });
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([k, v]) => `${k} (${v})`).join(" | ");
  out.push("", "RESUMEN", ["Evento", EVENT_NAME].map(q).join(";"), ["Canciones distintas pedidas", rows.length].join(";"), ["Votos en total", votes].join(";"),
    ["Personas distintas que participaron", people].join(";"), ["Enviadas al Jam", rows.filter(r => r.jam).length].join(";"),
    ["Marcadas como sonadas", rows.filter(r => r.status === "played").length].join(";"), ["Géneros más pedidos", top(gen)].map(q).join(";"), ["Artistas más pedidos", top(art)].map(q).join(";"));
  return "﻿" + out.join("\r\n") + "\r\n"; // con BOM para que Excel lea bien las tildes
}
function downloadHistory(tag = "historial") {
  const d = new Date(), name = `${tag}-fiesta-${dstr(d)}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}.csv`;
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([historyCSV()], { type: "text/csv;charset=utf-8" })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return name;
}
$("histBtn").addEventListener("click", () => {
  if (!all.length) { say("Todavía no hay pedidos para guardar."); return; }
  say(`✓ Historial descargado: ${downloadHistory()}. Guárdalo en la carpeta del evento.`, true);
});

// ---------- Spotify / Jam ----------
const say = (t, ok) => { $("pmsg").className = "msg " + (ok ? "ok" : "err"); $("pmsg").textContent = t; };
function spUI() {
  $("spBtn").hidden = !spEnabled();
  $("spBtn").textContent = spConnected() ? "Spotify ✓ (desconectar)" : "Conectar Spotify";
  $("coverBtn").hidden = !spEnabled();
  $("orderBtn").hidden = !spEnabled() || !Object.keys(PLAYLIST_ORDERS || {}).length;
}
// Ordenar: deja cada playlist de config.js (PLAYLIST_ORDERS) en el orden en que debe sonar
async function runOrder() {
  const b = $("orderBtn"); b.disabled = true;
  const ok = [], bad = [];
  try {
    // 1) Pasar canciones entre playlists (si alguna falla, no se ordena nada para no dejar las listas a medias)
    for (const mv of (PLAYLIST_MOVES || [])) {
      say(`Pasando ${mv.name}…`, true);
      try {
        const r = await spMove(mv.from, mv.to, mv.songs);
        if (r.missing.length) ok.push(`${mv.name}: no encontré ${r.missing.join(", ")}`);
      } catch (e) {
        if (e && e.code === "login") throw e;
        say(`No se pudo pasar ${mv.name} (código ${(e && e.status) || "?"}). No cambié el orden. Toca «🔀 Ordenar playlists» otra vez.`);
        return;
      }
    }
    // 2) Ordenar cada playlist
    for (const [id, pl] of Object.entries(PLAYLIST_ORDERS)) {
      say(`Ordenando «${pl.name}»…`, true);
      try {
        const r = await spReorder(id, pl.order, (i, n) => say(`Ordenando «${pl.name}»: canción ${i} de ${n}…`, true));
        ok.push(`«${pl.name}» (${r.total} canciones${r.missing.length ? `; no encontré: ${r.missing.join(", ")}` : ""})`);
      } catch (e) {
        if (e && e.code === "login") throw e;
        bad.push(`«${pl.name}» (código ${(e && e.status) || "?"})`);
      }
    }
    say((ok.length ? `✓ Listo: ${ok.join(" · ")}. ` : "") + (bad.length ? `No se pudo ordenar: ${bad.join(", ")}. Toca «🔀 Ordenar playlists» otra vez.` : "Abre Spotify y revisa el orden."), !bad.length);
  } catch (e) {
    if (e && e.code === "login") { localStorage.setItem("ptc-order", "1"); spConnect(); return; }
    say("No se pudieron ordenar las playlists. Intenta de nuevo.");
  } finally { b.disabled = false; }
}
$("orderBtn").addEventListener("click", () => {
  if (!spConnected() || !spCanCovers()) { localStorage.setItem("ptc-order", "1"); spConnect(); return; }
  runOrder();
});
$("spBtn").addEventListener("click", () => {
  if (spConnected()) { spDisconnect(); spUI(); say("Spotify desconectado de este navegador.", true); }
  else spConnect();
});
// Portadas: pone el arbolito «FIESTA FIN DE AÑO» en todas tus playlists «Party Exten…» y «Fiesta Cali…»
const COVER_MATCH = /^(party exten|fiesta cali)/i;
async function runCovers() {
  const b = $("coverBtn"); b.disabled = true;
  try {
    say("Preparando la portada…", true);
    const blob = await (await fetch("caratula-fiesta.jpg?v=58")).blob();
    const b64 = await new Promise((ok, ko) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).split(",")[1]); fr.onerror = ko; fr.readAsDataURL(blob); });
    const { done, failed } = await spSetCovers(COVER_MATCH, b64, (name, i, n) => say(`Cambiando portada ${i} de ${n}: ${name}…`, true));
    if (!done.length && !failed.length) say("No encontré playlists tuyas que empiecen por «Party Exten» o «Fiesta Cali».");
    else if (!failed.length) say(`✓ Portada puesta en ${done.length} playlists: ${done.join(", ")}. Spotify puede tardar unos minutos en mostrarla.`, true);
    else say(`Listas ${done.length}. No se pudo en: ${failed.join(", ")}. Toca «🎄 Portadas de la fiesta» otra vez.`);
  } catch (e) {
    if (e && e.code === "login") { localStorage.setItem("ptc-covers", "1"); spConnect(); return; }
    say("No se pudieron cambiar las portadas (" + ((e && (e.status || e.code)) || "error") + "). Intenta de nuevo.");
  } finally { b.disabled = false; }
}
$("coverBtn").addEventListener("click", () => {
  if (!spConnected() || !spCanCovers()) { localStorage.setItem("ptc-covers", "1"); spConnect(); return; }
  runCovers();
});
spHandleRedirect().then(res => {
  spUI();
  const wantCovers = localStorage.getItem("ptc-covers"); localStorage.removeItem("ptc-covers");
  const wantOrder = localStorage.getItem("ptc-order"); localStorage.removeItem("ptc-order");
  if (res === "ok" && wantCovers && spCanCovers()) { runCovers(); return; }
  if (res === "ok" && wantOrder && spCanCovers()) { runOrder(); return; }
  if (res === "ok") say("Spotify conectado ✓ Abre Spotify, inicia tu Jam y pon a sonar algo antes de enviar canciones.", true);
  if (res === "error") say("No se pudo conectar Spotify. Intenta de nuevo.");
});

async function sendToJam(b) {
  if (!spConnected()) { say("Primero toca «Conectar Spotify» arriba."); return; }
  const r = all.find(x => x.id === b.dataset.jam); if (!r) return;
  b.disabled = true; const prev = b.textContent; b.textContent = "Enviando…";
  try {
    const t = await spQueue(r.title, r.artist);
    // Enviada al Jam = va a sonar: pasa sola a la pestaña «Sonaron»
    const moved = await updateDoc(doc(db, "requests", r.id), { jam: true, jamAt: serverTimestamp(), jamName: `${t.name} – ${t.artist}`.slice(0, 300), status: "played", playedAt: serverTimestamp() }).then(() => true, () => false);
    say(moved ? `✓ En el Jam: ${t.name} – ${t.artist}. Pasó a «Sonaron».` : `✓ En el Jam: ${t.name} – ${t.artist}, pero no se pudo pasar a «Sonaron». Revisa la conexión.`, true);
  } catch (e) {
    b.disabled = false; b.textContent = prev;
    const msg = {
      login: "Tu sesión de Spotify venció. Toca «Conectar Spotify» de nuevo.",
      nodevice: "Spotify no está sonando. Abre Spotify, inicia el Jam y pon a sonar una canción; luego vuelve a enviar.",
      premium: "Spotify no permitió agregarla (se requiere Premium y que tu cuenta sea la anfitriona del Jam).",
      notfound: `No encontré «${r.title}» en Spotify. Búscala a mano con «Copiar».`
    }[e.code] || (e.code === "search"
      ? `Spotify rechazó la búsqueda (código ${e.status}). Mándale una captura de este mensaje a quien te ayuda con la app.`
      : "No se pudo enviar a Spotify. Revisa la conexión e intenta de nuevo.");
    say(msg + (e.diag ? ` [detalle: ${e.diag}]` : "")); spUI();
  }
}

// ---------- Fotos ----------
document.querySelectorAll(".view button").forEach(b => b.addEventListener("click", () => {
  document.querySelectorAll(".view button").forEach(x => x.setAttribute("aria-pressed", x === b));
  $("songsView").hidden = b.dataset.view !== "songs"; $("photosView").hidden = b.dataset.view !== "photos";
  renderPhotos();
}));
document.querySelectorAll("[data-ptab]").forEach(b => b.addEventListener("click", () => {
  ptab = b.dataset.ptab;
  document.querySelectorAll("[data-ptab]").forEach(x => x.setAttribute("aria-pressed", x === b));
  renderPhotos();
}));

function renderPhotos() {
  const c = { pending: 0, approved: 0, rejected: 0 };
  photos.forEach(p => c[p.status] = (c[p.status] || 0) + 1);
  Object.keys(c).forEach(k => $("np-" + k).textContent = c[k]);
  $("n-ph").textContent = c.pending;
  const n = Math.floor(reelIds.length / REEL_SIZE), left = REEL_SIZE - (reelIds.length % REEL_SIZE);
  $("reelInfo").textContent = `🎬 Reels listos: ${n} · Faltan ${left} foto${left === 1 ? "" : "s"} para el Reel #${n + 1}`;
  if ($("photosView").hidden) return;

  let rows = photos.filter(p => p.status === ptab);
  if (ptab === "approved") { const pos = new Map(reelIds.map((id, i) => [id, i])); rows.sort((a, b) => (pos.get(a.id) ?? 1e9) - (pos.get(b.id) ?? 1e9)); }
  const ul = $("pgrid"); ul.replaceChildren();
  if (!rows.length) { ul.appendChild(el("li", "empty", ptab === "pending" ? "No hay fotos por aprobar." : "Nada por aquí.")); return; }
  rows.forEach(p => {
    const li = el("li", "pcard");
    const img = el("img"); img.alt = "Foto de un invitado"; img.loading = "lazy";
    if (pdata.has(p.id)) img.src = pdata.get(p.id);
    else getDoc(doc(db, "photoData", p.id)).then(s => { if (s.exists()) { pdata.set(p.id, s.data().data); img.src = s.data().data; } }).catch(() => {});
    li.appendChild(img);
    if (ptab === "approved") { const i = reelIds.indexOf(p.id); if (i >= 0) li.appendChild(el("div", "meta", ` Reel #${Math.floor(i / REEL_SIZE) + 1}`)); }
    const pa = el("div", "pa");
    const btns = { pending: [["approve", "✓ Aprobar"], ["reject", "Descartar"]], approved: [["unapprove", "Quitar"]], rejected: [["approve", "Aprobar"]] }[ptab];
    btns.forEach(([act, label], i) => { const b = el("button", i ? "ghost" : null, label); b.type = "button"; b.dataset.pid = p.id; b.dataset.act = act; pa.appendChild(b); });
    li.appendChild(pa); ul.appendChild(li);
  });
}

$("pgrid").addEventListener("click", async e => {
  const b = e.target.closest("button[data-pid]"); if (!b) return;
  const id = b.dataset.pid, ref = doc(db, "photos", id), reels = doc(db, "settings", "reels");
  b.disabled = true;
  try {
    const batch = writeBatch(db);
    if (b.dataset.act === "approve") {
      batch.update(ref, { status: "approved", approvedAt: serverTimestamp() });
      batch.set(reels, { ids: arrayUnion(id) }, { merge: true });
    } else {
      batch.update(ref, { status: "rejected" });
      batch.set(reels, { ids: arrayRemove(id) }, { merge: true });
    }
    await batch.commit();
  } catch { b.disabled = false; $("phPmsg").className = "msg err"; $("phPmsg").textContent = "No se pudo actualizar la foto. Revisa la conexión."; }
});

// ---------- Descargar todas las fotos en un .zip (sin librerías: zip "store", las JPG ya vienen comprimidas) ----------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u => { let c = 0xFFFFFFFF; for (let i = 0; i < u.length; i++) c = CRC[(c ^ u[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function makeZip(files) { // files: [{name, data: Uint8Array}]
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  for (const f of files) {
    const nm = enc.encode(f.name), crc = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint32(14, crc, true); h.setUint32(18, sz, true); h.setUint32(22, sz, true); h.setUint16(26, nm.length, true);
    parts.push(h, nm, f.data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint32(16, crc, true); c.setUint32(20, sz, true); c.setUint32(24, sz, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
    cen.push(c, nm); off += 30 + nm.length + sz;
  }
  const cs = cen.reduce((s, p) => s + p.byteLength, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...cen, e], { type: "application/zip" });
}
const dataUrlBytes = u => { const b = atob(u.split(",")[1] || ""), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
// Descarga todas las fotos (aprobadas, por aprobar y descartadas). Devuelve cuántas guardó.
async function downloadAllPhotos(tag = "fotos-fiesta") {
  const say = (t, c = "") => { $("phPmsg").className = "msg " + c; $("phPmsg").textContent = t; };
  say("Preparando las fotos…");
  const [a, d] = await Promise.all([getDocs(collection(db, "photos")), getDocs(collection(db, "photoData"))]);
  const meta = new Map(a.docs.map(x => [x.id, x.data()])), files = [], pad = n => String(n).padStart(2, "0");
  const lab = { approved: "aprobada", pending: "por-aprobar", rejected: "descartada" };
  const docs = d.docs.map(x => ({ id: x.id, url: x.data().data, m: meta.get(x.id) || {} }))
    .sort((x, y) => ((x.m.at && x.m.at.toMillis()) || 0) - ((y.m.at && y.m.at.toMillis()) || 0));
  docs.forEach((p, i) => {
    if (typeof p.url !== "string" || !p.url.startsWith("data:")) return;
    const t = p.m.at && p.m.at.toDate ? p.m.at.toDate() : null;
    const hora = t ? `${pad(t.getHours())}${pad(t.getMinutes())}` : "0000";
    const ext = p.url.startsWith("data:image/png") ? "png" : "jpg";
    files.push({ name: `${String(i + 1).padStart(3, "0")}_${hora}_${lab[p.m.status] || "foto"}.${ext}`, data: dataUrlBytes(p.url) });
  });
  if (!files.length) { say("No hay fotos para descargar."); return 0; }
  const now = new Date(), a2 = document.createElement("a");
  a2.href = URL.createObjectURL(makeZip(files)); a2.download = `${tag}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.zip`;
  document.body.appendChild(a2); a2.click(); a2.remove(); setTimeout(() => URL.revokeObjectURL(a2.href), 60000);
  say(`Se descargaron ${files.length} foto${files.length === 1 ? "" : "s"} en un archivo .zip.`, "ok");
  return files.length;
}
$("dlPh").addEventListener("click", async e => {
  e.target.disabled = true;
  try { await downloadAllPhotos(); } catch { $("phPmsg").className = "msg err"; $("phPmsg").textContent = "No se pudieron descargar las fotos. Revisa la conexión."; }
  finally { e.target.disabled = false; }
});

$("clearPh").addEventListener("click", async () => {
  if (!confirm("¿Borrar TODAS las fotos y reels? No se puede deshacer. Primero se descargará una copia de todas las fotos.")) return;
  try { await downloadAllPhotos("respaldo-fotos-antes-de-borrar"); }
  catch { $("phPmsg").className = "msg err"; $("phPmsg").textContent = "No se pudo descargar la copia de las fotos, así que NO se borró nada. Revisa la conexión."; return; }
  if (!confirm("Revisa que se haya descargado el archivo .zip con las fotos. ¿Ahora sí borrarlas?")) return;
  const [a, d] = await Promise.all([getDocs(collection(db, "photos")), getDocs(collection(db, "photoData"))]);
  const refs = [...a.docs, ...d.docs].map(x => x.ref);
  for (let i = 0; i < refs.length; i += 400) { const batch = writeBatch(db); refs.slice(i, i + 400).forEach(r => batch.delete(r)); await batch.commit(); }
  await setDoc(doc(db, "settings", "reels"), { ids: [], clearedAt: serverTimestamp() }); // los celulares reinician su límite de fotos
  pdata.clear();
  $("phPmsg").className = "msg ok"; $("phPmsg").textContent = "Fotos borradas.";
});

// ---------- QR ----------
// Póster estilo Canva: el mismo diseño se ve en pantalla y se descarga para imprimir
let qrCanvas = null;
$("qrBtn").addEventListener("click", async () => {
  $("qr").hidden = false; $("qrurl").textContent = QR_URL || guestUrl;
  if (!qrCanvas && window.QRCode) {
    qrCanvas = await makeQrPoster({ url: QR_URL || guestUrl, eventName: "Modo Feria: tu próxima fiesta gratis - Afro house, tropical y popular" });
    $("qrbox").replaceChildren(qrCanvas);
  }
});
$("qrDl").addEventListener("click", () => {
  if (!qrCanvas) return;
  qrCanvas.toBlob(b => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "QR-modo-feria.png"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); }, "image/png");
});
$("qrClose").addEventListener("click", () => $("qr").hidden = true);
