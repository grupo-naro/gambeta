import { normalizeTipo } from './canchas-catalogo';

/** Precio por partido de un torneo/liga o de cancha abierta. `jugadores` 0 = cualquier tamaño de ese deporte. */
export interface TarifaPartido {
  id: string;
  motivo: 'TORNEO' | 'CANCHA_ABIERTA';
  tipo: string;
  jugadores: number;
  monto: number;
}

export const MOTIVOS_POR_PARTIDO = ['TORNEO', 'CANCHA_ABIERTA'] as const;

/** Precio por partido para ese motivo y esa cancha: el del tamaño exacto si existe, si no el de "todos los tamaños". */
export function precioPartido(
  tarifas: TarifaPartido[],
  motivo: string,
  cancha: { tipo: string; jugadores: number },
): number | null {
  const tipo = normalizeTipo(cancha.tipo);
  const delDeporte = tarifas.filter((t) => t.motivo === motivo && normalizeTipo(t.tipo) === tipo);
  const exacta = delDeporte.find((t) => t.jugadores === cancha.jugadores && t.jugadores !== 0);
  return (exacta ?? delDeporte.find((t) => t.jugadores === 0))?.monto ?? null;
}

/** Valor sugerido del evento: precio por partido × cantidad de partidos. */
export function valorSugerido(precio: number | null, partidos: number): number | null {
  if (precio == null || !Number.isInteger(partidos) || partidos <= 0) return null;
  return precio * partidos;
}
