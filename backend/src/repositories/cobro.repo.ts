import { Prisma } from '../db/client.js';
import { prisma } from '../db/prisma.js';

export const cobroRepo = {
  create: (data: Prisma.CobroUncheckedCreateInput, tx?: Prisma.TransactionClient) =>
    (tx ?? prisma).cobro.create({ data }),
  listByReserva: (reservaId: string) =>
    prisma.cobro.findMany({
      where: { reservaId },
      orderBy: { creadoEn: 'asc' },
      include: { registradoPor: { select: { nombre: true } } },
    }),
  listByTurnoFijo: (turnoFijoId: string) =>
    prisma.cobro.findMany({
      where: { turnoFijoId },
      orderBy: { creadoEn: 'asc' },
      include: { registradoPor: { select: { nombre: true } } },
    }),
  /** `mes` ('YYYY-MM') filtra a un mes de un entrenamiento recurrente. */
  listByBloqueo: (bloqueoId: string, mes?: string) =>
    prisma.cobro.findMany({
      where: { bloqueoId, ...(mes ? { bloqueoMes: new Date(mes + '-01T00:00:00.000Z') } : {}) },
      orderBy: { creadoEn: 'asc' },
      include: { registradoPor: { select: { nombre: true } } },
    }),
  /** Los cobros de los meses de una clase entre dos meses ('YYYY-MM'), inclusive. */
  listByBloqueoMeses: (bloqueoId: string, desde: string, hasta: string) =>
    prisma.cobro.findMany({
      where: { bloqueoId, bloqueoMes: { gte: new Date(desde + '-01T00:00:00.000Z'), lte: new Date(hasta + '-01T00:00:00.000Z') } },
      orderBy: { creadoEn: 'asc' },
    }),
  /** Los cobros de los meses de un turno fijo con cobro mensual, entre dos meses ('YYYY-MM') inclusive. */
  listByTurnoFijoMeses: (turnoFijoId: string, desde: string, hasta: string) =>
    prisma.cobro.findMany({
      where: { turnoFijoId, turnoFijoMes: { gte: new Date(desde + '-01T00:00:00.000Z'), lte: new Date(hasta + '-01T00:00:00.000Z') } },
      orderBy: { creadoEn: 'asc' },
    }),
  /** Lo cobrado de cada mes ('YYYY-MM' → monto) de un turno fijo con cobro mensual. */
  sumByTurnoFijoPorMes: async (turnoFijoId: string) => {
    const rows = await prisma.cobro.groupBy({ by: ['turnoFijoMes'], where: { turnoFijoId, turnoFijoMes: { not: null } }, _sum: { monto: true } });
    return new Map(rows.map((r) => [(r.turnoFijoMes as Date).toISOString().slice(0, 7), Number(r._sum.monto ?? 0)]));
  },
  /** Lo cobrado de cada mes ('YYYY-MM' → monto) de un entrenamiento recurrente. */
  sumByBloqueoPorMes: async (bloqueoId: string) => {
    const rows = await prisma.cobro.groupBy({ by: ['bloqueoMes'], where: { bloqueoId, bloqueoMes: { not: null } }, _sum: { monto: true } });
    return new Map(rows.map((r) => [(r.bloqueoMes as Date).toISOString().slice(0, 7), Number(r._sum.monto ?? 0)]));
  },
  /** Los cobros de las semanas de un bloqueo recurrente (por la fecha que pagan) entre dos fechas, inclusive. */
  listByBloqueoFechas: (bloqueoId: string, desde: string, hasta: string) =>
    prisma.cobro.findMany({
      where: { bloqueoId, bloqueoFecha: { gte: new Date(desde + 'T00:00:00.000Z'), lte: new Date(hasta + 'T00:00:00.000Z') } },
      orderBy: { creadoEn: 'asc' },
    }),
  /** Lo cobrado de cada semana ('YYYY-MM-DD' -> monto) de un bloqueo recurrente. */
  sumByBloqueoPorFecha: async (bloqueoId: string) => {
    const rows = await prisma.cobro.groupBy({ by: ['bloqueoFecha'], where: { bloqueoId, bloqueoFecha: { not: null } }, _sum: { monto: true } });
    return new Map(rows.map((r) => [(r.bloqueoFecha as Date).toISOString().slice(0, 10), Number(r._sum.monto ?? 0)]));
  },
  sumByBloqueos: async (ids: string[]) => {
    if (ids.length === 0) return new Map<string, number>();
    const rows = await prisma.cobro.groupBy({ by: ['bloqueoId'], where: { bloqueoId: { in: ids } }, _sum: { monto: true } });
    return new Map(rows.map((r) => [r.bloqueoId as string, Number(r._sum.monto ?? 0)]));
  },
  sumByTurnoFijo: async (turnoFijoId: string) => {
    const r = await prisma.cobro.aggregate({ where: { turnoFijoId }, _sum: { monto: true } });
    return Number(r._sum.monto ?? 0);
  },
  /** Cobrado por fijo, para una lista de fijos de una sola vez (evita una consulta por fila). */
  sumByTurnoFijos: async (ids: string[]) => {
    if (ids.length === 0) return new Map<string, number>();
    const rows = await prisma.cobro.groupBy({ by: ['turnoFijoId'], where: { turnoFijoId: { in: ids } }, _sum: { monto: true } });
    return new Map(rows.map((r) => [r.turnoFijoId as string, Number(r._sum.monto ?? 0)]));
  },
  findById: (id: string) => prisma.cobro.findUnique({ where: { id } }),
  remove: (id: string) => prisma.cobro.delete({ where: { id } }),
  sumByReserva: async (reservaId: string) => {
    const r = await prisma.cobro.aggregate({ where: { reservaId }, _sum: { monto: true } });
    return Number(r._sum.monto ?? 0);
  },
  listRange: (start: Date, end: Date) =>
    prisma.cobro.findMany({
      where: { creadoEn: { gte: start, lt: end } },
      orderBy: { creadoEn: 'desc' },
      include: {
        registradoPor: { select: { nombre: true } },
        reserva: { select: { cancha: { select: { id: true, nombre: true } }, cliente: { select: { nombre: true } } } },
        suscripcion: { select: { cliente: { select: { nombre: true } } } },
        turnoFijo: { select: { clienteNombre: true } },
        bloqueo: { select: { nota: true, cancha: { select: { nombre: true } } } },
        sponsor: { select: { nombre: true } },
      },
    }),
};
