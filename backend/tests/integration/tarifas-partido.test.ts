import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';

/**
 * Lista de precios por partido de torneos, ligas y cancha abierta: un precio por (motivo, deporte, tamaño de
 * cancha). jugadores = 0 es "todos los tamaños". Solo el administrador la ve y la edita.
 */
let app: any; let token: string; let tokenRecep: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  const r = await getPrisma().adminUser.create({ data: { email: 'r@b.com', nombre: 'Recep', passwordHash: 'x', rol: 'RECEPCIONISTA' } });
  tokenRecep = signAdminToken({ adminId: r.id, email: r.email, rol: 'RECEPCIONISTA' });
});
const auth = (r: supertest.Test, t = token) => r.set('authorization', `Bearer ${t}`);
const poner = (o: Record<string, unknown> = {}) => auth(supertest(app).put('/tarifas-partido')).send({ motivo: 'TORNEO', tipo: 'futbol', jugadores: 0, monto: 35000, ...o });

describe('tarifas por partido', () => {
  it('es solo del administrador', async () => {
    expect((await auth(supertest(app).get('/tarifas-partido'), tokenRecep)).status).toBe(403);
    expect((await auth(supertest(app).put('/tarifas-partido'), tokenRecep).send({ motivo: 'TORNEO', tipo: 'futbol', jugadores: 0, monto: 1 })).status).toBe(403);
    expect((await supertest(app).get('/tarifas-partido')).status).toBe(401);
  });

  it('carga un precio y lo lista', async () => {
    const r = await poner();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ motivo: 'TORNEO', tipo: 'futbol', jugadores: 0, monto: 35000 });
    const l = await auth(supertest(app).get('/tarifas-partido'));
    expect(l.body).toHaveLength(1);
    expect(l.body[0]).toMatchObject({ motivo: 'TORNEO', tipo: 'futbol', jugadores: 0, monto: 35000 });
  });

  it('poner de nuevo el mismo precio (motivo, deporte, tamaño) lo corrige, no lo duplica', async () => {
    await poner({ monto: 35000 });
    await poner({ monto: 40000 });
    const l = (await auth(supertest(app).get('/tarifas-partido'))).body;
    expect(l).toHaveLength(1);
    expect(l[0].monto).toBe(40000);
  });

  it('un mismo deporte puede tener un precio por tamaño de cancha (la de 9 vale otro)', async () => {
    await poner({ jugadores: 0, monto: 35000 });
    await poner({ jugadores: 9, monto: 50000 });
    await poner({ motivo: 'CANCHA_ABIERTA', tipo: 'padel', jugadores: 0, monto: 35000 });
    const l = (await auth(supertest(app).get('/tarifas-partido'))).body;
    expect(l).toHaveLength(3);
  });

  it('solo hay precio para torneo/liga y cancha abierta', async () => {
    for (const motivo of ['ENTRENAMIENTO', 'MANTENIMIENTO', 'OTRO', 'XX']) expect((await poner({ motivo })).status).toBe(400);
  });

  it('rechaza montos inválidos y tamaños raros', async () => {
    expect((await poner({ monto: 0 })).status).toBe(400);
    expect((await poner({ monto: -5 })).status).toBe(400);
    expect((await poner({ monto: 100000000 })).status).toBe(400);
    expect((await poner({ jugadores: -1 })).status).toBe(400);
    expect((await poner({ tipo: '' })).status).toBe(400);
  });

  it('se puede borrar un precio', async () => {
    const id = (await poner()).body.id;
    expect((await auth(supertest(app).delete(`/tarifas-partido/${id}`))).status).toBe(204);
    expect((await auth(supertest(app).get('/tarifas-partido'))).body).toEqual([]);
    expect((await auth(supertest(app).delete(`/tarifas-partido/${id}`))).status).toBe(404);
  });
});
