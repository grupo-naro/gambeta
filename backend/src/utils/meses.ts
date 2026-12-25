/** Helpers de meses ('YYYY-MM') compartidos por la academia y los turnos fijos con cobro mensual. */

type Periodo = { vigenciaDesde: Date | null; vigenciaHasta: Date | null };
const ymdDe = (d: Date) => d.toISOString().slice(0, 10);

/** Último día ('YYYY-MM-DD') del mes 'YYYY-MM'. */
export function ultimoDiaDelMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return mes + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
}
/** Suma meses a un 'YYYY-MM'. */
export function sumarMeses(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
/** ¿El mes cae (aunque sea en parte) dentro del período? Sin fecha de un lado, ese lado no limita. */
export function mesEnPeriodo(b: Periodo, mes: string): boolean {
  if (b.vigenciaDesde && ymdDe(b.vigenciaDesde) > ultimoDiaDelMes(mes)) return false;
  if (b.vigenciaHasta && ymdDe(b.vigenciaHasta) < mes + '-01') return false;
  return true;
}
