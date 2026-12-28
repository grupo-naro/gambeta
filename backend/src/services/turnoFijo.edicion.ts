import { BusinessRule } from '../utils/errors.js';
import { hhmmAMin, cierreMin } from '../utils/tz.js';

/**
 * Reglas puras para editar un turno fijo. Sin base de datos, para testearlas solas.
 *
 * Se edita lo que se cargó mal (cancha, día, horas, cliente, WhatsApp y, si tiene abono, su
 * período y su monto). Los PAGOS no se editan acá: viven en los cobros del fijo.
 */
export interface FijoEditable {
  canchaId: string;
  clienteNombre: string;
  whatsapp: string | null;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
  /** 'YYYY-MM-DD'. null si el fijo no tiene abono. */
  vigenciaDesde: string | null;
  vigenciaHasta: string | null;
  montoAbono: number | null;
  /** Valor de cada mes si el fijo cobra por mes; null en el resto. */
  montoMensual: number | null;
  /** Texto libre; '' o null = sin nota. */
  nota: string | null;
}

export type CambiosFijo = Partial<Omit<FijoEditable, 'whatsapp'>> & { whatsapp?: string };

/**
 * Devuelve el fijo con los cambios aplicados o lanza BusinessRule si el resultado no es válido.
 * Se valida el fijo RESULTANTE, no solo lo que llegó: cambiar solo la hora de fin tiene que
 * compararse con la hora de inicio que ya estaba.
 *
 * El monto del abono SÍ puede quedar por debajo de lo ya cobrado: cargarlo mal es un error
 * frecuente del recepcionista y tiene que poder corregirse. No se rechaza; el saldo queda en 0 y
 * el excedente se corrige anulando el cobro de más (ver `cobradoDeMas` en el servicio).
 */
export function aplicarEdicion(actual: FijoEditable, cambios: CambiosFijo): FijoEditable {
  // El período se edita siempre (un fijo por semana también lo tiene); el monto, solo si hay abono.
  if (cambios.montoAbono !== undefined && actual.montoAbono == null) {
    throw BusinessRule('Este turno fijo no tiene abono: no se puede editar su monto');
  }

  // Un fijo que cobra por semana puede pasar a cobro por mes mandando el valor mensual (y su período, que se
  // valida más abajo). Uno con abono no: primero hay que pasarlo a cobro por semana.
  if (cambios.montoMensual !== undefined && actual.montoMensual == null && actual.montoAbono != null) {
    throw BusinessRule('Este turno fijo tiene abono: pasalo primero a cobro por semana y después a cobro por mes');
  }

  const r: FijoEditable = { ...actual, ...Object.fromEntries(Object.entries(cambios).filter(([, v]) => v !== undefined)) };

  if (hhmmAMin(r.horaInicio) >= cierreMin(r.horaFin)) {
    throw BusinessRule('La hora de inicio debe ser anterior al fin');
  }
  if (r.vigenciaDesde && r.vigenciaHasta && r.vigenciaDesde > r.vigenciaHasta) {
    throw BusinessRule('El período está invertido');
  }
  // El período va con las dos fechas o ninguna; sin período solo puede quedar un fijo que cobra por semana.
  if ((r.vigenciaDesde == null) !== (r.vigenciaHasta == null)) throw BusinessRule('El período necesita las dos fechas (desde y hasta), o ninguna');
  if (r.montoAbono != null && r.vigenciaDesde == null) throw BusinessRule('Un turno fijo con abono necesita su período');
  if (r.montoMensual != null && r.vigenciaDesde == null) throw BusinessRule('Un turno fijo con cobro mensual necesita su período');
  return r;
}

/** ¿Cambió algo que mueve el turno en la grilla (cancha, día u horas)? */
export function cambiaElHorario(a: FijoEditable, b: FijoEditable): boolean {
  return a.canchaId !== b.canchaId || a.diaSemana !== b.diaSemana || a.horaInicio !== b.horaInicio || a.horaFin !== b.horaFin;
}

/** ¿Cambió el período del abono? */
export function cambiaElPeriodo(a: FijoEditable, b: FijoEditable): boolean {
  return a.vigenciaDesde !== b.vigenciaDesde || a.vigenciaHasta !== b.vigenciaHasta;
}
