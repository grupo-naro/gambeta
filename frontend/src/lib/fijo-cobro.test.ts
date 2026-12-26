import { describe, it, expect } from 'vitest';
import { errorPeriodoFijo, periodoParaEditar, periodoParaEnviar, textoDeudaMensual } from './fijo-cobro';

describe('errorPeriodoFijo', () => {
  it('por mes (abono): el período es obligatorio y no puede estar invertido', () => {
    expect(errorPeriodoFijo('mes', '', '')).toMatch(/período del abono/);
    expect(errorPeriodoFijo('mes', '2026-12-01', '')).toMatch(/período del abono/);
    expect(errorPeriodoFijo('mes', '2026-12-31', '2026-12-01')).toMatch(/invertido/);
    expect(errorPeriodoFijo('mes', '2026-12-01', '2026-12-31')).toBeNull();
  });
  it('por mes (valor mensual): el período es obligatorio y no puede estar invertido', () => {
    expect(errorPeriodoFijo('mensual', '', '')).toMatch(/período del cobro mensual/);
    expect(errorPeriodoFijo('mensual', '2026-12-31', '2026-12-01')).toMatch(/invertido/);
    expect(errorPeriodoFijo('mensual', '2026-01-01', '2026-12-31')).toBeNull();
  });
  it('por semana: el período es opcional, pero si se pone van las dos fechas y en orden', () => {
    expect(errorPeriodoFijo('semana', '', '')).toBeNull();
    expect(errorPeriodoFijo('semana', '2026-12-01', '')).toMatch(/las dos fechas/);
    expect(errorPeriodoFijo('semana', '', '2026-12-31')).toMatch(/las dos fechas/);
    expect(errorPeriodoFijo('semana', '2026-12-31', '2026-12-01')).toMatch(/invertido/);
    expect(errorPeriodoFijo('semana', '2026-12-01', '2026-12-31')).toBeNull();
  });
});

describe('periodoParaEnviar', () => {
  it('sin fechas no manda nada; con las dos las manda', () => {
    expect(periodoParaEnviar('', '')).toEqual({});
    expect(periodoParaEnviar('2026-12-01', '2026-12-31')).toEqual({ vigenciaDesde: '2026-12-01', vigenciaHasta: '2026-12-31' });
  });
});

describe('periodoParaEditar', () => {
  it('con las dos fechas las manda; con las dos vacías manda null para quitar el período', () => {
    expect(periodoParaEditar('2026-12-01', '2026-12-31')).toEqual({ vigenciaDesde: '2026-12-01', vigenciaHasta: '2026-12-31' });
    expect(periodoParaEditar('', '')).toEqual({ vigenciaDesde: null, vigenciaHasta: null });
  });
});

describe('textoDeudaMensual', () => {
  it('dice cuánto debe y cuántos meses', () => {
    expect(textoDeudaMensual({ monto: 100000, meses: 2 })).toBe('DEBE $100.000 · 2 meses');
    expect(textoDeudaMensual({ monto: 50000, meses: 1 })).toBe('DEBE $50.000 · 1 mes');
  });
  it('al día o sin cobro por mes no muestra nada', () => {
    expect(textoDeudaMensual(null)).toBeNull();
    expect(textoDeudaMensual(undefined)).toBeNull();
    expect(textoDeudaMensual({ monto: 0, meses: 0 })).toBeNull();
  });
});
