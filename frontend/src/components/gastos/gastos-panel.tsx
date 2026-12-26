'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { eliminarGasto } from '@/lib/gastos-actions';
import { ultimoDia } from '@/lib/gastos';
import { etiquetaMesGasto, etiquetaSemana, mesVecino, type Gasto, type GastosDelAnio, type GastosDelMes } from '@/lib/gastos';
import { GastoDialog } from './gasto-dialog';
import { DescargarPdfSimple } from '@/components/descargar-pdf-simple';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');
const usd = (n: number) => 'US$ ' + Number(n || 0).toLocaleString('es-AR');
const fmtFecha = (f: string) => f.split('-').reverse().join('/');

/** Los gastos del mes con lo que se gastó en total, por semana y mes a mes del año. Lo de dólares va en pesos con su cotización. */
export function GastosPanel({ mes, hoy, datos, anio }: { mes: string; hoy: string; datos: GastosDelMes; anio: GastosDelAnio }) {
  const [nuevo, setNuevo] = useState(false);
  const [editando, setEditando] = useState<Gasto | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const { gastos, resumen, ultimaCotizacion } = datos;

  async function eliminar(g: Gasto) {
    if (!(await confirm({ title: '¿Eliminar el gasto?', description: `Se elimina "${g.concepto}" (${fmtFecha(g.fecha)}). No se puede deshacer.`, confirmLabel: 'Eliminar', destructive: true }))) return;
    start(async () => { const r = await eliminarGasto(g.id); if (r.ok) toast.success('Gasto eliminado'); else toast.error(r.error); });
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Gastos</h1>
        <div className="flex flex-wrap gap-2">
          <DescargarPdfSimple vista="gastos" datos={datos} periodo={{ desde: `${mes}-01`, hasta: ultimoDia(mes), etiqueta: etiquetaMesGasto(mes) }} />
          <Button onClick={() => setNuevo(true)}><Plus className="mr-1 h-4 w-4" /> Nuevo gasto</Button>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2">
        <Link href={`/gastos?mes=${mesVecino(mes, -1)}`} className="inline-flex h-8 items-center rounded-lg border bg-white px-3 text-sm hover:bg-neutral-50"><ChevronLeft className="mr-1 h-4 w-4" /> Anterior</Link>
        <span className="font-medium">{etiquetaMesGasto(mes)}</span>
        <Link href={`/gastos?mes=${mesVecino(mes, 1)}`} className="inline-flex h-8 items-center rounded-lg border bg-white px-3 text-sm hover:bg-neutral-50">Siguiente <ChevronRight className="ml-1 h-4 w-4" /></Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Total del mes (en pesos)</div><div className="text-lg font-semibold">{money(resumen.total)}</div></div>
        <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Gastado en pesos</div><div className="text-lg font-semibold">{money(resumen.pesos)}</div></div>
        <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Gastado en dólares</div><div className="text-lg font-semibold">{usd(resumen.dolares)}</div></div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="rounded-lg border bg-white p-3">
          <h2 className="mb-2 text-sm font-medium">Por semana (lunes a domingo)</h2>
          {resumen.semanas.length === 0 ? <p className="text-sm text-neutral-600">Sin gastos este mes.</p> : (
            <ul className="divide-y text-sm">
              {resumen.semanas.map((s) => <li key={s.desde} className="flex justify-between py-1.5"><span>{etiquetaSemana(s.desde, s.hasta)}</span><span className="font-medium">{money(s.total)}</span></li>)}
            </ul>
          )}
          <p className="mt-2 text-xs text-neutral-500">En las semanas que cruzan de mes, acá se suma solo lo de este mes.</p>
        </section>
        <section className="rounded-lg border bg-white p-3">
          <h2 className="mb-2 text-sm font-medium">Mes a mes de {anio.anio}</h2>
          <ul className="divide-y text-sm">
            {anio.meses.map((m) => (
              <li key={m.mes} className={`flex justify-between py-1.5 ${m.mes === mes ? 'font-semibold' : ''}`}>
                <Link href={`/gastos?mes=${m.mes}`} className="hover:underline">{etiquetaMesGasto(m.mes).split(' ')[0]}</Link><span>{money(m.total)}</span>
              </li>
            ))}
            <li className="flex justify-between py-1.5 font-semibold"><span>Total del año</span><span>{money(anio.total)}</span></li>
          </ul>
        </section>
      </div>

      {gastos.length === 0 ? (
        <p className="rounded-lg border bg-white p-8 text-center text-sm text-neutral-600">No hay gastos cargados en {etiquetaMesGasto(mes)}.</p>
      ) : (
        <ul className="space-y-2">
          {gastos.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3">
              <div>
                <div className="font-medium">{g.concepto}</div>
                <div className="text-sm text-neutral-600">
                  {fmtFecha(g.fecha)}
                  {g.moneda === 'USD' && <> · {usd(g.monto)} a {money(g.cotizacion ?? 0)} por dólar</>}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold">{money(g.montoPesos)}</span>
                <Button size="sm" variant="outline" onClick={() => setEditando(g)}>Editar</Button>
                <Button size="sm" variant="ghost" className="text-red-600" disabled={pending} onClick={() => void eliminar(g)}>Eliminar</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <GastoDialog key={`n-${nuevo}`} open={nuevo} onOpenChange={setNuevo} hoy={hoy} ultimaCotizacion={ultimaCotizacion} />
      {editando && <GastoDialog key={editando.id} gasto={editando} open onOpenChange={(o) => { if (!o) setEditando(null); }} hoy={hoy} ultimaCotizacion={ultimaCotizacion} />}
    </div>
  );
}
