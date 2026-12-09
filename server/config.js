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
  // Dominio de la cookie de sesión: con «.talleresreyman.es» la sesión vale también en diag.talleresreyman.es (Reyman Diag).
  // Solo se aplica cuando la petición llega por ese dominio (en localhost u otros talleres no cambia nada). Vacío = desactivado.
  cookieDomain: env.COOKIE_DOMAIN !== undefined ? env.COOKIE_DOMAIN : '.talleresreyman.es',
  sessionDays: Number(env.SESSION_DAYS || 60),
  // Carpeta de las fotos y vídeos de las OT (en Docker, un volumen)
  mediosDir: env.MEDIOS_DIR || './data/medios',
  // Dirección pública de la app, para los enlaces que se envían al cliente
  urlPublica: (env.URL_PUBLICA || 'https://app.talleresreyman.es').replace(/\/$/, ''),
  // Carpeta compartida con el vigilante de actualizaciones del servidor
  actualizadorDir: env.ACTUALIZADOR_DIR || '/data/actualizador',
  logLevel: env.LOG_LEVEL || 'info',
  // Clave maestra para cifrar las claves del proveedor de facturación (Verifacti): 64 caracteres hexadecimales, solo en el .env del VPS
  facClaveMaestra: env.FAC_CLAVE_MAESTRA || '',
  // Dirección de la API de Verifacti (en las pruebas automáticas, un servidor falso)
  verifactiUrl: (env.VERIFACTI_URL || 'https://api.verifacti.com').replace(/\/$/, ''),
  // Conexión automática con el banco (Enable Banking); en las pruebas, un servidor falso
  ebUrl: (env.EB_URL || 'https://api.enablebanking.com').replace(/\/$/, '')
};
