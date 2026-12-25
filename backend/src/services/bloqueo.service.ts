import { fijarMontoEnLote } from './semanas.lote.js';
import { montosDeMeses, montoDelMes } from './academia.meses.js';
import { prisma } from '../db/prisma.js';
import { BadRequest, BusinessRule, Conflict, NotFound } from '../utils/errors.js';
import { ocupacionService } from './ocupacion.service.js';
import { sheetsSync } from './sheets/sheetsSync.service.js';
import { dayOfWeekInTz, minutoDeJornada, hhmmAMin, cierreMin, hoyEnTz, sumarDias } from '../utils/tz.js';
import { vigenteEn } from './turnoFijo.vigencia.js';
import { getEnv } from '../config/env.js';
import { configService } from './config.service.js';
import { cobroRepo } from '../repositories/cobro.repo.js';
import { adminUserRepo } from '../repositories/adminUser.repo.js';

const plata = (n: number) => '$' + n.toLocaleString('es-AR');
const ymdDe = (d: Date) => d.toISOString().slice(0, 10);

type BloqueoMes = { vigenciaDesde: Date | null; vigenciaHasta: Date | null };

/** Último día ('YYYY-MM-DD') del mes 'YYYY-MM'. */
function ultimoDiaDelMes(mes: string): string {
  const [y, m] = mes.split('-').map(Number);
  return mes + '-' + String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0');
}
/** Suma meses a un 'YYYY-MM'. */
function sumarMeses(mes: string, n: number): string {
  const [y, m] = mes.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  return t.toISOString().slice(0, 7);
}
/** ¿El mes cae (aunque sea en parte) dentro del período del entrenamiento? */
function mesEnPeriodo(b: BloqueoMes, mes: string): boolean {
  if (b.vigenciaDesde && ymdDe(b.vigenciaDesde) > ultimoDiaDelMes(mes)) return false;
  if (b.vigenciaHasta && ymdDe(b.vigenciaHasta) < mes + '-01') return false;
  return true;
}
/** El valor de un entrenamiento recurrente es mensual: hay que decir qué mes, y que sea del período. */
function assertMes(b: BloqueoMes, mes: string | undefined): string {
  if (!mes) throw BusinessRule('Indicá el mes: el valor de un entrenamiento recurrente es mensual');
  if (!mesEnPeriodo(b, mes)) throw BusinessRule('Ese mes está fuera del período del entrenamiento');
  return mes;
}

/**
 * Los bloqueos recurrentes (ej. cancha abierta) cobran POR SEMANA: cada fecha tiene su monto y sus pagos.
 * La excepción es el entrenamiento CON valor mensual (la academia), que sigue cobrándose por mes.
 */
const esSemanal = (b: { recurrente: boolean; motivo: string; valor: unknown }) => b.recurrente && !(b.motivo === 'ENTRENAMIENTO' && b.valor != null);
const MAX_DIAS_SEMANAS = 366;

/** La fecha ('YYYY-MM-DD') tiene que ser del dia de la semana del bloqueo y caer dentro de su periodo. */
function assertSemana(b: { diaSemana: number | null; vigenciaDesde: Date | null; vigenciaHasta: Date | null }, fecha: string) {
  if (dayOfWeekInTz(fecha, getEnv().TZ_NEGOCIO) !== b.diaSemana) throw BusinessRule('Esa fecha no cae en el día de la semana del bloqueo');
  if (!vigenteEn(b, fecha)) throw BusinessRule('Esa fecha está fuera del período del bloqueo');
}

export const bloqueoService = {
  // El panel compara el período como string YYYY-MM-DD contra el día que dibuja; un ISO completo
  // ("2026-12-12T00:00:00.000Z") rompería esa comparación en el "desde".
  list: async (canchaId?: string) => {
    const rows = await prisma.bloqueo.findMany({ where: canchaId ? { canchaId } : {}, include: { cancha: { select: { nombre: true } }, excepciones: true }, orderBy: { creadoEn: 'desc' } });
    // Un recurrente con valor cobra POR CLASE: no tiene un pagado/saldo global.
    const cobrado = await cobroRepo.sumByBloqueos(rows.filter((b) => b.valor != null && !b.recurrente).map((b) => b.id));
    return rows.map((b) => ({
      ...b,
      valor: b.valor == null ? null : Number(b.valor),
      // null si el bloqueo no tiene valor: no es un evento con plata.
      pagado: b.valor == null || b.recurrente ? null : (cobrado.get(b.id) ?? 0),
      saldo: b.valor == null || b.recurrente ? null : Math.max(0, Number(b.valor) - (cobrado.get(b.id) ?? 0)),
      vigenciaDesde: b.vigenciaDesde ? b.vigenciaDesde.toISOString().slice(0, 10) : null,
      vigenciaHasta: b.vigenciaHasta ? b.vigenciaHasta.toISOString().slice(0, 10) : null,
    }));
  },
  async crear(input: { canchaId: string; motivo: 'TORNEO' | 'ENTRENAMIENTO' | 'MANTENIMIENTO' | 'CANCHA_ABIERTA' | 'OTRO'; recurrente: boolean; diaSemana?: number; fecha?: string; horaInicio: string; horaFin: string; nota?: string; vigenciaDesde?: string; vigenciaHasta?: string; valor?: number; montoPagado?: number; medioPago?: 'EFECTIVO' | 'TRANSFERENCIA' }, adminId: string | null = null) {
    if (input.recurrente && input.valor != null && input.motivo !== 'ENTRENAMIENTO') throw BusinessRule('El valor en un bloqueo recurrente solo aplica a entrenamientos');
    const opts = input.recurrente
      ? { diaSemana: input.diaSemana, vigencia: { desde: input.vigenciaDesde, hasta: input.vigenciaHasta } }
      : { fecha: input.fecha };
    const dia = input.recurrente ? input.diaSemana! : dayOfWeekInTz(input.fecha!, getEnv().TZ_NEGOCIO);
    const cfg = await configService.get();
    const esFinde = dia === 0 || dia === 6;
    const apertura = esFinde ? cfg.horaAperturaFinde : cfg.horaApertura;
    const choca = await ocupacionService.conflictoAlCrear(input.canchaId, opts, minutoDeJornada(input.horaInicio, apertura), minutoDeJornada(input.horaFin, apertura));
    if (choca) throw Conflict('Ese horario ya está ocupado (otra reserva, fijo o bloqueo)');
    const adminExists = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
    // Bloqueo y seña en una sola transacción: no puede quedar un evento sin su cobro (ni al revés).
    const creado = await prisma.$transaction(async (tx) => {
      const b = await tx.bloqueo.create({
      data: {
        canchaId: input.canchaId, motivo: input.motivo, recurrente: input.recurrente,
        diaSemana: input.recurrente ? input.diaSemana! : null,
        fecha: input.recurrente ? null : new Date(input.fecha! + 'T00:00:00.000Z'),
        horaInicio: input.horaInicio, horaFin: input.horaFin, nota: input.nota ?? null,
        // El período solo existe en recurrentes (el validador ya rechaza mandarlo en un puntual).
        vigenciaDesde: input.recurrente && input.vigenciaDesde ? new Date(input.vigenciaDesde + 'T00:00:00.000Z') : null,
        vigenciaHasta: input.recurrente && input.vigenciaHasta ? new Date(input.vigenciaHasta + 'T00:00:00.000Z') : null,
        valor: input.valor ?? null,
      },
      });
      if (input.valor != null && input.montoPagado != null) {
        await tx.cobro.create({ data: { bloqueoId: b.id, monto: input.montoPagado, medio: input.medioPago!, origen: 'EVENTO', registradoPorId: adminExists ? adminId : null } });
      }
      return b;
    });
    sheetsSync.marcarSemanaSucia();
    return creado;
  },
  /**
   * Edición parcial. El tipo (recurrente/puntual) no cambia. Si se toca el puesto (cancha, día,
   * fecha, horas, período) se revalida el choque ignorando al propio bloqueo. El valor del evento
   * no puede quedar por debajo de lo ya cobrado, ni sacarse si hay cobros.
   */
  async editar(id: string, c: { canchaId?: string; motivo?: 'TORNEO' | 'ENTRENAMIENTO' | 'MANTENIMIENTO' | 'CANCHA_ABIERTA' | 'OTRO'; diaSemana?: number; fecha?: string; horaInicio?: string; horaFin?: string; nota?: string; vigenciaDesde?: string | null; vigenciaHasta?: string | null; valor?: number | null }) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    const nuevo = {
      canchaId: c.canchaId ?? b.canchaId,
      diaSemana: b.recurrente ? (c.diaSemana ?? b.diaSemana) : null,
      fecha: b.recurrente ? null : (c.fecha ?? ymd(b.fecha)),
      horaInicio: c.horaInicio ?? b.horaInicio,
      horaFin: c.horaFin ?? b.horaFin,
      vigenciaDesde: b.recurrente ? (c.vigenciaDesde === undefined ? ymd(b.vigenciaDesde) : c.vigenciaDesde) : null,
      vigenciaHasta: b.recurrente ? (c.vigenciaHasta === undefined ? ymd(b.vigenciaHasta) : c.vigenciaHasta) : null,
    };
    if (hhmmAMin(nuevo.horaInicio) >= cierreMin(nuevo.horaFin)) throw BusinessRule('La hora de inicio debe ser anterior al fin');
    if (nuevo.vigenciaDesde && nuevo.vigenciaHasta && nuevo.vigenciaDesde > nuevo.vigenciaHasta) throw BusinessRule('El período está invertido');
    if (!b.recurrente && (c.diaSemana != null || c.vigenciaDesde != null || c.vigenciaHasta != null)) throw BusinessRule('El día y el período solo aplican a bloqueos recurrentes');
    if (b.recurrente && c.fecha != null) throw BusinessRule('La fecha solo aplica a bloqueos de una fecha');
    if (nuevo.canchaId !== b.canchaId && !(await prisma.cancha.findUnique({ where: { id: nuevo.canchaId }, select: { id: true } }))) throw NotFound('Cancha', nuevo.canchaId);

    let valor: number | null = b.valor == null ? null : Number(b.valor);
    const mesActual = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
    const propios = await montosDeMeses(id);
    const mesesAFijar: { bloqueoId: string; mes: Date; monto: number }[] = [];
    if (c.valor !== undefined) {
      if (b.recurrente && c.valor !== null && (c.motivo ?? b.motivo) !== 'ENTRENAMIENTO') throw BusinessRule('El valor en un bloqueo recurrente solo aplica a entrenamientos');
      const total = (await cobroRepo.sumByBloqueos([id])).get(id) ?? 0;
      if (c.valor === null && b.valor != null && total > 0) throw BusinessRule('No se puede sacar el valor: ya tiene cobros. Anulalos primero.');
      // Evento puntual: contra lo cobrado en total. Entrenamiento: contra el mes en el que más se cobró,
      // pero solo entre los meses que van a tomar el valor nuevo (desde el actual, sin monto propio).
      const cobrado = b.recurrente
        ? Math.max(0, ...[...(await cobroRepo.sumByBloqueoPorMes(id)).entries()].filter(([m]) => m >= mesActual && !propios.has(m)).map(([, v]) => v))
        : total;
      if (c.valor !== null && c.valor < cobrado) throw BusinessRule(b.recurrente
        ? `El valor mensual no puede ser menor a lo ya cobrado en un mes (${plata(cobrado)})`
        : `El valor no puede ser menor a lo ya cobrado (${plata(cobrado)})`);
      // Cambiar el valor de una clase rige desde el mes actual: los meses anteriores sin monto propio
      // se quedan con el valor viejo para que no cambie lo que se debía o ya se pagó.
      if (b.recurrente && b.motivo === 'ENTRENAMIENTO' && valor != null && c.valor !== null && c.valor !== valor) {
        const inicio = b.vigenciaDesde ? ymdDe(b.vigenciaDesde).slice(0, 7) : b.creadoEn.toLocaleDateString('en-CA', { timeZone: getEnv().TZ_NEGOCIO }).slice(0, 7);
        // Se recorre hacia atrás desde el mes anterior al actual (tope de 60): si el período es larguísimo,
        // se congelan los meses recientes y no los más viejos. Los previos a la creación solo si ya tienen pagos.
        const conPagos = await cobroRepo.sumByBloqueoPorMes(id);
        for (let m = sumarMeses(mesActual, -1), i = 0; i < 60; m = sumarMeses(m, -1), i++) {
          if (m < inicio && !conPagos.has(m)) continue;
          if (mesEnPeriodo(b, m) && !propios.has(m)) mesesAFijar.push({ bloqueoId: id, mes: new Date(m + '-01T00:00:00.000Z'), monto: valor });
        }
      }
      valor = c.valor;
    }

    // El modo de cobro (por mes o por semana) lo definen el motivo y el valor. Cambiarlo con cobros ya cargados
    // los dejaría fuera de la pantalla del otro modo (y de las analíticas), así que se pide anularlos antes.
    const motivoNuevo = c.motivo ?? b.motivo;
    if (esSemanal(b) !== esSemanal({ recurrente: b.recurrente, motivo: motivoNuevo, valor }) && ((await cobroRepo.sumByBloqueos([id])).get(id) ?? 0) > 0) {
      throw BusinessRule('No se puede cambiar entre cobro por mes y por semana: ya tiene cobros. Anulalos primero.');
    }

    const mueve = nuevo.canchaId !== b.canchaId || nuevo.horaInicio !== b.horaInicio || nuevo.horaFin !== b.horaFin
      || nuevo.diaSemana !== b.diaSemana || nuevo.fecha !== ymd(b.fecha)
      || nuevo.vigenciaDesde !== ymd(b.vigenciaDesde) || nuevo.vigenciaHasta !== ymd(b.vigenciaHasta);
    if (mueve) {
      const dia = b.recurrente ? nuevo.diaSemana! : dayOfWeekInTz(nuevo.fecha!, getEnv().TZ_NEGOCIO);
      const cfg = await configService.get();
      const apertura = dia === 0 || dia === 6 ? cfg.horaAperturaFinde : cfg.horaApertura;
      const opts = b.recurrente
        ? { diaSemana: nuevo.diaSemana!, vigencia: { desde: nuevo.vigenciaDesde ?? undefined, hasta: nuevo.vigenciaHasta ?? undefined }, excluirBloqueoId: id }
        : { fecha: nuevo.fecha!, excluirBloqueoId: id };
      if (await ocupacionService.conflictoAlCrear(nuevo.canchaId, opts, minutoDeJornada(nuevo.horaInicio, apertura), minutoDeJornada(nuevo.horaFin, apertura))) {
        throw Conflict('Ese horario ya está ocupado (otra reserva, fijo o bloqueo)');
      }
    }

    // Primero se congelan los meses pasados con el valor viejo; si el update fallara, esas filas igual
    // dicen lo mismo que ya valían esos meses, así que no cambia nada.
    if (mesesAFijar.length > 0) await prisma.bloqueoMesMonto.createMany({ data: mesesAFijar, skipDuplicates: true });
    const actualizado = await prisma.bloqueo.update({
      where: { id },
      data: {
        canchaId: nuevo.canchaId, motivo: c.motivo ?? b.motivo,
        diaSemana: nuevo.diaSemana,
        fecha: nuevo.fecha ? new Date(nuevo.fecha + 'T00:00:00.000Z') : null,
        horaInicio: nuevo.horaInicio, horaFin: nuevo.horaFin,
        nota: c.nota === undefined ? b.nota : (c.nota.trim() === '' ? null : c.nota),
        vigenciaDesde: nuevo.vigenciaDesde ? new Date(nuevo.vigenciaDesde + 'T00:00:00.000Z') : null,
        vigenciaHasta: nuevo.vigenciaHasta ? new Date(nuevo.vigenciaHasta + 'T00:00:00.000Z') : null,
        valor,
      },
    });
    sheetsSync.marcarSemanaSucia();
    return actualizado;
  },
  async eliminar(id: string) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    await prisma.bloqueo.delete({ where: { id } });
    sheetsSync.marcarSemanaSucia();
    return { ok: true };
  },
  /**
   * Cobros de un evento, con valor, pagado y saldo (misma forma que los del abono de un fijo). En un
   * entrenamiento recurrente el valor es mensual, así que hay que pedir el `mes` ('YYYY-MM').
   */
  async listarCobros(id: string, mes?: string) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    const m = b.recurrente ? assertMes(b, mes) : undefined;
    const cobros = await cobroRepo.listByBloqueo(id, m);
    const valor = b.valor == null ? 0 : m ? montoDelMes(Number(b.valor), await montosDeMeses(id), m) : Number(b.valor);
    const pagado = cobros.reduce((s, c) => s + Number(c.monto), 0);
    return {
      valor, monto: valor, pagado, saldo: Math.max(0, valor - pagado),
      cobros: cobros.map((c) => ({ id: c.id, monto: Number(c.monto), medio: c.medio, origen: c.origen, registradoPor: c.registradoPor?.nombre ?? 'Sistema', creadoEn: c.creadoEn })),
    };
  },
  /** Otro pago del evento (el saldo el día del cumpleaños) o de un mes de un entrenamiento. No puede superar lo que falta. */
  async registrarCobro(id: string, input: { monto: number; medio: 'EFECTIVO' | 'TRANSFERENCIA'; mes?: string; fecha?: string }, adminId: string | null) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    // Un recurrente que no es entrenamiento (cancha abierta, etc.) cobra por semana: el pago es de una fecha.
    if (esSemanal(b)) {
      if (!input.fecha) throw BusinessRule('Indicá la semana (la fecha) que se está pagando');
      assertSemana(b, input.fecha);
      const semana = await prisma.bloqueoSemana.findUnique({ where: { bloqueoId_fecha: { bloqueoId: id, fecha: new Date(input.fecha + 'T00:00:00.000Z') } } });
      if (!semana || Number(semana.monto) <= 0) throw BusinessRule('Poné primero el monto de esa semana');
      const yaPagadoSemana = (await cobroRepo.sumByBloqueoPorFecha(id)).get(input.fecha) ?? 0;
      const saldoSemana = Math.max(0, Number(semana.monto) - yaPagadoSemana);
      if (input.monto > saldoSemana) throw BusinessRule(saldoSemana === 0 ? 'La semana ya está pago por completo' : `El pago supera el saldo: faltan ${plata(saldoSemana)}`);
      const adminOk = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
      const c = await cobroRepo.create({
        bloqueoId: id, bloqueoFecha: new Date(input.fecha + 'T00:00:00.000Z'),
        monto: input.monto, medio: input.medio, origen: 'EVENTO', registradoPorId: adminOk ? adminId : null,
      });
      const pagadoSemana = yaPagadoSemana + input.monto;
      return { cobro: { id: c.id, monto: Number(c.monto), medio: c.medio }, pagado: pagadoSemana, saldo: Math.max(0, Number(semana.monto) - pagadoSemana) };
    }
    if (b.valor == null) throw BusinessRule('Este bloqueo no tiene valor: no hay nada que cobrar');
    const mes = b.recurrente ? assertMes(b, input.mes) : undefined;
    const yaPagado = mes ? ((await cobroRepo.sumByBloqueoPorMes(id)).get(mes) ?? 0) : ((await cobroRepo.sumByBloqueos([id])).get(id) ?? 0);
    const total = mes ? montoDelMes(Number(b.valor), await montosDeMeses(id), mes) : Number(b.valor);
    const saldo = Math.max(0, total - yaPagado);
    const queEs = mes ? 'El mes' : 'El evento';
    if (input.monto > saldo) throw BusinessRule(saldo === 0 ? `${queEs} ya está pago por completo` : `El pago supera el saldo: faltan ${plata(saldo)}`);
    const adminExists = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
    const cobro = await cobroRepo.create({
      bloqueoId: id, bloqueoMes: mes ? new Date(mes + '-01T00:00:00.000Z') : null,
      // Con mes es un entrenamiento (la academia); sin mes, un evento (cumpleaños, etc.).
      monto: input.monto, medio: input.medio, origen: mes ? 'ACADEMIA' : 'EVENTO', registradoPorId: adminExists ? adminId : null,
    });
    const pagado = yaPagado + input.monto;
    return { cobro: { id: cobro.id, monto: Number(cobro.monto), medio: cobro.medio }, pagado, saldo: Math.max(0, total - pagado) };
  },
  /**
   * Los meses de un entrenamiento recurrente entre dos meses ('YYYY-MM'; por defecto, 5 meses atrás
   * hasta 1 adelante), solo los que caen en su período, con lo cobrado de cada uno.
   */
  async meses(id: string, rango: { desde?: string; hasta?: string } = {}) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    if (!b.recurrente) throw BusinessRule('Solo los bloqueos recurrentes tienen meses');
    const hoyMes = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
    const desde = rango.desde ?? sumarMeses(hoyMes, -5);
    const hasta = rango.hasta ?? sumarMeses(hoyMes, 1);
    if (desde > hasta) throw BadRequest('El rango está invertido');
    if (sumarMeses(desde, 36) < hasta) throw BadRequest('El rango es demasiado largo (máximo 36 meses)');
    const [cobrado, propios, cobros] = await Promise.all([cobroRepo.sumByBloqueoPorMes(id), montosDeMeses(id), cobroRepo.listByBloqueoMeses(id, desde, hasta)]);
    const valor = b.valor == null ? null : Number(b.valor);
    const meses: { mes: string; monto: number; propio: boolean; pagado: number; saldo: number; cobros: { id: string; monto: number; medio: string }[] }[] = [];
    for (let m = desde; m <= hasta; m = sumarMeses(m, 1)) {
      if (!mesEnPeriodo(b, m)) continue;
      const pagado = cobrado.get(m) ?? 0;
      const monto = montoDelMes(valor, propios, m);
      meses.push({
        mes: m, monto, propio: propios.has(m), pagado, saldo: valor == null ? 0 : Math.max(0, monto - pagado),
        cobros: cobros.filter((c) => c.bloqueoMes && c.bloqueoMes.toISOString().slice(0, 7) === m).map((c) => ({ id: c.id, monto: Number(c.monto), medio: c.medio })),
      });
    }
    return { valor, meses };
  },
  /**
   * Las semanas de un bloqueo recurrente (que no es entrenamiento): cada fecha de su dia de la semana
   * dentro del periodo, con su monto (null si todavia no se puso), lo pagado y lo que falta. Por
   * defecto, 4 semanas atras y 4 adelante.
   */
  async semanas(id: string, rango: { desde?: string; hasta?: string } = {}) {
    const b = await prisma.bloqueo.findUnique({ where: { id }, include: { excepciones: true } });
    if (!b) throw NotFound('Bloqueo', id);
    if (!b.recurrente) throw BusinessRule('Solo los bloqueos recurrentes tienen semanas');
    if (!esSemanal(b)) throw BusinessRule('Este entrenamiento tiene valor mensual: se cobra por mes, no por semana');
    const tz = getEnv().TZ_NEGOCIO;
    const hoy = hoyEnTz(tz);
    const desde = rango.desde ?? sumarDias(hoy, -28);
    const hasta = rango.hasta ?? sumarDias(hoy, 28);
    if (desde > hasta) throw BadRequest('El rango está invertido');
    if (sumarDias(desde, MAX_DIAS_SEMANAS) < hasta) throw BadRequest('El rango es demasiado largo (máximo un año)');

    const [montos, cobros] = await Promise.all([
      prisma.bloqueoSemana.findMany({ where: { bloqueoId: id, fecha: { gte: new Date(desde + 'T00:00:00.000Z'), lte: new Date(hasta + 'T00:00:00.000Z') } } }),
      cobroRepo.listByBloqueoFechas(id, desde, hasta),
    ]);
    const montoDe = new Map(montos.map((m) => [ymdDe(m.fecha), Number(m.monto)]));
    const liberadas = new Set(b.excepciones.map((e) => ymdDe(e.fecha)));
    const semanas = [];
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
      if (dayOfWeekInTz(f, tz) !== b.diaSemana || !vigenteEn(b, f)) continue;
      const delDia = cobros.filter((c) => c.bloqueoFecha && ymdDe(c.bloqueoFecha) === f);
      const pagado = delDia.reduce((acc, c) => acc + Number(c.monto), 0);
      const monto = montoDe.get(f) ?? null;
      semanas.push({
        fecha: f, liberada: liberadas.has(f), monto, pagado,
        saldo: monto == null ? 0 : Math.max(0, monto - pagado),
        cobros: delDia.map((c) => ({ id: c.id, monto: Number(c.monto), medio: c.medio })),
      });
    }
    return { semanas };
  },
  /** El monto de un mes de una clase de academia. No puede quedar por debajo de lo ya cobrado ese mes; 0 = sin cargo. */
  async fijarMontoMes(id: string, mes: string, monto: number) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    if (!b.recurrente || b.motivo !== 'ENTRENAMIENTO' || b.valor == null) throw BusinessRule('Esta clase no cobra por mes (necesita ser un entrenamiento con valor mensual)');
    assertMes(b, mes);
    const cobrado = (await cobroRepo.sumByBloqueoPorMes(id)).get(mes) ?? 0;
    if (monto < cobrado) throw BusinessRule(`El monto no puede ser menor a lo ya cobrado ese mes (${plata(cobrado)})`);
    const m = new Date(mes + '-01T00:00:00.000Z');
    const f = await prisma.bloqueoMesMonto.upsert({
      where: { bloqueoId_mes: { bloqueoId: id, mes: m } },
      create: { bloqueoId: id, mes: m, monto }, update: { monto },
    });
    return { mes, monto: Number(f.monto) };
  },
  /** El mismo monto en varios meses; los que no se pueden se informan sin abortar el resto (la clave va en `fecha`). */
  async fijarMontoMeses(id: string, meses: string[], monto: number) {
    return fijarMontoEnLote(meses, (m) => this.fijarMontoMes(id, m, monto));
  },
  /** El monto de una semana (una fecha) de un bloqueo recurrente. No puede quedar por debajo de lo ya cobrado esa semana. */
  async fijarMontoSemana(id: string, fecha: string, monto: number) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    if (!esSemanal(b)) throw BusinessRule('Este bloqueo no cobra por semana (es un entrenamiento con valor mensual o no es recurrente)');
    assertSemana(b, fecha);
    const cobrado = (await cobroRepo.sumByBloqueoPorFecha(id)).get(fecha) ?? 0;
    if (monto < cobrado) throw BusinessRule(`El monto no puede ser menor a lo ya cobrado esa semana (${plata(cobrado)})`);
    const f = new Date(fecha + 'T00:00:00.000Z');
    const s = await prisma.bloqueoSemana.upsert({
      where: { bloqueoId_fecha: { bloqueoId: id, fecha: f } },
      create: { bloqueoId: id, fecha: f, monto }, update: { monto },
    });
    return { fecha, monto: Number(s.monto) };
  },
  /** El mismo monto en varias semanas; las que no se pueden se informan sin abortar el resto. */
  async fijarMontoSemanas(id: string, fechas: string[], monto: number) {
    return fijarMontoEnLote(fechas, (f) => this.fijarMontoSemana(id, f, monto));
  },
  async agregarExcepcion(id: string, fecha: string) {
    const b = await prisma.bloqueo.findUnique({ where: { id } });
    if (!b) throw NotFound('Bloqueo', id);
    const creado = await prisma.bloqueoExcepcion.upsert({
      where: { bloqueoId_fecha: { bloqueoId: id, fecha: new Date(fecha + 'T00:00:00.000Z') } },
      create: { bloqueoId: id, fecha: new Date(fecha + 'T00:00:00.000Z') }, update: {},
    });
    sheetsSync.marcarSemanaSucia();
    return creado;
  },
  async quitarExcepcion(id: string, fecha: string) {
    await prisma.bloqueoExcepcion.deleteMany({ where: { bloqueoId: id, fecha: new Date(fecha + 'T00:00:00.000Z') } });
    sheetsSync.marcarSemanaSucia();
    return { ok: true };
  },
};
