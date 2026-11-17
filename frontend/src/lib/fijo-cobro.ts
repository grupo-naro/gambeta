/** Cómo cobra un turno fijo: un abono por período ("mes") o semana por semana ("semana"). */
export type ModoCobro = 'mes' | 'semana';

/**
 * Valida el período de un turno fijo. Con abono es obligatorio; cobrando por semana es opcional
 * (ej. "todo diciembre"), pero si se pone van las dos fechas y en orden. Devuelve el mensaje o null.
 */
export function errorPeriodoFijo(modo: ModoCobro, desde: string, hasta: string): string | null {
  if (modo === 'mes') {
    if (!desde || !hasta) return 'Completá el período del abono';
  } else {
    if (!desde && !hasta) return null;
    if (!desde || !hasta) return 'Poné las dos fechas del período, o dejá las dos vacías';
  }
  if (desde > hasta) return 'El período está invertido';
  return null;
}

/** Los campos del período que se mandan al backend: las dos fechas, o nada si están vacías. */
export function periodoParaEnviar(desde: string, hasta: string): { vigenciaDesde?: string; vigenciaHasta?: string } {
  return desde && hasta ? { vigenciaDesde: desde, vigenciaHasta: hasta } : {};
}

/** Lo que se manda al editar el período: las dos fechas, o null/null para quitarlo (el fijo queda todo el año). */
export function periodoParaEditar(desde: string, hasta: string): { vigenciaDesde: string | null; vigenciaHasta: string | null } {
  return desde && hasta ? { vigenciaDesde: desde, vigenciaHasta: hasta } : { vigenciaDesde: null, vigenciaHasta: null };
}
