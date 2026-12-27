import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, doc, getDoc, runTransaction, serverTimestamp, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, DJ_NAME, EVENT_NAME, LIMIT, COUNTRY, INSTAGRAM_USER } from "./config.js?v=51";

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
