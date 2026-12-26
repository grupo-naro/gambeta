'use client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { crearSponsor, editarSponsor } from '@/lib/sponsors-actions';
import type { Sponsor } from '@/lib/sponsors';

/** Alta o edición de un sponsor. El padre lo monta con key. El canon se puede ajustar mes a mes desde "Cobros por mes". */
export function SponsorDialog({ open, onOpenChange, sponsor, mesActual }: { open: boolean; onOpenChange: (o: boolean) => void; sponsor?: Sponsor; mesActual: string }) {
  const editando = !!sponsor;
  const [nombre, setNombre] = useState(sponsor?.nombre ?? '');
  const [contacto, setContacto] = useState(sponsor?.contacto ?? '');
  const [descripcion, setDescripcion] = useState(sponsor?.descripcion ?? '');
  const [monto, setMonto] = useState(sponsor ? String(sponsor.montoMensual) : '');
  const [dia, setDia] = useState(sponsor ? String(sponsor.diaVencimiento) : '10');
  const [desde, setDesde] = useState(sponsor?.desde ?? mesActual);
  const [hasta, setHasta] = useState(sponsor?.hasta ?? '');
  const [pending, start] = useTransition();

  function submit() {
    if (!nombre.trim()) { toast.error('Poné el nombre del sponsor'); return; }
    if (!(Number(monto) > 0)) { toast.error('Ingresá el canon mensual'); return; }
    const d = Number(dia);
    if (!Number.isInteger(d) || d < 1 || d > 28) { toast.error('El día de vencimiento va de 1 a 28'); return; }
    if (!desde) { toast.error('Elegí el mes en que empieza'); return; }
    if (hasta && hasta < desde) { toast.error('El fin del contrato no puede ser anterior al inicio'); return; }
    start(async () => {
      const base = { nombre: nombre.trim(), contacto: contacto.trim() || null, descripcion: descripcion.trim() || null, montoMensual: Number(monto), diaVencimiento: d, desde, hasta: hasta || null };
      const r = sponsor ? await editarSponsor(sponsor.id, base) : await crearSponsor(base);
      if (r.ok) { toast.success(editando ? 'Sponsor actualizado' : 'Sponsor cargado'); onOpenChange(false); } else toast.error(r.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editando ? 'Editar sponsor' : 'Nuevo sponsor'}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1"><Label htmlFor="sp-nombre">Nombre</Label><Input id="sp-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Bebidas Sol" /></div>
          <div className="space-y-1"><Label htmlFor="sp-contacto">Contacto (opcional)</Label><Input id="sp-contacto" value={contacto} onChange={(e) => setContacto(e.target.value)} placeholder="Nombre y teléfono" /></div>
          <div className="space-y-1"><Label htmlFor="sp-desc">Qué recibe a cambio (opcional)</Label><Input id="sp-desc" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} placeholder="Cartel en la cancha 1, logo en las camisetas…" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label htmlFor="sp-monto">Canon mensual ($)</Label><Input id="sp-monto" type="number" min="0" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="sp-dia">Vence el día</Label><Input id="sp-dia" type="number" min="1" max="28" value={dia} onChange={(e) => setDia(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="sp-desde">Empieza en</Label><Input id="sp-desde" type="month" value={desde} onChange={(e) => setDesde(e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="sp-hasta">Termina en (opcional)</Label><Input id="sp-hasta" type="month" value={hasta} onChange={(e) => setHasta(e.target.value)} /></div>
          </div>
          <p className="text-xs text-muted-foreground">Te avisamos desde 5 días antes del vencimiento si el mes no está pago. Para dar de baja al sponsor, poné el mes en que termina.</p>
        </div>
        <DialogFooter><Button onClick={submit} disabled={pending}>{pending ? 'Guardando…' : editando ? 'Guardar cambios' : 'Cargar sponsor'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
