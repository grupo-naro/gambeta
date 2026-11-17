import { addDias } from './fecha';

/** Una semana (una fecha) de un turno fijo o de un bloqueo recurrente: su monto, lo pagado y sus pagos. */
export interface SemanaCobro {
  /** 'YYYY-MM-DD' */
  fecha: string;
  liberada: boolean;
  /** Solo en turnos fijos: ya tiene abono mensual y no se cobra por semana. */
  abono?: boolean;
  /** null = todavía no se le puso monto (bloqueos). */
  monto: number | null;
  pagado: number;
  saldo: number;
  cobros: { id: string; monto: number; medio: 'EFECTIVO' | 'TRANSFERENCIA' }[];
}

export type EstadoSemana =
  | { tipo: 'liberada'; texto: string }
  | { tipo: 'abono'; texto: string }
  | { tipo: 'sin-monto'; texto: string }
  | { tipo: 'pago'; texto: string }
  | { tipo: 'parcial'; texto: string }
  | { tipo: 'no-pago'; texto: string };

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Cómo está una semana: pagó, no pagó, pagó una parte, sin monto, liberada o cubierta por el abono. */
export function estadoSemana(s: SemanaCobro): EstadoSemana {
  if (s.liberada) return { tipo: 'liberada', texto: 'Liberada' };
  if (s.abono) return { tipo: 'abono', texto: 'Cubierta por el abono' };
  if (s.monto == null || s.monto <= 0) return { tipo: 'sin-monto', texto: 'Sin monto' };
  if (s.saldo <= 0) return { tipo: 'pago', texto: 'Pagó' };
  if (s.pagado > 0) return { tipo: 'parcial', texto: `Pagó ${money(s.pagado)} · debe ${money(s.saldo)}` };
  return { tipo: 'no-pago', texto: 'No pagó' };
}

/** Se puede tocar el monto y cobrar: no está liberada ni cubierta por el abono. */
export const semanaEditable = (s: SemanaCobro): boolean => !s.liberada && !s.abono;

/** "2026-11-11" → "mié 11/11". La fecha es un rótulo sin hora: el día de la semana se calcula en UTC. */
export function etiquetaSemana(ymd: string): string {
  const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  const [y, m, d] = ymd.split('-').map(Number);
  return `${DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

/** El período que se mira alrededor de un día: 4 semanas atrás y 4 adelante. */
export function ventanaSemanas(centro: string): { desde: string; hasta: string } {
  return { desde: addDias(centro, -28), hasta: addDias(centro, 28) };
}

/** Cuántas semanas debe plata (con monto y saldo pendiente), para avisarlo arriba de la lista. */
export function semanasConDeuda(semanas: SemanaCobro[]): number {
  return semanas.filter((s) => semanaEditable(s) && s.monto != null && s.saldo > 0).length;
}

/**
 * Las fechas a las que aplicar "el mismo monto a las próximas N semanas": desde `desde` (inclusive), en
 * orden, saltando las liberadas, las cubiertas por abono y las que ya están pagas por completo.
 */
export function fechasParaCarga(semanas: SemanaCobro[], desde: string, cantidad: number): string[] {
  const yaPaga = (s: SemanaCobro) => (s.monto ?? 0) > 0 && s.pagado > 0 && s.saldo <= 0;
  return semanas
    .filter((s) => s.fecha >= desde && semanaEditable(s) && !yaPaga(s))
    .map((s) => s.fecha)
    .sort()
    .slice(0, Math.max(0, cantidad));
}
