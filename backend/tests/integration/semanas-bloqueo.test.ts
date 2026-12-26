import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { bloqueoService } from '../../src/services/bloqueo.service.js';

let app: any; let token: string; let adminId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);

let canchaId: string; let bloqueoId: string;
// Mayo de 2030: el 1 es miércoles. Cancha abierta todos los miércoles de 20 a 21, durante mayo.
const MIERCOLES = ['2030-05-01', '2030-05-08', '2030-05-15', '2030-05-22', '2030-05-29'];

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  adminId = a.id;
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await p.cancha.create({ data: { nombre: 'Cancha 1', tipo: 'futbol', precioHora: 30000 } })).id;
  bloqueoId = (await bloqueoService.crear({
    canchaId, motivo: 'OTRO', recurrente: true, diaSemana: 3, horaInicio: '20:00', horaFin: '21:00',
    nota: 'Cancha abierta', vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-31',
  }, adminId)).id;
});

const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);
const rango = { desde: '2030-04-01', hasta: '2030-06-30' };

describe('semanas de un bloqueo recurrente', () => {
  it('lista cada fecha del día de la semana dentro del período, sin monto todavía', async () => {
    const { semanas } = await bloqueoService.semanas(bloqueoId, rango);
    expect(semanas.map((s) => s.fecha)).toEqual(MIERCOLES);
    expect(semanas[0]).toMatchObject({ monto: null, pagado: 0, saldo: 0, liberada: false, cobros: [] });
  });

  it('respeta el rango pedido', async () => {
    const { semanas } = await bloqueoService.semanas(bloqueoId, { desde: '2030-05-08', hasta: '2030-05-15' });
    expect(semanas.map((s) => s.fecha)).toEqual(['2030-05-08', '2030-05-15']);
  });

  it('cada semana tiene su propio monto', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-15', 25000);
    const { semanas } = await bloqueoService.semanas(bloqueoId, rango);
    expect(semanas.map((s) => s.monto)).toEqual([null, 40000, 25000, null, null]);
    expect(semanas[1]).toMatchObject({ saldo: 40000, pagado: 0 });
  });

  it('el monto de una semana se puede corregir', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 45000);
    expect((await bloqueoService.semanas(bloqueoId, rango)).semanas[1].monto).toBe(45000);
    expect(await getPrisma().bloqueoSemana.count()).toBe(1);
  });

  it('rechaza una fecha que no es de ese día de la semana o está fuera del período', async () => {
    await expect(bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-09', 1000)).rejects.toThrow(/día/i);
    await expect(bloqueoService.fijarMontoSemana(bloqueoId, '2030-06-05', 1000)).rejects.toThrow(/período/i);
  });

  it('marca las semanas liberadas', async () => {
    await bloqueoService.agregarExcepcion(bloqueoId, '2030-05-15');
    const { semanas } = await bloqueoService.semanas(bloqueoId, rango);
    expect(semanas.find((s) => s.fecha === '2030-05-15')?.liberada).toBe(true);
    expect(semanas.find((s) => s.fecha === '2030-05-08')?.liberada).toBe(false);
  });

  it('solo para recurrentes, y un entrenamiento con valor mensual cobra por mes', async () => {
    const entreno = await bloqueoService.crear({ canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 2, horaInicio: '17:00', horaFin: '18:00', valor: 50000 }, adminId);
    await expect(bloqueoService.semanas(entreno.id, rango)).rejects.toThrow(/semana/i);
    const puntual = await bloqueoService.crear({ canchaId, motivo: 'OTRO', recurrente: false, fecha: '2030-05-10', horaInicio: '10:00', horaFin: '11:00' }, adminId);
    await expect(bloqueoService.semanas(puntual.id, rango)).rejects.toThrow(/recurrente/i);
  });
});

describe('cobrar una semana', () => {
  it('"pagó": registra el pago con su medio y la semana queda al día', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    const r = await bloqueoService.registrarCobro(bloqueoId, { monto: 40000, medio: 'TRANSFERENCIA', fecha: '2030-05-08' }, adminId);
    expect(r).toMatchObject({ pagado: 40000, saldo: 0 });
    const s = (await bloqueoService.semanas(bloqueoId, rango)).semanas[1];
    expect(s).toMatchObject({ monto: 40000, pagado: 40000, saldo: 0 });
    expect(s.cobros).toHaveLength(1);
    expect(s.cobros[0]).toMatchObject({ monto: 40000, medio: 'TRANSFERENCIA' });
    // entra en la caja como evento, con el bloqueo y la semana que paga
    expect(await getPrisma().cobro.findFirst({ where: { bloqueoId } })).toMatchObject({ origen: 'EVENTO' });
  });

  it('los pagos de una semana no se mezclan con los de otra', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-15', 25000);
    await bloqueoService.registrarCobro(bloqueoId, { monto: 40000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    const { semanas } = await bloqueoService.semanas(bloqueoId, rango);
    expect(semanas.find((s) => s.fecha === '2030-05-15')).toMatchObject({ pagado: 0, saldo: 25000 });
  });

  it('se puede pagar en partes, pero no más de lo que falta', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    await bloqueoService.registrarCobro(bloqueoId, { monto: 15000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    await expect(bloqueoService.registrarCobro(bloqueoId, { monto: 30000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId)).rejects.toThrow(/faltan \$25\.000/);
    await bloqueoService.registrarCobro(bloqueoId, { monto: 25000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    await expect(bloqueoService.registrarCobro(bloqueoId, { monto: 1, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId)).rejects.toThrow(/pago por completo/);
  });

  it('hay que poner el monto de la semana antes de cobrarla, e indicar la fecha', async () => {
    await expect(bloqueoService.registrarCobro(bloqueoId, { monto: 100, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId)).rejects.toThrow(/monto/i);
    await expect(bloqueoService.registrarCobro(bloqueoId, { monto: 100, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/semana/i);
  });

  it('el monto no puede bajar de lo ya cobrado esa semana', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    await bloqueoService.registrarCobro(bloqueoId, { monto: 30000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    await expect(bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 20000)).rejects.toThrow(/cobrado/i);
    await expect(bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 30000)).resolves.toBeTruthy();
  });

  it('anular el pago (DELETE /cobros/:id) la deja otra vez en "no pagó"', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 40000);
    await bloqueoService.registrarCobro(bloqueoId, { monto: 40000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    const cobroId = (await getPrisma().cobro.findFirstOrThrow({ where: { bloqueoId } })).id;
    expect((await auth(supertest(app).delete(`/cobros/${cobroId}`))).status).toBe(200);
    expect((await bloqueoService.semanas(bloqueoId, rango)).semanas[1]).toMatchObject({ pagado: 0, saldo: 40000 });
  });

  it('el valor mensual de la academia sigue como estaba (exige mes)', async () => {
    const entreno = await bloqueoService.crear({ canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 2, horaInicio: '17:00', horaFin: '18:00', valor: 50000 }, adminId);
    await expect(bloqueoService.registrarCobro(entreno.id, { monto: 1000, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/mes/i);
    await expect(bloqueoService.registrarCobro(entreno.id, { monto: 1000, medio: 'EFECTIVO', mes: '2030-05' }, adminId)).resolves.toBeTruthy();
  });
});

describe('por HTTP', () => {
  it('GET semanas, PUT monto y POST cobro', async () => {
    const g = await auth(supertest(app).get(`/bloqueos/${bloqueoId}/semanas?desde=2030-05-01&hasta=2030-05-31`));
    expect(g.status).toBe(200);
    expect(g.body.semanas).toHaveLength(5);

    const put = await auth(supertest(app).put(`/bloqueos/${bloqueoId}/semanas/2030-05-08`)).send({ monto: 40000 });
    expect(put.status).toBe(200);

    const cobro = await auth(supertest(app).post(`/bloqueos/${bloqueoId}/cobros`)).send({ monto: 40000, medio: 'EFECTIVO', fecha: '2030-05-08' });
    expect(cobro.status).toBe(201);
    expect(cobro.body).toMatchObject({ pagado: 40000, saldo: 0 });

    const otra = await auth(supertest(app).get(`/bloqueos/${bloqueoId}/semanas?desde=2030-05-08&hasta=2030-05-08`));
    expect(otra.body.semanas[0]).toMatchObject({ monto: 40000, pagado: 40000 });
  });

  it('un monto inválido o una fecha mal escrita dan 400', async () => {
    expect((await auth(supertest(app).put(`/bloqueos/${bloqueoId}/semanas/2030-05-08`)).send({ monto: -5 })).status).toBe(400);
    expect((await auth(supertest(app).put(`/bloqueos/${bloqueoId}/semanas/mañana`)).send({ monto: 5 })).status).toBe(400);
  });

  it('sin sesión no entra', async () => {
    expect((await supertest(app).get(`/bloqueos/${bloqueoId}/semanas`)).status).toBe(401);
  });
});

describe('el mismo monto en varias semanas (bloqueo)', () => {
  it('guarda el monto en cada fecha; una con cobro mayor y una fuera de día se omiten', async () => {
    await bloqueoService.fijarMontoSemana(bloqueoId, '2030-05-08', 70000);
    await bloqueoService.registrarCobro(bloqueoId, { monto: 70000, medio: 'EFECTIVO', fecha: '2030-05-08' }, adminId);
    const r = await bloqueoService.fijarMontoSemanas(bloqueoId, ['2030-05-01', '2030-05-02', '2030-05-08', '2030-05-15'], 65000);
    expect(r.guardadas).toEqual(['2030-05-01', '2030-05-15']);
    expect(r.omitidas.map((o) => o.fecha)).toEqual(['2030-05-02', '2030-05-08']);
    const { semanas } = await bloqueoService.semanas(bloqueoId, rango);
    expect(semanas.map((s) => s.monto)).toEqual([65000, 70000, 65000, null, null]);
  });

  it('por HTTP: PUT /semanas; repetidas dan 400 y sin sesión 401', async () => {
    const ok = await auth(supertest(app).put(`/bloqueos/${bloqueoId}/semanas`)).send({ fechas: ['2030-05-01', '2030-05-08'], monto: 65000 });
    expect(ok.status).toBe(200);
    expect(ok.body.guardadas).toHaveLength(2);
    expect((await auth(supertest(app).put(`/bloqueos/${bloqueoId}/semanas`)).send({ fechas: ['2030-05-01', '2030-05-01'], monto: 1 })).status).toBe(400);
    expect((await supertest(app).put(`/bloqueos/${bloqueoId}/semanas`).send({ fechas: ['2030-05-01'], monto: 1 })).status).toBe(401);
  });
});

describe('entrenamiento sin valor mensual', () => {
  const crearEntreno = (extra: object = {}) => bloqueoService.crear({
    canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 2, horaInicio: '17:00', horaFin: '18:00',
    vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-31', ...extra,
  }, adminId);

  it('cobra por semana: se le pone monto y se cobra, como una cancha abierta', async () => {
    const e = await crearEntreno();
    const { semanas } = await bloqueoService.semanas(e.id, rango);
    expect(semanas.map((x) => x.fecha)).toEqual(['2030-05-07', '2030-05-14', '2030-05-21', '2030-05-28']);
    await bloqueoService.fijarMontoSemana(e.id, '2030-05-07', 20000);
    const c = await bloqueoService.registrarCobro(e.id, { monto: 20000, medio: 'TRANSFERENCIA', fecha: '2030-05-07' }, adminId);
    expect(c.saldo).toBe(0);
    const cobro = await getPrisma().cobro.findFirstOrThrow({ where: { bloqueoId: e.id } });
    expect(cobro.origen).toBe('ACADEMIA');
  });

  it('con valor mensual sigue por mes: no tiene semanas y el cobro exige el mes', async () => {
    const e = await crearEntreno({ valor: 50000 });
    await expect(bloqueoService.semanas(e.id, rango)).rejects.toThrow(/por mes/i);
    await expect(bloqueoService.fijarMontoSemana(e.id, '2030-05-07', 1000)).rejects.toThrow(/semana/i);
    await expect(bloqueoService.registrarCobro(e.id, { monto: 1000, medio: 'EFECTIVO', fecha: '2030-05-07' }, adminId)).rejects.toThrow(/mes/i);
    await expect(bloqueoService.registrarCobro(e.id, { monto: 1000, medio: 'EFECTIVO', mes: '2030-05' }, adminId)).resolves.toBeTruthy();
    expect((await getPrisma().cobro.findFirstOrThrow({ where: { bloqueoId: e.id } })).origen).toBe('ACADEMIA');
  });
});

describe('motivo Cancha abierta', () => {
  it('se puede crear recurrente, cobra por semana y se guarda con su motivo', async () => {
    const b = await bloqueoService.crear({ canchaId, motivo: 'CANCHA_ABIERTA', recurrente: true, diaSemana: 4, horaInicio: '15:00', horaFin: '16:00', vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-31' }, adminId);
    expect(b.motivo).toBe('CANCHA_ABIERTA');
    const { semanas } = await bloqueoService.semanas(b.id, rango);
    expect(semanas.map((s) => s.fecha)).toEqual(['2030-05-02', '2030-05-09', '2030-05-16', '2030-05-23', '2030-05-30']);
  });
  it('por HTTP: el alta con ese motivo da 201; un motivo desconocido, 400', async () => {
    const body = { canchaId, recurrente: true, diaSemana: 4, horaInicio: '15:00', horaFin: '16:00' };
    expect((await auth(supertest(app).post('/bloqueos')).send({ ...body, motivo: 'CANCHA_ABIERTA' })).status).toBe(201);
    expect((await auth(supertest(app).post('/bloqueos')).send({ ...body, diaSemana: 5, motivo: 'INVENTADO' })).status).toBe(400);
  });
});

describe('editar un bloqueo que ya cobró (no cambiar de modo de cobro a mitad)', () => {
  const crearEntreno = (extra: object = {}) => bloqueoService.crear({
    canchaId, motivo: 'ENTRENAMIENTO', recurrente: true, diaSemana: 2, horaInicio: '17:00', horaFin: '18:00',
    vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-31', ...extra,
  }, adminId);
  const cobrarSemana = async (id: string) => {
    await bloqueoService.fijarMontoSemana(id, '2030-05-07', 20000);
    await bloqueoService.registrarCobro(id, { monto: 20000, medio: 'EFECTIVO', fecha: '2030-05-07' }, adminId);
  };

  it('un entrenamiento semanal con cobros se puede seguir editando (hora, nota, período) aunque el diálogo mande valor: null', async () => {
    const e = await crearEntreno();
    await cobrarSemana(e.id);
    const r = await bloqueoService.editar(e.id, { horaInicio: '18:00', horaFin: '19:00', nota: 'nuevo', valor: null });
    expect(r).toMatchObject({ horaInicio: '18:00', nota: 'nuevo' });
  });

  it('no se le puede poner valor mensual a un entrenamiento que ya cobró por semana', async () => {
    const e = await crearEntreno();
    await cobrarSemana(e.id);
    await expect(bloqueoService.editar(e.id, { valor: 50000 })).rejects.toThrow(/ya tiene cobros/);
  });

  it('no se puede pasar a Cancha abierta un entrenamiento con valor mensual que ya cobró', async () => {
    const e = await crearEntreno({ valor: 50000 });
    await bloqueoService.registrarCobro(e.id, { monto: 1000, medio: 'EFECTIVO', mes: '2030-05' }, adminId);
    await expect(bloqueoService.editar(e.id, { motivo: 'CANCHA_ABIERTA' })).rejects.toThrow(/ya tiene cobros/);
  });

  it('sin cobros sí se puede cambiar de modo', async () => {
    const e = await crearEntreno();
    await expect(bloqueoService.editar(e.id, { valor: 50000 })).resolves.toBeTruthy();
    await expect(bloqueoService.editar(e.id, { motivo: 'CANCHA_ABIERTA' })).resolves.toBeTruthy();
  });
});
