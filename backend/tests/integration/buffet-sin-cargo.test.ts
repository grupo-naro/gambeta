import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { buffetCajaService } from '../../src/services/buffetCaja.service.js';
import { buffetSinCargoService } from '../../src/services/buffetSinCargo.service.js';
import { buffetConciliacionService } from '../../src/services/buffetConciliacion.service.js';

const PRINCIPAL = 'mostrador-principal';
let app: any; let token: string; let tokenRecep: string; let coca: string; let paleta: string;
beforeAll(async () => { process.env.BUFFET_API_KEY = 'buffet-key-de-prueba-1234567890'; await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const p = getPrisma();
  const a = await p.adminUser.create({ data: { email: 'admin@test.com', passwordHash: 'x', nombre: 'Admin', rol: 'ADMIN' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  const r = await p.adminUser.create({ data: { email: 'r@test.com', passwordHash: 'x', nombre: 'Recep', rol: 'RECEPCIONISTA' } });
  tokenRecep = signAdminToken({ adminId: r.id, email: r.email, rol: 'RECEPCIONISTA' });
  coca = (await p.productoBuffet.create({ data: { nombre: 'Coca', precio: 1500, costo: 900, stock: 20 } })).id;
  paleta = (await p.productoBuffet.create({ data: { nombre: 'Paleta', precio: 120000, costo: 80000, categoria: 'ACCESORIO', stock: 3 } })).id;
});
const auth = (r: any, t = token) => r.set('authorization', `Bearer ${t}`);
const dar = (o: Record<string, unknown> = {}) => buffetSinCargoService.registrar({
  mostradorId: PRINCIPAL, uid: 'u' + Math.random(), motivo: 'CORTESIA', items: [{ productoId: coca, cantidad: 2 }], ...o,
} as any);

describe('consumo sin cargo', () => {
  it('baja el stock, no suma a la caja y guarda precio y costo del momento', async () => {
    await buffetCajaService.abrir(PRINCIPAL);
    await dar({ destinatario: 'Equipo rival', nota: 'Final del torneo' });
    expect((await getPrisma().productoBuffet.findUniqueOrThrow({ where: { id: coca } })).stock).toBe(18);
    expect((await buffetCajaService.actual(PRINCIPAL))!.totalMonto).toBe(0);
    const [c] = await getPrisma().consumoSinCargo.findMany({ include: { lineas: true } });
    expect(c).toMatchObject({ motivo: 'CORTESIA', destinatario: 'Equipo rival', nota: 'Final del torneo', mostradorId: PRINCIPAL });
    expect(c.lineas[0]).toMatchObject({ cantidad: 2 });
    expect([Number(c.lineas[0].precioUnit), Number(c.lineas[0].costoUnit)]).toEqual([1500, 900]);
  });

  it('necesita caja abierta y un carrito con algo', async () => {
    await expect(dar()).rejects.toThrow(/caja abierta/);
    await buffetCajaService.abrir(PRINCIPAL);
    await expect(dar({ items: [] })).rejects.toThrow(/vacío/);
  });

  it('un puesto con cupo no puede entregar lo que no tiene asignado', async () => {
    const sec = await getPrisma().mostrador.findFirstOrThrow({ where: { tipo: 'SECUNDARIO' } });
    await buffetCajaService.abrir(sec.id);
    await expect(buffetSinCargoService.registrar({ mostradorId: sec.id, uid: 'z', motivo: 'REGALO', items: [{ productoId: coca, cantidad: 1 }] } as any)).rejects.toThrow(/stock asignado/);
    expect(await getPrisma().consumoSinCargo.count()).toBe(0);
    expect((await getPrisma().productoBuffet.findUniqueOrThrow({ where: { id: coca } })).stock).toBe(20);
  });

  it('el mismo uid no se registra dos veces (reintento)', async () => {
    await buffetCajaService.abrir(PRINCIPAL);
    await dar({ uid: 'igual' }); await dar({ uid: 'igual' });
    expect(await getPrisma().consumoSinCargo.count()).toBe(1);
    expect((await getPrisma().productoBuffet.findUniqueOrThrow({ where: { id: coca } })).stock).toBe(18);
  });

  it('el cierre informa lo entregado sin cargo, a precio y a costo', async () => {
    await buffetCajaService.abrir(PRINCIPAL);
    await dar(); await dar({ motivo: 'PERSONAL', items: [{ productoId: paleta, cantidad: 1 }] });
    const c = await buffetCajaService.cerrar(PRINCIPAL);
    expect(c).toMatchObject({ sinCargoUnidades: 3, sinCargoValor: 3000 + 120000, sinCargoCosto: 1800 + 80000, totalMonto: 0 });
  });

  it('cuenta como consumido en la conciliación del puesto', async () => {
    const p = getPrisma();
    const sec = await p.mostrador.findFirstOrThrow({ where: { tipo: 'SECUNDARIO' } });
    await p.stockMostrador.create({ data: { mostradorId: sec.id, productoId: coca, cantidad: 10 } });
    await p.entregaMostrador.create({ data: { mostradorId: sec.id, lineas: { create: [{ productoId: coca, cantidad: 10 }] } } });
    await buffetCajaService.abrir(sec.id);
    await buffetSinCargoService.registrar({ mostradorId: sec.id, uid: 's1', motivo: 'REGALO', items: [{ productoId: coca, cantidad: 4 }] } as any);
    const caja = await buffetCajaService.cerrar(sec.id);
    const r = await buffetConciliacionService.pendiente(caja.id);
    expect(r.find((l: any) => l.productoId === coca)).toMatchObject({ entregado: 10, vendido: 4, esperado: 6 });
  });

  describe('API', () => {
    it('el reporte del admin filtra por fechas y motivo, y totaliza', async () => {
      await buffetCajaService.abrir(PRINCIPAL);
      await dar({ motivo: 'CORTESIA' }); await dar({ motivo: 'PERSONAL', items: [{ productoId: coca, cantidad: 1 }] });
      const hoy = new Date().toISOString().slice(0, 10);
      const todo = await auth(supertest(app).get(`/buffet/sin-cargo?desde=${hoy}&hasta=${hoy}`));
      expect(todo.status).toBe(200);
      expect(todo.body.resumen).toMatchObject({ unidades: 3, valor: 4500, costo: 2700 });
      expect(todo.body.resumen.porMotivo).toEqual(expect.arrayContaining([{ motivo: 'CORTESIA', unidades: 2, valor: 3000 }, { motivo: 'PERSONAL', unidades: 1, valor: 1500 }]));
      expect(todo.body.consumos).toHaveLength(2);
      const solo = await auth(supertest(app).get(`/buffet/sin-cargo?desde=${hoy}&hasta=${hoy}&motivo=PERSONAL`));
      expect(solo.body.consumos).toHaveLength(1);
    });
    it('es solo del administrador', async () => {
      expect((await auth(supertest(app).get('/buffet/sin-cargo?desde=2030-01-01&hasta=2030-01-31'), tokenRecep)).status).toBe(403);
    });
    it('el mostrador lo registra con su clave y valida el motivo', async () => {
      const r = await supertest(app).post('/buffet/sin-cargo').set('x-buffet-key', 'buffet-key-de-prueba-1234567890').send({ uid: 'x', motivo: 'INVENTADO', items: [{ productoId: coca, cantidad: 1 }] });
      expect([400, 401]).toContain(r.status);
    });
  });
});
