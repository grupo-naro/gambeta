interface Producto { precio: number | string; costo?: number | null; stock: number; stockDeposito?: number; activo: boolean }

/** Ganancia por unidad y margen sobre el precio (en %, entero). null si el producto no tiene costo cargado. */
export function margenProducto(p: Pick<Producto, 'precio' | 'costo'>): { ganancia: number; porcentaje: number } | null {
  if (p.costo == null) return null;
  const precio = Number(p.precio);
  const ganancia = precio - p.costo;
  return { ganancia, porcentaje: precio > 0 ? Math.round((ganancia / precio) * 100) : 0 };
}

/**
 * El stock que hay, valorizado a lo que costó y a lo que se vendería, y la ganancia que dejaría.
 * Cuenta solo los productos activos con costo; `sinCosto` dice cuántos activos faltan cargar.
 */
export function resumenCostos(productos: Producto[]): { stockACosto: number; stockAPrecio: number; gananciaPotencial: number; sinCosto: number } {
  let stockACosto = 0, stockAPrecio = 0, sinCosto = 0;
  for (const p of productos) {
    if (!p.activo) continue;
    if (p.costo == null) { sinCosto++; continue; }
    const unidades = p.stock + (p.stockDeposito ?? 0);
    stockACosto += unidades * p.costo;
    stockAPrecio += unidades * Number(p.precio);
  }
  return { stockACosto, stockAPrecio, gananciaPotencial: stockAPrecio - stockACosto, sinCosto };
}

export type CategoriaProducto = 'BUFFET' | 'ACCESORIO';

/** Productos de una categoría (los accesorios son paletas, pelotas…); sin categoría cuenta como buffet. */
export function filtrarPorCategoria<T extends { categoria?: CategoriaProducto }>(productos: T[], filtro: CategoriaProducto | 'todos'): T[] {
  return filtro === 'todos' ? productos : productos.filter((p) => (p.categoria ?? 'BUFFET') === filtro);
}
