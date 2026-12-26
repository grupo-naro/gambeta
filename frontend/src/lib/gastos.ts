export type MonedaGasto = 'ARS' | 'USD';

export interface Gasto {
  id: string; fecha: string; concepto: string; moneda: MonedaGasto;
  monto: number; cotizacion: number | null; montoPesos: number;
}
export interface ResumenGastos {
  total: number; pesos: number; dolares: number;
  semanas: { desde: string; hasta: string; total: number }[];
}
export interface GastosDelMes { gastos: Gasto[]; resumen: ResumenGastos; ultimaCotizacion: number | null }
export interface GastosDelAnio { anio: number; meses: { mes: string; total: number }[]; total: number }

/** Lo que vale un gasto en pesos; null si es en dólares y falta una cotización válida. */
export function pesosDeGasto(moneda: MonedaGasto, monto: number, cotizacion: number | null): number | null {
  if (moneda === 'ARS') return monto;
  if (cotizacion == null || !(cotizacion > 0)) return null;
  return Math.round(monto * cotizacion * 100) / 100;
}

/** Último día ('YYYY-MM-DD') del mes 'YYYY-MM'. */
export const ultimoDia = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  return ym + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
};

export const mesValido = (m: string | undefined): m is string => !!m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);

export function mesVecino(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
export function etiquetaMesGasto(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
}

/** '2030-05-06', '2030-05-12' → "6/5 al 12/5". */
export function etiquetaSemana(desde: string, hasta: string): string {
  const f = (s: string) => { const [, m, d] = s.split('-').map(Number); return `${d}/${m}`; };
  return `${f(desde)} al ${f(hasta)}`;
}
