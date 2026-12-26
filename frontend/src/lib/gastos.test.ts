import { describe, it, expect } from 'vitest';
import { pesosDeGasto, mesValido, mesVecino, etiquetaMesGasto, etiquetaSemana } from './gastos';

describe('pesosDeGasto', () => {
  it('en pesos es el monto; en dólares, monto por cotización', () => {
    expect(pesosDeGasto('ARS', 5000, null)).toBe(5000);
    expect(pesosDeGasto('USD', 20, 1200)).toBe(24000);
    expect(pesosDeGasto('USD', 10.55, 1234.56)).toBe(13024.61);
  });
  it('en dólares sin cotización todavía no hay total', () => {
    expect(pesosDeGasto('USD', 20, null)).toBeNull();
    expect(pesosDeGasto('USD', 20, 0)).toBeNull();
  });
});

describe('meses', () => {
  it('valida el formato YYYY-MM', () => {
    expect(mesValido('2030-05')).toBe(true);
    expect(mesValido('2030-13')).toBe(false);
    expect(mesValido('hola')).toBe(false);
    expect(mesValido(undefined)).toBe(false);
  });
  it('pasa al mes anterior o siguiente, cruzando el año', () => {
    expect(mesVecino('2030-01', -1)).toBe('2029-12');
    expect(mesVecino('2030-12', 1)).toBe('2031-01');
  });
  it('etiquetas', () => {
    expect(etiquetaMesGasto('2030-05')).toBe('Mayo 2030');
    expect(etiquetaSemana('2030-05-06', '2030-05-12')).toBe('6/5 al 12/5');
  });
});
