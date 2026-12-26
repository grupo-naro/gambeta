'use client';
import { useState, useTransition } from 'react';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import { MesesBloqueoDialog } from '@/components/bloqueos/meses-bloqueo-dialog';
import { eliminarSponsor } from '@/lib/sponsors-actions';
import { mesesApiSponsor } from '@/lib/meses-api';
import { contratoTexto, lineaAlerta, type AlertasSponsors, type Sponsor } from '@/lib/sponsors';
import { SponsorDialog } from './sponsor-dialog';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Los sponsors con su canon y vencimiento, los avisos de pago y el cobro mes a mes. */
export function SponsorsPanel({ sponsors, avisos, mesActual }: { sponsors: Sponsor[]; avisos: AlertasSponsors; mesActual: string }) {
  const [nuevo, setNuevo] = useState(false);
  const [editando, setEditando] = useState<Sponsor | null>(null);
  const [mesesDe, setMesesDe] = useState<Sponsor | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();

  async function eliminar(s: Sponsor) {
    if (!(await confirm({ title: '¿Eliminar el sponsor?', description: `Se elimina ${s.nombre}. Si ya tiene pagos no se puede: en ese caso poné el mes en que termina el contrato.`, confirmLabel: 'Eliminar', destructive: true }))) return;
    start(async () => { const r = await eliminarSponsor(s.id); if (r.ok) toast.success('Sponsor eliminado'); else toast.error(r.error); });
  }
  const abrir = (id: string) => setMesesDe(sponsors.find((s) => s.id === id) ?? null);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Sponsors</h1>
        <Button onClick={() => setNuevo(true)}><Plus className="mr-1 h-4 w-4" /> Nuevo sponsor</Button>
      </div>

      {avisos.alertas.length > 0 && (
        <section className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          <h2 className="mb-2 text-sm font-semibold text-amber-900">Pagos pendientes ({avisos.resumen.cantidad}) · {money(avisos.resumen.saldo)}</h2>
          <ul className="space-y-1 text-sm">
            {avisos.alertas.map((a) => (
              <li key={`${a.sponsorId}-${a.mes}`} className="flex flex-wrap items-center justify-between gap-2">
                <span className={a.vencido ? 'font-medium text-red-700' : 'text-amber-900'}>{lineaAlerta(a)}</span>
                <Button size="sm" variant="outline" onClick={() => abrir(a.sponsorId)}>Registrar pago</Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sponsors.length === 0 ? (
        <p className="rounded-lg border bg-white p-8 text-center text-sm text-neutral-600">Todavía no cargaste sponsors.</p>
      ) : (
        <ul className="space-y-2">
          {sponsors.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3">
              <div>
                <div className="font-medium">{s.nombre}</div>
                <div className="text-sm text-neutral-600">{money(s.montoMensual)} por mes · vence el {s.diaVencimiento} · {contratoTexto(s)}</div>
                {s.descripcion && <div className="text-sm text-neutral-500">{s.descripcion}</div>}
                {s.contacto && <div className="text-xs text-neutral-500">Contacto: {s.contacto}</div>}
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={() => setMesesDe(s)}>Cobros por mes</Button>
                <Button size="sm" variant="outline" onClick={() => setEditando(s)}>Editar</Button>
                <Button size="sm" variant="ghost" className="text-red-600" disabled={pending} onClick={() => void eliminar(s)}>Eliminar</Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <SponsorDialog key={`n-${nuevo}`} open={nuevo} onOpenChange={setNuevo} mesActual={mesActual} />
      {editando && <SponsorDialog key={editando.id} sponsor={editando} open onOpenChange={(o) => { if (!o) setEditando(null); }} mesActual={mesActual} />}
      <MesesBloqueoDialog key={`m-${mesesDe?.id ?? 'none'}`} api={mesesApiSponsor} bloqueoId={mesesDe?.id ?? null} titulo={mesesDe ? `${mesesDe.nombre} · canon ${money(mesesDe.montoMensual)}` : ''} open={mesesDe !== null} onOpenChange={(o) => { if (!o) setMesesDe(null); }} />
    </div>
  );
}
