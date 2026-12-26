import { prisma } from '../db/prisma.js';
import { NotFound } from '../utils/errors.js';
import { ultimoDiaDelMes } from '../utils/meses.js';
import { gastoEnPesos, resumirGastos, type MonedaGasto } from './gasto.calculo.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const dia = (s: string) => new Date(s + 'T00:00:00.000Z');

const toDTO = (g: { id: string; fecha: Date; concepto: string; moneda: MonedaGasto; monto: unknown; cotizacion: unknown; montoPesos: unknown }) => ({
  id: g.id, fecha: ymd(g.fecha), concepto: g.concepto, moneda: g.moneda,
  monto: Number(g.monto), cotizacion: g.cotizacion == null ? null : Number(g.cotizacion), montoPesos: Number(g.montoPesos),
});

export const gastoService = {
  /** Los gastos de un mes ('YYYY-MM') con su resumen (total en pesos, por moneda y por semana) y la última cotización usada. */
  async listar(mes: string) {
    const rows = await prisma.gasto.findMany({
      where: { fecha: { gte: dia(mes + '-01'), lte: dia(ultimoDiaDelMes(mes)) } },
      orderBy: [{ fecha: 'desc' }, { creadoEn: 'desc' }],
    });
    const gastos = rows.map(toDTO);
    const ultima = await prisma.gasto.findFirst({ where: { moneda: 'USD' }, orderBy: [{ fecha: 'desc' }, { creadoEn: 'desc' }], select: { cotizacion: true } });
    return { gastos, resumen: resumirGastos(gastos), ultimaCotizacion: ultima?.cotizacion == null ? null : Number(ultima.cotizacion) };
  },

  /** El total en pesos de cada mes de un año (los 12, en 0 si no hubo gastos). */
  async porMes(anio: number) {
    const rows = await prisma.gasto.findMany({ where: { fecha: { gte: dia(`${anio}-01-01`), lte: dia(`${anio}-12-31`) } }, select: { fecha: true, montoPesos: true } });
    const meses = Array.from({ length: 12 }, (_, i) => ({ mes: `${anio}-${String(i + 1).padStart(2, '0')}`, total: 0 }));
    for (const r of rows) meses[r.fecha.getUTCMonth()].total += Number(r.montoPesos);
    return { anio, meses: meses.map((m) => ({ ...m, total: Math.round(m.total * 100) / 100 })), total: Math.round(meses.reduce((s, m) => s + m.total, 0) * 100) / 100 };
  },

  async crear(input: { fecha: string; concepto: string; moneda: MonedaGasto; monto: number; cotizacion?: number }, adminId: string | null) {
    const cotizacion = input.moneda === 'USD' ? (input.cotizacion ?? null) : null;
    const g = await prisma.gasto.create({
      data: {
        fecha: dia(input.fecha), concepto: input.concepto.trim(), moneda: input.moneda, monto: input.monto, cotizacion,
        montoPesos: gastoEnPesos(input.moneda, input.monto, cotizacion),
        registradoPorId: adminId && (await prisma.adminUser.findUnique({ where: { id: adminId }, select: { id: true } })) ? adminId : null,
      },
    });
    return toDTO(g);
  },

  async editar(id: string, c: { fecha?: string; concepto?: string; moneda?: MonedaGasto; monto?: number; cotizacion?: number | null }) {
    const g = await prisma.gasto.findUnique({ where: { id } });
    if (!g) throw NotFound('Gasto', id);
    const moneda = c.moneda ?? g.moneda;
    const monto = c.monto ?? Number(g.monto);
    // Pasar a pesos descarta la cotización; en dólares se usa la nueva o la que ya tenía.
    const cotizacion = moneda === 'ARS' ? null : (c.cotizacion === undefined ? (g.cotizacion == null ? null : Number(g.cotizacion)) : c.cotizacion);
    const upd = await prisma.gasto.update({
      where: { id },
      data: {
        fecha: c.fecha ? dia(c.fecha) : undefined, concepto: c.concepto?.trim(), moneda, monto, cotizacion,
        montoPesos: gastoEnPesos(moneda, monto, cotizacion),
      },
    });
    return toDTO(upd);
  },

  async eliminar(id: string) {
    const g = await prisma.gasto.findUnique({ where: { id } });
    if (!g) throw NotFound('Gasto', id);
    await prisma.gasto.delete({ where: { id } });
    return { ok: true };
  },
};
