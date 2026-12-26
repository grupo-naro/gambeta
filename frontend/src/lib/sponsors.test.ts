import { describe, it, expect } from 'vitest';
import { textoVencimiento, lineaAlerta, contratoTexto } from './sponsors';

const a = { sponsorId: 's', nombre: 'Bebidas Sol', mes: '2026-12', monto: 100000, saldo: 100000, vencimiento: '2026-12-10' };

describe('textoVencimiento', () => {
  it('dice cuánto falta o cuánto se atrasó', () => {
    expect(textoVencimiento({ vencido: false, diasParaVencer: 0 })).toBe('Vence hoy');
    expect(textoVencimiento({ vencido: false, diasParaVencer: 1 })).toBe('Vence mañana');
    expect(textoVencimiento({ vencido: false, diasParaVencer: 4 })).toBe('Vence en 4 días');
    expect(textoVencimiento({ vencido: true, diasParaVencer: -1 })).toBe('Venció ayer');
    expect(textoVencimiento({ vencido: true, diasParaVencer: -3 })).toBe('Vencido hace 3 días');
  });
});
describe('lineaAlerta', () => {
  it('arma la línea con sponsor, mes, saldo y vencimiento', () => {
    expect(lineaAlerta({ ...a, vencido: true, diasParaVencer: -3 })).toBe('Bebidas Sol · Diciembre 2026 · $100.000 · Vencido hace 3 días');
  });
});
describe('contratoTexto', () => {
  it('muestra el contrato con o sin fecha de fin', () => {
    expect(contratoTexto({ desde: '2030-01', hasta: null })).toBe('Desde Enero 2030');
    expect(contratoTexto({ desde: '2030-01', hasta: '2030-06' })).toBe('Enero 2030 a Junio 2030');
  });
});
