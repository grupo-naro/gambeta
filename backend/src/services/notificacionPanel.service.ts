import { prisma } from '../db/prisma.js';
import { sponsorService } from './sponsor.service.js';

/**
 * Notificaciones del administrador (la campana del panel). No se guardan: cada tipo es una "fuente" que mira el estado
 * actual y devuelve lo pendiente, así una notificación desaparece sola al resolverse (se paga el sponsor, se repone el
 * stock). Para sumar un tipo nuevo se agrega una fuente a FUENTES; la ruta y la campana no cambian.
 */

export type TipoNotificacion = 'SPONSOR' | 'STOCK_BAJO';
export type Severidad = 'alta' | 'media';
export interface Notificacion {
  /** Estable entre consultas (el panel lo usa de clave): tipo + a qué se refiere. */
  id: string; tipo: TipoNotificacion; severidad: Severidad;
  titulo: string; detalle: string;
  /** Dónde se resuelve. */
  href: string;
}

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const etiquetaMes = (ym: string) => `${MESES[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const plata = (n: number) => '$' + n.toLocaleString('es-AR');

function textoVencimiento(vencido: boolean, dias: number): string {
  const d = Math.abs(dias);
  if (vencido) return d === 1 ? 'Venció ayer' : `Vencido hace ${d} días`;
  if (d === 0) return 'Vence hoy';
  return d === 1 ? 'Vence mañana' : `Vence en ${d} días`;
}

async function sponsors(): Promise<Notificacion[]> {
  const { alertas } = await sponsorService.alertas();
  return alertas.map((a) => ({
    id: `sponsor:${a.sponsorId}:${a.mes}`, tipo: 'SPONSOR' as const, severidad: a.vencido ? 'alta' as const : 'media' as const,
    titulo: a.vencido ? 'Pago de sponsor vencido' : 'Pago de sponsor por vencer',
    detalle: `${a.nombre} · ${etiquetaMes(a.mes)} · ${plata(a.saldo)} · ${textoVencimiento(a.vencido, a.diasParaVencer)}`,
    href: '/sponsors',
  }));
}

/** Productos activos con stock mínimo cargado y stock en o por debajo de él. El agotado es más urgente. */
async function stockBajo(): Promise<Notificacion[]> {
  const rows = await prisma.productoBuffet.findMany({ where: { activo: true, stockMinimo: { gt: 0 } }, select: { id: true, nombre: true, stock: true, stockDeposito: true, stockMinimo: true }, orderBy: { nombre: 'asc' } });
  // Lo que hay en el depósito también cuenta: si hay para reponer, no hace falta comprar.
  const conTotal = rows.map((r) => ({ ...r, stock: r.stock + r.stockDeposito }));
  return conTotal.filter((p) => p.stock <= p.stockMinimo).map((p) => ({
    id: `stock:${p.id}`, tipo: 'STOCK_BAJO' as const, severidad: p.stock <= 0 ? 'alta' as const : 'media' as const,
    titulo: p.stock <= 0 ? 'Producto agotado' : 'Stock bajo',
    detalle: `${p.nombre} · quedan ${Math.max(0, p.stock)} (mínimo ${p.stockMinimo})`,
    href: '/buffet',
  }));
}

const FUENTES: (() => Promise<Notificacion[]>)[] = [sponsors, stockBajo];

export const notificacionPanelService = {
  /** Todo lo pendiente, lo más urgente primero (y dentro de cada urgencia, en el orden de las fuentes). */
  async listar() {
    const grupos = await Promise.all(FUENTES.map((f) => f()));
    const items = grupos.flat().map((n, i) => ({ n, i }))
      .sort((a, b) => Number(b.n.severidad === 'alta') - Number(a.n.severidad === 'alta') || a.i - b.i)
      .map((x) => x.n);
    const porTipo: Partial<Record<TipoNotificacion, number>> = {};
    for (const n of items) porTipo[n.tipo] = (porTipo[n.tipo] ?? 0) + 1;
    return { total: items.length, items, porTipo };
  },
};
