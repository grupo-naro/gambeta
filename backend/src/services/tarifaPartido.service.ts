import { prisma } from '../db/prisma.js';
import { NotFound } from '../utils/errors.js';

type Fila = { id: string; motivo: string; tipo: string; jugadores: number; monto: unknown };
const salida = (t: Fila) => ({ id: t.id, motivo: t.motivo, tipo: t.tipo, jugadores: t.jugadores, monto: Number(t.monto) });

/** Lista de precios por partido de torneos, ligas y cancha abierta. */
export const tarifaPartidoService = {
  async listar() {
    const filas = await prisma.tarifaPartido.findMany({ orderBy: [{ motivo: 'asc' }, { tipo: 'asc' }, { jugadores: 'asc' }] });
    return filas.map(salida);
  },

  /** Pone el precio de (motivo, deporte, tamaño); si ya existía lo corrige. */
  async poner(i: { motivo: 'TORNEO' | 'CANCHA_ABIERTA'; tipo: string; jugadores: number; monto: number }) {
    const clave = { motivo: i.motivo, tipo: i.tipo, jugadores: i.jugadores };
    const t = await prisma.tarifaPartido.upsert({ where: { motivo_tipo_jugadores: clave }, create: { ...clave, monto: i.monto }, update: { monto: i.monto } });
    return salida(t);
  },

  async eliminar(id: string) {
    if (!(await prisma.tarifaPartido.findUnique({ where: { id }, select: { id: true } }))) throw NotFound('TarifaPartido', id);
    await prisma.tarifaPartido.delete({ where: { id } });
  },
};
