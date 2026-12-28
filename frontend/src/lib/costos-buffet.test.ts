import { describe, it, expect } from 'vitest';
import { filtrarPorCategoria, margenProducto, resumenCostos } from './costos-buffet';

const p = (o: Partial<{ precio: number; costo: number | null; stock: number; activo: boolean }>) => ({ precio: 1500, costo: 900, stock: 10, activo: true, ...o });

describe('margenProducto', () => {
  it('ganancia por unidad y margen sobre el precio', () => {
    expect(margenProducto(p({}))).toEqual({ ganancia: 600, porcentaje: 40 });
  });
  it('sin costo cargado no hay margen', () => {
    expect(margenProducto(p({ costo: null }))).toBeNull();
  });
  it('un costo mayor al precio da ganancia negativa', () => {
    expect(margenProducto(p({ costo: 2000 }))).toEqual({ ganancia: -500, porcentaje: -33 });
  });
  it('precio 0 no divide por cero', () => {
    expect(margenProducto(p({ precio: 0, costo: 100 }))).toEqual({ ganancia: -100, porcentaje: 0 });
  });
});

describe('resumenCostos', () => {
  it('valoriza el stock a costo y a precio, solo de los activos con costo', () => {
    const r = resumenCostos([
      p({}),                                  // 10 u: costo 9.000, precio 15.000
      p({ precio: 1000, costo: 400, stock: 5 }), // costo 2.000, precio 5.000
      p({ costo: null, stock: 3 }),           // sin costo
      p({ activo: false, stock: 100 }),       // inactivo: no cuenta
    ]);
    expect(r).toEqual({ stockACosto: 11000, stockAPrecio: 20000, gananciaPotencial: 9000, sinCosto: 1 });
  });
  it('valoriza también lo que hay en el depósito', () => {
    const r = resumenCostos([{ ...p({ stock: 10 }), stockDeposito: 20 }]); // 30 u: costo 27.000, precio 45.000
    expect(r).toEqual({ stockACosto: 27000, stockAPrecio: 45000, gananciaPotencial: 18000, sinCosto: 0 });
  });
  it('lista vacía', () => {
    expect(resumenCostos([])).toEqual({ stockACosto: 0, stockAPrecio: 0, gananciaPotencial: 0, sinCosto: 0 });
  });
});

describe('filtrarPorCategoria', () => {
  const lista = [{ id: 'a', categoria: 'BUFFET' as const }, { id: 'b', categoria: 'ACCESORIO' as const }, { id: 'c' }];
  it('todos no filtra; un producto sin categoría es del buffet', () => {
    expect(filtrarPorCategoria(lista, 'todos')).toHaveLength(3);
    expect(filtrarPorCategoria(lista, 'BUFFET').map((p) => p.id)).toEqual(['a', 'c']);
    expect(filtrarPorCategoria(lista, 'ACCESORIO').map((p) => p.id)).toEqual(['b']);
  });
});
