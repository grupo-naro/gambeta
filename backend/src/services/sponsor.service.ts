import { prisma } from '../db/prisma.js';
import { BadRequest, BusinessRule, NotFound } from '../utils/errors.js';
import { getEnv } from '../config/env.js';
import { hoyEnTz } from '../utils/tz.js';
import { sumarMeses } from '../utils/meses.js';
import { fijarMontoEnLote } from './semanas.lote.js';
import { adminUserRepo } from '../repositories/adminUser.repo.js';
import { calcularAlertas, montoDelMes, vencimientoDe, type SponsorCalc } from './sponsor.calculo.js';

/**
 * Sponsors: marcas que pagan un canon mensual. Cada mes tiene su monto (el canon o uno propio) y sus pagos;
 * los pagos son Cobros con origen 'SPONSOR' y `sponsorMes`, así que entran a la caja.
 */

const plata = (n: number) => '$' + n.toLocaleString('es-AR');
const ym = (d: Date) => d.toISOString().slice(0, 7);
const mesDate = (mes: string) => new Date(mes + '-01T00:00:00.000Z');

type SponsorRow = { id: string; nombre: string; contacto: string | null; descripcion: string | null; montoMensual: unknown; diaVencimiento: number; desde: Date; hasta: Date | null };
const toDTO = (s: SponsorRow) => ({
  id: s.id, nombre: s.nombre, contacto: s.contacto, descripcion: s.descripcion, montoMensual: Number(s.montoMensual),
  diaVencimiento: s.diaVencimiento, desde: ym(s.desde), hasta: s.hasta ? ym(s.hasta) : null,
});

async function cargar(id: string) {
  const s = await prisma.sponsor.findUnique({ where: { id } });
  if (!s) throw NotFound('Sponsor', id);
  return s;
}
const enContrato = (s: { desde: Date; hasta: Date | null }, mes: string) => ym(s.desde) <= mes && (!s.hasta || mes <= ym(s.hasta));
function assertMes(s: { desde: Date; hasta: Date | null }, mes: string) {
  if (!enContrato(s, mes)) throw BusinessRule('Ese mes está fuera del contrato del sponsor');
}

async function cobradoPorMes(sponsorId: string) {
  const rows = await prisma.cobro.groupBy({ by: ['sponsorMes'], where: { sponsorId, sponsorMes: { not: null } }, _sum: { monto: true } });
  return new Map(rows.map((r) => [ym(r.sponsorMes as Date), Number(r._sum.monto ?? 0)]));
}
async function propiosDe(sponsorId: string) {
  const filas = await prisma.sponsorMesMonto.findMany({ where: { sponsorId } });
  return new Map(filas.map((f) => [ym(f.mes), Number(f.monto)]));
}

export const sponsorService = {
  async listar() {
    const rows = await prisma.sponsor.findMany({ orderBy: [{ nombre: 'asc' }, { creadoEn: 'asc' }] });
    return rows.map(toDTO);
  },

  async crear(i: { nombre: string; contacto?: string | null; descripcion?: string | null; montoMensual: number; diaVencimiento: number; desde: string; hasta?: string | null }) {
    const s = await prisma.sponsor.create({
      data: {
        nombre: i.nombre.trim(), contacto: i.contacto?.trim() || null, descripcion: i.descripcion?.trim() || null,
        montoMensual: i.montoMensual, diaVencimiento: i.diaVencimiento, desde: mesDate(i.desde), hasta: i.hasta ? mesDate(i.hasta) : null,
      },
    });
    return toDTO(s);
  },

  async editar(id: string, c: { nombre?: string; contacto?: string | null; descripcion?: string | null; montoMensual?: number; diaVencimiento?: number; desde?: string; hasta?: string | null }) {
    const s = await cargar(id);
    const desde = c.desde ?? ym(s.desde);
    const hasta = c.hasta === undefined ? (s.hasta ? ym(s.hasta) : null) : c.hasta;
    if (hasta && hasta < desde) throw BadRequest('El fin del contrato no puede ser anterior al inicio');
    // No se puede achicar el contrato y dejar afuera meses que ya tienen pagos.
    const pagos = [...(await cobradoPorMes(id)).entries()].filter(([, m]) => m > 0).map(([mes]) => mes);
    if (pagos.some((m) => m < desde || (hasta && m > hasta))) throw BusinessRule('Hay meses con pagos fuera de ese contrato: no se puede acortar hasta ahí');
    // Cambiar el canon no toca el pasado: los meses anteriores al actual sin monto propio se congelan con el canon viejo,
    // y los de ahora en adelante no pueden quedar por debajo de lo ya cobrado.
    const cambiaCanon = c.montoMensual !== undefined && c.montoMensual !== Number(s.montoMensual);
    if (cambiaCanon) {
      const mesActual = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
      const [propios, cobrado] = await Promise.all([propiosDe(id), cobradoPorMes(id)]);
      for (const [mes, pagado] of cobrado) {
        if (mes >= mesActual && !propios.has(mes) && pagado > c.montoMensual!) throw BusinessRule(`El canon no puede ser menor a lo ya cobrado en ${mes} (${plata(pagado)})`);
      }
      const congelar: string[] = [];
      for (let m = ym(s.desde) < sumarMeses(mesActual, -60) ? sumarMeses(mesActual, -60) : ym(s.desde); m < mesActual; m = sumarMeses(m, 1)) {
        if (enContrato(s, m) && !propios.has(m)) congelar.push(m);
      }
      await prisma.sponsorMesMonto.createMany({ data: congelar.map((m) => ({ sponsorId: id, mes: mesDate(m), monto: s.montoMensual as never })), skipDuplicates: true });
    }
    const u = await prisma.sponsor.update({
      where: { id },
      data: {
        ...(c.nombre !== undefined ? { nombre: c.nombre.trim() } : {}),
        ...(c.contacto !== undefined ? { contacto: c.contacto?.trim() || null } : {}),
        ...(c.descripcion !== undefined ? { descripcion: c.descripcion?.trim() || null } : {}),
        ...(c.montoMensual !== undefined ? { montoMensual: c.montoMensual } : {}),
        ...(c.diaVencimiento !== undefined ? { diaVencimiento: c.diaVencimiento } : {}),
        desde: mesDate(desde), hasta: hasta ? mesDate(hasta) : null,
      },
    });
    return toDTO(u);
  },

  /** Solo un sponsor sin pagos: con pagos se da de baja con la fecha de fin del contrato. */
  async eliminar(id: string) {
    await cargar(id);
    if ((await prisma.cobro.count({ where: { sponsorId: id } })) > 0) throw BusinessRule('Este sponsor tiene pagos registrados: en vez de eliminarlo, poné la fecha de fin del contrato');
    await prisma.sponsor.delete({ where: { id } });
    return { ok: true };
  },

  /** Los meses del contrato entre dos meses ('YYYY-MM'; por defecto 5 atrás y 1 adelante): monto, pagado, saldo y vencimiento. */
  async meses(id: string, rango: { desde?: string; hasta?: string } = {}) {
    const s = await cargar(id);
    const hoyMes = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
    const desde = rango.desde ?? sumarMeses(hoyMes, -5);
    const hasta = rango.hasta ?? sumarMeses(hoyMes, 1);
    if (desde > hasta) throw BadRequest('El rango está invertido');
    if (sumarMeses(desde, 36) < hasta) throw BadRequest('El rango es demasiado largo (máximo 36 meses)');
    const [cobrado, propios, cobros] = await Promise.all([
      cobradoPorMes(id), propiosDe(id),
      prisma.cobro.findMany({ where: { sponsorId: id, sponsorMes: { gte: mesDate(desde), lte: mesDate(hasta) } }, orderBy: { creadoEn: 'asc' } }),
    ]);
    const valor = Number(s.montoMensual);
    const meses = [];
    for (let mes = desde; mes <= hasta; mes = sumarMeses(mes, 1)) {
      if (!enContrato(s, mes)) continue;
      const monto = montoDelMes({ montoMensual: valor, propios }, mes);
      const pagado = cobrado.get(mes) ?? 0;
      meses.push({
        mes, monto, propio: propios.has(mes), pagado, saldo: Math.max(0, monto - pagado), vencimiento: vencimientoDe(mes, s.diaVencimiento),
        cobros: cobros.filter((c) => c.sponsorMes && ym(c.sponsorMes) === mes).map((c) => ({ id: c.id, monto: Number(c.monto), medio: c.medio })),
      });
    }
    return { valor, meses };
  },

  /** El monto de un mes. No puede quedar por debajo de lo ya cobrado ese mes; 0 = sin cargo. */
  async fijarMonto(id: string, mes: string, monto: number) {
    const s = await cargar(id);
    assertMes(s, mes);
    const cobrado = (await cobradoPorMes(id)).get(mes) ?? 0;
    if (monto < cobrado) throw BusinessRule(`El monto no puede ser menor a lo ya cobrado ese mes (${plata(cobrado)})`);
    const f = await prisma.sponsorMesMonto.upsert({
      where: { sponsorId_mes: { sponsorId: id, mes: mesDate(mes) } },
      create: { sponsorId: id, mes: mesDate(mes), monto }, update: { monto },
    });
    return { mes, monto: Number(f.monto) };
  },

  /** El mismo monto en varios meses; los que no se pueden se informan sin abortar el resto (la clave va en `fecha`). */
  async fijarMontos(id: string, meses: string[], monto: number) {
    await cargar(id);
    return fijarMontoEnLote(meses, (m) => this.fijarMonto(id, m, monto));
  },

  /** "Pagó": un cobro del mes (en partes si hace falta). No puede superar lo que falta. */
  async cobrar(id: string, mes: string, input: { monto: number; medio: 'EFECTIVO' | 'TRANSFERENCIA' }, adminId: string | null) {
    const s = await cargar(id);
    assertMes(s, mes);
    const total = (await propiosDe(id)).get(mes) ?? Number(s.montoMensual);
    if (total <= 0) throw BusinessRule('Ese mes está sin cargo: no hay nada que cobrar');
    const yaPagado = (await cobradoPorMes(id)).get(mes) ?? 0;
    const saldo = Math.max(0, total - yaPagado);
    if (input.monto > saldo) throw BusinessRule(saldo === 0 ? 'El mes ya está pago por completo' : `El pago supera el saldo: faltan ${plata(saldo)}`);
    const adminExists = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
    const cobro = await prisma.cobro.create({
      data: { sponsorId: id, sponsorMes: mesDate(mes), monto: input.monto, medio: input.medio, origen: 'SPONSOR', registradoPorId: adminExists ? adminId : null },
    });
    const pagado = yaPagado + input.monto;
    return { cobro: { id: cobro.id, monto: Number(cobro.monto), medio: cobro.medio }, pagado, saldo: Math.max(0, total - pagado) };
  },

  /** Lo que hay que avisar hoy: meses con saldo vencidos o a 5 días de vencer. `hoy` solo se pasa en los tests. */
  async alertas(hoy: string = hoyEnTz(getEnv().TZ_NEGOCIO)) {
    const rows = await prisma.sponsor.findMany();
    const calc: SponsorCalc[] = await Promise.all(rows.map(async (s) => ({
      id: s.id, nombre: s.nombre, montoMensual: Number(s.montoMensual), diaVencimiento: s.diaVencimiento,
      desde: ym(s.desde), hasta: s.hasta ? ym(s.hasta) : null, propios: await propiosDe(s.id), cobrado: await cobradoPorMes(s.id),
    })));
    const alertas = calcularAlertas(calc, hoy);
    return {
      alertas,
      resumen: { cantidad: alertas.length, vencidos: alertas.filter((a) => a.vencido).length, saldo: alertas.reduce((t, a) => t + a.saldo, 0) },
    };
  },
};
