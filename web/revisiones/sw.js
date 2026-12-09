// Service worker de la app de Revisiones: solo para que se pueda instalar con su propio icono (sin caché: siempre la última versión)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
