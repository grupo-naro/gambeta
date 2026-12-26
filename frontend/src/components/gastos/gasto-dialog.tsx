'use client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { crearGasto, editarGasto } from '@/lib/gastos-actions';
import { pesosDeGasto, type Gasto, type MonedaGasto } from '@/lib/gastos';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Cargar o corregir un gasto. En dólares pide la cotización del dólar de compra y muestra cuánto son en pesos. El padre lo monta con key. */
export function GastoDialog({ open, onOpenChange, gasto, hoy, ultimaCotizacion }: {
  open: boolean; onOpenChange: (o: boolean) => void; gasto?: Gasto; hoy: string; ultimaCotizacion: number | null;
}) {
  const editando = !!gasto;
  const [fecha, setFecha] = useState(gasto?.fecha ?? hoy);
  const [concepto, setConcepto] = useState(gasto?.concepto ?? '');
  const [moneda, setMoneda] = useState<MonedaGasto>(gasto?.moneda ?? 'ARS');
  const [monto, setMonto] = useState(gasto ? String(gasto.monto) : '');
  const [cotizacion, setCotizacion] = useState(gasto?.cotizacion != null ? String(gasto.cotizacion) : ultimaCotizacion != null ? String(ultimaCotizacion) : '');
  const [pending, start] = useTransition();
  const enPesos = Number(monto) > 0 ? pesosDeGasto(moneda, Number(monto), cotizacion ? Number(cotizacion) : null) : null;

  function submit() {
    if (!concepto.trim()) { toast.error('Poné en qué se gastó'); return; }
    if (!(Number(monto) > 0)) { toast.error('Ingresá el monto'); return; }
    if (moneda === 'USD' && !(Number(cotizacion) > 0)) { toast.error('Ingresá la cotización del dólar de compra'); return; }
    start(async () => {
      const base = { fecha, concepto: concepto.trim(), moneda, monto: Number(monto) };
      const r = gasto
        ? await editarGasto(gasto.id, { ...base, cotizacion: moneda === 'USD' ? Number(cotizacion) : null })
        : await crearGasto({ ...base, ...(moneda === 'USD' ? { cotizacion: Number(cotizacion) } : {}) });
      if (r.ok) { toast.success(editando ? 'Gasto actualizado' : 'Gasto cargado'); onOpenChange(false); } else toast.error(r.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{editando ? 'Editar gasto' : 'Nuevo gasto'}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="g-concepto">¿En qué se gastó?</Label>
            <Input id="g-concepto" value={concepto} onChange={(e) => setConcepto(e.target.value)} placeholder="Luz, redes de pádel, limpieza…" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="g-fecha">Fecha</Label>
            <Input id="g-fecha" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label>Moneda</Label>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Moneda">
              {([['ARS', 'Pesos'], ['USD', 'Dólares']] as const).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={moneda === v} onClick={() => setMoneda(v)}
                  className={`rounded-md border px-3 py-2 text-sm font-medium ${moneda === v ? 'border-emerald-600 bg-emerald-50' : 'border-neutral-300'}`}>{label}</button>
              ))}
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="g-monto">Monto {moneda === 'USD' ? 'en dólares' : 'en pesos'}</Label>
            <Input id="g-monto" type="number" min="0" step="0.01" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </div>
          {moneda === 'USD' && (
            <div className="space-y-1">
              <Label htmlFor="g-cotizacion">Dólar de compra (pesos por dólar)</Label>
              <Input id="g-cotizacion" type="number" min="0" step="0.01" value={cotizacion} onChange={(e) => setCotizacion(e.target.value)} placeholder="1250" />
              <p className="text-xs text-muted-foreground">A este valor se pasa el gasto a pesos para los totales. Queda guardado en el gasto: si después cambia el dólar, este no se modifica.</p>
            </div>
          )}
          {moneda === 'USD' && enPesos != null && <p className="text-sm font-medium">Son {money(enPesos)}</p>}
        </div>
        <DialogFooter><Button onClick={submit} disabled={pending}>{pending ? 'Guardando…' : editando ? 'Guardar cambios' : 'Cargar gasto'}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
