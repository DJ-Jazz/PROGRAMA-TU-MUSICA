// ==== CONFIGURACIÓN DE LA APP "PROGRAMA TU MUSICA" ====
// 1) Pega aquí los datos de tu proyecto de Firebase
//    (Consola de Firebase → Configuración del proyecto → Tus apps → SDK setup → Config).
//    Estos datos NO son contraseñas: identifican tu proyecto. La seguridad la dan las reglas.
export const firebaseConfig = {
  apiKey: "AIzaSyAS52UBVVVLQKY9bTu-j-4tEthXw9V1Od0",
  authDomain: "programa-tu-cancion.firebaseapp.com",
  projectId: "programa-tu-cancion",
  storageBucket: "programa-tu-cancion.firebasestorage.app",
  messagingSenderId: "181363061725",
  appId: "1:181363061725:web:ba7c2c3b6fc7fcc4937c34"
};

// 2) Textos que ven los invitados
export const DJ_NAME = "Dj Jazz";                    // Tu nombre artístico
export const EVENT_NAME = "FIESTA DIVISION FISCALIZACION EXTENSIVA - BIENVENID@S";  // Nombre del evento

// Instagram del DJ (sin @). Antes de su primer pedido, el invitado pasa por tu perfil.
// Déjalo vacío ("") para desactivar este paso.
export const INSTAGRAM_USER = "dj_jazz_cali";

// 3) Límite de pedidos por celular (anti-spam)
export const LIMIT = { max: 3, minutes: 10 };      // 3 pedidos cada 10 minutos

// 4) País del catálogo de búsqueda (CO = Colombia)
export const COUNTRY = "CO";

// Reels de fotos: cuántas fotos aprobadas forman un reel, y texto bajo el título
export const REEL_SIZE = 8;
export const REEL_SUBTITLE = "Cali · Diciembre 2026";
export const PHOTO_LIMIT = { max: 8, minutes: 10 };   // fotos por celular cada 10 minutos

// Estilo de reel que aparece primero en el selector: "gala", "club", "tropical" o "recuerdos"
export const REEL_TEMPLATE = "gala";

// Mensajes de los reels: el Reel 1 usa el mensaje 1, el Reel 2 el mensaje 2, y así en ciclo.
// Cada mensaje se reparte entre las fotos: la barra | separa lo que aparece con cada foto (8 partes = 8 fotos).
export const REEL_MESSAGES = [
  "Se va el 2026 | y nos deja | los mejores recuerdos | juntos. | ¡Que el 2027 | venga cargado de alegría, | unión y nuevos momentos | para celebrar!",
  "¡Modo diciembre | activado! | Despidiendo el 2026 | con la mejor energía | y listos | para todo lo bueno | que trae | el nuevo año.",
  "Que en este 2027 | nunca falten | los motivos | para brindar, | la salud | y los buenos momentos. | ¡Viva la | integración!",
  "Cerrando el 2026 | como se debe: | con muchas risas | y la mejor | compañía. | ¡Que venga | un 2027 | inolvidable!"
];
// Música opcional dentro del reel, por estilo. Sube el archivo (mp3 o m4a) a la carpeta de la app.
//  start = segundo de la canción donde empieza el reel (ej. el drop); bpm = tempo exacto (opcional, si no se detecta solo); near = tempo aproximado, se afina solo.
//  Ojo: Instagram puede silenciar videos con música protegida; usa pistas propias o libres.
//  Ejemplo: export const REEL_AUDIO = { club: { src: "audio/mi-drop.mp3", start: 32, bpm: 124 } };
export const REEL_AUDIO = {
  gala:      { src: "audio/gala.mp3",     start: 0, near: 108 },  // Pascua de Navidad (recortada desde el segundo 1)
  viral:     { src: "audio/viral.mp3",    start: 0 },  // Salsa & Dancehall 2025 (desde el segundo 30)
  club:      { src: "audio/club.mp3",     start: 0 },  // Michael Bibi - La Murga (desde el segundo 23)
  tropical:  { src: "audio/tropical.mp3", start: 0, near: 102 },  // Cali Ají - Grupo Niche (desde el segundo 1)
  recuerdos: { src: "audio/gala.mp3",     start: 0, near: 108 }   // Pascua de Navidad
};

// 5) Spotify (opcional): Client ID de tu app en developer.spotify.com.
//    Sirve para el botón "Enviar al Jam" del panel del DJ. Déjalo vacío ("") para ocultarlo.
//    El Client ID no es una contraseña; NUNCA pegues aquí el "Client secret".
export const SPOTIFY_CLIENT_ID = "704f2f53af504b3e99e337a3b83695c0";

// 6) Orden de las playlists de la fiesta (botón «🔀 Ordenar playlists» del panel del DJ).
//    Clave: el ID de la playlist (lo que va después de /playlist/ en el enlace). Valor: los nombres
//    de las canciones en el orden en que deben sonar. Las que no estén en la lista quedan al final.
// Antes de ordenar, el botón pasa canciones de una playlist a otra (se agregan en la de destino y
// después se quitan de la de origen). Si ya se pasaron, no hace nada.
export const PLAYLIST_MOVES = [
  {
    // Las 6 salsas movidas que pidieron los invitados: no van en el almuerzo, abren la Salsa Bailata
    name: "6 salsas movidas: INTRO → Salsa Bailata",
    from: "0fRbUVRX7cEtIFKdtfE6C0", to: "0UQBok7Rjm17tAlKEGsXxC",
    songs: ["Regresa Ya", "Cometas", "Rupelto Mena", "Una Aventura", "Amor De Primavera", "La Negra No Quiere"]
  }
];

export const PLAYLIST_ORDERS = {
  // Party Exten INTRO · 10 dic 2026 · desde la 1:00 p.m. (llegada y almuerzo), ~51 min
  "0fRbUVRX7cEtIFKdtfE6C0": {
    name: "Party Exten INTRO",
    order: [
      "La Puerta De Alcalá", "Corazón Embustero", "Te Propongo", "Tu Y Yo",
      "Como una Hoguera - Salsa", "Y Qué Me Pasa - Salsa", "Vine a Buscarte", "Me Voy", "Déjame",
      "Aires De Navidad", "Navidad"
    ]
  },
  // Party Exten - Salsa Bailata: arranca con las 6 movidas de los invitados; el resto sigue en su orden
  "0UQBok7Rjm17tAlKEGsXxC": {
    name: "Party Exten - Salsa Bailata",
    order: ["Regresa Ya", "Cometas", "Rupelto Mena", "Una Aventura", "Amor De Primavera", "La Negra No Quiere"]
  }
};
