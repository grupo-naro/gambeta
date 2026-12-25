import { fijarMontoEnLote } from './semanas.lote.js';
import { prisma } from '../db/prisma.js';
import { BadRequest, BusinessRule, NotFound } from '../utils/errors.js';
import { getEnv } from '../config/env.js';
import { hoyEnTz } from '../utils/tz.js';
import { mesEnPeriodo, sumarMeses } from '../utils/meses.js';
import { cobroRepo } from '../repositories/cobro.repo.js';
import { adminUserRepo } from '../repositories/adminUser.repo.js';

/**
 * Cobro por mes de un turno fijo: cada mes del período tiene su monto (el valor mensual del fijo o uno
 * propio) y sus pagos. Es el mismo esquema que la academia. Los turnos del fijo salen en $0: lo que se debe
 * es el mes. Los pagos son cobros del fijo con `turnoFijoMes`, y en la caja cuentan como abono.
 */

const plata = (n: number) => '$' + n.toLocaleString('es-AR');

/** Los montos propios de los meses de un fijo ('YYYY-MM' → monto). */
export async function montosDeMesesFijo(turnoFijoId: string): Promise<Map<string, number>> {
  const filas = await prisma.turnoFijoMesMonto.findMany({ where: { turnoFijoId } });
  return new Map(filas.map((f) => [f.mes.toISOString().slice(0, 7), Number(f.monto)]));
}

async function cargar(id: string) {
  const f = await prisma.turnoFijo.findUnique({ where: { id } });
  if (!f) throw NotFound('TurnoFijo', id);
  if (f.montoMensual == null) throw BusinessRule('Este turno fijo no cobra por mes');
  return { fijo: f, valor: Number(f.montoMensual) };
}

function assertMes(f: { vigenciaDesde: Date | null; vigenciaHasta: Date | null }, mes: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw BadRequest('Mes inválido (YYYY-MM)');
  if (!mesEnPeriodo(f, mes)) throw BusinessRule('Ese mes está fuera del período del turno fijo');
}

export const turnoFijoMesesService = {
  /** Los meses del período del fijo entre dos meses ('YYYY-MM'; por defecto 5 atrás y 1 adelante). */
  async meses(id: string, rango: { desde?: string; hasta?: string } = {}) {
    const { fijo, valor } = await cargar(id);
    const hoyMes = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
    const desde = rango.desde ?? sumarMeses(hoyMes, -5);
    const hasta = rango.hasta ?? sumarMeses(hoyMes, 1);
    if (desde > hasta) throw BadRequest('El rango está invertido');
    if (sumarMeses(desde, 36) < hasta) throw BadRequest('El rango es demasiado largo (máximo 36 meses)');
    const [cobrado, propios, cobros] = await Promise.all([cobroRepo.sumByTurnoFijoPorMes(id), montosDeMesesFijo(id), cobroRepo.listByTurnoFijoMeses(id, desde, hasta)]);
    const meses = [];
    for (let m = desde; m <= hasta; m = sumarMeses(m, 1)) {
      if (!mesEnPeriodo(fijo, m)) continue;
      const pagado = cobrado.get(m) ?? 0;
      const monto = propios.get(m) ?? valor;
      meses.push({
        mes: m, monto, propio: propios.has(m), pagado, saldo: Math.max(0, monto - pagado),
        cobros: cobros.filter((c) => c.turnoFijoMes && c.turnoFijoMes.toISOString().slice(0, 7) === m).map((c) => ({ id: c.id, monto: Number(c.monto), medio: c.medio })),
      });
    }
    return { valor, meses };
  },

  /** El monto de un mes. No puede quedar por debajo de lo ya cobrado ese mes; 0 = sin cargo. */
  async fijarMonto(id: string, mes: string, monto: number) {
    const { fijo } = await cargar(id);
    assertMes(fijo, mes);
    const cobrado = (await cobroRepo.sumByTurnoFijoPorMes(id)).get(mes) ?? 0;
    if (monto < cobrado) throw BusinessRule(`El monto no puede ser menor a lo ya cobrado ese mes (${plata(cobrado)})`);
    const m = new Date(mes + '-01T00:00:00.000Z');
    const f = await prisma.turnoFijoMesMonto.upsert({
      where: { turnoFijoId_mes: { turnoFijoId: id, mes: m } },
      create: { turnoFijoId: id, mes: m, monto }, update: { monto },
    });
    return { mes, monto: Number(f.monto) };
  },

  /** El mismo monto en varios meses; los que no se pueden se informan sin abortar el resto (la clave va en `fecha`). */
  async fijarMontos(id: string, meses: string[], monto: number) {
    await cargar(id);
    return fijarMontoEnLote(meses, (m) => this.fijarMonto(id, m, monto));
  },

  /** "Pagó": un cobro del mes (en partes si hace falta), con su medio. No puede superar lo que falta. */
  async cobrar(id: string, mes: string, input: { monto: number; medio: 'EFECTIVO' | 'TRANSFERENCIA' }, adminId: string | null) {
    const { fijo, valor } = await cargar(id);
    assertMes(fijo, mes);
    const total = (await montosDeMesesFijo(id)).get(mes) ?? valor;
    if (total <= 0) throw BusinessRule('Ese mes está sin cargo: no hay nada que cobrar');
    const yaPagado = (await cobroRepo.sumByTurnoFijoPorMes(id)).get(mes) ?? 0;
    const saldo = Math.max(0, total - yaPagado);
    if (input.monto > saldo) throw BusinessRule(saldo === 0 ? 'El mes ya está pago por completo' : `El pago supera el saldo: faltan ${plata(saldo)}`);
    const adminExists = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
    const cobro = await cobroRepo.create({
      turnoFijoId: id, turnoFijoMes: new Date(mes + '-01T00:00:00.000Z'),
      monto: input.monto, medio: input.medio, origen: 'ABONO', registradoPorId: adminExists ? adminId : null,
    });
    const pagado = yaPagado + input.monto;
    return { cobro: { id: cobro.id, monto: Number(cobro.monto), medio: cobro.medio }, pagado, saldo: Math.max(0, total - pagado) };
  },
};
