import { etiquetaMes } from './meses-bloqueo';

export interface Sponsor {
  id: string; nombre: string; contacto: string | null; descripcion: string | null;
  montoMensual: number; diaVencimiento: number;
  /** 'YYYY-MM' del primer y del último mes del contrato; hasta null = sin fecha de baja. */
  desde: string; hasta: string | null;
}
export interface AlertaSponsor {
  sponsorId: string; nombre: string; mes: string; monto: number; saldo: number;
  vencimiento: string; vencido: boolean; diasParaVencer: number;
}
export interface AlertasSponsors { alertas: AlertaSponsor[]; resumen: { cantidad: number; vencidos: number; saldo: number } }

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** "Vencido hace 3 días", "Vence hoy", "Vence en 2 días". */
export function textoVencimiento(a: Pick<AlertaSponsor, 'vencido' | 'diasParaVencer'>): string {
  const d = Math.abs(a.diasParaVencer);
  if (a.vencido) return d === 1 ? 'Venció ayer' : `Vencido hace ${d} días`;
  if (d === 0) return 'Vence hoy';
  return d === 1 ? 'Vence mañana' : `Vence en ${d} días`;
}

/** Una línea del aviso: "Bebidas Sol · Diciembre 2026 · $100.000 · Vencido hace 3 días". */
export function lineaAlerta(a: AlertaSponsor): string {
  return `${a.nombre} · ${etiquetaMes(a.mes)} · ${money(a.saldo)} · ${textoVencimiento(a)}`;
}

/** El contrato en palabras: "Desde Enero 2030" o "Enero 2030 a Junio 2030". */
export function contratoTexto(s: Pick<Sponsor, 'desde' | 'hasta'>): string {
  return s.hasta ? `${etiquetaMes(s.desde)} a ${etiquetaMes(s.hasta)}` : `Desde ${etiquetaMes(s.desde)}`;
}
