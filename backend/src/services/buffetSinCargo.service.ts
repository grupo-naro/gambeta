import { prisma } from '../db/prisma.js';
import { BadRequest, BusinessRule, Conflict, NotFound } from '../utils/errors.js';
import { dayWindowUtc } from '../utils/tz.js';
import { getEnv } from '../config/env.js';
import { asegurarDelCatalogo, descontarStock, esViolacionStockAsignadoNegativo, mensajeSinStockAsignado } from './buffetStock.js';
import { cajaAbierta } from './buffetCaja.service.js';

export type MotivoSinCargo = 'CORTESIA' | 'REGALO' | 'PERSONAL' | 'OTRO';
export const MOTIVOS_SIN_CARGO: MotivoSinCargo[] = ['CORTESIA', 'REGALO', 'PERSONAL', 'OTRO'];

export interface RegistrarSinCargoInput {
  mostradorId: string; uid: string; motivo: MotivoSinCargo; destinatario?: string; nota?: string;
  items: { productoId: string; cantidad: number }[];
}

const redondear = (n: number) => Math.round(n * 100) / 100;

/**
 * Entregar productos sin cobrarlos (una cortesía, un regalo, lo que consume el personal). Baja el stock igual
 * que una venta pero no suma a la caja; queda registrado quién (el mostrador), cuándo, por qué y para quién,
 * con el precio y el costo de cada producto en ese momento.
 */
export const buffetSinCargoService = {
  async registrar(input: RegistrarSinCargoInput) {
    const previo = await prisma.consumoSinCargo.findUnique({ where: { uid: input.uid } });
    if (previo) {
      if (previo.mostradorId !== input.mostradorId) throw Conflict(`El uid "${input.uid}" ya se usó en otro mostrador`);
      return { id: previo.id };
    }
    const caja = await cajaAbierta(input.mostradorId);
    if (!caja) throw Conflict('No hay una caja abierta');
    if (!input.items.length) throw BusinessRule('El carrito está vacío');
    const mostrador = await prisma.mostrador.findUnique({ where: { id: input.mostradorId } });
    if (!mostrador) throw NotFound('Mostrador', input.mostradorId);

    const productos = await prisma.productoBuffet.findMany({ where: { id: { in: input.items.map((i) => i.productoId) }, activo: true } });
    const byId = new Map(productos.map((p) => [p.id, p]));
    for (const it of input.items) {
      const p = byId.get(it.productoId);
      if (!p) throw NotFound('ProductoBuffet', it.productoId);
      if (!(it.cantidad >= 1)) throw BusinessRule('Cantidad inválida');
      asegurarDelCatalogo({ id: mostrador.id, tipo: mostrador.tipo }, p);
    }

    let enCurso: string | undefined;
    try {
      const creado = await prisma.$transaction(async (tx) => {
        const c = await tx.consumoSinCargo.create({
          data: {
            uid: input.uid, cajaId: caja.id, mostradorId: mostrador.id, motivo: input.motivo,
            destinatario: input.destinatario?.trim() || null, nota: input.nota?.trim() || null,
          },
        });
        for (const it of input.items) {
          const p = byId.get(it.productoId)!;
          enCurso = p.nombre;
          await tx.consumoSinCargoLinea.create({ data: { consumoId: c.id, productoId: p.id, cantidad: it.cantidad, precioUnit: p.precio, costoUnit: p.costo } });
          await descontarStock(tx, { id: mostrador.id, tipo: mostrador.tipo }, p, it.cantidad);
        }
        return c;
      });
      return { id: creado.id };
    } catch (e: any) {
      if (esViolacionStockAsignadoNegativo(e)) throw BusinessRule(mensajeSinStockAsignado(enCurso ?? 'ese producto'));
      throw e;
    }
  },

  /** Los consumos sin cargo entre dos fechas ('YYYY-MM-DD', inclusive), con totales a precio y a costo, por motivo y por producto. */
  async listar(desde: string, hasta: string, motivo?: MotivoSinCargo) {
    if (desde > hasta) throw BadRequest('El rango está invertido');
    const tz = getEnv().TZ_NEGOCIO;
    const rows = await prisma.consumoSinCargo.findMany({
      where: { creadoEn: { gte: dayWindowUtc(desde, tz).start, lt: dayWindowUtc(hasta, tz).end }, ...(motivo ? { motivo } : {}) },
      include: { lineas: { include: { producto: { select: { nombre: true } } } }, mostrador: { select: { nombre: true } } },
      orderBy: { creadoEn: 'desc' },
    });
    let unidades = 0, valor = 0, costo = 0, unidadesSinCosto = 0;
    const porMotivo = new Map<string, { motivo: string; unidades: number; valor: number }>();
    const porProducto = new Map<string, { productoId: string; nombre: string; unidades: number; valor: number }>();
    const consumos = rows.map((c) => {
      const lineas = c.lineas.map((l) => ({ productoId: l.productoId, nombre: l.producto.nombre, cantidad: l.cantidad, precioUnit: Number(l.precioUnit), costoUnit: l.costoUnit == null ? null : Number(l.costoUnit) }));
      let cValor = 0;
      for (const l of lineas) {
        const v = l.precioUnit * l.cantidad;
        cValor += v; unidades += l.cantidad; valor += v;
        if (l.costoUnit == null) unidadesSinCosto += l.cantidad; else costo += l.costoUnit * l.cantidad;
        const m = porMotivo.get(c.motivo) ?? { motivo: c.motivo, unidades: 0, valor: 0 }; m.unidades += l.cantidad; m.valor += v; porMotivo.set(c.motivo, m);
        const p = porProducto.get(l.productoId) ?? { productoId: l.productoId, nombre: l.nombre, unidades: 0, valor: 0 }; p.unidades += l.cantidad; p.valor += v; porProducto.set(l.productoId, p);
      }
      return { id: c.id, creadoEn: c.creadoEn.toISOString(), mostrador: c.mostrador.nombre, motivo: c.motivo, destinatario: c.destinatario, nota: c.nota, valor: redondear(cValor), lineas };
    });
    const fix = <T extends { valor: number }>(x: T) => ({ ...x, valor: redondear(x.valor) });
    return {
      consumos,
      resumen: {
        unidades, valor: redondear(valor), costo: redondear(costo), unidadesSinCosto,
        porMotivo: [...porMotivo.values()].map(fix).sort((a, b) => b.valor - a.valor),
        porProducto: [...porProducto.values()].map(fix).sort((a, b) => b.valor - a.valor),
      },
    };
  },
};
