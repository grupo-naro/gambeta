import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';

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
const crear = (b: Record<string, unknown>) => auth(supertest(app).post('/gastos')).send(b);

describe('gastos', () => {
  it('un gasto en pesos vale su monto', async () => {
    const r = await crear({ fecha: '2030-05-08', concepto: 'Luz', moneda: 'ARS', monto: 45000 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ moneda: 'ARS', monto: 45000, cotizacion: null, montoPesos: 45000 });
  });

  it('un gasto en dólares se pasa a pesos con la cotización de compra', async () => {
    const r = await crear({ fecha: '2030-05-08', concepto: 'Redes de pádel', moneda: 'USD', monto: 100, cotizacion: 1250 });
    expect(r.body).toMatchObject({ moneda: 'USD', monto: 100, cotizacion: 1250, montoPesos: 125000 });
  });

  it('en dólares la cotización es obligatoria y en pesos no va', async () => {
    expect((await crear({ fecha: '2030-05-08', concepto: 'X', moneda: 'USD', monto: 10 })).status).toBe(400);
    expect((await crear({ fecha: '2030-05-08', concepto: 'X', moneda: 'ARS', monto: 10, cotizacion: 1200 })).status).toBe(400);
  });

  it('rechaza monto 0, concepto vacío y fechas que no existen', async () => {
    expect((await crear({ fecha: '2030-05-08', concepto: 'X', moneda: 'ARS', monto: 0 })).status).toBe(400);
    expect((await crear({ fecha: '2030-05-08', concepto: ' ', moneda: 'ARS', monto: 5 })).status).toBe(400);
    expect((await crear({ fecha: '2030-02-31', concepto: 'X', moneda: 'ARS', monto: 5 })).status).toBe(400);
  });

  it('lista el mes con total, por moneda y por semana', async () => {
    await crear({ fecha: '2030-05-06', concepto: 'Luz', moneda: 'ARS', monto: 10000 });
    await crear({ fecha: '2030-05-14', concepto: 'Redes', moneda: 'USD', monto: 20, cotizacion: 1200 });
    await crear({ fecha: '2030-06-02', concepto: 'Otro mes', moneda: 'ARS', monto: 999 });
    const r = await auth(supertest(app).get('/gastos?mes=2030-05'));
    expect(r.body.gastos.map((g: any) => g.concepto)).toEqual(['Redes', 'Luz']);
    expect(r.body.resumen).toMatchObject({ total: 34000, pesos: 10000, dolares: 20 });
    expect(r.body.resumen.semanas).toEqual([
      { desde: '2030-05-06', hasta: '2030-05-12', total: 10000 },
      { desde: '2030-05-13', hasta: '2030-05-19', total: 24000 },
    ]);
    expect(r.body.ultimaCotizacion).toBe(1200);
  });

  it('los límites del mes entran (día 1 y último)', async () => {
    await crear({ fecha: '2030-05-01', concepto: 'Primero', moneda: 'ARS', monto: 1 });
    await crear({ fecha: '2030-05-31', concepto: 'Último', moneda: 'ARS', monto: 2 });
    const r = await auth(supertest(app).get('/gastos?mes=2030-05'));
    expect(r.body.resumen.total).toBe(3);
  });

  it('suma los 12 meses del año', async () => {
    await crear({ fecha: '2030-01-10', concepto: 'A', moneda: 'ARS', monto: 100 });
    await crear({ fecha: '2030-12-31', concepto: 'B', moneda: 'USD', monto: 2, cotizacion: 1000 });
    await crear({ fecha: '2031-01-01', concepto: 'otro año', moneda: 'ARS', monto: 5 });
    const r = await auth(supertest(app).get('/gastos/por-mes?anio=2030'));
    expect(r.body.meses).toHaveLength(12);
    expect(r.body.meses[0]).toEqual({ mes: '2030-01', total: 100 });
    expect(r.body.meses[11]).toEqual({ mes: '2030-12', total: 2000 });
    expect(r.body.total).toBe(2100);
  });

  it('editar recalcula los pesos; pasar a pesos descarta la cotización', async () => {
    const g = (await crear({ fecha: '2030-05-08', concepto: 'Redes', moneda: 'USD', monto: 100, cotizacion: 1000 })).body;
    const a = await auth(supertest(app).patch(`/gastos/${g.id}`)).send({ cotizacion: 1100 });
    expect(a.body.montoPesos).toBe(110000);
    const b = await auth(supertest(app).patch(`/gastos/${g.id}`)).send({ moneda: 'ARS', monto: 5000 });
    expect(b.body).toMatchObject({ moneda: 'ARS', cotizacion: null, montoPesos: 5000 });
  });

  it('pasar a dólares sin cotización se rechaza', async () => {
    const g = (await crear({ fecha: '2030-05-08', concepto: 'Luz', moneda: 'ARS', monto: 100 })).body;
    const r = await auth(supertest(app).patch(`/gastos/${g.id}`)).send({ moneda: 'USD' });
    expect(r.status).toBe(422);
  });

  it('se elimina', async () => {
    const g = (await crear({ fecha: '2030-05-08', concepto: 'Luz', moneda: 'ARS', monto: 100 })).body;
    expect((await auth(supertest(app).delete(`/gastos/${g.id}`))).status).toBe(200);
    expect(await getPrisma().gasto.count()).toBe(0);
    expect((await auth(supertest(app).delete(`/gastos/${g.id}`))).status).toBe(404);
  });

  it('solo el administrador: recepción y sin sesión quedan afuera', async () => {
    expect((await auth(supertest(app).get('/gastos?mes=2030-05'), tokenRecep)).status).toBe(403);
    expect((await supertest(app).get('/gastos?mes=2030-05')).status).toBe(401);
  });
});
