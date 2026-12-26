import { z } from 'zod';
import { fechaYmd } from './fecha.field.js';
const empty = z.looseObject({});
const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (YYYY-MM)');
const monto = z.coerce.number().positive().max(9999999999.99);
const cotizacion = z.coerce.number().positive().max(99999999.99);

export const crearGastoSchema = z.object({
  body: z.object({
    fecha: fechaYmd,
    concepto: z.string().trim().min(1, 'Poné en qué se gastó').max(200),
    moneda: z.enum(['ARS', 'USD']),
    monto,
    // Pesos por dólar: obligatoria en dólares, sin sentido en pesos.
    cotizacion: cotizacion.optional(),
  })
    .refine((b) => b.moneda !== 'USD' || b.cotizacion != null, { message: 'Un gasto en dólares necesita la cotización del dólar de compra', path: ['cotizacion'] })
    .refine((b) => b.moneda !== 'ARS' || b.cotizacion == null, { message: 'La cotización solo aplica a gastos en dólares', path: ['cotizacion'] }),
  query: empty, params: empty,
});

// Edición parcial; el servicio valida el resultado (moneda + cotización) contra el gasto actual.
export const editarGastoSchema = z.object({
  body: z.object({
    fecha: fechaYmd.optional(),
    concepto: z.string().trim().min(1).max(200).optional(),
    moneda: z.enum(['ARS', 'USD']).optional(),
    monto: monto.optional(),
    cotizacion: cotizacion.nullable().optional(),
  }).refine((b) => Object.keys(b).length > 0, { message: 'No hay nada para editar' }),
  query: empty, params: z.object({ id: z.string().min(1) }),
});

export const listarGastosSchema = z.object({ body: z.unknown(), query: z.object({ mes: ym }), params: empty });
export const aniosGastosSchema = z.object({ body: z.unknown(), query: z.object({ anio: z.coerce.number().int().min(2000).max(2100) }), params: empty });
export const idGastoSchema = z.object({ body: z.unknown(), query: empty, params: z.object({ id: z.string().min(1) }) });
