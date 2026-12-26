import { Router } from 'express';
import { authJwt } from '../middlewares/authJwt.js';
import { requireRole } from '../middlewares/requireRole.js';
import { notificacionPanelService } from '../services/notificacionPanel.service.js';

export const notificacionRoutes = Router();
// Las notificaciones hablan de plata y stock del complejo: solo el administrador.
notificacionRoutes.use(authJwt, requireRole('ADMIN'));
notificacionRoutes.get('/', async (_req, res, next) => { try { res.json(await notificacionPanelService.listar()); } catch (e) { next(e); } });
