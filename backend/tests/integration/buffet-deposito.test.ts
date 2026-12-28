import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import supertest from 'supertest';
import { setupTestDb, teardownTestDb, resetTables, getPrisma } from '../helpers/db.js';
import { signAdminToken } from '../../src/services/auth.service.js';

/**
 * Depósito: la mercadería llega al depósito (ej. un camión) y desde ahí se va pasando a cada mostrador.
 * `stock` sigue siendo lo que está en los mostradores (el total del complejo menos el depósito).
 */
let app: any; let token: string; let tokenRecep: string; let cocaId: string; let aguaId: string;
beforeAll(async () => { await setupTestDb(); const { buildApp } = await import('../../src/app.js'); app = buildApp(); });
afterAll(teardownTestDb);
beforeEach(async () => {
  await resetTables();
  const a = await getPrisma().adminUser.create({ data: { email: 'a@b.com', nombre: 'Admin', passwordHash: 'x' } });
  token = signAdminToken({ adminId: a.id, email: a.email, rol: 'ADMIN' });
  const r = await getPrisma().adminUser.create({ data: { email: 'r@b.com', nombre: 'Recep', passwordHash: 'x', rol: 'RECEPCIONISTA' } });
  tokenRecep = signAdminToken({ adminId: r.id, email: r.email, rol: 'RECEPCIONISTA' });
  cocaId = (await getPrisma().productoBuffet.create({ data: { nombre: 'Coca', precio: 2000, stock: 10 } })).id;
  aguaId = (await getPrisma().productoBuffet.create({ data: { nombre: 'Agua', precio: 1000, stock: 0 } })).id;
});
const auth = (r: supertest.Test, t = token) => r.set('authorization', `Bearer ${t}`);
const ingresar = (items: { productoId: string; cantidad: number }[], extra: Record<string, unknown> = {}) =>
  auth(supertest(app).post('/buffet/deposito/ingresos')).send({ items, ...extra });
const trasladar = (mostradorId: string, items: { productoId: string; cantidad: number }[]) =>
  auth(supertest(app).post('/buffet/deposito/traslados')).send({ mostradorId, items });
const prod = (id: string) => getPrisma().productoBuffet.findUniqueOrThrow({ where: { id } });

describe('depósito: ingreso de mercadería', () => {
  it('es solo del administrador', async () => {
    expect((await auth(supertest(app).post('/buffet/deposito/ingresos'), tokenRecep).send({ items: [{ productoId: cocaId, cantidad: 1 }] })).status).toBe(403);
    expect((await auth(supertest(app).post('/buffet/deposito/traslados'), tokenRecep).send({})).status).toBe(403);
    expect((await auth(supertest(app).get('/buffet/deposito/movimientos'), tokenRecep)).status).toBe(403);
    expect((await supertest(app).post('/buffet/deposito/ingresos').send({})).status).toBe(401);
  });

  it('un camión con varios productos entra al depósito y NO toca lo que hay en los mostradores', async () => {
    const r = await ingresar([{ productoId: cocaId, cantidad: 48 }, { productoId: aguaId, cantidad: 24 }], { nota: 'Camión de bebidas' });
    expect(r.status).toBe(200);
    expect(await prod(cocaId)).toMatchObject({ stockDeposito: 48, stock: 10 });
    expect(await prod(aguaId)).toMatchObject({ stockDeposito: 24, stock: 0 });
  });

  it('ingresos sucesivos suman', async () => {
    await ingresar([{ productoId: cocaId, cantidad: 10 }]);
    await ingresar([{ productoId: cocaId, cantidad: 5 }]);
    expect((await prod(cocaId)).stockDeposito).toBe(15);
  });

  it('es todo o nada: si una línea es inválida no entra ninguna', async () => {
    const r = await ingresar([{ productoId: cocaId, cantidad: 10 }, { productoId: 'no-existe', cantidad: 5 }]);
    expect(r.status).toBe(404);
    expect((await prod(cocaId)).stockDeposito).toBe(0);
  });

  it('rechaza cantidades inválidas y listas vacías', async () => {
    expect((await ingresar([{ productoId: cocaId, cantidad: 0 }])).status).toBe(400);
    expect((await ingresar([{ productoId: cocaId, cantidad: -3 }])).status).toBe(400);
    expect((await ingresar([{ productoId: cocaId, cantidad: 1.5 }])).status).toBe(400);
    expect((await ingresar([])).status).toBe(400);
  });
});

describe('depósito: pasar a un mostrador', () => {
  beforeEach(async () => { await ingresar([{ productoId: cocaId, cantidad: 30 }, { productoId: aguaId, cantidad: 12 }]); });

  it('al principal: baja el depósito y sube el stock del mostrador', async () => {
    const r = await trasladar('mostrador-principal', [{ productoId: cocaId, cantidad: 10 }]);
    expect(r.status).toBe(200);
    expect(await prod(cocaId)).toMatchObject({ stockDeposito: 20, stock: 20 });
  });

  it('al secundario: además le asigna el cupo y deja la entrega registrada', async () => {
    const r = await trasladar('mostrador-secundario', [{ productoId: cocaId, cantidad: 8 }]);
    expect(r.status).toBe(200);
    expect(await prod(cocaId)).toMatchObject({ stockDeposito: 22, stock: 18 });
    const cupo = await getPrisma().stockMostrador.findUnique({ where: { mostradorId_productoId: { mostradorId: 'mostrador-secundario', productoId: cocaId } } });
    expect(cupo?.cantidad).toBe(8);
    const entregas = await getPrisma().entregaMostrador.findMany({ where: { mostradorId: 'mostrador-secundario' }, include: { lineas: true } });
    expect(entregas).toHaveLength(1);
    expect(entregas[0].lineas).toMatchObject([{ productoId: cocaId, cantidad: 8 }]);
  });

  it('al tercero: solo productos de su catálogo', async () => {
    const propio = await getPrisma().productoBuffet.create({ data: { nombre: 'Gaseosa tercero', precio: 1500, stock: 0, mostradorId: 'mostrador-tercero', stockDeposito: 6 } });
    expect((await trasladar('mostrador-tercero', [{ productoId: propio.id, cantidad: 4 }])).status).toBe(200);
    expect(await prod(propio.id)).toMatchObject({ stockDeposito: 2, stock: 4 });
    // un producto del general no se puede mandar al tercero, ni uno del tercero al principal
    expect((await trasladar('mostrador-tercero', [{ productoId: cocaId, cantidad: 1 }])).status).toBe(422);
    expect((await trasladar('mostrador-principal', [{ productoId: propio.id, cantidad: 1 }])).status).toBe(422);
  });

  it('no se puede pasar más de lo que hay en el depósito', async () => {
    const r = await trasladar('mostrador-principal', [{ productoId: cocaId, cantidad: 31 }]);
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/Coca.*30/);
    expect(await prod(cocaId)).toMatchObject({ stockDeposito: 30, stock: 10 });
  });

  it('es todo o nada: si la segunda línea no alcanza, la primera tampoco se pasa', async () => {
    const r = await trasladar('mostrador-secundario', [{ productoId: cocaId, cantidad: 5 }, { productoId: aguaId, cantidad: 99 }]);
    expect(r.status).toBe(422);
    expect(await prod(cocaId)).toMatchObject({ stockDeposito: 30, stock: 10 });
    expect(await getPrisma().stockMostrador.count()).toBe(0);
    expect(await getPrisma().entregaMostrador.count()).toBe(0);
  });

  it('dos traslados a la vez no pueden pasar más de lo que hay', async () => {
    const [a, b] = await Promise.all([
      trasladar('mostrador-principal', [{ productoId: cocaId, cantidad: 20 }]),
      trasladar('mostrador-principal', [{ productoId: cocaId, cantidad: 20 }]),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    expect(await prod(cocaId)).toMatchObject({ stockDeposito: 10, stock: 30 });
  });

  it('un mostrador inexistente da 404', async () => {
    expect((await trasladar('mostrador-fantasma', [{ productoId: cocaId, cantidad: 1 }])).status).toBe(404);
  });
});

describe('depósito: historial y conteo', () => {
  it('registra cada ingreso y traslado, del más nuevo al más viejo', async () => {
    await ingresar([{ productoId: cocaId, cantidad: 30 }], { nota: 'Camión' });
    await trasladar('mostrador-secundario', [{ productoId: cocaId, cantidad: 8 }]);
    const l = (await auth(supertest(app).get('/buffet/deposito/movimientos'))).body;
    expect(l).toHaveLength(2);
    expect(l[0]).toMatchObject({ tipo: 'TRASLADO', producto: 'Coca', cantidad: -8, destino: 'Secundario' });
    expect(l[1]).toMatchObject({ tipo: 'INGRESO', producto: 'Coca', cantidad: 30, nota: 'Camión' });
  });

  it('el conteo físico fija la cantidad exacta del depósito y deja rastro', async () => {
    await ingresar([{ productoId: cocaId, cantidad: 30 }]);
    const r = await auth(supertest(app).post(`/buffet/productos/${cocaId}/ajustar-deposito`)).send({ cantidad: 27, motivo: 'Se rompieron 3' });
    expect(r.status).toBe(200);
    expect((await prod(cocaId)).stockDeposito).toBe(27);
    const l = (await auth(supertest(app).get('/buffet/deposito/movimientos'))).body;
    expect(l[0]).toMatchObject({ tipo: 'AJUSTE', cantidad: -3, nota: 'Se rompieron 3' });
    expect((await auth(supertest(app).post(`/buffet/productos/${cocaId}/ajustar-deposito`)).send({ cantidad: -1 })).status).toBe(400);
  });
});

describe('depósito en el catálogo y en los avisos', () => {
  it('un producto nuevo puede nacer con mercadería en el depósito', async () => {
    const r = await auth(supertest(app).post('/buffet/productos')).send({ nombre: 'Fanta', precio: 2000, stockDeposito: 40 });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ stock: 0, stockDeposito: 40 });
    const l = (await auth(supertest(app).get('/buffet/deposito/movimientos'))).body;
    expect(l[0]).toMatchObject({ tipo: 'INGRESO', producto: 'Fanta', cantidad: 40 });
  });

  it('el listado del catálogo trae lo que hay en el depósito', async () => {
    await ingresar([{ productoId: cocaId, cantidad: 7 }]);
    const l = (await auth(supertest(app).get('/buffet/productos'))).body;
    expect(l.find((p: any) => p.id === cocaId)).toMatchObject({ stock: 10, stockDeposito: 7 });
  });

  it('la botonera del mostrador no recibe lo que hay en el depósito', async () => {
    await getPrisma().productoBuffet.update({ where: { id: cocaId }, data: { enBotonera: true, stockDeposito: 7 } });
    const { buffetProductoService } = await import('../../src/services/buffetProducto.service.js');
    const b = await buffetProductoService.listBotonera();
    expect(b[0]).not.toHaveProperty('stockDeposito');
  });

  it('el aviso de stock bajo cuenta también lo que hay en el depósito (no avisa si hay para reponer)', async () => {
    await getPrisma().productoBuffet.update({ where: { id: cocaId }, data: { stock: 2, stockMinimo: 5 } });
    const { notificacionPanelService } = await import('../../src/services/notificacionPanel.service.js');
    const avisos = async () => (await notificacionPanelService.listar()).items.filter((n: any) => /Coca/.test(n.detalle ?? ''));
    expect(await avisos()).toHaveLength(1);
    await ingresar([{ productoId: cocaId, cantidad: 40 }]);
    expect(await avisos()).toHaveLength(0);
  });
});

describe('depósito: devolver de un mostrador al depósito', () => {
  const devolver = (mostradorId: string, items: { productoId: string; cantidad: number }[]) =>
    auth(supertest(app).post('/buffet/deposito/devoluciones')).send({ mostradorId, items });
  const cupo = async (mostradorId: string, productoId: string) =>
    (await getPrisma().stockMostrador.findUnique({ where: { mostradorId_productoId: { mostradorId, productoId } } }))?.cantidad ?? 0;

  it('es solo del administrador', async () => {
    expect((await auth(supertest(app).post('/buffet/deposito/devoluciones'), tokenRecep).send({})).status).toBe(403);
  });

  it('del principal: baja el stock y sube el depósito', async () => {
    const r = await devolver('mostrador-principal', [{ productoId: cocaId, cantidad: 4 }]);
    expect(r.status).toBe(200);
    expect(await prod(cocaId)).toMatchObject({ stock: 6, stockDeposito: 4 });
  });

  it('del principal no se puede sacar lo que está asignado al secundario', async () => {
    await getPrisma().stockMostrador.create({ data: { mostradorId: 'mostrador-secundario', productoId: cocaId, cantidad: 7 } });
    // stock 10, 7 asignados al secundario: al principal le quedan 3
    const r = await devolver('mostrador-principal', [{ productoId: cocaId, cantidad: 4 }]);
    expect(r.status).toBe(422);
    expect(r.body.error.message).toMatch(/solo hay 3 de Coca/);
    expect((await devolver('mostrador-principal', [{ productoId: cocaId, cantidad: 3 }])).status).toBe(200);
    expect(await prod(cocaId)).toMatchObject({ stock: 7, stockDeposito: 3 });
  });

  it('del secundario: baja su cupo y el stock total, y deja la devolución registrada', async () => {
    await getPrisma().stockMostrador.create({ data: { mostradorId: 'mostrador-secundario', productoId: cocaId, cantidad: 6 } });
    const r = await devolver('mostrador-secundario', [{ productoId: cocaId, cantidad: 4 }]);
    expect(r.status).toBe(200);
    expect(await cupo('mostrador-secundario', cocaId)).toBe(2);
    expect(await prod(cocaId)).toMatchObject({ stock: 6, stockDeposito: 4 });
    const e = await getPrisma().entregaMostrador.findMany({ where: { mostradorId: 'mostrador-secundario' }, include: { lineas: true } });
    expect(e.flatMap((x) => x.lineas)).toMatchObject([{ productoId: cocaId, cantidad: -4 }]);
  });

  it('del secundario no puede devolver más de lo que tiene', async () => {
    await getPrisma().stockMostrador.create({ data: { mostradorId: 'mostrador-secundario', productoId: cocaId, cantidad: 2 } });
    const r = await devolver('mostrador-secundario', [{ productoId: cocaId, cantidad: 3 }]);
    expect(r.status).toBe(422);
    expect(await prod(cocaId)).toMatchObject({ stock: 10, stockDeposito: 0 });
  });

  it('del tercero: solo productos suyos', async () => {
    const propio = await getPrisma().productoBuffet.create({ data: { nombre: 'Gaseosa tercero', precio: 1500, stock: 5, mostradorId: 'mostrador-tercero' } });
    expect((await devolver('mostrador-tercero', [{ productoId: propio.id, cantidad: 2 }])).status).toBe(200);
    expect(await prod(propio.id)).toMatchObject({ stock: 3, stockDeposito: 2 });
    expect((await devolver('mostrador-tercero', [{ productoId: cocaId, cantidad: 1 }])).status).toBe(422);
  });

  it('es todo o nada y queda en el historial', async () => {
    const r = await devolver('mostrador-principal', [{ productoId: cocaId, cantidad: 2 }, { productoId: aguaId, cantidad: 5 }]);
    expect(r.status).toBe(422);
    expect(await prod(cocaId)).toMatchObject({ stock: 10, stockDeposito: 0 });
    await devolver('mostrador-principal', [{ productoId: cocaId, cantidad: 2 }]);
    const l = (await auth(supertest(app).get('/buffet/deposito/movimientos'))).body;
    expect(l[0]).toMatchObject({ tipo: 'DEVOLUCION', producto: 'Coca', cantidad: 2, destino: 'Principal' });
  });
});
