// Catálogo de permisos. Cada módulo declara los suyos; los roles los combinan.
export const PERMISOS = {
  'avisos.ver': 'Ver el centro de avisos',
  'avisos.resolver': 'Marcar avisos como hechos o reabrirlos',
  'avisos.acciones': 'Usar los botones de acción de los avisos (asignar albarán, presupuestos, reactivar IA…)',
  'avisos.push': 'Recibir notificaciones de avisos urgentes en el móvil',
  'taller.ver_todo': 'Ver todos los coches del taller',
  'taller.mis_coches': 'Ver los coches asignados a uno mismo',
  'taller.ver_clientes': 'Ver nombre del cliente en las OT',
  'taller.ver_parados': 'Ver coches parados / esperando presupuesto o recambio',
  'taller.fotos': 'Subir y ver las fotos y vídeos de las OT',
  'taller.fotos_borrar': 'Borrar fotos y vídeos de cualquiera (queda en el historial)',
  'taller.fotos_enviar': 'Enviar fotos y vídeos al cliente por WhatsApp',
  'taller.docs_enviar': 'Enviar al cliente por WhatsApp sus documentos (OR, presupuesto, albarán, factura) desde la ficha de la OT',
  'tiempos.fichar': 'Fichar los trabajos propios (empezar y parar en cada coche)',
  'tiempos.ver_todo': 'Ver los tiempos de todo el taller (por mecánico y por OT)',
  'tiempos.corregir': 'Corregir fichajes: añadir, cambiar horas o anular (queda en el historial)',
  'indicadores.ver': 'Ver los indicadores de taller (ocupación, eficiencia, productividad, OT con desvío, facturación de mano de obra)',
  'indicadores.config': 'Configurar los indicadores (objetivo, precio/hora, mecánicos incluidos, ausencias, coste de personal, informe mensual)',
  'jornada.fichar': 'Fichar la jornada (entrada, pausas y salida)',
  'jornada.ver_propio': 'Ver su propio registro de jornada y responder a las correcciones',
  'jornada.ver_todos': 'Ver la jornada de todos (quién está dentro, incidencias, informes)',
  'jornada.corregir': 'Corregir la jornada (altas, cambios y anulaciones con motivo)',
  'jornada.exportar': 'Exportar el registro de jornada (PDF y Excel)',
  'jornada.inspeccion': 'Dar y revocar accesos a la Inspección de Trabajo',
  'jornada.config': 'Configurar el registro de jornada (activar, horarios, tablet, ubicación)',
  'asistente.ver': 'Ver el estado del asistente de WhatsApp y sus contactos especiales',
  'asistente.cambiar': 'Activar o desactivar la IA total y dar de alta o baja contactos especiales',
  'personal.gestionar': 'Enviar comunicados y documentos a la plantilla (nóminas, contratos, RGPD…), pedir firmas y ver quién ha leído y firmado',
  'biblioteca.gestionar': 'Ordenar los documentos del taller: cambiar y quitar los que haya subido cualquiera',
  'economia.ver': 'Ver la economía del taller (ventas, márgenes, coste de personal, clientes, proveedores, cobros y pagos). Además, solo las personas elegidas en Economía → Ajustes',
  'gestion.ver': 'Gestión: consultar clientes, vehículos, OT, presupuestos, albaranes y facturas (copia de GemiCar)',
  'gestion.editar': 'Gestión: crear y cambiar clientes, vehículos, OT y presupuestos de la app',
  'admin.usuarios': 'Gestionar usuarios, PIN y roles',
  'admin.historial': 'Ver el historial de cambios (quién ha hecho qué y cuándo)',
  'admin.actualizar': 'Actualizar la app del servidor a la última versión y forzar la recarga en todos los dispositivos',
  'admin.vigilante': 'Configurar el Vigilante IA (sectores, modelo de IA, topes de gasto y avisos silenciados)',
  'admin.taller': 'Configurar el taller (horario, situaciones, integraciones)'
};

// Roles que se crean por defecto en cada taller nuevo
export const ROLES_BASE = [
  { clave: 'admin', nombre: 'Administración', permisos: ['*'] },
  { clave: 'oficina', nombre: 'Oficina', permisos: ['gestion.ver', 'gestion.editar', 'indicadores.ver', 'personal.gestionar', 'biblioteca.gestionar', 'avisos.*', 'asistente.*', 'tiempos.*', 'jornada.fichar', 'jornada.ver_propio', 'jornada.ver_todos', 'jornada.corregir', 'taller.ver_todo', 'taller.mis_coches', 'taller.ver_clientes', 'taller.ver_parados', 'taller.fotos', 'taller.fotos_borrar', 'taller.fotos_enviar', 'taller.docs_enviar'] },
  { clave: 'mecanico', nombre: 'Mecánico', permisos: ['taller.mis_coches', 'taller.ver_todo', 'taller.fotos', 'tiempos.fichar', 'jornada.fichar', 'jornada.ver_propio'] }
];

export function tiene(permisos, p) {
  if (!Array.isArray(permisos)) return false;
  if (permisos.includes('*') || permisos.includes(p)) return true;
  const mod = p.split('.')[0];
  return permisos.includes(mod + '.*');
}
