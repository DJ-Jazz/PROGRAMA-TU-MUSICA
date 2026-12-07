// Conexión con Spotify (solo para el panel del DJ).
// Usa el flujo PKCE: no necesita contraseña ni "client secret"; solo el Client ID de tu app de Spotify.
import { SPOTIFY_CLIENT_ID, COUNTRY } from "./config.js?v=23";

const K = "ptc-sp";                       // tokens guardados en este navegador
const KV = "ptc-sp-verifier";
const SCOPES = "user-modify-playback-state user-read-playback-state";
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
  save({ access: d.access_token, refresh: d.refresh_token || old.refresh, exp: Date.now() + (d.expires_in - 60) * 1000 });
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
