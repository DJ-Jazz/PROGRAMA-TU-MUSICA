// Compara una canción pedida (título + artista) con los nombres de archivo de la música del DJ.
// Resultado: { level: "si" | "quiza" | "no", file, files }
const strip = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/['´`’‘]/g, "");
const toks = s => strip(s).replace(/&/g, " y ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const clean = s => String(s || "").replace(/[([][^)\]]*[)\]]/g, " ").replace(/\s[-–]\s.*$/, " ").replace(/\b(feat|ft|featuring)\b.*$/i, " ");
const NOISE = new Set("official video oficial audio lyric lyrics letra hd hq 4k original mix extended remix remastered remaster master version from youtube www com clip officiel visualizer en vivo live edit radio con la el los las de y ft feat".split(" "));
const ART = new Set(["the", "los", "las", "el", "la"]); // artículos del nombre del artista
// Palabras que muchos artistas comparten: no sirven para reconocer a uno
const GEN = new Set("grupo orquesta orchestra sonora conjunto banda combo gran hermanos hermano hmnos hnos brothers brother band trio duo sexteto super internacional colombia oficial music musica featuring varios artistas".split(" "));
// Pistas que no son la canción completa o normal
const ODD = /sin voz|instrumental|karaoke|acapella|acapela|pista|transicion|elevador|elevator|sampler|loop|\bintro\b/;

function near(a, b) { // iguales, o con una sola letra de diferencia en palabras largas
  if (a === b) return true;
  if (a.length < 5 || b.length < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const A = a.slice(i), B = b.slice(i);
  return A.slice(1) === B.slice(1) || A === B.slice(1) || A.slice(1) === B || (A[0] === B[1] && A[1] === B[0] && A.slice(2) === B.slice(2));
}
function find(words, list) { // posición donde aparece la frase completa, o -1
  if (!words.length) return -1;
  for (let i = 0; i + words.length <= list.length; i++) if (words.every((w, k) => near(w, list[i + k]))) return i;
  return -1;
}
export function makeIndex(paths) {
  return paths.map(p => {
    const parts = p.split(/[\\/]/), base = parts.pop().replace(/\.[a-z0-9]{2,4}$/i, "");
    return { p, name: base, t: toks(base.replace(/^\s*\d{1,3}\s*[.\-_ ]\s*/, "")), dir: toks(parts.slice(-2).join(" ")), segs: base.replace(/^\s*\d{1,3}\s*[.\-_ ]\s*/, "").split(/\s*[-–_]\s+|\s+[-–_]\s*/).map(x => toks(clean(x)).join(" ")), odd: ODD.test(strip(p)) };
  });
}
export function matchSong(index, title, artist) {
  let tt = toks(clean(title)); if (!tt.length) tt = toks(title);
  const arts = String(artist || "").split(/,|&|\bfeat\.?\b|\bft\.?\b|\s[xy]\s|\/|\bcon\b/i).map(a => toks(a).filter(w => !ART.has(w))).filter(a => a.length);
  const whole = toks(artist).filter(w => !ART.has(w)); if (whole.length) arts.push(whole);
  // Palabras propias del artista: «The Lebron Brothers» y «Los Hermanos Lebron» comparten «lebron»
  const own = arts.map(a => a.filter(w => w.length >= 4 && !GEN.has(w))).filter(a => a.length);
  const same = list => { // 1: es el artista · 0.5: solo coincide una parte del nombre · 0: no
    if (arts.some(a => find(a, list) >= 0)) return 1;
    const j = list.join(""); if (arts.some(a => a.join("").length >= 6 && j.includes(a.join("")))) return 1; // «D' León» = «D'León»
    const part = Math.max(0, ...own.map(a => a.filter(w => list.some(x => near(w, x))).length / a.length));
    return part === 1 ? 1 : part >= .5 ? .5 : 0;
  };
  const phrase = tt.join(" "), hits = [];
  for (const f of index) {
    const i = find(tt, f.t); if (i < 0) continue;
    const rest = f.t.filter((w, k) => k < i || k >= i + tt.length);
    const byName = same(rest), byDir = !byName && arts.some(a => find(a, f.dir) >= 0);
    const extra = rest.filter(w => !NOISE.has(w) && !/^\d+$/.test(w)).length;
    let s;
    // Título de una palabra dentro de otro título más largo («Amor» en «Burbujas de amor»): no es seguro
    const loose = tt.length === 1 && f.segs.length > 1 && !f.segs.includes(phrase);
    if (byName === 1 || byDir) s = f.odd || loose ? 45 : 100;
    else if (byName && !f.odd && !loose) s = 60;
    else if (!extra && !f.odd) s = 50;                       // el archivo solo trae el título
    else if (!f.odd && (tt.length >= 3 || (tt.length === 2 && f.segs.includes(phrase)))) s = 40; // mismo título, otro artista en el nombre
    else continue;
    s -= Math.min(extra, 15) * .5; if (/remix|mix\b|version/.test(strip(f.name))) s -= 3;
    hits.push({ s, f });
  }
  if (!hits.length) return { level: "no", file: "", files: [] };
  const top = hits.reduce((m, h) => h.s > m.s ? h : m); // files: las copias igual de buenas
  return { level: top.s >= 80 ? "si" : "quiza", file: top.f.p, files: hits.filter(h => h.s >= top.s - 1).map(h => h.f.p) };
}
