import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { buffetCajaService } from '../../src/services/buffetCaja.service.js';
import { buffetProductoService } from '../../src/services/buffetProducto.service.js';

const KEY = 'buffet-key-de-prueba-1234567890';
const PRINCIPAL = 'mostrador-principal';
let app: any; let token: string;

beforeAll(async () => { process.env.BUFFET_API_KEY = KEY; await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'admin@test.com', passwordHash: 'x', nombre: 'Admin', rol: 'ADMIN' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
});
const auth = (r: any) => r.set('authorization', `Bearer ${token}`);

describe('costo de los productos del buffet', () => {
  it('se carga al crear y se informa en la lista de admin', async () => {
    const c = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Coca 500', precio: 1500, costo: 900, stock: 10 });
    expect(c.status).toBe(201);
    expect(c.body.costo).toBe(900);
    const l = await auth(supertest(app).get('/buffet/productos'));
    expect(l.body[0]).toMatchObject({ nombre: 'Coca 500', costo: 900 });
  });

  it('un producto sin costo cargado informa null', async () => {
    const c = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Agua', precio: 1000 });
    expect(c.body.costo).toBeNull();
  });

  it('se edita y se puede borrar', async () => {
    const c = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Coca', precio: 1500, costo: 900 });
    const u = await auth(supertest(app).patch(`/buffet/productos/${c.body.id}`)).send({ costo: 1000 });
    expect(u.body.costo).toBe(1000);
    const b = await auth(supertest(app).patch(`/buffet/productos/${c.body.id}`)).send({ costo: null });
    expect(b.body.costo).toBeNull();
  });

  it('no acepta un costo negativo', async () => {
    const c = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Coca', precio: 1500, costo: -1 });
    expect(c.status).toBe(400);
  });

  it('el mostrador no ve el costo en su botonera', async () => {
    await getPrisma().productoBuffet.create({ data: { nombre: 'Coca', precio: 1500, costo: 900, enBotonera: true, stock: 5 } });
    expect(JSON.stringify(await buffetProductoService.listBotonera(PRINCIPAL))).not.toContain('costo');
  });

  it('cada venta guarda el costo de ese momento', async () => {
    const p = await getPrisma().productoBuffet.create({ data: { nombre: 'Coca', precio: 1500, costo: 900, stock: 10 } });
    await buffetCajaService.abrir(PRINCIPAL);
    await buffetCajaService.cobrar({ mostradorId: PRINCIPAL, uid: 'v1', medioPago: 'EFECTIVO', montoPagado: 3000, items: [{ productoId: p.id, cantidad: 2 }] });
    await getPrisma().productoBuffet.update({ where: { id: p.id }, data: { costo: 1200 } });
    await buffetCajaService.cobrar({ mostradorId: PRINCIPAL, uid: 'v2', medioPago: 'EFECTIVO', montoPagado: 1500, items: [{ productoId: p.id, cantidad: 1 }] });
    const ventas = await getPrisma().ventaBuffet.findMany({ orderBy: { creadoEn: 'asc' } });
    expect(ventas.map((v) => Number(v.costoUnit))).toEqual([900, 1200]);
  });

  it('una venta de un producto sin costo guarda null', async () => {
    const p = await getPrisma().productoBuffet.create({ data: { nombre: 'Agua', precio: 1000, stock: 10 } });
    await buffetCajaService.abrir(PRINCIPAL);
    await buffetCajaService.cobrar({ mostradorId: PRINCIPAL, uid: 'v1', medioPago: 'EFECTIVO', montoPagado: 1000, items: [{ productoId: p.id, cantidad: 1 }] });
    expect((await getPrisma().ventaBuffet.findFirstOrThrow()).costoUnit).toBeNull();
  });
});
