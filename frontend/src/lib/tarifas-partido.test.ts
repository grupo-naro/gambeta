import { describe, it, expect } from 'vitest';
import { precioPartido, valorSugerido, type TarifaPartido } from './tarifas-partido';

const t = (motivo: 'TORNEO' | 'CANCHA_ABIERTA', tipo: string, jugadores: number, monto: number): TarifaPartido =>
  ({ id: `${motivo}-${tipo}-${jugadores}`, motivo, tipo, jugadores, monto });

const lista = [
  t('TORNEO', 'futbol', 0, 35000),
  t('TORNEO', 'futbol', 9, 50000),
  t('TORNEO', 'padel', 0, 35000),
  t('CANCHA_ABIERTA', 'padel', 0, 30000),
];

describe('precioPartido', () => {
  it('usa el precio del deporte para cualquier tamaño', () => {
    expect(precioPartido(lista, 'TORNEO', { tipo: 'futbol', jugadores: 5 })).toBe(35000);
  });
  it('un tamaño puntual (la cancha de 9) gana sobre "todos los tamaños"', () => {
    expect(precioPartido(lista, 'TORNEO', { tipo: 'futbol', jugadores: 9 })).toBe(50000);
  });
  it('separa por motivo: torneo y cancha abierta tienen su propio precio', () => {
    expect(precioPartido(lista, 'CANCHA_ABIERTA', { tipo: 'padel', jugadores: 4 })).toBe(30000);
    expect(precioPartido(lista, 'TORNEO', { tipo: 'padel', jugadores: 4 })).toBe(35000);
  });
  it('entiende los tipos viejos de cancha (futbol7 = fútbol)', () => {
    expect(precioPartido(lista, 'TORNEO', { tipo: 'futbol7', jugadores: 7 })).toBe(35000);
  });
  it('sin precio cargado devuelve null, y los motivos sin precio por partido también', () => {
    expect(precioPartido(lista, 'CANCHA_ABIERTA', { tipo: 'futbol', jugadores: 5 })).toBeNull();
    expect(precioPartido(lista, 'MANTENIMIENTO', { tipo: 'futbol', jugadores: 5 })).toBeNull();
    expect(precioPartido([], 'TORNEO', { tipo: 'futbol', jugadores: 5 })).toBeNull();
  });
});

describe('valorSugerido', () => {
  it('es el precio por la cantidad de partidos', () => {
    expect(valorSugerido(35000, 4)).toBe(140000);
  });
  it('no sugiere nada si falta el precio o los partidos no son un entero positivo', () => {
    expect(valorSugerido(null, 4)).toBeNull();
    expect(valorSugerido(35000, 0)).toBeNull();
    expect(valorSugerido(35000, -2)).toBeNull();
    expect(valorSugerido(35000, 2.5)).toBeNull();
    expect(valorSugerido(35000, NaN)).toBeNull();
  });
});
