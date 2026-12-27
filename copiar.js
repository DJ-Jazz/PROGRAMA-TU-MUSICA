// Copia a una carpeta del computador las canciones pedidas que el DJ tiene en su unidad.
// Usa los permisos de carpetas de Chrome/Edge. Nunca borra ni reemplaza archivos.
const idb = () => new Promise((ok, ko) => { const r = indexedDB.open("ptc-carpetas", 1); r.onupgradeneeded = () => r.result.createObjectStore("h"); r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
export async function saveDir(key, h) { try { const d = await idb(); await new Promise((ok, ko) => { const t = d.transaction("h", "readwrite"); t.objectStore("h").put(h, key); t.oncomplete = ok; t.onerror = ko; }); } catch {} }
export async function loadDir(key) { try { const d = await idb(); return await new Promise((ok, ko) => { const r = d.transaction("h").objectStore("h").get(key); r.onsuccess = () => ok(r.result || null); r.onerror = ko; }); } catch { return null; } }
export async function allowed(h, mode) {
  if (!h) return false;
  if (!h.queryPermission) return true;
  return await h.queryPermission({ mode }) === "granted" || await h.requestPermission({ mode }) === "granted";
}
async function open(src, path) { // src: carpeta de la unidad, o Map ruta -> File
  if (src instanceof Map) return src.get(path) || null;
  const parts = path.split("/"), name = parts.pop(); let d = src;
  for (const p of parts) d = await d.getDirectoryHandle(p);
  return (await d.getFileHandle(name)).getFile();
}
async function sizeIn(dst, name) { try { return (await (await dst.getFileHandle(name)).getFile()).size; } catch (e) { if (e.name === "NotFoundError") return -1; throw e; } }

// songs: [{ title, files: [rutas posibles] }]  →  { copied, had, failed } (listas de títulos)
export async function copySongs(songs, src, dst, onStep = () => {}) {
  const out = { copied: [], had: [], failed: [] };
  for (const [i, s] of songs.entries()) {
    onStep(i + 1, songs.length, s.title);
    try {
      // Si ya está alguna de sus copias, no se repite
      let have = false; for (const p of s.files) if (await sizeIn(dst, p.split("/").pop()) > 0) { have = true; break; }
      if (have) { out.had.push(s.title); continue; }
      // Entre copias iguales de buenas, la de mayor tamaño suele ser la de mejor calidad
      let best = null, path = "";
      for (const p of s.files) { try { const f = await open(src, p); if (f && f.size && (!best || f.size > best.size)) { best = f; path = p; } } catch {} }
      if (!best) { out.failed.push(s.title); continue; }
      const name = path.split("/").pop(), h = await dst.getFileHandle(name, { create: true });
      try { const w = await h.createWritable(); await w.write(best); await w.close(); if (await sizeIn(dst, name) !== best.size) throw new Error("incompleta"); }
      catch (e) { try { await dst.removeEntry(name); } catch {} throw e; } // solo quita la copia incompleta que acaba de crear
      out.copied.push(s.title);
    } catch { out.failed.push(s.title); }
  }
  return out;
}
