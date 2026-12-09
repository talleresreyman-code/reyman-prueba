// Configuración inicial de un taller (situaciones de GemiCar de Talleres Reyman). Se puede cambiar por taller.
export const CONFIG_BASE = {
  marca: { color: '#005898', oscuro: '#1F2732', nombreCorto: 'REYMAN' },
  horario: { lj: [8, 16], v: [8, 15], visperas: 15, zona: 'Europe/Madrid' },
  taller: {
    situaciones: {
      "1": ["00 FICHAJES", "#C0C0C0"], "2": ["01 PEND. CONFIRMAR CITA", "#2CD334"], "3": ["02 PEND. CONFIRMAR FECHA", "#8080C0"],
      "4": ["03 CITA CONFIRMADA", "#008080"], "5": ["03 CITA CONFIRMADA", "#004080"], "6": ["04 HACER PRESUPUESTO", "#D26F33"],
      "7": ["05 EN REPARACIÓN", "#008000"], "8": ["051 EN REP BRYHAN", "#00C462"], "9": ["052 EN REP ALEX", "#5F9D40"],
      "10": ["053 EN REP JOSE", "#36A939"], "11": ["053 EN REP ANGEL", "#85C24E"], "12": ["06 PARADO / PRESUPUESTO", "#8A8A8A"],
      "13": ["07 ESPERA RECAMBIO", "#808080"], "14": ["08 EN PRUEBA / LAVADO", "#FF80C0"], "15": ["09 ACABADO / AVISAR", "#B000B0"],
      "16": ["10 ACABADO / ENTREGAR", "#800080"], "17": ["11 FACTURAR FIN DE MES", "#5E005E"], "18": ["12 FACTURAR S92", "#800040"],
      "19": ["13 POSTVENTA", "#FF0080"], "20": ["14 PRE ENVIADO", "#C16100"], "21": ["141 PRE NO ACEPTADO", "#804000"],
      "22": ["041 REV PRESUPUESTO", "#E08A2E"], "23": ["15 VEHÍCULOS TALLER", "#00AEAE"], "24": ["16 CERRADOS", "#000000"],
      "25": ["03 CITA CONFIRMADA", "#346969"], "26": ["061 VEH PARADO/ PRESU ENVIADO", "#8C8C8C"], "27": ["081 TREND CARS / INFORME", "#0E7490"]
    },
    grupos: [
      { k: 'rep', t: 'En reparación', s: ['7', '8', '9', '10', '11'] },
      { k: 'par', t: 'Parados', s: ['6', '12', '13', '22', '26'], parados: true },
      { k: 'pru', t: 'En prueba / lavado', s: ['14'] },
      { k: 'trend', t: 'Trend Cars / informe', s: ['27'], fuera: true }, // no está en el taller: solo carga de oficina (informe)
      { k: 'aca', t: 'Acabados', s: ['15', '16'] },
      { k: 'hoy', t: 'Entran hoy', s: ['2', '3', '4', '5', '25'], hoy: true }
    ]
  }
};
