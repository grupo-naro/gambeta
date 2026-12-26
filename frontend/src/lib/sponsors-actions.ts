'use server';
import { revalidatePath } from 'next/cache';
import { apiFetch } from './api';
import { ApiError } from './types';
import type { MesesBloqueo } from './meses-bloqueo';
import type { MedioPago } from './types';

type Result = { ok: true } | { ok: false; error: string };
type Lote = { ok: true; guardadas: string[]; omitidas: { fecha: string; motivo: string }[] } | { ok: false; error: string };
async function run(fn: () => Promise<unknown>): Promise<Result> {
  try { await fn(); revalidatePath('/sponsors'); revalidatePath('/caja'); revalidatePath('/dashboard'); return { ok: true }; }
  catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}

export type SponsorInput = { nombre: string; contacto?: string | null; descripcion?: string | null; montoMensual: number; diaVencimiento: number; desde: string; hasta?: string | null };

export async function crearSponsor(i: SponsorInput): Promise<Result> {
  return run(() => apiFetch('/sponsors', { method: 'POST', body: JSON.stringify(i) }));
}
export async function editarSponsor(id: string, i: Partial<SponsorInput>): Promise<Result> {
  return run(() => apiFetch(`/sponsors/${id}`, { method: 'PATCH', body: JSON.stringify(i) }));
}
export async function eliminarSponsor(id: string): Promise<Result> {
  return run(() => apiFetch(`/sponsors/${id}`, { method: 'DELETE' }));
}

// Cobro por mes: misma forma que academia y turnos fijos, para reusar el diálogo de meses.
export async function getMesesSponsor(id: string, desde?: string, hasta?: string): Promise<MesesBloqueo> {
  const q = desde && hasta ? `?desde=${desde}&hasta=${hasta}` : '';
  return apiFetch<MesesBloqueo>(`/sponsors/${id}/meses${q}`);
}
export async function fijarMontoMesSponsor(id: string, mes: string, monto: number): Promise<Result> {
  return run(() => apiFetch(`/sponsors/${id}/meses/${mes}`, { method: 'PUT', body: JSON.stringify({ monto }) }));
}
export async function fijarMontoVariosMesesSponsor(id: string, meses: string[], monto: number): Promise<Lote> {
  try {
    const r = await apiFetch<{ guardadas: string[]; omitidas: { fecha: string; motivo: string }[] }>(`/sponsors/${id}/meses`, { method: 'PUT', body: JSON.stringify({ meses, monto }) });
    revalidatePath('/sponsors'); revalidatePath('/dashboard');
    return { ok: true, ...r };
  } catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}
export async function cobrarMesSponsor(id: string, mes: string, input: { monto: number; medio: MedioPago }): Promise<Result> {
  return run(() => apiFetch(`/sponsors/${id}/meses/${mes}/cobros`, { method: 'POST', body: JSON.stringify(input) }));
}
