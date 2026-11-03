-- Mi área: comunicados a la plantilla y área personal de cada trabajador (documentos descargables y firma desde la app).
-- Los archivos están en el disco del VPS (MEDIOS_DIR/personal) y n8n copia cada hora una copia a OneDrive
-- (01_TALLERES REYMAN/PERSONAL TRABAJADORES/<nombre>/...).

CREATE TABLE IF NOT EXISTS comunicados (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id),
  tipo            text NOT NULL DEFAULT 'comunicado' CHECK (tipo IN ('comunicado','documento')),
  titulo          text NOT NULL,
  cuerpo          text NOT NULL DEFAULT '',
  autor           int REFERENCES users(id),
  para_todos      boolean NOT NULL DEFAULT false,   -- los destinatarios se fijan al enviarlo (todos los usuarios activos)
  por_correo      boolean NOT NULL DEFAULT true,
  estado          text NOT NULL DEFAULT 'enviado' CHECK (estado IN ('programado','enviado')),
  programado_para timestamptz,
  enviado_en      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS comunicados_prog ON comunicados(estado, programado_para) WHERE estado = 'programado';

CREATE TABLE IF NOT EXISTS personal_docs (
  id              bigserial PRIMARY KEY,
  tenant_id       int NOT NULL REFERENCES tenants(id),
  user_id         int NOT NULL REFERENCES users(id),
  titulo          text NOT NULL,
  categoria       text NOT NULL DEFAULT 'otros',
  nombre_archivo  text NOT NULL DEFAULT '',
  archivo         text NOT NULL,                    -- ruta relativa en MEDIOS_DIR (siempre PDF)
  bytes           bigint NOT NULL DEFAULT 0,
  hash            text NOT NULL,                    -- SHA-256 del PDF original
  firma_tipo      text NOT NULL DEFAULT 'no' CHECK (firma_tipo IN ('no','conformidad','recibi')),
  subido_por      int REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  visto_en        timestamptz,                      -- primera vez que el trabajador lo abre
  firmado_en      timestamptz,
  firma           text,                             -- PNG (data URL) de la firma
  firma_ip        text NOT NULL DEFAULT '',
  firma_navegador text NOT NULL DEFAULT '',
  archivo_firmado text NOT NULL DEFAULT '',
  hash_firmado    text NOT NULL DEFAULT '',
  copiado_en      timestamptz,
  ruta_onedrive   text NOT NULL DEFAULT '',
  copiado_firmado_en timestamptz,
  ruta_onedrive_firmado text NOT NULL DEFAULT '',
  borrado_en      timestamptz,
  borrado_por     int REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS personal_docs_user ON personal_docs(tenant_id, user_id) WHERE borrado_en IS NULL;

CREATE TABLE IF NOT EXISTS comunicado_destinos (
  comunicado_id   bigint NOT NULL REFERENCES comunicados(id) ON DELETE CASCADE,
  user_id         int NOT NULL REFERENCES users(id),
  doc_id          bigint REFERENCES personal_docs(id),
  leido_en        timestamptz,
  correo_a        text NOT NULL DEFAULT '',
  correo_en       timestamptz,
  correo_error    text NOT NULL DEFAULT '',
  PRIMARY KEY (comunicado_id, user_id)
);
CREATE INDEX IF NOT EXISTS comunicado_destinos_user ON comunicado_destinos(user_id);

-- Oficina puede enviar comunicados y documentos (administración ya tiene '*')
UPDATE roles SET permisos = permisos || ARRAY['personal.gestionar']
  WHERE clave = 'oficina' AND NOT ('personal.gestionar' = ANY(permisos));

-- Comunicado de presentación de la app a la plantilla (taller principal): sale el lunes 2/11/2026 a las 8:00
-- (o en cuanto se actualice el servidor, si es más tarde), a todos los usuarios activos, en la app y por correo.
INSERT INTO comunicados(tenant_id, tipo, titulo, cuerpo, para_todos, por_correo, estado, programado_para)
SELECT t.id, 'comunicado', 'Nuestra nueva herramienta de trabajo: la App Reyman 🚗', $txt$Hola a todos:

Os escribo para contaros una novedad que llevamos tiempo preparando y que creo que nos va a hacer el día a día bastante más fácil: la **App Reyman**, una aplicación hecha a medida para nuestro taller. Este mensaje, de hecho, os llega desde la propia app.

**Desde este mes de noviembre, la app pasa a ser nuestra herramienta de trabajo**, y su uso es obligatorio para todos. Os explico qué cambia y qué no.

**Lo que NO cambia:** los fichajes de entrada y salida se siguen haciendo como hasta ahora, con **Hooba**. La app, de momento, no lo sustituye.

**Lo que SÍ cambia:** la app es desde ahora **el sitio donde se consulta todo** lo que tiene que ver con nuestro trabajo en el taller.

**¿Qué podéis hacer con ella?**
- **Ver vuestros coches:** en «Mis coches» aparecen los que tenéis asignados. Cuando oficina os pasa uno nuevo, os llega un aviso al móvil.
- **Consultar cada coche:** la avería, los trabajos con su tiempo previsto y los materiales que hay que montar. Se acabó ir y venir a la oficina a preguntar.
- **Fichar los trabajos:** al empezar un coche pulsáis «▶ Empezar», elegís el trabajo y, al acabar, «⏸ Parar». El tiempo que no estéis con un coche (esperando una pieza, limpiando, ayudando a un compañero…) también se ficha, con el botón «⏳ Tiempo sin OT».
- **Fotos y vídeos:** podéis hacer fotos del coche desde la propia app, y quedan guardadas con su orden.
- **Notas y coche terminado:** podéis apuntar cualquier cosa en la ficha del coche, y al acabar pulsáis «✅ Terminado» para que oficina se entere al momento.
- **Ayuda:** en el botón ❓ de arriba tenéis un manual sencillo con todo explicado paso a paso.

**Vuestra área personal**
Cada uno tiene en la app su propio espacio, en la pestaña **«Mi área»**:
- **Comunicados:** los avisos y novedades de la empresa, como este. Os llegarán a la app y también a vuestro correo.
- **Mis documentos:** vuestras nóminas, contratos, la documentación de protección de datos y cualquier otro papel de la parte administrativa. Los podéis abrir y descargar en el móvil cuando queráis.
- **Firmar desde la app:** cuando haya un documento que tengáis que firmar, os llegará un aviso; lo leéis, firmáis con el dedo y recibís la copia firmada. Sin papeles ni desplazamientos.
Solo vosotros (y administración) podéis ver vuestros documentos.

**¿Desde qué teléfono se usa?**
Esto es importante y quiero que quede claro: **nadie está obligado a usar su móvil personal**. La primera vez que entréis, la app os preguntará desde dónde la vais a usar:
- **Desde vuestro móvil**, si os resulta más cómodo y queréis hacerlo. Es totalmente voluntario.
- **Desde un dispositivo del taller**, si preferís no usar el vuestro. Sin ningún problema, os lo facilitamos nosotros.
Elijáis lo que elijáis, la app solo se usa para el trabajo, y vuestros datos están protegidos. Al entrar por primera vez firmaréis con el dedo un pequeño acuerdo de uso, y os llegará una copia a vuestro correo (también la tendréis guardada en «Mi área»).

**¿Cómo se entra?**
1. Abrid en el móvil la dirección **app.talleresreyman.es** y añadidla a la pantalla de inicio para tenerla como una app más.
2. Tocad vuestro nombre y elegid un PIN de 4 a 6 números. Será vuestra clave para entrar.
3. Firmad el acuerdo de uso y activad las notificaciones cuando os lo pida.

El **martes** lo vemos todos juntos en el taller y resolvemos cualquier duda en directo, así que no os preocupéis si al principio os cuesta un poco. Es normal, y entre todos le cogeremos el truco enseguida. Este primer mes es de rodaje: si algo no funciona o se os ocurre cómo mejorarlo, decídmelo, que la app la estamos haciendo para nosotros.

Gracias de corazón por vuestra paciencia y por vuestras ganas, como siempre.

Un abrazo,
**José**
Talleres Reyman$txt$, true, true, 'programado', '2026-11-02 08:00:00+01'
FROM tenants t WHERE t.slug = 'reyman'
  AND NOT EXISTS (SELECT 1 FROM comunicados c WHERE c.tenant_id = t.id AND c.titulo LIKE 'Nuestra nueva herramienta de trabajo%');
