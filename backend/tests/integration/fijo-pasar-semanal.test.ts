import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { turnoFijoSemanasService } from '../../src/services/turnoFijo.semanas.js';

let app: any; let token: string; let canchaId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  canchaId = (await getPrisma().cancha.create({ data: { nombre: 'Pádel 1', tipo: 'padel', precioHora: 30000, precioHoraPico: 30000 } })).id;
});

const auth = (r: supertest.Test) => r.set('authorization', `Bearer ${token}`);
// Miércoles de mayo de 2030 (el 1 es miércoles).
async function fijoConAbono() {
  const res = await auth(supertest(app).post('/turnos-fijos')).send({
    canchaId, clienteNombre: 'Ana', whatsapp: '1136620274', diaSemana: 3, horaInicio: '20:00', horaFin: '21:00',
    vigenciaDesde: '2030-05-01', vigenciaHasta: '2030-05-31', montoAbono: 120000, medioAbono: 'EFECTIVO', montoPagado: 50000,
  });
  expect(res.status).toBe(201);
  return res.body.id as string;
}
const sumaCobros = async () => Number((await getPrisma().cobro.aggregate({ _sum: { monto: true } }))._sum.monto ?? 0);

describe('pasar un fijo con abono a cobro por semana', () => {
  it('saca el abono, deja el período y conserva lo ya cobrado en la caja', async () => {
    const id = await fijoConAbono();
    const antes = await sumaCobros();
    const res = await auth(supertest(app).post(`/turnos-fijos/${id}/cobro-semanal`));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id, montoAbono: null, cobrosConservados: 1 });

    const fijo = await getPrisma().turnoFijo.findUniqueOrThrow({ where: { id } });
    expect(fijo.montoAbono).toBeNull();
    expect(fijo.vigenciaDesde?.toISOString().slice(0, 10)).toBe('2030-05-01');
    expect(fijo.vigenciaHasta?.toISOString().slice(0, 10)).toBe('2030-05-31');
    const cobros = await getPrisma().cobro.findMany({ where: { turnoFijoId: id } });
    expect(cobros).toHaveLength(1);
    expect(cobros[0].origen).toBe('ABONO');
    expect(await sumaCobros()).toBe(antes);
  });

  it('después de pasarlo, sus semanas ya se pueden cobrar', async () => {
    const id = await fijoConAbono();
    expect((await turnoFijoSemanasService.semanas(id, { desde: '2030-05-01', hasta: '2030-05-31' })).semanas[0].abono).toBe(true);
    await auth(supertest(app).post(`/turnos-fijos/${id}/cobro-semanal`));
    const s = (await turnoFijoSemanasService.semanas(id, { desde: '2030-05-01', hasta: '2030-05-31' })).semanas;
    expect(s).toHaveLength(5);
    // Las semanas que cubría el abono ya pagado no quedan como deuda a precio de cancha: salen sin monto.
    expect(s.map((x) => x.monto)).toEqual([0, 0, 0, 0, 0]);
    expect(s[0]).toMatchObject({ abono: false });
    await expect(turnoFijoSemanasService.fijarMonto(id, '2030-05-08', 65000)).resolves.toMatchObject({ monto: 65000 });
  });

  it('un fijo que ya cobra por semana da 422', async () => {
    const id = (await getPrisma().turnoFijo.create({ data: { canchaId, clienteNombre: 'Beto', whatsapp: '+5491155550000', diaSemana: 3, horaInicio: '20:00', horaFin: '21:00' } })).id;
    const res = await auth(supertest(app).post(`/turnos-fijos/${id}/cobro-semanal`));
    expect(res.status).toBe(422);
    expect(res.body.error.message).toMatch(/ya cobra por semana/);
  });

  it('un fijo inexistente o desactivado da 404; sin sesión da 401', async () => {
    expect((await auth(supertest(app).post('/turnos-fijos/nope/cobro-semanal'))).status).toBe(404);
    const id = await fijoConAbono();
    await getPrisma().turnoFijo.update({ where: { id }, data: { activo: false } });
    expect((await auth(supertest(app).post(`/turnos-fijos/${id}/cobro-semanal`))).status).toBe(404);
    expect((await supertest(app).post(`/turnos-fijos/${id}/cobro-semanal`)).status).toBe(401);
  });
});
