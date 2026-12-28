import { prisma } from '../db/prisma.js';
import { AppError, Conflict, NotFound, BusinessRule } from '../utils/errors.js';
import { ocupacionService } from './ocupacion.service.js';
import { dayOfWeekInTz, minutoDeJornada, instanteDeJornada, jornadaWindowUtc, hoyEnTz, sumarDias } from '../utils/tz.js';
import { fijoVigenteEn } from './turnoFijo.vigencia.js';
import { pagoInicialAbono, assertPagoDentroDelSaldo } from './turnoFijo.abono.js';
import { aplicarEdicion, cambiaElHorario, cambiaElPeriodo, type CambiosFijo, type FijoEditable } from './turnoFijo.edicion.js';
import { mesEnPeriodo, sumarMeses } from '../utils/meses.js';
import { montosDeMesesFijo } from './turnoFijo.meses.js';
import { getEnv } from '../config/env.js';
import { precioDeRango } from './precio.service.js';
import { configService } from './config.service.js';
import { reservaRepo } from '../repositories/reserva.repo.js';
import { cobroRepo } from '../repositories/cobro.repo.js';
import { sheetsSync } from './sheets/sheetsSync.service.js';
import { resolverCondiciones } from './reserva.condiciones.js';
import { suscripcionService } from './suscripcion.service.js';
import { adminUserRepo } from '../repositories/adminUser.repo.js';
import { limiteAnticipacion } from './reserva.service.js';

const assertFecha = (fecha: string) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw BusinessRule('Fecha inválida (YYYY-MM-DD)'); };
// Dígitos significativos de un whatsapp argentino (área + número), ignorando +, espacios
// y el prefijo 54/549. Permite comparar el número cargado a mano en el panel con el JID del bot.
const local10 = (s?: string | null) => { const d = (s ?? '').replace(/\D/g, ''); return d.length >= 10 ? d.slice(-10) : ''; };

// Al liberar un fijo para una fecha, si ese fijo ya fue MATERIALIZADO en una reserva concreta
// ese día, hay que cancelar esa reserva; si no, la excepción oculta la plantilla pero el slot
// sigue ocupado por la reserva. Se cancela sin la ventana de anticipación (es staff/sistema).
async function cancelarReservaMaterializada(fijoId: string, fecha: string): Promise<number> {
  const tz = getEnv().TZ_NEGOCIO;
  const cfg = await configService.get();
  const dow = dayOfWeekInTz(fecha, tz);
  const esFinde = dow === 0 || dow === 6;
  const apertura = esFinde ? cfg.horaAperturaFinde : cfg.horaApertura;
  const cierre = esFinde ? cfg.horaCierreFinde : cfg.horaCierre;
  // La reserva materializada vive en la JORNADA de `fecha` (apertura a cierre), que puede
  // extenderse hasta la madrugada del día calendario siguiente: la ventana de día calendario
  // fijo [fecha, fecha+1) la dejaría huérfana cuando el fijo es de madrugada (ver Hallazgo 1).
  const { start, end } = jornadaWindowUtc(fecha, tz, apertura, cierre);
  const mats = await prisma.reserva.findMany({
    where: { turnoFijoId: fijoId, fechaInicio: { gte: start, lt: end }, estado: { in: ['CONFIRMADA', 'ESPERANDO_SENA'] } },
    select: { id: true },
  });
  for (const m of mats) await reservaRepo.updateEstado(m.id, 'CANCELADA');
  return mats.length;
}

export const turnoFijoService = {
  list: async (canchaId?: string) => {
    const fijos = await prisma.turnoFijo.findMany({
      where: canchaId ? { canchaId } : {},
      include: { cancha: { select: { nombre: true } }, excepciones: true },
      orderBy: [{ diaSemana: 'asc' }, { horaInicio: 'asc' }],
    });
    const cobrado = await cobroRepo.sumByTurnoFijos(fijos.filter((f) => f.montoAbono != null).map((f) => f.id));
    // Fijos con cobro por mes: lo que se debe de los meses del período hasta el mes actual (el en curso cuenta, uno futuro no).
    const mensuales = fijos.filter((f) => f.montoMensual != null && f.vigenciaDesde && f.vigenciaHasta);
    const deudaDe = new Map<string, { monto: number; meses: number }>();
    if (mensuales.length > 0) {
      const ids = mensuales.map((f) => f.id);
      const [pagos, propios] = await Promise.all([
        prisma.cobro.groupBy({ by: ['turnoFijoId', 'turnoFijoMes'], where: { turnoFijoId: { in: ids }, turnoFijoMes: { not: null } }, _sum: { monto: true } }),
        prisma.turnoFijoMesMonto.findMany({ where: { turnoFijoId: { in: ids } } }),
      ]);
      const pagado = new Map(pagos.map((p) => [p.turnoFijoId + '|' + (p.turnoFijoMes as Date).toISOString().slice(0, 7), Number(p._sum.monto ?? 0)]));
      const propio = new Map(propios.map((p) => [p.turnoFijoId + '|' + p.mes.toISOString().slice(0, 7), Number(p.monto)]));
      const hoyMes = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
      for (const f of mensuales) {
        const fin = f.vigenciaHasta!.toISOString().slice(0, 7) < hoyMes ? f.vigenciaHasta!.toISOString().slice(0, 7) : hoyMes;
        let monto = 0; let meses = 0;
        // Tope de 60 meses por si alguien carga un inicio muy viejo.
        for (let m = f.vigenciaDesde!.toISOString().slice(0, 7), i = 0; m <= fin && i < 60; m = sumarMeses(m, 1), i++) {
          const falta = Math.max(0, (propio.get(f.id + '|' + m) ?? Number(f.montoMensual)) - (pagado.get(f.id + '|' + m) ?? 0));
          if (falta > 0) { monto += falta; meses += 1; }
        }
        if (meses > 0) deudaDe.set(f.id, { monto, meses });
      }
    }
    // El panel compara estas fechas como string YYYY-MM-DD contra el día que está mirando; no le
    // sirve un ISO completo ni un Date.
    return fijos.map((f) => ({
      ...f,
      vigenciaDesde: f.vigenciaDesde ? f.vigenciaDesde.toISOString().slice(0, 10) : null,
      vigenciaHasta: f.vigenciaHasta ? f.vigenciaHasta.toISOString().slice(0, 10) : null,
      montoAbono: f.montoAbono == null ? null : Number(f.montoAbono),
      montoMensual: f.montoMensual == null ? null : Number(f.montoMensual),
      // Lo cobrado del abono hasta ahora. null si el fijo no tiene abono, para no mostrar "$0 de nada".
      abonoPagado: f.montoAbono == null ? null : (cobrado.get(f.id) ?? 0),
      // Lo que debe un fijo con cobro por mes (null si está al día o no cobra por mes).
      deudaMensual: deudaDe.get(f.id) ?? null,
    }));
  },
  /** Cobros del abono de un fijo, con total, pagado y saldo (misma forma que los de una reserva). */
  async listarCobros(id: string) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f) throw NotFound('TurnoFijo', id);
    const cobros = await cobroRepo.listByTurnoFijo(id);
    const monto = f.montoAbono == null ? 0 : Number(f.montoAbono);
    const pagado = cobros.reduce((s, c) => s + Number(c.monto), 0);
    return {
      monto,
      pagado,
      saldo: Math.max(0, monto - pagado),
      cobros: cobros.map((c) => ({
        id: c.id, monto: Number(c.monto), medio: c.medio, origen: c.origen,
        registradoPor: c.registradoPor?.nombre ?? 'Sistema', creadoEn: c.creadoEn,
      })),
    };
  },
  /** Registra otro pago del abono (la segunda mitad, una cuota). No puede superar el saldo. */
  async registrarCobro(id: string, input: { monto: number; medio: 'EFECTIVO' | 'TRANSFERENCIA' }, adminId: string | null) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f) throw NotFound('TurnoFijo', id);
    if (f.montoAbono == null) throw BusinessRule('Este turno fijo no tiene abono: no hay nada que cobrar');
    const yaPagado = await cobroRepo.sumByTurnoFijo(id);
    assertPagoDentroDelSaldo(Number(f.montoAbono), yaPagado, input.monto);
    const adminExists = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
    const cobro = await cobroRepo.create({
      turnoFijoId: id, reservaId: null, suscripcionId: null,
      monto: input.monto, medio: input.medio, origen: 'ABONO', registradoPorId: adminExists ? adminId : null,
    });
    const pagado = yaPagado + input.monto;
    return {
      cobro: { id: cobro.id, monto: Number(cobro.monto), medio: cobro.medio },
      pagado,
      saldo: Math.max(0, Number(f.montoAbono) - pagado),
    };
  },
  async crear(input: {
    canchaId: string; clienteNombre: string; whatsapp?: string; diaSemana: number; horaInicio: string; horaFin: string;
    vigenciaDesde?: string; vigenciaHasta?: string; montoAbono?: number; medioAbono?: 'EFECTIVO' | 'TRANSFERENCIA';
    /** Cobro por mes: valor de cada mes del período. No se combina con el abono. */
    montoMensual?: number;
    /** Cuánto pagó ahora del abono. Sin él se asume el total; 0 = todavía no pagó nada. */
    montoPagado?: number;
    nota?: string;
  }, adminId: string | null = null) {
    if (input.montoMensual != null) {
      if (input.montoAbono != null) throw BusinessRule('Elegí abono o cobro por mes, no los dos');
      if (!input.vigenciaDesde || !input.vigenciaHasta) throw BusinessRule('El cobro mensual necesita el período (desde y hasta)');
    }
    const cfg = await configService.get();
    const esFinde = input.diaSemana === 0 || input.diaSemana === 6;
    const apertura = esFinde ? cfg.horaAperturaFinde : cfg.horaApertura;
    const choca = await ocupacionService.conflictoAlCrear(
      input.canchaId,
      { diaSemana: input.diaSemana, vigencia: { desde: input.vigenciaDesde, hasta: input.vigenciaHasta } },
      minutoDeJornada(input.horaInicio, apertura), minutoDeJornada(input.horaFin, apertura),
    );
    if (choca) throw Conflict('Ese horario ya está ocupado (otra reserva, fijo o bloqueo)');

    const { vigenciaDesde, vigenciaHasta, montoAbono, montoMensual, medioAbono, montoPagado, nota, ...datosFijo } = input;
    // El fijo guarda el TOTAL del abono; lo cobrado ahora puede ser menos (o nada) y el resto se
    // registra después con `registrarCobro`.
    const pagoInicial = pagoInicialAbono(montoAbono, montoPagado);
    // El admin del JWT puede haber sido borrado desde que se emitió el token; sin esta guarda
    // la FK de Cobro explota dentro de la transacción y ni el cobro ni el fijo se crean.
    const adminExists = adminId ? !!(await adminUserRepo.findById(adminId)) : false;
    const registradoPorId = adminExists ? adminId : null;

    const creado = await prisma.$transaction(async (tx) => {
      const fijo = await tx.turnoFijo.create({
        data: {
          ...datosFijo,
          vigenciaDesde: vigenciaDesde ? new Date(vigenciaDesde + 'T00:00:00.000Z') : null,
          vigenciaHasta: vigenciaHasta ? new Date(vigenciaHasta + 'T00:00:00.000Z') : null,
          montoAbono: montoAbono ?? null,
          montoMensual: montoMensual ?? null,
          nota: nota?.trim() ? nota.trim() : null,
        },
      });
      // Lo que pagó en el alta se asienta en caja. Sin esto la plata no aparece: los turnos salen
      // 0 y el ingreso se perdería. Si no pagó nada todavía (0) no se crea ningún cobro.
      if (pagoInicial > 0) {
        await cobroRepo.create({
          turnoFijoId: fijo.id, reservaId: null, suscripcionId: null,
          monto: pagoInicial, medio: medioAbono!, origen: 'ABONO', registradoPorId,
        }, tx);
      }
      return fijo;
    });

    if (input.whatsapp) {
      await prisma.cliente.upsert({
        where: { whatsapp: input.whatsapp },
        create: { whatsapp: input.whatsapp, nombre: input.clienteNombre, nombreConfirmado: true },
        update: {},
      });
    }
    sheetsSync.marcarSemanaSucia();
    return creado;
  },
  /**
   * Corrige un fijo ya cargado (horario, cancha, día, cliente, y si tiene abono, su período y
   * monto) sin tener que eliminarlo y rehacerlo. Los pagos NO se tocan: viven en sus cobros.
   *
   * Si cambia el horario, los turnos FUTUROS de este fijo que ya estaban materializados quedarían
   * con el horario viejo: se cancelan (se vuelven a generar con el nuevo cuando se abran), salvo
   * que alguno ya tenga cobros, en cuyo caso se rechaza para no esconder plata cobrada.
   */
  async editar(id: string, cambios: CambiosFijo) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f) throw NotFound('TurnoFijo', id);
    const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
    const actual: FijoEditable = {
      canchaId: f.canchaId, clienteNombre: f.clienteNombre, whatsapp: f.whatsapp,
      diaSemana: f.diaSemana, horaInicio: f.horaInicio, horaFin: f.horaFin,
      vigenciaDesde: ymd(f.vigenciaDesde), vigenciaHasta: ymd(f.vigenciaHasta),
      montoAbono: f.montoAbono == null ? null : Number(f.montoAbono),
      montoMensual: f.montoMensual == null ? null : Number(f.montoMensual),
      nota: f.nota,
    };
    const yaPagado = f.montoAbono == null ? 0 : await cobroRepo.sumByTurnoFijo(id);
    const nuevo = aplicarEdicion(actual, cambios);

    if (nuevo.canchaId !== actual.canchaId && !(await prisma.cancha.findUnique({ where: { id: nuevo.canchaId }, select: { id: true } }))) {
      throw NotFound('Cancha', nuevo.canchaId);
    }

    const muevePuesto = cambiaElHorario(actual, nuevo);
    if (muevePuesto || cambiaElPeriodo(actual, nuevo)) {
      const cfg = await configService.get();
      const esFinde = nuevo.diaSemana === 0 || nuevo.diaSemana === 6;
      const apertura = esFinde ? cfg.horaAperturaFinde : cfg.horaApertura;
      const choca = await ocupacionService.conflictoAlCrear(
        nuevo.canchaId,
        { diaSemana: nuevo.diaSemana, vigencia: { desde: nuevo.vigenciaDesde ?? undefined, hasta: nuevo.vigenciaHasta ?? undefined }, excluirFijoId: id },
        minutoDeJornada(nuevo.horaInicio, apertura), minutoDeJornada(nuevo.horaFin, apertura),
      );
      if (choca) throw Conflict('Ese horario ya está ocupado (otra reserva, fijo o bloqueo)');
    }

    // Turnos futuros ya materializados de este fijo que dejan de corresponder: todos si se movió el puesto; si solo
    // cambió el período, los que caen fuera del período nuevo (la carga de varias semanas genera muchos).
    const periodoCambia = cambiaElPeriodo(actual, nuevo);
    let obsoletas: { id: string }[] = [];
    if (muevePuesto || periodoCambia) {
      const futuros = await prisma.reserva.findMany({
        where: { turnoFijoId: id, fechaInicio: { gte: new Date() }, estado: { in: ['CONFIRMADA', 'ESPERANDO_SENA'] } },
        select: { id: true, fechaInicio: true },
      });
      if (muevePuesto) obsoletas = futuros;
      else {
        // Se compara por instante (el inicio de cada día del período con el horario del fijo): así no hay que
        // decidir a qué día de negocio pertenece un turno que empieza después de medianoche.
        const tz = getEnv().TZ_NEGOCIO;
        const cfg = await configService.get();
        const apertura = nuevo.diaSemana === 0 || nuevo.diaSemana === 6 ? cfg.horaAperturaFinde : cfg.horaApertura;
        const ini = minutoDeJornada(nuevo.horaInicio, apertura);
        const desde = nuevo.vigenciaDesde ? instanteDeJornada(nuevo.vigenciaDesde, ini, tz) : null;
        const hasta = nuevo.vigenciaHasta ? instanteDeJornada(nuevo.vigenciaHasta, ini, tz) : null;
        obsoletas = futuros.filter((r) => (desde && r.fechaInicio < desde) || (hasta && r.fechaInicio > hasta));
      }
    }
    if (obsoletas.length > 0) {
      const conCobros = await prisma.cobro.count({ where: { reservaId: { in: obsoletas.map((r) => r.id) } } });
      if (conCobros > 0) {
        throw BusinessRule('Hay turnos futuros de este fijo que ya tienen cobros. Liberá esas fechas antes de cambiar el horario o el período.');
      }
    }

    // Pasar un fijo que cobraba por semana a cobro por mes: los meses que ya pasaron se cobraron semana a semana, así
    // que el período arranca este mes o después (si no, aparecería deuda de meses que ya están cobrados).
    const pasaAMensual = actual.montoMensual == null && nuevo.montoMensual != null;
    if (pasaAMensual && nuevo.vigenciaDesde!.slice(0, 7) < hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7)) {
      throw BusinessRule('El cobro por mes empieza este mes o después: los meses que ya pasaron se cobraron por semana');
    }

    // Cobro por mes: el período no puede dejar afuera meses con pagos, y cambiar el valor mensual rige desde el
    // mes actual (los meses pasados sin monto propio se congelan con el valor viejo).
    const mesesAFijar: { turnoFijoId: string; mes: Date; monto: number }[] = [];
    if (actual.montoMensual != null) {
      const periodoNuevo = {
        vigenciaDesde: nuevo.vigenciaDesde ? new Date(nuevo.vigenciaDesde + 'T00:00:00.000Z') : null,
        vigenciaHasta: nuevo.vigenciaHasta ? new Date(nuevo.vigenciaHasta + 'T00:00:00.000Z') : null,
      };
      const conPagos = await cobroRepo.sumByTurnoFijoPorMes(id);
      if (periodoCambia && [...conPagos.keys()].some((m) => !mesEnPeriodo(periodoNuevo, m))) {
        throw BusinessRule('El período nuevo deja afuera meses que ya tienen pagos. Anulá esos pagos antes de achicarlo.');
      }
      if (nuevo.montoMensual != null && nuevo.montoMensual !== actual.montoMensual) {
        const mesActual = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
        const propios = await montosDeMesesFijo(id);
        const cobradoMax = Math.max(0, ...[...conPagos.entries()].filter(([m]) => m >= mesActual && !propios.has(m)).map(([, v]) => v));
        if (nuevo.montoMensual < cobradoMax) {
          throw BusinessRule(`El valor mensual no puede ser menor a lo ya cobrado en un mes ($${cobradoMax.toLocaleString('es-AR')})`);
        }
        const inicio = nuevo.vigenciaDesde!.slice(0, 7);
        for (let m = sumarMeses(mesActual, -1), i = 0; i < 60; m = sumarMeses(m, -1), i++) {
          if (m < inicio) break;
          if (mesEnPeriodo(periodoNuevo, m) && !propios.has(m)) mesesAFijar.push({ turnoFijoId: id, mes: new Date(m + '-01T00:00:00.000Z'), monto: actual.montoMensual });
        }
      }
    }

    // Primero se congelan los meses pasados con el valor viejo; si el update fallara, esas filas dicen lo mismo
    // que ya valían esos meses.
    if (mesesAFijar.length > 0) await prisma.turnoFijoMesMonto.createMany({ data: mesesAFijar, skipDuplicates: true });
    const actualizado = await prisma.$transaction(async (tx) => {
      const u = await tx.turnoFijo.update({
        where: { id },
        data: {
          canchaId: nuevo.canchaId, clienteNombre: nuevo.clienteNombre, whatsapp: nuevo.whatsapp,
          diaSemana: nuevo.diaSemana, horaInicio: nuevo.horaInicio, horaFin: nuevo.horaFin,
          vigenciaDesde: nuevo.vigenciaDesde ? new Date(nuevo.vigenciaDesde + 'T00:00:00.000Z') : null,
          vigenciaHasta: nuevo.vigenciaHasta ? new Date(nuevo.vigenciaHasta + 'T00:00:00.000Z') : null,
          montoAbono: nuevo.montoAbono,
          montoMensual: nuevo.montoMensual,
          nota: nuevo.nota?.trim() ? nuevo.nota.trim() : null,
        },
      });
      for (const r of obsoletas) await reservaRepo.updateEstado(r.id, 'CANCELADA', tx);
      if (pasaAMensual) {
        // Como en cualquier fijo que cobra por mes: los turnos salen en $0 (los paga el mes) y el precio queda en
        // montoLista. Solo los que vienen y todavía no tienen cobros: lo jugado o ya cobrado por semana no se toca.
        const obsoletasIds = new Set(obsoletas.map((r) => r.id));
        const futuros = await tx.reserva.findMany({
          where: { turnoFijoId: id, fechaInicio: { gte: new Date() }, estado: { in: ['CONFIRMADA', 'ESPERANDO_SENA'] }, cobros: { none: {} } },
          select: { id: true, monto: true },
        });
        for (const r of futuros) {
          if (obsoletasIds.has(r.id) || Number(r.monto) === 0) continue;
          await tx.reserva.update({ where: { id: r.id }, data: { monto: 0, montoLista: r.monto } });
        }
      }
      return u;
    });

    if (nuevo.whatsapp && nuevo.whatsapp !== actual.whatsapp) {
      await prisma.cliente.upsert({
        where: { whatsapp: nuevo.whatsapp },
        create: { whatsapp: nuevo.whatsapp, nombre: nuevo.clienteNombre, nombreConfirmado: true },
        update: {},
      });
    }
    sheetsSync.marcarSemanaSucia();
    return {
      ...actualizado,
      montoAbono: actualizado.montoAbono == null ? null : Number(actualizado.montoAbono),
      montoMensual: actualizado.montoMensual == null ? null : Number(actualizado.montoMensual),
      turnosCancelados: obsoletas.length,
      // Si el nuevo monto quedó por debajo de lo cobrado, cuánto se cobró de más. El panel avisa para
      // que se revise o anule el cobro que sobra; la edición en sí no lo impide.
      cobradoDeMas: nuevo.montoAbono == null ? 0 : Math.max(0, yaPagado - nuevo.montoAbono),
    };
  },
  /**
   * Un fijo con abono pasa a cobrar por semana: se le saca el abono y se conserva su período.
   * Los cobros ya registrados del abono NO se tocan (siguen en la caja con origen ABONO); solo dejan de
   * verse en "Cobros del abono". Es de un solo sentido: no hay vuelta a abono.
   */
  async pasarASemanal(id: string) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f || !f.activo) throw NotFound('TurnoFijo', id);
    if (f.montoAbono == null && f.montoMensual == null) throw BusinessRule('Este turno fijo ya cobra por semana');
    // Las semanas que cubría el abono ya están pagas: se generan ahora como turnos en $0 (con el abono todavía
    // puesto), así después salen "sin monto" y no como deuda a precio de cancha.
    // En un fijo mensual solo están pagos los meses cubiertos (pagado >= monto, o sin cargo): el resto no se
    // genera en $0, y si un mes ya vencido quedó con saldo no se pasa, para no perder esa deuda en silencio.
    let cubierto: ((mes: string) => boolean) | null = null;
    if (f.montoMensual != null && f.vigenciaDesde && f.vigenciaHasta) {
      const [propios, pagados] = await Promise.all([montosDeMesesFijo(id), cobroRepo.sumByTurnoFijoPorMes(id)]);
      const valor = Number(f.montoMensual);
      const saldoDe = (mes: string) => Math.max(0, (propios.get(mes) ?? valor) - (pagados.get(mes) ?? 0));
      const hoyMes = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
      const debe: string[] = [];
      for (let m = f.vigenciaDesde.toISOString().slice(0, 7); m <= f.vigenciaHasta.toISOString().slice(0, 7) && m < hoyMes; m = sumarMeses(m, 1)) {
        if (saldoDe(m) > 0) debe.push(m);
      }
      if (debe.length > 0) throw BusinessRule(`Hay meses vencidos con saldo sin cobrar (${debe.join(', ')}): cobralos o poné su monto en $0 antes de pasarlo a cobro por semana`);
      cubierto = (mes) => saldoDe(mes) === 0;
    }
    if (f.vigenciaDesde && f.vigenciaHasta) {
      const tz = getEnv().TZ_NEGOCIO;
      const hasta = f.vigenciaHasta.toISOString().slice(0, 10);
      for (let d = f.vigenciaDesde.toISOString().slice(0, 10); d <= hasta; d = sumarDias(d, 1)) {
        if (dayOfWeekInTz(d, tz) !== f.diaSemana) continue;
        if (cubierto && !cubierto(d.slice(0, 7))) continue;
        try { await this.materializar(id, d, { porStaff: true }); }
        catch (e) { if (!(e instanceof AppError)) throw e; } // liberada, ocupada, etc.: esa semana queda como está
      }
    }
    const cobrosConservados = await prisma.cobro.count({ where: { turnoFijoId: id } });
    await prisma.turnoFijo.update({ where: { id }, data: { montoAbono: null, montoMensual: null } });
    sheetsSync.marcarSemanaSucia();
    return { id, montoAbono: null, montoMensual: null, cobrosConservados };
  },
  async eliminar(id: string) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f) throw NotFound('TurnoFijo', id);
    // Un fijo con abono se puede eliminar: su cobro NO se borra, queda en la caja como abono sin
    // destino (FK SET NULL + origen 'ABONO'). Las reservas ya materializadas quedan como reservas
    // sueltas y las excepciones se van en cascada.
    await prisma.turnoFijo.delete({ where: { id } });
    sheetsSync.marcarSemanaSucia();
    return { ok: true };
  },
  async desactivar(id: string) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f) throw NotFound('TurnoFijo', id);
    // Desactivar libera el horario: los turnos futuros que ya se generaron y no tienen cobros se cancelan (si no, siguen
    // ocupando la cancha). Los que ya cobraron se conservan.
    const futuros = await prisma.reserva.findMany({
      where: { turnoFijoId: id, fechaInicio: { gte: new Date() }, estado: { in: ['CONFIRMADA', 'ESPERANDO_SENA'] }, cobros: { none: {} } },
      select: { id: true },
    });
    await prisma.$transaction(async (tx) => {
      await tx.turnoFijo.update({ where: { id }, data: { activo: false } });
      for (const r of futuros) await reservaRepo.updateEstado(r.id, 'CANCELADA', tx);
    });
    sheetsSync.marcarSemanaSucia();
    return { ok: true };
  },
  async agregarExcepcion(id: string, fecha: string) {
    const f = await prisma.turnoFijo.findUnique({ where: { id } });
    if (!f) throw NotFound('TurnoFijo', id);
    const creado = await prisma.turnoFijoExcepcion.upsert({
      where: { turnoFijoId_fecha: { turnoFijoId: id, fecha: new Date(fecha + 'T00:00:00.000Z') } },
      create: { turnoFijoId: id, fecha: new Date(fecha + 'T00:00:00.000Z') }, update: {},
    });
    await cancelarReservaMaterializada(id, fecha);
    sheetsSync.marcarSemanaSucia();
    return creado;
  },
  async liberarPorWhatsapp(whatsapp: string, fecha: string) {
    const dow = dayOfWeekInTz(fecha, getEnv().TZ_NEGOCIO);
    const target = local10(whatsapp);
    const candidatos = await prisma.turnoFijo.findMany({ where: { activo: true, diaSemana: dow } });
    // Un fijo fuera de su período no ocupa esa fecha: no hay nada que liberar.
    const fijos = target ? candidatos.filter((f) => local10(f.whatsapp) === target && fijoVigenteEn(f, fecha)) : [];
    if (!fijos.length) return { liberado: false, cantidad: 0 };
    const fechaDate = new Date(fecha + 'T00:00:00.000Z');
    for (const f of fijos) {
      await prisma.turnoFijoExcepcion.upsert({
        where: { turnoFijoId_fecha: { turnoFijoId: f.id, fecha: fechaDate } },
        create: { turnoFijoId: f.id, fecha: fechaDate },
        update: {},
      });
      await cancelarReservaMaterializada(f.id, fecha);
    }
    return { liberado: true, cantidad: fijos.length };
  },
  async misFijos(whatsapp: string) {
    const target = local10(whatsapp);
    if (!target) return [];
    const candidatos = await prisma.turnoFijo.findMany({ where: { activo: true }, include: { cancha: true } });
    const hoy = hoyEnTz(getEnv().TZ_NEGOCIO);
    return candidatos
      // Un fijo cuyo período ya terminó no es "de" el cliente: no se le ofrece para liberar.
      .filter((f) => local10(f.whatsapp) === target && (!f.vigenciaHasta || f.vigenciaHasta.toISOString().slice(0, 10) >= hoy))
      .sort((a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio))
      .map((f) => ({
        id: f.id,
        diaSemana: f.diaSemana,
        horaInicio: f.horaInicio,
        horaFin: f.horaFin,
        canchaNombre: f.cancha.nombre,
        precio: f.precio == null ? null : Number(f.precio),
      }));
  },
  async quitarExcepcion(id: string, fecha: string) {
    assertFecha(fecha);
    await prisma.turnoFijoExcepcion.deleteMany({ where: { turnoFijoId: id, fecha: new Date(fecha + 'T00:00:00.000Z') } });
    sheetsSync.marcarSemanaSucia();
    return { ok: true };
  },
  async materializar(fijoId: string, fecha: string, opts: { porStaff?: boolean } = {}) {
    const tz = getEnv().TZ_NEGOCIO;
    const fijo = await prisma.turnoFijo.findUnique({ where: { id: fijoId }, include: { cancha: true } });
    if (!fijo || !fijo.activo) throw NotFound('TurnoFijo', fijoId);
    if (!fijo.whatsapp) throw BusinessRule('El turno fijo no tiene WhatsApp; recargalo con el número para poder cobrarlo');
    if (dayOfWeekInTz(fecha, tz) !== fijo.diaSemana) throw BusinessRule('Ese turno fijo no aplica a esa fecha');
    // Fuera de su período el fijo no ocupa ese día, así que tampoco se puede cobrar/materializar.
    if (!fijoVigenteEn(fijo, fecha)) throw BusinessRule('Ese turno fijo no está vigente en esa fecha (fuera de su período)');
    const fechaDate = new Date(fecha + 'T00:00:00.000Z');
    const exc = await prisma.turnoFijoExcepcion.findUnique({ where: { turnoFijoId_fecha: { turnoFijoId: fijoId, fecha: fechaDate } } });
    if (exc) throw BusinessRule('Ese turno fijo está liberado en esa fecha');
    const cfg = await configService.get();
    const esFinde = fijo.diaSemana === 0 || fijo.diaSemana === 6;
    const apertura = esFinde ? cfg.horaAperturaFinde : cfg.horaApertura;
    const iniMin = minutoDeJornada(fijo.horaInicio, apertura);
    const finMin = minutoDeJornada(fijo.horaFin, apertura);
    const fechaInicio = instanteDeJornada(fecha, iniMin, tz);

    // Mismo hueco que en reserva.service.crear/reprogramar: materializar también escribe
    // fechaInicio directamente, así que es una tercera puerta a la ventana de anticipación
    // pública. Sin esta guarda, un llamador con clave de servicio podría enumerar un fijo con
    // GET /turnos-fijos/mios y materializarlo a meses de distancia.
    if (!opts.porStaff) {
      const { fin, ymd } = limiteAnticipacion(cfg, tz);
      if (fechaInicio >= fin) {
        const [, mes, dia] = ymd.split('-');
        throw BusinessRule(`Por ahora solo se puede reservar hasta el ${dia}/${mes}`);
      }
    }

    const existente = await prisma.reserva.findUnique({ where: { turnoFijoId_fechaInicio: { turnoFijoId: fijoId, fechaInicio } } });
    if (existente) return existente;
    const fechaFin = instanteDeJornada(fecha, finMin, tz);
    const duracion = finMin - iniMin;
    const precio = precioDeRango(fijo.cancha, fecha, fijo.horaInicio, duracion, cfg);
    const whatsapp = fijo.whatsapp;
    // Igual que reserva.service.crear: se busca el cliente y su suscripción vigente ANTES de la
    // transacción, solo para leer si hay que bonificar. El upsert de más abajo (dentro de la
    // transacción) sigue siendo el que crea/actualiza el cliente real.
    const clientePrevio = await prisma.cliente.findUnique({ where: { whatsapp } });
    const suscripcion = clientePrevio ? await suscripcionService.vigenteDe(clientePrevio.id) : null;
    const cond = resolverCondiciones({
      esContacto: false,
      porStaff: true,
      clienteConfiable: false,
      precio,
      senaPorDefecto: 0,
      suscripcionId: suscripcion?.id ?? null,
    });
    // Con abono, el turno ya está pagado por el período: sale 0 y el precio real queda en
    // montoLista para que la caja pueda informar cuánto se bonificó. Fuera del período ya se
    // rechazó arriba (fijoVigenteEn), así que acá el turno siempre cae dentro de lo pagado.
    const conAbono = fijo.montoAbono != null || fijo.montoMensual != null;
    return prisma.$transaction(async (tx) => {
      const cliente = await tx.cliente.upsert({
        where: { whatsapp },
        create: { whatsapp, nombre: fijo.clienteNombre, nombreConfirmado: true, primeraReserva: new Date(), totalReservas: 1 },
        update: { totalReservas: { increment: 1 } },
      });
      return reservaRepo.create({
        canchaId: fijo.canchaId, clienteId: cliente.id, fechaInicio, fechaFin,
        estado: cond.estado, esContacto: false,
        monto: conAbono ? 0 : cond.monto,
        montoLista: conAbono ? precio : cond.montoLista,
        suscripcionId: cond.suscripcionId, montoSena: null, notas: fijo.nota ?? null, turnoFijoId: fijoId,
      }, tx);
    });
  },
};
