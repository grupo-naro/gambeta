export type TipoNotificacion = 'SPONSOR' | 'STOCK_BAJO';
export type Severidad = 'alta' | 'media';

export interface Notificacion {
  id: string; tipo: TipoNotificacion; severidad: Severidad;
  titulo: string; detalle: string; href: string;
}
/** Lo que devuelve GET /notificaciones. */
export interface Notificaciones {
  total: number; items: Notificacion[]; porTipo: Partial<Record<TipoNotificacion, number>>;
}
export const SIN_NOTIFICACIONES: Notificaciones = { total: 0, items: [], porTipo: {} };

/** Cómo se llama cada tipo en la página de notificaciones. Para un tipo nuevo, agregarlo acá. */
export const ETIQUETA_TIPO: Record<TipoNotificacion, string> = { SPONSOR: 'Sponsors', STOCK_BAJO: 'Stock del buffet' };

/** El numerito de la campana: el número hasta 9 y "9+" desde 10; vacío si no hay nada. */
export function textoContador(n: number): string {
  if (n <= 0) return '';
  return n > 9 ? '9+' : String(n);
}

/** Las notificaciones separadas por tipo, en el orden en que aparece cada tipo (que ya viene por urgencia). */
export function agruparPorTipo(items: Notificacion[]): { tipo: TipoNotificacion; etiqueta: string; items: Notificacion[] }[] {
  const grupos = new Map<TipoNotificacion, Notificacion[]>();
  for (const n of items) grupos.set(n.tipo, [...(grupos.get(n.tipo) ?? []), n]);
  return [...grupos.entries()].map(([tipo, lista]) => ({ tipo, etiqueta: ETIQUETA_TIPO[tipo] ?? tipo, items: lista }));
}
