'use server';
import { revalidatePath } from 'next/cache';
import { apiFetch } from './api';
import { ApiError } from './types';
import type { MonedaGasto } from './gastos';

type Result = { ok: true } | { ok: false; error: string };
async function run(fn: () => Promise<unknown>): Promise<Result> {
  try { await fn(); revalidatePath('/gastos'); return { ok: true }; }
  catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}

export type GastoInput = { fecha: string; concepto: string; moneda: MonedaGasto; monto: number; cotizacion?: number };

export async function crearGasto(i: GastoInput): Promise<Result> {
  return run(() => apiFetch('/gastos', { method: 'POST', body: JSON.stringify(i) }));
}
// En la edición `cotizacion: null` quita la cotización (al pasar a pesos).
export async function editarGasto(id: string, i: Partial<Omit<GastoInput, 'cotizacion'>> & { cotizacion?: number | null }): Promise<Result> {
  return run(() => apiFetch(`/gastos/${id}`, { method: 'PATCH', body: JSON.stringify(i) }));
}
export async function eliminarGasto(id: string): Promise<Result> {
  return run(() => apiFetch(`/gastos/${id}`, { method: 'DELETE' }));
}
