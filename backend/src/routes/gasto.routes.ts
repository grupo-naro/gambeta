import { Router } from 'express';
import { authJwt } from '../middlewares/authJwt.js';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { gastoService } from '../services/gasto.service.js';
import { auditService } from '../services/audit.service.js';
import { crearGastoSchema, editarGastoSchema, listarGastosSchema, aniosGastosSchema, idGastoSchema } from '../validators/gasto.schema.js';

export const gastoRoutes = Router();
// Los gastos son plata del complejo: solo el administrador.
gastoRoutes.use(authJwt, requireRole('ADMIN'));

gastoRoutes.get('/', validate(listarGastosSchema), async (req, res, next) => {
  try { res.json(await gastoService.listar((req as any).valid.query.mes)); } catch (e) { next(e); }
});
gastoRoutes.get('/por-mes', validate(aniosGastosSchema), async (req, res, next) => {
  try { res.json(await gastoService.porMes((req as any).valid.query.anio)); } catch (e) { next(e); }
});
gastoRoutes.post('/', validate(crearGastoSchema), async (req, res, next) => {
  try {
    const body = (req as any).valid.body;
    const adminId = req.principal?.kind === 'admin' ? req.principal.adminId : null;
    const g = await gastoService.crear(body, adminId);
    await auditService.log(req, { accion: 'CREAR', entidad: 'Gasto', entidadId: g.id, descripcion: `Cargó un gasto: ${g.concepto} (${g.moneda} ${g.monto})` });
    res.status(201).json(g);
  } catch (e) { next(e); }
});
gastoRoutes.patch('/:id', validate(editarGastoSchema), async (req, res, next) => {
  try {
    const g = await gastoService.editar(String((req as any).valid.params.id), (req as any).valid.body);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'Gasto', entidadId: g.id, descripcion: `Editó el gasto: ${g.concepto}` });
    res.json(g);
  } catch (e) { next(e); }
});
gastoRoutes.delete('/:id', validate(idGastoSchema), async (req, res, next) => {
  try {
    const id = String((req as any).valid.params.id);
    const r = await gastoService.eliminar(id);
    await auditService.log(req, { accion: 'ELIMINAR', entidad: 'Gasto', entidadId: id, descripcion: 'Eliminó un gasto' });
    res.json(r);
  } catch (e) { next(e); }
});
