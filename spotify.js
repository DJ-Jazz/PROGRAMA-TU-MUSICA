// Conexión con Spotify (solo para el panel del DJ).
// Usa el flujo PKCE: no necesita contraseña ni "client secret"; solo el Client ID de tu app de Spotify.
import { SPOTIFY_CLIENT_ID, COUNTRY } from "./config.js?v=42";

const K = "ptc-sp";                       // tokens guardados en este navegador
const KV = "ptc-sp-verifier";
// Permisos: cola del Jam + leer tus playlists y cambiarles la portada (botón «Portadas de la fiesta»)
const SCOPES = "user-modify-playback-state user-read-playback-state playlist-read-private ugc-image-upload playlist-modify-private playlist-modify-public";
const redirectUri = () => location.origin + location.pathname;

export const spEnabled = () => !!(SPOTIFY_CLIENT_ID && SPOTIFY_CLIENT_ID.trim());
const load = () => { try { return JSON.parse(localStorage.getItem(K) || "null"); } catch { return null; } };
const save = t => localStorage.setItem(K, JSON.stringify(t));
export const spConnected = () => !!load();
export const spDisconnect = () => localStorage.removeItem(K);

function rand(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, b => ("0" + b.toString(16)).slice(-2)).join(""); }
async function challenge(v) {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v));
  return btoa(String.fromCharCode(...new Uint8Array(h))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function spConnect() {
  const verifier = rand(48);
  localStorage.setItem(KV, verifier);
  const p = new URLSearchParams({
    client_id: SPOTIFY_CLIENT_ID.trim(), response_type: "code", redirect_uri: redirectUri(),
    scope: SCOPES, code_challenge_method: "S256", code_challenge: await challenge(verifier)
  });
  location.href = "https://accounts.spotify.com/authorize?" + p;
}

async function token(body) {
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: SPOTIFY_CLIENT_ID.trim(), ...body })
  });
  if (!r.ok) throw new Error("token");
  const d = await r.json();
  const old = load() || {};
  save({ access: d.access_token, refresh: d.refresh_token || old.refresh, exp: Date.now() + (d.expires_in - 60) * 1000, scope: d.scope || old.scope || "" });
}

// Al volver de Spotify con ?code=... cambia el código por los tokens. Devuelve "ok", "error" o null.
export async function spHandleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") && !q.has("error")) return null;
  history.replaceState(null, "", redirectUri());
  if (q.has("error")) return "error";
  try {
    await token({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: redirectUri(), code_verifier: localStorage.getItem(KV) || "" });
    localStorage.removeItem(KV);
    return "ok";
  } catch { return "error"; }
}

async function access() {
  const t = load(); if (!t) throw Object.assign(new Error("login"), { code: "login" });
  if (Date.now() < t.exp) return t.access;
  try { await token({ grant_type: "refresh_token", refresh_token: t.refresh }); return load().access; }
  catch { spDisconnect(); throw Object.assign(new Error("login"), { code: "login" }); }
}

async function api(path, opts = {}) {
  const r = await fetch("https://api.spotify.com/v1" + path, { ...opts, headers: { Authorization: "Bearer " + await access(), ...(opts.headers || {}) } });
  if (r.status === 401) { spDisconnect(); throw Object.assign(new Error("login"), { code: "login" }); }
  return r;
}

const clean = s => String(s || "").replace(/\s*[\(\[].*?[\)\]]/g, "").split(" - ")[0].trim();

// Busca la canción en Spotify y la agrega a la cola (la del Jam si tu cuenta es la anfitriona).
export async function spQueue(title, artist) {
  const tries = [`track:${clean(title)} artist:${clean(artist).split(/,|&| y | feat/i)[0]}`, `${clean(title)} ${clean(artist)}`];
  let track = null, lastErr = 0; const diag = [];
  for (const q of tries) {
    for (const mk of [`&market=${COUNTRY}`, ""]) {
      const r = await api(`/search?type=track&limit=5${mk}&q=${encodeURIComponent(q)}`);
      if (!r.ok) {
        lastErr = r.status;
        let why = ""; try { why = (await r.json()).error?.message || ""; } catch {}
        diag.push(`${r.status}${why ? " " + why : ""}`); continue;
      }
      const d = await r.json();
      const items = (d.tracks?.items || []).filter(Boolean);
      diag.push(`${r.status}/${items.length}`);
      track = items.find(t => t.uri || t.id);
      if (track) { if (!track.uri) track.uri = "spotify:track:" + track.id; break; }
    }
    if (track) break;
  }
  console.log("Spotify búsqueda:", tries, diag);
  if (!track && lastErr) throw Object.assign(new Error("search"), { code: "search", status: lastErr, diag: diag.join(", ") });
  if (!track) throw Object.assign(new Error("notfound"), { code: "notfound", diag: diag.join(", ") });
  const r = await api(`/me/player/queue?uri=${encodeURIComponent(track.uri)}`, { method: "POST" });
  if (r.status === 404) throw Object.assign(new Error("nodevice"), { code: "nodevice" });
  if (r.status === 403) throw Object.assign(new Error("premium"), { code: "premium" });
  if (!r.ok) throw Object.assign(new Error("fail"), { code: "fail" });
  return { name: track.name, artist: (track.artists || []).map(a => a.name).join(", ") };
}

// Ordena una playlist tuya según una lista de nombres de canciones (las demás quedan al final, en su orden).
// Spotify renombró /tracks a /items en 2026: se prueba /items y, si no existe, /tracks.
const keyName = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
async function plApi(id, rest, opts) {
  let r = await api(`/playlists/${id}/items${rest}`, opts);
  if (r.status === 404 || r.status === 405) r = await api(`/playlists/${id}/tracks${rest}`, opts);
  return r;
}
// Canciones de una playlist: [{ k: nombre normalizado, uri }]
async function plItems(id) {
  const out = [];
  for (let off = 0; ; off += 100) {
    const r = await plApi(id, `?limit=100&offset=${off}`);
    if (!r.ok) throw Object.assign(new Error("list"), { code: "list", status: r.status });
    const d = await r.json();
    (d.items || []).forEach(it => { const t = it.track || it.item || {}; out.push({ k: keyName(t.name), uri: t.uri }); });
    if (!d.next) break;
  }
  return out;
}
// Pasa canciones de una playlist a otra: primero las agrega en la de destino (al final) y luego
// las quita de la de origen, así nunca se pierden. Si ya se movieron antes, no hace nada.
export async function spMove(fromId, toId, names) {
  const src = await plItems(fromId), dst = await plItems(toId);
  const pick = [], missing = [];
  names.forEach(n => {
    const k = keyName(n), s = src.find(x => x.k === k && x.uri);
    if (s) pick.push(s); else if (!dst.some(x => x.k === k)) missing.push(n);
  });
  const add = pick.filter(p => !dst.some(x => x.uri === p.uri));
  const json = { "Content-Type": "application/json" };
  if (add.length) {
    const r = await plApi(toId, "", { method: "POST", headers: json, body: JSON.stringify({ uris: add.map(p => p.uri) }) });
    if (!r.ok) throw Object.assign(new Error("add"), { code: "add", status: r.status });
  }
  if (pick.length) {
    let r = await plApi(fromId, "", { method: "DELETE", headers: json, body: JSON.stringify({ items: pick.map(p => ({ uri: p.uri })) }) });
    if (r.status === 400) r = await plApi(fromId, "", { method: "DELETE", headers: json, body: JSON.stringify({ tracks: pick.map(p => ({ uri: p.uri })) }) });
    if (!r.ok) throw Object.assign(new Error("remove"), { code: "remove", status: r.status });
  }
  return { moved: pick.length, missing };
}

export async function spReorder(id, order, onStep) {
  const cur = (await plItems(id)).map(x => x.k);
  let snap = null;
  // Posición final deseada: cada nombre toma la primera canción que coincida y no se haya usado
  const ids = cur.map((k, i) => i), used = new Set(), target = [], missing = [];
  order.forEach(n => {
    const k = keyName(n), j = ids.find(i => !used.has(i) && cur[i] === k);
    if (j === undefined) missing.push(n); else { used.add(j); target.push(j); }
  });
  ids.forEach(i => { if (!used.has(i)) target.push(i); });
  // Mover una a una: la que va en la posición p se trae desde donde esté
  const now = ids.slice(); let moves = 0;
  for (let p = 0; p < target.length; p++) {
    const from = now.indexOf(target[p]);
    if (from === p) continue;
    onStep && onStep(p + 1, target.length);
    const body = { range_start: from, insert_before: p, range_length: 1 };
    if (snap) body.snapshot_id = snap;
    const r = await plApi(id, "", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) throw Object.assign(new Error("move"), { code: "move", status: r.status });
    try { snap = (await r.json()).snapshot_id || snap; } catch {}
    now.splice(p, 0, now.splice(from, 1)[0]); moves++;
    await new Promise(res => setTimeout(res, 250));
  }
  return { moves, missing, total: cur.length };
}

// ¿La conexión actual ya tiene permiso para cambiar portadas? (las conexiones viejas no lo tienen)
export const spCanCovers = () => { const t = load(); return !!(t && /ugc-image-upload/.test(t.scope || "")); };

// Pone la misma portada (JPEG en base64, máx. 256 KB) a todas tus playlists cuyo nombre cumpla «match».
export async function spSetCovers(match, jpegB64, onStep) {
  const me = await (await api("/me")).json();
  const mine = [];
  for (let url = "/me/playlists?limit=50"; url;) {
    const r = await api(url); if (!r.ok) throw Object.assign(new Error("list"), { code: "list", status: r.status });
    const d = await r.json();
    (d.items || []).forEach(p => { if (p && p.owner && p.owner.id === me.id && match.test(p.name || "")) mine.push(p); });
    url = d.next ? d.next.replace("https://api.spotify.com/v1", "") : null;
  }
  const done = [], failed = [];
  for (const p of mine) {
    onStep && onStep(p.name, done.length + failed.length + 1, mine.length);
    let ok = false;
    for (let i = 0; i < 3 && !ok; i++) {
      const r = await api(`/playlists/${p.id}/images`, { method: "PUT", headers: { "Content-Type": "image/jpeg" }, body: jpegB64 });
      ok = r.ok || r.status === 202;
      if (!ok) await new Promise(res => setTimeout(res, r.status === 429 ? 3000 : 800));
    }
    (ok ? done : failed).push(p.name);
    await new Promise(res => setTimeout(res, 500));
  }
  return { done, failed };
}
