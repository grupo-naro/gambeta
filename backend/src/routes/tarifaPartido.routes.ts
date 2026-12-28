import { Router } from 'express';
import { authJwt } from '../middlewares/authJwt.js';
import { requireRole } from '../middlewares/requireRole.js';
import { validate } from '../middlewares/validate.js';
import { tarifaPartidoService } from '../services/tarifaPartido.service.js';
import { auditService } from '../services/audit.service.js';
import { ponerTarifaPartidoSchema, idTarifaPartidoSchema } from '../validators/tarifaPartido.schema.js';

export const tarifaPartidoRoutes = Router();
// Los precios son del administrador.
tarifaPartidoRoutes.use(authJwt, requireRole('ADMIN'));
const v = (req: any) => req.valid;

tarifaPartidoRoutes.get('/', async (_req, res, next) => { try { res.json(await tarifaPartidoService.listar()); } catch (e) { next(e); } });
tarifaPartidoRoutes.put('/', validate(ponerTarifaPartidoSchema), async (req, res, next) => {
  try {
    const b = v(req).body;
    const t = await tarifaPartidoService.poner(b);
    await auditService.log(req, { accion: 'EDITAR', entidad: 'TarifaPartido', entidadId: t.id, descripcion: `Precio por partido ${b.motivo === 'TORNEO' ? 'de torneo' : 'de cancha abierta'} (${b.tipo}${b.jugadores ? ' ' + b.jugadores : ''}): $${t.monto}` });
    res.json(t);
  } catch (e) { next(e); }
});
tarifaPartidoRoutes.delete('/:id', validate(idTarifaPartidoSchema), async (req, res, next) => {
  try {
    const id = v(req).params.id;
    await tarifaPartidoService.eliminar(id);
    await auditService.log(req, { accion: 'ELIMINAR', entidad: 'TarifaPartido', entidadId: id, descripcion: 'Eliminó un precio por partido' });
    res.status(204).end();
  } catch (e) { next(e); }
});
