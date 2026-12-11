import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, runTransaction, serverTimestamp, onSnapshot, collection, writeBatch } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, DJ_NAME, EVENT_NAME, LIMIT, COUNTRY, INSTAGRAM_USER, REEL_SUBTITLE, REEL_SIZE, PHOTO_LIMIT, REEL_TEMPLATE, REEL_AUDIO, REEL_MESSAGES } from "./config.js?v=47";
import { makeReel, reelSupported, previewReel, TEMPLATES, unlockAudio } from "./reel.js?v=47";

const $ = id => document.getElementById(id);
$("ev").textContent = EVENT_NAME;
if ($("dj")) $("dj").textContent = DJ_NAME;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let uid = null, open = true, current = null, results = [];
const requested = new Set(); // claves de canciones que ya están en la lista
const mine = new Set(); // de esas, las que pidió este celular

// Clave de la canción: mismo artista principal + mismo título (sin "(feat…)", "- Remastered", tildes, etc.)
// Así dos versiones de la misma canción cuentan como una sola.
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\(.*?\)|\[.*?\]/g, "").split(" - ")[0].replace(/[^a-z0-9]+/g, " ").trim();
const keyOf = t => ("k_" + norm(t.artistName).split(" ").slice(0, 2).join("_") + "__" + norm(t.trackName).replace(/ /g, "_")).slice(0, 180);

function say(text, kind = "") { const m = $("msg"); m.textContent = text; m.className = "msg " + kind; }

signInAnonymously(auth).catch(() => say("No se pudo conectar. Revisa tu internet y recarga la página.", "err"));
onAuthStateChanged(auth, u => { uid = u ? u.uid : null; if (uid && open) say("Escribe el nombre de una canción o artista."); });

onSnapshot(doc(db, "settings", "main"), s => {
  open = !s.exists() || s.data().open !== false;
  if (!open) say("El DJ pausó los pedidos por un momento. Intenta más tarde. 🙏", "err");
  else if (uid) say("Escribe el nombre de una canción o artista.");
}, () => {});

// ---------- Búsqueda (catálogo de iTunes, gratis y sin registro) ----------
function jsonp(url) {
  return new Promise((resolve, reject) => {
    const cb = "itcb" + Date.now() + Math.floor(Math.random() * 1000);
    const s = document.createElement("script");
    const t = setTimeout(() => { done(); reject(new Error("timeout")); }, 8000);
    function done() { clearTimeout(t); delete window[cb]; s.remove(); }
    window[cb] = d => { done(); resolve(d || {}); };
    s.onerror = () => { done(); reject(new Error("net")); };
    s.src = url + "&callback=" + cb;
    document.body.appendChild(s);
  });
}
// Catálogo 1: iTunes (Apple)
async function searchItunes(term) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=${COUNTRY}&limit=25`;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 7000);
    const r = await fetch(url, { signal: ctl.signal }); clearTimeout(t);
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json()).results || [];
  } catch { return (await jsonp(url)).results || []; }
}
// Catálogo 2 (respaldo): Deezer, convertido al mismo formato
async function searchDeezer(term) {
  const d = await jsonp(`https://api.deezer.com/search?q=${encodeURIComponent(term)}&limit=25&output=jsonp`);
  return (d.data || []).map(x => ({
    kind: "song", trackId: x.id, trackName: x.title, artistName: (x.artist && x.artist.name) || "",
    artworkUrl100: (x.album && (x.album.cover_medium || x.album.cover)) || "",
    trackExplicitness: x.explicit_lyrics ? "explicit" : "", primaryGenreName: ""
  }));
}
async function search(term) {
  let list = [];
  try { list = await searchItunes(term); } catch { /* sigue con el respaldo */ }
  if (list.some(t => t.kind === "song")) return list;
  return searchDeezer(term); // si también falla, lanza error y se muestra el aviso
}
const art = t => (t.artworkUrl100 || "").replace("100x100bb", "300x300bb");

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

function render() {
  const ul = $("res"); ul.replaceChildren();
  results.forEach((t, i) => {
    const li = el("li", "item");
    const img = el("img"); img.src = t.artworkUrl100 || ""; img.alt = ""; img.loading = "lazy";
    const box = el("div");
    const tt = el("div", "t", t.trackName);
    if (t.trackExplicitness === "explicit") tt.appendChild(el("span", "badge", "E"));
    box.append(tt, el("div", "a", t.artistName));
    const done = requested.has(keyOf(t));
    const own = mine.has(keyOf(t));
    if (done) box.appendChild(el("div", "taken", own ? "✓ Ya la pediste: el DJ ya la tiene" : "✓ Otro invitado ya la pidió: el DJ ya la tiene"));
    const b = el("button", done ? "ghost" : null, done ? (own ? "Pedida ✓" : "Ya pedida") : "Incluir"); b.type = "button"; b.dataset.i = i; b.disabled = done;
    li.append(img, box, b); ul.appendChild(li);
  });
}

// Revisa cuáles de los resultados ya están en la lista (sin mostrar la lista ni su orden)
async function markRequested() {
  if (!uid) return;
  const keys = [...new Set(results.map(keyOf))].filter(k => !requested.has(k));
  const snaps = await Promise.all(keys.map(k => getDoc(doc(db, "requests", k)).catch(() => null)));
  let changed = false;
  snaps.forEach((s, i) => { if (s && s.exists()) { requested.add(keys[i]); if ((s.data().voters || []).includes(uid)) mine.add(keys[i]); changed = true; } });
  if (changed) render();
}

$("f").addEventListener("submit", async e => {
  e.preventDefault();
  const term = $("q").value.trim();
  if (term.length < 2) return;
  say("Buscando…"); $("q").blur();
  try {
    results = (await search(term)).filter(t => t.kind === "song");
    render();
    say(results.length ? "Toca «Incluir» en la canción que quieres." : "No encontramos esa canción. Prueba con otro nombre o con el artista.", results.length ? "" : "err");
    markRequested();
  } catch { say("No pudimos buscar ahora. Revisa tu conexión e intenta de nuevo.", "err"); }
});

// ---------- Paso de Instagram (antes del primer pedido) ----------
const IG = String(INSTAGRAM_USER || "").replace(/^@/, "").trim();
const igOn = IG && IG !== "PEGAR_USUARIO_INSTAGRAM";
const IGK = "ptc-ig";
const igDone = () => { try { return localStorage.getItem(IGK) === IG; } catch { return false; } }; // si cambias de usuario, se vuelve a pedir que te sigan
if (igOn) {
  $("igName").textContent = "@" + IG;
  $("igLink").href = "https://www.instagram.com/" + encodeURIComponent(IG) + "/";
  $("igLink").addEventListener("click", () => { setTimeout(() => { $("igOk").disabled = false; }, 1500); });
  $("ig").addEventListener("cancel", e => e.preventDefault()); // no se puede cerrar con Esc / atrás: debe pasar por Instagram
  $("ig").addEventListener("close", () => {
    if ($("ig").returnValue !== "ok") return;
    try { localStorage.setItem(IGK, IG); } catch {}
    openRequest();
  });
}

function openRequest() {
  $("dimg").src = art(current); $("dtitle").textContent = current.trackName; $("dartist").textContent = current.artistName;
  $("dlg").returnValue = "";
  $("dlg").showModal();
}

$("res").addEventListener("click", e => {
  const b = e.target.closest("button[data-i]"); if (!b) return;
  current = results[+b.dataset.i];
  if (igOn && !igDone()) { $("ig").returnValue = ""; $("igOk").disabled = true; $("ig").showModal(); return; }
  openRequest();
});

// ---------- Límite anti-spam ----------
const LS = "ptc-times";
function times() { try { return JSON.parse(localStorage.getItem(LS) || "[]").filter(x => Date.now() - x < LIMIT.minutes * 60000); } catch { return []; } }

// ---------- Enviar pedido ----------
$("dlg").addEventListener("close", async () => {
  if ($("dlg").returnValue !== "ok" || !current) return;
  if (!uid) return say("Aún conectando… intenta en unos segundos.", "err");
  if (!open) return say("El DJ pausó los pedidos por un momento. Intenta más tarde. 🙏", "err");
  const ts = times();
  if (ts.length >= LIMIT.max) {
    const wait = Math.ceil((LIMIT.minutes * 60000 - (Date.now() - ts[0])) / 60000);
    return say(`Ya hiciste ${LIMIT.max} pedidos. Podrás pedir otra en ${wait} min. 😉`, "err");
  }
  const t = current;
  const note = [$("dname").value.trim(), $("dmsg").value.trim()].filter(Boolean).join(" — ").slice(0, 95);
  const key = keyOf(t);
  const ref = doc(db, "requests", key);
  say("Enviando…");
  try {
    const res = await runTransaction(db, async tx => {
      const s = await tx.get(ref);
      if (!s.exists()) {
        tx.set(ref, {
          trackId: t.trackId, title: String(t.trackName).slice(0, 190), artist: String(t.artistName || "").slice(0, 190),
          artwork: art(t).slice(0, 490), explicit: t.trackExplicitness === "explicit", genre: String(t.primaryGenreName || "").slice(0, 60),
          count: 1, voters: [uid], names: note ? [note] : [], status: "pending", firstAt: serverTimestamp(), lastAt: serverTimestamp()
        });
        return "new";
      }
      const d = s.data();
      if (d.voters.includes(uid)) return "dup";
      tx.update(ref, { count: d.count + 1, voters: [...d.voters, uid], names: note ? [...d.names, note] : d.names, lastAt: serverTimestamp() });
      return "vote";
    });
    requested.add(key); mine.add(key);
    $("dmsg").value = "";
    // Buscador en blanco, listo para buscar otra canción
    $("q").value = ""; results = []; render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    // Nunca se dice si ya sonó ni en qué lugar va: solo si alguien más la había pedido.
    if (res === "dup") return say("Ya habías pedido esta canción. ¡El DJ ya la tiene! 👍", "ok");
    if (res === "vote") return say("¡Alguien la pidió justo antes que tú! 🙌 El DJ ya la tiene. Si quieres, elige otra.", "ok");
    localStorage.setItem(LS, JSON.stringify([...ts, Date.now()]));
    say("¡Listo! Tu pedido le llegó al DJ 🎉 Ahora a disfrutar la fiesta 💃🕺", "ok");
  } catch { say("No se pudo agregar. Intenta de nuevo en un momento.", "err"); }
});

// =================== FOTOS Y REELS ===================
const phSay = (t, k = "") => { $("phmsg").textContent = t; $("phmsg").className = "msg " + k; };
const PK = "ptc-ptimes";
let clearedAt = 0; // hora en que el DJ borró todas las fotos (settings/reels.clearedAt)
const ptimes = () => { try { return JSON.parse(localStorage.getItem(PK) || "[]").filter(x => Date.now() - x < PHOTO_LIMIT.minutes * 60000 && x > clearedAt); } catch { return []; } };

// Reduce la foto en el celular antes de subirla (máx. 1280 px, JPEG) para que quepa y suba rápido
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
    const s = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d").drawImage(img, 0, 0, w, h);
    let q = 0.82, data = c.toDataURL("image/jpeg", q);
    while (data.length > 900000 && q > 0.4) { q -= 0.12; data = c.toDataURL("image/jpeg", q); }
    if (data.length > 900000) throw new Error("big");
    return { data, w, h };
  } finally { URL.revokeObjectURL(url); }
}

$("pf").addEventListener("change", async e => {
  const files = [...e.target.files].filter(f => f.type.startsWith("image/")); e.target.value = "";
  if (!files.length) return;
  if (!uid) return phSay("Aún conectando… intenta en unos segundos.", "err");
  const ts = ptimes(), room = PHOTO_LIMIT.max - ts.length;
  if (room <= 0) {
    const wait = Math.ceil((PHOTO_LIMIT.minutes * 60000 - (Date.now() - ts[0])) / 60000);
    return phSay(`Ya subiste ${PHOTO_LIMIT.max} fotos. Podrás subir más en ${wait} min. 😉`, "err");
  }
  const list = files.slice(0, room);
  let ok = 0;
  for (let i = 0; i < list.length; i++) {
    phSay(`Subiendo foto ${i + 1} de ${list.length}…`);
    try {
      const { data, w, h } = await shrink(list[i]);
      const ref = doc(collection(db, "photos"));
      const b = writeBatch(db);
      b.set(ref, { uid, status: "pending", at: serverTimestamp(), w, h });
      b.set(doc(db, "photoData", ref.id), { uid, data });
      await b.commit();
      ts.push(Date.now()); localStorage.setItem(PK, JSON.stringify(ts)); ok++;
    } catch { /* sigue con la siguiente */ }
  }
  if (!ok) return phSay("No se pudo subir la foto. Revisa tu conexión e intenta de nuevo.", "err");
  const extra = files.length > list.length ? ` (solo ${list.length} por ahora: máximo ${PHOTO_LIMIT.max} cada ${PHOTO_LIMIT.minutes} min)` : "";
  phSay(`¡Listo! ${ok === 1 ? "Tu foto se subió" : ok + " fotos se subieron"} 📸 Se está creando el reel; una vez se cargue, lo podrás descargar o compartir.${extra}`, "ok");
});

// Lista de reels: el DJ guarda en settings/reels el orden de las fotos aprobadas
let approved = [];
function renderReels() {
  const n = Math.floor(approved.length / REEL_SIZE), left = REEL_SIZE - (approved.length % REEL_SIZE);
  $("phprog").textContent = `Faltan ${left} foto${left === 1 ? "" : "s"} para el Reel ${n + 1}`;
  const ul = $("reels"); ul.replaceChildren();
  for (let k = n; k >= 1; k--) {
    const li = el("li", "reel");
    li.append(el("span", "rn", `🎬 Reel ${k}`));
    const b = el("button", null, "Ver y compartir"); b.type = "button"; b.dataset.reel = k;
    li.appendChild(b); ul.appendChild(li);
  }
}
onSnapshot(doc(db, "settings", "reels"), s => {
  approved = (s.exists() && s.data().ids) || [];
  const c = s.exists() && s.data().clearedAt; clearedAt = (c && c.toMillis) ? c.toMillis() : 0; // el DJ borró las fotos: el límite vuelve a cero
  renderReels();
}, () => {});
$("phprog").textContent = "Cargando reels…"; // hasta que lleguen los datos (evita mostrar un conteo falso)

const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const canShareFile = f => { try { return !!(navigator.canShare && navigator.canShare({ files: [f] })); } catch { return false; } };
// Ver un reel: primero se elige el estilo (con miniaturas hechas con la primera foto), luego se arma el video
let reelFile = null, reelK = 0, reelSrcs = [], reelBusy = false, thumbs = {};
// Mensaje del reel (config.js → REEL_MESSAGES), repartido entre las fotos con la barra |
// Cambia según el reel Y el estilo: en el mismo reel, cada estilo lleva un mensaje distinto
const reelCaptions = (k, id) => {
  const L = REEL_MESSAGES || []; if (!L.length) return null;
  const s = Math.max(0, TEMPLATES.findIndex(t => t.id === id));
  const m = L[(k - 1 + s) % L.length];
  return m.split("|").map(t => t.trim()).filter(Boolean);
};
const reelOpts = id => ({
  template: id, title: EVENT_NAME.split(" - ")[0].replace(/fiesta/i, "INTEGRACION"), subtitle: REEL_SUBTITLE, // sin "Bienvenidos" ni "Gracias por venir": los reels se publican en redes
  reelNo: reelK, // sin nombre del DJ ni @: los invitados ya lo siguen al pedir su música
  captions: reelCaptions(reelK, id),
  audio: (REEL_AUDIO || {})[id]
});
function resetReelView() {
  const v = $("reelVid"); v.pause(); if (v.src) URL.revokeObjectURL(v.src); v.removeAttribute("src"); v.hidden = true;
  $("reelDown").hidden = true; $("reelShare").hidden = true; $("reelAgain").hidden = true; reelFile = null;
}
function showPicker() {
  resetReelView();
  $("reelBar").parentElement.hidden = true;
  $("reelState").textContent = "Elige el estilo de tu reel 👇";
  const box = $("tplPick"); box.replaceChildren(); box.hidden = false;
  const order = [...TEMPLATES].sort((a, b) => (b.id === REEL_TEMPLATE) - (a.id === REEL_TEMPLATE));
  for (const t of order) {
    const b = el("button"); b.type = "button"; b.dataset.tpl = t.id;
    const img = el("img", "th"); img.alt = ""; img.style.background = `linear-gradient(160deg, ${t.colors.bg2}, ${t.colors.bg} 60%, ${t.colors.accent})`;
    if (thumbs[reelK + t.id]) img.src = thumbs[reelK + t.id];
    b.append(img, el("span", "tn", `${t.emoji} ${t.name}`), el("span", "tt", t.tag));
    box.appendChild(b);
  }
  // miniaturas reales, una a la vez para no trabar el celular
  (async () => {
    for (const t of order) {
      if (thumbs[reelK + t.id] || !$("reelDlg").open || box.hidden) continue;
      try {
        thumbs[reelK + t.id] = await previewReel(reelSrcs, reelOpts(t.id));
        const img = box.querySelector(`button[data-tpl="${t.id}"] img`); if (img) img.src = thumbs[reelK + t.id];
      } catch { /* se queda el degradado */ }
    }
  })();
}
async function buildChosenReel(id) {
  unlockAudio(); // iPhone: el audio debe activarse en el mismo toque, antes de cualquier espera
  if (reelBusy) return; reelBusy = true;
  const t = TEMPLATES.find(x => x.id === id);
  $("tplPick").hidden = true; $("reelBar").parentElement.hidden = false; $("reelBar").style.width = "0%";
  $("reelState").textContent = `Armando tu reel ${t ? t.emoji + " " + t.name : ""}… deja la pantalla encendida 🎬`;
  try {
    const { blob, ext, info } = await makeReel(reelSrcs, { ...reelOpts(id), onProgress: p => { $("reelBar").style.width = Math.round(p * 100) + "%"; } });
    const url = URL.createObjectURL(blob);
    // Tipo limpio (sin ";codecs=..."): si no, el iPhone no deja compartir el archivo
    reelFile = new File([blob], `reel-${reelK}-${id}.${ext}`, { type: ext === "mp4" ? "video/mp4" : "video/webm" });
    $("reelVid").src = url; $("reelVid").hidden = false; $("reelVid").play().catch(() => {});
    const canFile = canShareFile(reelFile);
    $("reelDown").href = url; $("reelDown").download = reelFile.name;
    // En iPhone el enlace de descarga no guarda nada: ahí se guarda desde el menú de compartir ("Guardar video")
    $("reelDown").hidden = IS_IOS && canFile;
    $("reelShare").hidden = !canFile;
    $("reelAgain").hidden = false;
    $("reelBar").style.width = "100%";
    $("reelState").textContent = canFile
      ? (IS_IOS ? "¡Listo! Toca «Guardar o compartir» y elige «Guardar video» para tenerlo en tus Fotos, o envíalo directo a Instagram o WhatsApp 🎶"
                : "¡Listo! Toca «Guardar o compartir» para enviarlo a Instagram o WhatsApp, o «Descargar» para guardarlo en tu celular 🎶")
      : (IS_IOS ? "¡Listo! Mantén presionado el video y elige «Guardar video» 🎶"
                : "¡Listo! Toca «Descargar» y súbelo a tu historia 🎶");
    // Diagnóstico del audio (camino de grabación y nivel), solo para revisar en la consola
    if (info) console.info("reel", info); // diagnóstico solo en la consola (no se muestra al invitado)
  } catch {
    $("reelState").textContent = "No se pudo armar el reel. Intenta de nuevo o prueba otro estilo.";
    $("reelAgain").hidden = false;
  } finally { reelBusy = false; }
}
$("reels").addEventListener("click", async e => {
  const b = e.target.closest("button[data-reel]"); if (!b) return;
  const k = +b.dataset.reel;
  if (!reelSupported()) return phSay("Tu navegador no puede crear videos. Prueba desde Chrome o Safari actualizados.", "err");
  const ids = approved.slice((k - 1) * REEL_SIZE, k * REEL_SIZE);
  reelK = k; reelSrcs = [];
  $("reelTitle").textContent = `Reel ${k}`;
  $("reelState").textContent = "Cargando las fotos…";
  resetReelView(); $("tplPick").hidden = true; $("reelBar").parentElement.hidden = false; $("reelBar").style.width = "0%";
  $("reelDlg").showModal();
  try {
    const snaps = await Promise.all(ids.map(id => getDoc(doc(db, "photoData", id))));
    reelSrcs = snaps.filter(s => s.exists()).map(s => s.data().data);
    if (!reelSrcs.length) throw new Error("empty");
    showPicker();
  } catch {
    $("reelState").textContent = "No se pudieron cargar las fotos. Revisa tu conexión e intenta de nuevo.";
  }
});
$("tplPick").addEventListener("click", e => { const b = e.target.closest("button[data-tpl]"); if (b) buildChosenReel(b.dataset.tpl); });
$("reelAgain").addEventListener("click", () => { if (!reelBusy && reelSrcs.length) showPicker(); });
// Se comparte SOLO el archivo de video (sin título ni enlace): así Instagram, WhatsApp o "Guardar video" reciben el video y no la página
$("reelShare").addEventListener("click", async () => {
  if (!reelFile) return;
  try { await navigator.share({ files: [reelFile] }); }
  catch (err) {
    if (err && err.name === "AbortError") return; // la persona cerró el menú
    $("reelDown").hidden = false; $("reelDown").click(); // si el celular no dejó compartir, se descarga
  }
});
$("reelDlg").addEventListener("close", () => { resetReelView(); $("tplPick").hidden = true; reelSrcs = []; });
