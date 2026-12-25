import type { MedioPago } from './types';

/** Un mes ('YYYY-MM') de una clase: su monto (propio o el de la clase), lo cobrado y los pagos para poder anularlos. */
export interface MesBloqueo {
  mes: string; monto: number; propio: boolean; pagado: number; saldo: number;
  cobros: { id: string; monto: number; medio: MedioPago }[];
}
export interface MesesBloqueo { valor: number | null; meses: MesBloqueo[] }

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** '2030-05' → "Mayo 2030". */
export function etiquetaMes(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  return `${MESES[m - 1]} ${y}`;
}

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

export type EstadoMes = { tipo: 'pago' | 'parcial' | 'no-pago' | 'sin-cargo'; texto: string };

/** Cómo se ve cada mes: sin cargo (monto 0), pagado, parcial (debe el resto) o no pagó. */
export function estadoMes(m: Pick<MesBloqueo, 'monto' | 'pagado' | 'saldo'>): EstadoMes {
  if (m.monto <= 0) return { tipo: 'sin-cargo', texto: 'Sin cargo' };
  if (m.saldo <= 0) return { tipo: 'pago', texto: 'Pagado' };
  if (m.pagado > 0) return { tipo: 'parcial', texto: `Debe ${money(m.saldo)} (pagó ${money(m.pagado)})` };
  return { tipo: 'no-pago', texto: 'No pagó' };
}

/** Los primeros `cantidad` meses de la lista desde `mesActual` (inclusive), en orden: para "poner $X a los próximos N meses". */
export function mesesParaCarga(meses: Pick<MesBloqueo, 'mes'>[], mesActual: string, cantidad: number): string[] {
  return meses.map((x) => x.mes).filter((x) => x >= mesActual).sort().slice(0, Math.max(0, cantidad));
}
