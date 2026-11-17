'use client';
import { useEffect, useState, useTransition } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useConfirm } from '@/components/ui/confirm';
import { getSemanas, fijarMontoSemana, cobrarSemana, fijarMontoVariasSemanas } from '@/lib/semanas-actions';
import { anularCobro } from '@/lib/cobros-actions';
import { estadoSemana, etiquetaSemana, fechasParaCarga, semanaEditable, semanasConDeuda, ventanaSemanas, type SemanaCobro } from '@/lib/semanas';
import { addDias, hoyAR } from '@/lib/fecha';
import type { MedioPago } from '@/lib/types';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');
const TONO = {
  pago: 'bg-emerald-100 text-emerald-800', parcial: 'bg-amber-100 text-amber-800', 'no-pago': 'bg-red-100 text-red-700',
  'sin-monto': 'bg-neutral-100 text-neutral-600', liberada: 'bg-neutral-100 text-neutral-500', abono: 'bg-sky-100 text-sky-800',
} as const;
const MEDIO_LABEL: Record<MedioPago, string> = { EFECTIVO: 'Efectivo', TRANSFERENCIA: 'Transferencia' };

type Tipo = 'turnos-fijos' | 'bloqueos';

/**
 * Cobro por semana de un turno fijo (sin abono) o de un bloqueo recurrente (ej. cancha abierta): cada
 * fecha con su monto editable y si pagó o no, eligiendo efectivo o transferencia.
 */
export function SemanasDialog({ tipo, id, titulo, open, onOpenChange }: { tipo: Tipo; id: string | null; titulo: string; open: boolean; onOpenChange: (o: boolean) => void }) {
  const [centro, setCentro] = useState(() => hoyAR());
  const [semanas, setSemanas] = useState<SemanaCobro[] | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!open || !id) return;
    let cancelled = false;
    const { desde, hasta } = ventanaSemanas(centro);
    getSemanas(tipo, id, desde, hasta)
      .then((s) => { if (!cancelled) setSemanas(s); })
      .catch(() => { if (!cancelled) toast.error('No pude cargar las semanas'); });
    return () => { cancelled = true; };
  }, [open, id, tipo, centro, version]);

  function handleOpenChange(next: boolean) {
    if (!next) { setSemanas(null); setCentro(hoyAR()); }
    onOpenChange(next);
  }
  const recargar = () => setVersion((v) => v + 1);
  const debe = semanas ? semanasConDeuda(semanas) : 0;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Cobro por semana</DialogTitle>
          <p className="text-sm text-neutral-600">{titulo}</p>
        </DialogHeader>

        <div className="flex items-center justify-between gap-2">
          <Button variant="outline" size="sm" onClick={() => setCentro((c) => addDias(c, -56))}><ChevronLeft className="mr-1 h-4 w-4" /> Anteriores</Button>
          <Button variant="ghost" size="sm" onClick={() => setCentro(hoyAR())}>Hoy</Button>
          <Button variant="outline" size="sm" onClick={() => setCentro((c) => addDias(c, 56))}>Siguientes <ChevronRight className="ml-1 h-4 w-4" /></Button>
        </div>

        {!semanas ? <p className="text-sm text-neutral-600">Cargando…</p> : semanas.length === 0 ? (
          <p className="text-sm text-neutral-600">No hay semanas en este período.</p>
        ) : (
          <>
            <CargaRapida tipo={tipo} id={id!} semanas={semanas} onCambio={recargar} />
            <p className="text-xs text-muted-foreground">{debe === 0 ? 'No hay semanas con deuda en este período.' : `${debe} ${debe === 1 ? 'semana con deuda' : 'semanas con deuda'}.`} Poné el monto de cada semana y marcá si pagó.</p>
            <ul className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
              {semanas.map((s) => (
                <FilaSemana key={`${s.fecha}-${s.monto}-${s.pagado}`} tipo={tipo} id={id!} s={s} onCambio={recargar} />
              ))}
            </ul>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** "Poner $65.000 a las próximas 4 semanas": un solo monto para varias semanas, sin tocar una por una. */
function CargaRapida({ tipo, id, semanas, onCambio }: { tipo: Tipo; id: string; semanas: SemanaCobro[]; onCambio: () => void }) {
  const [monto, setMonto] = useState('');
  const [cantidad, setCantidad] = useState('4');
  const [pending, start] = useTransition();
  const fechas = fechasParaCarga(semanas, hoyAR(), Number(cantidad) || 0);
  const valido = monto.trim() !== '' && Number(monto) >= 0 && fechas.length > 0;

  function aplicar() {
    start(async () => {
      const r = await fijarMontoVariasSemanas(tipo, id, fechas, Number(monto));
      if (!r.ok) { toast.error(r.error); return; }
      toast.success(`Monto puesto en ${r.guardadas.length} ${r.guardadas.length === 1 ? 'semana' : 'semanas'}`);
      if (r.omitidas.length > 0) toast.warning(`No se pudo en ${r.omitidas.map((o) => etiquetaSemana(o.fecha)).join(', ')}: ${r.omitidas[0].motivo}`, { duration: 10000 });
      setMonto('');
      onCambio();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 p-2 text-sm">
      <span>Poner</span>
      <div className="flex items-center gap-1">
        <span className="text-neutral-500">$</span>
        <Input type="number" min="0" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Monto" className="w-24" aria-label="Monto para varias semanas" />
      </div>
      <span>a las próximas</span>
      <Input type="number" min="1" max="12" inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value)} className="w-16" aria-label="Cantidad de semanas" />
      <span>semanas</span>
      <Button size="sm" disabled={pending || !valido} onClick={aplicar}>Aplicar</Button>
      {fechas.length < (Number(cantidad) || 0) && <span className="w-full text-xs text-muted-foreground">Solo hay {fechas.length} semanas a partir de hoy en esta vista; usá &quot;Siguientes&quot; para ver más.</span>}
    </div>
  );
}

function FilaSemana({ tipo, id, s, onCambio }: { tipo: Tipo; id: string; s: SemanaCobro; onCambio: () => void }) {
  const [monto, setMonto] = useState(s.monto != null && s.monto > 0 ? String(s.monto) : '');
  const [eligiendoMedio, setEligiendoMedio] = useState(false);
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const estado = estadoSemana(s);
  const editable = semanaEditable(s);
  const nuevo = Number(monto);
  const cambiado = monto.trim() !== '' && Number.isFinite(nuevo) && nuevo >= 0 && nuevo !== (s.monto ?? -1);

  function guardar() {
    start(async () => {
      const r = await fijarMontoSemana(tipo, id, s.fecha, nuevo);
      if (r.ok) { toast.success('Monto guardado'); onCambio(); } else toast.error(r.error);
    });
  }
  function pagar(medio: MedioPago) {
    start(async () => {
      const r = await cobrarSemana(tipo, id, s.fecha, { monto: s.saldo, medio });
      if (r.ok) { toast.success(`Pago registrado (${MEDIO_LABEL[medio].toLowerCase()})`); setEligiendoMedio(false); onCambio(); } else toast.error(r.error);
    });
  }
  async function anular(c: SemanaCobro['cobros'][number]) {
    if (!(await confirm({ title: '¿Anular el pago?', description: `Se anula el pago de ${money(c.monto)} (${MEDIO_LABEL[c.medio].toLowerCase()}) del ${etiquetaSemana(s.fecha)}.`, confirmLabel: 'Anular pago', destructive: true }))) return;
    start(async () => {
      const r = await anularCobro(c.id);
      if (r.ok) { toast.success('Pago anulado'); onCambio(); } else toast.error(r.error);
    });
  }

  return (
    <li className={`rounded-lg border bg-white p-3 ${editable ? '' : 'opacity-70'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">{etiquetaSemana(s.fecha)}</span>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONO[estado.tipo]}`}>{estado.texto}</span>
      </div>

      {editable && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <span className="text-sm text-neutral-500">$</span>
            <Input type="number" min="0" inputMode="numeric" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="Monto" className="w-28" aria-label={`Monto del ${etiquetaSemana(s.fecha)}`} />
          </div>
          {cambiado && <Button size="sm" disabled={pending} onClick={guardar}>Guardar</Button>}
          {!cambiado && s.saldo > 0 && !eligiendoMedio && (
            <Button size="sm" variant="outline" disabled={pending} onClick={() => setEligiendoMedio(true)}>Pagó {money(s.saldo)}</Button>
          )}
        </div>
      )}

      {eligiendoMedio && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-neutral-50 p-2">
          <span className="text-sm">¿Cómo pagó {money(s.saldo)}?</span>
          <Button size="sm" disabled={pending} onClick={() => pagar('EFECTIVO')}>Efectivo</Button>
          <Button size="sm" disabled={pending} onClick={() => pagar('TRANSFERENCIA')}>Transferencia</Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setEligiendoMedio(false)}>Cancelar</Button>
        </div>
      )}

      {s.cobros.length > 0 && (
        <ul className="mt-2 space-y-1">
          {s.cobros.map((c) => (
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
