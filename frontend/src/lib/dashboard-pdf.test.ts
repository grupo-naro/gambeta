import { describe, it, expect } from 'vitest';
import { filasPorDia, fmtYmd, nombreArchivoPdf, pdfAcademia, pdfBuffet, pdfCanchas, pdfGastos, pdfResultado, pdfSinCargo } from './dashboard-pdf';
import type { GastosDelMes } from './gastos';
import type { SinCargoReporte } from './sin-cargo';
import type { AcademiaResumen, BuffetDia, BuffetResumen, ResultadoResumen } from './types';

const dia = (fecha: string, unidades: number, efectivo: number, transferencia: number): BuffetDia => ({
  fecha, unidades, efectivo, transferencia, total: efectivo + transferencia,
  mostradores: { PRINCIPAL: { unidades, total: efectivo + transferencia }, SECUNDARIO: { unidades: 0, total: 0 }, TERCERO: { unidades: 0, total: 0 } },
  productos: [{ nombre: 'Coca', unidades, monto: efectivo + transferencia }],
});

const buffet: BuffetResumen = {
  total: { monto: 1379500, tickets: 12, unidades: 248, ticketPromedio: 114958, alquileres: 0, porMedio: { EFECTIVO: 1054400, TRANSFERENCIA: 325100 }, masVendido: { nombre: 'cerveza brahma 1 lt', unidades: 90 } },
  mostradores: [
    { tipo: 'PRINCIPAL', nombre: 'Mostrador principal', enResumen: true, monto: 1000000, tickets: 8, unidades: 180, ticketPromedio: 125000, alquileres: 0, porMedio: { EFECTIVO: 800000, TRANSFERENCIA: 200000 }, topProductos: [{ nombre: 'cerveza brahma 1 lt', unidades: 70, monto: 500000 }] },
    { tipo: 'SECUNDARIO', nombre: 'Mostrador secundario', enResumen: true, monto: 379500, tickets: 4, unidades: 68, ticketPromedio: 94875, alquileres: 0, porMedio: { EFECTIVO: 254400, TRANSFERENCIA: 125100 }, topProductos: [] },
  ],
  dias: [dia('2026-11-09', 0, 0, 0), dia('2026-11-08', 62, 243600, 74600), dia('2026-11-07', 186, 810800, 250500)],
};

describe('filasPorDia', () => {
  it('omite los días sin ventas y agrega el total', () => {
    const filas = filasPorDia(buffet.dias);
    expect(filas).toHaveLength(3); // dos días + total
    expect(filas[0][0]).toBe('dom 08/11');
    expect(filas[2]).toEqual(['Total', '248', '$1.054.400', '$325.100', '$1.379.500']);
  });
  it('sin ventas no hay filas ni total', () => {
    expect(filasPorDia([dia('2026-11-09', 0, 0, 0)])).toEqual([]);
  });
});

describe('nombres y fechas', () => {
  it('arma el nombre del archivo con la vista y el período', () => {
    expect(nombreArchivoPdf('buffet', { desde: '2026-11-02', hasta: '2026-11-08', etiqueta: 'Esta semana' })).toBe('gambeteando-buffet-2026-11-02_2026-11-08.pdf');
  });
  it('escribe la fecha día/mes/año', () => {
    expect(fmtYmd('2026-11-08')).toBe('08/11/2026');
  });
});

describe('generación del PDF', () => {
  const periodo = { desde: '2026-11-02', hasta: '2026-11-08', etiqueta: 'Esta semana' };
  const esPdf = (d: { output: (t: 'arraybuffer') => ArrayBuffer }) => new TextDecoder().decode(new Uint8Array(d.output('arraybuffer')).slice(0, 5));

  it('el PDF del buffet es un PDF válido', () => {
    const doc = pdfBuffet(buffet, periodo);
    expect(esPdf(doc)).toBe('%PDF-');
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1);
  });
  it('el PDF del buffet sin ventas también se genera', () => {
    const vacio: BuffetResumen = { ...buffet, total: { ...buffet.total, monto: 0, tickets: 0, unidades: 0, masVendido: null }, mostradores: buffet.mostradores.map((m) => ({ ...m, monto: 0, topProductos: [] })), dias: [dia('2026-11-08', 0, 0, 0)] };
    expect(esPdf(pdfBuffet(vacio, periodo))).toBe('%PDF-');
  });
  it('el PDF de la academia es un PDF válido, con y sin entrenamientos', () => {
    const academia: AcademiaResumen = {
      total: { cobrado: 150000, porMedio: { EFECTIVO: 50000, TRANSFERENCIA: 100000 }, debe: 80000, entrenamientos: 3, porSector: [{ sector: 'PADEL', cobrado: 50000, debe: 80000, entrenamientos: 2 }, { sector: null, cobrado: 100000, debe: 0, entrenamientos: 1 }] },
      entrenamientos: [
        { id: 'a', nombre: 'Escuelita', cancha: 'Fútbol 1', diaSemana: 2, horaInicio: '17:00', horaFin: '18:00', valor: 50000, sector: null, porClase: false, cobrado: 100000, debe: 0, mesesConDeuda: 0, clasesConDeuda: 0 },
        { id: 'b', nombre: 'Clases de pádel', cancha: 'Pádel 1', diaSemana: 3, horaInicio: '19:00', horaFin: '20:00', valor: 30000, sector: 'PADEL', porClase: false, cobrado: 50000, debe: 80000, mesesConDeuda: 2, clasesConDeuda: 0 },
        { id: 'c', nombre: 'Pádel Juan', cancha: 'Pádel 1', diaSemana: 5, horaInicio: '21:00', horaFin: '22:00', valor: null, sector: 'PADEL', porClase: true, cobrado: 8000, debe: 8000, mesesConDeuda: 0, clasesConDeuda: 1 },
      ],
    };
    expect(esPdf(pdfAcademia(academia, periodo))).toBe('%PDF-');
    expect(esPdf(pdfAcademia({ total: { ...academia.total, cobrado: 0, debe: 0, entrenamientos: 0, porSector: [] }, entrenamientos: [] }, periodo))).toBe('%PDF-');
    expect(nombreArchivoPdf('academia', periodo)).toBe('gambeteando-academia-2026-11-02_2026-11-08.pdf');
  });
  it('el PDF de canchas es un PDF válido', () => {
    const doc = pdfCanchas({
      ingresos: 5000000,
      porCobrar: 320000,
      reservas: { total: 120, proximas: 5, canceladas: 3, esperandoSena: 1, porDeporte: { futbol: 90, padel: 30 }, porOrigen: { sueltas: 60, abonos: 50, socios: 10 } },
      canchaTop: 'Cancha 1',
      ingresosPorDia: [{ fecha: '2026-11-08', total: 100000 }, { fecha: '2026-11-07', total: 250000 }],
    }, periodo);
    expect(esPdf(doc)).toBe('%PDF-');
  });
});

describe('PDF del resultado, los gastos y el sin cargo', () => {
  const periodo = { desde: '2026-12-01', hasta: '2026-12-31', etiqueta: 'Este mes' };
  const esPdf = (d: { output: (t: 'arraybuffer') => ArrayBuffer }) => new TextDecoder().decode(new Uint8Array(d.output('arraybuffer')).slice(0, 5));

  it('el nombre del archivo sirve para las vistas nuevas', () => {
    expect(nombreArchivoPdf('resultado', periodo)).toBe('gambeteando-resultado-2026-12-01_2026-12-31.pdf');
    expect(nombreArchivoPdf('gastos', periodo)).toBe('gambeteando-gastos-2026-12-01_2026-12-31.pdf');
    expect(nombreArchivoPdf('sin-cargo', periodo)).toBe('gambeteando-sin-cargo-2026-12-01_2026-12-31.pdf');
  });
  it('el PDF del resultado se genera con y sin movimientos', () => {
    const r: ResultadoResumen = {
      ingresos: { canchas: 140000, buffet: 80000, total: 220000, porConcepto: { turnos: 0, cuotas: 0, abonos: 50000, eventos: 30000, academia: 40000, sponsors: 20000 } },
      buffet: { ventas: 80000, accesorios: 60000, costoMercaderia: 50000, ganancia: 30000, unidadesSinCosto: 3, sinCargoValor: 4000, sinCargoCosto: 2000 },
      gastos: { total: 125000, cantidad: 2 }, resultado: 45000,
    };
    expect(esPdf(pdfResultado(r, periodo))).toBe('%PDF-');
    const cero: ResultadoResumen = { ingresos: { canchas: 0, buffet: 0, total: 0, porConcepto: { turnos: 0, cuotas: 0, abonos: 0, eventos: 0, academia: 0, sponsors: 0 } }, buffet: { ventas: 0, accesorios: 0, costoMercaderia: 0, ganancia: 0, unidadesSinCosto: 0, sinCargoValor: 0, sinCargoCosto: 0 }, gastos: { total: 0, cantidad: 0 }, resultado: 0 };
    expect(esPdf(pdfResultado(cero, periodo))).toBe('%PDF-');
  });
  it('el PDF de gastos lista cada gasto, con dólares y su cotización', () => {
    const g: GastosDelMes = {
      gastos: [
        { id: '1', fecha: '2026-12-08', concepto: 'Luz', moneda: 'ARS', monto: 25000, cotizacion: null, montoPesos: 25000 },
        { id: '2', fecha: '2026-12-09', concepto: 'Redes', moneda: 'USD', monto: 100, cotizacion: 1000, montoPesos: 100000 },
      ],
      resumen: { total: 125000, pesos: 25000, dolares: 100, semanas: [{ desde: '2026-12-07', hasta: '2026-12-13', total: 125000 }] }, ultimaCotizacion: 1000,
    };
    expect(esPdf(pdfGastos(g, periodo))).toBe('%PDF-');
    expect(esPdf(pdfGastos({ gastos: [], resumen: { total: 0, pesos: 0, dolares: 0, semanas: [] }, ultimaCotizacion: null }, periodo))).toBe('%PDF-');
  });
  it('el PDF del sin cargo se genera con y sin consumos', () => {
    const r: SinCargoReporte = {
      consumos: [{ id: 'c', creadoEn: '2026-12-08T15:00:00.000Z', mostrador: 'Principal', motivo: 'CORTESIA', destinatario: 'Juan', nota: null, valor: 4000, lineas: [{ productoId: 'p', nombre: 'Coca', cantidad: 2, precioUnit: 2000, costoUnit: 1000 }] }],
      resumen: { unidades: 2, valor: 4000, costo: 2000, unidadesSinCosto: 0, porMotivo: [{ motivo: 'CORTESIA', unidades: 2, valor: 4000 }], porProducto: [{ productoId: 'p', nombre: 'Coca', unidades: 2, valor: 4000 }] },
    };
    expect(esPdf(pdfSinCargo(r, periodo))).toBe('%PDF-');
    expect(esPdf(pdfSinCargo({ consumos: [], resumen: { unidades: 0, valor: 0, costo: 0, unidadesSinCosto: 0, porMotivo: [], porProducto: [] } }, periodo))).toBe('%PDF-');
  });
});
