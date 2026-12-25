import { describe, it, expect } from 'vitest';
import { etiquetaMes, estadoMes, mesesParaCarga, type MesBloqueo } from './meses-bloqueo';

const m = (mes: string, o: Partial<MesBloqueo> = {}): MesBloqueo => ({ mes, monto: 50000, propio: false, pagado: 0, saldo: 50000, cobros: [], ...o });

describe('etiquetaMes', () => {
  it('escribe el mes como se habla', () => {
    expect(etiquetaMes('2030-05')).toBe('Mayo 2030');
    expect(etiquetaMes('2031-01')).toBe('Enero 2031');
    expect(etiquetaMes('2030-12')).toBe('Diciembre 2030');
  });
});

describe('estadoMes', () => {
  it('sin pagos: no pagó', () => {
    expect(estadoMes(m('2030-05'))).toEqual({ tipo: 'no-pago', texto: 'No pagó' });
  });
  it('pago parcial: debe el resto y dice cuánto pagó', () => {
    expect(estadoMes(m('2030-05', { pagado: 20000, saldo: 30000 }))).toEqual({ tipo: 'parcial', texto: 'Debe $30.000 (pagó $20.000)' });
  });
  it('saldo cero con pagos: pagado', () => {
    expect(estadoMes(m('2030-05', { pagado: 50000, saldo: 0 }))).toEqual({ tipo: 'pago', texto: 'Pagado' });
  });
  it('monto 0: sin cargo', () => {
    expect(estadoMes(m('2030-05', { monto: 0, saldo: 0 }))).toEqual({ tipo: 'sin-cargo', texto: 'Sin cargo' });
  });
});

describe('mesesParaCarga', () => {
  const lista = ['2030-03', '2030-04', '2030-05', '2030-06', '2030-07'].map((x) => m(x));
  it('devuelve los primeros N meses desde el actual, en orden', () => {
    expect(mesesParaCarga(lista, '2030-05', 2)).toEqual(['2030-05', '2030-06']);
  });
  it('no incluye meses anteriores al actual y no pasa de los que hay', () => {
    expect(mesesParaCarga(lista, '2030-06', 5)).toEqual(['2030-06', '2030-07']);
  });
  it('cantidad 0 o negativa no devuelve nada', () => {
    expect(mesesParaCarga(lista, '2030-05', 0)).toEqual([]);
    expect(mesesParaCarga(lista, '2030-05', -3)).toEqual([]);
  });
});
