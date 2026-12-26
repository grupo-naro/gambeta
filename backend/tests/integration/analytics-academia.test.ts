import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { hoyEnTz } from '../../src/utils/tz.js';

let app: any; let token: string; let recepToken: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  const r = await getPrisma().adminUser.create({ data: { email: 'r@b.com', nombre: 'Recep', passwordHash: 'x', rol: 'RECEPCIONISTA' } });
  recepToken = signAdminToken({ adminId: r.id, email: r.email, rol: 'RECEPCIONISTA' });
});

const TZ = 'America/Argentina/Buenos_Aires';
const auth = (r: supertest.Test, t = token) => r.set('authorization', `Bearer ${t}`);
const crearCancha = (nombre = 'Fútbol 1') => getPrisma().cancha.create({ data: { nombre, tipo: 'futbol', precioHora: 30000 } });
const hoy = () => hoyEnTz(TZ);
/** 'YYYY-MM' del mes que está `atras` meses antes del actual. */
function mesAtras(atras: number): string {
  const [y, m] = hoy().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 - atras, 1)).toISOString().slice(0, 7);
}
const get = (q = `desde=${hoy()}&hasta=${hoy()}`, t = token) => auth(supertest(app).get(`/analytics/academia?${q}`), t);

/** Entrenamiento recurrente de los viernes que arrancó hace 2 meses, con $50.000 por mes. */
function altaEntrenamiento(canchaId: string, extra: Record<string, unknown> = {}) {
  return auth(supertest(app).post('/bloqueos')).send({
    canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 5, horaInicio: '19:00', horaFin: '20:00',
    nota: 'Academia fútbol', vigenciaDesde: mesAtras(2) + '-01', valor: 50000, ...extra,
  });
}
const cobrar = (id: string, mes: string, monto: number, medio: 'EFECTIVO' | 'TRANSFERENCIA' = 'EFECTIVO') =>
  auth(supertest(app).post(`/bloqueos/${id}/cobros`)).send({ mes, monto, medio });

describe('analytics de la academia', () => {
  it('sin entrenamientos devuelve ceros', async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.body.total).toEqual({ cobrado: 0, porMedio: { EFECTIVO: 0, TRANSFERENCIA: 0 }, debe: 0, entrenamientos: 0, porSector: [] });
    expect(res.body.entrenamientos).toEqual([]);
  });

  it('cobrado del período por medio de pago, y lo que se debe', async () => {
    const c = await crearCancha();
    const b = await altaEntrenamiento(c.id);
    await cobrar(b.body.id, mesAtras(2), 50000, 'TRANSFERENCIA'); // mes pago completo
    await cobrar(b.body.id, mesAtras(1), 20000, 'EFECTIVO'); // parcial: debe 30.000
    // el mes actual no se pagó: debe 50.000
    const res = await get();
    expect(res.body.total).toEqual({ cobrado: 70000, porMedio: { EFECTIVO: 20000, TRANSFERENCIA: 50000 }, debe: 80000, entrenamientos: 1, porSector: [{ sector: null, cobrado: 70000, debe: 80000, entrenamientos: 1 }] });
    expect(res.body.entrenamientos[0]).toMatchObject({
      id: b.body.id, nombre: 'Academia fútbol', cancha: 'Fútbol 1', diaSemana: 5, horaInicio: '19:00', horaFin: '20:00',
      valor: 50000, cobrado: 70000, debe: 80000, mesesConDeuda: 2,
    });
  });

  it('el cobrado respeta el período (por la fecha en que se cobró)', async () => {
    const c = await crearCancha();
    const b = await altaEntrenamiento(c.id);
    await cobrar(b.body.id, mesAtras(1), 50000);
    const res = await get('desde=2030-01-01&hasta=2030-01-31');
    expect(res.body.total.cobrado).toBe(0);
    // la deuda no depende del período elegido: es lo que se debe hoy
    expect(res.body.total.debe).toBe(100000); // mes -2 y mes actual sin pagar
  });

  it('un mes futuro todavía no es deuda: un entrenamiento que arranca más adelante no debe nada', async () => {
    const c = await crearCancha();
    await altaEntrenamiento(c.id, { vigenciaDesde: '2999-01-01' });
    const res = await get();
    expect(res.body.total.debe).toBe(0);
    expect(res.body.entrenamientos[0]).toMatchObject({ debe: 0, mesesConDeuda: 0 });
  });

  it('un entrenamiento que ya terminó solo debe los meses de su período', async () => {
    const c = await crearCancha();
    // período de hace 3 meses a hace 2 meses: 2 meses, ninguno pago
    await altaEntrenamiento(c.id, { vigenciaDesde: mesAtras(3) + '-01', vigenciaHasta: mesAtras(2) + '-20' });
    const res = await get();
    expect(res.body.entrenamientos[0]).toMatchObject({ debe: 100000, mesesConDeuda: 2 });
  });

  it('sin fecha de inicio cuenta desde el mes en que se creó', async () => {
    const c = await crearCancha();
    await altaEntrenamiento(c.id, { vigenciaDesde: undefined });
    const res = await get();
    expect(res.body.entrenamientos[0]).toMatchObject({ debe: 50000, mesesConDeuda: 1 }); // solo el mes actual
  });

  it('solo cuentan los entrenamientos recurrentes con valor', async () => {
    const c = await crearCancha();
    await altaEntrenamiento(c.id, { valor: undefined }); // sin valor
    await auth(supertest(app).post('/bloqueos')).send({ canchaId: c.id, motivo: 'MANTENIMIENTO', recurrente: true, diaSemana: 2, horaInicio: '10:00', horaFin: '11:00' });
    await auth(supertest(app).post('/bloqueos')).send({ canchaId: c.id, motivo: 'OTRO', recurrente: false, fecha: '2030-05-10', horaInicio: '15:00', horaFin: '18:00', valor: 20000, montoPagado: 20000, medioPago: 'EFECTIVO' });
    const res = await get();
    expect(res.body.total).toEqual({ cobrado: 0, porMedio: { EFECTIVO: 0, TRANSFERENCIA: 0 }, debe: 0, entrenamientos: 0, porSector: [] });
  });

  it('lo cobrado de un entrenamiento eliminado sigue sumando al total', async () => {
    const c = await crearCancha();
    const b = await altaEntrenamiento(c.id);
    await cobrar(b.body.id, mesAtras(1), 50000);
    await auth(supertest(app).delete(`/bloqueos/${b.body.id}`));
    const res = await get();
    expect(res.body.total.cobrado).toBe(50000);
    expect(res.body.entrenamientos).toEqual([]);
  });

  it('varios entrenamientos, cada uno con lo suyo', async () => {
    const c1 = await crearCancha('Fútbol 1');
    const c2 = await crearCancha('Pádel 1');
    const a = await altaEntrenamiento(c1.id, { nota: 'Escuelita' });
    const b = await altaEntrenamiento(c2.id, { nota: 'Clases pádel', diaSemana: 3, valor: 30000 });
    await cobrar(a.body.id, mesAtras(0), 50000);
    await cobrar(b.body.id, mesAtras(0), 10000);
    const res = await get();
    const porNombre = Object.fromEntries(res.body.entrenamientos.map((e: any) => [e.nombre, e]));
    expect(porNombre['Escuelita']).toMatchObject({ cobrado: 50000, debe: 100000 });
    expect(porNombre['Clases pádel']).toMatchObject({ cobrado: 10000, debe: 80000 });
    expect(res.body.total.entrenamientos).toBe(2);
    expect(res.body.total.cobrado).toBe(60000);
  });

  it('solo el admin: la recepcionista y sin sesión no entran', async () => {
    expect((await get(undefined, recepToken)).status).toBe(403);
    expect((await supertest(app).get('/analytics/academia')).status).toBe(401);
  });
});

describe('analytics de la academia con montos propios por mes', () => {
  const fijar = (id: string, mes: string, monto: number) => auth(supertest(app).put(`/bloqueos/${id}/meses/${mes}`)).send({ monto });

  it('la deuda usa el monto propio del mes', async () => {
    const c = await crearCancha();
    const b = await altaEntrenamiento(c.id);
    await fijar(b.body.id, hoy().slice(0, 7), 30000);
    await cobrar(b.body.id, mesAtras(2), 50000);
    await cobrar(b.body.id, mesAtras(1), 50000);
    const res = await get();
    expect(res.body.total.debe).toBe(30000);
    expect(res.body.entrenamientos[0]).toMatchObject({ debe: 30000, mesesConDeuda: 1 });
  });

  it('un mes en 0 no suma deuda ni cuenta como mes con deuda', async () => {
    const c = await crearCancha();
    const b = await altaEntrenamiento(c.id);
    await fijar(b.body.id, hoy().slice(0, 7), 0);
    await cobrar(b.body.id, mesAtras(2), 50000);
    await cobrar(b.body.id, mesAtras(1), 50000);
    expect((await get()).body.entrenamientos[0]).toMatchObject({ debe: 0, mesesConDeuda: 0 });
  });

  it('un mes pago por completo con monto propio no debe', async () => {
    const c = await crearCancha();
    const b = await altaEntrenamiento(c.id);
    await fijar(b.body.id, mesAtras(2), 20000);
    await cobrar(b.body.id, mesAtras(2), 20000);
    await cobrar(b.body.id, mesAtras(1), 50000);
    await cobrar(b.body.id, hoy().slice(0, 7), 50000);
    expect((await get()).body.total.debe).toBe(0);
  });
});

describe('academia por sector y clase por clase', () => {
  /** El viernes más reciente que ya pasó (hace al menos 7 días), con el anterior: dos clases ya dadas. */
  function viernesPasados(): [string, string] {
    let f = hoy();
    for (let i = 0; i < 7; i++) { f = new Date(Date.parse(f + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10); if (new Date(f + 'T00:00:00Z').getUTCDay() === 5) break; }
    const antes = new Date(Date.parse(f + 'T00:00:00Z') - 7 * 86400000).toISOString().slice(0, 10);
    return [f, antes];
  }
  const semana = (id: string, fecha: string, monto: number) => auth(supertest(app).put(`/bloqueos/${id}/semanas/${fecha}`)).send({ monto });
  const pagoSemana = (id: string, fecha: string, monto: number) => auth(supertest(app).post(`/bloqueos/${id}/cobros`)).send({ fecha, monto, medio: 'EFECTIVO' });

  it('lista la clase por clase con su sector, lo cobrado y las clases que se deben', async () => {
    const c = await crearCancha();
    const b = (await altaEntrenamiento(c.id, { valor: undefined, sectorAcademia: 'PADEL', nota: 'Pádel Juan' })).body;
    const [a, antes] = viernesPasados();
    expect((await semana(b.id, a, 8000)).status).toBe(200);
    expect((await semana(b.id, antes, 8000)).status).toBe(200);
    expect((await pagoSemana(b.id, a, 8000)).status).toBe(201);

    const r = (await get()).body;
    const e = r.entrenamientos.find((x: any) => x.id === b.id);
    expect(e).toMatchObject({ porClase: true, sector: 'PADEL', valor: null, cobrado: 8000, debe: 8000, clasesConDeuda: 1, mesesConDeuda: 0 });
    expect(r.total.cobrado).toBe(8000);
    expect(r.total.debe).toBe(8000);
  });

  it('separa lo cobrado y lo que se debe por sector, con "sin sector" para las clases sin sector', async () => {
    const c = await crearCancha();
    const mensual = (await altaEntrenamiento(c.id, { sectorAcademia: 'FUTBOL_FEMENINO', nota: 'Femenino', diaSemana: 2 })).body;
    await cobrar(mensual.id, mesAtras(0), 20000);
    const libre = (await altaEntrenamiento(c.id, { nota: 'Sin sector', diaSemana: 3, horaInicio: '17:00', horaFin: '18:00' })).body;
    await cobrar(libre.id, mesAtras(0), 5000);
    const clase = (await altaEntrenamiento(c.id, { valor: undefined, sectorAcademia: 'PADEL', nota: 'Pádel', diaSemana: 5, horaInicio: '21:00', horaFin: '22:00' })).body;
    const [a] = viernesPasados();
    await semana(clase.id, a, 6000); await pagoSemana(clase.id, a, 6000);

    const { porSector } = (await get()).body.total;
    const de = (s: string | null) => porSector.find((x: any) => x.sector === s);
    expect(de('FUTBOL_FEMENINO')).toMatchObject({ cobrado: 20000, entrenamientos: 1 });
    expect(de('PADEL')).toMatchObject({ cobrado: 6000, debe: 0, entrenamientos: 1 });
    expect(de(null)).toMatchObject({ cobrado: 5000, entrenamientos: 1 });
    expect(de('FUTBOL_FEMENINO').debe).toBeGreaterThan(0); // los meses anteriores sin pagar
  });
});
