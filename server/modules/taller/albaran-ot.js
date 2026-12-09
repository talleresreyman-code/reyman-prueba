// OT de GemiCar a partir de la referencia de la app («1-A-261519» → serie A, número 261519).
// OFICINA2 la busca en GemiCar y, si es del mismo coche, la pone en Albaranes.idOT.
export function otGemicar(ref) {
  const m = /^\d+-([A-Z]{1,2})-(\d{1,9})$/.exec(String(ref || '').trim().toUpperCase());
  return m ? { ref: m[0], serie: m[1], numero: Number(m[2]) } : null;
}
