import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { lineaAlerta, type AlertasSponsors } from '@/lib/sponsors';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Cartel que se ve en todo el panel mientras haya pagos de sponsors vencidos o por vencer. */
export function AvisoSponsors({ avisos }: { avisos: AlertasSponsors }) {
  const { alertas, resumen } = avisos;
  if (alertas.length === 0) return null;
  const tono = resumen.vencidos > 0 ? 'border-red-300 bg-red-50 text-red-900' : 'border-amber-300 bg-amber-50 text-amber-900';
  return (
    <div role="alert" className={`mb-4 rounded-lg border p-3 text-sm ${tono}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold">
          <AlertTriangle className="h-4 w-4" />
          {resumen.vencidos > 0 ? `Sponsors: ${resumen.vencidos} pago${resumen.vencidos === 1 ? '' : 's'} vencido${resumen.vencidos === 1 ? '' : 's'}` : 'Sponsors: pagos por vencer'}
          <span className="font-normal">· {money(resumen.saldo)} pendientes</span>
        </div>
        <Link href="/sponsors" className="font-medium underline">Ver sponsors</Link>
      </div>
      <ul className="mt-1 space-y-0.5">
        {alertas.slice(0, 3).map((a) => <li key={`${a.sponsorId}-${a.mes}`}>{lineaAlerta(a)}</li>)}
        {alertas.length > 3 && <li>y {alertas.length - 3} más…</li>}
      </ul>
    </div>
  );
}
