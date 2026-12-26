export type MotivoSinCargo = 'CORTESIA' | 'REGALO' | 'PERSONAL' | 'OTRO';

export const MOTIVOS_SIN_CARGO: { valor: MotivoSinCargo; etiqueta: string }[] = [
  { valor: 'CORTESIA', etiqueta: 'Cortesía' },
  { valor: 'REGALO', etiqueta: 'Regalo' },
  { valor: 'PERSONAL', etiqueta: 'Consumo del personal' },
  { valor: 'OTRO', etiqueta: 'Otro' },
];
export const etiquetaMotivo = (m: string): string => MOTIVOS_SIN_CARGO.find((x) => x.valor === m)?.etiqueta ?? m;

const YMD = /^\d{4}-\d{2}-\d{2}$/;
/** Dos fechas YYYY-MM-DD, la primera no posterior a la segunda. */
export const rangoValido = (desde?: string, hasta?: string): boolean => !!desde && !!hasta && YMD.test(desde) && YMD.test(hasta) && desde <= hasta;

export interface ConsumoSinCargoLinea { productoId: string; nombre: string; cantidad: number; precioUnit: number; costoUnit: number | null }
export interface ConsumoSinCargo {
  id: string; creadoEn: string; mostrador: string; motivo: MotivoSinCargo; destinatario: string | null; nota: string | null;
  valor: number; lineas: ConsumoSinCargoLinea[];
}
export interface SinCargoReporte {
  consumos: ConsumoSinCargo[];
  resumen: {
    unidades: number; valor: number; costo: number; unidadesSinCosto: number;
    porMotivo: { motivo: MotivoSinCargo; unidades: number; valor: number }[];
    porProducto: { productoId: string; nombre: string; unidades: number; valor: number }[];
  };
}
