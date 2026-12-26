'use server';
import { revalidatePath } from 'next/cache';
import { apiFetch } from './api';
import { ApiError } from './types';
import type { CobrosReserva, MedioPago } from './types';
import type { MesesBloqueo } from './meses-bloqueo';

type Result = { ok: true } | { ok: false; error: string };
async function run(fn: () => Promise<unknown>): Promise<Result> {
  try { await fn(); revalidatePath('/reservas'); revalidatePath('/caja'); revalidatePath('/turnos-fijos'); revalidatePath('/bloqueos'); revalidatePath('/academia'); revalidatePath('/sponsors'); revalidatePath('/dashboard'); return { ok: true }; }
  catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}

export async function getCobros(reservaId: string): Promise<CobrosReserva> {
  return apiFetch<CobrosReserva>(`/reservas/${reservaId}/cobros`);
}
export async function registrarCobro(reservaId: string, input: { monto: number; medio: MedioPago }): Promise<Result> {
  return run(() => apiFetch(`/reservas/${reservaId}/cobros`, { method: 'POST', body: JSON.stringify(input) }));
}
// Cobros del abono de un turno fijo: misma forma que los de una reserva (total, pagado, saldo).
export async function getCobrosFijo(fijoId: string): Promise<CobrosReserva> {
  return apiFetch<CobrosReserva>(`/turnos-fijos/${fijoId}/cobros`);
}
export async function registrarCobroFijo(fijoId: string, input: { monto: number; medio: MedioPago }): Promise<Result> {
  return run(() => apiFetch(`/turnos-fijos/${fijoId}/cobros`, { method: 'POST', body: JSON.stringify(input) }));
}
// Cobros de un evento (bloqueo con valor): misma forma que los de una reserva.
// En un entrenamiento recurrente el valor es mensual: `mes` ('YYYY-MM') elige el mes.
export async function getCobrosBloqueo(bloqueoId: string, mes?: string | null): Promise<CobrosReserva> {
  return apiFetch<CobrosReserva>(`/bloqueos/${bloqueoId}/cobros${mes ? `?mes=${mes}` : ''}`);
}
// Los meses de un entrenamiento recurrente (5 atrás a 1 adelante, dentro de su período) con lo cobrado de cada uno.
// `desde` y `hasta` ('YYYY-MM') mueven la ventana para ver meses anteriores o siguientes.
export async function getMesesBloqueo(bloqueoId: string, desde?: string, hasta?: string): Promise<MesesBloqueo> {
  const q = desde && hasta ? `?desde=${desde}&hasta=${hasta}` : '';
  return apiFetch<MesesBloqueo>(`/bloqueos/${bloqueoId}/meses${q}`);
}
/** El monto de un mes de una clase de academia (0 = sin cargo). */
export async function fijarMontoMesBloqueo(bloqueoId: string, mes: string, monto: number): Promise<Result> {
  return run(() => apiFetch(`/bloqueos/${bloqueoId}/meses/${mes}`, { method: 'PUT', body: JSON.stringify({ monto }) }));
}
/** El mismo monto en varios meses. Los que no se pueden (ya cobrado de más) vuelven en `omitidas`, con el mes en `fecha`. */
export async function fijarMontoVariosMesesBloqueo(bloqueoId: string, meses: string[], monto: number):
  Promise<{ ok: true; guardadas: string[]; omitidas: { fecha: string; motivo: string }[] } | { ok: false; error: string }> {
  try {
    const r = await apiFetch<{ guardadas: string[]; omitidas: { fecha: string; motivo: string }[] }>(`/bloqueos/${bloqueoId}/meses`, { method: 'PUT', body: JSON.stringify({ meses, monto }) });
    revalidatePath('/bloqueos'); revalidatePath('/academia'); revalidatePath('/caja');
    return { ok: true, ...r };
  } catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}
export async function registrarCobroBloqueo(bloqueoId: string, input: { monto: number; medio: MedioPago; mes?: string }): Promise<Result> {
  return run(() => apiFetch(`/bloqueos/${bloqueoId}/cobros`, { method: 'POST', body: JSON.stringify(input) }));
}
export async function anularCobro(id: string): Promise<Result> {
  return run(() => apiFetch(`/cobros/${id}`, { method: 'DELETE' }));
}

// Cobro por mes de un turno fijo (el que tiene valor mensual): mismos meses y pagos que la academia.
export async function getMesesFijo(id: string, desde?: string, hasta?: string): Promise<MesesBloqueo> {
  const q = desde && hasta ? `?desde=${desde}&hasta=${hasta}` : '';
  return apiFetch<MesesBloqueo>(`/turnos-fijos/${id}/meses${q}`);
}
/** El monto de un mes de un fijo (0 = sin cargo). */
export async function fijarMontoMesFijo(id: string, mes: string, monto: number): Promise<Result> {
  return run(() => apiFetch(`/turnos-fijos/${id}/meses/${mes}`, { method: 'PUT', body: JSON.stringify({ monto }) }));
}
/** El mismo monto en varios meses. Los que no se pueden vuelven en `omitidas`, con el mes en `fecha`. */
export async function fijarMontoVariosMesesFijo(id: string, meses: string[], monto: number):
  Promise<{ ok: true; guardadas: string[]; omitidas: { fecha: string; motivo: string }[] } | { ok: false; error: string }> {
  try {
    const r = await apiFetch<{ guardadas: string[]; omitidas: { fecha: string; motivo: string }[] }>(`/turnos-fijos/${id}/meses`, { method: 'PUT', body: JSON.stringify({ meses, monto }) });
    revalidatePath('/turnos-fijos'); revalidatePath('/caja');
    return { ok: true, ...r };
  } catch (e) { return { ok: false, error: e instanceof ApiError ? e.message : 'Error inesperado' }; }
}
/** Un pago (en partes si hace falta) de un mes de un fijo. */
export async function cobrarMesFijo(id: string, mes: string, input: { monto: number; medio: MedioPago }): Promise<Result> {
  return run(() => apiFetch(`/turnos-fijos/${id}/meses/${mes}/cobros`, { method: 'POST', body: JSON.stringify(input) }));
}
