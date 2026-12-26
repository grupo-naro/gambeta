import { Router } from 'express';
import { authJwt } from '../middlewares/authJwt.js';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { sponsorService } from '../services/sponsor.service.js';
import { auditService } from '../services/audit.service.js';
import { crearSponsorSchema, editarSponsorSchema, idSponsorSchema, mesesSponsorSchema, montoMesSponsorSchema, montoVariosMesesSponsorSchema, cobroMesSponsorSchema } from '../validators/sponsor.schema.js';

export const sponsorRoutes = Router();
// Los sponsors son plata del complejo: solo el administrador.
sponsorRoutes.use(authJwt, requireRole('ADMIN'));
const v = (req: any) => req.valid;

sponsorRoutes.get('/', async (_req, res, next) => { try { res.json(await sponsorService.listar()); } catch (e) { next(e); } });
// /alertas va antes que cualquier /:id
sponsorRoutes.get('/alertas', async (_req, res, next) => { try { res.json(await sponsorService.alertas()); } catch (e) { next(e); } });
sponsorRoutes.post('/', validate(crearSponsorSchema), async (req, res, next) => {
  try {
    const s = await sponsorService.crear(v(req).body);
    await auditService.log(req, { accion: 'CREAR', entidad: 'Sponsor', entidadId: s.id, descripcion: `Cargó el sponsor ${s.nombre}` });
    res.status(201).json(s);
  } catch (e) { next(e); }
});
sponsorRoutes.patch('/:id', validate(editarSponsorSchema), async (req, res, next) => {
  try {
    const s = await sponsorService.editar(String(v(req).params.id), v(req).body);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'Sponsor', entidadId: s.id, descripcion: `Editó el sponsor ${s.nombre}` });
    res.json(s);
  } catch (e) { next(e); }
});
sponsorRoutes.delete('/:id', validate(idSponsorSchema), async (req, res, next) => {
  try {
    const id = String(v(req).params.id);
    const r = await sponsorService.eliminar(id);
    await auditService.log(req, { accion: 'ELIMINAR', entidad: 'Sponsor', entidadId: id, descripcion: 'Eliminó un sponsor' });
    res.json(r);
  } catch (e) { next(e); }
});
sponsorRoutes.get('/:id/meses', validate(mesesSponsorSchema), async (req, res, next) => {
  try { res.json(await sponsorService.meses(String(v(req).params.id), v(req).query)); } catch (e) { next(e); }
});
sponsorRoutes.put('/:id/meses', validate(montoVariosMesesSponsorSchema), async (req, res, next) => {
  try {
    const id = String(v(req).params.id);
    const { meses, monto } = v(req).body;
    const r = await sponsorService.fijarMontos(id, meses, monto);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'Sponsor', entidadId: id, descripcion: `Puso $${monto} a ${r.guardadas.length} meses de un sponsor` });
    res.json(r);
  } catch (e) { next(e); }
});
sponsorRoutes.put('/:id/meses/:mes', validate(montoMesSponsorSchema), async (req, res, next) => {
  try {
    const { id, mes } = v(req).params;
    const r = await sponsorService.fijarMonto(String(id), String(mes), v(req).body.monto);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'Sponsor', entidadId: String(id), descripcion: `Fijó el monto de ${mes} de un sponsor en $${r.monto}` });
    res.json(r);
  } catch (e) { next(e); }
});
sponsorRoutes.post('/:id/meses/:mes/cobros', validate(cobroMesSponsorSchema), async (req, res, next) => {
  try {
    const { id, mes } = v(req).params;
    const adminId = req.principal?.kind === 'admin' ? req.principal.adminId : null;
    const r = await sponsorService.cobrar(String(id), String(mes), v(req).body, adminId);
    await auditService.log(req, { accion: 'CREAR', entidad: 'Cobro', entidadId: r.cobro.id, descripcion: `Cobró $${r.cobro.monto} de ${mes} a un sponsor` });
    res.status(201).json(r);
  } catch (e) { next(e); }
});
