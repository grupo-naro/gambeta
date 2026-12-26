import { describe, it, expect } from 'vitest';
import { agruparPorTipo, textoContador, type Notificacion } from './notificaciones';

const n = (id: string, tipo: Notificacion['tipo'], severidad: Notificacion['severidad'] = 'media'): Notificacion => ({ id, tipo, severidad, titulo: 't', detalle: 'd', href: '/' });

describe('textoContador', () => {
  it('muestra el número, "9+" desde 10 y nada si no hay', () => {
    expect(textoContador(0)).toBe('');
    expect(textoContador(1)).toBe('1');
    expect(textoContador(9)).toBe('9');
    expect(textoContador(10)).toBe('9+');
    expect(textoContador(57)).toBe('9+');
  });
});

describe('agruparPorTipo', () => {
  it('junta por tipo conservando el orden de urgencia', () => {
    const g = agruparPorTipo([n('1', 'STOCK_BAJO', 'alta'), n('2', 'SPONSOR'), n('3', 'STOCK_BAJO')]);
    expect(g.map((x) => [x.tipo, x.etiqueta, x.items.map((i) => i.id)])).toEqual([
      ['STOCK_BAJO', 'Stock del buffet', ['1', '3']],
      ['SPONSOR', 'Sponsors', ['2']],
    ]);
  });
  it('sin notificaciones no hay grupos', () => {
    expect(agruparPorTipo([])).toEqual([]);
  });
});
