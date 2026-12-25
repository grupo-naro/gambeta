import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import supertest from 'supertest';
import { signAdminToken } from '../../src/services/auth.service.js';
import { hoyEnTz } from '../../src/utils/tz.js';
import { getEnv } from '../../src/config/env.js';
import { bloqueoService } from '../../src/services/bloqueo.service.js';

let adminId: string; let canchaId: string; let claseId: string;
let app: any; let token: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);

const RANGO = { desde: '2030-04', hasta: '2030-06' };
const get = async () => (await bloqueoService.meses(claseId, RANGO)).meses;
const mes = async (m: string) => (await get()).find((x) => x.mes === m)!;

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  adminId = a.id; token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await p.cancha.create({ data: { nombre: 'Cancha 1', tipo: 'futbol', precioHora: 30000 } })).id;
  // Clase de academia: entrenamiento recurrente con valor mensual, abril a junio de 2030.
  claseId = (await bloqueoService.crear({
    canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 1, horaInicio: '18:00', horaFin: '19:00',
    nota: 'Clase Nahuel', vigenciaDesde: '2030-04-01', vigenciaHasta: '2030-06-30', valor: 50000,
  }, adminId)).id;
});

describe('monto de cada mes de una clase', () => {
  it('cada mes arranca con el valor de la clase y sin monto propio', async () => {
    const meses = await get();
    expect(meses.map((m) => m.mes)).toEqual(['2030-04', '2030-05', '2030-06']);
    for (const m of meses) expect(m).toMatchObject({ monto: 50000, propio: false, pagado: 0, saldo: 50000, cobros: [] });
  });

  it('un mes con monto propio usa ese monto', async () => {
    await getPrisma().bloqueoMesMonto.create({ data: { bloqueoId: claseId, mes: new Date('2030-05-01T00:00:00.000Z'), monto: 30000 } });
    expect(await mes('2030-05')).toMatchObject({ monto: 30000, propio: true, saldo: 30000 });
    expect(await mes('2030-04')).toMatchObject({ monto: 50000, propio: false });
  });

  it('un mes en 0 no tiene saldo', async () => {
    await getPrisma().bloqueoMesMonto.create({ data: { bloqueoId: claseId, mes: new Date('2030-05-01T00:00:00.000Z'), monto: 0 } });
    expect(await mes('2030-05')).toMatchObject({ monto: 0, saldo: 0 });
  });

  it('el pago se topa con el monto del mes, no con el valor de la clase', async () => {
    await getPrisma().bloqueoMesMonto.create({ data: { bloqueoId: claseId, mes: new Date('2030-05-01T00:00:00.000Z'), monto: 30000 } });
    await expect(bloqueoService.registrarCobro(claseId, { monto: 40000, medio: 'EFECTIVO', mes: '2030-05' }, adminId)).rejects.toThrow(/faltan/);
    const r = await bloqueoService.registrarCobro(claseId, { monto: 30000, medio: 'EFECTIVO', mes: '2030-05' }, adminId);
    expect(r).toMatchObject({ pagado: 30000, saldo: 0 });
  });

  it('listarCobros del mes informa el monto propio como total', async () => {
    await getPrisma().bloqueoMesMonto.create({ data: { bloqueoId: claseId, mes: new Date('2030-05-01T00:00:00.000Z'), monto: 30000 } });
    expect(await bloqueoService.listarCobros(claseId, '2030-05')).toMatchObject({ monto: 30000, pagado: 0, saldo: 30000 });
  });

  it('los pagos del mes vienen en la lista para poder anularlos', async () => {
    await bloqueoService.registrarCobro(claseId, { monto: 10000, medio: 'TRANSFERENCIA', mes: '2030-05' }, adminId);
    const m = await mes('2030-05');
    expect(m.pagado).toBe(10000);
    expect(m.cobros).toEqual([expect.objectContaining({ monto: 10000, medio: 'TRANSFERENCIA' })]);
    expect((await mes('2030-04')).cobros).toEqual([]);
  });
});

const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);

describe('fijar el monto de un mes', () => {
  it('lo guarda y lo devuelve en meses', async () => {
    expect(await bloqueoService.fijarMontoMes(claseId, '2030-05', 30000)).toEqual({ mes: '2030-05', monto: 30000 });
    expect(await mes('2030-05')).toMatchObject({ monto: 30000, propio: true });
  });

  it('fijar de nuevo reemplaza el monto', async () => {
    await bloqueoService.fijarMontoMes(claseId, '2030-05', 30000);
    await bloqueoService.fijarMontoMes(claseId, '2030-05', 45000);
    expect((await mes('2030-05')).monto).toBe(45000);
    expect(await getPrisma().bloqueoMesMonto.count()).toBe(1);
  });

  it('rechaza un monto menor a lo ya cobrado ese mes', async () => {
    await bloqueoService.registrarCobro(claseId, { monto: 30000, medio: 'EFECTIVO', mes: '2030-05' }, adminId);
    await expect(bloqueoService.fijarMontoMes(claseId, '2030-05', 20000)).rejects.toThrow(/\$30\.000/);
    expect((await bloqueoService.fijarMontoMes(claseId, '2030-05', 30000)).monto).toBe(30000);
  });

  it('rechaza un mes fuera del período de la clase', async () => {
    await expect(bloqueoService.fijarMontoMes(claseId, '2030-09', 30000)).rejects.toThrow(/fuera del período/);
  });

  it('rechaza fijar montos por mes en una clase sin valor (cobro semanal)', async () => {
    const semanal = (await bloqueoService.crear({
      canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 2, horaInicio: '18:00', horaFin: '19:00', nota: 'Sin valor',
      vigenciaDesde: '2030-04-01', vigenciaHasta: '2030-06-30',
    }, adminId)).id;
    await expect(bloqueoService.fijarMontoMes(semanal, '2030-05', 30000)).rejects.toThrow(/por mes/);
  });

  it('un monto 0 es válido (mes sin cargo)', async () => {
    await bloqueoService.fijarMontoMes(claseId, '2030-05', 0);
    expect(await mes('2030-05')).toMatchObject({ monto: 0, saldo: 0, propio: true });
  });

  it('la ruta PUT /meses/:mes guarda, y un monto negativo da 400', async () => {
    const ok = await auth(supertest(app).put(`/bloqueos/${claseId}/meses/2030-05`)).send({ monto: 35000 });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ mes: '2030-05', monto: 35000 });
    const mal = await auth(supertest(app).put(`/bloqueos/${claseId}/meses/2030-05`)).send({ monto: -1 });
    expect(mal.status).toBe(400);
  });
});

describe('carga rápida de varios meses', () => {
  it('guarda los que puede y devuelve omitidas con el motivo', async () => {
    await bloqueoService.registrarCobro(claseId, { monto: 50000, medio: 'EFECTIVO', mes: '2030-05' }, adminId);
    const r = await bloqueoService.fijarMontoMeses(claseId, ['2030-04', '2030-05', '2030-06'], 40000);
    expect(r.guardadas).toEqual(['2030-04', '2030-06']);
    expect(r.omitidas).toEqual([{ fecha: '2030-05', motivo: expect.stringMatching(/\$50\.000/) }]);
    expect((await mes('2030-06')).monto).toBe(40000);
  });

  it('cruza de diciembre a enero', async () => {
    const id = (await bloqueoService.crear({
      canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 4, horaInicio: '10:00', horaFin: '11:00', nota: 'Fin de año',
      vigenciaDesde: '2030-11-01', vigenciaHasta: '2031-02-28', valor: 50000,
    }, adminId)).id;
    const r = await bloqueoService.fijarMontoMeses(id, ['2030-12', '2031-01'], 42000);
    expect(r.guardadas).toEqual(['2030-12', '2031-01']);
    const { meses } = await bloqueoService.meses(id, { desde: '2030-12', hasta: '2031-01' });
    expect(meses.map((m) => [m.mes, m.monto])).toEqual([['2030-12', 42000], ['2031-01', 42000]]);
  });

  it('la ruta PUT /meses valida: sin repetidos y al menos uno', async () => {
    const rep = await auth(supertest(app).put(`/bloqueos/${claseId}/meses`)).send({ meses: ['2030-05', '2030-05'], monto: 1000 });
    expect(rep.status).toBe(400);
    const vacio = await auth(supertest(app).put(`/bloqueos/${claseId}/meses`)).send({ meses: [], monto: 1000 });
    expect(vacio.status).toBe(400);
    const ok = await auth(supertest(app).put(`/bloqueos/${claseId}/meses`)).send({ meses: ['2030-04', '2030-05'], monto: 1000 });
    expect(ok.status).toBe(200);
    expect(ok.body.guardadas).toEqual(['2030-04', '2030-05']);
  });
});

// Cambiar el valor rige desde el mes actual. Fechas relativas a hoy: el mes actual es el que corta.
const sumarM = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
describe('cambiar el valor de la clase', () => {
  let act: string; let viva: string;
  beforeEach(async () => {
    act = hoyEnTz(getEnv().TZ_NEGOCIO).slice(0, 7);
    viva = (await bloqueoService.crear({
      canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 3, horaInicio: '20:00', horaFin: '21:00', nota: 'Clase viva',
      vigenciaDesde: sumarM(act, -3) + '-01', vigenciaHasta: sumarM(act, 2) + '-28', valor: 50000,
    }, adminId)).id;
  });
  const montos = async () => (await bloqueoService.meses(viva, { desde: sumarM(act, -3), hasta: sumarM(act, 2) })).meses.map((m) => [m.mes, m.monto]);

  it('al subir el valor los meses pasados conservan el valor viejo y los demás toman el nuevo', async () => {
    await bloqueoService.editar(viva, { valor: 60000 });
    expect(await montos()).toEqual([
      [sumarM(act, -3), 50000], [sumarM(act, -2), 50000], [sumarM(act, -1), 50000],
      [act, 60000], [sumarM(act, 1), 60000], [sumarM(act, 2), 60000],
    ]);
  });

  it('un mes pasado pago no vuelve a aparecer con deuda', async () => {
    const pasado = sumarM(act, -1);
    await bloqueoService.registrarCobro(viva, { monto: 50000, medio: 'EFECTIVO', mes: pasado }, adminId);
    await bloqueoService.editar(viva, { valor: 60000 });
    const m = (await bloqueoService.meses(viva, { desde: pasado, hasta: pasado })).meses[0];
    expect(m).toMatchObject({ monto: 50000, saldo: 0 });
  });

  it('no pisa un monto propio ya cargado', async () => {
    await bloqueoService.fijarMontoMes(viva, sumarM(act, -2), 20000);
    await bloqueoService.editar(viva, { valor: 60000 });
    expect((await montos()).find(([m]) => m === sumarM(act, -2))![1]).toBe(20000);
  });

  it('sin fecha Desde cuenta desde el mes de creación: no inventa meses anteriores', async () => {
    const sinDesde = (await bloqueoService.crear({
      canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 5, horaInicio: '20:00', horaFin: '21:00', nota: 'Sin desde', valor: 50000,
    }, adminId)).id;
    await bloqueoService.editar(sinDesde, { valor: 60000 });
    expect(await getPrisma().bloqueoMesMonto.count({ where: { bloqueoId: sinDesde } })).toBe(0);
  });

  it('un mes pasado con pagos anterior a la creación también conserva el valor viejo (clase sin Desde)', async () => {
    const sinDesde = (await bloqueoService.crear({
      canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 5, horaInicio: '20:00', horaFin: '21:00', nota: 'Sin desde', valor: 50000,
    }, adminId)).id;
    await getPrisma().bloqueo.update({ where: { id: sinDesde }, data: { creadoEn: new Date(sumarM(act, -1) + '-15T12:00:00.000Z') } });
    const previo = sumarM(act, -3);
    await bloqueoService.registrarCobro(sinDesde, { monto: 50000, medio: 'EFECTIVO', mes: previo }, adminId);
    await bloqueoService.editar(sinDesde, { valor: 60000 });
    const m = (await bloqueoService.meses(sinDesde, { desde: previo, hasta: previo })).meses[0];
    expect(m).toMatchObject({ monto: 50000, saldo: 0 });
  });

  it('con un período muy largo se congelan los meses recientes con pagos, no los más viejos', async () => {
    const larga = (await bloqueoService.crear({
      canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 6, horaInicio: '20:00', horaFin: '21:00', nota: 'Larga',
      vigenciaDesde: sumarM(act, -70) + '-01', valor: 50000,
    }, adminId)).id;
    const reciente = sumarM(act, -2);
    await bloqueoService.registrarCobro(larga, { monto: 50000, medio: 'EFECTIVO', mes: reciente }, adminId);
    await bloqueoService.editar(larga, { valor: 60000 });
    const m = (await bloqueoService.meses(larga, { desde: reciente, hasta: reciente })).meses[0];
    expect(m).toMatchObject({ monto: 50000, saldo: 0 });
  });

  it('el control de "no menor a lo cobrado" ignora meses pasados y mira el actual sin monto propio', async () => {
    await bloqueoService.registrarCobro(viva, { monto: 50000, medio: 'EFECTIVO', mes: sumarM(act, -1) }, adminId);
    await expect(bloqueoService.editar(viva, { valor: 40000 })).resolves.toBeDefined();
    await bloqueoService.registrarCobro(viva, { monto: 40000, medio: 'EFECTIVO', mes: act }, adminId);
    await expect(bloqueoService.editar(viva, { valor: 30000 })).rejects.toThrow(/\$40\.000/);
  });
});
