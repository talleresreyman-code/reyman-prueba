// Ajustes → 🏠 Inicio: página principal con todos los ajustes del taller, ordenados por secciones.
// CATALOGO es la lista única de ajustes: cada módulo nuevo (compras, coche de sustitución, citas, facturación…)
// añade aquí su entrada. Cada entrada se abre de una de estas formas:
//   · vista: una pestaña de la propia pantalla Ajustes (usuarios, permisos, versión…)
//   · ir: la pantalla del módulo donde vive ese ajuste (#/plan/ajustes, #/jornada/horarios…)
//   · form: un formulario genérico de FORMULARIOS (se guarda en tenants.config.<clave>)
//   · imagenes: logo y sello del taller (tenant_archivos, ver server/empresa.js)
// Las entradas con estado 'proximamente' se ven en gris con lo que se podrá configurar cuando exista el módulo.
import { q } from '../../db.js';
import { requiere, auditar } from '../../auth.js';
import { tiene } from '../../permisos.js';
import { limpiarCacheTenants } from '../../tenants.js';
import { IMAGENES, archivo, dataUrl, guardarArchivo, borrarArchivo, empresa } from '../../empresa.js';
import { CLAUSULAS, RECEPCION_BASE } from '../taller/recepcion.js';
import { FASES_BASE } from '../taller/fases.js';
import { CITAS_BASE, CANALES_CITA } from '../citas/routes.js';
import { COMPRAS_BASE } from '../compras/routes.js';
import { REGISTROS_BASE, CLAUSULAS_CORTESIA } from '../registros/routes.js';
import { MATERIALES_BASE } from '../materiales/routes.js';
import { PRESUPUESTO_BASE } from '../materiales/presupuestos.js';
import { CALIDAD_BASE } from '../taller/calidad.js';
import { DOCUMENTOS_BASE } from '../archivo/molde.js';
import { RECORDATORIOS_BASE as RB } from '../jornada/routes.js';
import { config } from '../../config.js';
import { apnsConfig, validarP8, limpiarCacheApns } from '../../push-apns.js';
import { notificar } from '../../push.js';
import { one } from '../../db.js';

export const GRUPOS = [
  // Orden del recorrido de un coche y del día a día: empresa → usuarios → cita → taller → planificación → personal → clientes → comunicación → dinero → sistema
  ['empresa', '🏢', 'Empresa y documentos'],
  ['usuarios', '👥', 'Usuarios y seguridad'],
  ['citas', '📅', 'Citas, OT y recepción'],
  ['taller', '🔧', 'Taller y órdenes de trabajo'],
  ['plan', '🗓️', 'Planificación y tiempos'],
  ['personal', '🕘', 'Personal y jornada'],
  ['clientes', '🚗', 'Clientes y vehículos'],
  ['sustitucion', '🚙', 'Coche de sustitución'],
  ['comunicacion', '💬', 'Comunicación con clientes'],
  ['ventas', '🧾', 'Presupuestos y facturación'],
  ['compras', '📦', 'Compras, proveedores y almacén'],
  ['numeros', '📊', 'Indicadores y economía'],
  ['ia', '🤖', 'IA y costes'],
  ['sistema', '🖥️', 'Sistema e integraciones']
];

// estado: 'listo' | 'proximamente'
export const CATALOGO = [
  // Empresa y documentos
  { id: 'empresa', grupo: 'empresa', icono: '🏢', titulo: 'Datos de la empresa', desc: 'Razón social, CIF, dirección, teléfono, correo y registros. Salen en todos los documentos.', permiso: 'admin.taller', form: 'empresa' },
  { id: 'imagenes', grupo: 'empresa', icono: '🖼️', titulo: 'Logo y sello del taller', desc: 'El logo de los documentos y el sello con la firma del taller.', permiso: 'admin.taller', imagenes: true },
  { id: 'documentos', grupo: 'empresa', icono: '🖨️', titulo: 'Documentos al cliente', desc: 'Presupuesto, albarán, factura y OR: colores, textos legales, tasas medioambientales y plazos de conservación de la OR, el presupuesto, la entrega y el albarán.', permiso: 'admin.taller', form: 'documentos' },
  { id: 'orden_reparacion', grupo: 'empresa', icono: '📄', titulo: 'Orden de reparación', desc: 'Condiciones generales que firma el cliente en la recepción.', permiso: 'admin.taller', form: 'orden_reparacion' },
  // Usuarios y seguridad
  { id: 'usuarios', grupo: 'usuarios', icono: '👤', titulo: 'Usuarios', desc: 'Altas, rol, PIN, verificación en dos pasos y acuerdo de uso.', permiso: 'admin.usuarios', vista: 'usuarios' },
  { id: 'permisos', grupo: 'usuarios', icono: '🔑', titulo: 'Permisos de cada rol', desc: 'Qué puede ver y hacer administración, oficina y mecánico.', permiso: 'admin.usuarios', vista: 'roles' },
  { id: 'tablets', grupo: 'usuarios', icono: '📱', titulo: 'Tablets del taller', desc: 'Tablets autorizadas y cierre de sesión por inactividad.', permiso: 'admin.usuarios', vista: 'tablets' },
  { id: 'historial', grupo: 'usuarios', icono: '📜', titulo: 'Historial de cambios', desc: 'Quién ha hecho qué y cuándo.', permiso: 'admin.historial', vista: 'historial' },
  // Citas, OT y recepción (el coche llega)
  { id: 'ots_app', grupo: 'citas', icono: '🆕', titulo: 'OT y citas creadas en la app', desc: 'Si las OT y citas nuevas de la app son reales o de prueba. El albarán de las reales entra en GemiCar sin OT enlazada y se factura allí con su botón.', permiso: 'admin.taller', form: 'ots_app' },
  { id: 'citas', grupo: 'citas', icono: '📅', titulo: 'Agenda de citas', desc: 'Máximo de citas al día, franja de entrada, margen libre, coches de sustitución y motivos con sus horas.', permiso: 'admin.taller', form: 'citas' },
  { id: 'recordatorios', grupo: 'citas', icono: '🔔', titulo: 'Recordatorios y canales', desc: 'Recordatorio al cliente el día antes y citas pedidas por WhatsApp, web o Connect.', permiso: 'admin.taller', form: 'recordatorios_citas' },
  { id: 'recepcion', grupo: 'citas', icono: '🚗', titulo: 'Recepción del coche', desc: 'Zonas del estado del coche, fotos obligatorias y avisos por defecto.', permiso: 'admin.taller', form: 'recepcion_coche' },
  // Taller y órdenes de trabajo (el coche se repara)
  { id: 'fases', grupo: 'taller', icono: '🔀', titulo: 'Fases de la OT', desc: 'Fases del coche, equivalencia con las situaciones de GemiCar y tiempos máximos de cada fase.', permiso: 'admin.taller', form: 'fases' },
  { id: 'situacion_app', grupo: 'taller', icono: '🔁', titulo: 'Cambiar la situación desde la app', desc: 'Situaciones de GemiCar que oficina puede poner desde la app (reparación, cada mecánico, terminado). Las aplica OFICINA2.', permiso: 'admin.taller', form: 'situacion_app' },
  { id: 'trabajos', grupo: 'taller', icono: '🧰', titulo: 'Catálogo de trabajos', desc: 'Trabajos habituales con su tiempo y precio, y paquetes de mantenimiento.', permiso: 'catalogo.ver', ir: '#/catalogo' },
  { id: 'calidad', grupo: 'taller', icono: '✅', titulo: 'Control de calidad y entrega', desc: 'Lista de comprobación, trabajos sin prueba en carretera, lavado obligatorio (inspecciones 031 y 032).', permiso: 'admin.taller', form: 'calidad' },
  { id: 'informe_ot', grupo: 'taller', icono: '📝', titulo: 'Informe de la OT para el cliente', desc: 'Cuándo se prepara solo, modelo de IA e importes por defecto.', permiso: 'admin.taller', form: 'informe_ot' },
  { id: 'vigilante_umbrales', grupo: 'taller', icono: '🛡️', titulo: 'Avisos de coches parados', desc: 'Días esperando recambio, parado, sin presupuesto, sin avisar o sin recoger.', permiso: 'admin.vigilante', vista: 'vigilante' },
  { id: 'registros', grupo: 'taller', icono: '🗂️', titulo: 'Registros del taller', desc: 'Encender o apagar garantías, coches de cortesía, residuos y cargas de aire acondicionado; plazo de garantía, gestor de residuos y equipo de A/C.', permiso: 'admin.taller', form: 'registros' },
  // Planificación y tiempos
  { id: 'carga', grupo: 'plan', icono: '🗓️', titulo: 'Carga de trabajo', desc: 'Plazas del taller, horas por mecánico, tiempos de oficina y reparto.', permiso: 'plan.ver', ir: '#/plan/ajustes' },
  { id: 'sin_ot', grupo: 'plan', icono: '⏳', titulo: 'Tiempo sin OT', desc: 'Actividades que fichan los mecánicos fuera de una OT y su aviso.', permiso: 'tiempos.corregir', vista: 'np' },
  { id: 'vacaciones', grupo: 'plan', icono: '🏖️', titulo: 'Vacaciones, festivos y ausencias', desc: 'Ausencias y vacaciones en el calendario de Planificación. Los festivos llegan solos (tabla de festivos de n8n).', permiso: 'jornada.config', ir: '#/plan' },
  // Personal y jornada
  { id: 'jornada', grupo: 'personal', icono: '🕘', titulo: 'Registro de jornada', desc: 'Activar, fichaje en tablet, ubicación y cierre de fichajes olvidados.', permiso: 'jornada.config', ir: '#/jornada/config' },
  { id: 'horarios', grupo: 'personal', icono: '🗒️', titulo: 'Horarios', desc: 'Horario de cada persona y turnos.', permiso: 'jornada.config', ir: '#/jornada/horarios' },
  { id: 'extras', grupo: 'personal', icono: '➕', titulo: 'Horas extra', desc: 'Cómo se calculan y se aprueban las horas extra.', permiso: 'jornada.config', ir: '#/jornada/extras' },
  { id: 'puntualidad', grupo: 'personal', icono: '⏰', titulo: 'Puntualidad', desc: 'Margen de llegada y análisis.', permiso: 'jornada.config', ir: '#/jornada/puntualidad' },
  { id: 'recordatorios_fichar', grupo: 'personal', icono: '🔔', titulo: 'Recordatorios de fichar', desc: 'Avisos al móvil de cada trabajador: fichar la entrada, la salida, volver de la pausa y fichar el coche en el que está.', permiso: 'jornada.config', form: 'recordatorios' },
  // Clientes y vehículos
  { id: 'importacion', grupo: 'clientes', icono: '📥', titulo: 'Importación de GemiCar', desc: 'Clientes y vehículos importados y datos por revisar (NIF, móvil, bastidor), en Datos.', permiso: 'admin.taller', ir: '#/datos' },
  { id: 'marcas', grupo: 'clientes', icono: '🏷️', titulo: 'Marcas y modelos', desc: 'Lista de marcas, cómo se escriben y cuántos coches hay de cada una (en Datos).', permiso: 'admin.taller', ir: '#/datos' },
  { id: 'matriculas', grupo: 'clientes', icono: '🔎', titulo: 'Consulta de matrículas', desc: 'Servicio para sacar los datos del coche por la matrícula y su coste.', permiso: 'admin.taller', estado: 'proximamente' },
  // Coche de sustitución
  { id: 'flota_sustitucion', grupo: 'sustitucion', icono: '🚙', titulo: 'Coches de cortesía', desc: 'Coches que se prestan, con su ITV, seguro, km y combustible. Sin ITV o seguro en vigor no se pueden prestar.', permiso: 'registros.gestionar', ir: '#/registros/cortesia' },
  { id: 'contrato_sustitucion', grupo: 'sustitucion', icono: '✍️', titulo: 'Contrato de préstamo', desc: 'Condiciones que firma el conductor al llevarse el coche de cortesía.', permiso: 'admin.taller', form: 'cortesia' },
  // Comunicación con clientes
  { id: 'automaticos', grupo: 'comunicacion', icono: '🤖', titulo: 'Avisos automáticos', desc: 'Mensajes a clientes: qué se manda al cliente y al equipo según la fase de la OT (cita, reparación, presupuesto, terminado, reseña…). Fase 1: en simulación.', permiso: 'admin.taller', auto: true },
  { id: 'asistente', grupo: 'comunicacion', icono: '💬', titulo: 'Asistente de WhatsApp', desc: 'IA total y contactos especiales.', permiso: 'asistente.cambiar', ir: '#/asistente' },
  // Presupuestos y facturación
  { id: 'presupuesto_rapido', grupo: 'ventas', icono: '🧮', titulo: 'Tarifas y presupuesto rápido', desc: 'Tarifa: precio de la hora, descuento de la mano de obra, de los aceites y de los consumibles, y la palabra de la línea de diagnosis.', permiso: 'admin.taller', form: 'presupuesto_rapido' },
  { id: 'series', grupo: 'ventas', icono: '🔢', titulo: 'Series y numeración', desc: 'Número por el que siguen las OT, los presupuestos y los clientes nuevos de la app, continuando los de GemiCar.', permiso: 'admin.taller', form: 'series' },
  { id: 'verifactu', grupo: 'ventas', icono: '🏛️', titulo: 'Facturación y VeriFactu', desc: 'Datos del emisor, series, conexión con Verifacti y Hacienda.', permiso: 'facturacion.config', ir: '#/facturacion/ajustes' },
  // Compras, proveedores y almacén
  { id: 'proveedores', grupo: 'compras', icono: '🏭', titulo: 'Proveedores', desc: 'Ficha de cada proveedor y cómo llegan sus albaranes (lector, correo, papel).', permiso: 'compras.ver', ir: '#/compras' },
  { id: 'compras', grupo: 'compras', icono: '⚖️', titulo: 'Avisos de compras y coste de la OT', desc: 'Días para avisar de albaranes sin facturar y sin OT, tolerancia del cuadre de facturas y coste por hora por defecto.', permiso: 'admin.taller', form: 'compras' },
  { id: 'materiales', grupo: 'compras', icono: '🏷️', titulo: 'Materiales', desc: 'Encender o apagar la pantalla Materiales (catálogo, tarifas de marcas y compras por tipo).', permiso: 'admin.taller', form: 'materiales' },
  { id: 'material_tipos', grupo: 'compras', icono: '🗂️', titulo: 'Tipos de material', desc: 'Tipos generales (recambio, neumático, aceites…), qué tipos de GemiCar entran en cada uno y si controlan stock.', permiso: 'materiales.gestionar', ir: '#/materiales/tipos' },
  { id: 'almacen', grupo: 'compras', icono: '📦', titulo: 'Almacén y consumibles', desc: 'Stock de los materiales que lo controlan (Materiales → Stock).', permiso: 'admin.taller', ir: '#/materiales/stock' },
  { id: 'contabilidad', grupo: 'compras', icono: '📚', titulo: 'Contabilidad', desc: 'Cuentas contables y exportación para la gestoría.', permiso: 'admin.taller', estado: 'proximamente' },
  // Indicadores y economía
  { id: 'indicadores', grupo: 'numeros', icono: '📊', titulo: 'Indicadores', desc: 'Objetivo de productividad, mecánicos incluidos e informe mensual.', permiso: 'indicadores.config', ir: '#/indicadores/ajustes' },
  { id: 'economia', grupo: 'numeros', icono: '💶', titulo: 'Economía', desc: 'Coste del personal y fiabilidad de cobros y pagos.', permiso: 'economia.ver', ir: '#/economia/ajustes' },
  { id: 'caja', grupo: 'numeros', icono: '💵', titulo: 'Cajas de efectivo', desc: 'Cajón del taller y efectivo en casa: fondo fijo de cada una (en la pantalla Caja, ⚙️).', permiso: 'admin.taller', ir: '#/caja' },
  // IA y costes
  { id: 'vigilante', grupo: 'ia', icono: '🛡️', titulo: 'Vigilante IA y topes de gasto', desc: 'Sectores vigilados, modelo de IA y tope de gasto al mes.', permiso: 'admin.vigilante', vista: 'vigilante' },
  { id: 'ia_carga', grupo: 'ia', icono: '🤖', titulo: 'IA de la carga de trabajo', desc: 'Revisiones automáticas, modelo y tope al mes.', permiso: 'plan.ver', ir: '#/plan/ajustes' },
  // Sistema
  { id: 'integraciones', grupo: 'sistema', icono: '🔌', titulo: 'Integraciones', desc: 'Estado de GemiCar (OFICINA2), n8n, WhatsApp y las colas pendientes: qué llegó y cuándo.', permiso: 'admin.taller', integraciones: true },
  { id: 'version', grupo: 'sistema', icono: '⏫', titulo: 'Versión y copias de seguridad', desc: 'Actualizar el servidor y volver a una copia anterior.', permiso: 'admin.actualizar', vista: 'version' },
  { id: 'push_apns', grupo: 'sistema', icono: '🔔', titulo: 'Notificaciones del iPhone (app «Reyman»)', desc: 'Clave de Apple (APNs) para que lleguen los avisos a la app instalada en iPhone y iPad. Una para todos los talleres.', permiso: 'admin.taller', pushApns: true, soloPrincipal: true }
];

// Formularios genéricos. clave: rama de tenants.config donde se guardan. Tipos: texto, email, tel, area, numero, si_no, opciones, lista.
export const FORMULARIOS = {
  empresa: {
    titulo: 'Datos de la empresa', clave: 'empresa', permiso: 'admin.taller',
    nota: 'Salen en la cabecera y el pie de los documentos (orden de reparación, libro de mantenimiento, informes), en la protección de datos y en la firma de los correos.',
    campos: [
      { k: 'nombre', t: 'Nombre comercial', tipo: 'texto', max: 80, ayuda: 'Cómo os conoce el cliente. Ej.: Talleres Reyman' },
      { k: 'razon', t: 'Razón social', tipo: 'texto', max: 120 },
      { k: 'cif', t: 'CIF / NIF', tipo: 'texto', max: 20 },
      { k: 'direccion', t: 'Dirección', tipo: 'texto', max: 120 },
      { k: 'cp', t: 'Código postal', tipo: 'texto', max: 10 },
      { k: 'poblacion', t: 'Población', tipo: 'texto', max: 80 },
      { k: 'provincia', t: 'Provincia', tipo: 'texto', max: 80 },
      { k: 'telefono', t: 'Teléfono', tipo: 'tel', max: 40 },
      { k: 'email', t: 'Correo', tipo: 'email', max: 120 },
      { k: 'web', t: 'Web', tipo: 'texto', max: 120 },
      { k: 'registros', t: 'Registros (industrial, taller…)', tipo: 'texto', max: 160, ayuda: 'Ej.: Reg. Especial M 10229 · Reg. Taller 28/71447' }
    ]
  },

  calidad: {
    titulo: 'Control de calidad y entrega', clave: 'calidad', permiso: 'admin.taller',
    nota: 'La lista sale al pulsar «✅ Terminado». La prueba en carretera es obligatoria salvo que todos los trabajos sean de la lista «sin prueba». El lavado es obligatorio si algún trabajo lleva una de las palabras de la lista. La garantía va en la hoja de entrega.',
    campos: [
      { k: 'activo', t: 'Pedir el control de calidad al pulsar Terminado', tipo: 'si_no', defecto: CALIDAD_BASE.activo },
      { k: 'obligatoria', t: 'Exigir el control de calidad en cada OT por defecto (se puede quitar en la OT)', tipo: 'si_no', defecto: CALIDAD_BASE.obligatoria },
      { k: 'puntos', t: 'Puntos de la lista', tipo: 'lista', max: 120, maxItems: 20, defecto: CALIDAD_BASE.puntos },
      { k: 'sinPrueba', t: 'Trabajos sin prueba en carretera (palabras del trabajo)', tipo: 'lista', max: 40, maxItems: 40, defecto: CALIDAD_BASE.sinPrueba },
      { k: 'lavadoSi', t: 'Lavado obligatorio si el trabajo lleva (palabras o código)', tipo: 'lista', max: 40, maxItems: 40, defecto: CALIDAD_BASE.lavadoSi },
      { k: 'garantiaMeses', t: 'Garantía de la reparación (meses)', tipo: 'numero', min: 3, max: 36, defecto: CALIDAD_BASE.garantiaMeses },
      { k: 'garantiaKm', t: 'Garantía de la reparación (km)', tipo: 'numero', min: 2000, max: 100000, defecto: CALIDAD_BASE.garantiaKm }
    ]
  },
  presupuesto_rapido: {
    titulo: 'Presupuesto rápido', clave: 'presupuestoRapido', permiso: 'admin.taller',
    nota: 'Se usan al hacer un presupuesto en Materiales → Presupuestos. El PDF para GemiCar va siempre a PVP, sin descuentos.',
    campos: [
      { k: 'precioHora', t: 'Precio de la hora de mano de obra (€ sin IVA)', tipo: 'numero', min: 1, max: 500, defecto: PRESUPUESTO_BASE.precioHora },
      { k: 'dtoMO', t: 'Descuento de la mano de obra (%)', tipo: 'numero', min: 0, max: 100, defecto: PRESUPUESTO_BASE.dtoMO },
      { k: 'dtoAceites', t: 'Descuento de aceites y líquidos (%)', tipo: 'numero', min: 0, max: 100, defecto: PRESUPUESTO_BASE.dtoAceites },
      { k: 'dtoConsumibles', t: 'Descuento de consumibles (%)', tipo: 'numero', min: 0, max: 100, defecto: PRESUPUESTO_BASE.dtoConsumibles },
      { k: 'diagnosis', t: 'Palabra de la línea de diagnosis (no se puede quitar sin administración)', tipo: 'texto', max: 30, defecto: PRESUPUESTO_BASE.diagnosis },
      { k: 'codigoMO', t: 'Código de la mano de obra en GemiCar (al pasar el albarán a GemiCar)', tipo: 'texto', max: 20, defecto: PRESUPUESTO_BASE.codigoMO },
      { k: 'margenObjetivo', t: 'Margen objetivo del material (%): el PVP sugerido al presupuestar sale del último precio de compra con este margen', tipo: 'numero', min: 1, max: 90, defecto: PRESUPUESTO_BASE.margenObjetivo },
      { k: 'margenMinimo', t: 'Margen mínimo del material (%): por debajo, la pieza sale marcada y el repaso antes de enviar avisa', tipo: 'numero', min: 0, max: 90, defecto: PRESUPUESTO_BASE.margenMinimo }
    ]
  },
  materiales: {
    titulo: 'Materiales', clave: 'materiales', permiso: 'admin.taller',
    nota: 'Apagada, la pantalla Materiales desaparece del menú; los artículos siguen llegando de GemiCar y las compras se siguen clasificando.',
    campos: [{ k: 'activo', t: 'Pantalla Materiales', tipo: 'si_no', defecto: MATERIALES_BASE.activo }]
  },
  registros: {
    titulo: 'Registros del taller', clave: 'registros', permiso: 'admin.taller',
    nota: 'Lo que apagues aquí desaparece de la pantalla Registros (no se borra nada). Un taller nuevo puede dejar encendido solo lo que use.',
    campos: [
      { k: 'garantias', t: 'Garantías (avisar cuando un coche vuelve pronto)', tipo: 'si_no', defecto: REGISTROS_BASE.garantias },
      { k: 'garantiaMeses', t: 'Plazo de garantía (meses)', tipo: 'numero', min: 1, max: 36, defecto: REGISTROS_BASE.garantiaMeses },
      { k: 'garantiaKm', t: 'Plazo de garantía (km)', tipo: 'numero', min: 0, max: 100000, defecto: REGISTROS_BASE.garantiaKm },
      { k: 'cortesia', t: 'Coches de cortesía', tipo: 'si_no', defecto: REGISTROS_BASE.cortesia },
      { k: 'cortesiaAvisoDocs', t: 'Avisar de ITV o seguro del coche de cortesía con (días de antelación)', tipo: 'numero', min: 1, max: 90, defecto: REGISTROS_BASE.cortesiaAvisoDocs },
      { k: 'residuos', t: 'Residuos (retiradas del gestor)', tipo: 'si_no', defecto: REGISTROS_BASE.residuos },
      { k: 'gestor', t: 'Gestor de residuos', tipo: 'texto', max: 120, defecto: REGISTROS_BASE.gestor },
      { k: 'gases', t: 'Cargas de aire acondicionado (gases fluorados)', tipo: 'si_no', defecto: REGISTROS_BASE.gases },
      { k: 'libroTaller', t: 'Libro Taller (intervenciones para la DGT)', tipo: 'si_no', defecto: REGISTROS_BASE.libroTaller },
      { k: 'equipoAC', t: 'Máquina de aire acondicionado (marca y modelo)', tipo: 'texto', max: 80, defecto: REGISTROS_BASE.equipoAC }
    ]
  },
  cortesia: {
    titulo: 'Contrato de préstamo del coche de cortesía', clave: 'registros', permiso: 'admin.taller',
    nota: 'Condiciones que firma el conductor. {EMPRESA} se cambia por la razón social. Revísalas con la gestoría o con tu seguro.',
    campos: [{ k: 'clausulasCortesia', t: 'Condiciones', tipo: 'lista', max: 600, maxItems: 16, defecto: CLAUSULAS_CORTESIA }]
  },
  documentos: {
    titulo: 'Documentos al cliente', clave: 'documentos', permiso: 'admin.taller',
    nota: 'El logo de la cabecera (con teléfono, correo…) se pone en Ajustes → Imágenes, «Logo con datos de contacto». Los textos legales salen tal cual en los documentos: revísalos con la gestoría o un abogado antes de cambiarlos. Los documentos emitidos se guardan sin cambios durante el plazo de conservación; después se bloquean y, pasado el bloqueo, se borran.',
    campos: [
      { k: 'marca', t: 'Color de marca (#RRGGBB)', tipo: 'texto', max: 7, defecto: DOCUMENTOS_BASE.marca },
      { k: 'linea', t: 'Color de la línea de la cabecera (#RRGGBB)', tipo: 'texto', max: 7, defecto: DOCUMENTOS_BASE.linea },
      { k: 'prefijoPresupuesto', t: 'Prefijo del número de presupuesto de la app', tipo: 'texto', max: 12, defecto: DOCUMENTOS_BASE.prefijoPresupuesto },
      { k: 'mercantil', t: 'Registro Mercantil (pie de cada página)', tipo: 'area', max: 300, defecto: DOCUMENTOS_BASE.mercantil },
      { k: 'rgpd', t: 'Protección de datos', tipo: 'area', max: 1500, defecto: DOCUMENTOS_BASE.rgpd },
      { k: 'garantia', t: 'Garantía (presupuesto, entrega, albarán)', tipo: 'area', max: 1000, defecto: DOCUMENTOS_BASE.garantia },
      { k: 'validezPresupuesto', t: 'Validez del presupuesto', tipo: 'texto', max: 200, defecto: DOCUMENTOS_BASE.validezPresupuesto },
      { k: 'aceptaPresupuesto', t: 'Aceptación del presupuesto', tipo: 'texto', max: 200, defecto: DOCUMENTOS_BASE.aceptaPresupuesto },
      { k: 'condicionesPresupuesto', t: 'Condiciones del presupuesto (salen en el PDF y el cliente las ve y las acepta con la casilla antes de aceptar)', tipo: 'area', max: 2000, defecto: DOCUMENTOS_BASE.condicionesPresupuesto },
      { k: 'tasas', t: 'Tasas e impuestos medioambientales: «CÓDIGO | grupo del resumen» (el código de GemiCar empieza por…)', tipo: 'lista', max: 80, maxItems: 20, defecto: DOCUMENTOS_BASE.tasas },
      { k: 'conservarAnios', t: 'Conservar los documentos (años)', tipo: 'numero', min: 6, max: 15, defecto: DOCUMENTOS_BASE.conservarAnios },
      { k: 'bloqueoMeses', t: 'Bloqueados antes de borrarlos (meses)', tipo: 'numero', min: 1, max: 60, defecto: DOCUMENTOS_BASE.bloqueoMeses }
    ]
  },
  orden_reparacion: {
    titulo: 'Orden de reparación', clave: 'recepcion', permiso: 'admin.taller',
    nota: 'Condiciones generales de la hoja de recepción. {EMPRESA} se cambia por la razón social. Revísalas con la gestoría o un abogado antes de cambiarlas: hay mínimos legales (presupuesto, piezas sustituidas, averías ocultas, garantía…).',
    campos: [{ k: 'clausulas', t: 'Condiciones generales', tipo: 'lista', max: 600, maxItems: 16, defecto: CLAUSULAS }]
  },
  citas: {
    titulo: 'Agenda de citas', clave: 'citas', permiso: 'admin.taller',
    nota: 'La agenda propone huecos para las citas por confirmar (01 y 02 de GemiCar) con estos límites y con las horas libres de la carga de trabajo de Planificación.',
    campos: [
      { k: 'maxDia', t: 'Máximo de citas al día', tipo: 'numero', min: 1, max: 30, defecto: CITAS_BASE.maxDia },
      { k: 'franjaDesde', t: 'Franja de entrada: desde', tipo: 'texto', max: 5, patron: '^([01]\\d|2[0-3]):[0-5]\\d$', defecto: CITAS_BASE.franjaDesde },
      { k: 'franjaHasta', t: 'Franja de entrada: hasta', tipo: 'texto', max: 5, patron: '^([01]\\d|2[0-3]):[0-5]\\d$', defecto: CITAS_BASE.franjaHasta },
      { k: 'paso', t: 'Minutos entre una entrada y la siguiente', tipo: 'numero', min: 5, max: 120, defecto: CITAS_BASE.paso },
      { k: 'margenHoras', t: 'Horas que se dejan libres cada día (margen)', tipo: 'numero', min: 0, max: 40, defecto: CITAS_BASE.margenHoras },
      { k: 'cochesSustitucion', t: 'Coches de sustitución', tipo: 'numero', min: 0, max: 20, defecto: CITAS_BASE.cochesSustitucion },
      { k: 'diasBusqueda', t: 'Días hacia delante para buscar hueco', tipo: 'numero', min: 7, max: 60, defecto: CITAS_BASE.diasBusqueda },
      { k: 'motivos', t: 'Motivos de cita y horas de cada uno (MOTIVO | horas)', tipo: 'lista', max: 80, maxItems: 40, defecto: CITAS_BASE.motivos }
    ]
  },
  recordatorios_citas: {
    titulo: 'Recordatorios y canales', clave: 'citas', permiso: 'admin.taller',
    nota: 'La app guarda estos ajustes y se los pasa a n8n. El envío del recordatorio al cliente lo hará un flujo de n8n que todavía no está hecho: hasta entonces, encenderlo aquí no manda nada. Antes de hacerlo se estudia el coste (plantillas de WhatsApp de pago).',
    campos: [
      { k: 'recordatorio', t: 'Mandar recordatorio de la cita al cliente', tipo: 'si_no', defecto: CITAS_BASE.recordatorio },
      { k: 'recordatorioDias', t: 'Días antes de la cita', tipo: 'numero', min: 1, max: 7, defecto: CITAS_BASE.recordatorioDias },
      { k: 'recordatorioHora', t: 'Hora de envío', tipo: 'texto', max: 5, patron: '^([01]\\d|2[0-3]):[0-5]\\d$', defecto: CITAS_BASE.recordatorioHora },
      { k: 'recordatorioCanal', t: 'Por dónde se manda', tipo: 'opciones', opciones: [['whatsapp', 'WhatsApp'], ['correo', 'Correo (talleresreyman@gmail.com)']], defecto: CITAS_BASE.recordatorioCanal },
      { k: 'recordatorioFinde', t: 'Mandarlo también en sábado y domingo', tipo: 'si_no', defecto: CITAS_BASE.recordatorioFinde },
      { k: 'canales', t: 'Canales por los que se aceptan peticiones de cita', tipo: 'marcas', opciones: CANALES_CITA, defecto: CITAS_BASE.canales }
    ]
  },
  recepcion_coche: {
    titulo: 'Recepción del coche', clave: 'recepcion', permiso: 'admin.taller',
    nota: 'Se usan en la recepción del coche (ficha de la OT → 🚗 Recepción). Al firmar, la OT pasa sola a reparación y sale el aviso al cliente con la OR (si la regla «Coche en reparación» está encendida en Avisos automáticos). Las condiciones generales de la hoja están en «Orden de reparación». La casilla de documentos digitales no se marca nunca sola: la tiene que aceptar el cliente.',
    campos: [
      { k: 'zonas', t: 'Zonas del estado del coche (golpes, arañazos o marcas)', tipo: 'lista', max: 40, maxItems: 30, defecto: RECEPCION_BASE.zonas },
      { k: 'danosModo', t: 'Cómo se marcan los daños del coche en la recepción', tipo: 'opciones', opciones: [['zonas', 'Eligiendo zonas en una lista (como siempre)'], ['dibujo', 'Tocando el dibujo del coche, en el punto exacto (con una nota en cada punto)']], defecto: RECEPCION_BASE.danosModo },
      { k: 'fotosMin', t: 'Fotos del estado del coche obligatorias antes de firmar (0 = no se exigen)', tipo: 'numero', min: 0, max: 30, defecto: RECEPCION_BASE.fotosMin },
      { k: 'presupuestoDefecto', t: 'Presupuesto marcado por defecto', tipo: 'opciones', opciones: [['previo', 'Quiere presupuesto antes de reparar'], ['hasta_importe', 'Autoriza sin presupuesto hasta un importe'], ['renuncia', 'Renuncia al presupuesto']], defecto: RECEPCION_BASE.presupuestoDefecto },
      { k: 'contactoDefecto', t: 'Avisarle por (por defecto)', tipo: 'opciones', opciones: [['whatsapp', 'WhatsApp'], ['llamada', 'Llamada'], ['correo', 'Correo']], defecto: RECEPCION_BASE.contactoDefecto },
      { k: 'situacionTras', t: 'Al firmar la recepción, la OT que está en solicitud o cita pasa a la situación (código, p. ej. 05; vacío = no cambiar)', tipo: 'texto', max: 6, defecto: RECEPCION_BASE.situacionTras }
    ]
  },
  series: {
    titulo: 'Series y numeración', clave: 'numeracion', permiso: 'admin.taller',
    nota: 'Para que la app siga la numeración de GemiCar. OT: las OT reales de la app van en la serie A como GemiCar (1-A-…); la app coge el mayor entre el número que pongas aquí y el siguiente al último que conoce de GemiCar, así que basta con poner el siguiente al último de GemiCar. Desde ese momento no abráis OT en GemiCar, o se repetirían los números. PRE: los presupuestos nuevos de la app siguen desde aquí y salen como «PRE 26123». ALB: los albaranes ya los numera GemiCar al crearlos (la app los manda a GemiCar). Facturas: se numerarán cuando la facturación de la app pase a producción.',
    campos: [
      { k: 'otSiguiente', t: 'Número de la siguiente OT (el siguiente al último de GemiCar, sin «1-A-»)', tipo: 'numero', min: 0, max: 99999999, defecto: 0 },
      { k: 'preSiguiente', t: 'Número del siguiente presupuesto (el siguiente al último de GemiCar)', tipo: 'numero', min: 0, max: 99999999, defecto: 0 },
      { k: 'albSiguiente', t: 'Número del siguiente albarán de la app (el siguiente al último de GemiCar)', tipo: 'numero', min: 0, max: 99999999, defecto: 0 },
      { k: 'clienteSiguiente', t: 'Número del siguiente cliente nuevo (el siguiente al último de GemiCar)', tipo: 'numero', min: 0, max: 899999, defecto: 0 }
    ]
  },
  fases: {
    titulo: 'Fases de la OT', clave: 'fases', permiso: 'admin.taller',
    nota: 'Mientras siga GemiCar, la fase sale de la situación de la OT. Cada línea de equivalencias es «CÓDIGO | FASE», con el código del principio del nombre de la situación (05, 051, 141…). Si un código de tres cifras no está, se usa el de sus dos primeras. Cada línea de tiempos es «FASE | horas máximas»: en la ficha de la OT se ve la fase, cuánto lleva y ⚠️ si pasa del máximo. La tabla de por defecto es la propuesta del diseño del flujo del coche: revísala.',
    campos: [
      { k: 'equivalencias', t: 'Situaciones de GemiCar → fase (CÓDIGO | FASE)', tipo: 'lista', max: 80, maxItems: 60, defecto: FASES_BASE.equivalencias },
      { k: 'tiempos', t: 'Tiempo máximo de cada fase (FASE | horas)', tipo: 'lista', max: 80, maxItems: 30, defecto: FASES_BASE.tiempos }
    ]
  },
  compras: {
    titulo: 'Avisos de compras y coste de la OT', clave: 'compras', permiso: 'admin.taller',
    nota: 'Se usan en Compras → Revisar y en la pestaña 💶 Coste de la OT. El coste por hora de cada mecánico sale de Economía (coste del personal / horas fichadas); el de aquí solo se usa si falta.',
    campos: [
      { k: 'diasSinOT', t: 'Días hacia atrás para revisar piezas sin OT', tipo: 'numero', min: 7, max: 730, defecto: COMPRAS_BASE.diasSinOT },
      { k: 'diasSinFacturar', t: 'Avisar de albaranes sin facturar a partir de (días)', tipo: 'numero', min: 7, max: 365, defecto: COMPRAS_BASE.diasSinFacturar },
      { k: 'toleranciaCuadre', t: 'Diferencia que se acepta entre factura y albaranes (€)', tipo: 'numero', min: 0, max: 100, defecto: COMPRAS_BASE.toleranciaCuadre },
      { k: 'avisoVencimiento', t: 'Avisar de pagos que vencen en los próximos (días)', tipo: 'numero', min: 1, max: 60, defecto: COMPRAS_BASE.avisoVencimiento },
      { k: 'costeHoraDefecto', t: 'Coste por hora por defecto de un mecánico (€)', tipo: 'numero', min: 0, max: 200, defecto: COMPRAS_BASE.costeHoraDefecto }
    ]
  },
  ots_app: {
    titulo: 'OT y citas creadas en la app', clave: 'taller', permiso: 'admin.taller',
    nota: 'Encendido: las OT y citas nuevas de la app son reales (sin la marca PRUEBA) y cuentan en todo (avisos, carga, indicadores). La OT no existe en GemiCar: el albarán se pasa a GemiCar como siempre y allí entra sin OT enlazada (con su cliente y su coche), y se factura con su botón. Las que ya se crearon como prueba siguen siéndolo y su albarán no pasa a GemiCar.',
    campos: [{ k: 'otsReales', t: 'Las OT y citas nuevas de la app son reales', tipo: 'si_no', defecto: false }]
  },
  situacion_app: {
    titulo: 'Cambiar la situación desde la app', clave: 'taller', permiso: 'admin.taller',
    nota: 'Oficina y administración pueden pasar la OT a estas situaciones desde la recepción, la ficha de la OT y el aviso de coche terminado. La app no escribe en GemiCar: deja la petición en cola y el programa de OFICINA2 la aplica en un minuto (si la OT está abierta en una pantalla de GemiCar, espera a que se cierre). El resto de situaciones, solo desde GemiCar. Sin ninguna marcada, la función está apagada.',
    campos: [
      { k: 'situacionesApp', t: 'Situaciones que se pueden poner desde la app', tipo: 'marcas', opcionesDe: 'situaciones', defecto: [] },
      { k: 'situacionTerminado', t: 'Situación de «terminado» (botón del aviso de coche terminado)', tipo: 'opciones', opcionesDe: 'situaciones', vacio: 'Ninguna (sin botón en el aviso)', defecto: '' }
    ]
  },
  recordatorios: {
    titulo: 'Recordatorios de fichar', clave: 'recordatorios', permiso: 'jornada.config',
    nota: 'Le llegan al móvil de cada trabajador (app «Reyman» o web instalada), solo con el registro de jornada activado y según su horario de Jornada → Horarios. Administración no recibe recordatorios. El de trabajo solo a quien ficha trabajos (mecánicos): salta si está dentro, fuera de pausa y sin ningún coche ni actividad sin OT fichada.',
    campos: [
      { k: 'entrada', t: 'Recordar la entrada si no ha fichado', tipo: 'si_no', defecto: RB.entrada },
      { k: 'entradaMin', t: 'Minutos después de su hora de entrada', tipo: 'numero', min: 1, max: 60, defecto: RB.entradaMin },
      { k: 'entradaRepetir', t: 'Repetir cada (minutos) hasta que fiche, durante su turno (0 = solo una vez)', tipo: 'numero', min: 0, max: 120, defecto: RB.entradaRepetir },
      { k: 'salida', t: 'Recordar la salida si sigue dentro', tipo: 'si_no', defecto: RB.salida },
      { k: 'salidaMin', t: 'Minutos después de su hora de salida', tipo: 'numero', min: 5, max: 120, defecto: RB.salidaMin },
      { k: 'pausa', t: 'Recordar «Vuelvo» si la pausa es larga', tipo: 'si_no', defecto: RB.pausa },
      { k: 'pausaMin', t: 'Minutos de pausa para avisar', tipo: 'numero', min: 10, max: 180, defecto: RB.pausaMin },
      { k: 'trabajo', t: 'Recordar fichar el coche (o actividad sin OT) si no está fichando nada', tipo: 'si_no', defecto: RB.trabajo },
      { k: 'trabajoMin', t: 'Minutos sin fichar nada para avisar', tipo: 'numero', min: 5, max: 120, defecto: RB.trabajoMin },
      { k: 'trabajoRepetir', t: 'Repetir cada (minutos)', tipo: 'numero', min: 5, max: 240, defecto: RB.trabajoRepetir },
      { k: 'trabajoMax', t: 'Como mucho, veces al día (0 = sin límite)', tipo: 'numero', min: 0, max: 200, defecto: RB.trabajoMax }
    ]
  },
  informe_ot: {
    titulo: 'Informe de la OT para el cliente', clave: 'informeOT', permiso: 'admin.taller',
    campos: [
      { k: 'auto', t: 'Preparar el borrador solo', tipo: 'opciones', opciones: [['no', 'No, solo a mano'], ['terminado', 'Al terminar el coche'], ['situacion', 'Al pasar a una situación de GemiCar']], defecto: 'no' },
      { k: 'situacion', t: 'Situación de GemiCar (si se prepara al pasar a una situación)', tipo: 'texto', max: 4, patron: '^\\d{0,4}$', defecto: '16' },
      { k: 'modelo', t: 'Modelo de IA', tipo: 'opciones', opciones: [['haiku', 'Rápido y barato (Haiku)'], ['sonnet', 'Mejor redacción (Sonnet)']], defecto: 'sonnet' },
      { k: 'importesPorDefecto', t: 'Poner los importes en el informe por defecto', tipo: 'si_no', defecto: false }
    ]
  }
};

// Campos con opciones que salen de los datos del taller (p. ej. las situaciones de GemiCar)
function conOpciones(campo, tenant) {
  if (campo.opcionesDe !== 'situaciones') return campo;
  const sit = ((tenant.config || {}).taller || {}).situaciones || {};
  const ops = Object.keys(sit).sort((a, b) => Number(a) - Number(b)).map(id => [id, id + ' · ' + sit[id][0]]);
  return { ...campo, opciones: campo.tipo === 'opciones' ? [['', campo.vacio || '—'], ...ops] : ops };
}
function valorDe(campo, actual) {
  const v = actual == null ? undefined : actual[campo.k];
  if (v === undefined) return campo.defecto === undefined ? (campo.tipo === 'si_no' ? false : campo.tipo === 'lista' ? [] : '') : campo.defecto;
  return v;
}
function validar(campo, v) {
  const t = campo.tipo;
  if (t === 'si_no') return !!v;
  if (t === 'numero') { const n = Number(String(v).replace(',', '.')); if (v === '' || v == null) return null; if (!Number.isFinite(n)) throw new Error(campo.t + ': pon un número'); if (campo.min != null && n < campo.min || campo.max != null && n > campo.max) throw new Error(campo.t + ': entre ' + campo.min + ' y ' + campo.max); return n; }
  if (t === 'opciones') { if (!campo.opciones.some(o => o[0] === v)) throw new Error(campo.t + ': opción no válida'); return v; }
  if (t === 'marcas') { const l = [...new Set((Array.isArray(v) ? v : []).map(String))]; if (l.some(x => !campo.opciones.some(o => o[0] === x))) throw new Error(campo.t + ': opción no válida'); return l; }
  if (t === 'lista') {
    const l = (Array.isArray(v) ? v : []).map(x => String(x == null ? '' : x).trim()).filter(Boolean);
    if (campo.maxItems && l.length > campo.maxItems) throw new Error(campo.t + ': como mucho ' + campo.maxItems);
    if (l.some(x => x.length > (campo.max || 500))) throw new Error(campo.t + ': algún texto es demasiado largo');
    return l;
  }
  const s = String(v == null ? '' : v).trim();
  if (campo.max && s.length > campo.max) throw new Error(campo.t + ': demasiado largo');
  if (s && t === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) throw new Error(campo.t + ': correo no válido');
  if (campo.patron && !new RegExp(campo.patron).test(s)) throw new Error(campo.t + ': formato no válido');
  return s;
}

export function registrarAjustes(app) {
  const pre = { preHandler: requiere() };

  // Catálogo filtrado por los permisos del usuario. Los «próximamente» los ve quien tiene admin.taller.
  app.get('/api/ajustes', pre, async req => {
    const p = req.user.permisos;
    const secciones = CATALOGO.filter(s => tiene(p, s.permiso) && (!s.soloPrincipal || req.tenant.slug === config.defaultTenant)).map(s => ({ ...s, estado: s.estado || 'listo' }));
    const grupos = GRUPOS.map(([id, icono, titulo]) => ({ id, icono, titulo, secciones: secciones.filter(s => s.grupo === id) })).filter(g => g.secciones.length);
    return { ok: true, grupos, empresa: { nombre: empresa(req.tenant).nombre } };
  });

  app.get('/api/ajustes/form/:id', pre, async (req, reply) => {
    const f = FORMULARIOS[req.params.id];
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (!tiene(req.user.permisos, f.permiso)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const act = (req.tenant.config || {})[f.clave] || {};
    return { ok: true, form: { id: req.params.id, titulo: f.titulo, nota: f.nota || '', campos: f.campos.map(c => conOpciones(c, req.tenant)).map(c => ({ ...c, valor: valorDe(c, act), porDefecto: act[c.k] === undefined })) } };
  });

  app.put('/api/ajustes/form/:id', pre, async (req, reply) => {
    const f = FORMULARIOS[req.params.id];
    if (!f) return reply.code(404).send({ ok: false, error: 'No existe' });
    if (!tiene(req.user.permisos, f.permiso)) return reply.code(403).send({ ok: false, error: 'No tienes permiso' });
    const b = req.body || {}, valores = b.valores || {}, restablecer = Array.isArray(b.restablecer) ? b.restablecer : [];
    const nuevo = Object.assign({}, (req.tenant.config || {})[f.clave] || {});
    try {
      for (const c of f.campos.map(x => conOpciones(x, req.tenant))) {
        if (restablecer.includes(c.k)) { delete nuevo[c.k]; continue; }
        if (!(c.k in valores)) continue;
        const v = validar(c, valores[c.k]);
        if (v === '' || v === null) delete nuevo[c.k]; else nuevo[c.k] = v;
      }
    } catch (e) { return reply.code(400).send({ ok: false, error: e.message }); }
    await q(`UPDATE tenants SET config = jsonb_set(COALESCE(config, '{}'::jsonb), $1::text[], $2::jsonb, true) WHERE id=$3`, [[f.clave], JSON.stringify(nuevo), req.tenant.id]);
    limpiarCacheTenants();
    await auditar(req.tenant.id, req.user.id, 'ajustes_cambio', { seccion: f.titulo, campos: Object.keys(valores).concat(restablecer) });
    return { ok: true };
  });

  // Integraciones: qué ha llegado de GemiCar/OFICINA2 y cuándo, colas pendientes y últimos envíos del gestor de avisos (solo lectura)
  app.post('/api/ajustes/repasar-carpetas', { preHandler: requiere('admin.taller') }, async req => {
    const r = await (await import('../archivo/carpeta.js')).repasarOtsApp(req.tenant);
    await auditar(req.tenant.id, req.user.id, 'repasar_carpetas', r);
    return { ok: true, ...r };
  });
  app.get('/api/ajustes/integraciones', { preHandler: requiere('admin.taller') }, async req => {
    const t = req.tenant.id;
    const datasets = (await q(`SELECT clave, recibido_en, CASE WHEN jsonb_typeof(filas)='array' THEN jsonb_array_length(filas) ELSE 0 END AS filas
      FROM datasets WHERE tenant_id=$1 ORDER BY recibido_en DESC`, [t])).rows;
    const cola = async (tabla) => (await q(`SELECT count(*)::int AS n, min(creado_en) AS desde FROM ${tabla} WHERE tenant_id=$1 AND estado IN ('pendiente','bloqueada')`, [t]).catch(() => ({ rows: [{ n: null }] }))).rows[0];
    const envios = (await q(`SELECT estado, count(*)::int AS n, max(creado_en) AS ultimo FROM avisos_envios WHERE tenant_id=$1 AND creado_en > now() - interval '7 days' GROUP BY estado`, [t]).catch(() => ({ rows: [] }))).rows;
    const n8n = (req.tenant.config || {}).n8n || {};
    return { ok: true, n8n: { configurado: !!n8n.url, clave: !!n8n.clave }, datasets, colas: { situaciones: await cola('gemicar_situaciones'), albaranes: await cola('gemicar_albaranes') }, envios };
  });

  // Clave APNs (notificaciones de la app «Reyman» en iPhone/iPad): solo el taller principal, el .p8 no se vuelve a enseñar
  const preApns = { preHandler: requiere('admin.taller') };
  const principal = (req, reply) => { if (req.tenant.slug !== config.defaultTenant) { reply.code(403).send({ ok: false, error: 'Solo desde el taller principal' }); return false; } return true; };
  app.get('/api/ajustes/push-apns', preApns, async (req, reply) => {
    if (!principal(req, reply)) return;
    const c = await apnsConfig(true);
    const n = await one("SELECT count(*)::int AS n, count(*) FILTER (WHERE ultimo_error IS NOT NULL)::int AS err FROM push_nativo WHERE plataforma='ios'");
    return { ok: true, configurada: !!c, key_id: c ? c.key_id : '', team_id: c ? c.team_id : '', bundle: c ? c.bundle : 'es.talleresreyman.app', entorno: c ? c.entorno : 'production', actualizado: c ? c.actualizado_en : null, dispositivos: n.n, conError: n.err };
  });
  app.put('/api/ajustes/push-apns', preApns, async (req, reply) => {
    if (!principal(req, reply)) return;
    const b = req.body || {}, act = await apnsConfig(true);
    const key = String(b.key_id || '').trim().toUpperCase(), team = String(b.team_id || '').trim().toUpperCase(), bundle = String(b.bundle || 'es.talleresreyman.app').trim();
    const entorno = b.entorno === 'development' ? 'development' : 'production';
    if (!/^[A-Z0-9]{10}$/.test(key)) return reply.code(400).send({ ok: false, error: 'El Key ID son 10 letras y números' });
    if (!/^[A-Z0-9]{10}$/.test(team)) return reply.code(400).send({ ok: false, error: 'El Team ID son 10 letras y números' });
    if (!/^[a-z0-9.-]+$/i.test(bundle)) return reply.code(400).send({ ok: false, error: 'Identificador de la app no válido' });
    let p8 = act ? act.p8 : '';
    if (b.p8) { try { p8 = validarP8(b.p8); } catch (e) { return reply.code(400).send({ ok: false, error: 'El archivo no es una clave .p8 de Apple válida' }); } }
    if (!p8) return reply.code(400).send({ ok: false, error: 'Falta el archivo .p8' });
    await q(`INSERT INTO push_apns(id, key_id, team_id, bundle, entorno, p8, actualizado_por) VALUES (1,$1,$2,$3,$4,$5,$6)
      ON CONFLICT (id) DO UPDATE SET key_id=EXCLUDED.key_id, team_id=EXCLUDED.team_id, bundle=EXCLUDED.bundle, entorno=EXCLUDED.entorno, p8=EXCLUDED.p8, actualizado_en=now(), actualizado_por=EXCLUDED.actualizado_por`, [key, team, bundle, entorno, p8, req.user.id]);
    limpiarCacheApns();
    await auditar(req.tenant.id, req.user.id, 'ajustes_cambio', { seccion: 'Notificaciones del iPhone (APNs)', key_id: key, archivo: !!b.p8 });
    return { ok: true };
  });
  app.post('/api/ajustes/push-apns/prueba', preApns, async (req, reply) => {
    if (!principal(req, reply)) return;
    const n = await notificar(req.tenant, { userIds: [req.user.id] }, { titulo: 'App Reyman', cuerpo: 'Las notificaciones del iPhone funcionan ✅', url: '/#/avisos' });
    const e = await one("SELECT ultimo_error FROM push_nativo WHERE user_id=$1 AND plataforma='ios' AND ultimo_error IS NOT NULL ORDER BY actualizado_en DESC LIMIT 1", [req.user.id]);
    return { ok: true, enviadas: n, error: e ? e.ultimo_error : '' };
  });

  // Imágenes del taller (logo, sello)
  app.get('/api/ajustes/imagenes', { preHandler: requiere('admin.taller') }, async req => {
    const out = [];
    for (const [k, t] of Object.entries(IMAGENES)) { const a = await archivo(req.tenant, k); out.push({ clave: k, titulo: t, url: dataUrl(a), propia: !!(a && a.propio) }); }
    return { ok: true, imagenes: out };
  });
  app.put('/api/ajustes/imagenes/:clave', { preHandler: requiere('admin.taller') }, async (req, reply) => {
    try { await guardarArchivo(req.tenant, req.params.clave, (req.body || {}).imagen, req.user.id); } catch (e) { return reply.code(400).send({ ok: false, error: e.message }); }
    await auditar(req.tenant.id, req.user.id, 'ajustes_cambio', { seccion: 'Imagen: ' + IMAGENES[req.params.clave] });
    return { ok: true };
  });
  app.delete('/api/ajustes/imagenes/:clave', { preHandler: requiere('admin.taller') }, async (req, reply) => {
    if (!IMAGENES[req.params.clave]) return reply.code(404).send({ ok: false, error: 'No existe' });
    await borrarArchivo(req.tenant, req.params.clave);
    await auditar(req.tenant.id, req.user.id, 'ajustes_cambio', { seccion: 'Imagen quitada: ' + IMAGENES[req.params.clave] });
    return { ok: true };
  });
}
