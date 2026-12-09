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
      { t: 'Barra de arriba: vista ADM · MEC y tamaño PC · Tablet · Móvil', b: [
        { p: 'PC · Tablet · Móvil: la app se pone sola según el tamaño de la pantalla. En PC todo es más compacto (botones a tamaño de ratón y dos columnas); en tablet y móvil, botones grandes para el dedo. Si tocas otro, ese aparato se queda en ese modo (sale subrayado); tocándolo otra vez vuelve a automático.' },
        { p: 'ADM · MEC (administración y oficina): con el mismo usuario ves la app como administración o como un mecánico, con sus pantallas y sin lo que un mecánico no ve (importes, Ajustes…). Cada vista guarda sus propios indicadores. Se recuerda en cada aparato.' }
      ] },
      { t: 'Abrir la app e instalarla en el móvil', b: [
        { p: 'La App Reyman se abre en el navegador, en app.talleresreyman.es. Conviene instalarla en el móvil para tenerla como una app más y recibir notificaciones.' },
        { pasos: [
          'Android (Chrome): abre app.talleresreyman.es, toca el menú ⋮ y elige «Instalar app» o «Añadir a pantalla de inicio».',
          'iPhone (Safari): abre app.talleresreyman.es, toca el botón Compartir (el cuadrado con la flecha) y elige «Añadir a pantalla de inicio».',
          'A partir de ahora ábrela siempre desde el icono REYMAN de la pantalla de inicio.'
        ] },
        { ojo: 'En iPhone las notificaciones solo funcionan si la app está instalada en la pantalla de inicio.' },
        { p: 'En el ordenador la app ocupa todo el ancho de la pantalla; en el móvil y en la tablet en vertical se ve con su tamaño de siempre.' },
        { p: 'Aspecto (05/12/2026): cabecera azul noche con una raya azul Reyman debajo, letra Open Sans para el texto y Poppins para los títulos. Las matrículas salen siempre en MAYÚSCULAS, en negrita y con letra de máquina (todas las letras del mismo ancho), para leerlas de un vistazo.' },
        { p: 'Menú de abajo: si caben, salen todos los apartados. En el móvil salen los tuyos y «☰ Más», que abre todos. Por defecto, mecánicos: Taller, Plan, Mi área…; oficina: Citas, Taller, Avisos y Compras. Los avisos pendientes de los apartados que no están abajo suman en el número rojo de «Más».' },
        { p: '«☰ Más» → «✏️ Personalizar»: con ▲▼ ordenas los de abajo, con ✕ pasan a «Más», con ➕ vuelven abajo y con 🙈 ocultas los que no usas (siguen al final de «Más»). Se guarda en tu usuario: vale en todos tus dispositivos. «↩️ Volver al de mi rol» deja el orden por defecto.' },
        { p: 'Pestañas de la OT: el ✏️ al final de la barra de pestañas las ordena y oculta igual (el Panel siempre sale). Administración, en esas mismas hojas, puede «Fijar para ese rol» el orden por defecto de mecánicos u oficina.' },
        { p: 'Datos que faltan o están mal: si algo no se puede guardar o continuar, además del aviso de abajo, el campo que falta o está mal se marca en rojo y debajo sale el motivo y el formato correcto (por ejemplo «DNI 8 números y letra (12345678Z)», «9 cifras (600 123 456)» o «1234ABC»). La app te lleva hasta él; la marca se quita al escribir.' },
        { p: 'En el móvil la ficha de la OT se mueve entera hacia abajo con el dedo: la cabecera sube y las pestañas se quedan fijas arriba, en varias filas, para cambiar de pestaña sin volver arriba. Nada se desplaza de lado.' }
      ] },
      { t: 'Entrar con tu PIN', b: [
        { pasos: [
          'En la pantalla «¿Quién eres?» toca tu nombre.',
          'La primera vez pone «Primera vez». En la tablet del taller eliges directamente un PIN de 4 a 6 números y lo repites. En tu móvil o en otro ordenador, antes te pide el código de alta (6 números) que te da oficina.',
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
        ] },
        { p: 'App «Reyman» instalada en iPhone o iPad (TestFlight): la primera vez que entras te pide permiso para las notificaciones; pulsa «Permitir». Si lo rechazaste, actívalo en Ajustes del iPhone → Notificaciones → Reyman. El botón 🔔 de la cabecera te envía una de prueba. Al salir de la app (cerrar sesión), ese iPhone deja de recibir tus avisos.' }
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
      { t: 'Arriba en Taller: jornada, indicadores, búsqueda y Nueva OT', b: [
        { p: 'Todo lo de arriba va en una sola franja: el recuadro Jornada (Entrar, Pausa, Salir y «⏳ Tiempo sin OT»), lo que tienes en marcha y los indicadores (cuadrados pequeños).' },
        { p: 'Indicadores: toca uno y vas a su pantalla (Plazas → Plano, Entregas hoy → tablero con las entregas, Parados, Esperan recambio, Sin mecánico, Terminados sin entregar, Fichando, Entran hoy → Citas, Llamadas, Avisos, Mis coches, Mis horas hoy…). Con el ⚙ de al lado eliges cuáles salen y en qué orden (como mucho 8). En Ajustes → 🧩 Vistas están los de la vista ADM y los de la MEC y «↺ Volver a los de serie».' },
        { p: 'Debajo, a la izquierda, el buscador y «＋ Nueva OT» (oficina y administración); a la derecha, las pestañas (Mis coches, En el taller, Fuera, Mecánicos, Plano, Revisiones, Por confirmar).' },
        { p: '«🔄 Actualizar desde GemiCar» ya no está en Taller: está en Ajustes → 🔌 GemiCar (solo administración). GemiCar queda solo de consulta.' }
      ] },
      { t: 'Encontrar una OT y ver qué coches hay', v: 'oa', b: [
        { p: 'El buscador de arriba busca en TODAS las OT abiertas (en el taller y fuera): matrícula, número de OT, cliente, marca o modelo. Sale una lista; toca la fila y se abre la ficha. Si solo hay una, pulsa Intro.' },
        { lista: [
          '🚗 En el taller: solo los coches que están físicamente, por fases (en reparación, parados, prueba/lavado, acabados). El número es coches dentro / plazas.',
          '📋 Fuera del taller: el resto de OT abiertas (citas confirmadas, presupuestos sin coche, para facturar, Trend Cars…) agrupadas por situación, y arriba las marcadas a mano.',
          '⏳ Por confirmar (la última pestaña, más discreta): las OT en 01 y 02 de GemiCar. No son citas confirmadas ni van a entrar al taller hasta confirmarlas, así que no salen en «Fuera del taller» ni en «Entran hoy». El buscador sí las encuentra.',
          '▦ Tarjetas / ☰ Lista (en Mis coches, En el taller, Fuera del taller, Por confirmar y la búsqueda): en la lista, una fila por OT. «Agrupar por» elige en cada pestaña cómo se separa: por situación de la OT (como las tarjetas), mecánico, recambios, fecha de entrega, en taller / fuera o sin agrupar. Cada grupo se pliega tocando su título; «Abrir todos» y «Cerrar todos» los mueven a la vez. Toca el título de una columna para ordenar.',
          '«⚙️ Columnas» elige qué columnas ves y en qué orden: en taller, matrícula, vehículo, OT, cliente, situación, recambios, mecánico, quién está fichando, trabajos hechos, días, fechas de entrada, reparación y entrega, km, avería, plaza, llave, fotos y coche de sustitución. Con «Solo para esta pestaña» cada pestaña tiene las suyas; si no, valen para todas. Todo se guarda en ese dispositivo.',
          'Para ensanchar o estrechar una columna, arrastra el borde derecho de su título. «Anchuras automáticas» lo deja como al principio. Se guarda en ese dispositivo.',
          'Cada OT lleva el selector «✓ En taller / ✗ Fuera» (en la tarjeta, en la fila corta, en la lista y en la ficha). Por defecto sale según la situación de GemiCar; oficina lo cambia con un toque cuando no coincide (el cliente se lo ha llevado esperando un recambio, o el coche está dentro aunque la situación diga que no). Puesto a mano sale con borde de rayas. Si vuelves a dejarlo como dice la situación, se quita la marca. Queda en las notas de la OT.',
          'Los grupos y las columnas salen plegados: solo matrícula, OT y el selector. Toca el título para ver las tarjetas completas; la app recuerda cuáles dejas abiertos.',
          '🧰 Trabajos y presupuesto: en todas las OT (de la app y de GemiCar), cada línea de mano de obra del presupuesto de la app sale sola en la pestaña Trabajos y se puede fichar cuando el presupuesto está ACEPTADO (por el cliente en el enlace o marcado en la app). Si lo acepta en parte, solo sale lo aceptado. Si se quita la línea, o el presupuesto se anula, vuelve a pendiente o el cliente no lo acepta, el trabajo pendiente y sin fichar desaparece. 🗑 en cada trabajo puesto en la app lo quita de la OT (si viene del presupuesto, la línea sigue en el presupuesto pero ya no sale para fichar); con tiempo fichado no se puede quitar. Al crear un trabajo nuevo con «🧰 Añadir trabajo» (pestaña Trabajos), la app pregunta si también lo sumas al presupuesto (al borrador que haya o a uno nuevo), sin duplicarlo. En las OT de GemiCar abiertas hoy, hasta que la app las cargue por la noche, el trabajo solo se puede añadir al presupuesto.',
          '🔢 Numeración: las OT reales de la app siguen la serie A de GemiCar (1-A-…) y los presupuestos, el número de GemiCar («PRE 26123»). El número por el que siguen se pone en Ajustes → 10 Presupuestos y facturación → «Series y numeración». Desde ese momento no se abren OT en GemiCar. Las OT de prueba siguen como APP-….',
          '«➕ Nueva OT» (arriba a la derecha; pone «(prueba)» mientras las OT de la app sean de prueba) crea una OT en la app: matrícula, cliente, situación, km, entrada, avería y trabajos. Sale con la marca PRUEBA y número APP-…; no va a GemiCar. Los mecánicos pueden fichar en ella como en cualquier OT.',
          '«💬 WhatsApp enviados» (Panel de la OT, abajo): todo lo que la app ha mandado por WhatsApp a esa OT y a su coche (avisos automáticos, documentos, informe, llamada perdida), cuándo, a qué móvil, quién lo mandó y si llegó: ✓ enviado, ✓✓ entregado, ✓✓ azul leído, ⚠️ no llegó.',
          '«📣 Enviar un aviso al cliente» (Panel de la OT, abajo, o dentro de «💬 WhatsApp enviados»): manda a mano cualquier aviso automático de la OT por si no salió solo (cita, reparación con la OR, presupuesto, recordatorio, terminado con el albarán, reseña, encuesta). Ves el texto, si ya salió y cuándo. «📤 Enviar al cliente» te deja elegir el teléfono (el del cliente, otro de la ficha, uno usado antes u otro número, como al enviar un presupuesto) y sale al momento aunque el aviso esté en simulación o prueba; «🧪 A mi móvil» lo manda al móvil de prueba. Lo mandado a mano no lo repite el automático en los 7 días siguientes.',
          'En la ficha de una OT creada en la app, toca las fechas de arriba (Entrada · Reparación · Entrega prevista, con ✏️) o «📅 Fechas y datos» del Panel para cambiar a mano la entrada o la cita, la reparación, la entrega prevista, los km y la avería. La avería (lo que pide el cliente) se apunta también arriba de la ficha, junto a «AVERÍA / MOTIVO», con «✏️ Editar», sin hacer la recepción. También en las OT de GemiCar: ahí lo cambiado se queda en la app (GemiCar no se toca) y la cita y sus avisos siguen la fecha de GemiCar. El Panel trae además «➕ Trabajo», «🏁 Cerrar OT» y «🗑️ Anular». El cambio de situación se aplica al momento. El albarán a GemiCar no está en las OT de prueba.',
          '💶 → 🧾 → 📄 Arriba del Panel de cada OT sale el seguimiento: Presupuesto (sin hacer, ⏳ pendiente de respuesta, 👍 aceptado o 👎 no aceptado), Albarán (sin albarán, ⏳ pasando a GemiCar, ✔ en GemiCar) y Factura (✔ con su número cuando GemiCar la hace; se actualiza una vez al día). Toca «Presupuesto» para hacerlo, abrirlo, imprimirlo, enviarlo o apuntar si el cliente lo acepta, sin salir de la OT. Toca «Albarán» para pasarlo a GemiCar: coge las líneas del presupuesto aceptado. La factura se hace en GemiCar con su botón.'
        ] }
      ] },
      { t: 'Mis coches y Taller', b: [
        { p: 'La pantalla Taller tiene dos pestañas:' },
        { lista: [
          'Mis coches: los que están en tu situación de GemiCar (051 Bryhan, 052 Alex, 053 José/Ángel). Cuando oficina te pasa un coche, aparece aquí y te llega una notificación (solo en horario del taller; de noche o en fin de semana no se avisa, lo verás al entrar).',
          'En la OT → Trabajos, el botón ✔ marca un trabajo como hecho aunque el coche no esté terminado (si estaba en marcha, se para). Deja de contar como pendiente en Plan. ↩ lo vuelve a dejar pendiente.',
          'Arriba de «Mis coches», el desplegable 📅 Entran hoy: los coches con cita para hoy, por orden de hora. Tócalo para plegarlo o desplegarlo.',
          '🔄 Actualizar desde GemiCar (administración, en Ajustes → 🔌 GemiCar, y en el informe cuando falta el presupuesto): trae al momento lo último que llegó de GemiCar y pide a OFICINA2 que mande los datos nuevos (llegan en 2-5 minutos si el ordenador está encendido), también fuera de horas.', 'Taller: los coches en desplegables por situación de GemiCar, con las 03 CITA CONFIRMADA arriba del todo. Toca una situación para abrirla o cerrarla (la app recuerda cuáles dejaste abiertas); al buscar se abren solas. Dentro, por orden de llegada (fecha de entrada, la más cercana arriba). Arriba a la derecha de cada coche se ve 📅 la fecha de entrada: «Cita» si es futura y «Hoy» si entra hoy. Arriba puedes filtrar por grupo: En reparación, Parados, En prueba / lavado, Acabados y Entran hoy.'
        ] },
        { p: 'Los datos vienen de GemiCar y se actualizan solos cada minuto, de lunes a viernes, en horario de taller. Arriba pone la hora de la última actualización.' },
        { p: 'Usa el buscador 🔍 para encontrar un coche por matrícula, número de OT, marca, modelo o avería.' }
      ] },
      { t: 'La ficha de cada coche', b: [
        { p: 'En la lista, cada coche sale con lo esencial (OT, entrega, trabajos, si alguien está fichando) y el botón ▶ Empezar o ⏸ Parar para fichar sin entrar. Toca el coche para abrir su ficha: una ventana propia con todo lo de esa OT. Se cierra con ←, con el botón Atrás del móvil o con Esc.' },
        { lista: [
          'Arriba, siempre: la matrícula en grande con la marca y el modelo; debajo, OT, cliente, km, nº de llave, situación de recambios y coche de sustitución; a la derecha, las fechas de entrada, reparación y entrega prevista juntas (en rojo si ya pasó; ✏️ para cambiarlas) y la situación. En la segunda línea, la AVERÍA / MOTIVO como título con «✏️ Editar», el seguimiento PRE › ALB › FACT en pequeño (cada uno con «＋» para hacer uno nuevo) y el fichaje (▶ Empezar o ⏸ Parar).',
          '🔩 Recambios: lo comprado a proveedores para esta OT (albaranes y pedidos de GemiCar con el número de OT apuntado en la línea): proveedor, fecha, referencia, descripción y unidades. Los precios y el coste total solo los ve dirección.',
          '🔩 Situación de recambios (pestaña Recambios, arriba): «✏️ Cambiar» y elige (pendiente de pedir, pedido, recibido parcial, recibido completo, sin recambios, las de GemiCar) o escribe otra. Se guarda en la app y manda sobre la de GemiCar; sale en la tarjeta del coche. Oficina y administración.',
          'Panel (la primera pestaña, antes «Resumen»): es el panel de control de la OT. A la izquierda, el recorrido del coche en orden: 1 Cita, 2 Recepción, 3 Diagnosis y presupuesto, 4 Reparación (situación, trabajos, recambios y coche de cortesía), 5 Calidad y 6 Entrega; cada paso con ✔ hecho, ● en curso u ○ pendiente y su botón a la derecha. A la derecha: Info para el cliente, documentos para imprimir y botones del cliente, notas (📝 Nota y ✅ Terminado) y buscar recambios.',
          '🚗 Recepción (oficina y administración; en el Panel, botón «Hacer recepción»): al recibir el coche se apuntan los km, el combustible, el nº de llave, los golpes o marcas que ya trae (toca las zonas y, si quieres, haz fotos), los objetos de valor, lo que pide el cliente, si quiere presupuesto previo, autoriza hasta un importe o renuncia al presupuesto, si renuncia a llevarse las piezas cambiadas (por ley se le entregan salvo que renuncie), su NIF y domicilio, la fecha prevista de entrega (obligatoria), por dónde avisarle y el coche de sustitución si se le deja. Si renuncia al presupuesto, escribe a mano «RENUNCIO AL PRESUPUESTO» en el recuadro de la firma y firma debajo. El cliente firma con el dedo en la tablet (en el recuadro del taller sale el sello con la firma de Talleres Reyman, el mismo de GemiCar), y queda la hoja de recepción en PDF (orden de reparación y resguardo de depósito): todo en una sola página, con los datos del cliente, los datos completos del coche (marca, modelo, bastidor, motor, combustible, color y matriculación, de la ficha del vehículo), las condiciones y las firmas. La letra es de 10 puntos como mínimo, que es lo que exige la ley. Si hay que repetirla, la anterior no se borra: queda sustituida con el motivo, y las dos salen en el Historial. El mecánico ve que la recepción está hecha, pero no la puede hacer.',
          '🚙 Dibujo del coche en la recepción y en la orden de reparación: sale el tipo de coche según el modelo (turismo, SUV, monovolumen o furgoneta); si no acierta, cámbialo en el desplegable junto a «Estado del coche». Los golpes se numeran en el dibujo. Ajustes → Recepción del coche → «Cómo se marcan los daños»: eligiendo zonas de la lista (como siempre) o tocando el dibujo en el punto exacto; cada punto lleva su zona (puedes cambiarla) y una nota (rayón, bollo, piloto roto…), y 🗑 lo quita.',
          '🤝 Entrega (oficina y administración; en el Panel, botón «Hacer entrega»): al entregar el coche se ponen los km, los trabajos realizados, qué pasa con las piezas sustituidas, la forma de pago y si se le ha explicado el trabajo, y firma el cliente. Sale la hoja de entrega en PDF con la garantía (3 meses o 2.000 km, lo que antes ocurra). Arriba se ve el control de calidad del mecánico y, si tiene un coche de cortesía sin devolver, avisa. En el Panel se ve también si el control de calidad fue correcto o con incidencias.',
          'Trabajos: cada línea con su tiempo previsto y lo fichado; ▶ empieza ese trabajo directamente. Debajo, la planificación y los materiales.',
          '🩺 Diagnosis: arriba, «🩺 Abrir Reyman Diag con este coche»: en el móvil, la tablet o la app «Reyman» abre la app Reyman Diag con la OT, la matrícula y el bastidor (si no está instalada, la web), y la lectura se guarda en esa OT. ' +
          '🩺 Diagnosis: los informes del Autel de esa OT (Pre-Scan, Post-Scan, Normal Scan, prueba de batería, neumáticos TBE), con fecha y tipo; tócalos para abrir el PDF. Si se hicieron sin número de OT, salen los del mismo bastidor. Para que lleguen solos, pon siempre el número de OT en el Autel. Más adelante, también las sesiones de Reyman Diag.',
          'Fotos y docs: fotos y vídeos, documentos de la OT y, para oficina, los de la carpeta del cliente.',
          'Cliente (oficina y dirección): ficha completa del cliente (nº de cliente, NIF y si está verificado, móvil, teléfono, correo, dirección, cliente desde, número de visitas, personas de contacto y sus otros coches; avisa si está bloqueado), Info para el cliente, Informe para el cliente, envío de OR, PRE, ALB y FACT y los móviles con la app Reyman Connect (ver y cerrar). El NIF, el teléfono y la dirección solo los ve oficina y administración.',
          'Vehículo: ficha completa del coche (bastidor, marca, modelo, combustible, 1ª matriculación, últimos km, motor, color, neumáticos, códigos de llave y radio), los titulares (actuales y anteriores), la próxima revisión y, para oficina, el libro de mantenimiento. Los datos de GemiCar de la OT siguen debajo, en «Datos de GemiCar de esta OT».',
          '🕘 Visitas y piezas: todas las visitas del coche al taller (fecha, OT, km, avería y trabajos; tócalas para ver el detalle) y las piezas que se le han puesto, con cuántas veces, la última fecha, los km y la OT. Los importes solo los ve dirección. Si le toca la revisión en menos de 30 días, sale también en el Resumen.',
          'Historial: todo lo que ha pasado en la OT, lo más reciente arriba: cambios de situación de GemiCar (desde el 08/11/2026), notas, fichajes, fotos, envíos al cliente y planificación. En el Panel pone desde cuándo está en la situación actual.',
          'Cada ficha tiene su propio enlace (…/#/taller/ot/<número>), para abrirla directamente desde otro sitio.'
        ] },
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
    id: 'plan', v: 'moa', icono: '🗓️', t: 'Planificación: carga y reparto del trabajo',
    secciones: [
      { t: 'Carga del taller (todos)', v: 'moa', b: [
        { pasos: [
          'Entra en «🗓️ Plan»: se abre en «📊 Carga». Arriba eliges «Esta semana», «Próxima» o cualquier fecha.',
          'El cuadro tiene una fila para el taller, una por mecánico, los coches sin mecánico y la oficina. En cada casilla: horas libres (grande) y trabajo de capacidad. Verde = hay hueco, ámbar = justo, rojo = lleno.',
          'La capacidad es el turno de cada uno quitando festivos, ausencias y una reserva para imprevistos (15 %).',
          'Ausencias de unas horas (médico, un imprevisto…): en el detalle del día pulsa «➕ Ausencia», elige quién, de qué hora a qué hora y el motivo. Solo se descuenta ese tramo: sale un bloque gris «🩺 Ausente» y el trabajo se reparte alrededor. Marca «Todo el día» para el día entero. Toca el bloque gris para quitarla. También se pueden apuntar en KPIs → Ajustes → Ausencias (con horas o sin ellas).',
          'Mecánicos: en el detalle del día pulsa «➕ Apuntar mi ausencia» (médico, imprevisto, baja; de hoy en adelante). Cuenta al momento en la carga y a la oficina le llega un aviso. Las vacaciones las apunta la oficina. Puedes quitar la tuya tocando el bloque gris.',
          'El trabajo de cada coche es la mano de obra de su OT en GemiCar menos lo ya fichado, colocado lo antes posible desde que el coche entra (o desde la hora de la cita), por orden de entrega.',
          'El mecánico de cada coche sale de «Num. llave» de la OT (AL, JOS, BRY…) o de su situación (051/052/053). Se cambia en «Coches y asignación».',
          'Si una OT no trae tiempos (❔), apunta las horas en el coche para que cuenten.',
          'Tareas fijas: quien entra a las 7:00 tiene «🚗 Sacar coches» (30 min) al empezar y los mecánicos «🅿️ Meter coches» (15 min) antes de salir; ya se descuentan de su tiempo. En Taller les sale «Te toca: … ▶ Fichar» a esa hora. Se cambian en ⚙️ Ajustes de la carga.',
          'Trabajos en dos veces (p. ej. desmontar el FAP para limpiarlo y montarlo días después): pulsa «✂️ Desmontar / montar» en el coche y elige a las cuántas horas o días se monta. El tiempo se parte en dos y el montaje no se coloca hasta que pasa la espera.',
          '«Lo que hay que mirar» avisa de las entregas que no se llegan a cumplir, coches sin tiempos o sin mecánico y el primer hueco libre para dar una cita.',
          'Toca un día para ver el detalle por horas de cada mecánico y las tareas de oficina de ese día.',
          'Oficina: cada cita suma 10 min de preparación (material, presupuesto…) el día que se crea, 8 min de recepción el día y a la hora de la cita y 8 min de recogida el día y a la hora de recogida prevista (o en cuanto pasa a 09 / 10). Los informes de Trend Cars van siempre a José (dentro de su máximo de oficina al día), nunca a Alba. Alba tiene su propia línea de tiempo en el detalle del día: lo que tiene hora va a su hora y lo demás en los huecos. Los minutos se cambian en ⚙️ Ajustes de la carga.',
          'Cambiar el orden: en el detalle del día, arrastra un trabajo a otra posición de la barra (en el móvil, mantenlo pulsado un momento y arrástralo). Si lo sueltas en la fila de otro mecánico, pasa a ese mecánico. Los trabajos ordenados a mano llevan 📌 y van por delante de lo automático; solo lo que se está fichando en ese momento sigue primero. «↺ auto» junto al nombre quita el orden a mano. Lo fijado en Reparto se cambia de mecánico desde Reparto.', 'Cada coche sale en un solo bloque: si una línea de la OT está fijada en Reparto (morado) y el resto va seguido, se ven juntos con el nombre del coche; al pasar el ratón salen todas las partes.'
        ] }
      ] },
      { t: 'Supervisión con IA (oficina)', v: 'oa', b: [
        { pasos: [
          'Arriba de «📊 Carga», el bloque «🤖 Supervisión IA» (plegado: enseña cuántas propuestas hay y una línea del resumen; tócalo para abrirlo). A las 7:40 y a las 13:30 de cada día laborable la IA revisa la carga y deja recomendaciones (llega un aviso al móvil).',
          '«✅ Aplicar» hace el cambio (por ejemplo, pasa el coche a otro mecánico); «✅ Hecho» marca como hecha una que no se aplica sola. «❌ No» pide el motivo: la IA aprende de él.',
          '«Pregúntale a la IA» para un imprevisto: «me entra un embrague para el viernes, ¿quién lo hace?».',
          '«📒 Lo aprendido»: lo que la IA ha aprendido de cómo trabajáis (lo repasa cada lunes con vuestras decisiones y lo que de verdad tarda cada uno). Corrige (✏️) o quita (✕) lo que no sea así, o añade lo que deba saber. Lo que escribe o corrige una persona (👤) la IA no lo cambia. Ya viene apuntada la regla de que a José solo le propone diagnósticos y el resto de trabajos a Alex y Bryhan.',
          'Tiene su propio tope de gasto al mes (10 $); al llegar, se para hasta el mes siguiente. Se cambia en «Lo aprendido» → Modelo y tope.'
        ] }
      ] },
      { t: 'Mi día (mecánicos)', v: 'm', b: [
        { p: 'En «🗓️ Plan» ves el trabajo que oficina te ha asignado para hoy (y con las flechas, otros días): coche, OT, trabajo y tiempo previsto, y lo que llevas fichado. Para empezar un trabajo, ve a «Taller» como siempre. Cuando te asignan algo para hoy te llega un aviso al móvil.' }
      ] },
      { t: 'Repartir el trabajo', v: 'oa', b: [
        { pasos: [
          'Entra en «🗓️ Plan» → «Reparto» y elige el día (hoy, mañana o cualquier otro).',
          'Arriba ves las horas de taller de ese día (turno de cada mecánico en Jornada, sin festivos ni ausencias), lo asignado y lo que queda sin asignar.',
          'Cada mecánico tiene su tarjeta con su turno y una barra: verde si va bien cargado, ámbar si le sobra tiempo y roja si se pasa.',
          'Abajo sale el trabajo sin asignar: en el taller, citas y en espera (recambio o presupuesto). Las OT atrasadas salen en rojo. El tiempo es lo previsto en las líneas de la OT de GemiCar menos lo ya fichado.',
          'En «Asignar la OT a…» eliges el mecánico (★ = lleva esa situación). Tocando el coche se abren sus líneas para asignarlas una a una.',
          '«✨ Proponer reparto» reparte solo por fecha de entrega: cada OT al mecánico que lleva su situación o al que tiene más hueco. Revisa la propuesta y pulsa «Asignar lo marcado».',
          'En cada trabajo asignado, ↔ lo pasa a otro mecánico o a mañana y ✕ lo quita.'
        ] }
      ] },
      { t: 'Tiempo perdido', v: 'oa', b: [
        { p: 'Por mecánico y periodo: presencia (jornada fichada, o su turno si ese día no fichó la jornada), fichado en OT, fichado sin OT por motivo y «sin fichar» (tiempo en el taller que no está en ningún trabajo). También los días con más tiempo sin fichar, la ocupación por día de la semana, los trabajos que se pasan del tiempo previsto y los fichajes que cerró el sistema solo.' }
      ] },
      { t: 'Turnos y demanda', v: 'oa', b: [
        { p: 'Los próximos 14 días: horas de los mecánicos según su turno frente al trabajo que ya hay (asignado, citas y entregas de ese día; el primer día suma lo atrasado). 🔴 falta gente, 🟡 sobra tiempo, 🟢 equilibrado. Sirve para mover turnos, vacaciones o citas. Las citas sin líneas de trabajo en GemiCar no suman tiempo.' }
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
        { lista: ['A oficina le llega un aviso al momento para que pase el coche a la situación que toque (desde el propio aviso o en GemiCar). Tú no cambias la situación: lo hace oficina.', 'Si estabas fichando en ese coche, el trabajo se para solo.', 'En la ficha queda marcado «✅ Terminado».'] }
      ] },
      { t: '✅ Control de calidad', b: [
        { p: 'Al pulsar «✅ Terminado» sale la lista de control de calidad. Antes de avisar:' },
        { lista: [
          'Marca cada punto (trabajos hechos, niveles, apriete de ruedas, sin testigos, fundas retiradas). Si el cliente quiere las piezas, sale también «piezas guardadas».',
          'Prueba en carretera: los km de entrada ya vienen puestos de la OT; solo escribe los km de salida al volver de la prueba. Si no hace falta (escobillas, lámparas…), marca «Sin prueba» y, si hacía falta, di por qué.',
          'Lavado: en las revisiones 031 y 032 es obligatorio; márcalo cuando esté lavado.',
          'Arriba te avisa si hay un fichaje abierto de un compañero o trabajos sin fichar.',
          'Si algo no está, explícalo en la nota: el aviso le llega a oficina como «Terminado con incidencias».'
        ] },
        { p: 'En cada OT se exige el control de calidad salvo que oficina lo haya quitado: en el Panel de la ficha sale «✅ Control de calidad exigido al terminar». Oficina y administración lo quitan o lo vuelven a poner con esa casilla (por ejemplo, en un cambio de escobillas o una OT de solo diagnosis).' }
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
      ] },
      { t: 'Widgets en el iPhone o iPad (Mi área → 📱 Widgets)', b: [
        { p: 'Con la app gratuita Scriptable puedes poner en la pantalla de inicio (o en la de bloqueo) un resumen de la App Reyman: tu trabajo en marcha y tus coches, y, según tu puesto, los coches del taller, los avisos, quién está trabajando o la productividad. El widget solo enseña lo que ya ves en la app y no puede cambiar nada.' },
        { pasos: ['Instala Scriptable desde la App Store.', 'En «Mi área» → 📱 Widgets pulsa «📋 Copiar el script». En Scriptable toca «+», pega y ponle de nombre «Reyman Widget».', 'Vuelve a la app y pulsa «🔑 Crear código». Se copia solo.', 'En Scriptable toca el script → «Pegar código de widget» → Guardar. Debe decir «Conectado».', 'En la pantalla de inicio mantén pulsado → «+» → Scriptable → elige el tamaño.', 'Mantén pulsado el widget → «Editar widget»: en Script elige «Reyman Widget» y en Parameter escribe qué quieres ver: resumen, taller, avisos, fichajes, mio o indicadores.'] },
        { lista: ['Al tocar el widget se abre la App Reyman.', 'Se actualiza solo cada pocos minutos (cuando iOS lo decide). Si no hay conexión enseña lo último con la etiqueta «SIN ACTUALIZAR».', 'Puedes tener hasta 5 códigos, uno por dispositivo.'] },
        { ojo: 'Si pierdes o cambias el móvil, entra en «Mi área» → 📱 Widgets y pulsa «Anular» en su código. Ese widget deja de actualizarse al momento.' }
      ] }
    ]
  },
  {
    id: 'miarea-gestion', v: 'oa', icono: '🗂️', t: 'Mi área: enviar comunicados y documentos',
    secciones: [
      { t: 'Enviar un comunicado', b: [
        { pasos: ['«Mi área» → Gestión → «📢 Nuevo comunicado».', 'Escribe el título y el texto. Para resaltar, pon el texto entre dos asteriscos (**así**); para una lista, empieza la línea con «- ».', 'Si quieres, añade archivos en «📎 Fotos, vídeos o documentos»: «📷 Fotos / vídeos» (cámara o galería) o «📄 Documentos» (PDF, Word, Excel…). Se suben al momento; con ✕ quitas uno. Hasta 10 archivos (fotos y documentos hasta 25 MB, vídeos hasta 150 MB).', 'Elige «Todos» o quita esa casilla y marca a quién va.', 'Deja marcado «Enviar también por correo» si quieres que les llegue al email.', 'Si quieres que salga más tarde, marca «Programar el envío» y pon el día y la hora.', 'Pulsa «Enviar comunicado».'] },
        { p: 'Les llega a la app con aviso al móvil y al correo, desde talleresreyman@gmail.com con el remitente «App Talleres Reyman» y una cabecera que dice que se envía desde la app. Quien no tiene correo en su ficha aparece con ✉️✗: solo lo verá en la app.' },
        { p: 'Los archivos se ven dentro del comunicado en la app: las fotos en miniatura, los vídeos se reproducen ahí mismo y los documentos se abren o descargan (PDF y texto se abren; los demás, como Word, Excel o SVG, se descargan para abrirlos con su programa). Por correo van adjuntas las fotos y documentos si no pasan de 15 MB en total; los vídeos se abren en la app.' }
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
    id: 'datos', v: 'oa', icono: '📑', t: 'Datos: todos los listados',
    secciones: [
      { t: 'Para qué sirve', b: [
        { p: 'Reúne en una pantalla todos los listados que se pueden sacar de la app: OT, líneas de OT, fichajes, citas, avisos, clientes, vehículos, proveedores, albaranes, facturas, pagos, cobros, banco, caja, garantías, préstamos, gases, jornada e historial. Cada uno sale solo a quien tiene permiso para verlo.' }
      ] },
      { t: 'Cómo se usa', b: [
        { lista: [
          'Elige el listado arriba. Si tiene fechas, pon desde y hasta (por defecto, el último mes).',
          'Escribe en Buscar (matrícula, nombre, número…) para filtrar.',
          'En pantalla se ven las 300 primeras filas, con la suma de los importes. «⬇️ Excel» descarga todas las filas con esos filtros.',
          'Cada descarga queda en el historial.',
          'Ordenar: toca el título de una columna (Código, Nombre, NIF…). Un toque, de menor a mayor (▲); otro, de mayor a menor (▼); el tercero vuelve al orden de siempre. Cada listado recuerda su orden para la próxima vez que lo abras, y el Excel sale igual.',
          'Clientes y Vehículos: toca una fila para ver y cambiar su ficha (cliente: nº, NIF, teléfonos, correo, dirección…; coche: VIN, motor, km… y su titular). Arriba, «➕ Cliente nuevo» o «➕ Coche nuevo». Solo oficina y administración.'
        ] }
      ] }
    ]
  },
  {
    id: 'registros', v: 'moa', icono: '🗂️', t: 'Registros del taller',
    secciones: [
      { t: 'Para qué sirve', b: [
        { p: 'Reúne los registros que el taller tiene que llevar: garantías, coches de cortesía, cargas de aire acondicionado, residuos y Libro Taller. Cada uno se enciende o se apaga en Ajustes → Registros del taller.' }
      ] },
      { t: '❄️ Cargas de aire acondicionado', v: 'moa', b: [
        { lista: [
          'Después de cada carga o recuperación pulsa «➕ Apuntar carga».',
          'Busca la OT (o escribe la matrícula), elige el gas y pon los gramos que sacó la máquina y los que cargaste. Marca si tenía fuga.',
          'El técnico eres tú por defecto. Pon tu nº de certificado de gases fluorados.',
          'Arriba sale lo cargado y recuperado del año por gas, y «⬇️ Excel del año» descarga el libro de registro.'
        ] }
      ] },
      { t: '🔁 Garantías', v: 'oa', b: [
        { p: 'Si un coche vuelve antes del plazo de garantía (3 meses o 2.000 km) de una OT con mano de obra, la app crea un aviso y lo pone en «Por decidir», con lo que se hizo la otra vez.' },
        { p: 'Pulsa Decidir: si es garantía, escribe qué falló y el coste para el taller; si no, márcalo como otra avería. Arriba ves cuántas garantías y cuánto han costado este año.' }
      ] },
      { t: '🚙 Coches de cortesía', v: 'oa', b: [
        { lista: [
          'Da de alta cada coche con su ITV y su seguro. Sin ITV o seguro en vigor no se puede prestar, y la app avisa 15 días antes de que caduquen.',
          'Prestar: busca la OT del cliente (rellena nombre, NIF y teléfono), pon el nº del permiso de conducir, km, combustible y los golpes que ya tiene, haz fotos y que firme el conductor. Se abre el contrato en PDF.',
          'Desde la OT: en la ficha de la OT pulsa «🚙 Prestar coche de cortesía». Te lleva aquí con la OT, la matrícula y el cliente ya puestos; si solo hay un coche libre se abre directamente el préstamo, y si hay varios eliges cuál pulsando «Prestar».',
          'Si los km del coche están mal apuntados (por ejemplo, una errata al devolverlo) y pones menos, la app no bloquea: marca «Corregir los km del coche», escribe el motivo y presta. La corrección queda registrada. También puedes corregirlos en «Editar».',
          'Devolver: km, combustible y daños nuevos. La app dice los km recorridos y si falta combustible.',
          'Si pasa la fecha de vuelta prevista, llega un aviso.'
        ] }
      ] },
      { t: '♻️ Residuos', v: 'oa', b: [
        { p: 'Arriba sale una estimación de lo generado desde la última retirada (aceite, filtros, baterías, pastillas…) con su código LER, sacada de las piezas cambiadas en las OT. Es orientativa.' },
        { p: 'Cada vez que pasa el gestor (cada 6 meses), pulsa «Apuntar retirada», sube su listado (PDF o foto) y pon las cantidades. Así queda el archivo cronológico.' }
      ] },
      { t: '📕 Libro Taller', v: 'oa', b: [
        { p: 'Lista las intervenciones de las OT cerradas (fecha, matrícula, bastidor, km y trabajos) para el Libro Taller electrónico de la DGT, que es voluntario y gratis. Se descarga en Excel. Las que no tienen km o bastidor salen en rojo.' },
        { p: 'Para enviarlas solas a la DGT, el taller tiene que pedir el alta en la sede de la DGT con el certificado digital. Cuando esté, se conecta.' }
      ] }
    ]
  },
  {
    id: 'caja', v: 'oa', icono: '💵', t: 'Caja de efectivo',
    secciones: [
      { t: 'Para qué sirve', b: [
        { p: 'Lleva el dinero en efectivo del taller: lo que entra, lo que sale y lo que se ingresa en el banco. Arriba sale lo que debería haber en la caja.' }
      ] },
      { t: 'Apuntar', b: [
        { lista: [
          '💶 Cobrar factura: busca el cliente, la factura o la matrícula, tócala (pone el importe) y Guardar. Ese recibo queda cobrado en la app.',
          'Pago a cuenta (en varias veces): tras tocar la factura, cambia el importe por lo que te da el cliente (p. ej. 100 de 300) y Guardar. Queda cobrado eso y sale otro recibo pendiente por lo que falta (200), que se cobra igual otro día. No se puede cobrar más de lo que queda. Si anulas un apunte de cobro, ese cobro se quita también de la factura y el recibo vuelve a pendiente.',
          '➕ Otra entrada: dinero sin factura (venta sin factura, fondo de caja…).',
          '➖ Gasto / pago: gasolina, comida, material… con foto del ticket. Si es el pago de una factura de un proveedor, búscala arriba.',
          '🏦 Ingreso al banco: el dinero que se lleva a Santander. Cuando se sube el extracto, se une solo con el ingreso del banco.'
        ] },
        { p: 'Si vas a sacar más de lo que debería haber, la app avisa: haz un arqueo o confirma.' },
        { p: 'Dos cajas: 🧰 «Cajón del taller» (el dinero que se queda en el taller para cambio y compras pequeñas) y 🏠 «Efectivo del taller en casa» (lo que se lleva dirección hasta que lo ingresa o paga con él). Oficina solo ve el cajón del taller. Arriba se elige la caja y se ve lo que debería haber en cada una.' },
        { p: 'Fondo fijo: en el cajón del taller, «⚙️ Cambiar el fondo fijo» (100 € por defecto). Arriba sale lo que sobra. «🏠 Llevar a casa» pasa ese dinero a la caja de casa (ya viene puesto el importe); desde la caja de casa se apuntan el ingreso al banco y los pagos. «🧰 Devolver al taller» hace lo contrario.' },
        { p: 'Arqueo: es contar el dinero que hay. Cada caja tiene el suyo: el cajón lo cuenta quien esté en el taller y la de casa, dirección. El primero es el punto de partida.' },
        { p: 'Bizum: los cobros por Bizum no pasan por la caja; entran en el banco y al subir el extracto se unen solos con la factura del cliente, igual que una transferencia.' }
      ] },
      { t: 'Arqueo', b: [
        { p: '🧮 Arqueo: cuenta billetes y monedas y pon cuántos hay de cada uno. Sale lo contado, lo que debería haber y la diferencia (si no cuadra, pon por qué). El arqueo es el nuevo punto de partida de la caja. Hazlo al cerrar cada día.' }
      ] },
      { t: 'Corregir (administración)', b: [
        { p: 'Un apunte mal hecho no se borra: se anula con el ✕ y un motivo, y queda tachado con quién lo anuló.' }
      ] }
    ]
  },
  {
    id: 'banco', v: 'a', icono: '🏦', t: 'Banco: conciliación de pagos y cobros',
    secciones: [
      { t: 'Para qué sirve', b: [
        { p: 'Cruza los movimientos del banco con los pagos a proveedores y los cobros de clientes pendientes, para saber qué está pagado y cobrado de verdad sin tener que marcarlo uno a uno. Solo lo ve administración.' },
        { p: 'Sin GemiCar: cada factura que emite la app entra sola como cobro pendiente (una por vencimiento) y cada factura de proveedor registrada en Compras entra como pago pendiente, con su vencimiento según la forma y el día de pago del proveedor. Cuando el cobro se une con el banco o se cobra en la caja, queda apuntado también en la factura. Si una factura vence sin cobrar, salta el aviso «💶 Factura vencida sin cobrar».' }
      ] },
      { t: 'Propuestas de la IA', b: [
        { p: 'Para ordenar muchos movimientos sin conciliar: Banco → 🤖 Propuestas IA → «🤖 Proponer con IA». La IA mira cada movimiento con sus posibles facturas, pagos y cobros y propone con qué va o en qué categoría, con su seguridad (%) y el motivo. No concilia nada sola.' },
        { pasos: [
          'Mientras trabaja se ve el avance («Analizando… 120 de 800»); se puede «⏸ Parar» y seguir otro día: lo ya mirado no se repite.',
          'Revisa la lista: ✔ acepta (se concilia igual que a mano) y ✖ descarta. «Aceptar las de 90 % o más» acepta de golpe las más seguras.',
          'Con «Aprender para la próxima» marcado, lo aceptado lo aprende la conciliación automática (sin IA) para los meses siguientes.',
          '«🔁 Repasar las dudosas» vuelve a mirar las que la IA no tuvo claras (por ejemplo, después de subir más facturas).',
          '📝 Indicaciones para la IA: escribe lo que debe saber, una cosa por línea (p. ej. «Los cargos de VISA son la tarjeta de crédito» o «TREND CARS paga varias facturas del mes juntas») y «💾 Guardar». Se usan en las propuestas siguientes; «🔁 Guardar y repasar todo» vuelve a mirar las propuestas sin aceptar con ellas (no las descartadas).',
          'Usa Sonnet y tiene su propio tope de gasto: 15 $ al mes.'
        ] }
      ] },
      { t: 'Conexión automática con el banco', b: [
        { p: 'Los movimientos y el saldo de la cuenta entran solos cada 6 horas, sin subir el Excel. Es gratis (Enable Banking, para las cuentas propias) y solo lee: no puede mover dinero.' },
        { pasos: [
          'Una vez: en enablebanking.com crea la cuenta y una aplicación «Production» con la dirección de vuelta que sale en Banco → 🔗 Conexión. Descarga el archivo .pem y enlaza la cuenta del taller con «Link accounts».',
          'En la app: Banco → 🔗 Conexión → pega el Application ID, elige el .pem y «💾 Guardar».',
          'Elige el banco y «🏦 Conectar»: te lleva al banco para dar el permiso y vuelve sola.',
          '«🔄 Traer ahora» lee al momento. Lo que ya entró con el Excel no se duplica, y el Excel se puede seguir subiendo.',
          'El banco pide renovar el permiso cada 90-180 días: 10 días antes salta el aviso «🏦 Vuelve a autorizar el banco»; se renueva con «🔁 Volver a conectar».'
        ] }
      ] },
      { t: 'Subir el extracto', b: [
        { pasos: [
          'En Santander Empresas: la cuenta → Movimientos → fechas → Descargar en Excel (si no deja más de 3 meses, de 3 en 3).',
          'En la app: Banco → «📤 Subir extracto» y elige el archivo. Se puede subir las veces que haga falta: lo repetido no se duplica.',
          'Arriba salen los meses: en verde los que ya tienen movimientos y en rojo los que faltan.'
        ] }
      ] },
      { t: 'Qué hace sola', b: [
        { lista: [
          'Recibos y transferencias a proveedores: reconoce el proveedor por el nombre y busca el pago por el nº de factura del concepto, por el importe exacto o por la suma de varios pagos.',
          'Transferencias de clientes: por el nº de factura, la matrícula o el nombre del cliente.',
          'Datáfono: la liquidación de cada día con los cobros con tarjeta que suman su importe bruto (y apunta la comisión).',
          'Seguridad Social, impuestos, nóminas, préstamo, tarjeta de crédito, compras con tarjeta y efectivo quedan en «🏷️ Sin documento».'
        ] },
        { p: 'Lo que no tiene claro queda en «🔎 Por revisar»: tócalo, marca qué pagos o cobros son (abajo se ve si la suma cuadra) y «Conciliar»; o elige qué es si no tiene factura. Con «Recordarlo» la próxima vez lo hace sola. «↩️ Deshacer» lo deja como estaba.' },
        { p: '«🔁 Conciliar otra vez» vuelve a intentarlo con lo pendiente (útil cuando llegan facturas o recibos nuevos de GemiCar).' }
      ] },
      { t: '💰 Tesorería', b: [
        { p: 'Saldo del banco (último extracto) + caja, lo vencido sin pagar y sin cobrar, y la previsión de las próximas 13 semanas: cobros y pagos pendientes por vencimiento y los gastos fijos sin factura que se repiten en el banco (nóminas, Seguridad Social, préstamo, impuestos cada trimestre…). En rojo, las semanas en que el saldo previsto sería negativo.' }
      ] },
      { t: '📦 Paquete para la gestoría', b: [
        { lista: [
          'Banco → 📦 Gestoría. Elige el trimestre: salen las facturas emitidas y recibidas (con su IVA y retenciones), los cobros, los pagos, la caja y los extractos de cada cuenta y tarjeta, cada uno con su Excel.',
          'Tarjeta de débito: descarga en Santander el Excel de movimientos de la tarjeta y súbelo con «📤 Subir extracto», igual que el de la cuenta. La app lo reconoce sola y lo guarda como 💳 tarjeta (solo los 4 últimos dígitos). Sus cargos ya salen uno a uno en el extracto de la cuenta, así que no se vuelven a conciliar: van como detalle al paquete de la gestoría.',
          '«📁 Preparar carpeta en OneDrive» deja todo junto en 01_TALLERES REYMAN/GESTORIA/<año> T<n>: los PDF de las facturas de proveedores (de PROVEEDORES, por meses) y, en «Listados», los Excel de facturas emitidas y recibidas, cobros, pagos y los extractos del banco y de las tarjetas. Las facturas de clientes no van en PDF, solo en su listado. Tarda unos minutos.',
          'Al terminar dice cuántos ha copiado.',
          'El IVA que sale abajo es orientativo: lo calcula y presenta la gestoría.'
        ] }
      ] },
      { t: '📤 Remesas de transferencias', b: [
        { pasos: [
          'Banco → 📤 Remesas. Salen los pagos pendientes de los proveedores a los que pagas por transferencia (lo saca del extracto); «Todos» enseña el resto.',
          'Marca los pagos, pon la fecha de ejecución y «Generar remesa»: se descarga el archivo (una transferencia por proveedor con sus facturas en el concepto).',
          'En Santander Empresas, sube el archivo en el envío de ficheros de transferencias y fírmalo.',
          'Al subir el siguiente extracto, el cargo de la remesa se concilia solo con esos pagos.'
        ] },
        { p: 'Si a un proveedor le falta el IBAN, ponlo en Compras → Proveedores (ficha del proveedor).' }
      ] },
      { t: '⚙️ Formas de pago', b: [
        { p: 'Cada forma de pago de las facturas de GemiCar (efectivo, tarjeta, transferencia, recibo, financiación…) dice por dónde entra el dinero: caja, datáfono, banco o financiación. La app lo propone sola; se puede cambiar y Guardar.' }
      ] },
      { t: 'GemiCar', b: [
        { p: 'La app no escribe en GemiCar. Lo conciliado (y lo cobrado o pagado en efectivo en la Caja) cuenta ya como pagado o cobrado en la app (Compras → Pagos deja de mostrarlo) y sale en «📝 Para GemiCar» con la fecha para marcarlo allí. Cuando GemiCar lo tiene marcado, desaparece de esa lista.' }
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
      { t: 'Rentabilidad, descuentos y presupuestos', b: [
        { lista: [
          '📊 Rentabilidad OT: cada OT con albarán, con lo vendido, la mano de obra y su precio por hora, el margen del recambio y lo que deja (mano de obra + recambio − coste, sin contar personal ni gastos). Arriba salen las OT que menos dejan y el recambio vendido por debajo del coste (revisa el PVP en GemiCar). La tabla se puede ordenar.',
          '✂️ Descuentos MO: el precio real de la hora y lo descontado en mano de obra por encima del 10 %, por porcentaje, por cliente y línea a línea. El 100 % (montajes de neumáticos, pre-ITV, garantías) sale aparte.',
          '📋 Presupuestos: cuántos acaban en trabajo, lo perdido por importe y por marca, la lista de perdidos con la situación de la OT y lo aceptado a medias (líneas que no se hicieron, para recordarlas al cliente). Los de menos de 30 días o con la OT abierta cuentan como pendientes.',
          'Arriba eliges el mes y si ves los 12 meses hasta ese mes o solo el mes.'
        ] }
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
        { p: 'Cuando no estás con un coche, ficha también ese tiempo con el botón «⏳ Tiempo sin OT» (en Taller, arriba, dentro del recuadro Jornada):' },
        { lista: ['📦 Espera de recambio', '🧹 Limpieza / orden', '🔁 Repaso o garantía', '🤝 Ayuda a compañero', '🚗 Prueba de vehículo', '🎓 Formación', '✏️ Otros (hay que escribir qué estás haciendo)'] },
        { p: 'Se para igual que un trabajo, con «⏸ Parar» o al empezar otro.' }
      ] }
    ]
  },
  {
    id: 'clientes', v: 'oa', icono: '👥', t: 'Clientes y coches',
    secciones: [
      { t: 'Buscar y ver el historial', b: [
        { pasos: [
          'Pulsa «👥 Clientes» en la barra de abajo (si no sale, está en «☰ Más»).',
          'Escribe la matrícula, el nombre, el nº de cliente, el NIF, el teléfono o el bastidor.',
          'Toca un coche para ver su historial completo: visitas, trabajos, piezas y presupuestos. Toca un cliente para ver sus datos, sus coches y sus OT.'
        ] },
        { lista: [
          'Sin escribir nada salen los últimos coches que han pasado por el taller.',
          'Los coches salen en columnas. «🧱 Columnas» elige cuáles ver y en qué orden (coche, bastidor, motor, ITV, cliente, NIF, móvil, correo, visitas, última visita, OT abierta…). Toca el título de una columna para ordenar por ella (otra vez, al revés). «Ver 25/50/100/200 últimos» cambia cuántos salen. Todo se recuerda para tu usuario en cualquier equipo, y la última búsqueda en ese equipo.',
          'Con una sola matrícula encontrada, Intro abre su historial.',
          'Desde el cliente puedes llamarle, escribirle por WhatsApp y, si tienes permiso, cambiar sus datos.',
          'Los coches que ya no son suyos salen marcados «ya no es suyo».'
        ] }
      ] },
      { t: '📞 Llamadas perdidas', b: [
        { p: 'Cada llamada perdida que avisa QuickTalk queda apuntada: cuándo, el teléfono, el cliente (si su teléfono está en la app), el coche con OT abierta y lo que se hizo (WhatsApp del asistente, plantilla o nada).' },
        { lista: [
          'En 👥 Clientes, «📞 Llamadas» enseña las que están sin devolver (agrupadas por número) y «Todas» las de los últimos 30 días.',
          '«✔ Devuelta» (o «📞 La he devuelto» en el aviso) la marca con tu nombre y una nota opcional; se marcan también las anteriores del mismo número y se resuelven sus avisos.',
          'En la ficha del cliente salen sus llamadas perdidas.'
        ] }
      ] },
      { t: '☎️ Llamar desde el fijo', b: [
        { p: 'Si tienes un teléfono fijo asignado, al pulsar cualquier teléfono de la app (ficha del cliente, llamadas perdidas, avisos, historial del coche, OT…) sale un menú: «☎️ Desde el fijo» hace que tu fijo del taller marque solo, en manos libres (descuelga el auricular y habla); «📱 Desde este dispositivo» llama como siempre. Vale desde el móvil o la tablet aunque no estés en la oficina. Debajo se ve cómo va: «Marcando en el fijo…», «✔ Marcando» o el error. Si devuelves así una llamada perdida, queda marcada como devuelta.' },
        { lista: [
          'Cada uno llama desde su teléfono. Administración los configura en 📞 Llamadas → «☎️ Teléfonos fijos» (o en 👥 Clientes → 📞 Llamadas → «⚙️ Teléfonos fijos»): IP, de quién es, y usuario y contraseña de la web del teléfono.',
          'Lo hace el ordenador OFICINA2 (programa telefono_app.ps1): tiene que estar encendido. Si no, la app avisa de que no se ha recogido la llamada.'
        ] }
      ] },
      { t: '📞 Llamadas perdidas de los fijos', b: [
        { p: 'Cuando llaman al 918711164 en horario y nadie lo coge, sale el aviso «📞 Llamada perdida» y la llamada queda en 👥 Clientes → 📞 Llamadas, igual que las de QuickTalk. Si es un móvil, se le escribe por WhatsApp como hasta ahora.' },
        { lista: ['Si la coge Alba o la coges tú, no sale como perdida aunque haya sonado en los dos fijos.', 'El aviso tarda unos 30 segundos: es lo que espera la app para saber si la ha cogido el otro fijo.', 'Fuera de horario no suenan los fijos: avisa el buzón de Orange por correo si dejan mensaje.'] }
      ] },
      { t: '📇 Quién llama, en la pantalla del fijo', b: [
        { p: 'Cuando llama un cliente o un proveedor, el teléfono fijo enseña su nombre y la matrícula de su último coche (por ejemplo «GARCIA LOPEZ JUAN 1234ABC +2»). También salen en el Directorio del teléfono, en «Clientes», para buscar y marcar.' },
        { lista: [
          '+2: tiene otros 2 coches. *: ese número está en varias fichas (familia, empresa); sale el de la visita más reciente.',
          'Los proveedores salen con «PROV» delante. Los contactos salen de la app: si corriges un teléfono en la ficha, el fijo lo tiene en menos de una hora.',
          'Administración lo configura en 👥 Clientes → 📞 Llamadas → «⚙️ Teléfonos fijos» → 📇 Agenda en los teléfonos: la dirección que se pone en el teléfono, la IP del taller (solo desde ella se puede descargar) y los internos. Ahí se ven también las últimas descargas y se elige cómo van los números (9 cifras o con +34). Los teléfonos admiten unos 5.000 números: si no caben todos, se quedan fuera los clientes que hace más que no vienen.'
        ] }
      ] },
      { t: '📁 Todos los documentos', b: [
        { p: 'En el historial del coche y en la ficha del cliente, «📁 Documentos» junta todo lo que hay de ese coche o de ese cliente, aunque no tenga ninguna OT abierta.' },
        { lista: [
          '🧮 Facturas (arriba del todo): las facturas de GemiCar del cliente o del coche con el diseño nuevo del taller (mismo número, mismos importes y el mismo QR). 👁 para verla, 🖨️ para imprimirla. Salen las de los últimos 45 días y, cuando se cargue el histórico del cierre de GemiCar, todas las anteriores.',
          '🔧 Por OT: toca una OT y salen sus documentos: orden de reparación, presupuestos, albaranes, facturas, hoja de entrega, informes, libro de mantenimiento y contrato del coche de cortesía. Cada uno con 👁 (ver) e 🖨️ (imprimir).',
          '🗂️ Carpeta del cliente (OneDrive): los PDF de GemiCar tal cual (OR, presupuestos, albaranes y facturas, con el diseño antiguo). Desde un coche salen los de ese coche; «Todo el cliente» enseña el resto.',
          '🩺 Informes de Autel (en el coche): «Buscar» trae los informes de diagnosis de sus OT y los guardados por bastidor. Tarda un poco porque los busca en OneDrive.'
        ] }
      ] },
      { t: '🧩 Campos propios de las fichas', b: [
        { pasos: [
          'En 👥 Clientes pulsa «🧩 Campos de las fichas» (administración y oficina).',
          'Elige la ficha (Clientes, Vehículos, Proveedores o Materiales) y pulsa «➕ Añadir campo».',
          'Ponle nombre y tipo: texto, número, fecha, sí/no o lista de opciones. Marca si es obligatorio y si solo lo ve oficina.',
          'Pulsa «💾 Guardar».'
        ] },
        { lista: [
          'Se rellenan en cada ficha con «🧩 Más datos» (cliente, coche, proveedor y material).',
          'Se pueden buscar desde 👥 Clientes. La app no hace nada automático con ellos: si quieres que uno sirva para algo (un aviso, salir en un PDF…), pídelo.'
        ] }
      ] }
    ]
  },
  {
    id: 'llamadas', v: 'oa', icono: '📞', t: 'Llamadas y el teléfono en la app',
    secciones: [
      { t: 'Cuando suena tu fijo', b: [
        { p: 'Si tienes un teléfono fijo asignado, cuando suena sale una ventanita pequeña en una esquina de la app, solo en tu sesión (la del fijo de Alba sale a Alba; la tuya, a ti). No tapa nada: puedes seguir trabajando en cualquier pantalla.' },
        { lista: [
          'Dice quién llama (cliente, proveedor o interno), su coche, si tiene una OT en el taller y en qué situación, y si tiene algo pendiente de cobro. Cuenta el tiempo que lleva sonando o hablando.',
          '«Contestar» descuelga en manos libres; durante la llamada salen «Pasar a…» y «Colgar». Lo hace el ordenador OFICINA2 (telefono_app.ps1 v5): tarda un segundo.',
          '«×» la oculta solo para esa llamada.',
          'En la cabecera se ve si los otros fijos están libres o hablando (por ejemplo «☎️ José hablando 3:40»), para saber si puedes pasarle una llamada.'
        ] }
      ] },
      { t: 'La ventana grande', b: [
        { p: '«Ampliar» abre un panel a la derecha (en el móvil, a pantalla completa) con todo: sus coches (toca uno para ver su historial), las OT abiertas (toca una para abrirla), el último presupuesto, lo pendiente de cobro, el historial de llamadas con sus notas y la nota de esta llamada.' },
        { lista: [
          'Botones: pasar la llamada a cada persona de la lista, colgar, «Abrir ficha» del cliente y «Nueva cita».',
          '«Reducir» la vuelve pequeña. Al ir a otra pantalla se hace pequeña sola para no taparla.',
          '⚙️ (en el panel): en tu dispositivo puedes cambiar la esquina, poner un pitido al sonar o no ver la ventanita.'
        ] }
      ] },
      { t: 'Al colgar: «¿Qué quería?»', b: [
        { p: 'Al acabar una llamada hablada, la ventanita pregunta qué quería el cliente. Toca un botón rápido (Estado del coche, Cita, Presupuesto…) y escribe lo que haga falta.' },
        { lista: [
          '«Guardar en OT …» la deja como nota de esa OT (con quién llamó y cuánto duró). «Guardar en la ficha» la deja en el historial de llamadas del cliente.',
          '«Ahora no» la cierra sin guardar. Las llamadas muy cortas no lo preguntan.'
        ] }
      ] },
      { t: 'La pantalla Llamadas', b: [
        { p: '«📞 Llamadas» en la barra de abajo (o en «☰ Más»): cómo están los fijos, los números del día (habladas, hechas, perdidas, cuánto se tarda en devolverlas, la hora con más perdidas y los minutos hablados), las llamadas por devolver y todas las del día con su nota. Con la fecha de arriba ves otro día.' },
        { lista: [
          'Toca un número para llamar desde tu fijo. «✔ Devuelta» la marca como devuelta (con una nota si quieres).',
          'El número rojo del menú son las llamadas que quedan por devolver.'
        ] }
      ] },
      { t: 'Configurarlo (administración)', b: [
        { p: 'En Llamadas, «⚙️ El teléfono en la app»: si sale la ventanita, si se abre grande, el pitido, la esquina, qué datos se ven, si se pregunta «¿Qué quería?» y a partir de cuántos segundos, los botones rápidos, qué botones salen y a quién se puede pasar la llamada. En «Teclas del teléfono (avanzado)» están las teclas del Yealink de cada orden, por si hubiera que ajustarlas.' },
        { lista: [
          '«☎️ Teléfonos fijos» (también aquí): la IP de cada teléfono, de quién es y la agenda.',
          'Para que funcione, en la web de cada Yealink (Funciones → URL de acción) van las direcciones que salen abajo del todo de «⚙️ El teléfono en la app», cada una en su evento. Son las mismas para los dos teléfonos.',
          'Contestar, pasar y colgar necesitan telefono_app.ps1 v5 en OFICINA2.'
        ] }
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
          'Si quieres, añade una nota (✏️ Nota) para explicar qué se ve.',
          'Si quieres que la vea el cliente, marca antes el momento: «🚗 Recepción», «🔍 Diagnóstico» o «✅ Final». Es opcional. Las que haces desde la recepción quedan como «Recepción» solas. Al ver una foto puedes cambiarlo con el botón del momento.'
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
    id: 'libro-mantenimiento', v: 'oa', icono: '📘', t: 'Libro de mantenimiento del coche',
    secciones: [
      { t: 'Qué es', b: [
        { lista: [
          'Un resumen para el cliente de todo lo que se le ha hecho al coche en el taller (de GemiCar), sin precios.',
          'Separa las operaciones de mantenimiento (revisiones, aceite y filtros, frenos, neumáticos, batería, distribución, ITV…) de las otras reparaciones.',
          'Semáforo de cada elemento: 🟢 al día, 🟡 pronto, 🔴 toca ahora, 🔵 recomendado (no consta que se haya cambiado aquí). Calcula los km al año del coche con sus visitas.',
          'Si algo no consta en el taller pero por km o por años ya tocaría (líquido de frenos cada 2 años, bujías a los 60.000 km, filtros…), sale en 🔴 «Toca ahora» con el motivo. Las bujías solo salen en los de gasolina (por el combustible de la ficha o el modelo: MPI, TSI…).',
          'Próximo mantenimiento: fecha y km aproximados, y qué aprovechar para hacer.'
        ] }
      ] },
      { t: 'Usarlo', b: [
        { pasos: [
          'En la ficha de la OT pulsa «📘 Libro de mantenimiento».',
          'Revisa el resumen. «👁 Ver / descargar PDF» abre el libro con el diseño de Reyman para imprimirlo o entregarlo.',
          '«✉️ Enviar por correo»: escribe el correo del cliente; pide confirmación.',
          'Cada PDF generado queda guardado en la app. El historial llega de GemiCar cada 30 minutos (L-V) o con «🔄 Actualizar desde GemiCar».'
        ] }
      ] },
      { t: 'Revisiones que vencen (supervisión de mantenimientos)', b: [
        { lista: [
          'Taller → «🛠️ Revisiones»: los coches cuya revisión vence en los próximos 21, 30 o 60 días y las vencidas en los últimos 4 meses, con la fecha y los km de la última revisión.',
          'Toca revisión a los 12 meses o a los 15.000 km desde la última, lo que llegue antes. Si la línea del albarán dice 24M, a los 24 meses. Los km se calculan con el uso del coche.',
          'Cuenta como revisión la línea de servicio del albarán («SERV DE INSPECCION/MANTENIMIENTO…», «SERV CAMBIO ACEITE/REV NIVELES») o los trabajos 031/032/033 de GemiCar.',
          'Los datos llegan de GemiCar cada noche (todos los coches de los últimos 4 años).',
          'Cada mañana (L-V) salen en Avisos (columna Clientes) los coches a avisar: uno por coche con «✅ Enviar aviso» / «❌ No avisar» y la lista del día con «Enviar a todos» / «Ninguno». El recordatorio sale por WhatsApp solo al pulsar «Enviar». No se avisa a Trend Cars, ni a los coches en el taller o con cita, ni si ese mismo coche tiene la ITV cerca (le llega solo el aviso de la ITV).'
        ] }
      ] }
    ]
  },
  {
    id: 'connect-moviles', v: 'oa', icono: '📱', t: 'App Reyman Connect: cerrar el acceso de un cliente',
    secciones: [
      { t: 'Para qué sirve', b: [
        { p: 'Los clientes pueden tener su ficha (coches, estado, ITV, presupuestos y facturas) en la app Reyman Connect del móvil. Aquí ves en qué móviles la tiene y puedes cerrarla, por ejemplo si pierde el móvil, se lo roban o lo cambia.' }
      ] },
      { t: 'Ver sus móviles y cerrarlos', b: [
        { pasos: [
          'Abre la ficha del coche en Taller y ve a la parte del Cliente.',
          'En «📱 App Reyman Connect» pulsa «Ver sus móviles».',
          'Sale cada móvil con la fecha en que se añadió y su último uso.',
          'Pulsa «Cerrar» en el móvil que quieras, o «⛔ Cerrar en todos».'
        ] },
        { ojo: 'Al cerrarlo, la app borra la ficha de ese móvil la próxima vez que se abra con internet. Para volver a entrar, el cliente necesita un enlace nuevo por WhatsApp.' },
        { faq: [['¿Quién lo ve?', 'Oficina y administración.'], ['¿Se avisa al cliente cuando añade un móvil?', 'Sí: le llega un WhatsApp y al taller un aviso por Telegram.'], ['¿Caduca solo?', 'Sí: si no se usa en 90 días, ese móvil se cierra solo. El enlace de WhatsApp vale 30 días.']] }
      ] }
    ]
  },
  {
    id: 'info-cliente-ia', v: 'oa', icono: '💬', t: 'Info para el cliente (asistente de WhatsApp)',
    secciones: [
      { t: 'Para qué sirve', b: [
        { p: 'Cuando un cliente pregunta por WhatsApp cómo va su coche, el asistente le dice la situación de GemiCar (en reparación, esperando recambios…). Si en la OT hay «Info para el cliente», además le cuenta lo que hayáis escrito ahí, con sus palabras.' },
        { p: 'Así no hace falta contestar a mano cada «¿cómo va?» cuando ya sabéis algo concreto: que la pieza llega el jueves, que está en chapa, que se entrega mañana…' }
      ] },
      { t: 'Escribirla', b: [
        { pasos: [
          'Abre la ficha del coche en Taller. Verás el recuadro verde «💬 Info para el cliente (IA WhatsApp)».',
          'Pulsa «✏️ Escribir» (o «✏️ Cambiar» si ya hay algo).',
          'Escribe lo que puede saber el cliente ahora mismo, como se lo dirías tú. Ej.: «Esperando el paragolpes, llega el jueves; si llega, lo entregamos el viernes».',
          'Pulsa «Guardar». Desde ese momento el asistente lo usa.',
          'Cuando ya no valga, cámbiala o pulsa «🗑 Borrar».'
        ] },
        { ojo: 'No escribas precios, nombres de mecánicos ni nada interno: el asistente se lo puede decir tal cual al cliente. Al cerrar la OT en GemiCar deja de usarse sola.' },
        { faq: [['¿Quién la ve?', 'Oficina y administración. Los mecánicos no.'], ['¿Y si escribo una fecha que ya ha pasado?', 'El asistente ve la fecha en que la escribiste y no promete nada que ya no encaje; pero conviene actualizarla.']] }
      ] }
    ]
  },
  {
    id: 'informe-ot', v: 'oa', icono: '📝', t: 'Informe de la reparación para el cliente (IA)',
    secciones: [
      { t: 'Redactarlo', b: [
        { pasos: [
          'En la ficha de la OT pulsa «📝 Informe para el cliente».',
          'Elige el estilo (Normal, Corto o Detallado) y si va «Sin importes» o «Con importes» (el importe llega de GemiCar a las 16:35 cuando la OT está albaranada).',
          '🧾 Reparación propuesta: si la OT tiene presupuesto en GemiCar, el informe propone la reparación según ese presupuesto (si hay varios, eliges cuál; sale primero el de la OT). Si no hay presupuesto, al pulsar «Redactar» la IA te pregunta qué proponer: te da 2-3 opciones para elegir, puedes escribir la tuya o redactarlo sin propuesta.',
          '📄 Documentos de la app: en la lista salen también, arriba y marcados «(app)», el PRE, ALB, OR y hoja de entrega hechos con la app para esta OT, y los presupuestos de la app que aún no tienen PDF (la IA los lee por sus líneas). Se pueden analizar y adjuntar igual que los de la carpeta.',
          '🤖 Consultar la avería a Claude (pestaña 🩺 Diagnosis de la OT): prepara la consulta con el coche (motor, bastidor, km), la avería, las notas, los trabajos, las últimas visitas y el texto de los informes de Autel. Escribe tu pregunta al final y pulsa «📋 Copiar y abrir Claude»: se abre tu chat de Claude (la primera vez pega el enlace del proyecto «REYMAN - Averías»; se queda guardado en ese equipo) y allí pegas con Ctrl+V.',
          '🩺 Diagnosis Autel: con la carpeta del cliente salen también los informes del Autel de la OT. El Pre-Scan se marca solo en «🔍 Analizar» (la IA lee las averías) y el Post-Scan en «📎 Adjuntar» (va al final del PDF del cliente).',
          '📁 Carpeta del cliente: salen los PDF de su carpeta en OneDrive (OR, PRE, ALB, FACT), primero los de esta OT. También se pueden «🔍 Analizar» y «📎 Adjuntar». Si la app no tiene el presupuesto de GemiCar, se marca solo el PRE de esta OT (o el más reciente desde que entró el coche) y de ahí sale la reparación propuesta.',
          '📚 Documentos de la OT: salen los documentos asociados a la OT (en «📚 Documentos»). Con «🔍 Analizar» la IA los lee para redactar (PDF, fotos o texto: informes de diagnóstico, mediciones…); con «📎 Adjuntar» van al final del PDF del informe (PDF y fotos JPG/PNG). Hasta 6 y 10 MB para analizar. Cada página de PDF analizada encarece un poco el informe.',
          '✍️ Indicaciones para la IA (encima de «Redactar»): escribe lo que quieras que tenga en cuenta, por ejemplo qué destacar, qué no contar, un dato que no está en la OT o el tono. Se guarda con el informe y vale también al volver a redactar.',
          '📷 Fotos en el PDF: salen las fotos que los mecánicos han subido a la OT, todas marcadas. Toca una para quitarla o ponerla (o «Todas» / «Ninguna»). Van al final del PDF, 2 por página a tamaño grande, con su nota debajo (máximo 12).',
          'Pulsa «✨ Redactar con IA». En unos segundos sale el texto: resumen, trabajos realizados, recomendaciones y próximo mantenimiento.',
          'Léelo y corrige lo que quieras directamente en el cuadro. «🔄 Volver a redactar» hace una versión nueva; las anteriores quedan en «Informes anteriores». Con 🗑 eliminas el informe que no quieras (queda anotado en el historial). Lo que marques en 📎 Adjuntar y en las fotos cambia el PDF al momento; lo de 🔍 Analizar necesita «Volver a redactar».'
        ] }
      ] },
      { t: 'Enviarlo', b: [
        { lista: [
          '📱 WhatsApp: texto + PDF — el texto en el chat y el PDF con el logo del taller.',
          '📄 WhatsApp: solo el PDF.',
          '✉️ Correo — escribe el correo del cliente; va el texto y el PDF adjunto.',
          '👁 Ver PDF — para descargarlo o imprimirlo.',
          'Siempre pide confirmación. Queda anotado en las notas de la OT y el PDF se guarda en la carpeta del cliente en OneDrive.'
        ] },
        { ojo: 'Si el cliente lleva más de 24 horas sin escribir por WhatsApp, Meta solo deja enviar el PDF con el mensaje aprobado: el texto no se manda, pero va dentro del PDF.' }
      ] },
      { t: '✅ Aceptación del presupuesto', b: [
        { p: 'Si la OT tiene un presupuesto de GemiCar sin aceptar y el coche no está terminado, el informe sale con un enlace para que el cliente lo acepte: en el texto de WhatsApp, en el correo y dentro del PDF.' },
        { p: 'El cliente ve las líneas del presupuesto con su importe y el total, y elige «Acepto todo», «Acepto solo lo marcado» o «No acepto». Puede dejar su nombre y un comentario. Queda registrado con fecha, hora, IP y navegador. Vale 12 días hábiles.' },
        { p: 'Al responder, llega un aviso urgente a «Presup. / OT» con lo aceptado y lo rechazado, y una nota en la OT. Pásalo a GemiCar. En el informe se ve el estado: sin abrir, abierto, aceptado, en parte o no aceptado, con cada línea.' },
        { p: 'Si se vuelve a enviar el informe, el enlace anterior deja de valer y vale el nuevo.' },
        { p: 'Si la OT tiene varios presupuestos, en «Reparación propuesta» puedes marcar uno o varios: la IA los explica todos y el cliente los ve en el mismo enlace, separados por presupuesto, y acepta línea a línea.' },
        { p: 'Mientras el cliente no conteste, en el informe puedes poner a cada trabajo «Urgente», «Recomendable» o «Puede esperar». El cliente lo ve al lado de cada línea.' }
      ] },
      { t: '🛡️ Aceptación con constancia (24/11/2026)', b: [
        { lista: [
          'El presupuesto (PDF y enlace) lleva las condiciones del taller: diagnosis, piezas sustituidas, depósito, garantía y validez. El texto se cambia en ⚙️ Ajustes → Documentos → «Condiciones del presupuesto».',
          'Para aceptar, el cliente tiene que marcar «He leído y acepto el presupuesto y sus condiciones». Sin esa casilla no puede.',
          'Queda guardado: fecha y hora, teléfono, medio (enlace, en el taller con firma o comunicado a oficina), IP, dispositivo y el PDF exacto que vio (versión y huella).',
          'Al aceptar se crea un justificante en PDF y se le manda solo al cliente por WhatsApp. También queda en el archivo.',
          'En el taller: en el editor del presupuesto pulsa «✅ Aceptado», marca la casilla y que el cliente firme en la pantalla o en la Wacom.',
          'Un presupuesto ACEPTADO queda bloqueado: no se pueden cambiar sus líneas, cantidades ni precios. Si hace falta algo más, se hace una ampliación («🔎 Comunicar al cliente») o un presupuesto nuevo. Solo administración puede desbloquearlo («🔓 Desbloquear»): entonces se guarda como versión nueva y el cliente tiene que volver a aceptarla.',
          'En el enlace el cliente ve también las fotos y vídeos de recepción y diagnóstico (o los que marques). Son opcionales: si no hay, se acepta igual.',
          'Si dos personas tienen abierto el mismo presupuesto y la otra guarda antes, al guardar tú sale el aviso «Otra persona ha cambiado este presupuesto mientras lo tenías abierto»: lo tuyo NO se guarda, para no borrar lo de la otra persona. Pulsa Aceptar para ver lo último y repite tus cambios, o Cancelar para quedarte y apuntar antes lo que habías puesto.'
        ] }
      ] },
      { t: '🗂️ Expediente de la OT', b: [
        { lista: [
          'En la ficha de la OT, en Documentos, pulsa «🗂️ Expediente». Ves todo junto: documentos con todas sus versiones y su huella, lo que el cliente aceptó o no (con medio, fecha, IP y justificante), fotos y vídeos por momento y de qué proveedor viene cada pieza (albarán y factura).',
          '«📄 Índice en PDF» saca un resumen para entregar si hay una reclamación.'
        ] }
      ] },
      { t: '🔎 Avería oculta y trabajos aplazados', b: [
        { lista: [
          'Si durante la reparación aparece algo nuevo, en el Panel de la OT pulsa «🔎 Comunicar al cliente». Escribe qué habéis encontrado y los trabajos o piezas con su importe sin IVA y su prioridad.',
          'Si quieres, toca las fotos o vídeos que debe ver el cliente (opcional).',
          '«📤 Enviar al cliente por WhatsApp»: eliges el teléfono y le llega solo el PDF de la ampliación con el enlace. Si no se puede mandar, te sale el botón para abrir WhatsApp con el texto. «Solo preparar» crea el enlace sin mandarlo. Por ley hay que comunicarlo en menos de 48 h y no se repara sin la conformidad del cliente.',
          'Cuando el cliente acepta, lo aceptado pasa a un presupuesto de la app ya aceptado: la mano de obra sale en Trabajos, el material a pedir te lo recuerda y le llega el justificante.',
          'El cliente acepta o no cada línea desde el enlace, igual que el presupuesto, y te llega un aviso.',
          'Lo que el cliente no acepta (de un presupuesto o de una avería oculta) queda como trabajo aplazado. Si el coche vuelve con otra OT, te llega un aviso para ofrecérselo. Si no vuelve, pasados 15 días (urgente), 60 (recomendable) o 180 (puede esperar), llega un aviso para llamarle.',
          'En la misma hoja ves los aplazados del coche y los marcas como hechos o descartados. La lista completa está en Datos → Trabajos aplazados.'
        ] }
      ] },
      { t: 'Borrador automático', v: 'a', b: [
        { lista: [
          '⚙️ Ajustes (en la misma hoja): No / Al pulsar ✅ Terminado / Al pasar a una situación de GemiCar (por defecto la 16, ACABADO / FACTURAR / ENTREGAR).',
          'Cuando se prepara solo, te llega un aviso para revisarlo. Nunca se envía solo al cliente.',
          'También eliges si por defecto va con importes y el modelo de IA (Sonnet, unos 2 céntimos por informe, o Haiku, menos de 1).'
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
          'La pausa y la salida paran el trabajo que tengas en marcha. Con la jornada activada no se puede empezar un trabajo estando fuera o en pausa.',
          'Si pulsas un coche o un trabajo sin haber fichado la entrada (o estando en pausa), sale bien claro «🕘 No has fichado la entrada» con el botón «Fichar la entrada ahora y empezar»: ficha la entrada y empieza el trabajo que habías pulsado.',
          'Quien lo tiene marcado en Usuarios (oficina: Alba, José) queda fichado solo en «🗂️ Administración / oficina» al fichar la entrada y al volver de la pausa. Si luego ficha un coche, pasa a ese coche.'
        ] }
      ] },
      { t: '🔔 Recordatorios', b: [
        { p: 'La app te avisa en el móvil si se te olvida algo (si administración los tiene activados):' },
        { lista: [
          'No has fichado la entrada unos minutos después de tu hora: se repite cada 5 minutos durante tu turno hasta que la fiches (no si tienes vacaciones o una ausencia ese día en Plan).',
          'Sigues dentro un rato después de tu hora de salida.',
          'Llevas mucho rato en pausa: si ya has vuelto, ficha «Vuelvo».',
          'Mecánicos: estás dentro y no tienes ningún coche ni actividad sin OT fichada. Ficha el coche en el que estás o la actividad (limpieza, espera de recambio…). Se repite cada 5 minutos, sin límite, hasta que fiches algo. Se repite cada cierto tiempo, con un máximo al día.'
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
    id: 'citas', v: 'oa', icono: '📅', t: 'Citas: agenda del taller',
    secciones: [
      { t: 'De dónde salen las citas', b: [
        { p: 'Las citas son las OT de GemiCar: en 01 PEND. CONFIRMAR CITA y 02 PEND. CONFIRMAR FECHA salen en «📥 Por confirmar» (toca el título para plegarlo o desplegarlo; el móvil lo recuerda); en 03 CITA CONFIRMADA salen en la semana, el día y a la hora de la cita (la fecha de entrada de GemiCar). La OT se sigue abriendo en GemiCar en cuanto el cliente pide cita; en la app aparece en unos minutos.' },
        { p: 'El día y la hora de la cita se ponen siempre en GemiCar: la app no cambia nada en GemiCar.' }
      ] },
      { t: '🧪 Crear citas en la app (de prueba)', b: [
        { p: 'Para ir probando, ya se pueden crear citas desde la app. Salen con la marca PRUEBA y número APP-…, y no van a GemiCar.' },
        { pasos: ['En Citas pulsa «➕ Nueva cita».', 'Escribe la matrícula: si el coche ya está en las fichas se rellena solo (y su cliente); si no, pon marca y modelo.', 'Busca el cliente o escribe uno nuevo con su móvil.', 'Elige día y hora, y la situación en que se crea (01 o 02 si está por confirmar, 03 si la cita está confirmada, u otra). No se pone sola: si no eliges ninguna, la app te lo pide.', 'Motivo, horas, si deja el coche o espera, coche de sustitución, la avería y los trabajos.', 'Pulsa «Crear la cita».'] },
        { lista: [
          'La cita sale en la semana como las de GemiCar. Para pasarla a OT, abre la OT y cambia la situación (por ejemplo a 05 EN REPARACIÓN): en las OT de prueba se aplica al momento.',
          'Cuando acabes de probar, en la ficha de la OT pulsa «🗑️ Anular».'
        ] },
        { p: '👤🚗 Fichas completas: al crear la cita o la OT, «✏️ Datos» cambia los datos del cliente elegido y «➕ Cliente nuevo con todos sus datos» lo da de alta con NIF, dirección, correo y teléfonos. Con el coche, «✏️ Datos del coche» o «📋 Con todos sus datos» (VIN, motor, combustible, 1ª matriculación, km, color, llave, radio, neumáticos y su titular). En un presupuesto, «🚗👤 Coche y cliente: alta o cambiar datos». En la ficha de la OT, pestañas Cliente y Vehículo: «✏️ Cambiar datos…». Lo cambiado se queda en la app: GemiCar no se toca. Si después cambian esa ficha en GemiCar, manda GemiCar.' },
        { p: '👤 Pasar la OT a otro cliente (p. ej. la garantía no acepta la reparación): ficha de la OT → pestaña Cliente → «👤 Cambiar el cliente». Buscas el cliente o creas uno nuevo; si la OT tiene albaranes sin facturar, te pregunta si pasan también al nuevo cliente. Los presupuestos y las facturas ya hechas no cambian. Solo en las OT de la app.' },
        { p: '🔢 Nº de cliente: los clientes nuevos cogen solos el siguiente número, siguiendo a GemiCar (el siguiente al último que tiene la app, o el de Ajustes → Series y numeración → «Número del siguiente cliente nuevo» si es mayor). Al darlo de alta puedes escribir otro número; en «✏️ Datos» se puede cambiar el de cualquier cliente (no deja repetir uno que ya existe).' }
      ] },
      { t: '🤖 Citas que apunta el asistente de WhatsApp', b: [
        { p: 'Desde el 01/12/2026 el asistente de WhatsApp apunta la cita directamente en la app, en situación 02 (pendiente de confirmar), con el día y la hora que ha elegido el cliente. Al cliente le dice que se la confirmáis en breve.' },
        { lista: [
          'Te llega un aviso «📅 Cita del asistente por confirmar» con la OT, la matrícula y el teléfono.',
          'Ese aviso se quita solo en cuanto la cita queda confirmada: al pasar la OT a 03 o cuando el cliente responde «Confirmo la cita» por WhatsApp.',
          'Al anular una cita (🚫 Anular, con el motivo) desaparece de Citas y su OT queda anulada. Si esa OT ya tiene un albarán, la OT se queda abierta para no perderlo.',
          'Si un cliente escribe varias veces por lo mismo (misma matrícula o mismo móvil, en 3 días), llega un solo aviso: los mensajes se van añadiendo debajo con su hora y un contador «(mensajes: N)».',
          'En el aviso de un cliente cuyo coche no tiene OT abierta sale «📅 Crear cita»: abre la cita con la matrícula, el cliente, el motivo (avería, grúa, revisión…) y lo que pidió ya puestos, en 01 pendiente de cita. Al crearla, el aviso queda hecho.',
          'Para confirmarla, abre la cita y pásala a 03 (cita confirmada): entonces sale el WhatsApp de cita confirmada al cliente.',
          'Si el coche ya tenía una cita u OT abierta en la app, el asistente no crea otra.',
          'Las citas en 02 con día ya cuentan para el máximo de citas del día: el asistente no ofrece días llenos.',
          'Si la app no responde, el asistente la deja en el calendario de Outlook como «🟡 SOLICITUD IA»: créala a mano en Citas.'
        ] }
      ] },
      { t: '🔒 Bloquear días (trabajo acumulado)', b: [
        { pasos: ['En Citas pulsa «🔒 Bloquear días».', 'Escribe el motivo si quieres (trabajo acumulado, falta un mecánico…).', 'En cada día elige: «Normal», un número de citas como máximo (por ejemplo 2) o «Cerrado».'] },
        { lista: [
          'Se aplica al momento: el asistente de WhatsApp y el formulario de cita de la web ya no ofrecen ese día (o solo hasta ese número de citas).',
          'Las citas que ya hay ese día no se tocan.',
          'En la semana el día sale con «🔒 Cerrado a citas» o «🔒 Máx. N citas», y los huecos que propone la app lo respetan.',
          'Para quitarlo, «Normal». Cada cambio queda en el Historial.'
        ] }
      ] },
      { t: 'La semana', b: [
        { p: 'Cada día dice cuántas citas tiene (sobre el máximo), las horas libres del taller (salen de la carga de trabajo de Planificación) y los coches de sustitución ocupados. Verde: hay hueco; ámbar: justo; rojo: lleno.' },
        { p: 'En cada cita: hora, matrícula, 🔑 deja el coche o ⏳ espera, 🚙 coche de sustitución, motivo y horas. Si el cliente ha confirmado o pide cambiarla, sale en la tarjeta.' },
        { p: 'Si una cita de un día pasado sigue en 03, la app avisa arriba: márcala como «No vino» o cambia la situación en GemiCar.' }
      ] },
      { t: 'Planificar una cita por confirmar', b: [
        { pasos: [
          'Toca la cita en «Por confirmar». Arriba ves lo que viene de GemiCar y las sugerencias (le toca revisión, ITV, última visita).',
          'Elige el motivo (pone las horas solas), si deja el coche o espera y si necesita coche de sustitución. Si la OT de GemiCar ya trae mano de obra, las horas salen de ahí.',
          'En «💡 Huecos libres» la app propone los primeros días con sitio: respeta el máximo de citas al día, la franja de entrada, las horas libres dejando el margen y los coches de sustitución. Toca uno o pon otro día y hora.',
          'Guardar. Cuando el cliente lo acepte, pon la cita en GemiCar (03 CITA CONFIRMADA) con ese día y hora: pasará sola a la semana.'
        ] }
      ] },
      { t: 'Cambiar una cita', b: [
        { p: 'Abre la cita y, en «✏️ Cambiar la cita», cambia el día y la hora, la situación, la avería y los trabajos; pulsa «Guardar».' },
        { lista: [
          'Citas creadas en la app: se cambia la OT. Con «🚗👤 Cambiar el coche o el cliente» corriges la matrícula o eliges otro cliente (o uno nuevo). Si la matrícula es nueva, el coche se da de alta solo y queda asociado al cliente de la OT (o al que elijas). En un presupuesto sin OT, al escribir una matrícula que no está en las fichas te ofrece darla de alta con su titular.',
          'Citas de GemiCar: el día, la hora y la avería se quedan en la app (la agenda y los huecos usan los nuevos) y GemiCar no se toca, así que cámbialos también allí; la cita lo recuerda con «📌 Cambiada en la app». La situación sí llega a GemiCar en un minuto. El coche y el cliente se cambian en GemiCar.'
        ] }
      ] },
      { t: 'Respuesta del cliente, no vino y anulada', b: [
        { p: 'En cada cita apunta si el cliente la confirma o necesita cambiarla, y notas. «❌ No vino» y «🚫 Anulada» piden el motivo y no se borran (sirven para ver cuántos no vienen); se puede volver a activa.' }
      ] },
      { t: 'Ajustes (administración)', b: [
        { p: 'Ajustes → Agenda de citas: máximo de citas al día (4), franja de entrada (8:00 a 9:30), minutos entre entradas, horas que se dejan libres cada día (2), coches de sustitución (1), días hacia delante para buscar hueco y la lista de motivos con sus horas.' }
      ] }
    ]
  },
  {
    id: 'compras', v: 'oa', icono: '📦', t: 'Compras: proveedores, albaranes y facturas',
    secciones: [
      { t: '📷 Escanear con el móvil (albaranes y facturas)', b: [
        { pasos: [
          'Pon el papel plano sobre una superficie oscura (la mesa, el mostrador), entero y con luz.',
          '«📷 Hacer la foto». La app busca sola el papel: arrastra los 4 círculos azules a las esquinas si no han quedado bien. «↻ Girar» si sale de lado; «⬜ Toda la foto» si no quieres recortar.',
          '«✔ Recortar»: lo endereza y lo deja como un escaneado (fondo blanco, sin sombras). Si tiene más hojas, «📷 Otra página».',
          '«✅ Listo»: se guarda en PDF (una página por hoja) y la IA lo lee. Si ya te llegó en PDF, «📎 Ya lo tengo en PDF».'
        ] }
      ] },
      { t: '📦 Albaranes de proveedor escaneados o a mano', b: [
        { pasos: [
          'Compras → 📄 Albaranes → «📷 Albarán de proveedor (escanear o a mano)». Elige «📷 Escanear el albarán» o «✍️ Meterlo a mano».',
          'Al meterlo a mano, cada línea lleva su IVA % (21 por defecto). Base, IVA y total se calculan solos con las líneas, salvo que los escribas tú. Añadir o quitar líneas ya no borra el nº de albarán, la fecha ni la OT.',
          'Escaneado: la IA lee proveedor, número, fecha, nº de pedido, la OT o matrícula escrita y las líneas (referencia, descripción, unidades, precio, descuento). A mano: lo rellenas tú.',
          'Revisa: elige el proveedor de las fichas (buscador), corrige el nº y la fecha, pon la OT (al escribir salen las abiertas) y repasa las líneas (➕ añadir, 🗑 quitar). Abajo ves la suma de las líneas.',
          '«✅ Registrar el albarán»: queda dado de alta en Compras → Albaranes con su OT; cuenta para el stock, para el aviso «llega el recambio» y como material recibido del presupuesto aceptado.'
        ] },
        { p: 'Si ese albarán ya estaba (de GemiCar o leído del correo), no se duplica: se le une el escaneado y la OT. Si llega después por GemiCar o por correo, tampoco se duplica. El PDF se ve desde el albarán («📄 Ver el albarán escaneado») y se guarda en OneDrive (COMPRAS / ALBARANES PROVEEDOR / año / proveedor).' },
        { p: '✏️ Modificar un albarán ya dado de alta (leído del correo, escaneado o metido a mano): ábrelo en Compras → Albaranes y pulsa «✏️ Modificar el albarán». Cambias número, fecha, líneas (referencia, descripción, unidades, precio, descuento e IVA), añades o quitas líneas y observaciones; los totales se recalculan. Las líneas que ya estaban guardan su OT. Los que vienen de GemiCar se cambian en GemiCar, y los que ya están en una factura del proveedor no se pueden cambiar.' },
        { p: 'Los que no se registran quedan «🟡 Por revisar» arriba de la lista. Los repetidos o que no son albaranes se anulan con motivo (el escaneado se borra).' },
        { ojo: 'Leer un albarán escaneado usa la IA (Sonnet): 2 o 3 céntimos por albarán, dentro del tope de gasto del Vigilante. Meterlo a mano no cuesta nada. Queda en la app, no en GemiCar.' }
      ] },
      { t: '📷 Facturas de proveedor con una foto', b: [
        { pasos: [
          'Compras → 🧾 Facturas → «📷 Factura de proveedor (escanear o PDF)».',
          'Escanéala como un albarán (recorte de esquinas, una o varias páginas) o «📎 Ya lo tengo en PDF» si te ha llegado por correo. Se guarda en PDF.',
          'Espera a que la IA la lea (hasta un minuto). Rellena proveedor, NIF, número, fechas, base, IVA, retención, total y las líneas.',
          'Repásala con la foto: el proveedor sale por su NIF si está en las fichas; si no, elígelo con el buscador o déjalo con el nombre de la factura.',
          'Marca los albaranes que cubre (vienen marcados los que nombra la factura). Arriba ves si base + IVA − retención da el total y si cuadra con los albaranes.',
          '«✅ Registrar la factura». Si no cuadra el total, no deja. Si la misma factura ya está (en la app o en GemiCar), avisa antes.'
        ] },
        { p: '💶 Pago (opcional): en el apartado «Pago» marca «Ya está pagada», la fecha y la forma (transferencia, tarjeta, efectivo, domiciliación, confirming, pagaré, compensación u otra) y, si quieres, una nota (nº de transferencia…). No hace falta para registrar la factura: se puede apuntar al registrarla o más tarde, abriéndola y pulsando «💾 Guardar el pago». En efectivo se confirma al momento: sale solo de la caja del taller. Transferencia, tarjeta, recibo… quedan «⏳ pendiente de confirmar con el banco» hasta que se concilia el movimiento en Banco. En la lista sale si está sin pagar, pendiente o confirmada.' },
        { p: 'Si la IA no puede leerla (foto mala, tope de gasto…), queda «🟡 Por revisar»: rellénala a mano o pulsa «🤖 Volver a leer». «💾 Guardar sin registrar» la deja a medias. Las repetidas o que no son facturas se anulan con motivo.' },
        { p: 'Queda registrada en la app, no en GemiCar. Cuando llega la misma factura de GemiCar sale «también en GemiCar». La foto se copia a OneDrive (COMPRAS / FACTURAS PROVEEDOR / año / proveedor) y se borra del servidor; se puede seguir viendo desde la app.' },
        { ojo: 'Cada lectura usa la IA (Sonnet): unos céntimos por factura, dentro del tope de gasto del Vigilante.' }
      ] },
      { t: 'De dónde salen', b: [
        { p: 'Los proveedores, los albaranes y las facturas de proveedor, y los pagos pendientes vienen de GemiCar (copia de OFICINA2 cada pocos minutos). La app no cambia nada en GemiCar. Además, los albaranes leídos del correo y los escaneados o metidos a mano en la app.' },
        { p: 'Lo único que se apunta en la app es lo que GemiCar no tiene: la OT de las piezas que llegaron sin ella y cómo llegan los albaranes de cada proveedor.' }
      ] },
      { t: '🔎 Revisar', b: [
        { lista: [
          '🧩 Albaranes con piezas sin OT: sin OT no se sabe a qué coche va la pieza ni si se ha cobrado. Toca para verlos.',
          '❓ Líneas con una OT que no existe: en GemiCar se escribió mal el número o es de otra serie.',
          '📄 Albaranes sin facturar desde hace más de 45 días: reclama la factura al proveedor o mira si es un abono.',
          '⚖️ Facturas que no cuadran: la base de la factura no coincide con la suma de sus albaranes (más de 1 € de diferencia).',
          '📆 Pagos vencidos y los que vencen en los próximos 7 días.'
        ] }
      ] },
      { t: 'Poner la OT a un albarán', b: [
        { pasos: [
          'Compras → 📄 Albaranes → «🧩 Sin OT», o busca por número de albarán, referencia, pieza u OT.',
          'Toca el albarán y marca las piezas (o «Marcar las que no tienen OT»).',
          'Escribe la OT o la matrícula y elige la OT en las sugerencias (🟢 = abierta). Valen también las OT de la app (1-A-…, APP-… o solo el número). «Poner OT», o «📦 Almacén» si es para el almacén.'
        ] },
        { ojo: 'La OT se guarda solo en la app y queda quién la puso. Si después la ponen en GemiCar, manda la de GemiCar. Con «Quitar» se deshace.' },
        { p: 'La OT vale escrita de cualquier forma: 1-A-261460, 261460, «OT 261460» o «Nº 261460». Si el albarán llega con una OT que la app aún no tiene (la OT se crea después o llega más tarde de GemiCar), la app la vuelve a buscar sola cada 10 minutos y con cada importación, y la pone en cuanto existe.' }
      ] },
      { t: '🤖 OT automática y albaranes del correo', b: [
        { p: 'Cuando llegan los albaranes de GemiCar, la app busca sola la OT de las piezas que vienen sin ella:' },
        { lista: [
          'Por la matrícula: si el albarán lleva escrita una matrícula (observaciones o una línea de texto), las piezas van a la OT de ese coche.',
          'Por la pieza: si la misma referencia está vendida en una OT de esos días o presupuestada en una OT abierta, va a esa OT.',
          'Si la pieza está en varias OT, no elige: sale «💡» con las OT posibles en el albarán y se toca la buena.'
        ] },
        { p: 'Las piezas con la OT puesta sola llevan «🤖 por la pieza» o «🤖 por la matrícula». En Revisar sale cuántas se pusieron solas esta semana para echarles un vistazo; si alguna está mal, márcala y pon la buena (lo que se cambia a mano ya no se vuelve a poner solo). «🤖 Buscar ya la OT…» lo lanza sin esperar.' },
        { p: '📦 Almacén: para piezas que no van a ningún coche. Dejan de salir como «sin OT».' },
        { p: '✍️ Desde el aviso: en los avisos de albarán de Repuestos Miguel o de pedido de proveedor sin OT, además de los números 1-5 y Stock está «✍️ Otra OT…». Escribe el nº de OT o la matrícula, toca la OT de la lista (salen también las OT de la app) o «📦 Almacén». Se pone en Compras al momento y el aviso queda resuelto.' },
        { p: 'Repuestos Miguel: cada albarán que llega por correo entra en Compras el mismo día («📥 del correo»), con la OT que trae o la que se elija en su aviso (o Stock). Cuenta ya en el coste de la OT. Cuando se mete en GemiCar, la app lo une solo y le pasa la OT; si a los 2 días sigue sin estar en GemiCar, sale en Revisar.' }
      ] },
      { t: 'Facturas, pagos y proveedores', b: [
        { p: '🧾 Facturas: las de los últimos 4 meses, con sus albaranes, si cuadran y si están pagadas. «⚖️ No cuadran» enseña solo las que tienen diferencia.' },
        { p: '📆 Pagos: lo pendiente de pagar a proveedores, separado en vencido, próximos 15 días y más adelante. Los pagos se marcan en GemiCar.' },
        { p: '🏭 Proveedores: ficha con teléfono, correo, forma de pago y sus albaranes. En «Cómo llegan sus albaranes» apunta si llegan por el lector automático, por correo (y desde qué correo), por un portal o en papel: con eso se prepara la lectura automática de albaranes.' }
      ] },
      { t: '💶 Costes (solo administración)', b: [
        { p: 'Compras → 💶 Costes: las OT con piezas compradas en los últimos días, ordenadas de menos a más margen en piezas (lo comprado con esa OT frente a lo vendido en la OT). En rojo, las que venden las piezas por menos de lo que costaron.' },
        { p: 'En Taller, cada OT tiene la pestaña «💶 Coste»: vendido, coste (piezas compradas + horas fichadas × coste por hora) y margen; las piezas compradas para esa OT cuya referencia no está en la OT («compradas y no cobradas»), las compras y las horas de cada mecánico.' },
        { p: 'El coste por hora de cada mecánico sale de Economía (coste del personal del mes / horas fichadas en OT). Si falta, se usa el de Ajustes → Avisos de compras y coste de la OT, donde también se cambian los días de los avisos y la tolerancia del cuadre.' },
        { ojo: 'El margen solo cuenta las piezas que llevan la OT en el albarán: cuantas más piezas tengan la OT puesta, más fiable es.' }
      ] }
    ]
  },
  {
    id: 'materiales', v: 'oa', icono: '🏷️', t: 'Materiales: catálogo, tarifas y tipos',
    secciones: [
      { t: 'De dónde salen', b: [
        { p: 'Los artículos vienen de GemiCar (copia de OFICINA2, solo lectura). Los que se han comprado o vendido en los últimos 3 años, los que tienen stock y los dados de alta desde 2024 forman el 📦 Catálogo. El resto son las 🏷️ Tarifas de marcas (Dayco, Ferodo, Bosch…), que se guardan aparte.' },
        { p: 'Si llega un albarán de proveedor con una referencia que no existe, el material se crea solo: si estaba en tarifas pasa al catálogo; si no, se crea con la descripción y el precio del albarán. Así el catálogo siempre tiene todo lo que se compra.' }
      ] },
      { t: '📦 Catálogo', b: [
        { lista: [
          'Busca por código, descripción, marca o referencia del proveedor (no hace falta poner guiones ni espacios).',
          'Filtra por tipo (recambio, neumático, aceite y líquidos…), solo los que controlan stock o los de baja.',
          'Primero salen los comprados hace menos, con el último precio de compra y el proveedor.'
        ] },
        { p: 'Toca un material para ver su ficha: PVP, última compra, precio medio de compra y de venta del último año, margen (solo administración), unidades compradas y vendidas, proveedores con su último precio (el más barato arriba), compras y ventas en OT.' },
        { p: 'En la ficha se cambia el tipo, la casilla «Controlar su stock», las notas y si está activo. El código, la descripción y los precios de GemiCar no se tocan; los dados de alta a mano o creados por un albarán sí se pueden editar.' },
        { p: '«➕ Nuevo material» da de alta algo que aún no se ha comprado (por ejemplo, para un presupuesto). Si ya hay compras o ventas con ese código, se enlazan solas.' },
        { p: 'En la ficha, el bloque 📊 Stock enseña el stock, el mínimo y (administración) su valor, con los recuentos y ajustes. Desde ahí: «📝 Recuento», «± Ajuste» y «Mínimo».' }
      ] },
      { t: '📊 Stock', b: [
        { p: 'Solo los materiales con «Controlar su stock». Mientras un material no tiene recuento, su stock es el que dice GemiCar. Desde su primer recuento lo calcula la app: lo contado + lo comprado en albaranes de proveedor después de ese día − lo vendido en OT después de ese día ± los ajustes.' },
        { lista: [
          '🟠 Por reponer: stock igual o por debajo del mínimo (el puesto en la app manda sobre el de GemiCar).',
          '🔴 Negativos: se ha vendido más de lo que había; suele ser un albarán sin meter o un recuento que falta.',
          '💤 Parados: tienen stock y no se venden desde hace 180 días.',
          'Sin recuento / Recontados: para saber qué falta por contar.'
        ] },
        { pasos: [
          'Para un inventario: «📝 Hacer inventario». La lista se ordena por ubicación para ir contando por estanterías.',
          'Escribe lo contado solo en los materiales que cuentes (los vacíos no se tocan) y elige la fecha: el recuento vale como el stock al cierre de ese día.',
          '«Guardar inventario». La app apunta lo que calculaba antes para ver la diferencia.'
        ] },
        { p: 'Ajuste: para lo que sale o entra sin albarán ni OT (rotura, consumo del taller, devolución…). Cantidad en negativo si sale y motivo obligatorio. Solo después de un recuento. Recuentos y ajustes no se borran: se anulan con motivo.' },
        { p: 'Administración ve el valor del almacén (stock × coste medio de compra de los últimos 12 meses). En Datos: «Stock de materiales» y «Recuentos y ajustes de stock».' }
      ] },
      { t: '📈 Indicadores (solo administración)', b: [
        { lista: [
          'Vendido, coste y margen del material entre dos fechas, y el margen de cada tipo.',
          '🔻 Vendido por debajo del coste: el precio medio de venta es menor que lo que cuesta.',
          '📈 Subidas de precio de compra: la última compra más de un 10 % por encima de la media de las anteriores.',
          '💡 Más barato en otro proveedor: lo que se pagó de más frente al mejor precio de los últimos 12 meses (ahorro posible).',
          '🏆 Lo que más deja y 🔝 lo más vendido.'
        ] },
        { ojo: 'El coste de cada material es la media de lo comprado en los 12 meses anteriores (neto, con descuento). Lo vendido sin ninguna compra conocida no cuenta en el margen.' }
      ] },
      { t: '🧮 Presupuesto rápido', b: [
        { p: 'El presupuesto se hace en una pantalla como la de GemiCar: arriba la cabecera (OT, coche, entrega prevista y título), en medio la rejilla de líneas y a la derecha los totales, la ayuda de la línea elegida y los botones.' },
        { pasos: [
          'Materiales → 🧮 Presupuestos → «➕ Nuevo presupuesto» (o desde la OT: «＋» junto a PRE, arriba en la ficha).',
          'Busca la OT por número o matrícula (coge solos el vehículo, el bastidor y los km). Si aún no hay OT, escribe la matrícula y el vehículo.',
          'Pon la «Entrega prevista»: es obligatoria, y sin ella no sale el PDF para el cliente.',
          'Líneas, en la última fila de la rejilla: escribe una referencia o una descripción y elige con ↑↓ e Intro entre el catálogo (📦) y las tarifas (🏷️). «MO» (o «MO texto») añade mano de obra a tu precio hora; «DIAG», la diagnosis. Si no está en la lista, Intro la añade tal cual y pasas al precio.',
          'En cada línea: Intro pasa a la siguiente casilla (uds, precio, dto). El botón RE / MO / — cambia el tipo. ✕ o Ctrl+Supr la quitan.',
          '«⏱️ Trabajos de la OT», «📦 Piezas de la OT», «🧰 Del catálogo» y «🩺 Diagnosis» (debajo de la rejilla) traen líneas de golpe.',
          '«💾 Guardar». Si sales con «‹ Volver» o «✕ Cerrar», lo cambiado se guarda solo.',
          '«👁 Ver PDF», «🖨️ Imprimir» o «📤 Enviar» (por WhatsApp, con enlace para aceptarlo).',
          'Cuando el cliente conteste: «👍 Lo acepta» o «👎 No». Si acepta solo una parte, antes de «Lo acepta» desmarca en la columna ✓ las líneas que no quiere (te pregunta el motivo): no pasan al albarán ni a Trabajos.',
          '«Pasar a albarán ›»: hace el albarán con las líneas aceptadas y lo abre en la pestaña ALB.'
        ] },
        { p: 'También se hace desde la propia OT: en el Panel, toca «💶 Presupuesto» en el seguimiento. Es el mismo presupuesto, con la OT ya puesta.' },
        { p: '💡 Precios y tiempos que salen solos: al abrir una línea de material ves el PVP sugerido (último precio de compra con el margen objetivo de Ajustes → Presupuesto rápido) y, si deja menos del margen mínimo, sale marcada con ⚠️ (también en la línea y encima de los totales). Administración ve además lo que costó a cada proveedor y cuándo. En la mano de obra ves las horas fichadas de verdad en ese trabajo (la mediana de las veces que se ha hecho) y en ese mismo modelo. «Usar…» pone ese precio o esas horas en la línea.' },
        { p: '🔎 Repaso antes de enviar: al pulsar «📤 Enviar al cliente» la app lo repasa todo de una vez. ⛔ impide enviarlo (sin OT, sin fecha prevista de entrega, sin líneas, anulado); ⚠️ conviene mirarlo (sin diagnosis, piezas sin mano de obra, horas a 0, líneas a 0 €, poco margen, sin móvil del cliente, sin permiso de documentos digitales). «Ir» te lleva al campo o a la línea; «📤 Enviar igualmente» sigue si solo hay avisos.' },
        { lista: [
          'Todo se guarda en MAYÚSCULAS y sin acentos, como en GemiCar.',
          'Los aceites y los consumibles llevan el descuento de Ajustes; el resto, a PVP. El PDF va siempre a PVP sin descuentos (GemiCar no los importa): ponlos en GemiCar.',
          'La diagnosis siempre se cobra: su línea solo la puede quitar administración.',
          'Las piezas de tarifas que añades pasan solas al catálogo.',
          '«📋 Copiar tablas» copia el material y la mano de obra para pegarlos donde quieras.'
        ] },
        { ojo: 'En GemiCar, las líneas con más de 1 unidad (aceite en litros, botes…) entran como 1 unidad con el total: la app te avisa de cuáles son para corregirlas. La mano de obra entra con el código «MC».' }
      ] },
      { t: '🏷️ Tarifas', b: [
        { p: 'Artículos de las tarifas de marcas que nunca se han comprado ni vendido. Busca por código, descripción o referencia, o elige una marca. «Al catálogo» lo pasa al catálogo; también pasan solos cuando llegan en un albarán.' }
      ] },
      { t: '📥 Tarifas de proveedor (Docnet · Grupo Miguel)', b: [
        { p: 'Tarifas de los fabricantes con precios de compra reales, descargadas de Docnet por fabricante (YUASA, KUMHO…). Se cargan a mano cuando Miguel las cambia. Junto a cada fabricante se ve la fecha de su tarifa y un ⚠️ si tiene más de 6 meses.' },
        { lista: [
          'En Docnet descarga la tarifa del fabricante en CSV (o Excel).',
          'Materiales → 📥 Tarifas de proveedor → «📤 Cargar tarifa»: pon la fecha de la tarifa y elige el archivo. Si el fabricante es muy grande (Brembo), descárgalo por familias y elige todos los archivos a la vez: se unen en una sola tarifa.',
          '«Ver qué cambia»: sale lo que sube y lo que baja (con el %), lo nuevo, lo que se da de baja porque ya no viene y las líneas con error (sin precio, neto que no cuadra), que no se cargan.',
          '«✅ Aplicar tarifa» la deja en uso y crea un aviso en Recambios. «Descartar» la tira sin tocar nada. Si no la aplicas, queda arriba como «Sin aplicar».'
        ] },
        { p: 'Lo que desaparece de una tarifa queda de baja, no se borra («Ver bajas» para verlo). Cada cambio de precio queda guardado: toca una referencia para ver su historial (solo administración ve el neto y el margen).' },
        { p: 'Buscar: por referencia con o sin el prefijo del fabricante y con o sin espacios (YBX3019, YUASAYBX3019, ybx 3019), por medida de neumático (2055516, 205/55 R16) o por texto. Cada línea enseña el PVP al cliente; administración ve también el neto y el margen.' },
        { p: 'PVP al cliente: al cliente, material a PVP sin descuento. Si la tarifa trae descuento, el PVP es el de la tarifa. Si viene a neto, lo pone una regla: neumáticos (familia NEC999) = neto + 10 € por neumático (montaje, válvula, equilibrado y NFU van aparte, como mano de obra y tasas); netos de baterías Yuasa = neto ÷ 0,57, igual que el 43 % del resto. Manda la regla más concreta; las reglas se cambian o se añaden abajo, en la misma pantalla.' }
      ] },
      { t: '🗂️ Tipos y 🧾 compras por tipo', b: [
        { p: 'Cada material y cada línea de compra va a un tipo general: primero por las palabras de la descripción (aceite, anticongelante, AdBlue, 5W30…; no cuenta si es una pieza como «filtro de aceite»), y si no, por el tipo de artículo de GemiCar (RE recambio, NE neumático, HE herramienta, CO consumible, TE trabajo externo, OF/AL/SL/TF… gasto general).' },
        { p: '➕ Artículo asociado (tasas como SIGAUS): un material, o todo un tipo, puede llevar otro artículo que se añade solo con la misma cantidad. En 🗂️ Tipos → Aceites ya va SIGAUS (0,06 € por litro): al poner 4,5 litros de aceite en un presupuesto o en un trabajo del catálogo, al guardar sale sola la línea SIGAUS con 4,5. Si cambias los litros, cambia; si quitas el aceite, se quita. Se cambia en la ficha del material («Lleva siempre») o en el tipo («Todo el material de este tipo lleva»), con «× cantidad» si no es 1 a 1. El precio de SIGAUS se cambia en su ficha (Materiales, código SIGAUS). Sale una sola línea, con la suma de todo el aceite y a su precio de venta; si SIGAUS ya está puesto a mano en el presupuesto, no se añade otra. Al añadir un trabajo a un presupuesto, el material que ya estaba no se repite.' },
        { p: 'En 🗂️ Tipos se cambian las reglas y se añaden tipos. Cada tipo dice si sus materiales controlan stock por defecto (sí en recambios, neumáticos y aceites; no en consumibles, herramientas, servicios y gastos). Tras cambiar reglas, «🔄 Volver a clasificar». El tipo elegido a mano en un material no se cambia nunca.' },
        { p: '🧾 Compras por tipo (solo administración): cuánto se ha comprado de cada tipo entre dos fechas, con su porcentaje. Toca un tipo para ver sus proveedores y lo que más se compra. «❔ Sin tipo» son líneas sin tipo de GemiCar ni palabras conocidas.' },
        { p: 'En Datos están los listados «Materiales (catálogo)» y «Líneas de compra con su tipo de material», con Excel. La pantalla se enciende o apaga en Ajustes → Compras, proveedores y almacén → Materiales.' }
      ] }
    ]
  },
  {
    id: 'tareas', v: 'oa', icono: '✅', t: 'Tareas pendientes',
    secciones: [
      { t: 'Qué es una tarea', b: [
        { p: 'Un aviso que alguien ha cogido con «🙋 Me encargo» deja de ser aviso y pasa a «✅ Tareas» (botón del menú, con el número de las tuyas; en rojo si tienes alguna vencida). También puedes crearlas a mano con «➕ Nueva tarea» (qué hay que hacer, matrícula, teléfono, para quién y para qué día).' },
        { lista: [
          'Arriba: las tuyas, las vencidas, todas y las hechas hoy. Filtros: todas, mías, vencidas o las de cada persona.',
          'Salen agrupadas por fecha límite: vencidas, hoy, mañana, esta semana, más adelante y sin fecha.',
          '✓ Hecha la cierra. ⏰ Posponer cambia la fecha (mañana, 2 días, una semana, otro día o sin fecha). 👤 Pasar a… se la da a otra persona (le llega el aviso al móvil). 📝 Nota apunta cómo va («no contesta, volver a llamar a las 17 h»).',
          '📞 Llamar y el botón de su OT o su pantalla, como en el aviso. ↩️ Devolver a Avisos la suelta: vuelve a Avisos sin nadie a cargo.'
        ] }
      ] }
    ]
  },
  {
    id: 'avisos', v: 'oa', icono: '🔔', t: 'Avisos',
    secciones: [
      { t: 'Tocar el aviso te lleva a donde se resuelve', b: [
        { p: 'Si el aviso es de una OT (por su referencia, por el número de OT que lleva el texto o por la matrícula de un coche abierto), al tocarlo se abre la ficha de esa OT. Los demás llevan a su pantalla: albaranes y pedidos sin OT → Compras, fichajes → Fichajes, puntualidad → Jornada, ausencias → Plan, revisiones → Revisiones, garantías y coches de cortesía → Registros, archivo → Archivo, citas → Citas, y las reseñas abren la reseña en Google.' },
        { p: 'El título lleva «›» cuando el aviso te lleva a algún sitio, y abajo sale también el botón (por ejemplo «🚗 Abrir la OT 261550»). Para leer todo el texto sin salir, «▾ Ver todo».' }
      ] },
      { t: 'Resolver el aviso desde el panel', b: [
        { p: 'Muchos avisos traen los botones para resolverlos sin salir de la app:' },
        { lista: [
          'Reseñas de Google: «📋 Copiar respuesta» copia la respuesta que propone la IA y «⭐ Responder en Google» abre la reseña. Pegas, publicas y le das a ✓ Hecho. Las de 3 estrellas o menos salen como urgentes.',
          'Correos sin carpeta (cada día a las 20:00): un botón por remitente, «📁 Remitente → carpeta». Al pulsarlo, sus correos pasan a esa carpeta de Gmail (la crea si no existe) y los próximos irán ahí solos. El aviso sigue abierto hasta que pulses ✓ Hecho; cada botón ya usado sale con ✔.',
          'Los enlaces que vienen en el texto del aviso se pueden tocar.'
        ] }
      ] },
      { t: '🕘 Historial del coche', b: [
        { p: 'Sin abrir ninguna OT: en Taller escribe la matrícula en el buscador y pulsa «🕘 Historial del coche …» (sale aunque el coche no tenga OT abierta), o en Datos → Vehículos abre el coche y pulsa «🕘 Historial del coche».' },
        { p: 'Los avisos con matrícula (revisiones, ITV, presupuestos…) llevan «🕘 Historial del coche»: datos del coche, próxima revisión, cliente con Llamar y WhatsApp, todas sus visitas con los trabajos y las piezas usadas. Abajo están los botones del aviso (✓ Hecho, Sí avisar, No…) para gestionarlo ahí mismo sin volver a la lista.' }
      ] },
      { t: 'Desde la notificación', b: [
        { p: 'Al tocar la notificación de un aviso se abre ese aviso solo, entero y con sus botones (✓ Hecho, Me encargo, Llamar, WhatsApp, el botón de la solución y la OT). Lo resuelves ahí mismo sin buscarlo en la lista. Si ya lo ha resuelto otra persona, te lo dice.' }
      ] },
      { t: '¿Quién lo lleva?', b: [
        { p: 'Desde el 04/12/2026, «🙋 Me encargo» convierte el aviso en una tarea: sale de Avisos y pasa a «✅ Tareas pendientes» a tu nombre, para hoy. Lo que nadie coge sigue en Avisos.' },
      ] },
      { t: 'Recibirlos también por correo', b: [
        { p: 'Toca ✉️ (arriba a la derecha en Avisos) y elige: tu correo, qué tipos de aviso (puntualidad y jornada, recambios y albaranes, presupuestos, citas, clientes, sistema, informes, Vigilante IA), qué prioridades y cuándo: todos al momento, un resumen diario a la hora que digas, o mixto (los urgentes al momento y el resto en el resumen). «Enviar prueba» manda un correo para comprobar que llega. Cada persona configura los suyos.' }
      ] },
      { t: 'Cómo se organizan', b: [
        { p: 'Aquí llega todo lo que generan las automatizaciones: clientes, citas, presupuestos y OT, recambios, correo, sistema, informes y el Vigilante IA.' },
        { lista: [
          'Arriba, una línea con el total y los filtros: Todos, Solo urgentes, Míos (los que llevas tú) y Sin asignar.',
          'En el ordenador, una columna por tipo: Clientes · Citas, Presupuestos / OT, Recambios, Correo y Sistema · Vigilante (las vacías no salen). En el móvil, las mismas columnas una debajo de otra.',
          'Cada aviso enseña, sin abrirlo, la matrícula y, si el coche tiene una OT abierta, el modelo, la OT, la situación de GemiCar con su color y el cliente; dos líneas del detalle, cuánto lleva (en rojo si es urgente y pasa de 30 min), de dónde viene y quién lo lleva.',
          'Toca la matrícula (subrayada) para abrir la OT en Taller.',
          '🔴 Urgentes: los más importantes. Parpadean en rojo hasta que se resuelven y, si los tienes activados, te llega notificación al móvil.',
          'Toca un aviso para ver el detalle completo (y otra vez para plegarlo). Puedes seleccionar y copiar el texto de cualquier aviso (por ejemplo, una reseña). Si tiene teléfono, aparece «📞 Llamar» y, si es un móvil, «💬 WhatsApp» para escribirle directamente. Los avisos de error traen siempre una solución: por ejemplo, si falla el aviso de terminado salen «🔄 Reintentar», «📤 Enviar sin albarán» y «❌ No enviar».',
          'Abajo, «Para saber hoy»: información del día que no hay que resolver (por ejemplo, el resumen diario del Vigilante).',
          '«Resueltos hoy»: lo que ya se ha hecho, con quién y a qué hora.'
        ] }
      ] },
      { t: 'Resolver avisos', b: [
        { lista: [
          '«✓ Hecho» marca el aviso como resuelto para todos (José y Alba ven lo mismo).',
          'Avisos «⏰ Informe de inspección … fuera de plazo»: «✓ Hecho» significa «ya lo sé» y no vuelve a avisar de ese informe. Si el informe no se va a enviar, mejor bórralo en Revisiones; si se envía, el aviso se cierra solo.',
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
      ] },
      { t: '🛣️ Km de salida para el albarán', b: [
        { p: 'En el Panel de la ficha de la OT salen los km de entrada (recepción u OT) y los de salida: el kilometraje más alto que la app encuentra por encima del de entrada (prueba en carretera, hoja de entrega o una nota con «… km»). Con «📋 Copiar» los pegas en el albarán de GemiCar. La hoja de entrega ya los propone.' }
      ] }
    ]
  },
  {
    id: 'situacion-app', v: 'oa', icono: '🔁', t: 'Cambiar la situación de la OT desde la app',
    secciones: [
      { t: 'Situaciones nuevas (desde el 01/12/2026)', b: [
        { p: 'La situación solo dice en qué paso está el coche. Son 8: 01 PENDIENTE DE CITA · 03 CITA CONFIRMADA · 04 PRESUPUESTO · 14 PRESUPUESTO ENVIADO · 05 EN REPARACIÓN · 07 ESPERA RECAMBIO · 08 CALIDAD, PRUEBA Y LAVADO · 09 TERMINADO. Se pasa una vez en Ajustes → 🔌 GemiCar → «Pasar a las situaciones nuevas» (vista previa antes; no manda avisos).' },
        { lista: [
          '👨‍🔧 Mecánico: uno por OT. Se elige al guardar la recepción (pasa a 05 EN REPARACIÓN) o en la ficha de la OT, en el recuadro «👨‍🔧 Mecánico». Cambiarlo no cambia la situación; al mecánico le llega «Nuevo coche para ti» y le sale en «Mis coches».',
          '📅 Citas: en 01 se dice quién tiene que confirmar (oficina, como las del asistente, o el cliente). En 03, «coche de sustitución». Cuando el cliente pulsa «Allí estaré» en el WhatsApp, la cita queda reconfirmada sola (y no sale el recordatorio de 48 h); con «Necesito cambiarla» queda marcada para cambiar. También se puede poner a mano en la cita («Respuesta del cliente»).',
          '📝 «Listo para revisar» (lo que era 041): botón en la ficha de una OT en 04 PRESUPUESTO; avisa en Avisos para revisarlo.',
          '📋 Informe para la flota (lo que era 081) y 🛡️ Garantía: marcas en la ficha de la OT.',
          '🧾 Factura a fin de mes (lo que era 11): casilla en la ficha del cliente.',
          '🏁 Cerrar la OT: se elige cómo (entregado, no vino o presupuesto no aceptado, con el motivo). La reseña y la encuesta solo salen tras entregar un coche terminado.',
          '🔧 Coche dentro o fuera: lo sabe la app por la recepción firmada (y la hoja de entrega). Con el presupuesto enviado y el coche dentro, el recordatorio sale a las 23 h 30 min; con el coche fuera, a los 7 días.',
          '✅ Terminado: el aviso al cliente lleva el albarán previo de la app. Si aún no está hecho, espera; a las 2 h sin albarán te llega un aviso para hacerlo.',
          '00 Fichajes y 15 Vehículos del taller son «OT interna»: nunca mandan avisos al cliente. La posventa es una incidencia en Avisos.',
          'Albarán para otro cliente u otra matrícula: abre el albarán (abierto, sin facturar) y pulsa «🔁 Cambiar de cliente» (lo buscas por nombre, NIF, nº o teléfono) o «🚗 Cambiar matrícula» (si esa matrícula no está en las fichas, te pregunta si quieres dar de alta el coche: se abre su ficha con el cliente del albarán como titular, y puedes cambiarlo por otro o crear uno nuevo). Al facturarlo, la factura sale a nombre de ese cliente y su PDF va a su carpeta. Si ya está facturado, hay que hacer una rectificativa.',
          'Albaranes de la OT (pestaña ALB): los anulados no salen (botón «Ver anulados»). Un albarán hecho en GemiCar que no se va a facturar se quita con «✖️ Quitar»: deja de salir en la OT y en sus documentos (GemiCar no se toca).'
        ] }
      ] },
      { t: 'Qué es', b: [
        { p: 'Oficina y administración pueden pasar una OT a otra situación de GemiCar sin abrir GemiCar: a reparación, a la situación de un mecánico (en Reyman, asignar el mecánico es eso) o a terminado. Los mecánicos no pueden.' },
        { p: 'La app no escribe en GemiCar: deja la petición en cola y el programa de OFICINA2 la aplica en un minuto. Al aplicarse, salen los mismos avisos que si se cambia en GemiCar (el mecánico recibe «Nuevo coche para ti» y el cliente, el WhatsApp que toque).' }
      ] },
      { t: 'Al hacer la recepción', b: [
        { pasos: ['Haz la recepción y pulsa «✍️ Guardar recepción firmada».', 'Si la OT estaba en solicitud o cita, pasa sola a «05 EN REPARACION / TALLER» y al cliente le llega el WhatsApp de «coche en reparación» con la OR firmada (si esa regla está encendida en Ajustes → Avisos automáticos). La situación se elige en Ajustes → Recepción del coche.', 'Debajo sale «🔧 ¿Qué mecánico la repara? (opcional)»: pulsa el mecánico y la OT pasa a su situación (por ejemplo «053 EN REP JOSE»). No se manda otro aviso.'] }
      ] },
      { t: 'Desde la ficha de la OT', b: [
        { pasos: ['Abre la ficha del coche.', 'Junto a la situación, pulsa «🔁 Cambiar situación».', 'Elige la nueva situación.'] },
        { lista: [
          '«⏳ Pendiente de aplicar en GemiCar»: está en cola. Con «Anular» se quita si aún no se ha aplicado.',
          '«🔒 Esperando: la OT está abierta en GemiCar»: alguien la tiene abierta en una pantalla de GemiCar. Se aplica sola al cerrarla. Si pasan 15 minutos, te llega un aviso.',
          '«✅ Aplicado en GemiCar»: hecho. En el historial de la OT queda quién lo pidió.',
          '«⚠️ No se aplicó…»: alguien la cambió antes en GemiCar, la OT ya está cerrada o la situación no existe. Te llega un aviso; revisa la OT y vuelve a pedirlo si hace falta.'
        ] }
      ] },
      { t: 'Coche terminado', b: [
        { p: 'Cuando un mecánico pulsa «✅ Terminado», el aviso a oficina trae el botón «🏁 Pasar a terminado en GemiCar». Al pulsarlo se pide el cambio y el aviso queda resuelto.' }
      ] },
      { t: 'Ajustes (administración)', b: [
        { p: 'Ajustes → Taller → «Cambiar la situación desde la app»: marca las situaciones que se pueden poner desde la app (reparación, las de cada mecánico y la de terminado) y elige cuál es la de terminado. Sin ninguna marcada, la función está apagada. El mecánico de cada situación sale de Usuarios (situaciones de cada mecánico).' },
        { p: 'En Datos → «Cambios de situación pedidos desde la app» está la cola completa con su resultado.' },
        { p: 'Antes de activarlo en Reyman se prueba con la empresa de prueba de GemiCar: en ese mismo ajuste, «🧪 Probar con la empresa de prueba» pide el cambio de una OT de esa empresa (por ejemplo idOT 2003) y muestra el resultado. No toca la app ni avisa a nadie.' }
      ] }
    ]
  },
  {
    id: 'buscar-recambios', v: 'oa', icono: '🔎', t: 'Buscar recambios en Docnet y Partslink24',
    secciones: [
      { t: 'Qué hace', b: [
        { p: 'En el Panel y en la pestaña Vehículo de cada OT, y en cada línea de material del presupuesto y del albarán, hay dos botones: «🔎 Buscar en Docnet» y «🔎 Buscar en Partslink24».' },
        { lista: [
          'Se abre la web en una pestaña nueva y se copia un dato para pegarlo en su buscador.',
          'Partslink24: se copia el bastidor (VIN). Docnet: se copia la matrícula. Si falta uno, se copia el otro.',
          'En una línea de material con referencia, se copia la referencia (para cruzarla).',
          'Sale un aviso con lo copiado: pégalo en el buscador (mantén pulsado o Ctrl+V).'
        ] },
        { p: 'Cada uno entra con su usuario en su navegador: la app no guarda contraseñas ni lee nada de esas webs. Ninguna de las dos permite abrir la búsqueda directamente con el dato, por eso hay que pegarlo.' }
      ] }
    ]
  },
  {
    id: 'condiciones-cliente', v: 'oa', icono: '🤝', t: 'Precio de la hora y descuentos de un cliente',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'A un cliente concreto (por ejemplo una flota) le puedes poner su propio precio de la hora de mano de obra, su descuento de mano de obra y su descuento de material. Lo que dejes vacío usa lo general de Ajustes.' }
      ] },
      { t: 'Cómo se pone', b: [
        { pasos: ['Abre la ficha de un coche de ese cliente (Taller) y ve a la parte del cliente.', 'Abre «🤝 Condiciones especiales».', 'Escribe el precio hora, el descuento de mano de obra y/o el de material.', 'Pulsa «💾 Guardar condiciones». Para quitarlas, borra los números y guarda.'] }
      ] },
      { t: 'Dónde se aplican', b: [
        { lista: [
          'Presupuesto: la mano de obra y el material que añadas ya salen con su precio y su descuento.',
          'Trabajos del catálogo: su precio hora y su descuento mandan sobre los de la familia y el trabajo. Si hay una oferta más barata, se queda la oferta.',
          'Albarán a GemiCar: los trabajos de la OT y las piezas compradas salen con sus condiciones.',
          'Borrador de factura: las líneas nuevas salen con sus condiciones.',
          'En las tres pantallas sale un aviso verde con las condiciones del cliente. Cada línea se puede seguir cambiando a mano.'
        ] }
      ] }
    ]
  },
  {
    id: 'pre-alb-fact', v: 'oa', icono: '🧾', t: 'Presupuesto › albarán › factura (como en GemiCar)',
    secciones: [
      { t: 'Una sola ventana para los tres', b: [
        { p: 'En la ficha de la OT, arriba, PRE › ALB › FACT abren la misma ventana con tres pestañas. El «＋» de cada uno hace uno nuevo. Puede haber varios presupuestos, varios albaranes y varias facturas en la misma OT.' },
        { lista: [
          'PRE: los presupuestos de la OT. Ver el capítulo «Materiales → 🧮 Presupuesto rápido».',
          'ALB: los albaranes de la app. «➕ Albarán vacío» o «➕ Desde PRE…» (solo lo aceptado). Se completan en la misma rejilla y se guardan solos. Cliente y km se corrigen con «✏️ Datos del cliente». «👁 Ver PDF» e «🖨️ Imprimir» sacan el albarán con el diseño del taller para que lo firme el cliente.',
          'FACT: las facturas de la OT. «Facturar ALB …» prepara el borrador de la factura con ese albarán (o con todos los abiertos juntos).'
        ] }
      ] },
      { t: 'Facturar uno o varios albaranes', b: [
        { pasos: [
          'Desde el albarán: «Facturar ›». Para juntar varios de la misma OT, márcalos en la lista de la pestaña ALB y «Facturar N albaranes ›».',
          'Al cerrar la ventana de una factura, si su OT sigue abierta te pregunta «¿Cerrar también la OT …?». Con «Aceptar» se cierra como entregada. Las OT cerradas se consultan en Clientes: busca el coche o el cliente y sale su historial con todas sus OT.',
          'Para juntar albaranes de varias OT del mismo cliente (flotas o un particular con dos coches): Facturación → Borradores → «🧾 Albaranes sin facturar», marca los suyos y «Preparar la factura».',
          '🔗 Unir en 1 albarán: en la pestaña Albaranes de la OT marca los albaranes abiertos y, en «🔗 Añadir presupuestos para unir», los PRE que quieras, y pulsa «🔗 Unir en 1 albarán». Sale un albarán nuevo con todas las líneas (de los PRE, solo las aceptadas) y los unidos quedan anulados («Unido en ALB …»). En Facturación → «🧾 Albaranes sin facturar» también puedes marcar varios del mismo cliente y «🔗 Unir en 1 albarán». Solo se unen los del mismo cliente y con el mismo descuento general.',
          'Se abre el borrador en Facturación: revisa el cliente (con NIF, factura completa; sin NIF, simplificada) y «Emitir».'
        ] },
        { ojo: 'Al emitir la factura (en producción) sus albaranes quedan facturados y ya no se pueden cambiar ni volver a facturar. Si la factura se anula, vuelven a estar abiertos. Un albarán abierto se puede anular con su motivo.' },
        { p: 'Los albaranes y facturas de GemiCar salen aparte, solo para consultar.' }
      ] }
    ]
  },
  {
    id: 'albaran-gemicar', v: 'oa', icono: '🧾', t: 'Pasar el albarán a GemiCar desde la app',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'Oficina y administración pueden mandar a GemiCar el cliente, el coche y el albarán de la OT sin teclearlos en GemiCar. Después, en GemiCar, solo hay que facturarlo con su botón. La app nunca hace facturas.' },
        { p: 'La app no escribe en GemiCar: deja el albarán en cola y el programa de OFICINA2 lo crea en un par de minutos, con el número de albarán del año (por ejemplo 26-260012).' },
        { lista: [
          'Manda el NIF: si el cliente ya existe en GemiCar con ese NIF, se usa; si no, se da de alta. Nunca se duplica.',
          'Si el coche ya existe en GemiCar con otro dueño, se le añade el cliente nuevo y el anterior no se da de baja (igual que hace GemiCar).',
          'El material que no exista en GemiCar se da de alta con su referencia. La mano de obra va con su código de GemiCar.',
          'El total se calcula igual que GemiCar. Si no cuadra con el de OFICINA2, no se crea nada y te llega un aviso.',
          'El albarán queda enlazado a su OT de GemiCar (campo «Orden trabajo»), como si lo hubieras hecho desde la OT. Si la OT no está en GemiCar o es de otro coche, se crea sin OT y la notificación lo dice. La OT no se cierra ni cambia de situación.'
        ] }
      ] },
      { t: 'Cómo se hace', b: [
        { p: '⚡ Lo más rápido: en el presupuesto, «🧾 Pasar a albarán (para facturar en GemiCar)». Se guarda el presupuesto y se abre el albarán con sus líneas; revisas el NIF y pulsas «🧾 Enviar a GemiCar». Si el presupuesto no tiene OT, primero elígela arriba.' },
        { pasos: ['Abre la ficha del coche (Taller).', 'En el seguimiento de arriba del Panel, toca «🧾 Albarán».', 'Revisa el cliente (el NIF es obligatorio), el coche y los km.', 'Revisa las líneas: puedes cambiar unidades, precio y descuento, quitar líneas o añadir otras. El total se recalcula al momento.', 'Pulsa «🧾 Enviar a GemiCar» y confirma.'] },
        { p: '💾 Lo que cambias se guarda solo (y con el botón «💾 Guardar») en la app, no solo en el dispositivo: si cierras y vuelves a abrir el albarán, aquí o en otro móvil u ordenador, sigue como lo dejaste, con la hora y quién lo guardó. «↩️ Volver a empezar» quita los cambios y vuelve a las líneas de la OT. Al enviarlo a GemiCar, el guardado se borra.' },
        { p: '🚗 «Coche», al lado del título, abre los datos del coche (bastidor con botón para copiarlo, motor, versión, combustible, km, ITV, códigos…), su cliente y su historial sin salir del albarán.' },
        { p: 'Las líneas salen, por este orden, del presupuesto de la OT aceptado por el cliente (o el más reciente que no esté rechazado), de las líneas de la OT hechas en la app o de las piezas compradas para la OT (a PVP) más sus trabajos (a precio hora con su descuento). Si hay varias, puedes elegir con los botones de arriba.' },
        { p: 'Si la OT ya tiene un albarán hecho en GemiCar, la app te avisa en rojo: si pasas otro, se facturaría dos veces.' },
        { p: '🤝 Si el cliente tiene condiciones especiales (precio de la hora o descuentos propios), sale un aviso verde y las líneas ya vienen con su precio y su descuento.' }
      ] },
      { t: 'Qué pasa después', b: [
        { lista: [
          '«⏳ Pendiente de GemiCar»: está en cola. Con «Anular» se quita si aún no se ha creado.',
          '«🔒 Esperando…»: GemiCar está facturando o la ficha del cliente está abierta en GemiCar. Se crea solo al terminar. Si pasan 15 minutos, te llega un aviso.',
          '«✔ Albarán 26-26xxxx en GemiCar»: hecho. Te llega una notificación. Ya se puede facturar en GemiCar.',
          '«⚠️ No se creó…»: te llega un aviso con el motivo (NIF repetido en GemiCar, código de mano de obra que no existe, total que no cuadra…). Corrígelo y vuelve a pasarlo.'
        ] },
        { p: 'Un albarán ya creado no se puede cambiar desde la app: las correcciones se hacen en GemiCar.' }
      ] },
      { t: 'Ajustes (administración)', b: [
        { p: 'Ajustes → Presupuesto rápido → «Código de la mano de obra en GemiCar»: el código que se usa para la mano de obra que no lleva código (por defecto MO).' },
        { p: 'En Datos → «Albaranes pasados a GemiCar desde la app» está la cola completa con su resultado.' }
      ] }
    ]
  },
  {
    id: 'documentos-cliente', v: 'oa', icono: '🖨️', t: 'Documentos al cliente: imprimir y archivo legal',
    secciones: [
      { t: 'Qué documentos salen', b: [
        { p: 'La app saca con el diseño del taller los documentos que se entregan al cliente. Todos van en A4, preparados para la impresora:' },
        { lista: [
          'Orden de reparación (OR): se genera al firmar la recepción del coche. Lleva el dibujo del coche con los daños, las condiciones y las firmas.',
          'Presupuesto (PRE A-26xxxx): desde Materiales → presupuesto rápido, botón «🧾 Presupuesto para el cliente».',
          'Presupuestos hechos en GemiCar: salen solos en la ficha de la OT («Presupuesto 26xxxx (GemiCar)») con el diseño nuevo, con las mismas líneas e importes que GemiCar. Se pueden ver, imprimir y enviar por WhatsApp.',
          'Hoja de entrega: al entregar el coche.',
          'Albarán: cuando el albarán ya está creado en GemiCar, en la ficha del coche → «🧾 Albarán en GemiCar» → «👁 PDF».'
        ] },
        { p: 'La factura se sigue haciendo e imprimiendo en GemiCar.' }
      ] },
      { t: 'Imprimir', b: [
        { p: 'Todos los documentos de una OT están en su ficha: Panel (y Fotos y docs) → «🖨️ Documentos para imprimir». Salen la OR, los presupuestos, el albarán, la hoja de entrega, el informe, el libro de mantenimiento y el contrato del coche de cortesía, cada uno con «👁 Ver» y «🖨️ Imprimir», y la fecha de la última vez que se imprimió.' },
        { p: 'El albarán que sale es el que hay ahora en GemiCar, leído al momento: si en GemiCar se borra o se cambia el albarán que pasó la app y se hace otro, se imprime el nuevo con el diseño del taller y con los importes de GemiCar. El anterior queda guardado en el Archivo, pero ya no sale en la OT.' },
        { p: 'Además, cada vez que se genera un documento (al firmar la recepción, al hacer la entrega, en el presupuesto rápido, en el informe o en el libro de mantenimiento) sale ahí mismo su botón «🖨️ Imprimir».' },
        { pasos: ['Pulsa «🖨️ Imprimir» junto al documento.', 'En el ordenador se abre el cuadro de imprimir: elige la impresora, tamaño A4 y escala 100 % (o «Tamaño real»).', 'En el iPhone o el iPad se abre el documento dentro de la app: pulsa «🖨️ Imprimir» arriba a la derecha y, en el menú que sale, elige «Imprimir». Para salir, «✕ Cerrar» (arriba a la izquierda) o el gesto de volver.'] },
        { p: 'Con «👁 Ver» se abre el PDF para mirarlo, descargarlo o mandarlo.' }
      ] },
      { t: 'Enviar al cliente por WhatsApp', b: [
        { p: 'Ficha de la OT → «📤 Enviar OR / PRE / ALB / FACT» (o «📤 Enviar al cliente por WhatsApp» debajo de los documentos para imprimir). Salen los documentos de la OT de la app (OR, presupuestos, albaranes, facturas, hoja de entrega), siempre con su última versión. Los PDF antiguos de GemiCar, con «Ver la carpeta del cliente en OneDrive».' },
        { p: '📁 Carpetas en OneDrive: al crear una cita o una OT en la app, igual que con GemiCar, se crean solas la carpeta del cliente (<año>/CLIENTES/<código>_<NOMBRE>) y la de la matrícula (BBDD VEHICULOS), en la siguiente vuelta del reloj de n8n (L-V de 7 a 17, cada 10 min). Los clientes dados de alta en la app tienen código 900001, 900002… Ajustes → 14 → Integraciones → «📁 Repasar carpetas y documentos de las OT de la app» saca con el diseño de la app los PRE y ALB que falten de los últimos 60 días y los copia en la carpeta del cliente.' },
        { p: '☁️ Copia en OneDrive: todo documento que hace la app (OR, presupuesto, ampliación, aceptación, albarán, hoja de entrega y factura) se guarda solo en la carpeta del cliente (01_TALLERES REYMAN/<año>/CLIENTES/<código>_<NOMBRE>; si no existe, se crea), sin tener que abrirlo: el albarán y el presupuesto, al guardarlos (el presupuesto en cuanto tiene fecha prevista de entrega); la factura, al registrarla. Si lo cambias, se sustituye el mismo archivo (no salen copias repetidas; OneDrive guarda las versiones anteriores). Así los ven el asistente de WhatsApp y Mi taller.' },
        { p: '✅ Presupuesto de la app para que lo acepte: si está pendiente de respuesta, su botón es «📤 Enviar para aceptar» y el WhatsApp lleva un enlace (vale 12 días hábiles) donde el cliente acepta todo, solo algunos trabajos o nada. Su respuesta queda en el presupuesto con fecha, hora, IP y navegador. Si lo vuelves a enviar, el enlace anterior deja de valer; si lo marcas tú como aceptado o rechazado en la app, también.' },
        { p: 'Cuando el cliente acepta (desde el enlace o marcado en la app), sin hacer nada más: la mano de obra aceptada pasa a Trabajos para fichar; te llega un aviso con lo aceptado y lo no aceptado (lo no aceptado queda como trabajo aplazado y no va al albarán); si falta material por pedir (ni pedido, ni recibido para la OT, ni en stock) sale el aviso «🔩 Pedir material», que sube a urgente si a las 2 h sigue sin hacer; si el coche está en el taller, el aviso propone uno o dos huecos de la carga de los mecánicos («🗓️ Bryhan · jue 26/11») y al tocarlo queda planificado; y si la OT sigue en una situación de presupuesto, propone pasarla a esperando pieza o a reparación («🔀 Pasar a…»). Nada se asigna ni se cambia solo: lo confirma oficina con un toque.' },
        { p: 'Si a las 48 h el cliente no ha respondido, el aviso automático «Presupuesto de la app sin respuesta (48 h)» le recuerda el presupuesto con el mismo enlace (una vez) y te avisa (Ajustes → Avisos automáticos; empieza en simulación). Dos días antes de caducar sin respuesta, te llega un aviso para llamarle.' },
        { p: 'Si el cliente no marcó en la recepción que acepta documentos en formato electrónico, la app te avisa antes de enviarlo. El envío queda apuntado en el archivo del documento y en las notas de la OT, y el PDF se guarda también en la carpeta del cliente en OneDrive.' }
      ] },
      { t: 'Recibir los documentos en digital', b: [
        { p: 'En la recepción hay una casilla: «Acepta recibir presupuesto y factura en formato electrónico». Márcala solo si el cliente lo acepta. Se guarda con el móvil o correo de «Avisarle por», la fecha y quién la marcó, en la recepción y en la ficha del cliente. Sin esa aceptación, los documentos se le dan en papel.' }
      ] },
      { t: 'Archivo (menú «🗄️ Archivo»)', b: [
        { p: 'Cada documento que sale queda guardado tal cual se entregó, en PDF de archivo, con su huella digital (SHA-256). No se puede cambiar ni borrar. Si se corrige algo, sale una versión nueva y la anterior se queda guardada como «sustituida».' },
        { lista: [
          'Busca por número, OT, matrícula o cliente, y filtra por tipo.',
          'Toca un documento para verlo, imprimirlo y ver su registro: cuándo se emitió, quién lo vio, imprimió o envió.',
          '«📤 Anotar envío» o «📄 Entregado en papel»: apunta lo que hiciste fuera de la app (por ejemplo, si lo mandaste por WhatsApp desde el móvil).',
          '«🔎 Comprobar»: confirma que el archivo no ha cambiado desde que se emitió.'
        ] },
        { p: 'Cada noche la app copia los documentos nuevos en OneDrive (01_TALLERES REYMAN/ARCHIVO DOCUMENTOS APP/año/mes) y comprueba todo el archivo. Si algo no cuadra, llega un aviso urgente a administración.' },
        { p: 'Se conservan 6 años. Después se bloquean (solo los ve administración) y, pasado el plazo de bloqueo, se borra el archivo y queda la anotación.' }
      ] },
      { t: 'Ajustes (administración)', b: [
        { p: 'En presupuestos, albaranes, facturas y la orden de reparación, los datos del taller (dirección, teléfono, correo, web y registros) van debajo del logo y los textos legales siempre abajo del todo de la última página. La web sale si está puesta en Ajustes → Empresa.' },
        { p: 'Ajustes → «🖨️ Documentos al cliente»: color de la marca, prefijo del presupuesto, textos legales (protección de datos, garantía, Registro Mercantil), validez del presupuesto, tasas (residuos, neumáticos, gases fluorados) y años de conservación.' },
        { p: 'Ajustes → Imágenes → «Logo con datos de contacto»: la cabecera de los documentos.' },
        { p: 'En el Archivo, «🔎 Comprobar todo el archivo» revisa la huella de todos los documentos y la cadena del registro.' },
        { p: 'En Datos → «Archivo de documentos al cliente» está el listado completo para Excel.' }
      ] }
    ]
  },
  {
    id: 'puesto-firma', v: 'oa', icono: '✍️', t: 'Firmar en otro dispositivo: Wacom, móvil, iPad o tablet',
    secciones: [
      { t: '📲 Mandar la firma a un móvil, iPad o tablet', b: [
        { p: 'Desde el 03/12/2026, la forma más rápida: en el recuadro de firma pulsa «📲 Firmar en…» → «📱 Cualquier móvil». Sale un QR: el cliente (o cualquiera del taller) lo escanea con la cámara del móvil, firma con el dedo y pulsa «Firmar». La firma aparece sola en el recuadro y guardas como siempre. También puedes mandarle el enlace por WhatsApp o copiarlo. No hace falta dar de alta el móvil ni entrar en la app; el enlace solo vale para esa firma y caduca a los 10 minutos.' },
        { p: 'Desde el 01/12/2026 cualquier móvil, iPad o tablet puede ser puesto de firma: el cliente firma con el dedo en su pantalla. Sirve para todos los documentos con recuadro de firma: recepción del coche, aceptación del presupuesto, entrega, coche de cortesía y su devolución.' },
        { pasos: [
          'En el dispositivo donde va a firmar el cliente (por ejemplo el iPad de recepción): entra en la app con un usuario de oficina o administración → «✍️ Puesto de firma» → escribe su nombre → «📱 Usar este dispositivo para firmar». Solo se hace una vez.',
          'Deja la app abierta en ese dispositivo, en cualquier pantalla.',
          'Desde tu PC o tu móvil, en el recuadro de firma del documento pulsa «📲 Firmar en…» y elige el dispositivo (sale 🟢 si está listo). Si solo hay uno, el botón lleva su nombre.',
          'En el dispositivo sale el documento a pantalla completa: el cliente firma con el dedo y pulsa «Aceptar». La firma aparece sola en tu recuadro.'
        ] },
        { lista: [
          'Si el dispositivo tiene la app cerrada o la pantalla bloqueada, la firma espera hasta 10 minutos a que lo abras.',
          'En iPad o iPhone conviene poner Ajustes → Pantalla y brillo → Bloqueo automático → Nunca mientras se use para firmar, y añadir la app a la pantalla de inicio.',
          'Para dejar de usarlo: en ese dispositivo, «✍️ Puesto de firma» → «Dejar de usar este dispositivo para firmar».'
        ] }
      ] },
      { t: 'Qué es', b: [
        { p: 'La Wacom de OFICINA 3 (STU-430) sirve para que el cliente firme los documentos de la app, igual que en GemiCar. La firma se puede pedir desde cualquier dispositivo: el ordenador de recepción, la tablet o el móvil.' },
        { p: 'Funciona con dos partes: el «✍️ Puesto de firma», una pantalla de la app que se deja abierta en OFICINA 3, y el botón «🖊️ Wacom» que sale junto al recuadro de firma del cliente.' }
      ] },
      { t: 'Pedir la firma del cliente', b: [
        { p: 'El botón «🖊️ Wacom» sale junto al recuadro de firma en la recepción del coche, al marcar un presupuesto como aceptado, en la entrega y en el préstamo y la devolución del coche de cortesía.' },
        { pasos: [
          'Rellena la hoja como siempre y escribe el nombre de quien firma.',
          'Pulsa «🖊️ Wacom». Sale «Esperando a que el puesto recoja la firma…».',
          'El cliente lee el documento en la pantalla de OFICINA 3, firma en la Wacom y pulsa «Aceptar» en la propia Wacom.',
          'La firma aparece sola en el recuadro de tu pantalla. Revisa la hoja y guárdala como siempre.'
        ] },
        { lista: [
          'Si el cliente pulsa «Cancelar» en la Wacom, te sale el aviso y puedes «Volver a pedirla».',
          '«Anular» la retira de la cola. Si nadie la firma en 10 minutos, caduca.',
          'Si GemiCar está usando la Wacom en ese momento, el puesto lo intenta de nuevo hasta 3 veces.',
          'Si la Wacom no está disponible, puedes seguir firmando con el dedo en el recuadro, como siempre.'
        ] }
      ] },
      { t: 'El puesto de firma (OFICINA 3)', b: [
        { pasos: [
          'En OFICINA 3 abre la app en Chrome con un usuario de oficina y entra en «✍️ Puesto de firma» (en «☰ Más» si no sale abajo).',
          'La primera vez Chrome puede preguntar si la web puede acceder a dispositivos de la red local: pulsa «Permitir».',
          'Pulsa «✅ Usar este PC como puesto de firma» (solo una vez).',
          'Arriba tienen que salir en verde «Programa de la Wacom (STU SigCaptX)» y «Wacom». Con «🧪 Probar la Wacom» haces una firma de prueba que no se guarda.'
        ] },
        { p: 'Desde ese momento el puesto trabaja solo mientras haya abierta cualquier pestaña de la app en OFICINA 3: en cualquier pantalla, aunque cambien de pestaña, usen otros programas o minimicen Chrome. Cuando alguien firma, sale un aviso abajo a la izquierda con «Cancelar».' },
        { p: 'Para que no se pare nunca: en Chrome → Configuración → Rendimiento → «Mantener siempre activos estos sitios», añade app.talleresreyman.es; y en Configuración → Al iniciar, abre app.talleresreyman.es (así el puesto arranca solo al encender el PC).' },
        { p: 'Si hay varias pestañas de la app abiertas, solo una hace de puesto; si se cierra, otra toma el relevo sola. «Dejar de usar este PC como puesto» lo desactiva.' },
        { ojo: 'El puesto solo usa la Wacom mientras hay una firma en curso y la suelta al acabar. GemiCar la puede seguir usando, pero no las dos a la vez.' },
        { p: 'El nombre del puesto (OFICINA 3) se cambia con «Cambiar». Abajo salen las firmas de las últimas 24 horas y quién las pidió.' },
        { p: 'La imagen de la firma se guarda en su documento (OR, presupuesto, hoja de entrega, contrato de cortesía). La cola solo la guarda 7 días. No se guardan los datos del trazo (presión, velocidad).' }
      ] },
      { t: 'Si no funciona', b: [
        { faq: ['El puesto dice «Programa de la Wacom: No responde».', 'STU SigCaptX no está arrancado o no está instalado. Reinicia OFICINA 3. Si sigue igual, vuelve a instalar «STU SigCaptX» (.msi) como administrador.'] },
        { faq: ['El puesto dice «Wacom: No se encuentra».', 'Comprueba que el cable USB de la Wacom está enchufado a OFICINA 3. Cierra GemiCar si estaba pidiendo una firma.'] },
        { faq: ['No sale el botón «🖊️ Wacom».', 'Sale cuando el puesto se ha activado en OFICINA 3 y tu usuario puede pedir firmas (oficina y administración).'] },
        { faq: ['Pido la firma y se queda esperando.', 'En OFICINA 3 no hay ninguna pestaña de la app abierta (o se cerró la sesión). Abre la app allí, en cualquier pantalla.'] }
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
          'Tu propio registro: en Mi registro abre el día y pulsa «✏️ Corregir este día» (o elígete en Corregir, sale como «(yo)»). Queda anotado con motivo y firmado por ti; no hace falta conformidad aparte.',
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
    id: 'facturacion', v: 'oa', icono: '🧾', t: 'Facturación (VERI*FACTU) · en pruebas',
    secciones: [
      { t: 'Qué es y en qué punto está', b: [
        { p: 'Menú «Facturación». La app emite las facturas, les da número sin huecos, las envía a Hacienda por Verifacti (VERI*FACTU) en el momento y pone el QR tributario en el PDF. Una factura emitida no se puede cambiar ni borrar: solo rectificar o anular.' },
        { ojo: 'Desde el 01/12/2026 se factura en real en la app y GemiCar ya no factura. Numeración de 2026: las facturas normales siguen la de GemiCar (26/261095, 26/261096…) y las rectificativas la serie FR (FR/12…). Tickets (simplificadas) no se hacen. Las series 92 y 93 de GemiCar no se usan en la app.' }
      ] },
      { t: 'Hacer una factura', b: [
        { pasos: [
          'Desde la OT: ficha → seguimiento → «📄 Factura» → «Preparar la factura». O en Facturación → 📝 Borradores: busca la OT (puedes marcar varias del mismo cliente, para flotas) o «Factura en blanco».',
          'Revisa el cliente (NIF y nombre; tócalo arriba para desplegarlo), las líneas (resumidas: toca una para cambiarla; arriba 🔩 Material, 🔧 Mano de obra o del catálogo), el descuento general y las observaciones. Con NIF válido, factura completa; sin NIF, simplificada (hasta el límite de Ajustes).',
          '«🧾 Emitir la factura»: se le da número, se manda a Hacienda y queda «✅ Aceptada» (o «⏳ Enviada» hasta que Hacienda conteste, uno o dos minutos).',
          'En la factura: «📄 Ver PDF» o «🖨️ Imprimir», y apunta el cobro (tarjeta, efectivo, transferencia…).'
        ] },
        { p: 'Una OT se factura en un solo sitio: si ya tiene una factura de la app o un albarán en GemiCar, al emitir sale un aviso y hay que confirmarlo (para no cobrarla dos veces). Lo mismo al pasar a GemiCar el albarán de una OT ya facturada en la app.' },
        { p: 'Al facturar albaranes también avisa si la OT ya tiene una factura hecha directamente desde la OT (facturar otro albarán de la misma OT no avisa). Si dos personas facturan el mismo albarán a la vez, solo sale una factura: la otra ve «Alguno de los albaranes ya está facturado o anulado».' },
        { p: 'Facturas de GemiCar: cuando una OT se factura en GemiCar, aparece al momento en la ficha de la OT (paso «📄 Factura» del seguimiento y en «Imprimir»). Tócala para verla con el diseño del taller, con el mismo número, los mismos importes y el mismo QR que GemiCar, e imprímela o mándasela al cliente.' },
        { p: 'Declaración responsable: abajo del todo en Facturación, «📜 Declaración responsable». Es el certificado obligatorio del sistema de facturación (lo firma Talleres Reyman como productor de la app; el envío a Hacienda lo hace Verifacti, con su propia declaración). Cada versión del sistema tiene la suya; las anteriores quedan en el historial.' },
        { p: 'Libro de facturas emitidas: en 🧾 Facturas, abajo, elige el trimestre y «📥 Descargar (Excel)». Sale una fila por factura con la base y el IVA de cada tipo, el total y las anuladas marcadas: es lo que pide la gestoría para el 303.' }
      ] },
      { t: 'Si algo falla', b: [
        { lista: [
          '⚠️ No se pudo enviar: si Verifacti no responde, dale al cliente el «🧾 Justificante provisional» (no es una factura). La app reintenta sola (1, 5, 15, 60 minutos…) y la envía con «incidencia» cuando vuelve el servicio. A los 3 fallos llega un aviso.',
          '❌ Rechazada o 🟠 Aceptada con errores: llega un aviso. Administración pulsa «🩹 Subsanar» y corrige el nombre o el NIF del cliente.',
          '⚠️ No enviada con un error de datos (código 400): la factura no ha llegado a Hacienda y «Reintentar» no la arregla. Pulsa «🩹 Corregir y enviar», deja el nombre y el NIF como están y pon la fecha de operación buena (vacía = la de la factura). Se envía corregida y el PDF sale con esa fecha.',
          '✉️ Al cerrar la ficha de una factura aceptada, la app pregunta si se envía por correo al cliente (al correo de su ficha), con el PDF adjunto y desde el Gmail del taller. También puedes mandarla cuando quieras con «✉️ Enviar por correo» (y cambiar o añadir direcciones). Si el cliente no tiene correo en su ficha, te avisa.',
          '📤 Al enviar un documento al cliente (OR, presupuesto, albarán, hoja de entrega o factura) eliges arriba 💬 WhatsApp o ✉️ Correo, y luego el teléfono o el correo (los de su ficha, o escribes otro). Por correo sale desde el Gmail del taller con el PDF adjunto; los presupuestos pendientes llevan el enlace para aceptarlos. Por WhatsApp, la factura solo se manda cuando es real (producción).',
          '🎨 Iconos: en Más → Todos los apartados → «🎨 Iconos» cada uno elige cómo ve los iconos de la app: Duotono Reyman (de serie), Línea técnica, Señalética o los emojis de antes. Solo cambia en tu usuario y vale en todos tus dispositivos.',
          '📤 Lo mismo en fotos y vídeos, ampliación (avería oculta), avisos a mano, documentos de la carpeta de OneDrive y libro de mantenimiento: al enviar eliges WhatsApp o correo. El libro por WhatsApp va como enlace al PDF; las fotos por correo van con el enlace (y la foto adjunta). El enlace de firma en el móvil también se puede mandar por correo.',
          '⚙️ El asunto y el texto del correo se cambian en Facturación → Ajustes. Ahí también van el IBAN, el titular y el banco: si la forma de pago de la factura o la del cliente en su ficha es transferencia, el correo lleva los datos para pagar.',
          '📅 La «Fecha de operación» del borrador es el día en que se hizo el trabajo: nunca una fecha futura ni la de pago o vencimiento. Si es el mismo día de la factura, déjala en blanco.',
          '«🔁 Reintentar el envío» lo manda otra vez sin duplicar nada (cada envío lleva su clave).'
        ] }
      ] },
      { t: 'Rectificar y anular (administración)', b: [
        { lista: [
          '«↩️ Rectificar»: por diferencias (se abona lo que cambia, en negativo) o por sustitución (una factura nueva completa que sustituye a la otra). Sale un borrador rectificativo para revisar y emitir.',
          'Límites: entre todas las rectificativas por diferencias no se puede abonar más de lo facturado (si no, sale «Con esta rectificativa se abonaría más de lo facturado» con lo que queda), y una factura solo admite una rectificativa por sustitución. Las rectificativas anuladas no cuentan.',
          '«✖️ Anular»: con motivo; se comunica a Hacienda y la factura sale como ANULADA en el PDF.',
          'Los cobros mal apuntados se anulan con ✕ (queda registrado, no se borran).'
        ] }
      ] },
      { t: '⚙️ Ajustes y ✅ Preparación (administración)', b: [
        { lista: [
          'Ajustes: API key de pruebas y de producción de Verifacti y secreto del webhook (se guardan cifrados; solo se ven los 4 últimos caracteres), «🔌 Probar conexión», datos del emisor, series (F ordinaria, R rectificativa, T simplificada, una por año; en pruebas TEST-…), límite de la simplificada, quién puede pasar a producción y la declaración responsable.',
          'Preparación: la batería de pruebas (F1, varias OT, simplificada, rectificativas, anulación, subsanación de nombre o NIF, caída simulada, idempotencia, dos a la vez, webhook, XML, totales y QR) y la lista para producción. La mayoría se marcan solas al hacerlas; idempotencia y concurrencia con «▶ Probar»; las de a mano con «✔ Hecho».',
          '«🗑️ Vaciar pruebas» borra solo las facturas de pruebas.',
          '«🚀 Pasar a producción»: solo las personas autorizadas, con toda la lista en verde, escribiendo ACTIVAR FACTURACION REAL y el código de la app de verificación. No hay vuelta atrás.',
          'Ajustes → Series → «Seguir la numeración del programa anterior» (solo en producción y solo quien puede pasar a producción): eliges el tipo, la serie y el siguiente número. Solo se puede mientras ese tipo no tenga ninguna factura real en el año.'
        ] },
        { p: 'Copia propia: cada factura aceptada guarda su XML de Hacienda en el servidor y se copia a OneDrive (FACTURACION / VERIFACTU / año / mes). Con facturas reales, «Volver a una copia anterior» se bloquea si se perderían facturas.' }
      ] }
    ]
  },
  {
    id: 'catalogo', v: 'oa', icono: '🧰', t: 'Catálogo de trabajos',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'Menú «Catálogo» (solo oficina y administración). Es la lista de trabajos que vende el taller, con su tiempo, su precio y los materiales que llevan. Se define una vez y se usa en la cita, la OT, el presupuesto y el albarán. Los códigos MO001, MO002… ya no se escriben: los pone la familia del trabajo.' }
      ] },
      { t: 'Pestañas del catálogo', b: [
        { lista: [
          '🔧 Trabajos: busca por nombre o código y filtra por familia. «➕ Nuevo trabajo»: nombre (en mayúsculas), familia, tiempo previsto en horas, precio por horas o precio cerrado, descuento, especialidad y mecánico preferente. El código se pone solo (APP0001…).',
          'Materiales del trabajo: busca en el catálogo de materiales o escribe uno a mano. Al elegir el trabajo se añaden solos y se pueden quitar o cambiar.',
          'Precio: por defecto, el precio hora y el descuento de Ajustes → Presupuesto rápido (toda la mano de obra igual). Si una familia o un trabajo tienen precio o descuento propios, mandan esos. En la ficha del trabajo ves el precio que sale para cada tipo de cliente.',
          '🗂️ Familias: clasifican la mano de obra (MO001 Mecánica, MO003 Diagnosis, MO006 Revisión…). Cada familia lleva el código MO que se usa al pasar el albarán a GemiCar, los códigos de GemiCar que entran en ella y palabras para reconocer los trabajos por su descripción. «🔎 Poner familia a los trabajos sin familia» los clasifica por esas palabras.',
          '🏷️ Ofertas: precio o descuento para un trabajo o una familia entera, entre unas fechas y para unos tipos de cliente (ninguno marcado = todos). Si hay varias, se aplica la más barata.',
          '👥 Tipos de cliente: particular, empresa, flota, taller, renting, aseguradora… se pueden cambiar (uno por línea).',
          '🔩 Materiales: lleva a la pantalla de Materiales (el catálogo de piezas).'
        ] }
      ] },
      { t: '🧰 Añadir un trabajo desde cualquier sitio', b: [
        { p: 'El mismo buscador sale en todas partes: busca (frenos, distribución, 113…), filtra por familia o por 🏷️ Ofertas, mira el precio para el tipo de cliente y toca el trabajo. Puedes cambiar las horas. Si no está, «✏️ Trabajo libre» y, si quieres, «Guardar también en el catálogo».' },
        { lista: [
          'OT de la app (prueba): pestaña Trabajos → «🧰 Añadir trabajo». Eliges el mecánico: el trabajo queda en la OT para que fiche y entra en su carga (el día de la cita o hoy). Sus líneas de mano de obra y materiales quedan para el presupuesto y el albarán.',
          'OT de GemiCar: pestaña Trabajos → «🧰 Añadir trabajo al presupuesto». Se suma al presupuesto en borrador de la OT (o a uno nuevo); pulsa Guardar.',
          'Presupuesto: «🧰 Del catálogo». En la pestaña 🔩 Materiales del buscador eliges una pieza con su PVP, stock y última compra.',
          'Tiempo de mano de obra desde el fichaje: se pone el previsto y solo cambia si lo fichado es mayor. Si un trabajo ya está en el presupuesto y se ha fichado más, al pulsar el botón se le sube el tiempo. En los dos casos la app avisa de qué líneas suben y cuánto.',
          'Presupuesto: «⏱️ Trabajos de la OT». Salen los trabajos de la pestaña Trabajos con las horas previstas y las fichadas de verdad. Marca los que quieras y, si hace falta, cambia el texto que verá el cliente: entran como mano de obra con las horas fichadas (o las previstas si no hay; puedes cambiarlas) al precio hora. Al aceptarse el presupuesto no se repiten en Trabajos.',
          'Presupuesto: «📦 Piezas de la OT». Salen las piezas de los albaranes de proveedor puestos en esa OT (desde el aviso del albarán, Compras, foto o GemiCar). Marca las que quieras y pulsa «Añadir»: entran al PVP del albarán del proveedor (sin su descuento), igual que en GemiCar; si el albarán no trae precio, al PVP del catálogo. Las que ya están en el presupuesto salen desmarcadas.',
          'El albarán del proveedor se abre con «📄 Ver albarán» desde la pestaña Recambios de la OT, la pestaña Coste, el Expediente, la lista «📦 Piezas de la OT» y cada línea del presupuesto que viene de un albarán de esa OT. Para cambiar la OT de una línea del albarán, ve a Compras.',
          'Albarán para GemiCar: «🧰 Del catálogo». La mano de obra va con el código MO de su familia.',
          'Nueva cita o nueva OT: «🧰 Trabajo del catálogo», con su mecánico.'
        ] },
        { p: 'En el presupuesto, el albarán y la factura las líneas se ven resumidas, como en GemiCar: referencia, descripción, cantidad × precio, descuento e importe. Toca una línea para abrirla y cambiarla (o quitarla con 🗑️). Arriba de las líneas están los botones para añadir: 🔩 Material (azul) y 🔧 Mano de obra (naranja), y después Trabajos de la OT, Piezas de la OT, Del catálogo, Diagnosis y Línea libre. Los datos del cliente y del coche van plegados arriba: tócalos para verlos o cambiarlos.' },
        { p: 'En las líneas de pieza, 🔍 abre la ficha de la pieza (precios, stock, compras y proveedores). «⚠️ Por debajo del coste» o «⚠️ Sin stock» avisan antes de guardar.' },
        { p: 'Al pasar un albarán a GemiCar, la mano de obra lleva el código MO de su familia. Si una línea no viene del catálogo, se reconoce por la descripción (DIAGNOSIS → MO003…); si no se reconoce, va con el código general.' }
      ] },
      { t: '👥 Tipo de cliente en la ficha', b: [
        { p: 'Ficha de la OT → pestaña Cliente → «Tipo de cliente»: particular, empresa, flota… Decide las ofertas y el precio que sale al añadir trabajos. Si no se pone, cuenta como particular (o empresa si el cliente es una empresa).' }
      ] },
      { t: '📊 Mano de obra por familia', b: [
        { p: 'Economía → «M.O. por familia»: lo vendido en mano de obra, horas, € por hora y descuento medio de cada familia, mes a mes. Las líneas antiguas de GemiCar con el código genérico (MO00, MC…) se reparten por la descripción. Abajo salen las descripciones que no entran en ninguna familia: añade sus palabras en Catálogo → Familias.' }
      ] }
    ]
  },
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
      { t: '🕗 La cabecera', b: [
        { p: 'Arriba, junto al nombre del taller, sale la hora y los fichajes en marcha. El mecánico ve el suyo (matrícula y tiempo). Quien ve los fichajes de todos ve a cada mecánico: en verde el que está trabajando, con la matrícula y cuánto lleva; en gris el que no tiene trabajo fichado. Al tocarlo se abre la OT de ese coche. En el móvil sale en una segunda línea; desliza para ver todos.' }
      ] },
      { t: '🔒 Intentos de entrar desde fuera', b: [
        { p: 'Además del bloqueo de cada usuario, la app vigila la conexión desde la que se prueba el PIN. Desde una conexión que nunca ha entrado bien, 6 fallos en una hora la bloquean una hora («Demasiados intentos desde esta conexión»). Desde la wifi del taller o el móvil de alguien que ya entró, hace falta muchos más fallos (30 en 15 minutos), para no bloquear a todo el taller por unos errores.' },
        { p: 'Si se bloquea una conexión desconocida, llega un aviso urgente «🔒 Intentos de entrar con PIN equivocado desde fuera» en Sistema. Si no ha sido nadie del taller, pide a todos que cambien un PIN fácil (1234, 0000, su año…).' }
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
    id: 'ajustes_inicio', v: 'a', icono: '⚙️', t: 'Ajustes: página principal',
    secciones: [
      { t: 'Todos los ajustes en un sitio', b: [
        { p: 'Ajustes → 🏠 Inicio reúne todos los ajustes en 14 grupos numerados, en el orden del día a día: 1 Empresa y documentos · 2 Usuarios y seguridad · 3 Citas, OT y recepción · 4 Taller y órdenes de trabajo · 5 Planificación y tiempos · 6 Personal y jornada · 7 Clientes y vehículos · 8 Coche de sustitución · 9 Comunicación con clientes · 10 Presupuestos y facturación · 11 Compras, proveedores y almacén · 12 Indicadores y economía · 13 IA y costes · 14 Sistema e integraciones. Arriba hay un índice: tocando un grupo se salta a él. También puedes escribir en «Buscar un ajuste…' },
        { p: 'Cada tarjeta abre su ajuste: algunos están aquí mismo (datos de la empresa, logo y sello, orden de reparación, informe de la OT) y otros te llevan a la pantalla donde viven (por ejemplo, la carga de trabajo en Planificación o los horarios en Jornada). Siguen en gris con «Próximamente» solo la consulta de matrículas (necesita un servicio de pago), series y numeración, facturación y VeriFactu, y contabilidad: la facturación sigue en GemiCar hasta el paso a producción. Integraciones (Sistema) enseña qué ha llegado de GemiCar y n8n y cuándo, y si hay cambios de situación o albaranes esperando a OFICINA2. Clientes por revisar y Marcas y modelos están en Datos.' },
        { p: 'Cada uno ve solo los ajustes que le permiten sus permisos. Todos los cambios quedan en el Historial.' }
      ] },
      { t: '🆕 OT y citas creadas en la app', b: [
        { p: 'Ajustes → Taller → «OT y citas creadas en la app»: encendido, las OT y citas nuevas que se crean en la app son reales (sin la marca PRUEBA). No existen en GemiCar: su albarán se pasa a GemiCar como siempre y allí entra sin OT enlazada, con su cliente y su coche, y se factura con el botón de GemiCar. Las que se crearon antes como prueba siguen siéndolo y su albarán no pasa a GemiCar.' }
      ] },
      { t: '🤖 Avisos automáticos (gestor de avisos)', b: [
        { p: 'Ajustes → Comunicación → Avisos automáticos reúne lo que se manda al cliente y al equipo según la fase de la OT: cita confirmada, recordatorio de la cita, en reparación, presupuesto enviado y sin respuesta, revisar presupuesto, terminado, reseña… Sirve igual para las OT de GemiCar y las de la app.' },
        { p: '✋ Los avisos que esperan tu visto bueno (revisión, encuesta): al pulsar «✅ Enviar» eliges a qué teléfono, como al enviar un presupuesto.' },
        { p: '📅 Citas (24/11/2026): al crear una cita en la app con día y hora, al cliente le llega al momento el WhatsApp de la cita (regla «Cita confirmada», en horario de envío: L-V 8-16). 48 horas antes de la cita le llega el recordatorio (regla «Recordatorio de la cita (48 h antes)», de 8 a 21 h, también para las citas de GemiCar); no se manda si la cita se dio con menos de 48 h, si ya está reconfirmada (verde) o si faltan menos de 6 h. Mientras siga GemiCar, la confirmación de sus citas la sigue mandando n8n como hasta ahora. Las dos reglas tienen que estar en «Real».' },
        { p: 'Cada regla dice cuándo salta (entra en una fase, lleva un tiempo en ella, antes de la cita o al entregar el coche), a quién no se manda (clientes excluidos, sin móvil, quien pidió no recibir avisos, fuera de horario) y qué se manda (plantilla de WhatsApp, documento o aviso interno).' },
        { p: 'Modos de cada regla: 🧪 Simulación (apunta lo que habría enviado, sin mandar nada), 📱 Prueba (solo manda si la OT es de un cliente con el móvil de prueba, el de José; el resto se simula) y ✅ Real (manda a los clientes). Una regla solo se puede poner en real cuando ya ha llegado bien al menos un mensaje de prueba. Solo cuenta lo que pasa desde que la regla se puso en ese modo.' },
        { p: '«📱 Probar a mi móvil» manda ya el mensaje de la regla con los datos de una OT tuya (cliente con tu móvil), sin esperar a que salte: sirve para ver cómo queda cada plantilla, con su OR, presupuesto o albarán de la app.' },
        { p: 'Pulsa «Ver» en cada regla para ver lo enviado, lo simulado y lo omitido (sin móvil, cliente excluido, ya avisado…). Los mensajes los entrega n8n («App Reyman · enviar mensaje») y quedan en la conversación de WhatsApp del cliente.' },
        { p: 'Recordatorio de ITV: 21-30 días antes de la ITV (la app la calcula con la última ITV y la matriculación del coche), de lunes a viernes de 10 a 14 h, como mucho 25 al día y uno por móvil. No se manda si el coche está en el taller o tiene cita.' },
        { p: 'Recordatorio de revisión: cuando el libro de mantenimiento dice que la revisión vence en 21 días o ya ha vencido. Nunca sale solo: en «Ver» aparece «✋ espera tu visto bueno» con «✅ Enviar» y «✖ No».' },
        { p: 'Llega el recambio: cuando entra un albarán de proveedor con piezas de una OT que está esperando pieza, aviso al equipo en Avisos.' },
        { p: 'Encuesta de satisfacción: entre 7 y 14 días después de entregar el coche, una por móvil cada 90 días. Sale solo con tu visto bueno (✅ Enviar / ✖ No en «Ver»). El enlace de la encuesta lo crea la app.' },
        { p: 'Llamada perdida: n8n lee el correo de QuickTalk y pregunta a la app. Si el cliente escribió por WhatsApp en las últimas 24 h, el asistente le contesta gratis con el estado de su coche; si no, sale la plantilla. Una cada 12 h por teléfono; nunca a fijos, contactos especiales ni con la IA en pausa. Cada llamada deja un aviso en Avisos. Empieza en real porque ya se hacía así.' },
        { p: 'El reenvío de la OR ya no hace falta (el aviso de reparación espera a la recepción firmada y lleva la OR).' }
      ] },
      { t: 'Fases, recepción, recordatorios y catálogo', b: [
        { p: 'Fases de la OT: cada situación de GemiCar se empareja con una fase (línea «CÓDIGO | FASE», con el número del principio de la situación: 05, 051, 141…) y cada fase puede tener un tiempo máximo («FASE | horas»). En la ficha de la OT, junto a la situación, sale la fase, cuánto lleva en ella y ⚠️ si pasa del máximo. La tabla de por defecto es una propuesta: revísala.' },
        { p: 'Recepción (03/12/2026): arriba sale «Entrada del coche» con la fecha y hora de ahora; si el coche entró antes, cámbiala y pasa a la OT. Si pones coche de sustitución, la OT lo enseña en «Coche de cortesía» y el botón «📄 Hacer el contrato de cesión» abre el préstamo con ese coche ya elegido (pide el permiso de conducir y la firma). Hecho el préstamo, el botón abre el contrato.' },
        { p: 'Recepción del coche: los botones de zonas del estado del coche, cuántas fotos hacen falta antes de firmar (0 = ninguna), y qué sale marcado por defecto en «Presupuesto» y en «Avisarle por». La casilla de documentos electrónicos nunca se marca sola: la acepta el cliente.' },
        { p: 'Recordatorios y canales: si se manda recordatorio de la cita, cuántos días antes, a qué hora, por WhatsApp o correo, y por qué canales se aceptan peticiones de cita. De momento solo se guardan: el envío lo hará un flujo de n8n que todavía no está hecho.' },
        { p: 'Catálogo de trabajos: la tarjeta abre la pantalla Catálogo, donde están los trabajos, sus tiempos, precios y paquetes.' }
      ] },
      { t: 'Datos de la empresa, logo y sello', b: [
        { p: 'Datos de la empresa: nombre comercial, razón social, CIF, dirección, teléfono, correo, web y registros. Salen en la cabecera y el pie de todos los documentos (orden de reparación, libro de mantenimiento, informes de la OT y de inspección) y en la firma de los correos.' },
        { p: 'Logo y sello del taller: pulsa «📷 Cambiar» y elige la imagen (mejor PNG con el fondo transparente). El sello va en el recuadro del taller de la orden de reparación; si no hay sello, quien recibe el coche firma a mano en la tablet.' },
        { p: 'Orden de reparación: puedes cambiar, quitar o añadir condiciones generales, o volver a los textos por defecto. Revísalas con la gestoría o un abogado antes de cambiarlas: hay mínimos legales.' }
      ] },
      { t: '🔔 Notificaciones del iPhone (app «Reyman»)', b: [
        { p: 'Para que los avisos lleguen a la app «Reyman» instalada en iPhone y iPad hace falta una clave de Apple (APNs). Es gratis y se hace una sola vez, desde el taller principal (vale para todos los talleres).' },
        { pasos: ['En la web de desarrolladores de Apple: Certificates, Identifiers & Profiles → Keys → +.', 'Pon un nombre (por ejemplo «App Reyman avisos»), marca «Apple Push Notifications service (APNs)» y pulsa Continue y Register.', 'Descarga el archivo .p8 (solo se puede descargar una vez) y apunta el Key ID. El Team ID está arriba a la derecha.', 'En la App Reyman: Ajustes → Sistema → «Notificaciones del iPhone»: Key ID, Team ID y el archivo .p8. Guardar.', '«Enviarme una notificación de prueba» comprueba que llega.'] },
        { p: 'El archivo no se vuelve a enseñar. Guárdalo en un sitio seguro por si hiciera falta volver a subirlo.' }
      ] }
    ]
  },
  {
    id: 'apagado-gemicar', v: 'a', icono: '🔌', t: 'Apagar GemiCar (último día)',
    secciones: [
      { t: 'Orden del último día', b: [
        { pasos: [
          'En GemiCar: que nadie toque nada más (la última factura ya hecha).',
          'En OFICINA2, en la carpeta de los scripts: .\\cierre_gemicar.ps1 (tarda de 20 a 60 minutos). Hace el volcado completo, trae todas las facturas de venta y deja una copia de seguridad en C:\\GemiCar_Cierre: guárdala también en OneDrive y en un USB.',
          'En la app: ⚙️ Ajustes → 🔌 GemiCar → «🔄 Comprobar otra vez» hasta que todo salga en verde.',
          'Pulsa «🔌 Apagar GemiCar» y escribe APAGAR. No tiene vuelta atrás.',
          'En OFICINA2: .\\cierre_gemicar.ps1 -DesactivarTareas.'
        ] },
        { lista: [
          'Las OT abiertas de GemiCar pasan a ser OT de la app con su mismo número (1-A-…), con sus notas, fichajes, fotos, recepción, citas y documentos.',
          'Las OT nuevas siguen la numeración de GemiCar (serie A).',
          'Desde ese momento la app no lee nada de GemiCar. Las OT cerradas y las facturas de GemiCar quedan para consultar (Datos → Histórico GemiCar y el historial de cada coche).',
          'En las OT que pasaron de GemiCar a la app se siguen viendo sus presupuestos, albaranes, recambios y facturas de GemiCar.',
          'Economía, Indicadores y la carpeta de la gestoría juntan lo de GemiCar (hasta el 30/11/2026) con lo de la app (albaranes, presupuestos, facturas, compras, cobros y pagos). Las horas vendidas salen de la mano de obra de los albaranes de la app.',
          'El asistente de WhatsApp, el área de clientes y los listados de n8n leen los clientes, coches, OT y presupuestos de la app. El libro de mantenimiento de GemiCar se queda como está.'
        ] }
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
          'Pulsa «Crear usuario». En su fila sale «🔑 Código de alta» (6 números, vale 7 días; 🔄 da otro): dáselo para que cree su PIN en su móvil. En la tablet del taller no hace falta. Al reiniciar un PIN sale un código nuevo.'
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
          'Debajo de la última versión se ve si ha pasado las pruebas automáticas: «✅ Ha pasado todas las pruebas» (puedes actualizar), «⏳ Pasando las pruebas» (espera unos 15 minutos) o un aviso en rojo si no las ha pasado (no actualices sin preguntar antes).',
          'Prueba de la copia de seguridad: el día 2 de cada mes, de madrugada, el servidor restaura la última copia en una base aparte para comprobar que sirve (la base buena no se toca). Aquí se ve el resultado; si falla, sale además un aviso del Vigilante.',
          '«⬆ Actualizar el servidor»: instala la última versión. La app se para 1 o 2 minutos.',
          'Antes de instalar, el servidor guarda una copia de la base de datos (se guardan las 10 últimas). Si la copia falla, no actualiza nada y lo verás como error.',
          '«⏪ Volver a una copia anterior» (solo en el taller principal): elige una copia de la lista y pulsa «Restaurar». Vuelve la base de datos y la versión de la app a como estaban en ese momento. La app se para 2 o 3 minutos.',
          '«🔍 Comprobar ahora»: mira si hay versión nueva sin esperar.',
          '«🔄 Forzar recarga en todos»: hace que todos los móviles y ordenadores recarguen la app en menos de un minuto.'
        ] },
        { ojo: 'Al volver a una copia se pierde todo lo que se hizo en la app después de esa copia (fichajes, notas, avisos, fotos subidas…), en todos los talleres. Antes de restaurar se guarda otra copia de cómo estaba todo («↩️ Cómo estaba justo antes de restaurar»): si te equivocas, restaura esa y lo deshaces. Después saldrá «Hay versión nueva»: si actualizas, vuelve la última versión de la app pero con los datos de la copia.' }
      ] }
    ]
  },
  {
    id: 'vigilante', v: 'a', icono: '🛡️', t: 'Vigilante IA',
    secciones: [
      { t: 'Qué vigila', b: [
        { lista: [
          'Salud del sistema: flujos de n8n que fallan o han dejado de ejecutarse, n8n sin informar, más de 36 horas sin copia de seguridad guardada en OneDrive, datos de GemiCar que no llegan, avisos urgentes sin atender y avisos acumulados.',
          'OT atascadas: esperando recambio, parados, sin presupuesto, acabados sin avisar o sin recoger, en reparación sin mecánico o con la entrega pasada.',
          '«En reparación sin mecánico» (OT en 05 sin mecánico asignado) trae un botón por mecánico: al pulsar uno se le asigna la OT, le llega el aviso y el aviso queda hecho.',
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
    id: 'puntualidad', v: 'oa', icono: '🕘', t: 'Puntualidad',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'En «📅 Jornada → Puntualidad» se ve si cada trabajador ficha su jornada y entra y sale a su hora según su turno (Jornada → Horarios). Solo cuentan los días ya terminados.' },
        { lista: ['% a su hora: días fichados sin retraso, sin salir antes, sin olvidar la salida y sin pausas largas.', 'Sin fichar: días con turno sin ningún fichaje (las ausencias apuntadas en Indicadores no cuentan).', 'Tarde: entrada más tarde de su hora + la cortesía. Se ve la media de minutos y en qué días de la semana y en qué turno pasa.', 'Salió antes, sin salida, pausas largas, salió muy tarde (posibles horas extra sin avisar) y días corregidos por oficina.', 'Toca el nombre o «Ver los días» para ver cada día concreto.'] }
      ] },
      { t: 'Lectura de la IA', b: [
        { p: '«Analizar este periodo con IA» pide a la IA un resumen con cómo va cada uno, los patrones (días, turnos, olvidos, comparación con el periodo anterior) y qué haría. Cuesta menos de un céntimo con Haiku y va dentro de los topes del Vigilante IA. Si se activa el informe automático, llega a Avisos los lunes (semana anterior) o el día 1 (mes anterior) hacia las 8:40.' }
      ] },
      { t: 'Ajustes (⚙️, administración)', b: [
        { lista: ['Cortesía en la entrada y en la salida, salida muy tarde, pausa máxima y cuántos retrasos destacan a alguien.', 'Aviso a oficina si alguien no ha fichado la entrada X minutos después de su hora (no avisa si tiene una ausencia apuntada).', 'A quién se analiza (si no marcas a nadie, a todos los que tienen turno).', 'IA: activarla, modelo, informe automático e indicaciones propias (por ejemplo, permisos especiales).'] }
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
          'Recordatorios (Ajustes → Personal y jornada → Recordatorios de fichar): entrada, salida, pausa larga y «no estás fichando ningún trabajo», cada uno con sus minutos; el de trabajo se repite cada X minutos y como mucho X veces al día. Van al móvil de cada trabajador según su horario; administración no los recibe.',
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
          'GemiCar está apagado desde el 01/12/2026: todo sale de la app. n8n coge de la app los listados (OT, clientes, coches, presupuestos) que antes mandaba OFICINA2.',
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
          ['No me sale un coche que me han pasado.', 'Desliza para recargar. Si sigue sin salir, comprueba con oficina que la OT tiene tu nombre como mecánico.'],
          ['No puedo empezar un trabajo.', 'La OT tiene que tener trabajos; si no, pide a oficina que los añada. Si la jornada está activada, tienes que haber fichado la entrada y no estar en pausa.'],
          ['Se me olvidó parar un trabajo.', 'A las 15:55 se para solo y oficina lo revisa. Avisa a oficina con la hora real para que lo corrija.'],
          ['No me llegan las notificaciones.', 'Comprueba que pulsaste «Activar» (o «Permitir» en la app «Reyman») y que el móvil no las tiene bloqueadas. En iPhone: o la app «Reyman» con su última versión de TestFlight, o la web instalada en la pantalla de inicio. Si tienes desconexión digital, fuera de horario no llegan.'],
          ['En el iPhone o el iPad abro un PDF y no puedo cerrarlo ni imprimir.', 'Desde la versión del 21/11/2026, en iPhone y iPad (la app «Reyman» o la web añadida a la pantalla de inicio) los documentos se abren en un visor dentro de la app: «✕ Cerrar» arriba a la izquierda (o el gesto de volver), «🖨️ Imprimir» y «Compartir» (guardar en Archivos, WhatsApp…). Si sigue saliendo el PDF a pantalla completa sin botones, cierra la app del todo y ábrela otra vez para que coja la versión nueva.'],
          ['Me he bloqueado con el PIN.', 'Espera 15 minutos o pide a administración que te reinicie el PIN.'],
          ['La app se ve rara o le falta algo.', 'Pulsa «Actualizar» si aparece el aviso de versión nueva, o cierra la app y vuelve a abrirla.']
        ] }
      ] },
      { t: 'Para oficina y administración', v: 'oa', b: [
        { faq: [
          ['Los indicadores salen con 0 horas vendidas.', 'Las horas vendidas salen de la mano de obra de los albaranes de la app (antes del 01/12/2026, de GemiCar). Si un mes sale a 0, es que no hay albaranes hechos en ese mes.'],
          ['La productividad de un mes antiguo no cuadra.', 'Si en ese mes no estaban los turnos en la app, pon la presencia del taller a mano en Indicadores → Facturación → datos del mes.'],
          ['Un aviso se repite o no sirve.', 'Si es del Vigilante, usa 🔕 o ⛔. Si es de otra automatización, coméntalo para ajustarla.']
        ] }
      ] }
    ]
  },
  {
    id: 'revisiones', v: 'moa', icono: '🔍', t: 'Revisiones (inspección de vehículos)',
    secciones: [
      { t: 'Qué es', b: [
        { p: 'Revisiones es una app aparte para la inspección visual de coches de Trend Cars y otros clientes flota. Se abre en app.talleresreyman.es/revisiones o desde la pestaña 🔍 Revisiones de la App Reyman, y se entra con el mismo PIN.' },
        { p: 'Está también como app instalable «Revisiones» para iPhone, iPad (por TestFlight, igual que la app «Reyman») y Android (APK). Se entra con el mismo usuario y PIN. Desde la app «Reyman», pestaña Revisiones, se abre la app «Revisiones» si está instalada; y desde Revisiones, el botón de arriba a la derecha vuelve a la app «Reyman».' }
      ] },
      { t: 'Hacer una inspección', b: [
        { pasos: [
          'Toca «＋ Nueva inspección». Arriba salen las OT abiertas en 081 TREND CARS / INFORME: toca la del coche. Si no tiene OT, escribe la matrícula o, si está sin matricular, el bastidor (17 caracteres).',
          'Elige completa (todos los puntos y prueba en carretera) o básica (lo esencial, en el taller).',
          'En «Puntos», marca cada punto: ✓ Bien, ! Vigilar, ✗ Reparar o N/A. En los que estén en ámbar o rojo escribe qué has visto y haz la foto con el 📷 del punto: sale con su nota en el informe.',
          'Neumáticos: pon el dibujo de las cuatro ruedas en mm; si no eliges el estado, la app lo propone (menos de 1,6 mm rojo, menos de 3 mm ámbar).',
          'Con «✓ Marcar como bien lo que falta» se completa la sección de golpe y pasa a la siguiente.',
          'En «Conclusión», elige el resultado (la app propone uno), escribe un resumen para el cliente y revisa las reparaciones recomendadas. Pulsa «✅ Terminar inspección».'
        ] },
        { lista: [
          'Todo se guarda solo mientras escribes.',
          'El cronómetro arranca al crear la inspección y se para al terminarla; con ❚❚ se pausa si te interrumpen. Sirve para saber cuánto cuesta de verdad cada inspección.',
          'Los puntos con la etiqueta SEG son de seguridad: en rojo, la reparación sale como «Antes de vender».'
        ] }
      ] },
      { t: 'Enviar el informe al cliente', v: 'oa', b: [
        { p: 'Al terminar una inspección llega un aviso «Informe de inspección listo para enviar». Ábrela, revisa el PDF y envíalo por correo (sale del Gmail del taller con el PDF adjunto), por WhatsApp (se abre WhatsApp con el texto y el enlace) o copia el enlace.' },
        { lista: [
          'Cada cliente tiene un portal web con todos sus informes enviados (Revisiones → ⚙️ Clientes → «Copiar enlace del portal»). Si el enlace se filtra, «Enlace nuevo» anula el anterior.',
          'Plazo: si a una inspección le quedan 12 h para las 48 h comprometidas y no se ha enviado, llega un aviso urgente. Si lo marcas «✓ Hecho» no vuelve a avisar de esa inspección; si no se va a enviar, bórrala y el aviso se cierra solo.',
          'Horas e importe de las reparaciones son opcionales: si se rellenan, salen como presupuesto orientativo sin IVA.',
          'Una inspección enviada solo la puede reabrir oficina o administración.'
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
