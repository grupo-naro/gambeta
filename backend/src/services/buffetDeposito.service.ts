import { prisma } from '../db/prisma.js';
import { BusinessRule, NotFound } from '../utils/errors.js';
import { auditService } from './audit.service.js';
import { esViolacionStockAsignadoNegativo, tieneCatalogoPropio, tieneCupo, type TipoMostrador } from './buffetStock.js';

export interface LineaDeposito { productoId: string; cantidad: number }

/**
 * Depósito: la mercadería llega acá (un camión) y de acá se pasa a cada mostrador.
 * `stock` es lo que está en los mostradores; `stockDeposito`, lo guardado. Pasar mercadería mueve
 * unidades de uno al otro: el total del complejo no cambia.
 */
export const buffetDepositoService = {
  /** Entra mercadería al depósito. Todo o nada. */
  async ingresar(items: LineaDeposito[], nota: string | undefined, adminId: string) {
    return prisma.$transaction(async (tx) => {
      for (const it of items) {
        const p = await tx.productoBuffet.findUnique({ where: { id: it.productoId } });
        if (!p) throw NotFound('ProductoBuffet', it.productoId);
        await tx.productoBuffet.update({ where: { id: p.id }, data: { stockDeposito: { increment: it.cantidad } } });
        await tx.movimientoDeposito.create({ data: { productoId: p.id, tipo: 'INGRESO', cantidad: it.cantidad, nota: nota || null, adminId } });
      }
      return { ok: true as const, lineas: items.length };
    }).then(async (r) => {
      await auditService.record(adminId, { accion: 'INGRESAR_DEPOSITO', entidad: 'ProductoBuffet', descripcion: `Ingresó mercadería al depósito (${items.length} producto${items.length === 1 ? '' : 's'})${nota ? ': ' + nota : ''}` });
      return r;
    });
  },

  /**
   * Pasa mercadería del depósito a un mostrador. Todo o nada. Al principal y al tercero les suma stock;
   * al secundario además le asigna el cupo y deja la entrega registrada, igual que una entrega normal.
   */
  async trasladar(mostradorId: string, items: LineaDeposito[], adminId: string) {
    const m = await prisma.mostrador.findUnique({ where: { id: mostradorId } });
    if (!m) throw NotFound('Mostrador', mostradorId);
    const tipo = m.tipo as TipoMostrador;

    const r = await prisma.$transaction(async (tx) => {
      const entrega = tieneCupo(tipo) ? await tx.entregaMostrador.create({ data: { mostradorId: m.id } }) : null;
      for (const it of items) {
        const p = await tx.productoBuffet.findUnique({ where: { id: it.productoId } });
        if (!p) throw NotFound('ProductoBuffet', it.productoId);
        // Cada mostrador vende de su catálogo: el tercero, el suyo; el principal y el secundario, el general.
        const esperado = tieneCatalogoPropio(tipo) ? m.id : null;
        if (p.mostradorId !== esperado) throw BusinessRule(`${p.nombre} no está en el catálogo de ${m.nombre}`);
        // Condicional y atómico: dos traslados a la vez no pueden pasar más de lo que hay.
        const bajo = await tx.productoBuffet.updateMany({
          where: { id: p.id, stockDeposito: { gte: it.cantidad } },
          data: { stockDeposito: { decrement: it.cantidad }, stock: { increment: it.cantidad } },
        });
        if (bajo.count === 0) {
          const actual = await tx.productoBuffet.findUniqueOrThrow({ where: { id: p.id } });
          throw BusinessRule(`No hay tanto en el depósito de ${p.nombre}: hay ${actual.stockDeposito} y querés pasar ${it.cantidad}`);
        }
        if (entrega) {
          await tx.stockMostrador.upsert({
            where: { mostradorId_productoId: { mostradorId: m.id, productoId: p.id } },
            create: { mostradorId: m.id, productoId: p.id, cantidad: it.cantidad },
            update: { cantidad: { increment: it.cantidad } },
          });
          await tx.entregaMostradorLinea.create({ data: { entregaId: entrega.id, productoId: p.id, cantidad: it.cantidad } });
        }
        await tx.movimientoDeposito.create({ data: { productoId: p.id, tipo: 'TRASLADO', cantidad: -it.cantidad, destinoMostradorId: m.id, adminId } });
      }
      return { ok: true as const, lineas: items.length };
    });
    await auditService.record(adminId, { accion: 'TRASLADAR_DEPOSITO', entidad: 'Mostrador', entidadId: m.id, descripcion: `Pasó mercadería del depósito a ${m.nombre} (${items.length} producto${items.length === 1 ? '' : 's'})` });
    return r;
  },

  /**
   * Vuelve mercadería de un mostrador al depósito. Todo o nada. Del principal solo se puede sacar lo que
   * no está asignado al secundario; del secundario, hasta lo que tiene en su cupo (queda como entrega negativa).
   */
  async devolver(mostradorId: string, items: LineaDeposito[], adminId: string) {
    const m = await prisma.mostrador.findUnique({ where: { id: mostradorId } });
    if (!m) throw NotFound('Mostrador', mostradorId);
    const tipo = m.tipo as TipoMostrador;

    try {
      const r = await prisma.$transaction(async (tx) => {
        const entrega = tieneCupo(tipo) ? await tx.entregaMostrador.create({ data: { mostradorId: m.id } }) : null;
        for (const it of items) {
          const p = await tx.productoBuffet.findUnique({ where: { id: it.productoId } });
          if (!p) throw NotFound('ProductoBuffet', it.productoId);
          const esperado = tieneCatalogoPropio(tipo) ? m.id : null;
          if (p.mostradorId !== esperado) throw BusinessRule(`${p.nombre} no está en el catálogo de ${m.nombre}`);
          if (entrega) {
            const clave = { mostradorId_productoId: { mostradorId: m.id, productoId: p.id } };
            const tiene = (await tx.stockMostrador.findUnique({ where: clave }))?.cantidad ?? 0;
            if (tiene < it.cantidad) throw BusinessRule(`${m.nombre} no tiene tantas unidades de ${p.nombre}: tiene ${tiene} y querés devolver ${it.cantidad}`);
            await tx.stockMostrador.update({ where: clave, data: { cantidad: { decrement: it.cantidad } } });
            await tx.entregaMostradorLinea.create({ data: { entregaId: entrega.id, productoId: p.id, cantidad: -it.cantidad } });
          } else if (!tieneCatalogoPropio(tipo)) {
            // El principal: lo asignado al secundario no está en su mostrador.
            const { _sum } = await tx.stockMostrador.aggregate({ where: { productoId: p.id }, _sum: { cantidad: true } });
            const delPrincipal = p.stock - (_sum.cantidad ?? 0);
            if (delPrincipal < it.cantidad) throw BusinessRule(`En ${m.nombre} solo hay ${Math.max(0, delPrincipal)} de ${p.nombre} (el resto está asignado al secundario) y querés devolver ${it.cantidad}`);
          }
          const bajo = await tx.productoBuffet.updateMany({
            where: { id: p.id, stock: { gte: it.cantidad } },
            data: { stock: { decrement: it.cantidad }, stockDeposito: { increment: it.cantidad } },
          });
          if (bajo.count === 0) throw BusinessRule(`En ${m.nombre} no hay tantas unidades de ${p.nombre}`);
          await tx.movimientoDeposito.create({ data: { productoId: p.id, tipo: 'DEVOLUCION', cantidad: it.cantidad, destinoMostradorId: m.id, adminId } });
        }
        return { ok: true as const, lineas: items.length };
      });
      await auditService.record(adminId, { accion: 'DEVOLVER_DEPOSITO', entidad: 'Mostrador', entidadId: m.id, descripcion: `Devolvió mercadería de ${m.nombre} al depósito (${items.length} producto${items.length === 1 ? '' : 's'})` });
      return r;
    } catch (e) {
      // El secundario vendió justo en el medio y el cupo no alcanzó: lo frena el CHECK de la base.
      if (esViolacionStockAsignadoNegativo(e)) throw BusinessRule(`${m.nombre} vendió mientras tanto y ya no tiene tantas unidades`);
      throw e;
    }
  },

  /** Conteo físico: deja el depósito de un producto en la cantidad exacta. */
  async ajustar(productoId: string, cantidad: number, motivo: string | undefined, adminId: string) {
    const p = await prisma.productoBuffet.findUnique({ where: { id: productoId } });
    if (!p) throw NotFound('ProductoBuffet', productoId);
    const dif = cantidad - p.stockDeposito;
    await prisma.$transaction([
      prisma.productoBuffet.update({ where: { id: p.id }, data: { stockDeposito: cantidad } }),
      prisma.movimientoDeposito.create({ data: { productoId: p.id, tipo: 'AJUSTE', cantidad: dif, nota: motivo || null, adminId } }),
    ]);
    await auditService.record(adminId, { accion: 'AJUSTAR_DEPOSITO', entidad: 'ProductoBuffet', entidadId: p.id, descripcion: `Ajustó el depósito de ${p.nombre} (${p.stockDeposito} → ${cantidad})${motivo ? ': ' + motivo : ''}` });
    return { ok: true as const, stockDeposito: cantidad };
  },

  /** Lo último que se movió en el depósito, del más nuevo al más viejo. */
  async movimientos(limite = 100) {
    const filas = await prisma.movimientoDeposito.findMany({ orderBy: [{ creadoEn: 'desc' }, { id: 'desc' }], take: limite, include: { producto: { select: { nombre: true } } } });
    const ids = [...new Set(filas.map((f) => f.destinoMostradorId).filter((x): x is string => !!x))];
    const nombres = new Map((await prisma.mostrador.findMany({ where: { id: { in: ids } }, select: { id: true, nombre: true } })).map((m) => [m.id, m.nombre]));
    return filas.map((f) => ({
      id: f.id, tipo: f.tipo, producto: f.producto.nombre, cantidad: f.cantidad,
      destino: f.destinoMostradorId ? (nombres.get(f.destinoMostradorId) ?? null) : null,
      nota: f.nota, creadoEn: f.creadoEn.toISOString(),
    }));
  },
};
