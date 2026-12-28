'use server';
import { revalidatePath } from 'next/cache';
import { apiFetch } from './api';
import { ApiError } from './types';

type Result = { ok: true } | { ok: false; error: string };

async function run(fn: () => Promise<unknown>): Promise<Result> {
  try {
    await fn();
    revalidatePath('/buffet');
    revalidatePath('/buffet/tercero');
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' };
  }
}

type ProductoInput = {
  nombre: string; codigoBarra?: string | null; precio: number; costo?: number | null; categoria?: 'BUFFET' | 'ACCESORIO';
  stock?: number; stockDeposito?: number; stockMinimo?: number; enBotonera?: boolean; orden?: number; activo?: boolean;
  /** Catálogo propio (el tercero). Sin esto, el producto es del general. */
  mostradorId?: string;
};

export async function crearProducto(i: ProductoInput): Promise<Result> {
  return run(() => apiFetch('/buffet/productos', { method: 'POST', body: JSON.stringify(i) }));
}

export async function actualizarProducto(id: string, i: Partial<ProductoInput>): Promise<Result> {
  return run(() => apiFetch(`/buffet/productos/${id}`, { method: 'PATCH', body: JSON.stringify(i) }));
}

export async function reponerStock(id: string, cantidad: number): Promise<Result> {
  return run(() => apiFetch(`/buffet/productos/${id}/reponer`, { method: 'POST', body: JSON.stringify({ cantidad }) }));
}

// Fija el stock total (sube o baja), a diferencia de reponer que solo suma.
export async function ajustarStock(id: string, stock: number, motivo?: string): Promise<Result> {
  return run(() => apiFetch(`/buffet/productos/${id}/ajustar-stock`, { method: 'POST', body: JSON.stringify({ stock, motivo: motivo || undefined }) }));
}

export async function setPinBuffet(mostradorId: string, pin: string): Promise<Result> {
  return run(() => apiFetch('/buffet/pin', { method: 'PUT', body: JSON.stringify({ mostradorId, pin }) }));
}

/**
 * Activar o desactivar un puesto.
 *
 * Desactivar es la única forma de revocarle el acceso a un dispositivo: el token del mostrador
 * no vence, y `authMostrador` relee `activo` en cada request, así que el corte es inmediato.
 */
export async function setActivoMostrador(mostradorId: string, activo: boolean): Promise<Result> {
  return run(() => apiFetch(`/buffet/mostradores/${mostradorId}`, {
    method: 'PATCH', body: JSON.stringify({ activo }),
  }));
}

// Depósito: la mercadería llega al depósito y desde ahí se pasa a cada mostrador.
export type LineaDeposito = { productoId: string; cantidad: number };

export async function ingresarDeposito(items: LineaDeposito[], nota?: string): Promise<Result> {
  return run(() => apiFetch('/buffet/deposito/ingresos', { method: 'POST', body: JSON.stringify({ items, nota: nota || undefined }) }));
}
export async function pasarDeDeposito(mostradorId: string, items: LineaDeposito[]): Promise<Result> {
  return run(() => apiFetch('/buffet/deposito/traslados', { method: 'POST', body: JSON.stringify({ mostradorId, items }) }));
}
// Conteo físico: deja el depósito de un producto en la cantidad exacta.
export async function ajustarDeposito(id: string, cantidad: number, motivo?: string): Promise<Result> {
  return run(() => apiFetch(`/buffet/productos/${id}/ajustar-deposito`, { method: 'POST', body: JSON.stringify({ cantidad, motivo: motivo || undefined }) }));
}
// Vuelve mercadería de un mostrador al depósito.
export async function devolverAlDeposito(mostradorId: string, items: LineaDeposito[]): Promise<Result> {
  return run(() => apiFetch('/buffet/deposito/devoluciones', { method: 'POST', body: JSON.stringify({ mostradorId, items }) }));
}
