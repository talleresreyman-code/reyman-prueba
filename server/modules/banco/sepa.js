// Archivos SEPA para el banco (17/11/2026).
//  - Transferencias a proveedores: ISO 20022 pain.001.001.03 (el que admite Santander Empresas en «Ficheros»).
//  - (Pendiente) Adeudos directos a clientes: pain.008.001.02, cuando el taller tenga el identificador de acreedor.
export const limpiaIban = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export function ibanValido(s) {
  const i = limpiaIban(s);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(i)) return false;
  if (i.startsWith('ES') && i.length !== 24) return false;
  const r = (i.slice(4) + i.slice(0, 4)).replace(/[A-Z]/g, ch => String(ch.charCodeAt(0) - 55));
  let resto = 0;
  for (let k = 0; k < r.length; k += 7) resto = Number(String(resto) + r.slice(k, k + 7)) % 97;
  return resto === 1;
}
// SEPA solo admite letras latinas básicas y unos pocos signos
export const textoSepa = (s, max) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[ñÑ]/g, m => m === 'ñ' ? 'n' : 'N')
  .replace(/[^A-Za-z0-9/\-?:().,'+ ]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const x = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const imp = c => (Number(c) / 100).toFixed(2);

// r: { referencia, fecha_ejecucion, deudor: { nombre, cif, iban }, lineas: [{ beneficiario, iban, importe_cent, concepto, id }] }
export function xmlTransferencias(r) {
  const total = r.lineas.reduce((s, l) => s + Number(l.importe_cent), 0);
  const ahora = new Date().toISOString().slice(0, 19);
  const ref = textoSepa(r.referencia, 35);
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.001.001.03" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<CstmrCdtTrfInitn>
<GrpHdr><MsgId>${x(ref)}</MsgId><CreDtTm>${ahora}</CreDtTm><NbOfTxs>${r.lineas.length}</NbOfTxs><CtrlSum>${imp(total)}</CtrlSum>
<InitgPty><Nm>${x(textoSepa(r.deudor.nombre, 70))}</Nm><Id><OrgId><Othr><Id>${x(textoSepa(r.deudor.cif, 35).replace(/\s/g, ''))}</Id></Othr></OrgId></Id></InitgPty></GrpHdr>
<PmtInf><PmtInfId>${x(ref)}-1</PmtInfId><PmtMtd>TRF</PmtMtd><BtchBookg>true</BtchBookg><NbOfTxs>${r.lineas.length}</NbOfTxs><CtrlSum>${imp(total)}</CtrlSum>
<PmtTpInf><SvcLvl><Cd>SEPA</Cd></SvcLvl></PmtTpInf><ReqdExctnDt>${r.fecha_ejecucion}</ReqdExctnDt>
<Dbtr><Nm>${x(textoSepa(r.deudor.nombre, 70))}</Nm></Dbtr><DbtrAcct><Id><IBAN>${limpiaIban(r.deudor.iban)}</IBAN></Id></DbtrAcct>
<DbtrAgt><FinInstnId><Othr><Id>NOTPROVIDED</Id></Othr></FinInstnId></DbtrAgt><ChrgBr>SLEV</ChrgBr>
${r.lineas.map((l, i) => `<CdtTrfTxInf><PmtId><EndToEndId>${x(textoSepa(ref + '-' + (i + 1), 35))}</EndToEndId></PmtId><Amt><InstdAmt Ccy="EUR">${imp(l.importe_cent)}</InstdAmt></Amt>
<Cdtr><Nm>${x(textoSepa(l.beneficiario, 70))}</Nm></Cdtr><CdtrAcct><Id><IBAN>${limpiaIban(l.iban)}</IBAN></Id></CdtrAcct><RmtInf><Ustrd>${x(textoSepa(l.concepto, 140))}</Ustrd></RmtInf></CdtTrfTxInf>`).join('\n')}
</PmtInf>
</CstmrCdtTrfInitn>
</Document>
`;
}
