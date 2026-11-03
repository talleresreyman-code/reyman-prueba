// Configuración por variables de entorno (ver .env.example)
const env = process.env;
export const config = {
  port: Number(env.PORT || 3000),
  databaseUrl: env.DATABASE_URL || 'postgres://reyman:reyman@localhost:5432/reyman',
  // Taller por defecto si el dominio no está dado de alta (instalaciones de un solo taller)
  defaultTenant: env.DEFAULT_TENANT || 'reyman',
  vapidPublic: env.VAPID_PUBLIC_KEY || '',
  vapidPrivate: env.VAPID_PRIVATE_KEY || '',
  vapidSubject: env.VAPID_SUBJECT || 'mailto:talleresreyman@gmail.com',
  cookieSecure: env.COOKIE_SECURE !== 'false',
  sessionDays: Number(env.SESSION_DAYS || 60),
  // Carpeta de las fotos y vídeos de las OT (en Docker, un volumen)
  mediosDir: env.MEDIOS_DIR || './data/medios',
  // Dirección pública de la app, para los enlaces que se envían al cliente
  urlPublica: (env.URL_PUBLICA || 'https://app.talleresreyman.es').replace(/\/$/, ''),
  // Carpeta compartida con el vigilante de actualizaciones del servidor
  actualizadorDir: env.ACTUALIZADOR_DIR || '/data/actualizador',
  logLevel: env.LOG_LEVEL || 'info'
};
