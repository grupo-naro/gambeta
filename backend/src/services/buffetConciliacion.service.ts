import { prisma } from '../db/prisma.js';
import { BusinessRule, Conflict, Forbidden, NotFound } from '../utils/errors.js';
import { cajaAbierta } from './buffetCaja.service.js';

const PRINCIPAL = 'mostrador-principal';

/**
 * El stock asignado al secundario ya no se cuenta ni se devuelve al cierre: es un cupo que baja al
 * vender. El código del conteo (y su historial) se conserva, apagado, por si hace falta volver.
 */
const SIN_CONTEO_DE_CIERRE = true;

export interface LineaConciliacion {
  productoId: string; nombre: string;
  entregado: number; vendido: number; esperado: number;
}
export interface LineaConciliada extends LineaConciliacion { contado: number; diferencia: number }

/**
 * Entregado y vendido que le corresponden a esa caja, producto por producto, junto con los ids
 * de las `EntregaMostrador` que se leyeron para armar ese número.
 *
 * Devolver esos ids (y no volver a resolver "las entregas sin rendir de este mostrador" más
 * tarde) importa: entre esta lectura y el momento en que `conciliar` marca las entregas como
 * rendidas puede aparecer una entrega nueva (una carrera) o puede haber quedado un cierre
 * anterior sin conciliar (sin concurrencia: `abrir` solo exige que no haya caja ABIERTA, no que
 * la anterior esté conciliada). Si se vuelve a preguntar "cuáles están sin rendir" en ese
 * momento, se termina marcando como rendidas entregas que este resumen nunca contó — mercadería
 * que desaparece del sistema sin pasar por ningún cierre.
 */
async function calcularResumen(cajaId: string): Promise<{ lineas: LineaConciliacion[]; entregaIds: string[] }> {
  const caja = await prisma.cajaBuffet.findUnique({ where: { id: cajaId } });
  if (!caja) throw NotFound('CajaBuffet', cajaId);

  // Entregas todavía sin rendir de ESE mostrador, no un rango de fechas: el principal suele
  // entregar antes de que el secundario abra la caja, y por fecha esa entrega quedaría afuera.
  // Solo hasta el cierre de ESTA caja: lo que el principal entregó después pertenece al turno
  // siguiente. Sin ese tope, contar un cierre viejo se tragaba la mercadería nueva del secundario
  // (la marcaba como rendida y le ponía el asignado en cero).
  const entregas = await prisma.entregaMostradorLinea.findMany({
    where: { entrega: { mostradorId: caja.mostradorId, conciliadaEnCajaId: null, ...(caja.cerradaEn ? { creadaEn: { lte: caja.cerradaEn } } : {}) } },
    include: { producto: { select: { nombre: true } }, entrega: { select: { id: true } } },
  });
  const ventas = await prisma.ventaBuffet.findMany({
    where: { ticket: { cajaId } },
    include: { producto: { select: { nombre: true } } },
  });

  // Una cuenta impaga consumió stock sin generar ticket: cuenta como vendida de esta caja, si no el
  // conteo del cierre mostraría un faltante que en realidad se consumió.
  const impagas = await prisma.cuentaBuffetLinea.findMany({
    where: { cuenta: { cajaId, estado: 'IMPAGA' } },
    include: { producto: { select: { nombre: true } } },
  });

  // Lo entregado sin cargo también salió del stock del puesto: cuenta como consumido de esta caja.
  const sinCargo = await prisma.consumoSinCargoLinea.findMany({
    where: { consumo: { cajaId } },
    include: { producto: { select: { nombre: true } } },
  });

  const mapa = new Map<string, LineaConciliacion>();
  const tomar = (id: string, nombre: string) => {
    const cur = mapa.get(id) ?? { productoId: id, nombre, entregado: 0, vendido: 0, esperado: 0 };
    mapa.set(id, cur);
    return cur;
  };
  for (const e of entregas) tomar(e.productoId, e.producto.nombre).entregado += e.cantidad;
  for (const v of ventas) tomar(v.productoId, v.producto.nombre).vendido += v.cantidad;
  for (const l of impagas) tomar(l.productoId, l.producto.nombre).vendido += l.cantidad;
  for (const l of sinCargo) tomar(l.productoId, l.producto.nombre).vendido += l.cantidad;
  for (const l of mapa.values()) l.esperado = l.entregado - l.vendido;

  const entregaIds = [...new Set(entregas.map((e) => e.entrega.id))];
  return { lineas: [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), entregaIds };
}

/**
 * Parte pública de `calcularResumen`: solo las líneas, forma que especifica el brief.
 *
 * El guard de "ya conciliada" va acá, con la misma pregunta que ya usa `conciliar` (¿hay
 * `ConteoCierreLinea` para esta caja?), no inferido de un síntoma como `esperado < 0`: una
 * entrega nueva sobre el mismo producto después de conciliar puede compensar exactamente el
 * `vendido` viejo y hacer que todas las líneas den cero, burlando esa heurística y mostrando
 * cifras del turno siguiente como si fueran del cierre ya conciliado.
 */
async function resumenDe(cajaId: string): Promise<LineaConciliacion[]> {
  const ya = await prisma.conteoCierreLinea.count({ where: { cajaId } });
  if (ya > 0) throw Conflict('Esta caja ya fue conciliada');
  return (await calcularResumen(cajaId)).lineas;
}

export const buffetConciliacionService = {
  pendiente: resumenDe,

  /**
   * Las cajas que esperan conteo: cerradas, sin conciliar, y de un puesto que no es el principal.
   *
   * Los tres filtros hacen falta. Excluir las del principal no es cosmético: `conciliar` las
   * rechaza, porque sobre una caja del principal el conteo devolvería al general unidades que
   * ya se descontaron al venderlas.
   */
  async pendientes(): Promise<{ cajaId: string; mostradorNombre: string; cerradaEn: string; totalMonto: number }[]> {
    // Ya no hay conteo de cierre: lo que no vende el secundario sigue asignado a él. Para ver cuánto
    // vendió alcanza con el cierre de su caja. Se conserva el endpoint (devuelve vacío) y el historial.
    if (SIN_CONTEO_DE_CIERRE) return [];
    const cajas = await prisma.cajaBuffet.findMany({
      where: { estado: 'CERRADA', mostradorId: { not: PRINCIPAL }, conteos: { none: {} } },
      include: { mostrador: { select: { nombre: true } } },
      orderBy: { cerradaEn: 'desc' },
    });

    const out = [];
    for (const c of cajas) {
      // Un cierre sin nada para contar (ni entregas, ni ventas, ni impagas) no necesita conteo: la
      // pantalla ni siquiera permite confirmarlo, así que quedaría pendiente para siempre.
      if ((await calcularResumen(c.id)).lineas.length === 0) continue;
      const { _sum } = await prisma.ticketBuffet.aggregate({
        where: { cajaId: c.id }, _sum: { total: true },
      });
      out.push({
        cajaId: c.id,
        mostradorNombre: c.mostrador.nombre,
        cerradaEn: (c.cerradaEn ?? c.abiertaEn).toISOString(),
        totalMonto: Number(_sum.total ?? 0),
      });
    }
    return out;
  },

  /**
   * Cierra la conciliación: guarda las cuatro cifras y devuelve al stock general **lo contado**,
   * no lo esperado.
   *
   * Esa es la decisión de fondo: devolviendo lo esperado, cada unidad regalada volvería al
   * general como una unidad que no existe, y el stock del complejo mentiría un poco más cada
   * día sin que nadie se entere. Devolviendo lo contado, el faltante desaparece del sistema,
   * que es lo que pasó en la realidad.
   */
  async conciliar(input: { cajaId: string; porMostradorId: string; conteos: { productoId: string; contado: number }[] }) {
    if (SIN_CONTEO_DE_CIERRE) throw BusinessRule('El conteo de cierre ya no se usa: lo que no se vende queda asignado al secundario');
    // Lo carga el principal, no el secundario: si quien pudo haberse llevado la mercadería es
    // también quien declara cuánto quedó, el control no controla nada.
    if (input.porMostradorId !== PRINCIPAL) throw Forbidden('El conteo lo carga el mostrador principal');

    const caja = await prisma.cajaBuffet.findUnique({ where: { id: input.cajaId } });
    if (!caja) throw NotFound('CajaBuffet', input.cajaId);
    if (caja.estado !== 'CERRADA') throw Conflict('La caja todavía está abierta');

    // Solo se concilian cajas del secundario: sobre una caja del principal no hay "entregado" ni
    // "asignado" — todo lo vendido salió directo del stock general — así que `calcularResumen`
    // daría `esperado` negativo por cada línea vendida y el loop de abajo le sumaría al general
    // unidades que nunca salieron de ahí. Es la única ruta de la rama que puede inventar stock.
    if (caja.mostradorId === PRINCIPAL) {
      throw BusinessRule('Solo se concilian las cajas del mostrador secundario');
    }

    const ya = await prisma.conteoCierreLinea.count({ where: { cajaId: input.cajaId } });
    if (ya > 0) throw Conflict('Esta caja ya fue conciliada');

    // Si el secundario ya abrió una caja nueva para el turno en curso, `calcularResumen` de más
    // abajo va a leer TODAS las entregas sin rendir de ese mostrador — incluidas las que son de
    // esta caja nueva, no de la que se está por conciliar — y el bucle de abajo pone
    // `StockMostrador.cantidad = 0` sin distinguir. Eso vacía el stock asignado del secundario a
    // mitad de turno. Se evaluó (y se descartó) exigir en cambio que no haya un cierre anterior
    // sin conciliar; esta es la regla que se quedó.
    if (await cajaAbierta(caja.mostradorId)) {
      throw Conflict('El secundario tiene una caja abierta: cerrala antes de conciliar');
    }

    for (const c of input.conteos) {
      if (!Number.isInteger(c.contado) || c.contado < 0) throw BusinessRule('Conteo inválido');
    }

    const { lineas: resumen, entregaIds } = await calcularResumen(input.cajaId);
    const contadoPorProducto = new Map(input.conteos.map((c) => [c.productoId, c.contado]));

    try {
      return await prisma.$transaction(async (tx) => {
        // Marcar como rendidas SOLO las entregas que `calcularResumen` efectivamente leyó (por
        // id, no re-preguntando "las que estén sin rendir"): entre esa lectura y este punto
        // pudo aparecer una entrega nueva o pudo haber quedado un cierre anterior sin
        // conciliar, y ninguno de esos casos debe colarse en el "entregado" de esta caja.
        await tx.entregaMostrador.updateMany({
          where: { id: { in: entregaIds }, conciliadaEnCajaId: null },
          data: { conciliadaEnCajaId: input.cajaId },
        });

        const lineas: LineaConciliada[] = [];
        for (const l of resumen) {
          // Un producto que no se contó cuenta como cero: si quedaba algo y nadie lo declaró,
          // aparece como faltante, que es la lectura honesta.
          const contado = contadoPorProducto.get(l.productoId) ?? 0;
          const diferencia = contado - l.esperado;
          await tx.conteoCierreLinea.create({
            data: { cajaId: input.cajaId, productoId: l.productoId, entregado: l.entregado, vendido: l.vendido, esperado: l.esperado, contado, diferencia },
          });
          if (contado > 0) {
            await tx.productoBuffet.update({ where: { id: l.productoId }, data: { stock: { increment: contado } } });
          }
          // Se descuenta del asignado lo que este cierre tenía pendiente (lo esperado), no todo: si
          // ya hay mercadería entregada para el turno siguiente, tiene que seguir asignada. Con un
          // solo cierre pendiente el asignado es justo lo esperado y queda en cero, como siempre.
          const asig = await tx.stockMostrador.findUnique({ where: { mostradorId_productoId: { mostradorId: caja.mostradorId, productoId: l.productoId } } });
          if (asig) {
            await tx.stockMostrador.update({
              where: { mostradorId_productoId: { mostradorId: caja.mostradorId, productoId: l.productoId } },
              data: { cantidad: Math.max(0, asig.cantidad - l.esperado) },
            });
          }
          lineas.push({ ...l, contado, diferencia });
        }
        return { lineas };
      });
    } catch (e: any) {
      // El pre-chequeo de `count()` de arriba da el mensaje lindo en el camino secuencial; el
      // índice único (cajaId, productoId) es la garantía real y es lo que gana la carrera si dos
      // llamadas concurrentes conciliaran la misma caja. Sin este catch, la segunda transacción
      // dejaría escapar el P2002 crudo y errorHandler lo convertiría en un 500 genérico en vez
      // del 409 de negocio.
      if (e?.code === 'P2002') throw Conflict('Esta caja ya fue conciliada');
      throw e;
    }
  },
};
