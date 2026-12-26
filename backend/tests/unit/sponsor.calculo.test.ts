import { describe, it, expect } from 'vitest';
import { calcularAlertas, vencimientoDe, type SponsorCalc } from '../../src/services/sponsor.calculo.js';

const base = (o: Partial<SponsorCalc> = {}): SponsorCalc => ({
  id: 's1', nombre: 'Bebidas Sol', montoMensual: 100000, diaVencimiento: 10, desde: '2026-10', hasta: null,
  propios: new Map(), cobrado: new Map(), ...o,
});

describe('vencimientoDe', () => {
  it('arma la fecha de vencimiento del mes', () => { expect(vencimientoDe('2026-12', 10)).toBe('2026-12-10'); expect(vencimientoDe('2026-02', 5)).toBe('2026-02-05'); });
});

describe('calcularAlertas', () => {
  it('no avisa más de 5 días antes del vencimiento', () => {
    const r = calcularAlertas([base({ desde: '2026-12' })], '2026-12-04');
    expect(r).toEqual([]);
  });
  it('avisa "por vencer" desde 5 días antes', () => {
    const r = calcularAlertas([base({ desde: '2026-12' })], '2026-12-05');
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ sponsorId: 's1', mes: '2026-12', saldo: 100000, vencido: false, diasParaVencer: 5, vencimiento: '2026-12-10' });
  });
  it('avisa "vencido" pasado el día, con días de atraso', () => {
    const r = calcularAlertas([base({ desde: '2026-12' })], '2026-12-13');
    expect(r[0]).toMatchObject({ vencido: true, diasParaVencer: -3 });
  });
  it('el mismo día del vencimiento todavía no está vencido', () => {
    expect(calcularAlertas([base({ desde: '2026-12' })], '2026-12-10')[0].vencido).toBe(false);
  });
  it('un mes pago por completo no avisa; uno pago en parte avisa por el saldo', () => {
    expect(calcularAlertas([base({ desde: '2026-12', cobrado: new Map([['2026-12', 100000]]) })], '2026-12-20')).toEqual([]);
    const r = calcularAlertas([base({ desde: '2026-12', cobrado: new Map([['2026-12', 40000]]) })], '2026-12-20');
    expect(r[0].saldo).toBe(60000);
  });
  it('usa el monto propio del mes y un mes en 0 no avisa', () => {
    const r = calcularAlertas([base({ desde: '2026-12', propios: new Map([['2026-12', 150000]]) })], '2026-12-20');
    expect(r[0].monto).toBe(150000);
    expect(calcularAlertas([base({ desde: '2026-12', propios: new Map([['2026-12', 0]]) })], '2026-12-20')).toEqual([]);
  });
  it('avisa los meses atrasados sin pago, del más viejo al más nuevo', () => {
    const r = calcularAlertas([base()], '2026-12-20');
    expect(r.map((a) => a.mes)).toEqual(['2026-10', '2026-11', '2026-12']);
  });
  it('avisa el mes que viene si su vencimiento está a menos de 5 días', () => {
    const r = calcularAlertas([base({ desde: '2026-12' })], '2026-12-31', 5);
    expect(r.map((a) => a.mes)).toEqual(['2026-12']);
    const r2 = calcularAlertas([base({ desde: '2026-12', cobrado: new Map([['2026-12', 100000]]), diaVencimiento: 3 })], '2026-12-30');
    expect(r2.map((a) => a.mes)).toEqual(['2027-01']);
  });
  it('no avisa fuera del contrato (antes del inicio o después de la baja)', () => {
    expect(calcularAlertas([base({ desde: '2027-01' })], '2026-12-20')).toEqual([]);
    expect(calcularAlertas([base({ hasta: '2026-10' })], '2026-12-20').map((a) => a.mes)).toEqual(['2026-10']);
  });
  it('ordena por urgencia: primero los más atrasados', () => {
    const a = base({ id: 'a', nombre: 'A', desde: '2026-12', diaVencimiento: 20 });
    const b = base({ id: 'b', nombre: 'B', desde: '2026-12', diaVencimiento: 5 });
    expect(calcularAlertas([a, b], '2026-12-18').map((x) => x.sponsorId)).toEqual(['b', 'a']);
  });
});
