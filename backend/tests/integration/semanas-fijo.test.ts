import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { turnoFijoSemanasService } from '../../src/services/turnoFijo.semanas.js';
import { turnoFijoService } from '../../src/services/turnoFijo.service.js';

let app: any; let token: string; let adminId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);

let canchaId: string; let fijoId: string;
// Mayo de 2030: el 1 es miércoles. Turno fijo todos los miércoles de 20 a 21.
const MIERCOLES = ['2030-05-01', '2030-05-08', '2030-05-15', '2030-05-22', '2030-05-29'];
const rango = { desde: '2030-05-01', hasta: '2030-05-31' };
const PRECIO = 30000;

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  adminId = a.id;
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await p.cancha.create({ data: { nombre: 'Cancha 1', tipo: 'futbol', precioHora: PRECIO, precioHoraPico: PRECIO } })).id;
  fijoId = (await p.turnoFijo.create({
    data: { canchaId, clienteNombre: 'Facundo', whatsapp: '+5491155550000', diaSemana: 3, horaInicio: '20:00', horaFin: '21:00' },
  })).id;
});

const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);
const semanas = async () => (await turnoFijoSemanasService.semanas(fijoId, rango)).semanas;

describe('semanas de un turno fijo', () => {
  it('lista cada fecha de su día de la semana; sin tocar nada vale el precio de la cancha', async () => {
    const s = await semanas();
    expect(s.map((x) => x.fecha)).toEqual(MIERCOLES);
    expect(s[0]).toMatchObject({ monto: PRECIO, pagado: 0, saldo: PRECIO, reservaId: null, liberada: false, abono: false, cobros: [] });
  });

  it('respeta el período del fijo', async () => {
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { vigenciaDesde: new Date('2030-05-08T00:00:00Z'), vigenciaHasta: new Date('2030-05-22T00:00:00Z') } });
    expect((await semanas()).map((x) => x.fecha)).toEqual(['2030-05-08', '2030-05-15', '2030-05-22']);
  });

  it('marca las semanas liberadas', async () => {
    await getPrisma().turnoFijoExcepcion.create({ data: { turnoFijoId: fijoId, fecha: new Date('2030-05-15T00:00:00Z') } });
    expect((await semanas()).find((x) => x.fecha === '2030-05-15')?.liberada).toBe(true);
  });

  it('cada semana puede tener su propio monto', async () => {
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 20000);
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-15', 45000);
    const s = await semanas();
    expect(s.map((x) => x.monto)).toEqual([PRECIO, 20000, 45000, PRECIO, PRECIO]);
    // las que se tocaron ya son una reserva; las demás siguen siendo solo el turno fijo
    expect(s.map((x) => x.reservaId !== null)).toEqual([false, true, true, false, false]);
    expect(await getPrisma().reserva.count({ where: { turnoFijoId: fijoId } })).toBe(2);
  });

  it('el monto de una semana se puede corregir', async () => {
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 20000);
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 25000);
    expect((await semanas())[1].monto).toBe(25000);
    expect(await getPrisma().reserva.count({ where: { turnoFijoId: fijoId } })).toBe(1);
  });

  it('rechaza una fecha de otro día, fuera del período o liberada', async () => {
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-09', 1000)).rejects.toThrow();
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { vigenciaHasta: new Date('2030-05-10T00:00:00Z') } });
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-15', 1000)).rejects.toThrow(/período/i);
    await getPrisma().turnoFijoExcepcion.create({ data: { turnoFijoId: fijoId, fecha: new Date('2030-05-08T00:00:00Z') } });
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 1000)).rejects.toThrow(/liberado/i);
  });

  it('un fijo con abono mensual sigue con su abono: ahí no se cobra por semana', async () => {
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { vigenciaDesde: new Date('2030-05-01T00:00:00Z'), vigenciaHasta: new Date('2030-05-31T00:00:00Z'), montoAbono: 100000 } });
    expect((await semanas())[0]).toMatchObject({ abono: true });
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 20000)).rejects.toThrow(/abono/i);
    await expect(turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 1000, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/abono/i);
  });
});

describe('cobrar una semana de un turno fijo', () => {
  it('"pagó": queda como cobro de esa reserva, con su medio', async () => {
    const r = await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 20000, medio: 'TRANSFERENCIA' }, adminId);
    expect(r).toMatchObject({ pagado: 20000, saldo: PRECIO - 20000 });
    const s = (await semanas())[1];
    expect(s).toMatchObject({ monto: PRECIO, pagado: 20000, saldo: 10000 });
    expect(s.cobros[0]).toMatchObject({ monto: 20000, medio: 'TRANSFERENCIA' });
    // es un cobro común de reserva: entra en la caja como un turno
    expect(await getPrisma().cobro.findFirst({ where: { reservaId: s.reservaId! } })).toMatchObject({ origen: 'MANUAL' });
  });

  it('con otro monto de esa semana, paga contra ese monto', async () => {
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-15', 45000);
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-15', { monto: 45000, medio: 'EFECTIVO' }, adminId);
    expect((await semanas())[2]).toMatchObject({ monto: 45000, pagado: 45000, saldo: 0 });
  });

  it('los pagos de una semana no se mezclan con los de otra', async () => {
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: PRECIO, medio: 'EFECTIVO' }, adminId);
    const s = await semanas();
    expect(s[1].saldo).toBe(0);
    expect(s[2]).toMatchObject({ pagado: 0, saldo: PRECIO });
  });

  it('no se cobra más de lo que falta', async () => {
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 20000);
    await expect(turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 25000, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/faltan \$20\.000/);
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 20000, medio: 'EFECTIVO' }, adminId);
    await expect(turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 1, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/paga por completo/);
  });

  it('el monto no puede bajar de lo ya cobrado esa semana', async () => {
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 25000, medio: 'EFECTIVO' }, adminId);
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 20000)).rejects.toThrow(/cobrado/i);
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 25000)).resolves.toBeTruthy();
  });

  it('anular el pago (DELETE /cobros/:id) la deja otra vez en "no pagó"', async () => {
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: PRECIO, medio: 'EFECTIVO' }, adminId);
    const cobroId = (await semanas())[1].cobros[0].id;
    expect((await auth(supertest(app).delete(`/cobros/${cobroId}`))).status).toBe(200);
    expect((await semanas())[1]).toMatchObject({ pagado: 0, saldo: PRECIO });
  });

  it('sin WhatsApp cargado no se puede crear la reserva: avisa qué falta', async () => {
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { whatsapp: null } });
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 1000)).rejects.toThrow(/WhatsApp/);
  });
});

describe('por HTTP', () => {
  it('GET semanas, PUT monto y POST cobro', async () => {
    const g = await auth(supertest(app).get(`/turnos-fijos/${fijoId}/semanas?desde=2030-05-01&hasta=2030-05-31`));
    expect(g.status).toBe(200);
    expect(g.body.semanas).toHaveLength(5);

    const put = await auth(supertest(app).put(`/turnos-fijos/${fijoId}/semanas/2030-05-08`)).send({ monto: 20000 });
    expect(put.status).toBe(200);
    expect(put.body).toMatchObject({ fecha: '2030-05-08', monto: 20000 });

    const cobro = await auth(supertest(app).post(`/turnos-fijos/${fijoId}/semanas/2030-05-08/cobros`)).send({ monto: 20000, medio: 'EFECTIVO' });
    expect(cobro.status).toBe(201);
    expect(cobro.body).toMatchObject({ pagado: 20000, saldo: 0 });
  });

  it('datos inválidos dan 400 y sin sesión 401', async () => {
    expect((await auth(supertest(app).put(`/turnos-fijos/${fijoId}/semanas/2030-05-08`)).send({ monto: -1 })).status).toBe(400);
    expect((await auth(supertest(app).post(`/turnos-fijos/${fijoId}/semanas/2030-05-08/cobros`)).send({ monto: 5, medio: 'TARJETA' })).status).toBe(400);
    expect((await supertest(app).get(`/turnos-fijos/${fijoId}/semanas`)).status).toBe(401);
  });
});

describe('el mismo monto en varias semanas (fijo)', () => {
  it('guarda el monto en cada fecha pedida', async () => {
    const r = await turnoFijoSemanasService.fijarMontoVarias(fijoId, MIERCOLES.slice(0, 4), 65000);
    expect(r).toEqual({ guardadas: MIERCOLES.slice(0, 4), omitidas: [] });
    expect((await semanas()).map((x) => x.monto)).toEqual([65000, 65000, 65000, 65000, PRECIO]);
  });

  it('una semana con un cobro mayor al monto nuevo se omite y las demás se guardan', async () => {
    await turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-08', 70000);
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 70000, medio: 'EFECTIVO' }, adminId);
    const r = await turnoFijoSemanasService.fijarMontoVarias(fijoId, MIERCOLES.slice(0, 4), 65000);
    expect(r.guardadas).toEqual(['2030-05-01', '2030-05-15', '2030-05-22']);
    expect(r.omitidas).toHaveLength(1);
    expect(r.omitidas[0]).toMatchObject({ fecha: '2030-05-08' });
    expect(r.omitidas[0].motivo).toMatch(/lo ya cobrado/);
  });

  it('una fecha que no cae en el día del fijo se omite sin abortar el resto', async () => {
    const r = await turnoFijoSemanasService.fijarMontoVarias(fijoId, ['2030-05-02', '2030-05-08'], 65000);
    expect(r.guardadas).toEqual(['2030-05-08']);
    expect(r.omitidas.map((o) => o.fecha)).toEqual(['2030-05-02']);
  });

  it('por HTTP: PUT /semanas con fechas y monto; más de 60 fechas o repetidas dan 400', async () => {
    const ok = await auth(supertest(app).put(`/turnos-fijos/${fijoId}/semanas`)).send({ fechas: MIERCOLES.slice(0, 2), monto: 65000 });
    expect(ok.status).toBe(200);
    expect(ok.body.guardadas).toHaveLength(2);
    expect((await auth(supertest(app).put(`/turnos-fijos/${fijoId}/semanas`)).send({ fechas: ['2030-05-08', '2030-05-08'], monto: 1 })).status).toBe(400);
    const muchas = Array.from({ length: 61 }, (_, i) => `2030-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`);
    expect((await auth(supertest(app).put(`/turnos-fijos/${fijoId}/semanas`)).send({ fechas: muchas, monto: 1 })).status).toBe(400);
    expect((await supertest(app).put(`/turnos-fijos/${fijoId}/semanas`).send({ fechas: MIERCOLES.slice(0, 1), monto: 1 })).status).toBe(401);
  });
});

describe('turnos ya generados cuando el fijo cambia de período o se desactiva', () => {
  const estados = async () => (await getPrisma().reserva.findMany({ where: { turnoFijoId: fijoId }, orderBy: { fechaInicio: 'asc' } })).map((r) => r.estado);

  it('achicar el período cancela las semanas generadas que quedan afuera y deja las de adentro', async () => {
    await turnoFijoSemanasService.fijarMontoVarias(fijoId, MIERCOLES.slice(0, 4), 65000);
    const r = await turnoFijoService.editar(fijoId, { vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-10' });
    expect(r.turnosCancelados).toBe(2);
    expect(await estados()).toEqual(['CONFIRMADA', 'CONFIRMADA', 'CANCELADA', 'CANCELADA']);
  });

  it('si una semana que quedaría afuera ya tiene cobros, rechaza y no cancela ninguna', async () => {
    await turnoFijoSemanasService.fijarMontoVarias(fijoId, MIERCOLES.slice(0, 4), 65000);
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-22', { monto: 65000, medio: 'EFECTIVO' }, adminId);
    await expect(turnoFijoService.editar(fijoId, { vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-10' })).rejects.toThrow(/ya tienen cobros/);
    expect(await estados()).toEqual(['CONFIRMADA', 'CONFIRMADA', 'CONFIRMADA', 'CONFIRMADA']);
  });

  it('ampliar o dejar igual el período no cancela nada', async () => {
    await turnoFijoSemanasService.fijarMontoVarias(fijoId, MIERCOLES.slice(0, 2), 65000);
    await turnoFijoService.editar(fijoId, { vigenciaDesde: '2030-04-01', vigenciaHasta: '2030-06-30' });
    expect(await estados()).toEqual(['CONFIRMADA', 'CONFIRMADA']);
  });

  it('desactivar cancela las semanas futuras sin cobros y conserva las que ya cobraron', async () => {
    await turnoFijoSemanasService.fijarMontoVarias(fijoId, MIERCOLES.slice(0, 3), 65000);
    await turnoFijoSemanasService.cobrar(fijoId, '2030-05-08', { monto: 65000, medio: 'TRANSFERENCIA' }, adminId);
    await turnoFijoService.desactivar(fijoId);
    expect(await estados()).toEqual(['CANCELADA', 'CONFIRMADA', 'CANCELADA']);
  });
});
