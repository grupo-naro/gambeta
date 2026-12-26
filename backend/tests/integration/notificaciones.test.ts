import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { hoyEnTz } from '../../src/utils/tz.js';
import { sumarMeses } from '../../src/utils/meses.js';

let app: any; let token: string; let tokenRecep: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  const r = await getPrisma().adminUser.create({ data: { email: 'r@b.com', nombre: 'Recep', passwordHash: 'x', rol: 'RECEPCIONISTA' } });
  tokenRecep = signAdminToken({ adminId: r.id, email: r.email, rol: 'RECEPCIONISTA' });
});
const auth = (r: supertest.Test, t = token) => r.set('authorization', `Bearer ${t}`);
const get = (t = token) => auth(supertest(app).get('/notificaciones'), t);
const hoyMes = () => hoyEnTz('America/Argentina/Buenos_Aires').slice(0, 7);
const sponsor = (extra: Record<string, unknown> = {}) => getPrisma().sponsor.create({ data: {
  nombre: 'Bebidas Sol', montoMensual: 100000, diaVencimiento: 1, desde: new Date(sumarMeses(hoyMes(), -1) + '-01T00:00:00.000Z'), ...extra,
} as any });
const producto = (nombre: string, stock: number, stockMinimo: number, extra: Record<string, unknown> = {}) =>
  getPrisma().productoBuffet.create({ data: { nombre, precio: 2000, stock, stockMinimo, ...extra } });

describe('notificaciones', () => {
  it('sin nada pendiente: cero notificaciones', async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ total: 0, items: [], porTipo: {} });
  });

  it('solo el administrador', async () => {
    expect((await get(tokenRecep)).status).toBe(403);
    expect((await supertest(app).get('/notificaciones')).status).toBe(401);
  });

  it('avisa los pagos de sponsors vencidos, con el texto listo para mostrar', async () => {
    await sponsor();
    const r = (await get()).body;
    expect(r.total).toBeGreaterThanOrEqual(2); // el mes pasado y el actual (a fin de mes, también el próximo)
    expect(Object.keys(r.porTipo)).toEqual(['SPONSOR']);
    expect(r.items[0]).toMatchObject({ tipo: 'SPONSOR', severidad: 'alta', href: '/sponsors' });
    expect(r.items[0].titulo).toBe('Pago de sponsor vencido');
    expect(r.items[0].detalle).toMatch(/^Bebidas Sol · .+ \d{4} · \$100\.000 · /);
    expect(r.items[0].id).toMatch(/^sponsor:/);
  });

  it('avisa los productos con stock en o por debajo del mínimo, y el agotado es más urgente', async () => {
    await producto('Coca', 3, 5);
    await producto('Agua', 0, 5);
    await producto('Alfajor', 6, 5);       // por encima del mínimo: no avisa
    await producto('Sin mínimo', 0, 0);    // sin mínimo cargado: no avisa
    await producto('Desactivado', 0, 5, { activo: false });
    const r = (await get()).body;
    expect(r.porTipo).toEqual({ STOCK_BAJO: 2 });
    expect(r.items.map((i: any) => [i.severidad, i.titulo])).toEqual([['alta', 'Producto agotado'], ['media', 'Stock bajo']]);
    expect(r.items[0].detalle).toBe('Agua · quedan 0 (mínimo 5)');
    expect(r.items[1].detalle).toBe('Coca · quedan 3 (mínimo 5)');
    expect(r.items[0].href).toBe('/buffet/productos');
  });

  it('junta todos los tipos, lo más urgente primero, y desaparece al resolverse', async () => {
    const mes = new Date(hoyMes() + '-01T00:00:00.000Z');
    const s = await sponsor({ desde: mes, hasta: mes });
    const p = await producto('Coca', 0, 5);
    let r = (await get()).body;
    expect(r.porTipo).toEqual({ SPONSOR: 1, STOCK_BAJO: 1 });
    expect(r.items[0].severidad).toBe('alta'); // el producto agotado va primero
    await getPrisma().productoBuffet.update({ where: { id: p.id }, data: { stock: 50 } });
    await getPrisma().cobro.create({ data: { sponsorId: s.id, sponsorMes: new Date(hoyMes() + '-01T00:00:00.000Z'), monto: 100000, medio: 'EFECTIVO', origen: 'SPONSOR' } });
    r = (await get()).body;
    expect(r.total).toBe(0);
  });
});
