import { sumarDias } from '../utils/tz.js';
import { sumarMeses } from '../utils/meses.js';

/** Cálculo puro de los sponsors: cuándo vence cada mes y qué meses hay que avisar. */

export const DIAS_AVISO_SPONSOR = 5;
/** Cuántos meses hacia atrás se miran los impagos (los más viejos se dan por perdidos y no ensucian el aviso). */
const MESES_ATRAS = 12;

export type SponsorCalc = {
  id: string; nombre: string; montoMensual: number; diaVencimiento: number;
  /** 'YYYY-MM' del primer mes del contrato y del último (null = sin fecha de baja). */
  desde: string; hasta: string | null;
  /** Montos propios de algunos meses ('YYYY-MM' → monto) y lo cobrado por mes. */
  propios: Map<string, number>; cobrado: Map<string, number>;
};

export type AlertaSponsor = {
  sponsorId: string; nombre: string; mes: string; monto: number; saldo: number;
  vencimiento: string; vencido: boolean;
  /** Días que faltan para vencer; negativo = días de atraso. */
  diasParaVencer: number;
};

/** Fecha ('YYYY-MM-DD') en que vence el mes. El día va de 1 a 28, así que existe en todos los meses. */
export function vencimientoDe(mes: string, dia: number): string {
  return `${mes}-${String(dia).padStart(2, '0')}`;
}

const diasEntre = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

/** Monto de un mes: el propio si lo tiene, si no el canon mensual. */
export const montoDelMes = (s: Pick<SponsorCalc, 'montoMensual' | 'propios'>, mes: string) => s.propios.get(mes) ?? s.montoMensual;

/** Los meses con saldo que ya hay que avisar (vencidos o a `diasAviso` días de vencer), los más urgentes primero. */
export function calcularAlertas(sponsors: SponsorCalc[], hoy: string, diasAviso = DIAS_AVISO_SPONSOR): AlertaSponsor[] {
  const hoyMes = hoy.slice(0, 7);
  const out: AlertaSponsor[] = [];
  for (const s of sponsors) {
    const desde = s.desde > sumarMeses(hoyMes, -MESES_ATRAS) ? s.desde : sumarMeses(hoyMes, -MESES_ATRAS);
    // Con el aviso anticipado el mes que viene puede entrar; más allá nunca.
    const tope = sumarMeses(hoyMes, 1);
    const hasta = s.hasta && s.hasta < tope ? s.hasta : tope;
    for (let m = desde; m <= hasta; m = sumarMeses(m, 1)) {
      const monto = montoDelMes(s, m);
      const saldo = Math.max(0, monto - (s.cobrado.get(m) ?? 0));
      if (monto <= 0 || saldo <= 0) continue;
      const vencimiento = vencimientoDe(m, s.diaVencimiento);
      if (hoy < sumarDias(vencimiento, -diasAviso)) continue;
      const diasParaVencer = diasEntre(hoy, vencimiento);
      out.push({ sponsorId: s.id, nombre: s.nombre, mes: m, monto, saldo, vencimiento, vencido: diasParaVencer < 0, diasParaVencer });
    }
  }
  return out.sort((a, b) => a.diasParaVencer - b.diasParaVencer || a.nombre.localeCompare(b.nombre) || a.mes.localeCompare(b.mes));
}
