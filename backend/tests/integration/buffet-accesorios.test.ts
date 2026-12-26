import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { buffetCajaService } from '../../src/services/buffetCaja.service.js';

const PRINCIPAL = 'mostrador-principal';
let app: any; let token: string;
beforeAll(async () => { process.env.BUFFET_API_KEY = 'buffet-key-de-prueba-1234567890'; await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'admin@test.com', passwordHash: 'x', nombre: 'Admin', rol: 'ADMIN' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
});
const auth = (r: any) => r.set('authorization', `Bearer ${token}`);

describe('accesorios', () => {
  it('un producto es del buffet salvo que se diga que es un accesorio', async () => {
    const a = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Coca', precio: 1500 });
    const b = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Paleta Bullpadel', precio: 120000, costo: 80000, categoria: 'ACCESORIO', stock: 4 });
    expect(a.body.categoria).toBe('BUFFET');
    expect(b.body).toMatchObject({ categoria: 'ACCESORIO', costo: 80000, precio: 120000 });
    const l = await auth(supertest(app).get('/buffet/productos'));
    expect(l.body.find((p: any) => p.nombre === 'Paleta Bullpadel').categoria).toBe('ACCESORIO');
  });

  it('se puede cambiar la categoría y rechaza una inválida', async () => {
    const b = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Pelotas x3', precio: 9000 });
    const u = await auth(supertest(app).patch(`/buffet/productos/${b.body.id}`)).send({ categoria: 'ACCESORIO' });
    expect(u.body.categoria).toBe('ACCESORIO');
    expect((await auth(supertest(app).patch(`/buffet/productos/${b.body.id}`)).send({ categoria: 'OTRA' })).status).toBe(400);
  });

  it('el cierre separa lo de accesorios y calcula la ganancia', async () => {
    const p = getPrisma();
    const coca = await p.productoBuffet.create({ data: { nombre: 'Coca', precio: 1500, costo: 900, stock: 20 } });
    const paleta = await p.productoBuffet.create({ data: { nombre: 'Paleta', precio: 120000, costo: 80000, categoria: 'ACCESORIO', stock: 5 } });
    const agua = await p.productoBuffet.create({ data: { nombre: 'Agua', precio: 1000, stock: 20 } }); // sin costo
    await buffetCajaService.abrir(PRINCIPAL);
    await buffetCajaService.cobrar({ mostradorId: PRINCIPAL, uid: 'v1', medioPago: 'EFECTIVO', montoPagado: 200000, items: [{ productoId: coca.id, cantidad: 2 }, { productoId: paleta.id, cantidad: 1 }, { productoId: agua.id, cantidad: 3 }] });
    const c = await buffetCajaService.cerrar(PRINCIPAL);
    expect(c.totalMonto).toBe(3000 + 120000 + 3000);
    expect(c.totalAccesorios).toBe(120000);
    // Coca: (1500-900)*2 = 1200; paleta: 40000; el agua no tiene costo y no entra.
    expect(c.ganancia).toBe(41200);
    expect(c.unidadesSinCosto).toBe(3);
    expect(c.porProducto.find((l) => l.nombre === 'Paleta')?.categoria).toBe('ACCESORIO');
  });

  it('el cierre sin accesorios los muestra en 0', async () => {
    const coca = await getPrisma().productoBuffet.create({ data: { nombre: 'Coca', precio: 1500, stock: 20 } });
    await buffetCajaService.abrir(PRINCIPAL);
    await buffetCajaService.cobrar({ mostradorId: PRINCIPAL, uid: 'v1', medioPago: 'EFECTIVO', montoPagado: 1500, items: [{ productoId: coca.id, cantidad: 1 }] });
    const c = await buffetCajaService.cerrar(PRINCIPAL);
    expect(c).toMatchObject({ totalAccesorios: 0, ganancia: 0, unidadesSinCosto: 1 });
  });
});
