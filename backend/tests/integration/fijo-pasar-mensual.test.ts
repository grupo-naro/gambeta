import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { turnoFijoService } from '../../src/services/turnoFijo.service.js';
import { turnoFijoMesesService } from '../../src/services/turnoFijo.meses.js';

/** Pasar un turno fijo que ya existe (cobra por semana) a cobro por mes. */
let app: any; let token: string; let canchaId: string; let clienteId: string; let fijoId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);

const TZ = 'America/Argentina/Buenos_Aires';
const hoy = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const mesActual = () => hoy().slice(0, 7);
const sumarMeses = (ym: string, n: number) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7); };
const finDeMes = (ym: string) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).toISOString().slice(0, 10);
const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await p.cancha.create({ data: { nombre: 'Cancha 1', tipo: 'futbol', precioHora: 30000, precioHoraPico: 30000 } })).id;
  clienteId = (await p.cliente.create({ data: { nombre: 'Facundo', whatsapp: '+5491155550000' } })).id;
  // Un fijo que cobra por semana: sin abono ni monto mensual, sin período.
  fijoId = (await p.turnoFijo.create({ data: { canchaId, clienteNombre: 'Facundo', whatsapp: '+5491155550000', diaSemana: 3, horaInicio: '20:00', horaFin: '21:00' } })).id;
});

const periodoValido = () => ({ montoMensual: 90000, vigenciaDesde: mesActual() + '-01', vigenciaHasta: finDeMes(sumarMeses(mesActual(), 2)) });
const turno = (inicio: Date, monto: number, estado: 'CONFIRMADA' | 'ESPERANDO_SENA' | 'COMPLETADA' = 'CONFIRMADA') =>
  getPrisma().reserva.create({ data: {
    canchaId, clienteId, estado, esContacto: false, monto, montoLista: monto, turnoFijoId: fijoId,
    fechaInicio: inicio, fechaFin: new Date(inicio.getTime() + 3600000),
  } });
const enDias = (n: number) => new Date(Date.now() + n * 86400000);

describe('pasar un fijo existente a cobro por mes', () => {
  it('un fijo que cobra por semana pasa a cobrar por mes con su período', async () => {
    const r = await turnoFijoService.editar(fijoId, periodoValido());
    expect(Number(r.montoMensual)).toBe(90000);
    const meses = (await turnoFijoMesesService.meses(fijoId, { desde: mesActual(), hasta: sumarMeses(mesActual(), 3) })).meses;
    expect(meses.map((m) => m.mes)).toEqual([mesActual(), sumarMeses(mesActual(), 1), sumarMeses(mesActual(), 2)]);
    for (const m of meses) expect(m).toMatchObject({ monto: 90000, pagado: 0, saldo: 90000 });
  });

  it('por HTTP: PATCH /turnos-fijos/:id con el valor mensual y el período', async () => {
    const res = await auth(supertest(app).patch(`/turnos-fijos/${fijoId}`)).send(periodoValido());
    expect(res.status).toBe(200);
    expect(Number(res.body.montoMensual)).toBe(90000);
  });

  it('el mes en curso cuenta como deuda (los cobros por semana de antes no se descuentan), los futuros no', async () => {
    await turnoFijoService.editar(fijoId, periodoValido());
    const lista = await turnoFijoService.list();
    expect(lista.find((f) => f.id === fijoId)!.deudaMensual).toEqual({ monto: 90000, meses: 1 });
  });

  it('exige el período: sin él no se puede cobrar por mes', async () => {
    await expect(turnoFijoService.editar(fijoId, { montoMensual: 90000 })).rejects.toThrow(/necesita su período/);
  });

  it('el primer mes tiene que ser el actual o uno futuro (los meses que pasaron se cobraron por semana)', async () => {
    await expect(turnoFijoService.editar(fijoId, { ...periodoValido(), vigenciaDesde: sumarMeses(mesActual(), -2) + '-01' })).rejects.toThrow(/este mes o después/);
    // y no deja nada a medias
    expect((await getPrisma().turnoFijo.findUniqueOrThrow({ where: { id: fijoId } })).montoMensual).toBeNull();
  });

  it('un fijo con abono no pasa directo: primero a cobro por semana', async () => {
    await getPrisma().turnoFijo.update({ where: { id: fijoId }, data: { montoAbono: 50000, vigenciaDesde: new Date(mesActual() + '-01T00:00:00.000Z'), vigenciaHasta: new Date(finDeMes(mesActual()) + 'T00:00:00.000Z') } });
    await expect(turnoFijoService.editar(fijoId, periodoValido())).rejects.toThrow(/pasalo primero a cobro por semana/);
  });

  it('los turnos que vienen, ya generados y sin cobrar, quedan en $0 (pagan el mes); lo ya cobrado no se toca', async () => {
    const sinCobrar = await turno(enDias(3), 30000);
    const esperando = await turno(enDias(10), 30000, 'ESPERANDO_SENA');
    const cobrado = await turno(enDias(17), 30000);
    await getPrisma().cobro.create({ data: { reservaId: cobrado.id, monto: 30000, medio: 'EFECTIVO' } });
    const jugado = await turno(enDias(-5), 30000, 'COMPLETADA');

    await turnoFijoService.editar(fijoId, periodoValido());

    const p = getPrisma();
    for (const id of [sinCobrar.id, esperando.id]) {
      const r = await p.reserva.findUniqueOrThrow({ where: { id } });
      expect([Number(r.monto), Number(r.montoLista)]).toEqual([0, 30000]);
    }
    expect(Number((await p.reserva.findUniqueOrThrow({ where: { id: cobrado.id } })).monto)).toBe(30000);
    expect(Number((await p.reserva.findUniqueOrThrow({ where: { id: jugado.id } })).monto)).toBe(30000);
  });

  it('lo ya cobrado por semana sigue en la caja', async () => {
    const t = await turno(enDias(-5), 30000, 'COMPLETADA');
    await getPrisma().cobro.create({ data: { reservaId: t.id, monto: 30000, medio: 'EFECTIVO' } });
    await turnoFijoService.editar(fijoId, periodoValido());
    expect(await getPrisma().cobro.count({ where: { reservaId: t.id } })).toBe(1);
  });
});
