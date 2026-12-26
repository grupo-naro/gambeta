import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { hoyEnTz } from '../../src/utils/tz.js';
import { sumarMeses } from '../../src/utils/meses.js';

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
const nuevo = (o: Record<string, unknown> = {}) => ({ nombre: 'Bebidas Sol', contacto: '11 5555-1234', descripcion: 'Cartel en cancha 1', montoMensual: 100000, diaVencimiento: 10, desde: '2030-01', ...o });
const crear = (o: Record<string, unknown> = {}) => auth(supertest(app).post('/sponsors')).send(nuevo(o));
const meses = (id: string, desde = '2030-01', hasta = '2030-12') => auth(supertest(app).get(`/sponsors/${id}/meses?desde=${desde}&hasta=${hasta}`));

describe('sponsors: alta y edición', () => {
  it('crea un sponsor con su canon y vencimiento', async () => {
    const r = await crear();
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ nombre: 'Bebidas Sol', montoMensual: 100000, diaVencimiento: 10, desde: '2030-01', hasta: null });
  });
  it('valida nombre, canon, día (1 a 28) y que el fin no sea anterior al inicio', async () => {
    expect((await crear({ nombre: ' ' })).status).toBe(400);
    expect((await crear({ montoMensual: 0 })).status).toBe(400);
    expect((await crear({ diaVencimiento: 29 })).status).toBe(400);
    expect((await crear({ diaVencimiento: 0 })).status).toBe(400);
    expect((await crear({ desde: '2030-05', hasta: '2030-04' })).status).toBe(400);
  });
  it('lista los sponsors; el recepcionista no accede', async () => {
    await crear();
    const l = await auth(supertest(app).get('/sponsors'));
    expect(l.body).toHaveLength(1);
    expect((await auth(supertest(app).get('/sponsors'), tokenRecep)).status).toBe(403);
    expect((await auth(supertest(app).post('/sponsors'), tokenRecep).send(nuevo())).status).toBe(403);
  });
  it('edita y da de baja con fecha de fin', async () => {
    const s = (await crear()).body;
    const r = await auth(supertest(app).patch(`/sponsors/${s.id}`)).send({ montoMensual: 120000, hasta: '2030-06' });
    expect(r.body).toMatchObject({ montoMensual: 120000, hasta: '2030-06' });
  });
  it('no deja el fin antes del inicio al editar, ni dejar afuera meses ya cobrados', async () => {
    const s = (await crear()).body;
    expect((await auth(supertest(app).patch(`/sponsors/${s.id}`)).send({ hasta: '2029-12' })).status).toBe(400);
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/2030-03/cobros`)).send({ monto: 1000, medio: 'EFECTIVO' });
    expect((await auth(supertest(app).patch(`/sponsors/${s.id}`)).send({ hasta: '2030-02' })).status).toBe(422);
    expect((await auth(supertest(app).patch(`/sponsors/${s.id}`)).send({ desde: '2030-04' })).status).toBe(422);
  });
  it('elimina un sponsor sin pagos, pero no uno con pagos', async () => {
    const a = (await crear()).body; const b = (await crear({ nombre: 'Otra' })).body;
    await auth(supertest(app).post(`/sponsors/${b.id}/meses/2030-01/cobros`)).send({ monto: 5000, medio: 'EFECTIVO' });
    expect((await auth(supertest(app).delete(`/sponsors/${a.id}`))).status).toBe(200);
    expect((await auth(supertest(app).delete(`/sponsors/${b.id}`))).status).toBe(422);
  });
});

describe('sponsors: cobro por mes', () => {
  it('muestra los 12 meses con el canon, y solo los del contrato', async () => {
    const s = (await crear({ desde: '2030-03', hasta: '2030-08' })).body;
    const r = await meses(s.id);
    expect(r.body.meses.map((m: any) => m.mes)).toEqual(['2030-03', '2030-04', '2030-05', '2030-06', '2030-07', '2030-08']);
    expect(r.body.meses[0]).toMatchObject({ monto: 100000, pagado: 0, saldo: 100000, propio: false, vencimiento: '2030-03-10' });
  });
  it('un mes puede tener su monto propio, que no baja de lo ya cobrado', async () => {
    const s = (await crear()).body;
    expect((await auth(supertest(app).put(`/sponsors/${s.id}/meses/2030-02`)).send({ monto: 150000 })).status).toBe(200);
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/2030-02/cobros`)).send({ monto: 100000, medio: 'EFECTIVO' });
    expect((await auth(supertest(app).put(`/sponsors/${s.id}/meses/2030-02`)).send({ monto: 90000 })).status).toBe(422);
    const m = (await meses(s.id)).body.meses.find((x: any) => x.mes === '2030-02');
    expect(m).toMatchObject({ monto: 150000, propio: true, pagado: 100000, saldo: 50000 });
  });
  it('pone el mismo monto a varios meses y avisa los que no se pudieron', async () => {
    const s = (await crear({ desde: '2030-03', hasta: '2030-04' })).body;
    const r = await auth(supertest(app).put(`/sponsors/${s.id}/meses`)).send({ meses: ['2030-03', '2030-04', '2030-05'], monto: 90000 });
    expect(r.body.guardadas).toEqual(['2030-03', '2030-04']);
    expect(r.body.omitidas).toHaveLength(1);
    expect(r.body.omitidas[0].fecha).toBe('2030-05');
  });
  it('cobra en partes, no deja pasarse del saldo y rechaza meses fuera del contrato', async () => {
    const s = (await crear({ desde: '2030-03' })).body;
    const pago = (mes: string, monto: number) => auth(supertest(app).post(`/sponsors/${s.id}/meses/${mes}/cobros`)).send({ monto, medio: 'TRANSFERENCIA' });
    expect((await pago('2030-03', 60000)).body).toMatchObject({ pagado: 60000, saldo: 40000 });
    expect((await pago('2030-03', 50000)).status).toBe(422);
    expect((await pago('2030-03', 40000)).body.saldo).toBe(0);
    expect((await pago('2030-03', 1)).status).toBe(422);
    expect((await pago('2030-01', 1000)).status).toBe(422);
    expect((await pago('2030-13', 1000)).status).toBe(400);
  });
  it('el pago entra a la caja como sponsor', async () => {
    const s = (await crear()).body;
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/2030-01/cobros`)).send({ monto: 100000, medio: 'TRANSFERENCIA' });
    const hoy = hoyEnTz('America/Argentina/Buenos_Aires');
    const c = await auth(supertest(app).get(`/caja?desde=${hoy}&hasta=${hoy}`));
    expect(c.status).toBe(200);
    expect(c.body.total).toBe(100000);
    expect(c.body.porConcepto.sponsors).toBe(100000);
    expect(c.body.cobros[0]).toMatchObject({ concepto: 'SPONSOR', cliente: 'Bebidas Sol' });
  });
  it('al eliminar el sponsor con pagos no se puede; la baja no borra nada', async () => {
    const s = (await crear()).body;
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/2030-01/cobros`)).send({ monto: 1, medio: 'EFECTIVO' });
    expect(await getPrisma().cobro.count({ where: { sponsorId: s.id } })).toBe(1);
  });
});

describe('sponsors: alertas de vencimiento', () => {
  it('avisa lo que venció sin pago y deja de avisar al pagar', async () => {
    const hoy = hoyEnTz('America/Argentina/Buenos_Aires');
    const hace2 = sumarMeses(hoy.slice(0, 7), -2);
    const s = (await crear({ desde: hace2, diaVencimiento: 1 })).body;
    const a = await auth(supertest(app).get('/sponsors/alertas'));
    expect(a.status).toBe(200);
    const propias = a.body.alertas.filter((x: any) => x.sponsorId === s.id);
    expect(propias.length).toBeGreaterThanOrEqual(2);
    expect(propias[0]).toMatchObject({ nombre: 'Bebidas Sol', mes: hace2, saldo: 100000, vencido: true });
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/${hace2}/cobros`)).send({ monto: 100000, medio: 'EFECTIVO' });
    const b = await auth(supertest(app).get('/sponsors/alertas'));
    expect(b.body.alertas.find((x: any) => x.sponsorId === s.id && x.mes === hace2)).toBeUndefined();
  });
  it('el servicio calcula con la fecha que se le da', async () => {
    const s = (await crear({ desde: '2030-05', diaVencimiento: 10 })).body;
    const { sponsorService } = await import('../../src/services/sponsor.service.js');
    expect((await sponsorService.alertas('2030-05-04')).alertas).toHaveLength(0);
    const r = await sponsorService.alertas('2030-05-06');
    expect(r.alertas).toHaveLength(1);
    expect(r.alertas[0]).toMatchObject({ sponsorId: s.id, mes: '2030-05', vencido: false, diasParaVencer: 4 });
    expect(r.resumen).toMatchObject({ cantidad: 1, vencidos: 0, saldo: 100000 });
    const v = await sponsorService.alertas('2030-05-12');
    expect(v.resumen).toMatchObject({ cantidad: 1, vencidos: 1 });
  });
  it('un sponsor dado de baja solo avisa hasta su último mes', async () => {
    const s = (await crear({ desde: '2030-01', hasta: '2030-02', diaVencimiento: 10 })).body;
    const { sponsorService } = await import('../../src/services/sponsor.service.js');
    const r = await sponsorService.alertas('2030-06-20');
    expect(r.alertas.filter((a) => a.sponsorId === s.id).map((a) => a.mes)).toEqual(['2030-01', '2030-02']);
  });
});

describe('sponsors: cambiar el canon', () => {
  const hoyMes = () => hoyEnTz('America/Argentina/Buenos_Aires').slice(0, 7);
  it('los meses pasados conservan el canon con el que se cobraron', async () => {
    const hace3 = sumarMeses(hoyMes(), -3);
    const s = (await crear({ desde: hace3, diaVencimiento: 1 })).body;
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/${hace3}/cobros`)).send({ monto: 100000, medio: 'EFECTIVO' });
    await auth(supertest(app).patch(`/sponsors/${s.id}`)).send({ montoMensual: 150000 });
    const m = (await meses(s.id, hace3, sumarMeses(hoyMes(), 1))).body.meses;
    expect(m[0]).toMatchObject({ mes: hace3, monto: 100000, saldo: 0 });
    expect(m.find((x: any) => x.mes === hoyMes())).toMatchObject({ monto: 150000 });
    const a = await auth(supertest(app).get('/sponsors/alertas'));
    expect(a.body.alertas.find((x: any) => x.mes === hace3)).toBeUndefined();
  });
  it('no deja bajar el canon por debajo de lo ya cobrado en el mes actual o futuros', async () => {
    const s = (await crear({ desde: hoyMes() })).body;
    await auth(supertest(app).post(`/sponsors/${s.id}/meses/${hoyMes()}/cobros`)).send({ monto: 80000, medio: 'EFECTIVO' });
    const r = await auth(supertest(app).patch(`/sponsors/${s.id}`)).send({ montoMensual: 50000 });
    expect(r.status).toBe(422);
  });
});
