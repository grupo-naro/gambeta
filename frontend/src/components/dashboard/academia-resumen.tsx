import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { nombreSector } from '@/lib/dashboard-academia';
import type { AcademiaResumen } from '@/lib/types';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Resumen de la academia: lo cobrado en el período y lo que se debe hoy. */
export function AcademiaResumenCard({ total }: { total: AcademiaResumen['total'] }) {
  return (
    <Card className="gap-0">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-neutral-600">Academia</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div>
          <div className="text-sm text-neutral-600">Cobrado en el período</div>
          <div className="text-4xl font-semibold tracking-tight text-neutral-900">{money(total.cobrado)}</div>
          <div className="mt-1 text-sm text-neutral-500">Efectivo {money(total.porMedio.EFECTIVO)} · Transferencia {money(total.porMedio.TRANSFERENCIA)}</div>
        </div>
        <div className="flex flex-wrap gap-x-10 gap-y-4">
          <div>
            <div className="text-sm text-neutral-600">A cobrar (meses sin pagar)</div>
            <div className={`text-3xl font-semibold tabular-nums ${total.debe > 0 ? 'text-amber-700' : 'text-neutral-900'}`}>{money(total.debe)}</div>
            <div className="text-xs text-neutral-500">Hasta el mes actual, sin importar el período elegido</div>
          </div>
          <div>
            <div className="text-sm text-neutral-600">Entrenamientos</div>
            <div className="text-3xl font-semibold tabular-nums text-neutral-900">{total.entrenamientos}</div>
            <div className="text-xs text-neutral-500">Por mes y clase por clase</div>
          </div>
        </div>
        {total.porSector.length > 0 && (
          <div className="overflow-x-auto">
            <div className="mb-1 text-sm text-neutral-600">Por sector</div>
            <table className="w-full min-w-[420px] text-sm">
              <thead><tr className="border-b text-left font-medium"><th className="px-2 py-1.5">Sector</th><th className="px-2 py-1.5 text-right">Cobrado</th><th className="px-2 py-1.5 text-right">Debe</th></tr></thead>
              <tbody>
                {total.porSector.map((s) => (
                  <tr key={s.sector ?? 'sin'} className="border-b last:border-0">
                    <td className="px-2 py-1.5">{nombreSector(s.sector)} <span className="text-xs text-neutral-500">({s.entrenamientos})</span></td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(s.cobrado)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{s.debe > 0 ? <span className="font-semibold text-amber-700">{money(s.debe)}</span> : <span className="text-emerald-700">Al día</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
