'use server';
import { revalidatePath } from 'next/cache';
import { apiFetch } from './api';
import { ApiError } from './types';
import type { MedioPago } from './types';
import type { SemanaCobro } from './semanas';

// Cobro por semana de un turno fijo (sin abono) o de un bloqueo recurrente que no es entrenamiento.
type Result = { ok: true } | { ok: false; error: string };

async function run(fn: () => Promise<unknown>): Promise<Result> {
  try {
    await fn();
    for (const p of ['/turnos-fijos', '/bloqueos', '/caja', '/hoy', '/reservas', '/calendario']) revalidatePath(p);
    return { ok: true };
  } catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}

type Tipo = 'turnos-fijos' | 'bloqueos';

export async function getSemanas(tipo: Tipo, id: string, desde: string, hasta: string): Promise<SemanaCobro[]> {
  const r = await apiFetch<{ semanas: SemanaCobro[] }>(`/${tipo}/${id}/semanas?desde=${desde}&hasta=${hasta}`);
  return r.semanas;
}

export async function fijarMontoSemana(tipo: Tipo, id: string, fecha: string, monto: number): Promise<Result> {
  return run(() => apiFetch(`/${tipo}/${id}/semanas/${fecha}`, { method: 'PUT', body: JSON.stringify({ monto }) }));
}

/** "Pagó": registra el pago de esa semana con su medio. */
export async function cobrarSemana(tipo: Tipo, id: string, fecha: string, input: { monto: number; medio: MedioPago }): Promise<Result> {
  return run(() => tipo === 'turnos-fijos'
    ? apiFetch(`/turnos-fijos/${id}/semanas/${fecha}/cobros`, { method: 'POST', body: JSON.stringify(input) })
    : apiFetch(`/bloqueos/${id}/cobros`, { method: 'POST', body: JSON.stringify({ ...input, fecha }) }));
}
