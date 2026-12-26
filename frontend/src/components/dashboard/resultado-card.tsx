import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import type { ResultadoResumen } from '@/lib/types';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');
const CONCEPTOS: { k: keyof ResultadoResumen['ingresos']['porConcepto']; label: string }[] = [
  { k: 'turnos', label: 'Turnos' }, { k: 'abonos', label: 'Abonos de fijos' }, { k: 'academia', label: 'Academia' },
  { k: 'cuotas', label: 'Cuotas de socios' }, { k: 'eventos', label: 'Eventos' }, { k: 'sponsors', label: 'Sponsors' },
];
const Fila = ({ label, valor, fuerte, tono }: { label: string; valor: string; fuerte?: boolean; tono?: string }) => (
  <li className={`flex justify-between py-1.5 ${fuerte ? 'font-semibold' : ''}`}><span>{label}</span><span className={`tabular-nums ${tono ?? ''}`}>{valor}</span></li>
);

/** Resultado del período: ingresos (canchas, fijos, academia, sponsors, buffet), menos el costo de la mercadería y los gastos cargados. */
export function ResultadoCard({ r }: { r: ResultadoResumen }) {
  const { ingresos, buffet, gastos } = r;
  return (
    <div className="space-y-4">
      <Card className="gap-0">
        <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-neutral-600">Resultado del período</CardTitle></CardHeader>
        <CardContent className="space-y-1">
          <div className={`text-4xl font-semibold tracking-tight ${r.resultado < 0 ? 'text-red-700' : 'text-neutral-900'}`}>{money(r.resultado)}</div>
          <div className="text-sm text-neutral-500">Ingresos {money(ingresos.total)} − costo de la mercadería {money(buffet.costoMercaderia)} − gastos {money(gastos.total)}</div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-0">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-neutral-600">Ingresos · {money(ingresos.total)}</CardTitle></CardHeader>
          <CardContent><ul className="divide-y text-sm">
            {CONCEPTOS.map((c) => <Fila key={c.k} label={c.label} valor={money(ingresos.porConcepto[c.k])} />)}
            <Fila label="Buffet (ventas)" valor={money(ingresos.buffet)} />
          </ul></CardContent>
        </Card>

        <Card className="gap-0">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-neutral-600">Buffet</CardTitle></CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              <Fila label="Ventas" valor={money(buffet.ventas)} />
              <Fila label="· de las cuales accesorios" valor={money(buffet.accesorios)} />
              <Fila label="Costo de la mercadería" valor={money(buffet.costoMercaderia)} />
              <Fila label="Ganancia" valor={money(buffet.ganancia)} fuerte />
              {buffet.sinCargoValor > 0 && <Fila label="Entregado sin cargo (a precio de venta)" valor={money(buffet.sinCargoValor)} />}
            </ul>
            {buffet.unidadesSinCosto > 0 && (
              <p className="mt-2 text-xs text-amber-700">{buffet.unidadesSinCosto} unidades se vendieron sin costo cargado: no restan nada, así que el resultado sale de más. Cargá el costo en Buffet → Productos.</p>
            )}
          </CardContent>
        </Card>

        <Card className="gap-0">
          <CardHeader className="pb-2"><CardTitle className="text-sm font-medium text-neutral-600">Gastos</CardTitle></CardHeader>
          <CardContent>
            <div className="text-3xl font-semibold tabular-nums text-neutral-900">{money(gastos.total)}</div>
            <div className="text-sm text-neutral-500">{gastos.cantidad} {gastos.cantidad === 1 ? 'gasto cargado' : 'gastos cargados'}</div>
            <Link href="/gastos" className="mt-2 inline-block text-sm font-medium underline">Ver y cargar gastos</Link>
          </CardContent>
        </Card>
      </div>
      <p className="text-xs text-neutral-500">No incluye el mostrador tercero (caja aparte) ni los alquileres del buffet.</p>
    </div>
  );
}
