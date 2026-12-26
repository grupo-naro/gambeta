import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';
import { hoyEnTz } from '../../src/utils/tz.js';

let app: any; let token: string; let recepToken: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  const r = await getPrisma().adminUser.create({ data: { email: 'r@b.com', nombre: 'Recep', passwordHash: 'x', rol: 'RECEPCIONISTA' } });
  recepToken = signAdminToken({ adminId: r.id, email: r.email, rol: 'RECEPCIONISTA' });
});

const TZ = 'America/Argentina/Buenos_Aires';
const hoy = () => hoyEnTz(TZ);
const auth = (r: supertest.Test, t = token) => r.set('authorization', `Bearer ${t}`);
const get = (t = token) => auth(supertest(app).get(`/analytics/resultado?desde=${hoy()}&hasta=${hoy()}`), t);

async function cobro(monto: number, origen: string, extra: Record<string, unknown> = {}) {
  return getPrisma().cobro.create({ data: { monto, medio: 'EFECTIVO', origen, ...extra } as any });
}
async function ticket(mostradorId: string, lineas: { productoId: string; precio: number; costo: number | null; cantidad: number }[]) {
  const caja = await getPrisma().cajaBuffet.create({ data: { mostradorId } });
  const total = lineas.reduce((a, l) => a + l.precio * l.cantidad, 0);
  const t = await getPrisma().ticketBuffet.create({ data: { uid: 'u' + Math.random(), cajaId: caja.id, total, medioPago: 'EFECTIVO', montoPagado: total, vuelto: 0 } });
  for (const l of lineas) await getPrisma().ventaBuffet.create({ data: { ticketId: t.id, productoId: l.productoId, precioUnit: l.precio, costoUnit: l.costo, cantidad: l.cantidad } });
}

describe('analytics: resultado (ingresos, costos y gastos)', () => {
  it('sin movimientos todo es cero', async () => {
    const r = await get();
    expect(r.status).toBe(200);
    expect(r.body.resultado).toBe(0);
    expect(r.body.gastos).toMatchObject({ total: 0, cantidad: 0 });
  });

  it('suma los cobros por concepto, el buffet, resta el costo de la mercadería y los gastos', async () => {
    const p = getPrisma();
    await cobro(30000, 'EVENTO');
    await cobro(50000, 'ABONO');
    await cobro(40000, 'ACADEMIA');
    await cobro(20000, 'SPONSOR');
    const coca = await p.productoBuffet.create({ data: { nombre: 'Coca', precio: 2000, stock: 50 } });
    const paleta = await p.productoBuffet.create({ data: { nombre: 'Paleta', precio: 60000, stock: 5, categoria: 'ACCESORIO' } });
    await ticket('mostrador-principal', [
      { productoId: coca.id, precio: 2000, costo: 1000, cantidad: 10 },      // 20000 vendido, costo 10000
      { productoId: paleta.id, precio: 60000, costo: 40000, cantidad: 1 },   // 60000 vendido, costo 40000
    ]);
    await p.gasto.create({ data: { fecha: new Date(hoy() + 'T00:00:00.000Z'), concepto: 'Luz', moneda: 'ARS', monto: 25000, montoPesos: 25000 } });
    await p.gasto.create({ data: { fecha: new Date(hoy() + 'T00:00:00.000Z'), concepto: 'Redes', moneda: 'USD', monto: 100, cotizacion: 1000, montoPesos: 100000 } });

    const r = (await get()).body;
    expect(r.ingresos.porConcepto).toMatchObject({ eventos: 30000, abonos: 50000, academia: 40000, sponsors: 20000 });
    expect(r.ingresos.canchas).toBe(140000);
    expect(r.ingresos.buffet).toBe(80000);
    expect(r.ingresos.total).toBe(220000);
    expect(r.buffet).toMatchObject({ ventas: 80000, accesorios: 60000, costoMercaderia: 50000, ganancia: 30000, unidadesSinCosto: 0 });
    expect(r.gastos).toMatchObject({ total: 125000, cantidad: 2 });
    expect(r.resultado).toBe(220000 - 50000 - 125000);
  });

  it('avisa las unidades vendidas sin costo cargado y no las cuenta como ganancia', async () => {
    const coca = await getPrisma().productoBuffet.create({ data: { nombre: 'Coca', precio: 2000, stock: 50 } });
    await ticket('mostrador-principal', [{ productoId: coca.id, precio: 2000, costo: null, cantidad: 4 }]);
    const r = (await get()).body;
    expect(r.buffet).toMatchObject({ ventas: 8000, costoMercaderia: 0, ganancia: 0, unidadesSinCosto: 4 });
  });

  it('el mostrador tercero (caja aparte) no entra, y los gastos de otros días tampoco', async () => {
    const p = getPrisma();
    const coca = await p.productoBuffet.create({ data: { nombre: 'Coca', precio: 2000, stock: 50 } });
    await ticket('mostrador-tercero', [{ productoId: coca.id, precio: 2000, costo: 1000, cantidad: 3 }]);
    await p.gasto.create({ data: { fecha: new Date('2020-01-01T00:00:00.000Z'), concepto: 'Viejo', moneda: 'ARS', monto: 999, montoPesos: 999 } });
    const r = (await get()).body;
    expect(r.ingresos.buffet).toBe(0);
    expect(r.gastos.total).toBe(0);
  });

  it('suma lo entregado sin cargo como dato aparte (no es ingreso ni gasto)', async () => {
    const p = getPrisma();
    const coca = await p.productoBuffet.create({ data: { nombre: 'Coca', precio: 2000, stock: 50 } });
    const caja = await p.cajaBuffet.create({ data: { mostradorId: 'mostrador-principal' } });
    const c = await p.consumoSinCargo.create({ data: { uid: 'sc', cajaId: caja.id, mostradorId: 'mostrador-principal', motivo: 'CORTESIA' } });
    await p.consumoSinCargoLinea.create({ data: { consumoId: c.id, productoId: coca.id, cantidad: 2, precioUnit: 2000, costoUnit: 1000 } });
    const r = (await get()).body;
    expect(r.buffet).toMatchObject({ sinCargoValor: 4000, sinCargoCosto: 2000 });
    expect(r.resultado).toBe(0);
  });

  it('solo el administrador', async () => {
    expect((await get(recepToken)).status).toBe(403);
  });
});
