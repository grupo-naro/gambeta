import { etiquetaSector } from './academia';
import type { AcademiaEntrenamiento } from './types';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** "Martes 17:00–18:00". */
export function diaYHora(e: Pick<AcademiaEntrenamiento, 'diaSemana' | 'horaInicio' | 'horaFin'>): string {
  const dia = e.diaSemana == null ? '' : `${DIAS[e.diaSemana] ?? ''} `;
  return `${dia}${e.horaInicio}–${e.horaFin}`;
}

/** "1 mes" / "3 meses" (los meses que se deben de un entrenamiento). */
export const textoMeses = (n: number): string => `${n} ${n === 1 ? 'mes' : 'meses'}`;

/** "1 clase" / "4 clases" (las clases que se deben de un entrenamiento clase por clase). */
export const textoClases = (n: number): string => `${n} ${n === 1 ? 'clase' : 'clases'}`;

/** Lo que se debe, en palabras: meses si cobra por mes, clases si cobra clase por clase. */
export const textoDeuda = (e: Pick<AcademiaEntrenamiento, 'porClase' | 'mesesConDeuda' | 'clasesConDeuda'>): string =>
  e.porClase ? textoClases(e.clasesConDeuda) : textoMeses(e.mesesConDeuda);

/** "Pádel", "Fútbol femenino"… o "Sin sector" para las clases que todavía no tienen. */
export const nombreSector = (s: AcademiaEntrenamiento['sector']): string => (s ? etiquetaSector(s) : 'Sin sector');
