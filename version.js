// Si el celular tiene guardada una versión vieja de la página, abre la nueva.
// Al publicar cambios: subir el número en version.txt y en todos los ?v=
(() => {
  if (/[?&](code|error)=/.test(location.search)) return; // volviendo de Spotify: no interrumpir
  const mine = +(document.currentScript.src.split("v=")[1] || 0);
  fetch("version.txt?t=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.text() : "").then(t => {
    const last = +t.trim();
    if (last > mine && !location.search.includes("v=" + last)) location.replace(location.pathname + "?v=" + last);
  }).catch(() => {});
})();
