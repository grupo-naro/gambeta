import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';

/**
 * Caja y Analíticas (pestaña Canchas) tienen que dar el mismo número: lo COBRADO, por la fecha en que se
 * cobró. Además la analítica informa lo que falta cobrar de los turnos ya jugados.
 */
let app: any; let token: string; let canchaId: string; let clienteId: string;
const auth = () => ({ authorization: `Bearer ${token}` });

beforeAll(async () => {
  await setupTestDb();
  const { buildApp } = await import('../../src/app.js');
  app = buildApp();
  token = signAdminToken({ adminId: 'x', email: 'a@b.com', rol: 'ADMIN' });
});
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  canchaId = (await getPrisma().cancha.create({ data: { nombre: 'C', tipo: 'f5', precioHora: 1000 } })).id;
  clienteId = (await getPrisma().cliente.create({ data: { nombre: 'J', whatsapp: '+1' } })).id;
});

const reserva = (estado: 'CONFIRMADA' | 'COMPLETADA' | 'CANCELADA', monto: number, inicioIso: string) =>
  getPrisma().reserva.create({ data: {
    canchaId, clienteId, estado, esContacto: true, monto,
    fechaInicio: new Date(inicioIso), fechaFin: new Date(new Date(inicioIso).getTime() + 3600000),
  } });
const cobro = (data: Record<string, unknown>) => getPrisma().cobro.create({ data: { medio: 'EFECTIVO', ...data } as any });

describe('analytics: ingresos = lo cobrado, igual que la caja', () => {
  it('suma los cobros del período: turnos, abonos, eventos, sponsors... el mismo total que la caja', async () => {
    const r = await reserva('COMPLETADA', 1000, '2026-06-12T22:00:00.000Z');
    await cobro({ reservaId: r.id, monto: 1000, creadoEn: new Date('2026-06-12T22:30:00.000Z') });
    await cobro({ origen: 'EVENTO', monto: 5000, creadoEn: new Date('2026-06-13T15:00:00.000Z') });
    await cobro({ origen: 'ABONO', monto: 2000, creadoEn: new Date('2026-06-14T15:00:00.000Z') });
    await cobro({ origen: 'SPONSOR', monto: 700, creadoEn: new Date('2026-06-14T16:00:00.000Z') });
    const q = 'desde=2026-06-10&hasta=2026-06-15';
    const caja = await supertest(app).get(`/caja?${q}`).set(auth());
    const ing = await supertest(app).get(`/analytics/ingresos?${q}`).set(auth());
    expect(ing.status).toBe(200);
    expect(Number(ing.body.total)).toBe(8700);
    expect(Number(ing.body.total)).toBe(caja.body.total);
  });

  it('cuenta el cobro por el día en que se cobró, no por el día del turno', async () => {
    // El turno es del 12/6 pero la seña se cobró el 1/6: en junio-12 no suma, en la primera semana sí.
    const r = await reserva('CONFIRMADA', 1000, '2026-06-12T22:00:00.000Z');
    await cobro({ reservaId: r.id, monto: 400, creadoEn: new Date('2026-06-01T15:00:00.000Z') });
    const delTurno = await supertest(app).get('/analytics/ingresos?desde=2026-06-10&hasta=2026-06-15').set(auth());
    expect(Number(delTurno.body.total)).toBe(0);
    const delCobro = await supertest(app).get('/analytics/ingresos?desde=2026-06-01&hasta=2026-06-02').set(auth());
    expect(Number(delCobro.body.total)).toBe(400);
  });

  it('ingresos-por-dia agrupa lo cobrado por día (hora argentina)', async () => {
    await cobro({ origen: 'EVENTO', monto: 300, creadoEn: new Date('2026-06-12T15:00:00.000Z') });
    // 02:00 UTC del 14 = 23:00 del 13 en Argentina
    await cobro({ origen: 'EVENTO', monto: 200, creadoEn: new Date('2026-06-14T02:00:00.000Z') });
    const r = await supertest(app).get('/analytics/ingresos-por-dia?desde=2026-06-10&hasta=2026-06-15').set(auth());
    const porDia = Object.fromEntries((r.body as any[]).map((d) => [d.fecha, Number(d.total)]));
    expect(porDia).toEqual({ '2026-06-12': 300, '2026-06-13': 200 });
  });
});

describe('analytics: por cobrar', () => {
  const q = 'desde=2026-06-10&hasta=2026-06-15';

  it('es lo que falta cobrar de los turnos ya jugados del período', async () => {
    const parcial = await reserva('COMPLETADA', 1000, '2026-06-12T22:00:00.000Z');
    await cobro({ reservaId: parcial.id, monto: 400, creadoEn: new Date('2026-06-12T22:30:00.000Z') });
    await reserva('COMPLETADA', 800, '2026-06-13T22:00:00.000Z'); // sin ningún cobro
    const pago = await reserva('COMPLETADA', 500, '2026-06-14T22:00:00.000Z');
    await cobro({ reservaId: pago.id, monto: 500, creadoEn: new Date('2026-06-14T22:30:00.000Z') });
    const r = await supertest(app).get(`/analytics/ingresos?${q}`).set(auth());
    expect(Number(r.body.porCobrar)).toBe(600 + 800);
  });

  it('no cuenta canceladas, turnos fuera del período ni turnos que todavía no se jugaron', async () => {
    await reserva('CANCELADA', 1000, '2026-06-12T22:00:00.000Z');
    await reserva('COMPLETADA', 1000, '2026-05-01T22:00:00.000Z'); // fuera del rango
    const futuro = new Date(Date.now() + 7 * 86400000).toISOString();
    await reserva('CONFIRMADA', 1000, futuro);
    const r = await supertest(app).get(`/analytics/ingresos?${q}`).set(auth());
    expect(Number(r.body.porCobrar)).toBe(0);
    const f = futuro.slice(0, 10);
    const enFuturo = await supertest(app).get(`/analytics/ingresos?desde=${f}&hasta=${f}`).set(auth());
    expect(Number(enFuturo.body.porCobrar)).toBe(0);
  });

  it('sobrecobro: un turno cobrado de más no resta del por cobrar de otros', async () => {
    const de_mas = await reserva('COMPLETADA', 500, '2026-06-12T22:00:00.000Z');
    await cobro({ reservaId: de_mas.id, monto: 700, creadoEn: new Date('2026-06-12T22:30:00.000Z') });
    await reserva('COMPLETADA', 300, '2026-06-13T22:00:00.000Z');
    const r = await supertest(app).get(`/analytics/ingresos?${q}`).set(auth());
    expect(Number(r.body.porCobrar)).toBe(300);
  });
});
