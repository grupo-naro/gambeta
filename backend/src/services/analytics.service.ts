import { prisma } from '../db/prisma.js';
import { getEnv } from '../config/env.js';
import { configService } from './config.service.js';
import { fijoVigenteEn } from './turnoFijo.vigencia.js';
import { dayOfWeekInTz, instanteDeJornada, jornadaWindowUtc, minutoDeJornada, sumarDias } from '../utils/tz.js';

const ACTIVE = ['CONFIRMADA', 'COMPLETADA'] as const;

const MOSTRADORES = ['PRINCIPAL', 'SECUNDARIO', 'TERCERO'] as const;
/** El tercero es una caja aparte: sus ventas no entran en el resumen general del buffet. */
const EN_RESUMEN = (tipo: TipoMostrador): boolean => tipo !== 'TERCERO';
type TipoMostrador = (typeof MOSTRADORES)[number];
const NOMBRE_MOSTRADOR: Record<TipoMostrador, string> = { PRINCIPAL: 'Mostrador principal', SECUNDARIO: 'Mostrador secundario', TERCERO: 'Mostrador tercero' };
const redondear = (n: number) => Math.round(n * 100) / 100;
/** Lo vendido en líneas sin costo cargado: no se puede decir cuánto se ganó con eso, así que no entra en la ganancia. */
const unidadesSinCostoMonto = (ls: { cantidad: number; precioUnit: unknown; costoUnit: unknown }[]) => ls.filter((l) => l.costoUnit == null).reduce((a, l) => a + Number(l.precioUnit) * l.cantidad, 0);

/** 'YYYY-MM' a partir de un 'YYYY-MM-DD'. */
const mesDe = (ymd: string) => ymd.slice(0, 7);
/** Suma meses a un 'YYYY-MM'. */
function sumarMesesYm(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export const analyticsService = {
  /**
   * Lo COBRADO en el período, por la fecha en que se cobró: el mismo número que da la Caja para esas fechas
   * (turnos, abonos, cuotas, eventos, academia y sponsors). Antes sumaba el precio de los turnos por su fecha,
   * y por eso no coincidía con la caja: contaba turnos sin cobrar o cobrados en otro mes.
   *
   * `porCobrar` es lo que falta cobrar de los turnos YA JUGADOS del período (terminó su horario): el precio del
   * turno menos lo cobrado, sin contar los turnos de más. Los turnos que todavía no se jugaron no cuentan.
   */
  async ingresos(desde: Date, hasta: Date, ahora: Date = new Date()) {
    const [cobrado, jugados] = await Promise.all([
      prisma.cobro.aggregate({ _sum: { monto: true }, where: { creadoEn: { gte: desde, lt: hasta } } }),
      prisma.reserva.findMany({
        where: { estado: { in: [...ACTIVE] }, fechaInicio: { gte: desde, lt: hasta }, fechaFin: { lte: ahora } },
        select: { monto: true, cobros: { select: { monto: true } } },
      }),
    ]);
    const porCobrar = jugados.reduce((a, r) => a + Math.max(0, Number(r.monto) - r.cobros.reduce((x, c) => x + Number(c.monto), 0)), 0);
    return { total: redondear(Number(cobrado._sum.monto ?? 0)), porCobrar: redondear(porCobrar) };
  },

  /**
   * Cuántos turnos SE USARON en el período, y de qué tipo. Es la base del balance semanal / mensual.
   *
   * Un turno cuenta recién cuando TERMINA (`fechaFin` ya pasó): una confirmada de esta noche todavía
   * no se jugó y se informa aparte como `proximas`. Las canceladas y las que esperaban seña no son
   * turnos jugados: van por separado (`canceladas`, `esperandoSena`).
   *
   * Los abonos se suman a medida que pasan, aunque nadie los haya cobrado ese día: un turno fijo
   * solo se convierte en reserva cuando se cobra, así que además de las reservas se cuentan las
   * ocurrencias pasadas de cada fijo activo (respetando su período, las fechas liberadas y que
   * recién cuentan desde que se cargó el fijo, o desde el inicio de su período si lo tiene) que
   * todavía no tienen reserva. Si el abono se cobró, se cuenta una sola vez, por su reserva.
   *
   * Origen: abono si viene de un turno fijo, socio si es de una suscripción, suelta en cualquier
   * otro caso. Deporte: pádel si el tipo de cancha es "padel", fútbol en cualquier otro caso.
   */
  async reservas(desde: Date, hasta: Date, opts: { desdeYmd: string; hastaYmd: string; ahora?: Date }) {
    const tz = getEnv().TZ_NEGOCIO;
    const ahora = opts.ahora ?? new Date();
    const out = {
      total: 0, proximas: 0, canceladas: 0, esperandoSena: 0,
      porDeporte: { futbol: 0, padel: 0 },
      porOrigen: { sueltas: 0, abonos: 0, socios: 0 },
    };
    const contar = (tipoCancha: string, origen: 'sueltas' | 'abonos' | 'socios') => {
      out.total++;
      if (tipoCancha.toLowerCase() === 'padel') out.porDeporte.padel++; else out.porDeporte.futbol++;
      out.porOrigen[origen]++;
    };

    const rows = await prisma.reserva.findMany({
      where: { fechaInicio: { gte: desde, lt: hasta } },
      select: { estado: true, fechaFin: true, turnoFijoId: true, suscripcionId: true, cancha: { select: { tipo: true } } },
    });
    for (const r of rows) {
      if (r.estado === 'CANCELADA') { out.canceladas++; continue; }
      if (r.estado === 'ESPERANDO_SENA') { out.esperandoSena++; continue; }
      if (r.estado === 'CONFIRMADA' && r.fechaFin > ahora) { out.proximas++; continue; }
      contar(r.cancha.tipo, r.turnoFijoId ? 'abonos' : r.suscripcionId ? 'socios' : 'sueltas');
    }

    // Abonos que pasaron sin que nadie los cobrara (no tienen reserva).
    const fechas: string[] = [];
    for (let f = opts.desdeYmd; f <= opts.hastaYmd && fechas.length < 120; f = sumarDias(f, 1)) fechas.push(f);
    if (fechas.length === 0) return out;

    const cfg = await configService.get();
    const jornada = (fecha: string) => {
      const dia = dayOfWeekInTz(fecha, tz);
      const finde = dia === 0 || dia === 6;
      const apertura = finde ? cfg.horaAperturaFinde : cfg.horaApertura;
      const cierre = finde ? cfg.horaCierreFinde : cfg.horaCierre;
      return { dia, apertura, ...jornadaWindowUtc(fecha, tz, apertura, cierre) };
    };
    const jornadas = new Map(fechas.map((f) => [f, jornada(f)]));
    const inicio = jornadas.get(fechas[0])!.start;
    const fin = jornadas.get(fechas[fechas.length - 1])!.end;

    const [fijos, conReserva] = await Promise.all([
      prisma.turnoFijo.findMany({
        where: { activo: true },
        include: {
          cancha: { select: { tipo: true } },
          excepciones: { where: { fecha: { gte: new Date(opts.desdeYmd + 'T00:00:00.000Z'), lte: new Date(opts.hastaYmd + 'T00:00:00.000Z') } } },
        },
      }),
      // Cualquier estado: una reserva cancelada del fijo también ocupa esa fecha (no se cuenta como usada).
      prisma.reserva.findMany({ where: { turnoFijoId: { not: null }, fechaInicio: { gte: inicio, lt: fin } }, select: { turnoFijoId: true, fechaInicio: true } }),
    ]);
    const materializado = new Set<string>();
    for (const r of conReserva) {
      for (const [fecha, j] of jornadas) if (r.fechaInicio >= j.start && r.fechaInicio < j.end) materializado.add(`${r.turnoFijoId}|${fecha}`);
    }
    const ymdDe = (d: Date) => d.toISOString().slice(0, 10);
    const ymdEnTz = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
    for (const f of fijos) {
      const liberadas = new Set(f.excepciones.map((e) => ymdDe(e.fecha)));
      const desdeFijo = f.vigenciaDesde ? ymdDe(f.vigenciaDesde) : ymdEnTz(f.creadoEn);
      for (const fecha of fechas) {
        const j = jornadas.get(fecha)!;
        if (j.dia !== f.diaSemana || fecha < desdeFijo) continue;
        if (liberadas.has(fecha) || !fijoVigenteEn(f, fecha) || materializado.has(`${f.id}|${fecha}`)) continue;
        // Termina cuando termina su horario, no cuando empieza (cierre a medianoche = fin del día).
        if (instanteDeJornada(fecha, minutoDeJornada(f.horaFin, j.apertura), tz) > ahora) continue;
        contar(f.cancha.tipo, 'abonos');
      }
    }
    return out;
  },

  async canchasTop(desde: Date, hasta: Date) {
    const rows = await prisma.reserva.groupBy({
      by: ['canchaId'],
      where: { estado: { in: [...ACTIVE] }, fechaInicio: { gte: desde, lt: hasta } },
      _count: { canchaId: true },
      orderBy: { _count: { canchaId: 'desc' } },
    });
    return rows.map((r) => ({ canchaId: r.canchaId, reservas: r._count.canchaId }));
  },

  
  horariosPico(desde: Date, hasta: Date) {
    return prisma.$queryRaw<Array<{ hora: number; reservas: bigint }>>`
      SELECT EXTRACT(HOUR FROM "fechaInicio")::int AS hora, COUNT(*) AS reservas
      FROM "Reserva"
      WHERE estado IN ('CONFIRMADA','COMPLETADA') AND "fechaInicio" >= ${desde} AND "fechaInicio" < ${hasta}
      GROUP BY 1 ORDER BY reservas DESC`;
  },

  ocupacion(desde: Date, hasta: Date) {
    return prisma.$queryRaw<Array<{ dia: number; hora: number; reservas: bigint }>>`
      SELECT EXTRACT(DOW FROM "fechaInicio")::int AS dia, EXTRACT(HOUR FROM "fechaInicio")::int AS hora, COUNT(*) AS reservas
      FROM "Reserva"
      WHERE estado IN ('CONFIRMADA','COMPLETADA') AND "fechaInicio" >= ${desde} AND "fechaInicio" < ${hasta}
      GROUP BY 1,2 ORDER BY dia, hora`;
  },

  /**
   * Ventas del buffet en el período, separadas por mostrador (el buffet tiene tres puestos, principal,
   * secundario y tercero, cada uno con su caja). Siempre devuelve los tres, aunque no hayan vendido.
   * El tercero es una caja aparte: se informa como mostrador (`enResumen: false`) pero NO suma al total
   * general ni a los totales, productos y más vendido de cada día. Las ventas
   * son los tickets; los alquileres (pecheras, etc.) van aparte porque no son venta de buffet. El día
   * de cada ticket es el de la hora argentina en que se vendió. `dias` trae TODOS los días del rango
   * (también los sin ventas), el más nuevo primero, con el desglose por medio de pago, por mostrador y
   * por producto.
   */
  async buffet(desde: Date, hasta: Date, rango: { desdeYmd: string; hastaYmd: string }) {
    const tz = getEnv().TZ_NEGOCIO;
    const diaEnTz = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const [tickets, alquileres, filas] = await Promise.all([
      prisma.ticketBuffet.findMany({
        where: { creadoEn: { gte: desde, lt: hasta } },
        select: {
          total: true, medioPago: true, creadoEn: true,
          caja: { select: { mostrador: { select: { tipo: true } } } },
          lineas: { select: { cantidad: true, precioUnit: true, producto: { select: { id: true, nombre: true } } } },
        },
      }),
      prisma.alquiler.findMany({
        where: { entregadoEn: { gte: desde, lt: hasta } },
        select: { total: true, caja: { select: { mostrador: { select: { tipo: true } } } } },
      }),
      prisma.mostrador.findMany({ select: { tipo: true, nombre: true } }),
    ]);
    const nombres = new Map(filas.map((m) => [m.tipo as TipoMostrador, m.nombre]));

    type Prod = Map<string, { nombre: string; unidades: number; monto: number }>;
    const sumarProducto = (m: Prod, id: string, nombre: string, unidades: number, monto: number) => {
      const p = m.get(id) ?? { nombre, unidades: 0, monto: 0 };
      p.unidades += unidades; p.monto += monto; m.set(id, p);
    };
    const porUnidades = (m: Prod) => [...m.values()].sort((x, y) => y.unidades - x.unidades || y.monto - x.monto || x.nombre.localeCompare(y.nombre));

    const acc = Object.fromEntries(MOSTRADORES.map((t) => [t, {
      monto: 0, tickets: 0, unidades: 0, alquileres: 0,
      porMedio: { EFECTIVO: 0, TRANSFERENCIA: 0 },
      productos: new Map() as Prod,
    }]));
    type Acc = (typeof acc)[TipoMostrador];
    const dias = new Map<string, {
      unidades: number; efectivo: number; transferencia: number; total: number;
      mostradores: Record<TipoMostrador, { unidades: number; total: number }>; productos: Prod;
    }>();
    const productosTotal: Prod = new Map();
    const diaDe = (fecha: string) => {
      let d = dias.get(fecha);
      if (!d) { d = { unidades: 0, efectivo: 0, transferencia: 0, total: 0, mostradores: { PRINCIPAL: { unidades: 0, total: 0 }, SECUNDARIO: { unidades: 0, total: 0 }, TERCERO: { unidades: 0, total: 0 } }, productos: new Map() }; dias.set(fecha, d); }
      return d;
    };

    for (const t of tickets) {
      const tipo = t.caja.mostrador.tipo as TipoMostrador;
      const a: Acc = acc[tipo];
      const total = Number(t.total);
      a.monto += total; a.tickets += 1; a.porMedio[t.medioPago] += total;
      const d = diaDe(diaEnTz.format(t.creadoEn));
      const enResumen = EN_RESUMEN(tipo);
      d.mostradores[tipo].total += total;
      if (enResumen) {
        d.total += total;
        if (t.medioPago === 'EFECTIVO') d.efectivo += total; else d.transferencia += total;
      }
      for (const l of t.lineas) {
        const monto = Number(l.precioUnit) * l.cantidad;
        a.unidades += l.cantidad;
        d.mostradores[tipo].unidades += l.cantidad;
        sumarProducto(a.productos, l.producto.id, l.producto.nombre, l.cantidad, monto);
        if (enResumen) {
          d.unidades += l.cantidad;
          sumarProducto(d.productos, l.producto.id, l.producto.nombre, l.cantidad, monto);
          sumarProducto(productosTotal, l.producto.id, l.producto.nombre, l.cantidad, monto);
        }
      }
    }
    for (const al of alquileres) acc[al.caja.mostrador.tipo as TipoMostrador].alquileres += Number(al.total);

    const mostradores = MOSTRADORES.map((tipo) => {
      const a = acc[tipo];
      return {
        tipo, nombre: nombres.get(tipo) ?? NOMBRE_MOSTRADOR[tipo],
        enResumen: EN_RESUMEN(tipo),
        monto: a.monto, tickets: a.tickets, unidades: a.unidades,
        ticketPromedio: a.tickets ? redondear(a.monto / a.tickets) : 0,
        alquileres: a.alquileres, porMedio: a.porMedio,
        topProductos: porUnidades(a.productos).slice(0, 5),
      };
    });
    const sum = (fn: (m: (typeof mostradores)[number]) => number) => mostradores.filter((m) => m.enResumen).reduce((s, m) => s + fn(m), 0);
    const monto = sum((m) => m.monto);
    const nTickets = sum((m) => m.tickets);
    const top = porUnidades(productosTotal)[0];

    // Todos los días del rango, también los sin ventas, el más nuevo primero.
    const lista = [];
    for (let fecha = rango.hastaYmd; fecha >= rango.desdeYmd; fecha = sumarDias(fecha, -1)) {
      const d = dias.get(fecha) ?? diaDe(fecha);
      lista.push({ fecha, unidades: d.unidades, efectivo: d.efectivo, transferencia: d.transferencia, total: d.total, mostradores: d.mostradores, productos: porUnidades(d.productos) });
    }

    return {
      total: {
        monto, tickets: nTickets, unidades: sum((m) => m.unidades),
        ticketPromedio: nTickets ? redondear(monto / nTickets) : 0,
        alquileres: sum((m) => m.alquileres),
        porMedio: { EFECTIVO: sum((m) => m.porMedio.EFECTIVO), TRANSFERENCIA: sum((m) => m.porMedio.TRANSFERENCIA) },
        masVendido: top ? { nombre: top.nombre, unidades: top.unidades } : null,
      },
      mostradores,
      dias: lista,
    };
  },

  /**
   * El resultado del período: lo que entró (cobros de canchas, fijos, academia, sponsors… más las ventas del buffet),
   * menos el costo de la mercadería vendida y menos los gastos cargados. El mostrador tercero es una caja aparte y no entra.
   * Las unidades vendidas sin costo cargado se avisan aparte: no restan nada, así que el resultado sale de más por ellas.
   */
  async resultado(desde: Date, hasta: Date, rango: { desdeYmd: string; hastaYmd: string }) {
    const [cobros, lineas, sinCargo, gastos] = await Promise.all([
      prisma.cobro.findMany({
        where: { creadoEn: { gte: desde, lt: hasta } },
        select: { monto: true, origen: true, suscripcionId: true, bloqueoId: true, bloqueoMes: true, turnoFijoId: true, sponsorId: true },
      }),
      prisma.ventaBuffet.findMany({
        where: { ticket: { creadoEn: { gte: desde, lt: hasta }, caja: { mostrador: { tipo: { not: 'TERCERO' } } } } },
        select: { cantidad: true, precioUnit: true, costoUnit: true, producto: { select: { categoria: true } } },
      }),
      prisma.consumoSinCargoLinea.findMany({
        where: { consumo: { creadoEn: { gte: desde, lt: hasta } } },
        select: { cantidad: true, precioUnit: true, costoUnit: true },
      }),
      prisma.gasto.aggregate({
        where: { fecha: { gte: new Date(rango.desdeYmd + 'T00:00:00.000Z'), lte: new Date(rango.hastaYmd + 'T00:00:00.000Z') } },
        _sum: { montoPesos: true }, _count: true,
      }),
    ]);

    // Mismo criterio que la caja: el concepto sale de a qué pertenece el cobro (y de su origen si ya no tiene destino).
    const porConcepto = { turnos: 0, cuotas: 0, abonos: 0, eventos: 0, academia: 0, sponsors: 0 };
    for (const c of cobros) {
      const m = Number(c.monto);
      if (c.sponsorId || c.origen === 'SPONSOR') porConcepto.sponsors += m;
      else if (c.suscripcionId) porConcepto.cuotas += m;
      else if (c.origen === 'ACADEMIA' || c.bloqueoMes) porConcepto.academia += m;
      else if (c.bloqueoId || c.origen === 'EVENTO') porConcepto.eventos += m;
      else if (c.turnoFijoId || c.origen === 'ABONO') porConcepto.abonos += m;
      else porConcepto.turnos += m;
    }
    const canchas = Object.values(porConcepto).reduce((a, b) => a + b, 0);

    let ventas = 0; let accesorios = 0; let costoMercaderia = 0; let unidadesSinCosto = 0;
    for (const l of lineas) {
      const monto = Number(l.precioUnit) * l.cantidad;
      ventas += monto;
      if (l.producto.categoria === 'ACCESORIO') accesorios += monto;
      if (l.costoUnit == null) unidadesSinCosto += l.cantidad; else costoMercaderia += Number(l.costoUnit) * l.cantidad;
    }
    const sinCargoValor = sinCargo.reduce((a, l) => a + Number(l.precioUnit) * l.cantidad, 0);
    const sinCargoCosto = sinCargo.reduce((a, l) => a + (l.costoUnit == null ? 0 : Number(l.costoUnit) * l.cantidad), 0);
    const gastosTotal = Number(gastos._sum.montoPesos ?? 0);
    const ingresos = canchas + ventas;

    return {
      ingresos: { canchas: redondear(canchas), buffet: redondear(ventas), total: redondear(ingresos), porConcepto },
      buffet: {
        ventas: redondear(ventas), accesorios: redondear(accesorios), costoMercaderia: redondear(costoMercaderia),
        ganancia: redondear(ventas - unidadesSinCostoMonto(lineas) - costoMercaderia), unidadesSinCosto,
        sinCargoValor: redondear(sinCargoValor), sinCargoCosto: redondear(sinCargoCosto),
      },
      gastos: { total: redondear(gastosTotal), cantidad: gastos._count },
      resultado: redondear(ingresos - costoMercaderia - gastosTotal),
    };
  },

  /**
   * La academia (entrenamientos recurrentes con valor mensual): lo cobrado en el período y lo que se debe.
   *
   * Cobrado: los cobros de un mes de entrenamiento hechos entre `desde` y `hasta` (por la fecha en que
   * se cobró, como la caja), aunque el entrenamiento ya se haya eliminado.
   *
   * Debe: por cada entrenamiento con valor, cada mes de su período hasta el mes actual (el mes en curso
   * cuenta, uno futuro no) que no esté pago por completo. No depende del período elegido: es lo que se
   * debe hoy. Sin fecha de inicio cuenta desde el mes en que se creó.
   */
  async academia(desde: Date, hasta: Date) {
    const tz = getEnv().TZ_NEGOCIO;
    const dia = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    const mesActual = mesDe(dia.format(new Date()));

    const [cobrosPeriodo, bloqueos, cobrosPorMes, montosPropios] = await Promise.all([
      prisma.cobro.findMany({
        // Origen ACADEMIA: los meses de un entrenamiento y también las clases cobradas clase por clase.
        where: { OR: [{ bloqueoMes: { not: null } }, { origen: 'ACADEMIA' }], creadoEn: { gte: desde, lt: hasta } },
        select: { monto: true, medio: true, bloqueoId: true },
      }),
      // Los de valor mensual y los que se cobran clase por clase (sin valor, pero con sector).
      prisma.bloqueo.findMany({
        where: { motivo: 'ENTRENAMIENTO', recurrente: true, OR: [{ valor: { not: null } }, { sectorAcademia: { not: null } }] },
        include: { cancha: { select: { nombre: true } } },
        orderBy: { creadoEn: 'asc' },
      }),
      prisma.cobro.groupBy({ by: ['bloqueoId', 'bloqueoMes'], where: { bloqueoMes: { not: null }, bloqueoId: { not: null } }, _sum: { monto: true } }),
      // Los meses con monto propio (o en 0): sin fila, el mes vale el valor de la clase.
      prisma.bloqueoMesMonto.findMany(),
    ]);

    // Clase por clase: lo que se debe son las clases ya dadas (hasta hoy) con monto puesto y sin pagar por completo.
    const hoyYmd = dia.format(new Date());
    const idsPorClase = bloqueos.filter((b) => b.valor == null).map((b) => b.id);
    const [semanas, cobrosPorFecha] = idsPorClase.length === 0 ? [[], []] : await Promise.all([
      prisma.bloqueoSemana.findMany({ where: { bloqueoId: { in: idsPorClase }, fecha: { lte: new Date(hoyYmd + 'T00:00:00.000Z') } } }),
      prisma.cobro.groupBy({ by: ['bloqueoId', 'bloqueoFecha'], where: { bloqueoId: { in: idsPorClase }, bloqueoFecha: { not: null } }, _sum: { monto: true } }),
    ]);
    const pagadoFecha = new Map(cobrosPorFecha.map((c) => [c.bloqueoId + '|' + (c.bloqueoFecha as Date).toISOString().slice(0, 10), Number(c._sum.monto ?? 0)]));

    const sectorDe = new Map(bloqueos.map((b) => [b.id, b.sectorAcademia ?? null]));
    const cobradoPorSector = new Map<string | null, number>();
    const porMedio = { EFECTIVO: 0, TRANSFERENCIA: 0 };
    const cobradoPorBloqueo = new Map<string, number>();
    let cobrado = 0;
    for (const c of cobrosPeriodo) {
      const m = Number(c.monto);
      cobrado += m; porMedio[c.medio] += m;
      if (c.bloqueoId) cobradoPorBloqueo.set(c.bloqueoId, (cobradoPorBloqueo.get(c.bloqueoId) ?? 0) + m);
      const sector = (c.bloqueoId ? sectorDe.get(c.bloqueoId) : null) ?? null;
      cobradoPorSector.set(sector, (cobradoPorSector.get(sector) ?? 0) + m);
    }

    // Lo pagado de cada mes de cada entrenamiento: 'bloqueoId|YYYY-MM' → monto.
    const pagado = new Map<string, number>();
    for (const r of cobrosPorMes) pagado.set(r.bloqueoId + '|' + (r.bloqueoMes as Date).toISOString().slice(0, 7), Number(r._sum.monto ?? 0));

    const propios = new Map(montosPropios.map((f) => [f.bloqueoId + '|' + f.mes.toISOString().slice(0, 7), Number(f.monto)]));
    let debeTotal = 0;
    const debePorSector = new Map<string | null, number>();
    const cuentaPorSector = new Map<string | null, number>();
    const entrenamientos = bloqueos.map((b) => {
      const sector = b.sectorAcademia ?? null;
      const porClase = b.valor == null;
      let debe = 0; let mesesConDeuda = 0; let clasesConDeuda = 0;
      if (porClase) {
        for (const sm of semanas) {
          if (sm.bloqueoId !== b.id) continue;
          const falta = Math.max(0, Number(sm.monto) - (pagadoFecha.get(b.id + '|' + sm.fecha.toISOString().slice(0, 10)) ?? 0));
          if (falta > 0) { debe += falta; clasesConDeuda += 1; }
        }
      } else {
        const valor = Number(b.valor);
        const inicio = b.vigenciaDesde ? b.vigenciaDesde.toISOString().slice(0, 7) : mesDe(dia.format(b.creadoEn));
        const fin = b.vigenciaHasta && b.vigenciaHasta.toISOString().slice(0, 7) < mesActual ? b.vigenciaHasta.toISOString().slice(0, 7) : mesActual;
        // Tope de 60 meses para no recorrer una vida si alguien carga un inicio muy viejo.
        for (let m = inicio, i = 0; m <= fin && i < 60; m = sumarMesesYm(m, 1), i++) {
          const falta = Math.max(0, (propios.get(b.id + '|' + m) ?? valor) - (pagado.get(b.id + '|' + m) ?? 0));
          if (falta > 0) { debe += falta; mesesConDeuda += 1; }
        }
      }
      debeTotal += debe;
      debePorSector.set(sector, (debePorSector.get(sector) ?? 0) + debe);
      cuentaPorSector.set(sector, (cuentaPorSector.get(sector) ?? 0) + 1);
      return {
        id: b.id, nombre: b.nota?.trim() || 'Entrenamiento', cancha: b.cancha.nombre,
        diaSemana: b.diaSemana, horaInicio: b.horaInicio, horaFin: b.horaFin, valor: porClase ? null : Number(b.valor),
        sector, porClase, cobrado: cobradoPorBloqueo.get(b.id) ?? 0, debe, mesesConDeuda, clasesConDeuda,
      };
    });

    // Por sector (los tres de la academia y "sin sector"); solo los que tienen algo.
    const porSector = ([ 'FUTBOL_FEMENINO', 'FUTBOL_MASCULINO', 'PADEL', null ] as (string | null)[])
      .map((sector) => ({ sector, cobrado: cobradoPorSector.get(sector) ?? 0, debe: debePorSector.get(sector) ?? 0, entrenamientos: cuentaPorSector.get(sector) ?? 0 }))
      .filter((x) => x.cobrado > 0 || x.debe > 0 || x.entrenamientos > 0);

    return { total: { cobrado, porMedio, debe: debeTotal, entrenamientos: entrenamientos.length, porSector }, entrenamientos };
  },

  /**
   * Lo cobrado por día (hora argentina), igual que la caja. `Cobro.creadoEn` es un timestamp SIN zona (se guarda
   * en UTC), a diferencia de `Reserva.fechaInicio`: primero se lo marca como UTC y recién ahí se pasa a Argentina.
   */
  ingresosPorDia(desde: Date, hasta: Date) {
    return prisma.$queryRaw<Array<{ fecha: string; total: number }>>`
      SELECT to_char((("creadoEn" AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires')::date, 'YYYY-MM-DD') AS fecha,
             SUM("monto")::float8 AS total
      FROM "Cobro"
      WHERE "creadoEn" >= ${desde} AND "creadoEn" < ${hasta}
      GROUP BY 1 ORDER BY 1`;
  },

  // Tres consultas y no una: `COUNT(DISTINCT visitanteId)` no se puede derivar sumando los
  // subtotales (el mismo visitante puede aparecer en dos filas), así que cada nivel de
  // agregación tiene que contar sus propios únicos.
  async origenes(desde: Date, hasta: Date) {
    const [totales, porTipo, porEtiqueta] = await Promise.all([
      prisma.$queryRaw<Array<{ visitas: bigint; unicos: bigint }>>`
        SELECT COUNT(*) AS visitas, COUNT(DISTINCT "visitanteId") AS unicos
        FROM "Visita"
        WHERE "creadoEn" >= ${desde} AND "creadoEn" < ${hasta}`,
      prisma.$queryRaw<Array<{ tipo: string; visitas: bigint; unicos: bigint }>>`
        SELECT tipo::text AS tipo, COUNT(*) AS visitas, COUNT(DISTINCT "visitanteId") AS unicos
        FROM "Visita"
        WHERE "creadoEn" >= ${desde} AND "creadoEn" < ${hasta}
        GROUP BY 1 ORDER BY visitas DESC`,
      // `etiqueta` no tiene allowlist (es deliberado: así un QR nuevo no toca código), así que
      // alguien paseando por /r/aaa, /r/aab... podría generar miles de filas acá. LIMIT 50
      // corta esa cola sin afectar el resultado real: ya viene ordenado por visitas DESC, así
      // que lo que se corta es siempre lo menos relevante.
      prisma.$queryRaw<Array<{ etiqueta: string | null; tipo: string; visitas: bigint; unicos: bigint }>>`
        SELECT etiqueta, tipo::text AS tipo, COUNT(*) AS visitas, COUNT(DISTINCT "visitanteId") AS unicos
        FROM "Visita"
        WHERE "creadoEn" >= ${desde} AND "creadoEn" < ${hasta}
        GROUP BY 1, 2 ORDER BY visitas DESC LIMIT 50`,
    ]);
    return {
      total: Number(totales[0]?.visitas ?? 0),
      unicos: Number(totales[0]?.unicos ?? 0),
      porTipo,
      porEtiqueta,
    };
  },
};
