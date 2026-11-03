// Manual de la App Reyman. Una sola fuente para las tres versiones (mecánico, oficina, administración),
// para la pantalla Ayuda y para el PDF. Cada capítulo dice qué versiones lo incluyen:
//   m = mecánico · o = oficina · a = administración (la de administración lo incluye todo).
// Bloques: p (párrafo), pasos (lista numerada), lista (viñetas), ojo (nota destacada), faq ([pregunta, respuesta]).

export const VERSIONES = {
  mecanico: { t: 'Manual del mecánico', d: 'Entrar en la app, ver tus coches, fichar trabajos y tiempo sin OT, fotos y jornada.' },
  oficina: { t: 'Manual de oficina', d: 'Todo lo del mecánico más avisos, coches parados y clientes, fichajes del taller, jornada, asistente de WhatsApp e indicadores.' },
  admin: { t: 'Manual de administración', d: 'El manual completo: además de lo de oficina, usuarios y permisos, versión de la app, Vigilante IA, configuración de jornada e indicadores, y cómo funciona por dentro.' }
};

export const CAPITULOS = [
  // ---------------- Para todos ----------------
  {
    id: 'empezar', v: 'moa', icono: '🚀', t: 'Primeros pasos',
    secciones: [
      { t: 'Abrir la app e instalarla en el móvil', b: [
        { p: 'La App Reyman se abre en el navegador, en app.talleresreyman.es. Conviene instalarla en el móvil para tenerla como una app más y recibir notificaciones.' },
        { pasos: [
          'Android (Chrome): abre app.talleresreyman.es, toca el menú ⋮ y elige «Instalar app» o «Añadir a pantalla de inicio».',
          'iPhone (Safari): abre app.talleresreyman.es, toca el botón Compartir (el cuadrado con la flecha) y elige «Añadir a pantalla de inicio».',
          'A partir de ahora ábrela siempre desde el icono REYMAN de la pantalla de inicio.'
        ] },
        { ojo: 'En iPhone las notificaciones solo funcionan si la app está instalada en la pantalla de inicio.' }
      ] },
      { t: 'Entrar con tu PIN', b: [
        { pasos: [
          'En la pantalla «¿Quién eres?» toca tu nombre.',
          'La primera vez pone «Primera vez»: elige un PIN de 4 a 6 números y repítelo.',
          'Las siguientes veces solo tienes que escribir tu PIN.'
        ] },
        { lista: [
          'La sesión dura 60 días en ese dispositivo; no hace falta meter el PIN cada vez.',
          'Si te equivocas 5 veces seguidas, tu usuario se bloquea 15 minutos.',
          'Si olvidas el PIN, pide a administración que te lo reinicie: al entrar elegirás uno nuevo.',
          'Para salir de la app en un dispositivo, usa «Cerrar sesión» (te pedirá confirmación).'
        ] }
      ] },
      { t: 'La tablet del taller', b: [
        { p: 'En el taller hay una tablet fija con la app siempre abierta, para consultar tus coches y fichar sin sacar el móvil.' },
        { pasos: [
          'Toca tu nombre y escribe tu PIN (el mismo que en el móvil).',
          'Empiezas siempre en Taller: tus coches, la ficha de cada uno, fichar trabajos, notas y fotos.',
          'Al terminar, pulsa «Salir» arriba a la derecha.'
        ] },
        { lista: [
          'Si dejas de tocarla, la tablet te pregunta «¿Sigues ahí?» y a los pocos segundos cierra tu sesión sola. Toca «Seguir» si aún la estás usando.',
          'Mientras se sube una foto o un vídeo no se cierra la sesión.',
          'La tablet no recibe tus notificaciones: esas te siguen llegando al móvil.',
          'Administración y oficina no pueden entrar desde la tablet.'
        ] },
        { ojo: 'No le digas a nadie tu PIN: todo lo que se ficha en la tablet queda a tu nombre.' }
      ] },
      { t: 'Acuerdo de uso (solo la primera vez)', b: [
        { p: 'Antes de usar la app por primera vez tienes que leer y firmar el acuerdo de uso.' },
        { pasos: [
          'Marca las dos casillas: el compromiso de uso y confidencialidad, y la información de protección de datos.',
          'Elige desde qué dispositivo vas a usar la app: tu móvil personal o un dispositivo de la empresa.',
          'Firma con el dedo en el recuadro y pulsa «Aceptar y firmar».'
        ] },
        { p: 'Te llega una copia en PDF a tu correo (si administración lo ha puesto en tu usuario) y otra al taller.' }
      ] },
      { t: 'Notificaciones', b: [
        { p: 'Cuando la app te lo pida, pulsa «Activar» y acepta el permiso del móvil. Recibirás una notificación de prueba.' },
        { lista: [
          'Mecánicos: te avisa cuando te pasan un coche y cuando llegas al tiempo previsto de un trabajo.',
          'Oficina y administración: avisos urgentes y lo que cada uno tenga activado.',
          'Si pone «Notificaciones bloqueadas», actívalas en los ajustes del móvil, dentro de la app o del navegador.',
          'Si tienes marcada la desconexión digital, solo recibes notificaciones en horario laboral.'
        ] }
      ] },
      { t: 'Versión nueva y sin conexión', b: [
        { lista: [
          'Este manual está siempre a mano en el botón ❓ de arriba, junto a la campana.',
          'Si aparece «🔄 Hay una versión nueva de la app», pulsa «Actualizar». Tarda unos segundos.',
          'Si pone «Sin conexión», revisa los datos o el wifi. Lo que estés viendo se actualiza solo al volver la conexión.'
        ] }
      ] }
    ]
  },
  {
    id: 'taller', v: 'moa', icono: '🚗', t: 'Taller: los coches',
    secciones: [
      { t: 'Mis coches y Taller', b: [
        { p: 'La pantalla Taller tiene dos pestañas:' },
        { lista: [
          'Mis coches: los que están en tu situación de GemiCar (051 Bryhan, 052 Alex, 053 José/Ángel). Cuando oficina te pasa un coche, aparece aquí y te llega una notificación.',
          'Taller: todos los coches por grupos: En reparación, En prueba / lavado, Acabados y Entran hoy. Toca un grupo arriba para filtrar.'
        ] },
        { p: 'Los datos vienen de GemiCar y se actualizan solos cada minuto, de lunes a viernes, en horario de taller. Arriba pone la hora de la última actualización.' },
        { p: 'Usa el buscador 🔍 para encontrar un coche por matrícula, número de OT, marca, modelo o avería.' }
      ] },
      { t: 'La ficha de cada coche', b: [
        { p: 'Los coches salen plegados, solo con lo esencial (OT, entrega, trabajos, si alguien está fichando). Toca la matrícula para abrir la ficha completa y otra vez para plegarla. El coche en el que estás trabajando sale siempre abierto.' },
        { lista: [
          'Matrícula, marca y modelo, y la avería que anotó oficina.',
          'Trabajos de la OT con su tiempo previsto, y lo que ya se ha fichado en cada uno.',
          'Materiales de la OT: las piezas cargadas en la orden, para que sepas qué hay que montar.',
          '📷 Fotos y vídeos del coche.',
          'Las notas que se han apuntado del coche.'
        ] },
        { ojo: 'Si un coche no tiene trabajos en GemiCar no se puede fichar. Pide a oficina que los añada.' }
      ] }
    ]
  },
  {
    id: 'notas', v: 'moa', icono: '📝', t: 'Notas y aviso de coche terminado',
    secciones: [
      { t: 'Apuntar una nota', b: [
        { pasos: ['Abre la ficha del coche.', 'Pulsa «📝 Nota», escribe lo que quieras apuntar y pulsa «Guardar nota».'] },
        { p: 'Las notas las ven todos los que ven el coche, con quién la escribió y cuándo. Sirven para dejar avisos al compañero o a oficina: una pieza que falta, algo que has visto, cómo has dejado el coche…' }
      ] },
      { t: 'Avisar de que el coche está terminado', b: [
        { pasos: ['Abre la ficha del coche.', 'Pulsa «✅ Terminado».', 'Si quieres, escribe una nota para oficina (piezas cambiadas, ruidos, próxima revisión…).', 'Pulsa «✅ Avisar: terminado».'] },
        { lista: ['A oficina le llega un aviso al momento para que pase el coche a la situación que toque en GemiCar.', 'Si estabas fichando en ese coche, el trabajo se para solo.', 'En la ficha queda marcado «✅ Terminado».'] }
      ] }
    ]
  },
  {
    id: 'miarea', v: 'moa', icono: '👤', t: 'Mi área: comunicados y documentos',
    secciones: [
      { t: 'Qué hay en Mi área', b: [
        { p: 'Es tu espacio personal dentro de la app. Lo abres con la pestaña «👤 Mi área» del menú de abajo. El número rojo indica cuántas cosas tienes pendientes (comunicados sin leer y documentos por firmar).' },
        { lista: ['📢 Comunicados: los avisos y novedades de la empresa. Te llegan también al correo, indicando que se envían desde la app.', '📄 Mis documentos: tus nóminas, contratos, protección de datos, prevención de riesgos y lo que firmes desde la app (también el acuerdo de uso).'] },
        { ojo: 'Solo tú y administración podéis ver tus documentos. Cuando te suben uno nuevo, te llega un aviso al móvil y un correo, pero el documento no va adjunto: se abre en la app.' }
      ] },
      { t: 'Leer un comunicado', b: [
        { pasos: ['Entra en «Mi área» → Comunicados.', 'Los nuevos tienen un punto azul. Tócalo para leerlo entero.'] },
        { p: 'Al abrirlo queda marcado como leído, y administración ve que lo has leído.' }
      ] },
      { t: 'Abrir y guardar un documento', b: [
        { lista: ['👁 abre el documento en el móvil.', '⬇ lo descarga para guardarlo en el teléfono (Archivos en iPhone, Descargas en Android).'] }
      ] },
      { t: 'Firmar un documento', b: [
        { p: 'Si hay algo que firmar, verás arriba un recuadro naranja «Tienes un documento por firmar».' },
        { pasos: ['Pulsa «Firmar».', 'Pulsa «Abrir», lee el documento y vuelve a la app.', 'Marca la casilla («estoy conforme» o «lo he recibido», según el documento).', 'Firma con el dedo en el recuadro y pulsa «Firmar».'] },
        { lista: ['La firma queda estampada en el propio PDF: un pie en cada página y una hoja de firma al final con tu firma, la fecha y la hora.', 'Recibes la copia firmada en tu correo y queda guardada en Mis documentos.', 'Una vez firmado no se puede deshacer; si te equivocas, avisa a administración.'] },
        { ojo: 'Si no has abierto el documento, la app no te deja firmarlo.' }
      ] }
    ]
  },
  {
    id: 'miarea-gestion', v: 'oa', icono: '🗂️', t: 'Mi área: enviar comunicados y documentos',
    secciones: [
      { t: 'Enviar un comunicado', b: [
        { pasos: ['«Mi área» → Gestión → «📢 Nuevo comunicado».', 'Escribe el título y el texto. Para resaltar, pon el texto entre dos asteriscos (**así**); para una lista, empieza la línea con «- ».', 'Elige «Todos» o quita esa casilla y marca a quién va.', 'Deja marcado «Enviar también por correo» si quieres que les llegue al email.', 'Si quieres que salga más tarde, marca «Programar el envío» y pon el día y la hora.', 'Pulsa «Enviar comunicado».'] },
        { p: 'Les llega a la app con aviso al móvil y al correo, desde talleresreyman@gmail.com con el remitente «App Talleres Reyman» y una cabecera que dice que se envía desde la app. Quien no tiene correo en su ficha aparece con ✉️✗: solo lo verá en la app.' }
      ] },
      { t: 'Ver quién lo ha leído', b: [
        { p: 'En «📬 Enviados» tienes cada comunicado con «leído 3/7». Tócalo para ver, persona a persona, si lo ha leído y a qué correo se le envió. Los programados se pueden enviar ya o borrar antes de que salgan. Si algún correo falló, aparece el botón «Reintentar correos».' }
      ] },
      { t: 'Subir un documento (nómina, contrato, RGPD…)', b: [
        { pasos: ['Gestión → «📤 Subir documento».', 'Elige el archivo: PDF o una foto JPG/PNG del papel (se convierte a PDF). Máximo 12 MB.', 'Pon el título (p. ej. «Nómina octubre 2026») y el tipo de documento.', 'Elige si hay que firmarlo: sin firma, firma de conformidad o acuse de recibo («recibí»).', 'Marca a quién va. Si eliges a varios, cada uno recibe su copia y firma la suya (útil para un documento de RGPD para todos). Las nóminas, una a una.', 'Pulsa «Subir y avisar».'] },
        { p: 'Al trabajador le llega un aviso al móvil y un correo diciendo que tiene un documento nuevo (sin adjuntarlo, por confidencialidad).' }
      ] },
      { t: 'Seguimiento de documentos y firmas', b: [
        { lista: ['En «🗂️ Documentos» ves los documentos de cada trabajador: «Por firmar» (y si ya lo ha abierto) o «Firmado» con fecha y hora.', '🔔 manda un recordatorio (aviso al móvil y correo) a quien no ha firmado.', '👁 abre el documento (el firmado, si ya está firmado).', '🗑 lo quita de su área personal; la copia de OneDrive se conserva.', 'Abajo está quién ha firmado el acuerdo de uso de la app.', 'Cuando alguien firma, te llega un aviso «✍️ Fulano ha firmado» y la copia firmada llega también a talleresreyman@gmail.com.'] },
        { ojo: 'Cada hora (minuto 27) n8n copia los documentos, originales y firmados, a OneDrive: 01_TALLERES REYMAN/PERSONAL TRABAJADORES/nombre/tipo de documento. El ☁️ indica que ya está copiado.' }
      ] },
      { t: 'Validez de la firma', b: [
        { p: 'Es una firma electrónica simple (Reglamento europeo eIDAS): el trabajador entra con su usuario y su PIN personal, abre el documento, acepta la declaración y firma con el dedo. La app guarda la firma, la fecha y hora, la IP, el dispositivo y la huella SHA-256 del documento antes y después de firmar, y lo deja todo en el historial. Sirve para la documentación laboral habitual (recibí de nóminas, RGPD, normas internas, entrega de EPIs). Para un documento muy importante que pueda acabar en juicio, consulta con la gestoría si conviene además una firma con certificado.' }
      ] }
    ]
  },
  {
    id: 'economia', v: 'a', icono: '💶', t: 'Economía del taller',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'La pestaña «💶 Economía» reúne los números del taller sacados de GemiCar: ventas, mano de obra, margen de recambios, facturación, presupuestos, clientes, proveedores y el coste de personal. Solo la ve dirección: la primera persona de administración que la abre se queda como única con acceso, y desde ⚙️ puede dar acceso a otra.' },
        { p: 'Los datos llegan de OFICINA2 de lunes a viernes a las 16:35 (tarea «GemiCar - economia»). Por defecto se ve el último mes cerrado; el mes en curso sale como «(en curso)».' }
      ] },
      { t: 'Qué significa cada cifra', b: [
        { lista: ['Ventas: líneas de albarán por fecha de albarán (como la estadística de ventas de GemiCar).', 'Margen de recambios: venta menos precio de coste, solo con las líneas que tienen coste en GemiCar. Las piezas con un coste disparatado (más de 3 veces lo vendido) no cuentan.', 'Coste por hora vendida: coste de personal del mes entre las horas de mano de obra vendidas.', 'Mano de obra + margen − personal: lo que queda para alquiler, suministros y demás gastos.', 'Proveedores: todo lo que entra en GemiCar como factura de proveedor (recambios, alquiler, asesoría…).'] }
      ] },
      { t: 'Coste de personal', b: [
        { p: 'En ⚙️ añade a cada persona con su coste total empresa al mes (nómina + Seguridad Social de la empresa, o la cuota de autónomo) y, si es mecánico, su usuario de la app para cruzarlo con sus fichajes. Si alguien deja el taller, pon «Hasta» en vez de borrarlo, para que los meses anteriores sigan contando. Los importes no se guardan en el historial de cambios.' }
      ] },
      { t: 'Cobros y pagos', b: [
        { p: 'Salen con un aviso mientras GemiCar no tenga marcados los cobros y pagos ya hechos. Cuando esté al día, marca la casilla en ⚙️ y dejan de ser orientativos.' }
      ] }
    ]
  },
  {
    id: 'documentos', v: 'moa', icono: '📚', t: 'Documentos del taller',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'La pestaña «📚 Documentos» es la biblioteca del taller: manuales técnicos, esquemas eléctricos, procedimientos, boletines, fichas de productos y seguridad. La ve toda la plantilla y todos podéis añadir.' }
      ] },
      { t: 'Buscar y abrir', b: [
        { lista: ['Escribe en el buscador el título, la marca o el modelo.', 'Toca un tipo (Manuales, Esquemas…) para ver solo esos.', '👁 abre el documento; ⬇ lo descarga en el móvil o la tablet.', 'Lo subido en los últimos 7 días lleva la etiqueta «Nuevo».'] }
      ] },
      { t: 'Desde la ficha de un coche (Taller)', b: [
        { lista: ['«📚 Documentos» muestra los documentos asociados a esa OT (esquemas, manuales, fotos de papeles…) y con «➕ Añadir documento a esta OT» se sube uno ya asociado.', '«🚗 Datos del vehículo» muestra la ficha de GemiCar: matrícula, bastidor, color, neumático, combustible, cambio, nº de motor, primera matriculación, ITV… Los códigos de llave, radio y arranque, la póliza y la aseguradora solo los ve oficina.'] }
      ] },
      { t: 'Añadir un documento', b: [
        { pasos: ['Pulsa «➕ Añadir documento».', 'Elige el archivo (PDF, foto, Word, Excel, texto o vídeo MP4, máximo 25 MB) o pulsa «📷 Foto de un papel» para fotografiarlo.', 'Pon un título claro, el tipo y, si es de un coche concreto, la marca y el modelo.', 'Pulsa «Subir».'] },
        { p: 'Si el documento es de un coche concreto, en «Asociar a una OT» elige su OT: así aparece también en la ficha del coche en Taller.' },
        { ojo: 'Cada uno puede cambiar (✏️) o quitar (🗑) lo que ha subido. Oficina y administración pueden ordenar cualquier documento. Cada hora se guarda una copia en OneDrive (01_TALLERES REYMAN/DOCUMENTACION TALLER).' }
      ] }
    ]
  },
  {
    id: 'fichar', v: 'moa', icono: '⏱️', t: 'Fichar los trabajos',
    secciones: [
      { t: 'Empezar, cambiar y parar', b: [
        { pasos: [
          'En el coche que vas a hacer, pulsa «▶ Empezar».',
          'Elige el trabajo de la lista. Es obligatorio: así se sabe en qué se va el tiempo.',
          'Arriba aparece la barra EN MARCHA con el cronómetro y lo que llevas del tiempo previsto.',
          'Cuando termines, pulsa «⏸ Parar».'
        ] },
        { lista: [
          'Solo puedes tener un trabajo en marcha. Si empiezas otro, el anterior se para solo.',
          'Al llegar al tiempo previsto te llega un aviso: si has terminado, para o cambia de trabajo.',
          'A las 15:55 se para solo lo que siga en marcha y oficina lo revisa. Intenta parar tú antes.',
          'Si te equivocas, no pasa nada: díselo a oficina y lo corrige. Todo queda registrado.'
        ] },
        { ojo: 'Ficha tú siempre, desde el primer día. Oficina no empieza ni para trabajos por ti.' }
      ] },
      { t: 'Tiempo sin OT (no productivo)', b: [
        { p: 'Cuando no estás con un coche, ficha también ese tiempo con el botón «⏳ Tiempo sin OT»:' },
        { lista: ['📦 Espera de recambio', '🧹 Limpieza / orden', '🔁 Repaso o garantía', '🤝 Ayuda a compañero', '🚗 Prueba de vehículo', '🎓 Formación', '✏️ Otros (hay que escribir qué estás haciendo)'] },
        { p: 'Se para igual que un trabajo, con «⏸ Parar» o al empezar otro.' }
      ] }
    ]
  },
  {
    id: 'fotos', v: 'moa', icono: '📷', t: 'Fotos y vídeos de las OT',
    secciones: [
      { t: 'Subir y ver', b: [
        { pasos: [
          'En la ficha del coche pulsa «📷 Fotos y vídeos».',
          'Pulsa «📷 Hacer foto» o «🎥 Grabar vídeo» (se abre la cámara directamente) o «🖼️ Galería» para elegir varias que ya tengas.',
          'Si quieres, añade una nota (✏️ Nota) para explicar qué se ve.'
        ] },
        { lista: [
          'Los vídeos pueden durar hasta 1 minuto. Las fotos se reducen solas para que suban rápido.',
          'Puedes borrar tus propias fotos durante las primeras 24 horas.',
          'Cada noche se guardan en OneDrive (FOTOS OT, por año, OT y matrícula) y se conservan 2 años.'
        ] }
      ] },
      { t: 'Enviar al cliente y presupuestos', v: 'oa', b: [
        { lista: [
          '💬 Enviar al cliente: abre WhatsApp con el móvil del cliente de la OT y un enlace a la foto o vídeo (sin datos del cliente).',
          '📎 Para el presupuesto: la marca para que vaya con el presupuesto.',
          'Oficina y administración pueden borrar cualquier foto; queda en el historial y la copia de OneDrive se conserva.'
        ] }
      ] }
    ]
  },
  {
    id: 'jornada', v: 'moa', icono: '📅', t: 'Jornada (registro de entrada y salida)',
    secciones: [
      { t: 'Antes de nada', b: [
        { ojo: 'El registro de jornada de la App Reyman está preparado pero solo se usa cuando administración lo activa. Mientras tanto se sigue usando la otra app de fichaje.' }
      ] },
      { t: 'Fichar la jornada', b: [
        { lista: [
          '▶ Entrar al llegar, ⏸ Pausa al salir a descansar, ▶ Vuelvo al volver, ⏹ Salir al irte.',
          'Se puede fichar desde el móvil (tarjeta de Taller) o desde la tablet del taller, con tu nombre y PIN.',
          'Sin conexión, el fichaje se guarda con la hora del móvil y se envía al recuperar la red.',
          'La pausa y la salida paran el trabajo que tengas en marcha. Con la jornada activada no se puede empezar un trabajo estando fuera o en pausa.'
        ] }
      ] },
      { t: 'Mi registro y correcciones', b: [
        { lista: [
          'En «Mi registro» ves tus fichajes, horas de cada día y el resumen del mes (y las horas extra si administración lo tiene activado).',
          'Si te olvidaste de fichar, usa «Pedir una corrección de este día»: le llega a oficina.',
          'Cuando oficina corrige un fichaje tuyo, te llega un aviso para que digas si estás «Conforme» o «No conforme» (con el motivo). El fichaje original nunca se borra.'
        ] }
      ] }
    ]
  },

  // ---------------- Oficina y administración ----------------
  {
    id: 'gestion', v: 'oa', icono: '🧾', t: 'Gestión (App de prueba)',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'Gestión es la parte de la App de prueba que copia GemiCar: clientes, vehículos, órdenes de trabajo, presupuestos, albaranes y facturas. Los datos se cargan desde la copia de GemiCar con el script importar_gemicar_prueba.ps1.' },
        { ojo: 'Es una prueba: lo que se crea o cambia aquí no llega a GemiCar ni a la App Reyman. Las facturas solo se consultan; se siguen haciendo en GemiCar.' }
      ] },
      { t: 'Buscar', b: [
        { lista: [
          'Un solo buscador: matrícula (con o sin espacio), marca y modelo, bastidor, nombre del cliente, NIF, teléfono o número de OT o de documento.',
          'Toca un resultado para abrir su ficha. Desde cada ficha se llega a las demás (vehículo ↔ cliente ↔ OT ↔ documentos).',
          'OT abiertas: las OT sin cerrar agrupadas por situación.',
          'Datos: cuántos registros hay cargados y cuándo fue la última carga.'
        ] }
      ] },
      { t: 'Crear OT y presupuestos', b: [
        { pasos: [
          'Nueva OT: elige el vehículo (o créalo), pon los km, la avería y la situación. Se numera con la serie APP.',
          'Presupuesto: desde la OT o el cliente pulsa «＋ Presupuesto». Añade mano de obra, líneas libres o artículos del catálogo de GemiCar.',
          'Los totales se calculan como en GemiCar: por tipo de IVA, con el descuento especial de cabecera y el recargo de equivalencia si el cliente lo tiene.',
          'Desde el presupuesto: «Marcar aceptado» y «Pasar a albarán».'
        ] },
        { ojo: 'Si cambias la situación de una OT que viene de GemiCar, la siguiente carga ya no la pisa en la App de prueba.' }
      ] }
    ]
  },
  {
    id: 'avisos', v: 'oa', icono: '🔔', t: 'Avisos',
    secciones: [
      { t: 'Cómo se organizan', b: [
        { p: 'Aquí llega todo lo que generan las automatizaciones: clientes, citas, presupuestos y OT, recambios, correo, sistema, informes y el Vigilante IA.' },
        { lista: [
          'Las tarjetas de arriba muestran cuántos pendientes hay por categoría y cuántos urgentes. Toca una para filtrar.',
          '🔴 Urgentes: los más importantes. Parpadean en rojo hasta que se resuelven y, si los tienes activados, te llega notificación al móvil.',
          'Toca un aviso para ver el detalle. Si tiene teléfono, aparece «📞 Llamar».',
          '«Para saber hoy»: información del día que no hay que resolver (por ejemplo, el resumen diario del Vigilante).',
          '«Resueltos hoy»: lo que ya se ha hecho, con quién y a qué hora.'
        ] }
      ] },
      { t: 'Resolver avisos', b: [
        { lista: [
          '«✓ Hecho» marca el aviso como resuelto para todos (José y Alba ven lo mismo).',
          'Cuando un mecánico pulsa «✅ Terminado», llega un aviso en Presup. / OT con su nota: pasa el coche a la situación que toque en GemiCar y márcalo como hecho.',
          'Algunos avisos traen botones de acción (asignar un albarán a una OT, reenviar un presupuesto, reactivar la IA…). Al pulsarlos, la acción se hace sola y el aviso queda resuelto.',
          'Si te equivocas, abre «Resueltos hoy» y pulsa «Reabrir».'
        ] }
      ] },
      { t: 'Avisos del Vigilante IA', b: [
        { p: 'El Vigilante revisa la app cada 5 minutos y avisa de lo que no va bien (coches atascados, datos que no llegan, flujos que fallan…). Sus avisos traen tres botones:' },
        { lista: ['👍 Útil: el aviso te ha servido.', '🔕 Esto no: no vuelvas a avisar de este caso concreto.', '⛔ Este tipo no: no avises más de esta clase de problema.'] },
        { p: 'Si el problema se arregla, su aviso se cierra solo.' }
      ] }
    ]
  },
  {
    id: 'taller-oficina', v: 'oa', icono: '🧾', t: 'Taller para oficina',
    secciones: [
      { t: 'Lo que ve oficina además', b: [
        { lista: [
          'El nombre del cliente en cada coche.',
          'Los coches parados (06 parado, 07 espera recambio, 041 revisar presupuesto, 061 presupuesto enviado).',
          'Las situaciones con su código de GemiCar (los mecánicos las ven sin código, por ejemplo «En rep Alex»).',
          'En «Mis coches», los botones con el nombre de cada mecánico para ver lo que tiene asignado cada uno.'
        ] }
      ] }
    ]
  },
  {
    id: 'fichajes', v: 'oa', icono: '⏱️', t: 'Fichajes del taller (pantalla Fichajes)',
    secciones: [
      { t: 'Día', b: [
        { lista: [
          'Quién está trabajando ahora y en qué coche.',
          'Los tramos de cada mecánico del día, con lo previsto y lo fichado.',
          'Los tramos parados automáticamente a las 15:55 salen marcados con ⚠️ para revisarlos. También llega un aviso a Sistema.'
        ] }
      ] },
      { t: 'Corregir', b: [
        { lista: [
          'Corregir: cambia la hora de inicio o de fin de un tramo.',
          'Añadir a mano: para un trabajo que no se fichó (eligiendo mecánico, coche y trabajo).',
          'Anular: el tramo deja de contar, pero queda guardado como anulado.'
        ] },
        { ojo: 'Toda corrección pide el motivo y queda en el Registro: quién, cuándo, valor anterior y nuevo. Nada se borra.' }
      ] },
      { t: 'Informe y registro', b: [
        { lista: [
          'Informe: cualquier periodo, por mecánico y por trabajo, con lo previsto frente a lo fichado. Botón para exportar a Excel.',
          'Registro: todo lo ocurrido (empezar, cambios, paradas, paradas automáticas, avisos de tiempo, correcciones, anulaciones y exportaciones), con dispositivo e IP. No se puede modificar.',
          'Acceso directo para administración: app.talleresreyman.es/fichajes.'
        ] }
      ] }
    ]
  },
  {
    id: 'jornada-oficina', v: 'oa', icono: '📅', t: 'Jornada para oficina',
    secciones: [
      { t: 'Control y correcciones', b: [
        { lista: [
          'Quién está dentro, en pausa o fuera, y las incidencias: sin salida, sin entrada, pausa sin cerrar, fuera de horario, llegada tarde, fuera del taller…',
          'Peticiones de corrección de los trabajadores: atiéndelas desde aquí.',
          'Corregir: añadir un fichaje, cambiar la hora o anular, siempre con motivo (olvido de fichaje, error de botón, caída del sistema u otro). El original se conserva y el trabajador da su conformidad.',
          'Informes del periodo en PDF y Excel.'
        ] }
      ] }
    ]
  },
  {
    id: 'asistente', v: 'oa', icono: '💬', t: 'Asistente de WhatsApp',
    secciones: [
      { t: 'IA total', b: [
        { lista: [
          'IA total ACTIVADA: el asistente atiende todas las conversaciones.',
          'IA total DESACTIVADA: en horario, a los clientes conocidos los atendéis vosotros. Se reactiva sola al cierre del taller.'
        ] }
      ] },
      { t: 'Contactos especiales', b: [
        { p: 'Proveedores, profesionales o lavado que escriben al WhatsApp del taller pero no son clientes. El asistente les contesta con un «recibido» y os avisa, en vez de atenderles como a un cliente.' },
        { pasos: ['Pulsa «+ Alta».', 'Escribe el nombre y el teléfono (9 cifras) y elige el tipo.', 'Pulsa «Dar de alta». Para quitarlo, «Quitar».'] }
      ] }
    ]
  },
  {
    id: 'indicadores', v: 'oa', icono: '📊', t: 'Indicadores de taller',
    secciones: [
      { t: 'Qué mide cada indicador', b: [
        { lista: [
          'Ocupación = horas fichadas en OT ÷ horas de presencia. ¿Cuánto del tiempo en el taller se pasa con coches?',
          'Eficiencia = horas vendidas ÷ horas fichadas en OT. ¿Se vende el tiempo que se trabaja?',
          'Productividad = horas vendidas ÷ horas de presencia. El indicador principal. Objetivo: 85 % (verde ≥ 85 %, ámbar 75–85 %, rojo < 75 %).'
        ] },
        { p: 'Los mecánicos no ven los indicadores.' }
      ] },
      { t: 'De dónde salen los datos', b: [
        { lista: [
          'Horas vendidas: artículos de mano de obra (códigos MO) de los albaranes de GemiCar, por fecha de albarán. Es lo mismo que la «Estadística de ventas de artículos» de GemiCar filtrada por tipo MO. Llegan cada día de lunes a viernes a las 16:20.',
          'Horas fichadas: el fichaje por trabajo de la app. Las horas de cada OT se reparten entre los mecánicos según lo que ha fichado cada uno en ella. Las de OT sin fichajes cuentan para el taller, no para un mecánico.',
          'Presencia: los turnos de cada mecánico menos festivos, vacaciones, bajas y permisos.'
        ] },
        { ojo: 'El primer mes sale «datos en periodo de adaptación»: los mecánicos se están acostumbrando a fichar y los números pueden bailar.' }
      ] },
      { t: 'Pantallas y filtros', b: [
        { lista: [
          'Resumen: horas vendidas, fichadas y de presencia; los tres indicadores en medidores con su semáforo y la comparación con el periodo anterior; una barra con en qué se va la presencia (en OT, sin OT, sin fichar) y la línea de las horas vendidas; el ranking de productividad por mecánico y un rosco del tiempo sin OT.',
          'Por mecánico: sus indicadores, la ocupación de cada semana y en qué se le va el tiempo sin OT.',
          'Evolución: media de 12 meses, mejor mes y meses en objetivo; gráfica de la productividad mes a mes con la línea verde del objetivo; y las horas vendidas frente a la presencia de cada mes.',
          'OT con desvío: OT donde se ha fichado más de lo vendido (más del 25 % o más de 0,5 h).',
          'Facturación: horas vendidas × precio neto de la hora frente al coste de personal del mes.',
          'Filtros: mes, semana o fechas, un mecánico o todo el taller, y tipo de trabajo (mecánica, neumáticos, diagnóstico, eléctrica, revisiones…).',
          'Botones para descargar el Excel de OT y de fichajes, y el PDF del mes.'
        ] }
      ] }
    ]
  },

  // ---------------- Solo administración ----------------
  {
    id: 'doble-factor', v: 'oa', icono: '🔐', t: 'Verificación en dos pasos',
    secciones: [
      { t: 'Qué es y a quién se le pide', b: [
        { p: 'Administración y oficina tenéis acceso a datos del personal (nóminas, contratos, usuarios). Por eso, además del PIN, la app pide un código de 6 números cuando entráis desde un dispositivo nuevo. Aunque alguien vea tu PIN, sin tu móvil (o tu correo) no puede entrar. A los mecánicos no se les pide.' }
      ] },
      { t: 'Activarla la primera vez', b: [
        { pasos: ['Entra con tu PIN. La app te pedirá activar la verificación.', 'Elige «📱 App de autenticación» (recomendado) o «📧 Código por correo».', 'App: instala Google Authenticator o Microsoft Authenticator (gratis). En el móvil pulsa «➕ Añadir a mi app de autenticación»; en el ordenador, escanea el QR con la app. Si no funciona, copia la clave a mano.', 'Escribe el código de 6 números que te da la app (o el que te llega al correo) y pulsa «Activar».', 'Guarda los 8 códigos de recuperación (cópialos, descárgalos o apúntalos en papel). No se vuelven a mostrar.'] },
        { ojo: 'Si el código de la app no vale, comprueba que la fecha y hora del móvil están en automático.' }
      ] },
      { t: 'Entrar en el día a día', b: [
        { lista: ['Con «No volver a pedirlo en este dispositivo durante 30 días» marcado, en tu móvil o tu ordenador de siempre solo te lo pide una vez al mes.', 'En un dispositivo nuevo: PIN y después el código de la app.', 'Si no tienes el móvil a mano: «Enviarme el código al correo» o «Usar un código de recuperación».', '5 códigos incorrectos seguidos bloquean 15 minutos.'] }
      ] },
      { t: 'Mi seguridad (Mi área → 🔐 Mi seguridad)', b: [
        { lista: ['Ver cuántos códigos de recuperación te quedan y generar 8 nuevos (los anteriores dejan de valer).', '«Cambiar de móvil o de método»: la configuras de nuevo en ese momento.', 'Ver tus dispositivos de confianza y quitarlos todos (p. ej. si has vendido un móvil).'] }
      ] },
      { t: 'Si alguien pierde el móvil', b: [
        { p: 'Si tiene códigos de recuperación, entra con uno y pulsa «Cambiar de móvil». Si no, administración lo reinicia en Ajustes → Usuarios con el botón 🔐 de esa persona: se cierran sus sesiones y la configura de nuevo al entrar. En Ajustes se ve con la etiqueta «🔐 2 pasos» quién la tiene activa y con «🔐 Sin activar» quién no.' },
        { ojo: 'Si es administración quien pierde el móvil y los códigos, se reinicia desde el servidor con: node server/cli.js reiniciar-2fa reyman <usuario>.' }
      ] }
    ]
  },
  {
    id: 'usuarios', v: 'a', icono: '👥', t: 'Ajustes: usuarios y permisos',
    secciones: [
      { t: 'Usuarios', b: [
        { pasos: [
          'Ajustes → Usuarios → «+ Nuevo usuario».',
          'Nombre, usuario (sin espacios), correo (para la copia del acuerdo y los informes) y rol.',
          'Móvil: para poder escribirle por WhatsApp desde la lista de usuarios (botón 💬).',
          'Para mecánicos, marca sus situaciones de GemiCar (por ejemplo 051 EN REP BRYHAN): así le salen sus coches.',
          '«Notificaciones solo en horario laboral» activa la desconexión digital.',
          'Pulsa «Crear usuario». La primera vez que entre elegirá su PIN.'
        ] },
        { lista: [
          '🔑 en la lista de usuarios (o «Reiniciar PIN» dentro de Editar): si alguien olvida el PIN o se bloquea. Elegirá uno nuevo al entrar.',
          'Desmarca «Usuario activo» para dar de baja a alguien sin perder su historial.',
          '🧪 «Usuario de prueba»: para probar la app o la tablet sin que llegue nada a nadie. No firma el acuerdo, no genera avisos para oficina, no recibe ni envía notificaciones ni correos, sus notas salen marcadas como PRUEBA y no cuenta en los indicadores. Al terminar, el botón 🧹 Limpiar de su fila anula todos sus fichajes, borra sus notas y fotos y cierra su sesión (el registro de jornada, si fichó, no se puede borrar por ley).',
          'En cada usuario se ve si ha firmado el acuerdo de uso, con su PDF y un botón para reenviarlo.'
        ] }
      ] },
      { t: 'Tablets del taller (modo tablet)', b: [
        { pasos: [
          'Ajustes → 📱 Tablets → «+ Autorizar una tablet» y ponle un nombre.',
          'Sale un QR y un enlace: escanéalo con la cámara de la tablet (o envíatelo por WhatsApp) y ábrelo en Chrome. Solo se muestra una vez.',
          'En la tablet, instala la app desde el menú ⋮ → «Instalar app» y fíjala con «Anclar aplicación» de Android para que no se pueda salir de ella.'
        ] },
        { lista: [
          'En la tablet solo entran los mecánicos, sin notificaciones personales, y cada uno empieza en Taller.',
          'Solo hay una sesión abierta a la vez; la sesión se cierra sola tras el tiempo sin tocar que elijas (de 60 s a 5 min).',
          '«Quitar» cierra al momento la sesión que tenga abierta y la tablet deja de valer. Si se pierde o se cambia de tablet, quítala y autoriza la nueva.',
          'Las entradas desde la tablet aparecen en el Historial con 📱.'
        ] }
      ] },
      { t: 'Permisos por rol', b: [
        { p: 'Ajustes → Permisos. Elige el rol (Administración, Oficina, Mecánico), marca o desmarca permisos y pulsa «Guardar permisos». Administración tiene siempre todos.' }
      ] },
      { t: 'Historial', b: [
        { p: 'Ajustes → Historial: quién ha hecho qué y cuándo (entradas, PIN, avisos, botones, correcciones, cambios de usuarios, ajustes…). Se puede filtrar por persona.' }
      ] }
    ]
  },
  {
    id: 'version', v: 'a', icono: '⬆️', t: 'Ajustes: versión y actualizaciones',
    secciones: [
      { t: 'Actualizar la app', b: [
        { lista: [
          'Ajustes → Versión muestra la versión instalada en el servidor y la última disponible, con los cambios pendientes.',
          '«⬆ Actualizar el servidor»: instala la última versión. La app se para 1 o 2 minutos.',
          '«🔍 Comprobar ahora»: mira si hay versión nueva sin esperar.',
          '«🔄 Forzar recarga en todos»: hace que todos los móviles y ordenadores recarguen la app en menos de un minuto.'
        ] }
      ] }
    ]
  },
  {
    id: 'vigilante', v: 'a', icono: '🛡️', t: 'Vigilante IA',
    secciones: [
      { t: 'Qué vigila', b: [
        { lista: [
          'Salud del sistema: flujos de n8n que fallan o han dejado de ejecutarse, n8n sin informar, datos de GemiCar que no llegan, avisos urgentes sin atender y avisos acumulados.',
          'OT atascadas: esperando recambio, parados, sin presupuesto, acabados sin avisar o sin recoger, en reparación sin mecánico o con la entrega pasada.',
          'Fichajes: mecánicos sin fichar a las 10:00 y trabajos muy por encima del tiempo previsto.',
          'Resumen del día (IA) cada mañana en «Para saber hoy» e informe semanal (IA) los lunes.'
        ] },
        { p: 'Las tres primeras son reglas sin coste. La IA solo se usa para redactar el resumen y el informe.' }
      ] },
      { t: 'Configurar', b: [
        { lista: [
          'Ajustes → 🛡️ Vigilante: interruptor general, «Activar todo» / «Apagar todo» e interruptor por sector.',
          'En los sectores con IA se elige el modelo (Haiku, económico; Sonnet, mejor análisis) y se puede «Probar ahora».',
          'Gasto en IA del mes y del día, con topes (por defecto 5 $ al mes y 20 llamadas al día). Al llegar al tope la IA se para y llega un aviso.',
          'Umbrales de las reglas (días esperando recambio, días parado…).',
          '«Lo que has pedido no avisar»: lo silenciado con 🔕 o ⛔, con botón «Volver a avisar».'
        ] }
      ] }
    ]
  },
  {
    id: 'indicadores-admin', v: 'a', icono: '⚙️', t: 'Indicadores: ajustes',
    secciones: [
      { t: 'Ajustes (⚙️ en Indicadores)', b: [
        { lista: [
          'Objetivo de productividad y umbral ámbar, precio neto de la hora (56,50 €), umbrales de desvío y fecha de inicio (el primer mes es de adaptación).',
          'Mecánicos incluidos: marca quién entra en los indicadores (José/053 es opcional).',
          'Vacaciones, bajas y permisos: añade cada ausencia con trabajador, tipo y fechas. Se restan de la presencia.',
          'Informe mensual: el día 1 de cada mes se envía el PDF del mes anterior desde talleresreyman@gmail.com. Se puede poner el correo de destino y «Enviar ya».'
        ] }
      ] },
      { t: 'Datos del mes', b: [
        { lista: [
          'En Facturación, con un mes elegido: coste de personal del mes (de la nómina).',
          'Presencia del taller a mano: solo para meses en los que los turnos no estaban en la app (por ejemplo octubre 2026: 308 h).'
        ] }
      ] },
      { t: 'Turnos de los mecánicos', b: [
        { p: 'La presencia sale del horario por turnos de cada uno, en Jornada → Configuración → Horarios. Por ejemplo, semanas alternas: entrada a las 7:00 (L–J 9 h, V 8 h) y a las 8:00 (L–J 8 h, V 7 h).' }
      ] }
    ]
  },
  {
    id: 'jornada-admin', v: 'a', icono: '📅', t: 'Jornada: configuración',
    secciones: [
      { t: 'Opciones', b: [
        { lista: [
          'Activar el registro de jornada: mientras esté desactivado solo lo ve administración.',
          'Horarios: horas teóricas por trabajador o por turnos (una semana fija o dos alternas desde un lunes).',
          'Tablet del taller: se autoriza con un enlace de un solo uso (app.talleresreyman.es/terminal). Cada fichaje pide nombre y PIN.',
          'Ubicación (opcional, apagada): solo comprueba «en el taller sí/no» al fichar. Antes de activarla hay que informar a la plantilla.',
          'Horas extra: precio por trabajador, cierre del mes, acumulado anual (tope 80 h, aviso a las 70 h) y envío a la gestoría por correo.',
          'Inspección: código de acceso de un solo uso para la Inspección de Trabajo (app.talleresreyman.es/inspeccion), con caducidad. Todo lo que consulta queda registrado.'
        ] }
      ] }
    ]
  },
  {
    id: 'dentro', v: 'a', icono: '🔧', t: 'Cómo funciona por dentro',
    secciones: [
      { t: 'Piezas', b: [
        { lista: [
          'La App Reyman corre en el servidor VPS (app.talleresreyman.es), con su propia base de datos. El código está en GitHub.',
          'n8n (n8n.talleresreyman.es) es el motor de automatizaciones: WhatsApp, correo, avisos, presupuestos y albaranes.',
          'OFICINA2 lee GemiCar (solo lectura) y manda los datos al servidor: las OT cada minuto de lunes a viernes, y las horas vendidas cada día a las 16:20 (tarea «GemiCar - horas vendidas»).',
          'Cada noche: copia de la base de datos de la app a OneDrive (COPIAS APP REYMAN) y fotos de las OT a OneDrive (FOTOS OT).',
          'Los correos de la app (acuerdos, informes, horas extra) salen desde talleresreyman@gmail.com.'
        ] }
      ] }
    ]
  },

  // ---------------- Problemas frecuentes ----------------
  {
    id: 'problemas', v: 'moa', icono: '❓', t: 'Problemas frecuentes',
    secciones: [
      { t: 'Preguntas', b: [
        { faq: [
          ['No me sale un coche que me han pasado.', 'Los datos de GemiCar llegan cada minuto en horario de taller. Espera un momento y desliza para recargar. Si sigue sin salir, comprueba con oficina que la OT está en tu situación (051, 052, 053).'],
          ['No puedo empezar un trabajo.', 'La OT tiene que tener trabajos en GemiCar; si no, pide a oficina que los añada. Si la jornada está activada, tienes que haber fichado la entrada y no estar en pausa.'],
          ['Se me olvidó parar un trabajo.', 'A las 15:55 se para solo y oficina lo revisa. Avisa a oficina con la hora real para que lo corrija.'],
          ['No me llegan las notificaciones.', 'Comprueba que pulsaste «Activar» y que el móvil no las tiene bloqueadas. En iPhone la app tiene que estar instalada en la pantalla de inicio. Si tienes desconexión digital, fuera de horario no llegan.'],
          ['Me he bloqueado con el PIN.', 'Espera 15 minutos o pide a administración que te reinicie el PIN.'],
          ['La app se ve rara o le falta algo.', 'Pulsa «Actualizar» si aparece el aviso de versión nueva, o cierra la app y vuelve a abrirla.']
        ] }
      ] },
      { t: 'Para oficina y administración', v: 'oa', b: [
        { faq: [
          ['Los indicadores salen con 0 horas vendidas.', 'No han llegado los datos de OFICINA2. Comprueba que OFICINA2 está encendido y que la tarea «GemiCar - horas vendidas» se ha ejecutado (archivo horas_vendidas.log en C:\\CopiaLectura).'],
          ['La productividad de un mes antiguo no cuadra.', 'Si en ese mes no estaban los turnos en la app, pon la presencia del taller a mano en Indicadores → Facturación → datos del mes.'],
          ['Un aviso se repite o no sirve.', 'Si es del Vigilante, usa 🔕 o ⛔. Si es de otra automatización, coméntalo para ajustarla.']
        ] }
      ] }
    ]
  }
];

// Capítulos de una versión, con las secciones que le corresponden
export function manual(version) {
  const letra = { mecanico: 'm', oficina: 'o', admin: 'a' }[version] || 'm';
  return CAPITULOS.filter(c => c.v.includes(letra)).map(c => ({ ...c, secciones: c.secciones.filter(s => !s.v || s.v.includes(letra)) }));
}
