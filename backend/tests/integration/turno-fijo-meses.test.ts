import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { turnoFijoMesesService } from '../../src/services/turnoFijo.meses.js';
import { turnoFijoSemanasService } from '../../src/services/turnoFijo.semanas.js';
import { turnoFijoService } from '../../src/services/turnoFijo.service.js';

let app: any; let token: string; let adminId: string; let canchaId: string; let fijoId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);

const RANGO = { desde: '2030-04', hasta: '2030-06' };
const get = async () => (await turnoFijoMesesService.meses(fijoId, RANGO)).meses;
const mes = async (m: string) => (await get()).find((x) => x.mes === m)!;
const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);
const d = (ymd: string) => new Date(ymd + 'T00:00:00.000Z');

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  adminId = a.id; token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await p.cancha.create({ data: { nombre: 'Cancha 1', tipo: 'futbol', precioHora: 30000, precioHoraPico: 30000 } })).id;
  // Fijo con cobro mensual: miércoles de 20 a 21, abril a junio de 2030, $80.000 por mes.
  fijoId = (await p.turnoFijo.create({ data: {
    canchaId, clienteNombre: 'Facundo', whatsapp: '+5491155550000', diaSemana: 3, horaInicio: '20:00', horaFin: '21:00',
    vigenciaDesde: d('2030-04-01'), vigenciaHasta: d('2030-06-30'), montoMensual: 80000,
  } })).id;
});

describe('meses de un turno fijo', () => {
  it('lista los meses del período, cada uno con el valor mensual', async () => {
    const meses = await get();
    expect(meses.map((m) => m.mes)).toEqual(['2030-04', '2030-05', '2030-06']);
    for (const m of meses) expect(m).toMatchObject({ monto: 80000, propio: false, pagado: 0, saldo: 80000, cobros: [] });
  });

  it('un mes con monto propio usa ese monto y el 0 es sin cargo', async () => {
    await getPrisma().turnoFijoMesMonto.createMany({ data: [{ turnoFijoId: fijoId, mes: d('2030-05-01'), monto: 50000 }, { turnoFijoId: fijoId, mes: d('2030-06-01'), monto: 0 }] });
    expect(await mes('2030-05')).toMatchObject({ monto: 50000, propio: true, saldo: 50000 });
    expect(await mes('2030-06')).toMatchObject({ monto: 0, saldo: 0 });
  });

  it('un fijo que no cobra por mes lo rechaza', async () => {
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { montoMensual: null } });
    await expect(turnoFijoMesesService.meses(fijoId, RANGO)).rejects.toThrow(/no cobra por mes/);
  });

  it('alargar el período suma los meses nuevos', async () => {
    await turnoFijoService.editar(fijoId, { vigenciaHasta: '2030-08-31' });
    const meses = (await turnoFijoMesesService.meses(fijoId, { desde: '2030-04', hasta: '2030-09' })).meses;
    expect(meses.map((m) => m.mes)).toEqual(['2030-04', '2030-05', '2030-06', '2030-07', '2030-08']);
  });
});

describe('monto de un mes', () => {
  it('se puede fijar y queda como propio', async () => {
    await turnoFijoMesesService.fijarMonto(fijoId, '2030-05', 60000);
    expect(await mes('2030-05')).toMatchObject({ monto: 60000, propio: true });
  });

  it('no puede quedar por debajo de lo cobrado ese mes', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-05', { monto: 70000, medio: 'EFECTIVO' }, adminId);
    await expect(turnoFijoMesesService.fijarMonto(fijoId, '2030-05', 60000)).rejects.toThrow(/menor a lo ya cobrado/);
  });

  it('un mes fuera del período se rechaza', async () => {
    await expect(turnoFijoMesesService.fijarMonto(fijoId, '2030-09', 1000)).rejects.toThrow(/fuera del período/);
  });

  it('en lote informa los que no se pueden sin abortar el resto', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-05', { monto: 70000, medio: 'EFECTIVO' }, adminId);
    const r = await turnoFijoMesesService.fijarMontos(fijoId, ['2030-04', '2030-05', '2030-06'], 60000);
    expect(r.guardadas).toEqual(['2030-04', '2030-06']);
    expect(r.omitidas.map((o) => o.fecha)).toEqual(['2030-05']);
  });
});

describe('pagos de un mes', () => {
  it('se paga en partes, con su medio, y el saldo baja', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 30000, medio: 'EFECTIVO' }, adminId);
    const r = await turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 20000, medio: 'TRANSFERENCIA' }, adminId);
    expect(r).toMatchObject({ pagado: 50000, saldo: 30000 });
    const m = await mes('2030-04');
    expect(m.cobros.map((c) => [c.monto, c.medio])).toEqual([[30000, 'EFECTIVO'], [20000, 'TRANSFERENCIA']]);
  });

  it('no deja pagar más que el saldo ni en un mes sin cargo', async () => {
    await expect(turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 90000, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/faltan/);
    await turnoFijoMesesService.fijarMonto(fijoId, '2030-06', 0);
    await expect(turnoFijoMesesService.cobrar(fijoId, '2030-06', { monto: 1, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/ya está pago|sin cargo/);
  });

  it('el pago queda en la caja como abono, con su mes', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 30000, medio: 'EFECTIVO' }, adminId);
    const c = await getPrisma().cobro.findFirstOrThrow({ where: { turnoFijoId: fijoId } });
    expect(c).toMatchObject({ origen: 'ABONO', turnoFijoMes: d('2030-04-01') });
  });

  it('un mes ya pagado por completo no admite otro pago', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 80000, medio: 'EFECTIVO' }, adminId);
    await expect(turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 1, medio: 'EFECTIVO' }, adminId)).rejects.toThrow(/ya está pago/);
  });
});

describe('convivencia con los otros modos', () => {
  it('no se cobra por semana', async () => {
    await expect(turnoFijoSemanasService.fijarMonto(fijoId, '2030-05-01', 1000)).rejects.toThrow(/por mes/);
  });

  it('los turnos materializados salen en $0 y las semanas lo muestran', async () => {
    const r = await turnoFijoService.materializar(fijoId, '2030-05-01', { porStaff: true });
    expect(Number(r.monto)).toBe(0);
    const s = (await turnoFijoSemanasService.semanas(fijoId, { desde: '2030-05-01', hasta: '2030-05-08' })).semanas;
    expect(s[0]).toMatchObject({ monto: 0, saldo: 0 });
  });

  it('la agenda del día lo muestra como fijo con abono (en $0)', async () => {
    const { agendaService } = await import('../../src/services/agenda.service.js');
    const ag = await agendaService.delDia('2030-05-01');
    expect(ag.fijos.find((f: any) => f.turnoFijoId === fijoId)?.conAbono).toBe(true);
  });

  it('puede pasar a cobro por semana y conserva los pagos', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-04', { monto: 30000, medio: 'EFECTIVO' }, adminId);
    const r = await turnoFijoService.pasarASemanal(fijoId);
    expect(r.cobrosConservados).toBe(1);
    expect((await getPrisma().turnoFijo.findUniqueOrThrow({ where: { id: fijoId } })).montoMensual).toBeNull();
  });
});

describe('pasar a cobro por semana', () => {
  const reservasDe = (desde: string, hasta: string) => getPrisma().reserva.findMany({ where: { turnoFijoId: fijoId, fechaInicio: { gte: d(desde), lt: d(hasta) } } });
  it('solo deja en $0 las semanas de los meses ya pagos; el resto queda a precio de cancha', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-05', { monto: 80000, medio: 'EFECTIVO' }, adminId);
    await turnoFijoService.pasarASemanal(fijoId);
    const mayo = await reservasDe('2030-05-01', '2030-06-01');
    expect(mayo.length).toBeGreaterThan(0);
    for (const r of mayo) expect(Number(r.monto)).toBe(0);
    expect(await reservasDe('2030-04-01', '2030-05-01')).toHaveLength(0);
    expect(await reservasDe('2030-06-01', '2030-07-01')).toHaveLength(0);
  });
  it('no deja pasarlo si hay meses ya vencidos con saldo sin cobrar', async () => {
    const hoyMes = new Date().toISOString().slice(0, 7);
    const hace2 = new Date(Date.UTC(Number(hoyMes.slice(0, 4)), Number(hoyMes.slice(5)) - 3, 1)).toISOString().slice(0, 7);
    const f = await getPrisma().turnoFijo.create({ data: {
      canchaId, clienteNombre: 'Deudor', whatsapp: '+5491155552222', diaSemana: 4, horaInicio: '18:00', horaFin: '19:00',
      vigenciaDesde: d(hace2 + '-01'), vigenciaHasta: d('2031-12-31'), montoMensual: 50000,
    } });
    await expect(turnoFijoService.pasarASemanal(f.id)).rejects.toThrow(/saldo/);
    expect((await getPrisma().turnoFijo.findUniqueOrThrow({ where: { id: f.id } })).montoMensual).not.toBeNull();
  });
});

describe('deuda en la lista de fijos', () => {
  const mesAtras = (n: number) => { const h = new Date(); return new Date(Date.UTC(h.getUTCFullYear(), h.getUTCMonth() - n, 1)).toISOString().slice(0, 7); };
  const nuevoFijo = (extra: Record<string, unknown> = {}) => getPrisma().turnoFijo.create({ data: {
    canchaId, clienteNombre: 'Moroso', whatsapp: '+5491155553333', diaSemana: 4, horaInicio: '18:00', horaFin: '19:00',
    vigenciaDesde: d(mesAtras(2) + '-01'), vigenciaHasta: d('2035-12-31'), montoMensual: 50000, ...extra,
  } });
  const deudaDe = async (id: string) => (await turnoFijoService.list()).find((f: any) => f.id === id)!.deudaMensual;

  it('suma lo que falta de cada mes hasta el mes actual, sin contar los futuros', async () => {
    const f = await nuevoFijo();
    expect(await deudaDe(f.id)).toEqual({ monto: 150000, meses: 3 });
  });
  it('descuenta lo pagado, respeta los montos propios y no cuenta los meses sin cargo', async () => {
    const f = await nuevoFijo();
    await turnoFijoMesesService.cobrar(f.id, mesAtras(2), { monto: 50000, medio: 'EFECTIVO' }, adminId);
    await turnoFijoMesesService.cobrar(f.id, mesAtras(1), { monto: 20000, medio: 'EFECTIVO' }, adminId);
    await getPrisma().turnoFijoMesMonto.create({ data: { turnoFijoId: f.id, mes: d(mesAtras(0) + '-01'), monto: 0 } });
    expect(await deudaDe(f.id)).toEqual({ monto: 30000, meses: 1 });
  });
  it('al día es null, y un fijo que no cobra por mes no tiene deuda mensual', async () => {
    const f = await nuevoFijo({ vigenciaDesde: d(mesAtras(0) + '-01') });
    await turnoFijoMesesService.cobrar(f.id, mesAtras(0), { monto: 50000, medio: 'EFECTIVO' }, adminId);
    expect(await deudaDe(f.id)).toBeNull();
    const semanal = await nuevoFijo({ montoMensual: null, vigenciaDesde: null, vigenciaHasta: null });
    expect(await deudaDe(semanal.id)).toBeNull();
  });
});

describe('alta y edición', () => {
  const base = { canchaId: '', clienteNombre: 'Nuevo', whatsapp: '+5491155551111', diaSemana: 4, horaInicio: '20:00', horaFin: '21:00' };
  it('se crea con valor mensual y período', async () => {
    const f = await turnoFijoService.crear({ ...base, canchaId, vigenciaDesde: '2030-04-01', vigenciaHasta: '2030-12-31', montoMensual: 70000 });
    expect(Number(f.montoMensual)).toBe(70000);
    expect(await getPrisma().cobro.count({ where: { turnoFijoId: f.id } })).toBe(0);
  });

  it('el valor mensual exige período y excluye al abono', async () => {
    await expect(turnoFijoService.crear({ ...base, canchaId, montoMensual: 70000 })).rejects.toThrow(/período/);
    await expect(turnoFijoService.crear({ ...base, canchaId, vigenciaDesde: '2030-04-01', vigenciaHasta: '2030-12-31', montoMensual: 70000, montoAbono: 5000, medioAbono: 'EFECTIVO' })).rejects.toThrow(/abono/);
  });

  it('achicar el período no puede dejar afuera un mes con pagos', async () => {
    await turnoFijoMesesService.cobrar(fijoId, '2030-06', { monto: 10000, medio: 'EFECTIVO' }, adminId);
    await expect(turnoFijoService.editar(fijoId, { vigenciaHasta: '2030-05-31' })).rejects.toThrow(/pagos/);
    await turnoFijoService.editar(fijoId, { vigenciaHasta: '2030-06-15' });
  });

  it('cambiar el valor mensual rige desde el mes actual y congela los pasados', async () => {
    // Período en el pasado: 2 meses atrás hasta 3 adelante.
    const { hoyEnTz } = await import('../../src/utils/tz.js');
    const { sumarMeses } = await import('../../src/utils/meses.js');
    const hoy = hoyEnTz('America/Argentina/Buenos_Aires').slice(0, 7);
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { vigenciaDesde: d(sumarMeses(hoy, -2) + '-01'), vigenciaHasta: d(sumarMeses(hoy, 3) + '-28') } });
    await turnoFijoService.editar(fijoId, { montoMensual: 100000 });
    const r = (await turnoFijoMesesService.meses(fijoId, { desde: sumarMeses(hoy, -2), hasta: sumarMeses(hoy, 1) })).meses;
    expect(r.map((m) => [m.monto, m.propio])).toEqual([[80000, true], [80000, true], [100000, false], [100000, false]]);
  });

  it('a un fijo que no cobra por mes se le puede poner cobro mensual, pero su período no puede empezar en un mes que ya pasó', async () => {
    const { hoyEnTz } = await import('../../src/utils/tz.js');
    const { sumarMeses } = await import('../../src/utils/meses.js');
    const hoy = hoyEnTz('America/Argentina/Buenos_Aires').slice(0, 7);
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { montoMensual: null, vigenciaDesde: d(sumarMeses(hoy, -2) + '-01'), vigenciaHasta: d(sumarMeses(hoy, 3) + '-28') } });
    await expect(turnoFijoService.editar(fijoId, { montoMensual: 1000 })).rejects.toThrow(/este mes o después/);
  });
});

describe('rutas', () => {
  it('lista, fija monto, fija varios y cobra por HTTP', async () => {
    const g = await auth(supertest(app).get(`/turnos-fijos/${fijoId}/meses?desde=2030-04&hasta=2030-06`));
    expect(g.status).toBe(200); expect(g.body.meses).toHaveLength(3);
    expect((await auth(supertest(app).put(`/turnos-fijos/${fijoId}/meses/2030-05`)).send({ monto: 60000 })).status).toBe(200);
    const v = await auth(supertest(app).put(`/turnos-fijos/${fijoId}/meses`)).send({ meses: ['2030-04', '2030-06'], monto: 55000 });
    expect(v.body.guardadas).toEqual(['2030-04', '2030-06']);
    const c = await auth(supertest(app).post(`/turnos-fijos/${fijoId}/meses/2030-04/cobros`)).send({ monto: 25000, medio: 'EFECTIVO' });
    expect(c.status).toBe(201); expect(c.body).toMatchObject({ pagado: 25000, saldo: 30000 });
  });

  it('la lista de fijos informa el valor mensual', async () => {
    const lista = await turnoFijoService.list();
    expect(lista[0].montoMensual).toBe(80000);
  });
});
