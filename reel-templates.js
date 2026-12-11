// Plantillas de reels de PROGRAMA TU MUSICA.
// Cada plantilla es solo datos: el motor (reel.js) la interpreta.
// Para crear una nueva, copia una existente, cambia el id y ajusta los valores.
//
//  bpm          tempo base: todos los cortes, golpes y textos caen en estos tiempos
//  introBeats   tiempos que dura la portada; outroBeats: tiempos del cierre
//  pattern      tiempos que dura cada foto (se repite en ciclo), ej. [4, 2, 2]
//  transBeats   duración de cada transición, en tiempos
//  layout       "full" (foto a pantalla completa) o "polaroid" (foto en tarjeta sobre fondo de color)
//  motions      movimiento de cámara de cada foto: zoomIn, zoomOut, panL, panR, panUp, tilt, punch, sway,
//               velocity (acelera de golpe en cada pulso y frena, con desenfoque de zoom)
//  transitions  entre fotos: fade, whip, zoom, spin, iris, bars, leak, glitch, slideUp, slideL, pop, blur, (CapCut) zoomIn, pushBlur, flip3d, shakeCut, filmBurn, lightSweep, starWipe, pixel, spinBlur, stretch,
//               cube (cubo 3D), slash (corte diagonal con luz), split (se parte en dos), flash (destello blanco)
//  accents      efectos en cada golpe: punch (zoom), shake (temblor px), rgb (separación de color px),
//               jump (salto px), flashOnCut (destello blanco al cortar, 0..1), zoomBlur (desenfoque de zoom, 0..0.1)
//  overlays     capas encima: sparks, leaks, vignette, grain, eq, confetti, bokeh, letterbox, goldFrame
//  grade        corrección de color de las fotos: contrast, sat, warm, lift
//  text         estilo de títulos (rise, pop, stamp, glitch, fadeup) y frases que salen con cada foto;
//               "kinetic" = palabra por palabra al ritmo, con la palabra actual resaltada

export const TEMPLATES = [
  {
    id: "gala", name: "Gala dorada", tag: "Elegante", emoji: "✨",
    bpm: 112, introBeats: 6, outroBeats: 8, pattern: [4], transBeats: 1,
    layout: "full",
    colors: { bg: "#0a0a0a", bg2: "#1a1408", text: "#f5efe2", accent: "#ffc21a", accent2: "#ffe7a3", soft: "#cfc6b3" },
    fonts: { title: "800 {s}px Archivo", body: "600 {s}px Archivo", script: "italic 700 {s}px 'Playfair Display'" },
    grade: { contrast: 1.08, sat: 1.04, warm: 0.07 },
    motions: ["zoomIn", "panR", "zoomOut", "panL", "tilt"],
    transitions: ["starWipe", "filmBurn", "zoomIn", "lightSweep", "flip3d", "filmBurn", "starWipe"],
    accents: { punch: 0.02, flashOnCut: 0.22 },
    overlays: ["sparks", "leaks", "vignette", "goldFrame"],
    text: {
      intro: "rise", style: "rise", font: "script", size: 66, y: 0.87, color: "text", glow: "rgba(255,194,26,.55)",
      caps: ["Una noche", "para recordar", "Brindemos", "por lo que viene", "Juntos", "celebramos", "este gran año", "¡Salud! 🥂"]
    },
    outro: ["¡Gracias", "por venir!"]
  },
  {
    id: "viral", name: "Viral", tag: "Tendencia", emoji: "🔥",
    bpm: 120, introBeats: 6, outroBeats: 8, pattern: [4, 4, 2, 2, 4], transBeats: 0.75,
    layout: "full",
    colors: { bg: "#000000", bg2: "#1a0010", text: "#ffffff", accent: "#ffe600", accent2: "#ff2e63", soft: "#d6d6d6" },
    fonts: { title: "900 {s}px Archivo", body: "800 {s}px Archivo", script: "italic 700 {s}px 'Playfair Display'" },
    grade: { contrast: 1.15, sat: 1.12, warm: 0.02 },
    motions: ["velocity", "velocity", "punch", "velocity", "zoomOut"],
    transitions: ["pushBlur", "shakeCut", "flip3d", "zoomIn", "pixel", "slash", "spinBlur"],
    accents: { punch: 0.05, shake: 10, rgb: 10, zoomBlur: 0.035, flashOnCut: 0.3 },
    overlays: ["grain", "vignette"],
    text: {
      intro: "stamp", style: "kinetic", font: "title", size: 76, y: 0.87, stroke: 6, strokeColor: "rgba(0,0,0,.9)", color: "text", glow: "rgba(0,0,0,.5)",
      caps: ["Esta noche", "es nuestra", "Todos", "a bailar", "Que no", "pare", "La mejor", "integración 🔥"]
    },
    outro: ["¡Gracias", "por venir!"]
  },
  {
    id: "club", name: "Club energía", tag: "Energético", emoji: "⚡",
    bpm: 124, introBeats: 8, outroBeats: 8, pattern: [4, 2, 2, 4], transBeats: 0.5,
    layout: "full",
    colors: { bg: "#050508", bg2: "#12001a", text: "#ffffff", accent: "#00e5ff", accent2: "#ff2bd6", soft: "#b9c3d6" },
    fonts: { title: "800 {s}px Archivo", body: "800 {s}px Archivo", script: "800 {s}px Archivo" },
    grade: { contrast: 1.18, sat: 1.15, warm: -0.03 },
    motions: ["punch", "velocity", "panL", "punch", "velocity"],
    transitions: ["glitch", "shakeCut", "pushBlur", "zoomIn", "spinBlur", "pixel"],
    accents: { punch: 0.07, shake: 18, rgb: 16, zoomBlur: 0.025, flashOnCut: 0.4 },
    overlays: ["grain", "eq", "vignette"],
    text: {
      intro: "glitch", style: "stamp", font: "title", size: 80, y: 0.87, stroke: 5, strokeColor: "rgba(0,0,0,.85)", color: "text", glow: "rgba(0,229,255,.7)", byBeat: true,
      caps: ["La integración", "no para", "Manos", "arriba", "Puro", "sabor", "Que siga", "¡Dale! 🔥"]
    },
    outro: ["¡Gracias", "por venir!"]
  },
  {
    id: "tropical", name: "Tropical Cali", tag: "Alegre", emoji: "🌴",
    bpm: 96, introBeats: 6, outroBeats: 8, pattern: [4], transBeats: 1,
    layout: "polaroid",
    colors: { bg: "#ff5a36", bg2: "#ffb000", text: "#ffffff", accent: "#fff3b0", accent2: "#00c2a8", soft: "#fff0d6", ink: "#2b160c" },
    fonts: { title: "800 {s}px Archivo", body: "800 {s}px Archivo", script: "italic 700 {s}px 'Playfair Display'" },
    grade: { contrast: 1.06, sat: 1.18, warm: 0.05 },
    motions: ["sway", "zoomIn", "sway", "zoomOut", "sway"],
    transitions: ["stretch", "pop", "flip3d", "pushBlur", "starWipe", "zoomIn"],
    accents: { punch: 0.035, jump: 16, flashOnCut: 0.15 },
    overlays: ["confetti"],
    text: {
      intro: "pop", style: "pop", font: "body", size: 60, color: "ink",
      caps: ["¡Qué viva", "la integración!", "Sabor", "y alegría", "Cali", "se goza", "¡A bailar!", "¡A gozar! 🎉"]
    },
    outro: ["¡Gracias", "por venir!"]
  },
  {
    id: "recuerdos", name: "Recuerdos", tag: "Romántico", emoji: "💛",
    bpm: 84, introBeats: 6, outroBeats: 7, pattern: [4], transBeats: 2,
    layout: "full",
    colors: { bg: "#120d0c", bg2: "#2a1914", text: "#fff6ec", accent: "#f3c6a5", accent2: "#ffe2cf", soft: "#d9c5b5" },
    fonts: { title: "italic 700 {s}px 'Playfair Display'", body: "600 {s}px Archivo", script: "italic 700 {s}px 'Playfair Display'" },
    grade: { contrast: 0.94, sat: 0.82, warm: 0.1, lift: 0.06 },
    motions: ["zoomIn", "zoomOut", "panUp", "zoomIn", "tilt"],
    transitions: ["filmBurn", "lightSweep", "blur", "filmBurn", "zoomIn", "lightSweep"],
    accents: {},
    overlays: ["bokeh", "leaks", "grain", "vignette", "letterbox"],
    text: {
      intro: "fadeup", style: "fadeup", font: "script", size: 64, y: 0.87, color: "text", glow: "rgba(0,0,0,.6)",
      caps: ["Momentos", "que se quedan", "Risas", "y abrazos", "Un año", "de historias", "juntos", "Esta noche ♡"]
    },
    outro: ["Gracias", "por compartirlo"]
  }
];

export const getTemplate = id => TEMPLATES.find(t => t.id === id) || TEMPLATES[0];
