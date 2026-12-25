'use client';
import { useEffect, useState, useTransition } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/ui/confirm';
import { anularCobro, fijarMontoMesBloqueo, fijarMontoVariosMesesBloqueo, getMesesBloqueo, registrarCobroBloqueo } from '@/lib/cobros-actions';
import { estadoMes, etiquetaMes, mesesParaCarga, type MesBloqueo, type MesesBloqueo } from '@/lib/meses-bloqueo';
import { hoyAR } from '@/lib/fecha';
import type { MedioPago } from '@/lib/types';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');
const TONO = {
  pago: 'bg-emerald-100 text-emerald-800', parcial: 'bg-amber-100 text-amber-800',
  'no-pago': 'bg-red-100 text-red-700', 'sin-cargo': 'bg-neutral-100 text-neutral-600',
} as const;
const MEDIO_LABEL: Record<MedioPago, string> = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia' };

/** Suma `n` meses a un 'YYYY-MM'. */
function sumarMes(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

/**
 * Cobro por mes de una clase de la academia: cada mes con su monto editable (arranca con el valor de la
 * clase), si pagó o no, y el pago en efectivo o transferencia, también en partes. Como el de semanas.
 */
export function MesesBloqueoDialog({ bloqueoId, titulo, open, onOpenChange }: { bloqueoId: string | null; titulo: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const mesActual = hoyAR().slice(0, 7);
  const [centro, setCentro] = useState(mesActual);
  const [data, setData] = useState<MesesBloqueo | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open || !bloqueoId) return;
    let cancelled = false;
    getMesesBloqueo(bloqueoId, sumarMes(centro, -5), sumarMes(centro, 1))
      .then((d) => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) toast.error('No pude cargar los meses'); });
    return () => { cancelled = true; };
  }, [open, bloqueoId, centro, version]);

  function handleOpenChange(next: boolean) {
    if (!next) { setData(null); setCentro(mesActual); }
    onOpenChange(next);
  }
  const recargar = () => setVersion((v) => v + 1);
  const meses = data?.meses ?? [];
  const debe = meses.filter((m) => m.saldo > 0).length;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Cobros por mes</DialogTitle>
          <p className="text-sm text-neutral-600">{titulo}{data?.valor != null ? ` · ${money(data.valor)} por mes` : ''}</p>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => setCentro((c) => sumarMes(c, -6))}><ChevronLeft className="mr-1 h-4 w-4" /> Anteriores</Button>
          <Button variant="ghost" size="sm" onClick={() => setCentro(mesActual)}>Hoy</Button>
          <Button variant="outline" size="sm" onClick={() => setCentro((c) => sumarMes(c, 6))}>Siguientes <ChevronRight className="ml-1 h-4 w-4" /></Button>
        </div>

        {!data ? <p className="text-sm text-neutral-600">Cargando…</p> : meses.length === 0 ? (
          <p className="text-sm text-neutral-600">No hay meses en este período.</p>
        ) : (
          <>
            <CargaRapida bloqueoId={bloqueoId!} meses={meses} mesActual={mesActual} onCambio={recargar} />
            <p className="text-xs text-muted-foreground">{debe === 0 ? 'No hay meses con deuda en esta vista.' : `${debe} ${debe === 1 ? 'mes con deuda' : 'meses con deuda'}.`} Poné el monto de cada mes y registrá lo que pagó. Con $0 el mes no se cobra.</p>
            <ul className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
              {meses.map((m) => <FilaMes key={`${m.mes}-${m.monto}-${m.pagado}`} bloqueoId={bloqueoId!} m={m} onCambio={recargar} />)}
            </ul>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** "Poner $50.000 a los próximos 3 meses": un solo monto para varios meses, desde el actual. */
function CargaRapida({ bloqueoId, meses, mesActual, onCambio }: { bloqueoId: string; meses: MesBloqueo[]; mesActual: string; onCambio: () => void }) {
  const [monto, setMonto] = useState('');
  const [cantidad, setCantidad] = useState('3');
  const [pending, start] = useTransition();
  const destino = mesesParaCarga(meses, mesActual, Number(cantidad) || 0);
  const valido = monto.trim() !== '' && Number(monto) >= 0 && destino.length > 0;

  function aplicar() {
    start(async () => {
      const r = await fijarMontoVariosMesesBloqueo(bloqueoId, destino, Number(monto));
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(`Monto puesto en ${r.guardadas.length} ${r.guardadas.length === 1 ? 'mes' : 'meses'}`);
      if (r.omitidas.length > 0) toast.warning(`No se pudo en ${r.omitidas.map((o) => etiquetaMes(o.fecha)).join(', ')}: ${r.omitidas[0].motivo}`, { duration: 10000 });
      setMonto('');
      onCambio();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 p-2 text-sm">
      <span>Poner</span>
      <div className="flex items-center gap-1">
        <span className="text-neutral-500">$</span>
        <Input type="number" min="0" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Monto" className="w-24" aria-label="Monto para varios meses" />
      </div>
      <span>a los próximos</span>
      <Input type="number" min="1" max="12" inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value)} className="w-16" aria-label="Cantidad de meses" />
      <span>meses</span>
      <Button size="sm" disabled={pending || !valido} onClick={aplicar}>Aplicar</Button>
      {destino.length < (Number(cantidad) || 0) && <span className="w-full text-xs text-muted-foreground">Solo hay {destino.length} {destino.length === 1 ? 'mes' : 'meses'} desde hoy en esta vista; usá &quot;Siguientes&quot; para ver más.</span>}
    </div>
  );
}

function FilaMes({ bloqueoId, m, onCambio }: { bloqueoId: string; m: MesBloqueo; onCambio: () => void }) {
  const [monto, setMonto] = useState(String(m.monto));
  const [pagando, setPagando] = useState(false);
  const [aPagar, setAPagar] = useState(String(m.saldo));
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const estado = estadoMes(m);
  const nuevo = Number(monto);
  const cambiado = monto.trim() !== '' && Number.isFinite(nuevo) && nuevo >= 0 && nuevo !== m.monto;
  const importe = Number(aPagar);
  const importeOk = Number.isFinite(importe) && importe > 0 && importe <= m.saldo;

  function guardar() {
    start(async () => {
      const r = await fijarMontoMesBloqueo(bloqueoId, m.mes, nuevo);
      if (r.ok) { toast.success('Monto guardado'); onCambio(); } else toast.error(r.error);
    });
  }
  function pagar(medio: MedioPago) {
    start(async () => {
      const r = await registrarCobroBloqueo(bloqueoId, { monto: importe, medio, mes: m.mes });
      if (r.ok) { toast.success(`Pago registrado (${MEDIO_LABEL[medio].toLowerCase()})`); setPagando(false); onCambio(); } else toast.error(r.error);
    });
  }
  async function anular(c: MesBloqueo['cobros'][number]) {
    if (!(await confirm({ title: '¿Anular el pago?', description: `Se anula el pago de ${money(c.monto)} (${MEDIO_LABEL[c.medio].toLowerCase()}) de ${etiquetaMes(m.mes)}.`, confirmLabel: 'Anular pago', destructive: true }))) return;
    start(async () => {
      const r = await anularCobro(c.id);
      if (r.ok) { toast.success('Pago anulado'); onCambio(); } else toast.error(r.error);
    });
  }

  return (
    <li className="rounded-lg border bg-white p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{etiquetaMes(m.mes)}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONO[estado.tipo]}`}>{estado.texto}</span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <span className="text-sm text-neutral-500">$</span>
          <Input type="number" min="0" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Monto" className="w-28" aria-label={`Monto de ${etiquetaMes(m.mes)}`} />
        </div>
        {cambiado && <Button size="sm" disabled={pending} onClick={guardar}>Guardar</Button>}
        {!cambiado && m.saldo > 0 && !pagando && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => { setAPagar(String(m.saldo)); setPagando(true); }}>Registrar pago</Button>
        )}
      </div>

      {pagando && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 p-2">
          <span className="text-sm">¿Cuánto pagó?</span>
          <div className="flex items-center gap-1">
            <span className="text-sm text-neutral-500">$</span>
            <Input type="number" min="1" max={m.saldo} inputMode="numeric" value={aPagar} onChange={(e) => setAPagar(e.target.value)} className="w-28" aria-label={`Cuánto pagó en ${etiquetaMes(m.mes)}`} />
          </div>
          <Button size="sm" disabled={pending || !importeOk} onClick={() => pagar('EFECTIVO')}>Efectivo</Button>
          <Button size="sm" disabled={pending || !importeOk} onClick={() => pagar('TRANSFERENCIA')}>Transferencia</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setPagando(false)}>Cancelar</Button>
        </div>
      )}

      {m.cobros.length > 0 && (
        <ul className="mt-2 space-y-1">
          {m.cobros.map((c) => (
            <li key={c.id} className="flex items-center justify-between text-xs text-neutral-600">
              <span>{money(c.monto)} · {MEDIO_LABEL[c.medio]}</span>
              <button type="button" disabled={pending} onClick={() => void anular(c)} className="text-red-600 hover:underline disabled:opacity-50">Anular pago</button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
