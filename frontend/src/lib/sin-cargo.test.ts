import { describe, it, expect } from 'vitest';
import { MOTIVOS_SIN_CARGO, etiquetaMotivo, rangoValido } from './sin-cargo';

describe('motivos', () => {
  it('tiene los cuatro motivos con su nombre', () => {
    expect(MOTIVOS_SIN_CARGO.map((m) => m.valor)).toEqual(['CORTESIA', 'REGALO', 'PERSONAL', 'OTRO']);
    expect(etiquetaMotivo('CORTESIA')).toBe('Cortesía');
    expect(etiquetaMotivo('PERSONAL')).toBe('Consumo del personal');
  });
});

describe('rangoValido', () => {
  it('acepta fechas YYYY-MM-DD en orden y rechaza el resto', () => {
    expect(rangoValido('2030-05-01', '2030-05-31')).toBe(true);
    expect(rangoValido('2030-05-31', '2030-05-01')).toBe(false);
    expect(rangoValido('hola', '2030-05-01')).toBe(false);
    expect(rangoValido(undefined, undefined)).toBe(false);
  });
});
