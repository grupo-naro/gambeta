import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/db/client.js';

let prisma: PrismaClient | null = null;

export function getPrisma(): PrismaClient {
  if (!prisma) {
    const adapter = new PrismaPg({ connectionString: process.env['DATABASE_URL'] });
    prisma = new PrismaClient({ adapter });
  }
  return prisma;
}

// Compatibility shims for tests that call these in beforeAll/afterAll.
export async function setupTestDb(): Promise<PrismaClient> {
  return getPrisma();
}

export async function teardownTestDb(): Promise<void> {
  // Container lifecycle is handled by globalSetup — nothing to do here.
}

export async function resetTables(): Promise<void> {
  const p = getPrisma();
  await p.$transaction([
    p.visita.deleteMany(),
    p.sponsorMesMonto.deleteMany(),
    p.cuentaBuffetLinea.deleteMany(),
    p.cuentaBuffet.deleteMany(),
    p.consumoSinCargoLinea.deleteMany(),
    p.consumoSinCargo.deleteMany(),
    p.ventaBuffet.deleteMany(),
    p.entregaMostradorLinea.deleteMany(),
    p.conteoCierreLinea.deleteMany(),
    p.entregaMostrador.deleteMany(),
    p.alquiler.deleteMany(),
    p.articuloAlquiler.deleteMany(),
    p.ticketBuffet.deleteMany(),
    p.cajaBuffet.deleteMany(),
    p.stockMostrador.deleteMany(),
    p.movimientoDeposito.deleteMany(),
    p.productoBuffet.deleteMany(),
    p.mostrador.deleteMany(),
    p.gasto.deleteMany(),
    p.auditLog.deleteMany(),
    p.cobro.deleteMany(),
    p.sponsor.deleteMany(),
    p.tarifaPartido.deleteMany(),
    p.pago.deleteMany(),
    p.reservaSector.deleteMany(),
    p.reserva.deleteMany(),
    p.suscripcion.deleteMany(),
    p.turnoFijoMesMonto.deleteMany(),
    p.turnoFijoExcepcion.deleteMany(),
    p.turnoFijo.deleteMany(),
    p.bloqueoMesMonto.deleteMany(),
    p.bloqueoSemana.deleteMany(),
    p.bloqueo.deleteMany(),
    p.canchaSector.deleteMany(),
    p.horarioDisponible.deleteMany(),
    p.sector.deleteMany(),
    p.cancha.deleteMany(),
    p.canchaGrupo.deleteMany(),
    p.cliente.deleteMany(),
    p.adminUser.deleteMany(),
    p.configuracion.deleteMany(),
    p.mercadoPagoCuenta.deleteMany(),
  ]);
  // La migración crea estos dos mostradores; truncar la tabla entre tests los borra, así que
  // hay que volver a insertarlos con los mismos ids para que el buffet siga teniendo sus dos
  // puestos disponibles.
  await p.mostrador.createMany({
    data: [
      { id: 'mostrador-principal', nombre: 'Principal', tipo: 'PRINCIPAL', pinHash: '' },
      { id: 'mostrador-secundario', nombre: 'Secundario', tipo: 'SECUNDARIO', pinHash: '' },
      { id: 'mostrador-tercero', nombre: 'Tercero', tipo: 'TERCERO', pinHash: '' },
    ],
  });
}
