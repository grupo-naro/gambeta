import { Router } from 'express';
import { authJwt } from '../middlewares/authJwt.js';
import { authAny } from '../middlewares/authAny.js';
import { validate } from '../middlewares/validate.js';
import { turnoFijoService } from '../services/turnoFijo.service.js';
import { crearTurnoFijoSchema, editarTurnoFijoSchema, excepcionSchema, idFijoParamSchema, liberarFijoSchema, materializarFijoSchema, misFijosSchema, disponibilidadFijoSchema } from '../validators/turnoFijo.schema.js';
import { crearCobroSchema, semanasSchema, montoSemanaSchema, cobroSemanaFijoSchema, montoVariasSemanasSchema, mesesBloqueoSchema, montoMesSchema, montoVariosMesesSchema, cobroMesFijoSchema } from '../validators/cobro.schema.js';
import { turnoFijoSemanasService } from '../services/turnoFijo.semanas.js';
import { turnoFijoMesesService } from '../services/turnoFijo.meses.js';
import { auditService } from '../services/audit.service.js';
import { prisma } from '../db/prisma.js';
import { disponibilidadFijoService } from '../services/disponibilidadFijo.service.js';
import { reservaService } from '../services/reserva.service.js';

export const turnoFijoRoutes = Router();
turnoFijoRoutes.get('/', authJwt, async (req, res, next) => { try { res.json(await turnoFijoService.list((req.query.canchaId as string) || undefined)); } catch (e) { next(e); } });
// Consulta de horarios semanales libres (antes de cargar un fijo). Va antes de cualquier ruta con :id.
turnoFijoRoutes.get('/disponibilidad', authJwt, validate(disponibilidadFijoSchema), async (req, res, next) => {
  try {
    const q = (req as any).valid.query;
    res.json(await disponibilidadFijoService.semanal(q.deporte, q.diaSemana, q.duracionMin, q.semanas));
  } catch (e) { next(e); }
});
turnoFijoRoutes.get('/mios', authAny, validate(misFijosSchema), async (req, res, next) => {
  try {
    res.json(await turnoFijoService.misFijos((req as any).valid.query.whatsapp));
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/', authJwt, validate(crearTurnoFijoSchema), async (req, res, next) => {
  try {
    const body = (req as any).valid.body;
    const adminId = req.principal?.kind === 'admin' ? req.principal.adminId : null;
    const f = await turnoFijoService.crear(body, adminId);
    await auditService.log(req, { accion: 'CREAR', entidad: 'TurnoFijo', entidadId: f.id, descripcion: 'Creó turno fijo de ' + body.clienteNombre });
    res.status(201).json(f);
  } catch (e) { next(e); }
});
// Editar un fijo cargado con un error (horario, monto, período...) sin eliminarlo y rehacerlo.
turnoFijoRoutes.patch('/:id', authJwt, validate(editarTurnoFijoSchema), async (req, res, next) => {
  try {
    const r = await turnoFijoService.editar(String(req.params.id), (req as any).valid.body);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: r.id, descripcion: 'Editó el turno fijo de ' + r.clienteNombre });
    res.json(r);
  } catch (e) { next(e); }
});
// Cobros del abono del fijo: pagado/saldo y el alta de un pago más (la segunda mitad, una cuota).
// Solo staff (authJwt): son plata. Anular un cobro usa el mismo DELETE /cobros/:id que las reservas.
turnoFijoRoutes.get('/:id/cobros', authJwt, validate(idFijoParamSchema), async (req, res, next) => {
  try { res.json(await turnoFijoService.listarCobros(String(req.params.id))); } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/cobros', authJwt, validate(crearCobroSchema), async (req, res, next) => {
  try {
    const adminId = req.principal?.kind === 'admin' ? req.principal.adminId : null;
    const r = await turnoFijoService.registrarCobro(String(req.params.id), (req as any).valid.body, adminId);
    await auditService.log(req, { accion: 'CREAR', entidad: 'Cobro', entidadId: r.cobro.id, descripcion: `Registró un pago de $${r.cobro.monto} del abono de un turno fijo` });
    res.status(201).json(r);
  } catch (e) { next(e); }
});
// Cobro por semana (un fijo sin abono): monto y pago de cada fecha. Solo staff. Anular un pago usa DELETE /cobros/:id.
turnoFijoRoutes.get('/:id/semanas', authJwt, validate(semanasSchema), async (req, res, next) => {
  try { res.json(await turnoFijoSemanasService.semanas(String(req.params.id), (req as any).valid.query)); } catch (e) { next(e); }
});
turnoFijoRoutes.put('/:id/semanas', authJwt, validate(montoVariasSemanasSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { fechas, monto } = (req as any).valid.body;
    const r = await turnoFijoSemanasService.fijarMontoVarias(id, fechas, monto);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Puso $' + monto + ' a ' + r.guardadas.length + ' semanas de un turno fijo' });
    res.json(r);
  } catch (e) { next(e); }
});
turnoFijoRoutes.put('/:id/semanas/:fecha', authJwt, validate(montoSemanaSchema), async (req, res, next) => {
  try {
    const { id, fecha } = (req as any).valid.params;
    const r = await turnoFijoSemanasService.fijarMonto(id, fecha, (req as any).valid.body.monto);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Puso $' + r.monto + ' a la semana del ' + fecha + ' de un turno fijo' });
    res.json(r);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/semanas/:fecha/cobros', authJwt, validate(cobroSemanaFijoSchema), async (req, res, next) => {
  try {
    const { id, fecha } = (req as any).valid.params;
    const adminId = req.principal?.kind === 'admin' ? req.principal.adminId : null;
    const r = await turnoFijoSemanasService.cobrar(id, fecha, (req as any).valid.body, adminId);
    await auditService.log(req, { accion: 'CREAR', entidad: 'Cobro', entidadId: r.cobro.id, descripcion: 'Registró un pago de $' + r.cobro.monto + ' de la semana del ' + fecha + ' de un turno fijo' });
    res.status(201).json(r);
  } catch (e) { next(e); }
});
// Cobro por mes (un fijo con valor mensual): monto y pago de cada mes del período. Solo staff.
turnoFijoRoutes.get('/:id/meses', authJwt, validate(mesesBloqueoSchema), async (req, res, next) => {
  try { res.json(await turnoFijoMesesService.meses(String(req.params.id), (req as any).valid.query)); } catch (e) { next(e); }
});
turnoFijoRoutes.put('/:id/meses', authJwt, validate(montoVariosMesesSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const { meses, monto } = (req as any).valid.body;
    const r = await turnoFijoMesesService.fijarMontos(id, meses, monto);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Puso $' + monto + ' a ' + r.guardadas.length + ' meses de un turno fijo' });
    res.json(r);
  } catch (e) { next(e); }
});
turnoFijoRoutes.put('/:id/meses/:mes', authJwt, validate(montoMesSchema), async (req, res, next) => {
  try {
    const { id, mes } = (req as any).valid.params;
    const r = await turnoFijoMesesService.fijarMonto(id, mes, (req as any).valid.body.monto);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Puso $' + r.monto + ' al mes ' + mes + ' de un turno fijo' });
    res.json(r);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/meses/:mes/cobros', authJwt, validate(cobroMesFijoSchema), async (req, res, next) => {
  try {
    const { id, mes } = (req as any).valid.params;
    const adminId = req.principal?.kind === 'admin' ? req.principal.adminId : null;
    const r = await turnoFijoMesesService.cobrar(id, mes, (req as any).valid.body, adminId);
    await auditService.log(req, { accion: 'CREAR', entidad: 'Cobro', entidadId: r.cobro.id, descripcion: 'Registró un pago de $' + r.cobro.monto + ' del mes ' + mes + ' de un turno fijo' });
    res.status(201).json(r);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/liberar', authAny, validate(liberarFijoSchema), async (req, res, next) => {
  try {
    const { whatsapp, fecha } = (req as any).valid.body;
    const result = await turnoFijoService.liberarPorWhatsapp(whatsapp, fecha);
    if (result.liberado) await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: '-', descripcion: 'Bot liberó la fecha ' + fecha + ' de un turno fijo' });
    res.json(result);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/materializar', authAny, validate(materializarFijoSchema), async (req, res, next) => {
  try {
    const { fecha } = (req as any).valid.body;
    const porStaff = req.principal?.kind === 'admin';
    const creada = await turnoFijoService.materializar(String(req.params.id), fecha, { porStaff });
    const reserva = await reservaService.get(creada.id); // incluye cliente + cancha
    const agg = await prisma.cobro.aggregate({ where: { reservaId: reserva.id }, _sum: { monto: true } });
    const pagado = Number(agg._sum.monto ?? 0);
    res.status(201).json({ ...reserva, pagado, saldo: Math.max(0, Number(reserva.monto) - pagado) });
  } catch (e) { next(e); }
});
turnoFijoRoutes.delete('/:id', authJwt, validate(idFijoParamSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const result = await turnoFijoService.eliminar(id);
    await auditService.log(req, { accion: 'ELIMINAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Eliminó un turno fijo' });
    res.json(result);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/cobro-semanal', authJwt, validate(idFijoParamSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const result = await turnoFijoService.pasarASemanal(id);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Pasó un turno fijo con abono a cobro por semana' });
    res.json(result);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/desactivar', authJwt, validate(idFijoParamSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const result = await turnoFijoService.desactivar(id);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Desactivó un turno fijo' });
    res.json(result);
  } catch (e) { next(e); }
});
turnoFijoRoutes.post('/:id/excepciones', authJwt, validate(excepcionSchema), async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const body = (req as any).valid.body;
    const result = await turnoFijoService.agregarExcepcion(id, body.fecha);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Liberó la fecha ' + body.fecha + ' de un turno fijo' });
    res.status(201).json(result);
  } catch (e) { next(e); }
});
turnoFijoRoutes.delete('/:id/excepciones/:fecha', authJwt, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const result = await turnoFijoService.quitarExcepcion(id, String(req.params.fecha));
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TurnoFijo', entidadId: id, descripcion: 'Reactivó la fecha ' + req.params.fecha + ' de un turno fijo' });
    res.json(result);
  } catch (e) { next(e); }
});
