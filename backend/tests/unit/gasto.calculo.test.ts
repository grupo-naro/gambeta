import { describe, it, expect } from 'vitest';
import { gastoEnPesos, lunesDe, resumirGastos } from '../../src/services/gasto.calculo.js';

describe('gastoEnPesos', () => {
  it('en pesos es el monto', () => {
    expect(gastoEnPesos('ARS', 15000, null)).toBe(15000);
  });
  it('en dólares es monto por la cotización de compra', () => {
    expect(gastoEnPesos('USD', 20, 1200)).toBe(24000);
  });
  it('redondea a centavos', () => {
    expect(gastoEnPesos('USD', 10.55, 1234.56)).toBe(13024.61);
  });
  it('dólares sin cotización se rechaza', () => {
    expect(() => gastoEnPesos('USD', 20, null)).toThrow(/cotización/);
    expect(() => gastoEnPesos('USD', 20, 0)).toThrow(/cotización/);
  });
});

describe('lunesDe', () => {
  it('el lunes de cualquier día de esa semana', () => {
    expect(lunesDe('2030-05-06')).toBe('2030-05-06'); // lunes
    expect(lunesDe('2030-05-08')).toBe('2030-05-06'); // miércoles
    expect(lunesDe('2030-05-12')).toBe('2030-05-06'); // domingo
    expect(lunesDe('2030-05-13')).toBe('2030-05-13');
  });
});

describe('resumirGastos', () => {
  const g = (fecha: string, moneda: 'ARS' | 'USD', monto: number, montoPesos: number) => ({ fecha, moneda, monto, montoPesos });
  it('suma por semana (lunes a domingo) y el total, en pesos', () => {
    const r = resumirGastos([
      g('2030-05-06', 'ARS', 10000, 10000),
      g('2030-05-12', 'ARS', 5000, 5000),
      g('2030-05-13', 'USD', 20, 24000),
    ]);
    expect(r.total).toBe(39000);
    expect(r.semanas).toEqual([
      { desde: '2030-05-06', hasta: '2030-05-12', total: 15000 },
      { desde: '2030-05-13', hasta: '2030-05-19', total: 24000 },
    ]);
  });
  it('informa cuánto se gastó en cada moneda tal como se cargó', () => {
    const r = resumirGastos([g('2030-05-06', 'ARS', 10000, 10000), g('2030-05-07', 'USD', 20, 24000), g('2030-05-08', 'USD', 5, 6000)]);
    expect(r.pesos).toBe(10000);
    expect(r.dolares).toBe(25);
  });
  it('sin gastos todo en cero', () => {
    expect(resumirGastos([])).toEqual({ total: 0, pesos: 0, dolares: 0, semanas: [] });
  });
});
