import { describe, it, expect } from 'vitest';
import { etiquetaMes, estadoMes, proximosMeses, type MesBloqueo } from './meses-bloqueo';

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

describe('proximosMeses', () => {
  it('cuenta desde el mes actual, sin depender de lo que se esté viendo', () => {
    expect(proximosMeses('2030-05', 3)).toEqual(['2030-05', '2030-06', '2030-07']);
  });
  it('cruza el año', () => {
    expect(proximosMeses('2030-11', 4)).toEqual(['2030-11', '2030-12', '2031-01', '2031-02']);
  });
  it('cantidad 0 o negativa no devuelve nada; se topa en 24', () => {
    expect(proximosMeses('2030-05', 0)).toEqual([]);
    expect(proximosMeses('2030-05', -3)).toEqual([]);
    expect(proximosMeses('2030-05', 99)).toHaveLength(24);
  });
});
