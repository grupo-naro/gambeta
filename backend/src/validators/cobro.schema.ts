import { z } from 'zod';

const empty = z.looseObject({});
const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const crearCobroSchema = z.object({
  body: z.object({
    monto: z.number().positive(),
    medio: z.enum(['EFECTIVO', 'TRANSFERENCIA']),
  }),
  query: empty,
  params: z.object({ id: z.string().min(1) }),
});

// Cobros de un bloqueo. En un entrenamiento recurrente cada cobro es de un mes ('YYYY-MM').
const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (YYYY-MM)');
export const crearCobroBloqueoSchema = z.object({
  // `mes`: un mes de un entrenamiento (la academia). `fecha`: una semana de un bloqueo recurrente que no lo es.
  body: z.object({ monto: z.number().positive(), medio: z.enum(['EFECTIVO', 'TRANSFERENCIA']), mes: ym.optional(), fecha: ymd.optional() }),
  query: empty,
  params: z.object({ id: z.string().min(1) }),
});
// El monto de un mes de una clase de academia, o el mismo monto para varios meses (hasta 24, sin repetir).
export const montoMesSchema = z.object({
  body: z.object({ monto: z.number().nonnegative().max(99999999.99) }),
  query: empty,
  params: z.object({ id: z.string().min(1), mes: ym }),
});
export const montoVariosMesesSchema = z.object({
  body: z.object({
    meses: z.array(ym).min(1).max(24).refine((a) => new Set(a).size === a.length, { message: 'Hay meses repetidos' }),
    monto: z.number().nonnegative().max(99999999.99),
  }),
  query: empty,
  params: z.object({ id: z.string().min(1) }),
});
export const cobroMesFijoSchema = z.object({
  body: z.object({ monto: z.number().positive(), medio: z.enum(['EFECTIVO', 'TRANSFERENCIA']) }),
  query: empty,
  params: z.object({ id: z.string().min(1), mes: ym }),
});
export const cobrosBloqueoSchema = z.object({
  body: z.unknown(),
  query: z.object({ mes: ym.optional() }),
  params: z.object({ id: z.string().min(1) }),
});
export const mesesBloqueoSchema = z.object({
  body: z.unknown(),
  query: z.object({ desde: ym.optional(), hasta: ym.optional() }),
  params: z.object({ id: z.string().min(1) }),
});

export const cajaSchema = z.object({
  query: z.object({ desde: ymd.optional(), hasta: ymd.optional() }),
  body: z.unknown(),
  params: empty,
});

// Semanas de un bloqueo recurrente o de un turno fijo: el periodo a mirar y el monto de una semana.
export const semanasSchema = z.object({
  body: z.unknown(),
  query: z.object({ desde: ymd.optional(), hasta: ymd.optional() }),
  params: z.object({ id: z.string().min(1) }),
});
export const montoSemanaSchema = z.object({
  body: z.object({ monto: z.number().nonnegative().max(99999999.99) }),
  query: empty,
  params: z.object({ id: z.string().min(1), fecha: ymd }),
});
// El mismo monto para varias semanas de una vez (hasta 60, sin repetir).
export const montoVariasSemanasSchema = z.object({
  body: z.object({
    fechas: z.array(ymd).min(1).max(60).refine((a) => new Set(a).size === a.length, { message: 'Hay fechas repetidas' }),
    monto: z.number().nonnegative().max(99999999.99),
  }),
  query: empty,
  params: z.object({ id: z.string().min(1) }),
});
export const cobroSemanaFijoSchema = z.object({
  body: z.object({ monto: z.number().positive(), medio: z.enum(['EFECTIVO', 'TRANSFERENCIA']) }),
  query: empty,
  params: z.object({ id: z.string().min(1), fecha: ymd }),
});
