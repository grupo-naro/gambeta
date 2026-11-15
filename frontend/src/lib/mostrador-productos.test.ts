import { describe, it, expect } from 'vitest';
import { agruparPorInicial, filtrarProductos, inicialDe, ordenarProductos } from './mostrador-productos';

const p = (nombre: string) => ({ id: nombre, nombre });

describe('ordenarProductos', () => {
  it('alfabético sin importar mayúsculas ni tildes', () => {
    const r = ordenarProductos([p('cerveza'), p('Agua'), p('Éclair'), p('banana'), p('Coca')]).map((x) => x.nombre);
    expect(r).toEqual(['Agua', 'banana', 'cerveza', 'Coca', 'Éclair']);
  });
  it('los números van en orden natural: 500 antes que 1500', () => {
    expect(ordenarProductos([p('Coca 1500'), p('Coca 500'), p('Coca 2250')]).map((x) => x.nombre)).toEqual(['Coca 500', 'Coca 1500', 'Coca 2250']);
  });
  it('no modifica la lista original', () => {
    const lista = [p('b'), p('a')];
    ordenarProductos(lista);
    expect(lista.map((x) => x.nombre)).toEqual(['b', 'a']);
  });
});

describe('filtrarProductos', () => {
  const lista = [p('Coca-Cola 2 L'), p('Fanta 2 L'), p('Café con leche'), p('Agua 500 ml')];
  it('sin texto devuelve todo', () => { expect(filtrarProductos(lista, '   ')).toHaveLength(4); });
  it('sin importar mayúsculas ni tildes', () => {
    expect(filtrarProductos(lista, 'CAFE').map((x) => x.nombre)).toEqual(['Café con leche']);
    expect(filtrarProductos(lista, 'cola').map((x) => x.nombre)).toEqual(['Coca-Cola 2 L']);
  });
  it('varias palabras en cualquier orden', () => {
    expect(filtrarProductos(lista, '2 coca').map((x) => x.nombre)).toEqual(['Coca-Cola 2 L']);
    expect(filtrarProductos(lista, '2 l').map((x) => x.nombre)).toEqual(['Coca-Cola 2 L', 'Fanta 2 L']);
  });
  it('si una palabra no está, no aparece', () => { expect(filtrarProductos(lista, 'coca pizza')).toEqual([]); });
});

describe('agruparPorInicial', () => {
  it('separa por la primera letra, sin tildes', () => {
    const g = agruparPorInicial(ordenarProductos([p('Agua'), p('Álamo'), p('Coca'), p('Cerveza'), p('7up')]));
    expect(g.map((x) => x.inicial)).toEqual(['#', 'A', 'C']);
    expect(g[1].productos.map((x) => x.nombre)).toEqual(['Agua', 'Álamo']);
  });
  it('inicialDe', () => { expect(inicialDe('ñoquis')).toBe('N'); expect(inicialDe('  coca')).toBe('C'); expect(inicialDe('7up')).toBe('#'); });
});
