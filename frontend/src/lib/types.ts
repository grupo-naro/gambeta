export type EstadoReserva = 'CONFIRMADA' | 'ESPERANDO_SENA' | 'CANCELADA' | 'COMPLETADA';
export type Rol = 'ADMIN' | 'RECEPCIONISTA';

export interface Cancha {
  id: string; nombre: string; tipo: string; jugadores: number; destacada: boolean; precioHora: number; precioHoraPico: number; senaMonto?: string | number | null; activa: boolean; grupoId: string | null; esEntera: boolean;
  /** Precio propio por duración (1½ y 2 horas), banda base y pico. Opcionales: sin ellos, el precio se deriva proporcional al precio por hora. */
  precio90?: number | null;
  precio90Pico?: number | null;
  precio120?: number | null;
  precio120Pico?: number | null;
  /** Turnos en bloques fijos (minutos). null = agenda libre. Con valor, la cancha ofrece solo turnos de esa duración. */
  turnoBloqueMin?: number | null;
  /** Minutos desde la apertura hasta el primer turno de la cancha (escalonado). */
  turnoDesfaseMin?: number;
}
export interface Cliente { id: string; nombre: string; whatsapp: string; confiable: boolean; totalReservas: number; cumplidas: number; confianza: boolean }
export type MetodoSena = 'MERCADO_PAGO' | 'TRANSFERENCIA';
export interface Reserva {
  id: string; canchaId: string; clienteId: string;
  fechaInicio: string; fechaFin: string; estado: EstadoReserva;
  esContacto: boolean; monto: number; montoSena: number | null;
  /** Cómo dijo el cliente que iba a pagar la seña. Opcional: puede venir de un backend con skew de versión. */
  metodoSena?: MetodoSena | null;
  pagado: number; saldo: number;
  /** Nota libre de la reserva (ej. "Clase de pádel"). */
  notas?: string | null;
  turnoFijoId?: string | null;
  suscripcionId?: string | null;
  montoLista?: number | null;
  /** Hasta cuándo está pago el abono del fijo que originó esta reserva. */
  abonoHasta?: string | null;
  cancha: Pick<Cancha, 'id' | 'nombre'>; cliente: Cliente;
}
export interface DuracionSlot { min: number; horaFin: string; precio: number }
export interface Slot { horaInicio: string; inicioUtc: string; duraciones?: DuracionSlot[] }
export interface LoginResult { token: string; admin: { id: string; email: string; nombre: string; rol: Rol } }
export interface Usuario { id: string; email: string; nombre: string; rol: Rol; esDefault: boolean; expiraEn: string | null }

export type EstadoSuscripcionVista = 'ACTIVA' | 'VENCIDA' | 'CANCELADA';
export interface Suscripcion {
  id: string;
  clienteId: string;
  cliente: { id: string; nombre: string; whatsapp: string };
  inicio: string;
  vencimiento: string;
  estado: 'ACTIVA' | 'CANCELADA';
  estadoVista: EstadoSuscripcionVista;
  precio: number | null;
  nota: string | null;
  turnosBonificados: number;
  creadoEn: string;
}

export interface Config {
  id: string;
  horaApertura: string; horaCierre: string;
  horaAperturaFinde: string; horaCierreFinde: string;
  adminWhatsapp: string;
  diasAnticipacionMax?: number;
  senaTimeoutTransferenciaMin?: number;
  senaModo: 'PORCENTAJE' | 'FIJO';
  senaPorcentaje: number; senaMontoFijo: number | string;
  cbu: string; alias: string; titular: string;
  alias2?: string; cbu2?: string; titular2?: string;
  picoDesde: string; picoHasta: string; picoFindeDesde: string; picoFindeHasta: string;
}

export interface TurnoFijo {
  id: string; canchaId: string; clienteNombre: string; whatsapp: string | null;
  diaSemana: number; horaInicio: string; horaFin: string; precio: number | string; activo: boolean;
  cancha?: { nombre: string }; excepciones?: { id: string; fecha: string }[];
  vigenciaDesde?: string | null;
  vigenciaHasta?: string | null;
  montoAbono?: number | null;
  /** Valor de cada mes si el fijo cobra por mes (null si cobra abono o por semana). */
  montoMensual?: number | null;
  /** Nota libre del turno fijo (se copia a cada reserva que genera). */
  nota?: string | null;
  /** Lo cobrado del abono hasta ahora (null si el fijo no tiene abono). Saldo = montoAbono - abonoPagado. */
  abonoPagado?: number | null;
  /** Lo que debe un fijo con cobro por mes (meses sin pagar hasta el actual). null si está al día o no cobra por mes. */
  deudaMensual?: { monto: number; meses: number } | null;
}
export type MotivoBloqueo = 'TORNEO' | 'ENTRENAMIENTO' | 'MANTENIMIENTO' | 'CANCHA_ABIERTA' | 'OTRO';
/** Reservas reales del período (confirmadas y completadas) y su desglose. */
export interface ReservasResumen {
  /** Turnos que ya se usaron (terminaron): confirmados/completados + abonos que pasaron. */
  total: number;
  /** Confirmadas cuyo turno todavía no terminó. */
  proximas: number;
  canceladas: number;
  esperandoSena: number;
  porDeporte: { futbol: number; padel: number };
  porOrigen: { sueltas: number; abonos: number; socios: number };
}

export interface Bloqueo {
  id: string; canchaId: string; motivo: MotivoBloqueo; recurrente: boolean;
  diaSemana: number | null; fecha: string | null; horaInicio: string; horaFin: string; nota: string | null;
  cancha?: { nombre: string }; excepciones?: { id: string; fecha: string }[];
  /** Período de un bloqueo recurrente ('YYYY-MM-DD', inclusivo; null = sin límite). */
  vigenciaDesde?: string | null;
  vigenciaHasta?: string | null;
  /** Evento con plata (cumpleaños): valor total, cobrado y saldo. null = bloqueo sin valor. */
  valor?: number | null;
  pagado?: number | null;
  saldo?: number | null;
  /** Sector de la academia (solo entrenamientos recurrentes). */
  sectorAcademia?: SectorAcademia | null;
}
export type SectorAcademia = 'FUTBOL_FEMENINO' | 'FUTBOL_MASCULINO' | 'PADEL';

export interface FijoAgenda {
  turnoFijoId: string; canchaId: string; cancha: { nombre: string };
  clienteNombre: string; whatsapp: string | null;
  horaInicio: string; horaFin: string; precio: number;
  /** Hasta cuándo está pago el abono de este fijo (mismo criterio que Reserva.abonoHasta). */
  abonoHasta: string | null;
  conAbono: boolean;
}
export interface AgendaDia { reservas: Reserva[]; fijos: FijoAgenda[]; bloqueos: Bloqueo[]; }

export interface LogActividad { id: string; creadoEn: string; usuario: string; accion: string; entidad: string; descripcion: string }

export type MedioPago = 'EFECTIVO' | 'TRANSFERENCIA';
export interface Cobro { id: string; monto: number; medio: MedioPago; origen: string; registradoPor: string; creadoEn: string }
export interface CobrosReserva { monto: number; pagado: number; saldo: number; cobros: Cobro[] }
/** Ventas de un mostrador del buffet en el período (GET /analytics/buffet). */
export interface BuffetMostradorResumen {
  tipo: TipoMostrador; nombre: string;
  /** false para el tercero: es una caja aparte y no suma al resumen general. */
  enResumen: boolean;
  monto: number; tickets: number; unidades: number; ticketPromedio: number; alquileres: number;
  porMedio: { EFECTIVO: number; TRANSFERENCIA: number };
  topProductos: { nombre: string; unidades: number; monto: number }[];
}
/** Un entrenamiento de la academia con su valor mensual, lo cobrado en el período y lo que se debe. */
export interface AcademiaEntrenamiento {
  id: string; nombre: string; cancha: string; diaSemana: number | null; horaInicio: string; horaFin: string;
  /** null cuando se cobra clase por clase (no tiene valor mensual). */
  valor: number | null; sector: 'FUTBOL_FEMENINO' | 'FUTBOL_MASCULINO' | 'PADEL' | null; porClase: boolean;
  cobrado: number; debe: number; mesesConDeuda: number; clasesConDeuda: number;
}
export interface AcademiaPorSector { sector: AcademiaEntrenamiento['sector']; cobrado: number; debe: number; entrenamientos: number }
/** La academia en el período (GET /analytics/academia). */
export interface AcademiaResumen {
  total: { cobrado: number; porMedio: { EFECTIVO: number; TRANSFERENCIA: number }; debe: number; entrenamientos: number; porSector: AcademiaPorSector[] };
  entrenamientos: AcademiaEntrenamiento[];
}
/** Un día del buffet: todo junto, por medio de pago, por mostrador y por producto. */
export interface BuffetDia {
  fecha: string; unidades: number; efectivo: number; transferencia: number; total: number;
  mostradores: Record<TipoMostrador, { unidades: number; total: number }>;
  productos: { nombre: string; unidades: number; monto: number }[];
}
export interface BuffetResumen {
  total: {
    monto: number; tickets: number; unidades: number; ticketPromedio: number; alquileres: number;
    porMedio: { EFECTIVO: number; TRANSFERENCIA: number };
    masVendido: { nombre: string; unidades: number } | null;
  };
  mostradores: BuffetMostradorResumen[];
  /** Todos los días del período (también los sin ventas), el más nuevo primero. */
  dias: BuffetDia[];
}
/** Ingresos, costo de la mercadería y gastos del período: lo que le queda al complejo. */
export interface ResultadoResumen {
  ingresos: { canchas: number; buffet: number; total: number; porConcepto: { turnos: number; cuotas: number; abonos: number; eventos: number; academia: number; sponsors: number } };
  buffet: { ventas: number; accesorios: number; costoMercaderia: number; ganancia: number; unidadesSinCosto: number; sinCargoValor: number; sinCargoCosto: number };
  gastos: { total: number; cantidad: number };
  resultado: number;
}
export interface CajaReporte {
  desde: string; hasta: string; total: number;
  porMedio: { EFECTIVO: number; TRANSFERENCIA: number };
  porConcepto: { turnos: number; cuotas: number; abonos: number; eventos: number; academia: number; sponsors?: number };
  porCancha: { canchaId: string; nombre: string; total: number }[];
  cobros: { id: string; creadoEn: string; monto: number; medio: MedioPago; concepto: 'TURNO' | 'CUOTA' | 'ABONO' | 'EVENTO' | 'ACADEMIA' | 'SPONSOR'; cancha: string; cliente: string; registradoPor: string }[];
}

export interface SheetsInfo { configurado: boolean; url: string | null }
export interface CuentaMp { vinculada: boolean; apodo: string | null; venceEn: string | null; caida: boolean }

export interface IngresoDia { fecha: string; total: number }
export interface OcupacionCelda { dia: number; hora: number; reservas: number }
export interface HorarioPico { hora: number; reservas: number }

// Thrown by apiFetch on non-2xx (except 401, which throws ApiAuthError).
export class ApiError extends Error { constructor(public status: number, message: string) { super(message); this.name = 'ApiError'; } }
export class ApiAuthError extends ApiError { constructor(message = 'No autorizado') { super(401, message); this.name = 'ApiAuthError'; } }

export interface ProductoBuffet {
  id: string; nombre: string; codigoBarra: string | null; precio: number;
  /** Lo que cuesta cada unidad; null = sin cargar. */
  costo?: number | null;
  /** BUFFET (bebidas, comida) o ACCESORIO (paletas, pelotas…). */
  categoria?: 'BUFFET' | 'ACCESORIO';
  stock: number;
  /** Mercadería guardada en el depósito, sin pasar a un mostrador. */
  stockDeposito?: number;
  stockMinimo: number; enBotonera: boolean; orden: number; activo: boolean;
  /** Catálogo al que pertenece: null = el general; si no, el mostrador dueño (el tercero). */
  mostradorId?: string | null;
  /** Unidades de este producto asignadas al secundario. Solo en el catálogo general. */
  asignado?: number;
}
export type TipoMostrador = 'PRINCIPAL' | 'SECUNDARIO' | 'TERCERO';

/** El secundario es un puesto con cupo: vende solo lo que le asignó el principal. */
export const tieneCupo = (tipo: TipoMostrador): boolean => tipo === 'SECUNDARIO';
/** El tercero tiene catálogo propio: sus productos, precios y stock, sin depender del principal. */
export const tieneCatalogoPropio = (tipo: TipoMostrador): boolean => tipo === 'TERCERO';
export interface MostradorAdmin {
  id: string; nombre: string; tipo: TipoMostrador; activo: boolean;
  /** Si tiene PIN cargado. El hash nunca sale del backend. */
  tienePin: boolean;
}
/** Lo que devuelve `/buffet/pin/verificar`: quién es el mostrador y su token de sesión. */
export interface MostradorIdentificado { token: string; tipo: TipoMostrador; nombre: string }
export interface TicketLineaBuffet { productoId: string; nombre: string; cantidad: number; precioUnit: number }
export interface TicketBuffet { id: string; total: number; medioPago: MedioPago; vuelto: number; creadoEn: string; lineas: TicketLineaBuffet[] }
export interface CajaBuffetEstado {
  id: string; abiertaEn: string;
  totalUnidades: number; totalMonto: number; totalEfectivo: number; totalTransferencia: number;
  /** Cuánto de `totalMonto` vino de alquileres. */
  totalAlquileres: number;
  ultimosTickets: TicketBuffet[];
}
export interface LineaCierreBuffet { productoId: string; nombre: string; unidades: number; monto: number; categoria?: 'BUFFET' | 'ACCESORIO' }
export interface LineaCierreAlquiler { articuloId: string; nombre: string; unidades: number; monto: number }
export interface CierreBuffet {
  id: string; abiertaEn: string; cerradaEn: string;
  mostradorId: string; mostradorNombre: string;
  totalUnidades: number; totalMonto: number; totalEfectivo: number; totalTransferencia: number;
  totalAlquileres: number;
  /** Cuánto de `totalMonto` vino de accesorios. */
  totalAccesorios?: number;
  /** Precio menos costo de lo vendido (solo productos con costo). */
  ganancia?: number;
  /** Unidades vendidas sin costo cargado (no entran en la ganancia). */
  unidadesSinCosto?: number;
  /** Lo entregado sin cargo en esa caja (no suma al total): unidades, a precio de lista y a costo. */
  sinCargoUnidades?: number;
  sinCargoValor?: number;
  sinCargoCosto?: number;
  porProducto: LineaCierreBuffet[];
  porArticulo: LineaCierreAlquiler[];
}
export interface ProductoCobro { id: string; nombre: string; precio: number; stock: number }
export interface StockAsignado { productoId: string; cantidad: number }
export interface ConciliacionPendiente {
  cajaId: string; mostradorNombre: string; cerradaEn: string; totalMonto: number;
}
export interface LineaConciliacion {
  productoId: string; nombre: string; entregado: number; vendido: number; esperado: number;
}
export interface CobroResultado { ticketId: string; total: number; vuelto: number; medioPago: MedioPago; caja: CajaBuffetEstado }

export interface ResumenConciliacion {
  productoId: string; nombre: string; cierres: number;
  entregado: number; vendido: number; contado: number; diferencia: number;
}
/** Un día de un puesto con cupo (secundario o tercero): con cuánto arrancó, cuánto vendió y cuánto sobró. */
export interface LineaDiaSecundario {
  productoId: string; nombre: string;
  arranco: number; entregado: number; devuelto: number; vendido: number; quedo: number;
}
export interface DiaSecundario {
  fecha: string;
  lineas: LineaDiaSecundario[];
  totales: { arranco: number; entregado: number; devuelto: number; vendido: number; quedo: number };
}
export interface EntregaPanel {
  id: string; creadaEn: string; conciliada: boolean;
  lineas: { productoId: string; nombre: string; cantidad: number }[];
}

export interface ArticuloAlquiler {
  id: string; nombre: string; precio: number;
  stock: number; prestado: number; disponible: number;
  activo: boolean; orden: number;
}
export type EstadoAlquiler = 'ENTREGADO' | 'DEVUELTO' | 'PERDIDO' | 'ROTO';
export type EstadoCierreAlquiler = Exclude<EstadoAlquiler, 'ENTREGADO'>;
export interface Alquiler {
  id: string; articuloId: string; articuloNombre: string; cantidad: number;
  quienRetira: string; garantia: string | null;
  precioUnit: number; total: number; medioPago: MedioPago;
  estado: EstadoAlquiler; entregadoEn: string; cerradoEn: string | null;
}
export interface EntregaAlquilerResultado { alquiler: Alquiler; vuelto: number }

export type TipoOrigen = 'WHATSAPP' | 'QR' | 'REDES' | 'LANDING' | 'DIRECTO' | 'OTRO';
export interface OrigenPorTipo { tipo: TipoOrigen; visitas: number; unicos: number }
export interface OrigenPorEtiqueta extends OrigenPorTipo { etiqueta: string | null }
export interface Origenes {
  total: number;
  unicos: number;
  porTipo: OrigenPorTipo[];
  porEtiqueta: OrigenPorEtiqueta[];
}

export type EstadoCeldaDisp = 'libre' | 'ocupada' | 'conflicto';
export interface CeldaDisp { estado: EstadoCeldaDisp; detalle?: string; fechas?: string[] }
/** Lo que devuelve `/turnos-fijos/disponibilidad`: ¿entraría un fijo semanal en cada cancha y horario? */
export interface DisponibilidadSemanal {
  deporte: 'futbol' | 'padel'; diaSemana: number; duracionMin: number; semanas: number;
  horas: string[]; canchas: { id: string; nombre: string }[];
  celdas: Record<string, Record<string, CeldaDisp>>;
}

/** Lo que devuelve `/disponibilidad/grilla`: qué canchas están libres a cada hora de una fecha. */
export interface GrillaDisponibilidad {
  deporte: string; fecha: string;
  canchas: { id: string; nombre: string; precioHora: number }[];
  horas: string[];
  libres: Record<string, Record<string, boolean>>;
  precios: Record<string, Record<string, number>>;
  duraciones: Record<string, Record<string, DuracionSlot[]>>;
}

export type EstadoCuentaBuffet = 'ABIERTA' | 'RENDIDA' | 'CANCELADA' | 'IMPAGA';
export interface CuentaLinea { productoId: string; nombre: string; cantidad: number; precioUnit: number; subtotal: number }
/** Cuenta de consumos del buffet a nombre de una cancha (ver backend/src/services/buffetCuenta.service.ts). */
export interface CuentaBuffet {
  id: string; canchaId: string; canchaNombre: string; estado: EstadoCuentaBuffet;
  abiertaEn: string; cerradaEn: string | null;
  reserva: { clienteNombre: string; horaInicio: string; horaFin: string } | null;
  total: number; lineas: CuentaLinea[];
}
/** Una cancha en la que el mostrador puede abrir cuentas. Las divisibles traen su grupo y si es la entera. */
export interface CanchaMostrador {
  id: string; nombre: string;
  jugadores?: number; esEntera?: boolean; grupo?: { id: string; nombre: string } | null;
}
export interface RendirCuentaResultado { cuenta: CuentaBuffet; ticketId: string; total: number; vuelto: number }

/** Un movimiento del depósito: entra mercadería (camión), se pasa a un mostrador o se corrige un conteo. */
export interface MovimientoDeposito {
  id: string; tipo: 'INGRESO' | 'TRASLADO' | 'DEVOLUCION' | 'AJUSTE'; producto: string;
  /** Cambio en el depósito: positivo entra, negativo sale. */
  cantidad: number; destino: string | null; nota: string | null; creadoEn: string;
}
