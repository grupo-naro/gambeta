'use server';
import { revalidatePath } from 'next/cache';
import { apiFetch } from './api';
import { ApiError } from './types';

type Result = { ok: true } | { ok: false; error: string };
async function run(fn: () => Promise<unknown>): Promise<Result> {
  try { await fn(); revalidatePath('/configuracion'); revalidatePath('/bloqueos'); return { ok: true }; }
  catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}

export async function ponerTarifaPartido(i: { motivo: 'TORNEO' | 'CANCHA_ABIERTA'; tipo: string; jugadores: number; monto: number }): Promise<Result> {
  return run(() => apiFetch('/tarifas-partido', { method: 'PUT', body: JSON.stringify(i) }));
}
export async function eliminarTarifaPartido(id: string): Promise<Result> {
  return run(() => apiFetch(`/tarifas-partido/${id}`, { method: 'DELETE' }));
}
