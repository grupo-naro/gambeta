import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { bloqueoService } from '../../src/services/bloqueo.service.js';

let adminId: string; let canchaId: string; let claseId: string;
beforeAll(async () => { await setupTestDb(); });
afterAll(teardownTestDb);

const RANGO = { desde: '2030-04', hasta: '2030-06' };
const get = async () => (await bloqueoService.meses(claseId, RANGO)).meses;
const mes = async (m: string) => (await get()).find((x) => x.mes === m)!;

beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  adminId = (await p.adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } })).id;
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
