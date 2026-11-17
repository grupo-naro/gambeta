import { AppError } from '../utils/errors.js';

export interface ResultadoLote {
  guardadas: string[];
  omitidas: { fecha: string; motivo: string }[];
}

/**
 * Aplica el mismo monto a varias semanas, una por una. Una semana que no se puede (tiene cobrado más
 * que el monto nuevo, no cae en el día, está cancelada…) se informa en `omitidas` y NO aborta las demás:
 * la clienta carga "65000 a las próximas 4 semanas" y no quiere perder las 3 buenas por una mala.
 */
export async function fijarMontoEnLote(fechas: string[], fijarUna: (fecha: string) => Promise<unknown>): Promise<ResultadoLote> {
  const r: ResultadoLote = { guardadas: [], omitidas: [] };
  for (const fecha of fechas) {
    try { await fijarUna(fecha); r.guardadas.push(fecha); }
    catch (e) {
      if (!(e instanceof AppError)) throw e;
      r.omitidas.push({ fecha, motivo: e.message });
    }
  }
  return r;
}
