import { anularCobro, cobrarMesFijo, fijarMontoMesBloqueo, fijarMontoMesFijo, fijarMontoVariosMesesBloqueo, fijarMontoVariosMesesFijo, getMesesBloqueo, getMesesFijo, registrarCobroBloqueo } from './cobros-actions';
import { cobrarMesSponsor, fijarMontoMesSponsor, fijarMontoVariosMesesSponsor, getMesesSponsor } from './sponsors-actions';
import type { MesesBloqueo } from './meses-bloqueo';
import type { MedioPago } from './types';

type Result = { ok: true } | { ok: false; error: string };
type Lote = { ok: true; guardadas: string[]; omitidas: { fecha: string; motivo: string }[] } | { ok: false; error: string };

/** De dónde sale el cobro por mes: las clases de la academia o los turnos fijos con valor mensual. Mismo diálogo para los dos. */
export interface MesesApi {
  getMeses: (id: string, desde: string, hasta: string) => Promise<MesesBloqueo>;
  fijarMonto: (id: string, mes: string, monto: number) => Promise<Result>;
  fijarVarios: (id: string, meses: string[], monto: number) => Promise<Lote>;
  cobrar: (id: string, mes: string, input: { monto: number; medio: MedioPago }) => Promise<Result>;
  anular: (cobroId: string) => Promise<Result>;
}

export const mesesApiBloqueo: MesesApi = {
  getMeses: getMesesBloqueo, fijarMonto: fijarMontoMesBloqueo, fijarVarios: fijarMontoVariosMesesBloqueo,
  cobrar: (id, mes, input) => registrarCobroBloqueo(id, { ...input, mes }), anular: anularCobro,
};
export const mesesApiFijo: MesesApi = {
  getMeses: getMesesFijo, fijarMonto: fijarMontoMesFijo, fijarVarios: fijarMontoVariosMesesFijo,
  cobrar: cobrarMesFijo, anular: anularCobro,
};
export const mesesApiSponsor: MesesApi = {
  getMeses: getMesesSponsor, fijarMonto: fijarMontoMesSponsor, fijarVarios: fijarMontoVariosMesesSponsor,
  cobrar: cobrarMesSponsor, anular: anularCobro,
};
