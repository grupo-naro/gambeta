import { z } from 'zod';
const empty = z.looseObject({});
const ym = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Mes inválido (YYYY-MM)');
// Los pagos son Cobros (Decimal(10,2)): el canon no puede superar lo que un cobro admite.
const monto = z.coerce.number().positive().max(99999999.99);
const texto = (max: number) => z.string().trim().max(max);

const campos = {
  nombre: z.string().trim().min(1, 'Poné el nombre del sponsor').max(120),
  contacto: texto(200).nullable().optional(),
  descripcion: texto(500).nullable().optional(),
  montoMensual: monto,
  diaVencimiento: z.coerce.number().int().min(1, 'El día va de 1 a 28').max(28, 'El día va de 1 a 28'),
  desde: ym,
  hasta: ym.nullable().optional(),
};
const finDespuesDeInicio = (b: { desde?: string; hasta?: string | null }) => !b.desde || !b.hasta || b.hasta >= b.desde;

export const crearSponsorSchema = z.object({
  body: z.object(campos).refine(finDespuesDeInicio, { message: 'El fin del contrato no puede ser anterior al inicio', path: ['hasta'] }),
  query: empty, params: empty,
});
export const editarSponsorSchema = z.object({
  body: z.object({
    nombre: campos.nombre.optional(), contacto: campos.contacto, descripcion: campos.descripcion,
    montoMensual: campos.montoMensual.optional(), diaVencimiento: campos.diaVencimiento.optional(),
    desde: campos.desde.optional(), hasta: campos.hasta,
  }).refine((b) => Object.keys(b).length > 0, { message: 'No hay nada para editar' })
    .refine(finDespuesDeInicio, { message: 'El fin del contrato no puede ser anterior al inicio', path: ['hasta'] }),
  query: empty, params: z.object({ id: z.string().min(1) }),
});
export const idSponsorSchema = z.object({ body: z.unknown(), query: empty, params: z.object({ id: z.string().min(1) }) });
export const mesesSponsorSchema = z.object({
  body: z.unknown(), query: z.object({ desde: ym.optional(), hasta: ym.optional() }),
  params: z.object({ id: z.string().min(1) }),
});
export const montoMesSponsorSchema = z.object({
  body: z.object({ monto: z.coerce.number().min(0).max(99999999.99) }), query: empty,
  params: z.object({ id: z.string().min(1), mes: ym }),
});
export const montoVariosMesesSponsorSchema = z.object({
  body: z.object({
    meses: z.array(ym).min(1).max(24).refine((a) => new Set(a).size === a.length, { message: 'Hay meses repetidos' }),
    monto: z.number().nonnegative().max(99999999.99),
  }),
  query: empty, params: z.object({ id: z.string().min(1) }),
});
export const cobroMesSponsorSchema = z.object({
  body: z.object({ monto: z.number().positive(), medio: z.enum(['EFECTIVO', 'TRANSFERENCIA']) }), query: empty,
  params: z.object({ id: z.string().min(1), mes: ym }),
});
