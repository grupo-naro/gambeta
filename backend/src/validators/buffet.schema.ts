import { z } from 'zod';

const empty = z.looseObject({});
const idParam = z.object({ id: z.string().min(1) });

export const crearProductoSchema = z.object({
  body: z.object({
    nombre: z.string().min(1),
    codigoBarra: z.string().min(1).nullable().optional(),
    precio: z.coerce.number().nonnegative(),
    costo: z.coerce.number().nonnegative().max(99999999.99).nullable().optional(),
    categoria: z.enum(['BUFFET', 'ACCESORIO']).optional(),
    stock: z.coerce.number().int().nonnegative().optional(),
    /** Mercadería que llega y se guarda en el depósito en vez de ir a un mostrador. */
    stockDeposito: z.coerce.number().int().nonnegative().optional(),
    stockMinimo: z.coerce.number().int().nonnegative().optional(),
    enBotonera: z.boolean().optional(),
    orden: z.coerce.number().int().optional(),
    activo: z.boolean().optional(),
    /** Catálogo propio (el tercero). Sin esto, el producto es del general. */
    mostradorId: z.string().min(1).nullable().optional(),
  }),
  query: empty, params: empty,
});

export const listarProductosSchema = z.object({
  body: z.unknown(),
  query: z.object({ mostradorId: z.string().min(1).optional() }),
  params: empty,
});

export const actualizarProductoSchema = z.object({
  body: z.object({
    nombre: z.string().min(1).optional(),
    codigoBarra: z.string().min(1).nullable().optional(),
    precio: z.coerce.number().nonnegative().optional(),
    costo: z.coerce.number().nonnegative().max(99999999.99).nullable().optional(),
    categoria: z.enum(['BUFFET', 'ACCESORIO']).optional(),
    stockMinimo: z.coerce.number().int().nonnegative().optional(),
    enBotonera: z.boolean().optional(),
    orden: z.coerce.number().int().optional(),
    activo: z.boolean().optional(),
  }),
  query: empty, params: idParam,
});

export const reponerSchema = z.object({
  body: z.object({ cantidad: z.coerce.number().int().positive() }),
  query: empty, params: idParam,
});

export const ajustarStockSchema = z.object({
  body: z.object({ stock: z.number().int().nonnegative(), motivo: z.string().trim().max(200).optional() }),
  query: empty, params: idParam,
});

export const cobrarSchema = z.object({
  body: z.object({
    uid: z.string().min(1),
    medioPago: z.enum(['EFECTIVO', 'TRANSFERENCIA']),
    montoPagado: z.coerce.number().nonnegative(),
    items: z.array(z.object({ productoId: z.string().min(1), cantidad: z.coerce.number().int().positive() })).min(1),
  }),
  query: empty, params: empty,
});

export const porCodigoSchema = z.object({
  body: z.unknown(),
  query: z.object({ codigoBarra: z.string().min(1) }),
  params: empty,
});

export const entregarSchema = z.object({
  body: z.object({
    // A qué puesto (secundario o tercero) se entrega o de cuál se devuelve. Sin esto, al secundario.
    puestoId: z.string().min(1).optional(),
    items: z.array(z.object({ productoId: z.string().min(1), cantidad: z.number().int().positive() })).min(1),
  }),
  query: empty, params: empty,
});

export const conciliarSchema = z.object({
  params: z.object({ id: z.string().min(1) }),
  body: z.object({
    conteos: z.array(z.object({ productoId: z.string().min(1), contado: z.number().int().nonnegative() })),
  }),
  query: empty,
});

const pin4 = z.string().regex(/^\d{4}$/, 'El PIN son 4 dígitos');
// Los ids son fijos: los crea la migración de Task 1 y no hay alta de mostradores por API.
const mostradorIdExistente = z.enum(['mostrador-principal', 'mostrador-secundario', 'mostrador-tercero']);
export const setPinSchema = z.object({ body: z.object({ pin: pin4, mostradorId: mostradorIdExistente }), query: empty, params: empty });
export const verificarPinSchema = z.object({ body: z.object({ pin: pin4 }), query: empty, params: empty });
export const setActivoMostradorSchema = z.object({
  body: z.object({ activo: z.boolean() }),
  query: empty,
  params: z.object({ id: z.string().min(1) }),
});

export const stockAsignadoSchema = z.object({
  body: z.unknown(),
  query: z.object({ mostradorId: z.string().min(1).optional() }),
  params: empty,
});

const fechaISO = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const rangoFechasSchema = z.object({
  body: z.unknown(),
  query: z.object({ desde: fechaISO.optional(), hasta: fechaISO.optional() }),
  params: empty,
});

// --- Cuentas por cancha ---
const estadoCuenta = z.enum(['ABIERTA', 'RENDIDA', 'CANCELADA', 'IMPAGA']);
export const abrirCuentaSchema = z.object({ body: z.object({ canchaId: z.string().min(1) }), query: empty, params: empty });
export const cuentaIdSchema = z.object({ body: z.unknown(), query: empty, params: idParam });
export const fijarCantidadSchema = z.object({
  // Entero estricto (sin coerce): "3" o 1.5 no son una cantidad válida.
  body: z.object({ cantidad: z.number().int().min(0).max(999) }),
  query: empty,
  params: z.object({ id: z.string().min(1), productoId: z.string().min(1) }),
});
export const rendirCuentaSchema = z.object({
  body: z.object({ medioPago: z.enum(['EFECTIVO', 'TRANSFERENCIA']), montoPagado: z.coerce.number().nonnegative() }),
  query: empty,
  params: idParam,
});
export const listarCuentasAdminSchema = z.object({ body: z.unknown(), query: z.object({ estado: estadoCuenta.optional() }), params: empty });

const motivoSinCargo = z.enum(['CORTESIA', 'REGALO', 'PERSONAL', 'OTRO']);
export const sinCargoSchema = z.object({
  body: z.object({
    uid: z.string().min(1),
    motivo: motivoSinCargo,
    destinatario: z.string().trim().max(120).optional(),
    nota: z.string().trim().max(300).optional(),
    items: z.array(z.object({ productoId: z.string().min(1), cantidad: z.coerce.number().int().positive() })).min(1),
  }),
  query: empty, params: empty,
});
export const listarSinCargoSchema = z.object({
  body: z.unknown(),
  query: z.object({
    desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    motivo: motivoSinCargo.optional(),
  }),
  params: empty,
});

const lineasDeposito = z.array(z.object({ productoId: z.string().min(1), cantidad: z.coerce.number().int().positive() })).min(1, 'Elegí al menos un producto');
export const ingresoDepositoSchema = z.object({
  body: z.object({ items: lineasDeposito, nota: z.string().trim().max(200).optional() }),
  query: empty, params: empty,
});
export const trasladoDepositoSchema = z.object({
  body: z.object({ mostradorId: z.string().min(1), items: lineasDeposito }),
  query: empty, params: empty,
});
export const devolucionDepositoSchema = trasladoDepositoSchema;
export const ajustarDepositoSchema = z.object({
  body: z.object({ cantidad: z.coerce.number().int().nonnegative(), motivo: z.string().trim().max(200).optional() }),
  query: empty, params: idParam,
});
