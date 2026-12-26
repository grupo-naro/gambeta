import { BusinessRule } from '../utils/errors.js';
import { sumarDias } from '../utils/tz.js';

export type MonedaGasto = 'ARS' | 'USD';

/** Lo que vale un gasto en pesos: en dólares, el monto por la cotización de compra (a centavos). */
export function gastoEnPesos(moneda: MonedaGasto, monto: number, cotizacion: number | null): number {
  if (moneda === 'ARS') return monto;
  if (cotizacion == null || !(cotizacion > 0)) throw BusinessRule('Un gasto en dólares necesita la cotización del dólar de compra');
  return Math.round(monto * cotizacion * 100) / 100;
}

/** El lunes de la semana (lunes a domingo) a la que pertenece una fecha 'YYYY-MM-DD'. */
export function lunesDe(fecha: string): string {
  const [y, m, d] = fecha.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return sumarDias(fecha, -((dow + 6) % 7));
}

interface GastoResumible { fecha: string; moneda: MonedaGasto; monto: number; montoPesos: number }

/** Totales de una lista de gastos: en pesos, lo gastado en cada moneda y la suma de cada semana. */
export function resumirGastos(gastos: GastoResumible[]) {
  let total = 0, pesos = 0, dolares = 0;
  const porSemana = new Map<string, number>();
  for (const g of gastos) {
    total += g.montoPesos;
    if (g.moneda === 'ARS') pesos += g.monto; else dolares += g.monto;
    const lunes = lunesDe(g.fecha);
    porSemana.set(lunes, (porSemana.get(lunes) ?? 0) + g.montoPesos);
  }
  const redondear = (n: number) => Math.round(n * 100) / 100;
  const semanas = [...porSemana.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([desde, t]) => ({ desde, hasta: sumarDias(desde, 6), total: redondear(t) }));
  return { total: redondear(total), pesos: redondear(pesos), dolares: redondear(dolares), semanas };
}
