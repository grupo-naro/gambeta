import { z } from 'zod';
const empty = z.looseObject({});

export const ponerTarifaPartidoSchema = z.object({
  body: z.object({
    // Solo los eventos que se juegan por partido: torneo/liga y cancha abierta.
    motivo: z.enum(['TORNEO', 'CANCHA_ABIERTA'], { message: 'El precio por partido es para torneo/liga o cancha abierta' }),
    tipo: z.string().trim().min(1, 'Elegí el deporte').max(40),
    // 0 = cualquier tamaño de cancha.
    jugadores: z.coerce.number().int().min(0, 'Tamaño inválido').max(30, 'Tamaño inválido'),
    // Decimal(10,2), como cualquier cobro.
    monto: z.coerce.number().positive('Poné un monto mayor a 0').max(99999999.99),
  }),
  query: empty, params: empty,
});
export const idTarifaPartidoSchema = z.object({ body: z.unknown(), query: empty, params: z.object({ id: z.string().min(1) }) });
