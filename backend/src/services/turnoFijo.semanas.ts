import { fijarMontoEnLote } from './semanas.lote.js';
import { prisma } from '../db/prisma.js';
import { BadRequest, BusinessRule, NotFound } from '../utils/errors.js';
import { getEnv } from '../config/env.js';
import { dayOfWeekInTz, hoyEnTz, instanteDeJornada, minutoDeJornada, sumarDias } from '../utils/tz.js';
import { configService } from './config.service.js';
import { precioDeRango } from './precio.service.js';
import { fijoVigenteEn } from './turnoFijo.vigencia.js';
import { turnoFijoService } from './turnoFijo.service.js';
import { cobroService } from './cobro.service.js';
import { cobroRepo } from '../repositories/cobro.repo.js';
import { sheetsSync } from './sheets/sheetsSync.service.js';
import { ymdEnTz } from './sheets/sheetsData.js';

/**
 * Cobro por semana de un turno fijo (sin abono mensual): cada fecha tiene su monto y sus pagos.
 *
 * No hay tablas nuevas: cada semana ES la reserva de ese día. Hasta que se toca (se le cambia el monto
 * o se la cobra) la semana es solo la plantilla del fijo y vale el precio de la cancha; al tocarla se
 * crea la reserva (la misma que crea Hoy al cobrar un fijo) y su monto y sus cobros son los de una
 * reserva cualquiera, así que entran en la caja y en el dashboard como un turno más.
 */

const plata = (n: number) => '$' + n.toLocaleString('es-AR');
const MAX_DIAS = 366;
const CON_ABONO = 'Este turno fijo tiene abono mensual: se cobra con su abono, no por semana';
const CON_MES = 'Este turno fijo cobra por mes: se cobra en "Cobros por mes", no por semana';

export const turnoFijoSemanasService = {
  /**
   * Las semanas de un turno fijo: cada fecha de su día de la semana dentro de su período (y del rango
   * pedido; por defecto 4 semanas atrás y 4 adelante), con el monto, lo pagado y lo que falta.
   */
  async semanas(id: string, rango: { desde?: string; hasta?: string } = {}) {
    const tz = getEnv().TZ_NEGOCIO;
    const fijo = await prisma.turnoFijo.findUnique({ where: { id }, include: { cancha: true, excepciones: true } });
    if (!fijo) throw NotFound('TurnoFijo', id);
    const hoy = hoyEnTz(tz);
    const desde = rango.desde ?? sumarDias(hoy, -28);
    const hasta = rango.hasta ?? sumarDias(hoy, 28);
    if (desde > hasta) throw BadRequest('El rango está invertido');
    if (sumarDias(desde, MAX_DIAS) < hasta) throw BadRequest('El rango es demasiado largo (máximo un año)');

    const fechas: string[] = [];
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
      if (dayOfWeekInTz(f, tz) === fijo.diaSemana && fijoVigenteEn(fijo, f)) fechas.push(f);
    }
    if (fechas.length === 0) return { semanas: [] };

    const cfg = await configService.get();
    const esFinde = fijo.diaSemana === 0 || fijo.diaSemana === 6;
    const apertura = esFinde ? cfg.horaAperturaFinde : cfg.horaApertura;
    const iniMin = minutoDeJornada(fijo.horaInicio, apertura);
    const duracion = minutoDeJornada(fijo.horaFin, apertura) - iniMin;

    const inicios = fechas.map((f) => instanteDeJornada(f, iniMin, tz));
    const reservas = await prisma.reserva.findMany({
      where: { turnoFijoId: id, fechaInicio: { in: inicios } },
      select: { id: true, monto: true, fechaInicio: true },
    });
    const reservaDe = new Map(reservas.map((r) => [r.fechaInicio.getTime(), r]));
    const cobros = reservas.length
      ? await prisma.cobro.findMany({ where: { reservaId: { in: reservas.map((r) => r.id) } }, orderBy: { creadoEn: 'asc' } })
      : [];
    const liberadas = new Set(fijo.excepciones.map((e) => e.fecha.toISOString().slice(0, 10)));
    const conAbono = fijo.montoAbono != null || fijo.montoMensual != null;

    const semanas = fechas.map((f, i) => {
      const r = reservaDe.get(inicios[i].getTime());
      const delDia = r ? cobros.filter((c) => c.reservaId === r.id) : [];
      const pagado = delDia.reduce((acc, c) => acc + Number(c.monto), 0);
      // Con abono el turno ya está pagado por el período (sale en $0); sin abono vale lo de la reserva o, si
      // todavía no existe, el precio de la cancha.
      const monto = conAbono ? 0 : r ? Number(r.monto) : precioDeRango(fijo.cancha, f, fijo.horaInicio, duracion, cfg);
      return {
        fecha: f, liberada: liberadas.has(f), abono: conAbono, reservaId: r?.id ?? null,
        monto, pagado, saldo: Math.max(0, monto - pagado),
        cobros: delDia.map((c) => ({ id: c.id, monto: Number(c.monto), medio: c.medio })),
      };
    });
    return { semanas };
  },

  /** El fijo se materializa ese día (si no lo estaba) y la reserva queda con ese monto. No puede bajar de lo ya cobrado. */
  async fijarMonto(id: string, fecha: string, monto: number) {
    await asegurarSinAbono(id);
    const reserva = await turnoFijoService.materializar(id, fecha, { porStaff: true });
    if (reserva.estado === 'CANCELADA') throw BusinessRule('Esa semana está cancelada');
    const cobrado = await cobroRepo.sumByReserva(reserva.id);
    if (monto < cobrado) throw BusinessRule(`El monto no puede ser menor a lo ya cobrado esa semana (${plata(cobrado)})`);
    const upd = await prisma.reserva.update({ where: { id: reserva.id }, data: { monto } });
    sheetsSync.marcarSucio(ymdEnTz(upd.fechaInicio));
    return { fecha, monto: Number(upd.monto), reservaId: upd.id };
  },

  /** El mismo monto en varias semanas; las que no se pueden se informan sin abortar el resto. */
  async fijarMontoVarias(id: string, fechas: string[], monto: number) {
    await asegurarSinAbono(id);
    return fijarMontoEnLote(fechas, (f) => this.fijarMonto(id, f, monto));
  },

  /** "Pagó": un cobro de esa semana (en partes si hace falta), con su medio. No puede superar lo que falta. */
  async cobrar(id: string, fecha: string, input: { monto: number; medio: 'EFECTIVO' | 'TRANSFERENCIA' }, adminId: string | null) {
    await asegurarSinAbono(id);
    const reserva = await turnoFijoService.materializar(id, fecha, { porStaff: true });
    if (reserva.estado === 'CANCELADA') throw BusinessRule('Esa semana está cancelada');
    const monto = Number(reserva.monto);
    if (monto <= 0) throw BusinessRule('Poné primero el monto de esa semana');
    const saldo = Math.max(0, monto - (await cobroRepo.sumByReserva(reserva.id)));
    if (input.monto > saldo) throw BusinessRule(saldo === 0 ? 'La semana ya está paga por completo' : `El pago supera el saldo: faltan ${plata(saldo)}`);
    return cobroService.crear(reserva.id, input, adminId);
  },
};

async function asegurarSinAbono(id: string) {
  const fijo = await prisma.turnoFijo.findUnique({ where: { id }, select: { montoAbono: true, montoMensual: true, activo: true } });
  if (!fijo || !fijo.activo) throw NotFound('TurnoFijo', id);
  if (fijo.montoAbono != null) throw BusinessRule(CON_ABONO);
  if (fijo.montoMensual != null) throw BusinessRule(CON_MES);
}
