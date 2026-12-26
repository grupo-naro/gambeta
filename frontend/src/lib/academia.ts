import type { Bloqueo, SectorAcademia } from './types';
import type { MesBloqueo } from './meses-bloqueo';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Las clases de la academia: los entrenamientos recurrentes (viven en la misma tabla que los bloqueos). */
export function clasesDeAcademia(bloqueos: Bloqueo[]): Bloqueo[] {
  return bloqueos.filter((b) => b.motivo === 'ENTRENAMIENTO' && b.recurrente);
}

/** El nombre de la clase es su nota ("Clase Nahuel"); sin nota, "Entrenamiento". */
export function nombreClase(b: Pick<Bloqueo, 'nota'>): string {
  return b.nota?.trim() || 'Entrenamiento';
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Busca por nombre (o cancha), sin importar mayúsculas ni tildes. */
export function filtrarClases(clases: Bloqueo[], texto: string): Bloqueo[] {
  const q = normalizar(texto.trim());
  if (!q) return clases;
  return clases.filter((b) => normalizar(`${nombreClase(b)} ${b.cancha?.nombre ?? ''}`).includes(q));
}

export const SECTORES: { valor: SectorAcademia; etiqueta: string }[] = [
  { valor: 'FUTBOL_FEMENINO', etiqueta: 'Fútbol femenino' },
  { valor: 'FUTBOL_MASCULINO', etiqueta: 'Fútbol masculino' },
  { valor: 'PADEL', etiqueta: 'Pádel' },
];
export const etiquetaSector = (s: SectorAcademia): string => SECTORES.find((x) => x.valor === s)?.etiqueta ?? s;

/** Qué sector se está mirando: uno, todos o las clases que todavía no tienen sector. */
export type FiltroSector = SectorAcademia | 'todos' | 'sin';

export function filtrarPorSector(clases: Bloqueo[], filtro: FiltroSector): Bloqueo[] {
  if (filtro === 'todos') return clases;
  if (filtro === 'sin') return clases.filter((c) => !c.sectorAcademia);
  return clases.filter((c) => c.sectorAcademia === filtro);
}

/** Cuántas clases hay en cada sector (para los botones del filtro). */
export function contarPorSector(clases: Bloqueo[]): Record<FiltroSector, number> {
  const r: Record<FiltroSector, number> = { todos: clases.length, FUTBOL_FEMENINO: 0, FUTBOL_MASCULINO: 0, PADEL: 0, sin: 0 };
  for (const c of clases) r[c.sectorAcademia ?? 'sin']++;
  return r;
}

export type EstadoClase =
  | { tipo: 'por-clase'; texto: string; saldo: number }
  | { tipo: 'sin-valor'; texto: string; saldo: number }
  | { tipo: 'pago'; texto: string; saldo: number }
  | { tipo: 'debe'; texto: string; saldo: number }
  | { tipo: 'fuera'; texto: string; saldo: number };

/** Cómo está la clase en el mes actual ('YYYY-MM'): al día, debe, sin valor o fuera de su período. */
export function estadoClase(valor: number | null | undefined, meses: (Pick<MesBloqueo, 'mes' | 'saldo'> & Partial<MesBloqueo>)[] | undefined, mesActual: string, porClase = false): EstadoClase {
  if (valor == null && porClase) return { tipo: 'por-clase', texto: 'Cobra clase por clase', saldo: 0 };
  if (valor == null) return { tipo: 'sin-valor', texto: 'Sin valor por mes', saldo: 0 };
  const m = meses?.find((x) => x.mes === mesActual);
  if (!m) return { tipo: 'fuera', texto: 'Fuera de período', saldo: 0 };
  if (m.monto === 0) return { tipo: 'pago', texto: 'Sin cargo este mes', saldo: 0 };
  return m.saldo > 0
    ? { tipo: 'debe', texto: `Debe ${money(m.saldo)}`, saldo: m.saldo }
    : { tipo: 'pago', texto: 'Al día', saldo: 0 };
}
