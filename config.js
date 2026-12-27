// ==== CONFIGURACIÓN DE LA APP "MODO FERIA" ====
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
export const EVENT_NAME = "MODO FERIA";  // Nombre del evento

// Instagram del DJ (sin @). Antes de su primer pedido, el invitado pasa por tu perfil.
// Déjalo vacío ("") para desactivar este paso.
export const INSTAGRAM_USER = ""; // vacío: no se pide seguir a nadie antes de pedir canción (las cuentas van en la pantalla del sorteo)

// Sorteo (pantalla que abre el QR): cuentas de Instagram que hay que seguir, sin @
export const FERIA_USERS = ["avcmusic_org", "dj_jazz_cali", "aldana_avc"];
// Empresas aliadas: salen debajo, con su propio título
export const FERIA_ALIADOS = ["decalasercolombia", "visitracksas"];

// Dirección que lleva el QR del panel: directo a la app (el aviso impreso anterior usa https://rb.gy/9t14ru?rb.src=QR)
export const QR_URL = "https://dj-jazz.github.io/PROGRAMA-TU-MUSICA/";

// 3) Límite de pedidos por celular (anti-spam)
export const LIMIT = { max: 3, minutes: 10 };      // 3 pedidos cada 10 minutos

// 4) País del catálogo de búsqueda (CO = Colombia)
export const COUNTRY = "CO";

// Solo lo usa la sección de fotos del panel del DJ, que está oculta
export const REEL_SIZE = 8;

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
