import { Router } from 'express';
import { authBuffet, authMostrador } from '../middlewares/authBuffet.js';
import { authJwt } from '../middlewares/authJwt.js';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { loginLimiter } from '../middlewares/rateLimiters.js';
import { buffetProductoService } from '../services/buffetProducto.service.js';
import { buffetSinCargoService } from '../services/buffetSinCargo.service.js';
import { buffetCajaService } from '../services/buffetCaja.service.js';
import { buffetPinService } from '../services/buffetPin.service.js';
import { buffetEntregaService } from '../services/buffetEntrega.service.js';
import { buffetConciliacionService } from '../services/buffetConciliacion.service.js';
import { buffetDepositoService } from '../services/buffetDeposito.service.js';
import { mostradorService } from '../services/mostrador.service.js';
import { buffetCuentaService } from '../services/buffetCuenta.service.js';
import { buffetSecundarioService } from '../services/buffetSecundario.service.js';
import { crearProductoSchema, actualizarProductoSchema, reponerSchema, ajustarStockSchema, cobrarSchema, sinCargoSchema, listarSinCargoSchema, listarProductosSchema, porCodigoSchema, setPinSchema, verificarPinSchema, entregarSchema, conciliarSchema, setActivoMostradorSchema, stockAsignadoSchema, abrirCuentaSchema, cuentaIdSchema, fijarCantidadSchema, rendirCuentaSchema, listarCuentasAdminSchema, ingresoDepositoSchema, trasladoDepositoSchema, ajustarDepositoSchema, devolucionDepositoSchema } from '../validators/buffet.schema.js';
import { idParamSchema } from '../validators/reserva.schema.js';
import { firmarTokenMostrador } from '../utils/mostradorToken.js';
import { Forbidden, NotFound, Unauthorized } from '../utils/errors.js';

export const buffetRoutes = Router();

// --- Mostrador (x-buffet-key + x-mostrador: el token que emite /pin/verificar) ---
// OJO: /productos/botonera va antes que cualquier /productos/:id de admin.
buffetRoutes.get('/productos/botonera', authMostrador, async (_req, res, next) => {
  try { res.json(await buffetProductoService.listBotonera((_req as any).mostrador.id)); } catch (e) { next(e); }
});

buffetRoutes.get('/productos/activos', authMostrador, async (_req, res, next) => {
  try { res.json(await buffetProductoService.listActivos((_req as any).mostrador.id)); } catch (e) { next(e); }
});

buffetRoutes.post('/caja/abrir', authMostrador, async (req, res, next) => {
  try { res.json(await buffetCajaService.abrir((req as any).mostrador.id)); } catch (e) { next(e); }
});

buffetRoutes.get('/caja/actual', authMostrador, async (req, res, next) => {
  try { res.json(await buffetCajaService.actual((req as any).mostrador.id)); } catch (e) { next(e); }
});

buffetRoutes.get('/producto', authMostrador, validate(porCodigoSchema), async (req, res, next) => {
  try {
    const p = await buffetProductoService.porCodigo((req as any).valid.query.codigoBarra, (req as any).mostrador.id);
    if (!p) return next(NotFound('ProductoBuffet', (req as any).valid.query.codigoBarra));
    res.json(p);
  } catch (e) { next(e); }
});

buffetRoutes.post('/cobrar', authMostrador, validate(cobrarSchema), async (req, res, next) => {
  try {
    const mostradorId = (req as any).mostrador.id;
    res.json(await buffetCajaService.cobrar({ ...(req as any).valid.body, mostradorId }));
  } catch (e) { next(e); }
});

// Entregar sin cobrar (cortesía, regalo, consumo del personal): baja el stock y queda registrado, no suma a la caja.
buffetRoutes.post('/sin-cargo', authMostrador, validate(sinCargoSchema), async (req, res, next) => {
  try { res.status(201).json(await buffetSinCargoService.registrar({ ...(req as any).valid.body, mostradorId: (req as any).mostrador.id })); } catch (e) { next(e); }
});
buffetRoutes.get('/sin-cargo', authJwt, requireRole('ADMIN'), validate(listarSinCargoSchema), async (req, res, next) => {
  try { const q = (req as any).valid.query; res.json(await buffetSinCargoService.listar(q.desde, q.hasta, q.motivo)); } catch (e) { next(e); }
});

// --- Cuentas por cancha (mostrador) ---
// Las canchas en las que ESTE mostrador abre cuentas: el principal y el tercero, pádel; el secundario, fútbol.
buffetRoutes.get('/canchas', authMostrador, async (req, res, next) => {
  try { res.json(await buffetCuentaService.canchasPara((req as any).mostrador.id)); } catch (e) { next(e); }
});

buffetRoutes.get('/cuentas', authMostrador, async (req, res, next) => {
  try { res.json(await buffetCuentaService.listarAbiertas((req as any).mostrador.id)); } catch (e) { next(e); }
});

buffetRoutes.post('/cuentas', authMostrador, validate(abrirCuentaSchema), async (req, res, next) => {
  try { res.status(201).json(await buffetCuentaService.abrir((req as any).mostrador.id, (req as any).valid.body.canchaId)); } catch (e) { next(e); }
});

buffetRoutes.get('/cuentas/:id', authMostrador, validate(cuentaIdSchema), async (req, res, next) => {
  try { res.json(await buffetCuentaService.detalle((req as any).mostrador.id, (req as any).valid.params.id)); } catch (e) { next(e); }
});

buffetRoutes.put('/cuentas/:id/lineas/:productoId', authMostrador, validate(fijarCantidadSchema), async (req, res, next) => {
  try {
    const { id, productoId } = (req as any).valid.params;
    res.json(await buffetCuentaService.fijarCantidad((req as any).mostrador.id, id, productoId, (req as any).valid.body.cantidad));
  } catch (e) { next(e); }
});

buffetRoutes.post('/cuentas/:id/rendir', authMostrador, validate(rendirCuentaSchema), async (req, res, next) => {
  try {
    const { medioPago, montoPagado } = (req as any).valid.body;
    res.json(await buffetCuentaService.rendir({ mostradorId: (req as any).mostrador.id, cuentaId: (req as any).valid.params.id, medioPago, montoPagado }));
  } catch (e) { next(e); }
});

buffetRoutes.post('/cuentas/:id/cancelar', authMostrador, validate(cuentaIdSchema), async (req, res, next) => {
  try { res.json(await buffetCuentaService.cancelar((req as any).mostrador.id, (req as any).valid.params.id)); } catch (e) { next(e); }
});

buffetRoutes.post('/cuentas/:id/impaga', authMostrador, validate(cuentaIdSchema), async (req, res, next) => {
  try { res.json(await buffetCuentaService.darPorImpaga((req as any).mostrador.id, (req as any).valid.params.id)); } catch (e) { next(e); }
});

buffetRoutes.post('/caja/cerrar', authMostrador, async (req, res, next) => {
  try {
    // Costos y ganancia son del administrador (GET /buffet/cajas): el mostrador no los recibe.
    const { ganancia: _g, unidadesSinCosto: _u, sinCargoCosto: _c, ...cierre } = await buffetCajaService.cerrar((req as any).mostrador.id);
    res.json(cierre);
  } catch (e) { next(e); }
});

buffetRoutes.post('/entregas', authMostrador, validate(entregarSchema), async (req, res, next) => {
  try {
    const { items, puestoId } = (req as any).valid.body;
    res.json(await buffetEntregaService.entregar({ desdeMostradorId: (req as any).mostrador.id, puestoId, items }));
  } catch (e) { next(e); }
});

// Devolver al principal lo que el secundario ya tiene. Manual: nada se devuelve al cerrar la caja.
buffetRoutes.post('/devoluciones', authMostrador, validate(entregarSchema), async (req, res, next) => {
  try {
    const { items, puestoId } = (req as any).valid.body;
    res.json(await buffetEntregaService.devolver({ desdeMostradorId: (req as any).mostrador.id, puestoId, items }));
  } catch (e) { next(e); }
});

buffetRoutes.get('/stock-asignado', authMostrador, validate(stockAsignadoSchema), async (req, res, next) => {
  try {
    const propio = (req as any).mostrador.id as string;
    const pedido = ((req as any).valid.query.mostradorId as string | undefined) ?? propio;
    // Ver el asignado de OTRO puesto es cosa del principal: es el que reparte y el que
    // concilia. Si cualquiera pudiera, el secundario vería el inventario ajeno.
    if (pedido !== propio && (req as any).mostrador.tipo !== 'PRINCIPAL') {
      return next(Forbidden('Solo el mostrador principal puede ver el stock de otro puesto'));
    }
    res.json(await buffetEntregaService.stockAsignado(pedido));
  } catch (e) { next(e); }
});

buffetRoutes.get('/conciliaciones/pendientes', authMostrador, async (req, res, next) => {
  try {
    if ((req as any).mostrador.tipo !== 'PRINCIPAL') return next(Forbidden('La conciliación la ve el mostrador principal'));
    res.json(await buffetConciliacionService.pendientes());
  } catch (e) { next(e); }
});

// Mismo guard de tipo que el POST (ahí vive dentro del servicio, porque `porMostradorId` es
// parte del input de negocio de `conciliar`; acá `pendiente` es una lectura pura sin ese input,
// así que el guard queda en la ruta): la conciliación la ve el principal y el administrador, el
// secundario no — ni siquiera el resumen de una caja ajena.
buffetRoutes.get('/cajas/:id/conciliacion', authMostrador, validate(idParamSchema), async (req, res, next) => {
  try {
    if ((req as any).mostrador.tipo !== 'PRINCIPAL') return next(Forbidden('La conciliación la ve el mostrador principal'));
    res.json(await buffetConciliacionService.pendiente(String(req.params.id)));
  } catch (e) { next(e); }
});

buffetRoutes.post('/cajas/:id/conciliacion', authMostrador, validate(conciliarSchema), async (req, res, next) => {
  try {
    const { conteos } = (req as any).valid.body;
    res.json(await buffetConciliacionService.conciliar({
      cajaId: String(req.params.id), porMostradorId: (req as any).mostrador.id, conteos,
    }));
  } catch (e) { next(e); }
});

// Sigue con authBuffet (no authMostrador): acá es donde el mostrador todavía no tiene token,
// porque el PIN es justamente lo que se lo va a dar.
buffetRoutes.post('/pin/verificar', authBuffet, loginLimiter, validate(verificarPinSchema), async (req, res, next) => {
  try {
    const m = await buffetPinService.verificar((req as any).valid.body.pin);
    if (!m) return next(Unauthorized('PIN incorrecto'));
    res.json({ token: firmarTokenMostrador(m.mostradorId), tipo: m.tipo, nombre: m.nombre });
  } catch (e) { next(e); }
});

// --- Admin (JWT) ---
buffetRoutes.get('/admin/cuentas', authJwt, requireRole('ADMIN'), validate(listarCuentasAdminSchema), async (req, res, next) => {
  try { res.json(await buffetCuentaService.listarParaAdmin((req as any).valid.query.estado)); } catch (e) { next(e); }
});

// Resumen diario de un puesto con cupo (secundario por defecto, o el tercero con ?mostradorId=) para el admin: con cuánto arrancó, cuánto vendió y cuánto sobró.
buffetRoutes.get('/secundario/diario', authJwt, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const dias = Number(req.query.dias);
    const mostradorId = typeof req.query.mostradorId === 'string' && req.query.mostradorId ? req.query.mostradorId : undefined;
    res.json(await buffetSecundarioService.resumenDiario({ dias: Number.isFinite(dias) && dias > 0 ? dias : undefined, mostradorId }));
  } catch (e) { next(e); }
});

buffetRoutes.get('/cajas', authJwt, requireRole('ADMIN'), async (req, res, next) => {
  try { res.json(await buffetCajaService.listCierres(typeof req.query.mostradorId === 'string' && req.query.mostradorId ? req.query.mostradorId : undefined)); } catch (e) { next(e); }
});
// Sin query: el catálogo general. Con ?mostradorId=: el de ese mostrador (el tercero tiene el suyo).
buffetRoutes.get('/productos', authJwt, requireRole('ADMIN'), validate(listarProductosSchema), async (req, res, next) => {
  try { res.json(await buffetProductoService.list((req as any).valid.query.mostradorId)); } catch (e) { next(e); }
});

buffetRoutes.post('/productos', authJwt, requireRole('ADMIN'), validate(crearProductoSchema), async (req, res, next) => {
  try { res.status(201).json(await buffetProductoService.crear((req as any).valid.body)); } catch (e) { next(e); }
});

buffetRoutes.patch('/productos/:id', authJwt, requireRole('ADMIN'), validate(actualizarProductoSchema), async (req, res, next) => {
  try { res.json(await buffetProductoService.actualizar((req as any).valid.params.id, (req as any).valid.body)); } catch (e) { next(e); }
});

buffetRoutes.post('/productos/:id/reponer', authJwt, requireRole('ADMIN'), validate(reponerSchema), async (req, res, next) => {
  try {
    const adminId = (req as any).principal.adminId as string;
    res.json(await buffetProductoService.reponer((req as any).valid.params.id, (req as any).valid.body.cantidad, adminId));
  } catch (e) { next(e); }
});

buffetRoutes.post('/productos/:id/ajustar-stock', authJwt, requireRole('ADMIN'), validate(ajustarStockSchema), async (req, res, next) => {
  try {
    const adminId = (req as any).principal.adminId as string;
    const { stock, motivo } = (req as any).valid.body;
    res.json(await buffetProductoService.ajustarStock((req as any).valid.params.id, stock, motivo, adminId));
  } catch (e) { next(e); }
});

// Depósito: la mercadería llega acá y de acá se pasa a cada mostrador. Solo el administrador.
buffetRoutes.post('/deposito/ingresos', authJwt, requireRole('ADMIN'), validate(ingresoDepositoSchema), async (req, res, next) => {
  try {
    const { items, nota } = (req as any).valid.body;
    res.json(await buffetDepositoService.ingresar(items, nota, (req as any).principal.adminId as string));
  } catch (e) { next(e); }
});
buffetRoutes.post('/deposito/traslados', authJwt, requireRole('ADMIN'), validate(trasladoDepositoSchema), async (req, res, next) => {
  try {
    const { mostradorId, items } = (req as any).valid.body;
    res.json(await buffetDepositoService.trasladar(mostradorId, items, (req as any).principal.adminId as string));
  } catch (e) { next(e); }
});
buffetRoutes.post('/deposito/devoluciones', authJwt, requireRole('ADMIN'), validate(devolucionDepositoSchema), async (req, res, next) => {
  try {
    const { mostradorId, items } = (req as any).valid.body;
    res.json(await buffetDepositoService.devolver(mostradorId, items, (req as any).principal.adminId as string));
  } catch (e) { next(e); }
});
buffetRoutes.get('/deposito/movimientos', authJwt, requireRole('ADMIN'), async (_req, res, next) => {
  try { res.json(await buffetDepositoService.movimientos()); } catch (e) { next(e); }
});
buffetRoutes.post('/productos/:id/ajustar-deposito', authJwt, requireRole('ADMIN'), validate(ajustarDepositoSchema), async (req, res, next) => {
  try {
    const { cantidad, motivo } = (req as any).valid.body;
    res.json(await buffetDepositoService.ajustar((req as any).valid.params.id, cantidad, motivo, (req as any).principal.adminId as string));
  } catch (e) { next(e); }
});

buffetRoutes.get('/mostradores', authJwt, requireRole('ADMIN'), async (_req, res, next) => {
  try { res.json(await mostradorService.listar()); } catch (e) { next(e); }
});

buffetRoutes.patch('/mostradores/:id', authJwt, requireRole('ADMIN'), validate(setActivoMostradorSchema), async (req, res, next) => {
  try {
    const { id } = (req as any).valid.params;
    res.json(await mostradorService.setActivo(id, (req as any).valid.body.activo));
  } catch (e) { next(e); }
});

buffetRoutes.put('/pin', authJwt, requireRole('ADMIN'), validate(setPinSchema), async (req, res, next) => {
  try {
    const { mostradorId, pin } = (req as any).valid.body;
    await buffetPinService.setear(mostradorId, pin);
    res.status(204).end();
  } catch (e) { next(e); }
});
