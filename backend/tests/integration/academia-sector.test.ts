import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { bloqueoService } from '../../src/services/bloqueo.service.js';

let app: any; let token: string; let adminId: string; let canchaId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  adminId = a.id; token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await p.cancha.create({ data: { nombre: 'Cancha 1', tipo: 'padel', precioHora: 30000 } })).id;
});

const clase = (extra: Record<string, unknown> = {}) => ({
  canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 3, horaInicio: '18:00', horaFin: '19:00',
  nota: 'Alumno Pádel', vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-31', ...extra,
});

describe('sector de una clase de academia', () => {
  it('se crea con sector y la lista lo informa', async () => {
    const r = await auth(supertest(app).post('/bloqueos')).send(clase({ sectorAcademia: 'FUTBOL_FEMENINO', valor: 40000 }));
    expect(r.status).toBe(201);
    const lista = await bloqueoService.list();
    expect(lista[0].sectorAcademia).toBe('FUTBOL_FEMENINO');
  });

  it('solo aplica a entrenamientos recurrentes', async () => {
    const r = await auth(supertest(app).post('/bloqueos')).send(clase({ motivo: 'TORNEO', sectorAcademia: 'PADEL' }));
    expect(r.status).toBe(400);
    const p = await auth(supertest(app).post('/bloqueos')).send({ canchaId, motivo: 'ENTRENAMIENTO', recurrente: false, fecha: '2030-05-08', horaInicio: '18:00', horaFin: '19:00', sectorAcademia: 'PADEL' });
    expect(p.status).toBe(400);
  });

  it('se puede cambiar y quitar al editar', async () => {
    const b = await bloqueoService.crear({ ...clase({ valor: 40000 }), sectorAcademia: 'FUTBOL_MASCULINO' } as any, adminId);
    await bloqueoService.editar(b.id, { sectorAcademia: 'PADEL' });
    expect((await getPrisma().bloqueo.findUniqueOrThrow({ where: { id: b.id } })).sectorAcademia).toBe('PADEL');
    await bloqueoService.editar(b.id, { sectorAcademia: null });
    expect((await getPrisma().bloqueo.findUniqueOrThrow({ where: { id: b.id } })).sectorAcademia).toBeNull();
  });

  it('un sector en un bloqueo que no es entrenamiento se rechaza al editar y se limpia al cambiar de motivo', async () => {
    const t = await bloqueoService.crear({ ...clase({ motivo: 'TORNEO' }) } as any, adminId);
    await expect(bloqueoService.editar(t.id, { sectorAcademia: 'PADEL' })).rejects.toThrow(/solo aplica/);
    const b = await bloqueoService.crear({ ...clase({ horaInicio: '20:00', horaFin: '21:00' }), sectorAcademia: 'PADEL' } as any, adminId);
    await bloqueoService.editar(b.id, { motivo: 'TORNEO' });
    expect((await getPrisma().bloqueo.findUniqueOrThrow({ where: { id: b.id } })).sectorAcademia).toBeNull();
  });
});

describe('clase de pádel que se cobra clase por clase', () => {
  it('sin valor mensual, cada fecha tiene su monto y su pago', async () => {
    const b = await bloqueoService.crear({ ...clase(), sectorAcademia: 'PADEL' } as any, adminId);
    const s = (await bloqueoService.semanas(b.id, { desde: '2030-05-01', hasta: '2030-05-31' })).semanas;
    expect(s.map((x) => x.fecha)).toEqual(['2030-05-01', '2030-05-08', '2030-05-15', '2030-05-22', '2030-05-29']);
    await bloqueoService.fijarMontoSemana(b.id, '2030-05-08', 8000);
    const r = await bloqueoService.registrarCobro(b.id, { monto: 8000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    expect(r).toMatchObject({ pagado: 8000, saldo: 0 });
    await expect(bloqueoService.meses(b.id, { desde: '2030-05', hasta: '2030-05' })).resolves.toBeTruthy();
  });

  it('el pago de una clase por clase cuenta como academia: en la caja y en el dashboard', async () => {
    const b = await bloqueoService.crear({ ...clase(), sectorAcademia: 'PADEL' } as any, adminId);
    await bloqueoService.fijarMontoSemana(b.id, '2030-05-08', 8000);
    await bloqueoService.registrarCobro(b.id, { monto: 8000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    expect((await getPrisma().cobro.findFirstOrThrow({ where: { bloqueoId: b.id } })).origen).toBe('ACADEMIA');
    const { analyticsService } = await import('../../src/services/analytics.service.js');
    const r = await analyticsService.academia(new Date(Date.now() - 86400000), new Date(Date.now() + 86400000));
    expect(r.total.cobrado).toBe(8000);
  });
});
