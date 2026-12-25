import { prisma } from '../db/prisma.js';

/** Los montos propios de los meses de una clase ('YYYY-MM' → monto). Un mes sin fila vale el valor de la clase. */
export async function montosDeMeses(bloqueoId: string): Promise<Map<string, number>> {
  const filas = await prisma.bloqueoMesMonto.findMany({ where: { bloqueoId } });
  return new Map(filas.map((f) => [f.mes.toISOString().slice(0, 7), Number(f.monto)]));
}

/** Lo que vale un mes: su monto propio si lo tiene, si no el valor mensual de la clase. */
export function montoDelMes(valor: number | null, propios: Map<string, number>, mes: string): number {
  return propios.get(mes) ?? valor ?? 0;
}
