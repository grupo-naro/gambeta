'use client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HoraInput } from '@/components/ui/hora-input';
import { normalizeHora } from '@/lib/hora';
import { Label } from '@/components/ui/label';
import type { Cancha } from '@/lib/types';
import { turnoFijoSchema } from '@/lib/validators';
import { crearTurnoFijo } from '@/lib/fijos-actions';
import { errorPeriodoFijo, periodoParaEnviar, type ModoCobro } from '@/lib/fijo-cobro';
import { previewWhatsapp } from '@/lib/whatsapp';
import { useClienteAutocomplete } from '@/lib/use-cliente-autocomplete';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

export function TurnoFijoDialog({
  open,
  onOpenChange,
  canchas,
  inicial,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  canchas: Cancha[];
  /** Valores con los que arranca (p. ej. al venir de la pantalla de disponibilidad). El padre cambia el `key` para reiniciarlos. */
  inicial?: { canchaId: string; diaSemana: number; horaInicio: string; horaFin: string };
}) {
  const [canchaId, setCanchaId] = useState(inicial?.canchaId ?? canchas[0]?.id ?? '');
  const [diaSemana, setDiaSemana] = useState(String(inicial?.diaSemana ?? 1));
  const [horaInicio, setHoraInicio] = useState(inicial?.horaInicio ?? '');
  const [horaFin, setHoraFin] = useState(inicial?.horaFin ?? '');
  const [clienteNombre, setClienteNombre] = useState('');
  const [nota, setNota] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const clienteEncontrado = useClienteAutocomplete(whatsapp, setClienteNombre);
  const [modo, setModo] = useState<ModoCobro>('semana');
  const conAbono = modo === 'mes';
  const [vigenciaDesde, setVigenciaDesde] = useState('');
  const [vigenciaHasta, setVigenciaHasta] = useState('');
  const [montoAbono, setMontoAbono] = useState('');
  const [montoMensual, setMontoMensual] = useState('');
  const [medioAbono, setMedioAbono] = useState<'EFECTIVO' | 'TRANSFERENCIA'>('EFECTIVO');
  // Por defecto paga todo el abono. Si no, se carga cuánto pagó ahora y el resto queda de saldo.
  const [pagoParcial, setPagoParcial] = useState(false);
  const [montoPagado, setMontoPagado] = useState('');
  const [pending, start] = useTransition();
  const saldoAbono = Math.max(0, Number(montoAbono || 0) - Number(montoPagado || 0));

  function handleOpenChange(nextOpen: boolean) {
    if (nextOpen) {
      setCanchaId(inicial?.canchaId ?? canchas[0]?.id ?? '');
      setDiaSemana(String(inicial?.diaSemana ?? 1));
      setHoraInicio(inicial?.horaInicio ?? '');
      setHoraFin(inicial?.horaFin ?? '');
      setClienteNombre('');
      setNota('');
      setWhatsapp('');
      setModo('semana');
      setVigenciaDesde('');
      setVigenciaHasta('');
      setMontoAbono('');
      setMontoMensual('');
      setMedioAbono('EFECTIVO');
      setPagoParcial(false);
      setMontoPagado('');
    }
    onOpenChange(nextOpen);
  }

  function submit() {
    const hi = normalizeHora(horaInicio);
    const hf = normalizeHora(horaFin);
    if (!hi || !hf) { toast.error('Hora inválida. Usá formato 24h, ej: 21:00'); return; }
    const parsed = turnoFijoSchema.safeParse({ canchaId, clienteNombre, whatsapp, diaSemana, horaInicio: hi, horaFin: hf, nota: nota.trim() || undefined });
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    const errPeriodo = errorPeriodoFijo(modo, vigenciaDesde, vigenciaHasta);
    if (errPeriodo) { toast.error(errPeriodo); return; }
    if (conAbono) {
      const monto = Number(montoAbono);
      if (!montoAbono || !(monto > 0)) { toast.error('Ingresá el monto del abono'); return; }
      if (pagoParcial) {
        // Vacío no vale: "no pagó nada" se carga como 0 a propósito, para no confundirlo con un olvido.
        if (montoPagado.trim() === '' || !(Number(montoPagado) >= 0)) { toast.error('Ingresá cuánto pagó ahora (0 si todavía no pagó)'); return; }
        if (Number(montoPagado) > monto) { toast.error('Lo pagado no puede superar el monto del abono'); return; }
      }
    }
    if (modo === 'mensual' && !(Number(montoMensual) > 0)) { toast.error('Ingresá el valor de cada mes'); return; }
    start(async () => {
      // Con abono van los cuatro campos juntos (período, monto y medio); por semana va solo el período, si se puso.
      // Mandar campos vacíos haría fallar el validador del backend.
      const abono = conAbono
        ? {
            vigenciaDesde, vigenciaHasta, montoAbono: Number(montoAbono), medioAbono,
            // Sin montoPagado el backend asume que pagó el total.
            ...(pagoParcial ? { montoPagado: Number(montoPagado) } : {}),
          }
        : modo === 'mensual' ? { vigenciaDesde, vigenciaHasta, montoMensual: Number(montoMensual) }
        : periodoParaEnviar(vigenciaDesde, vigenciaHasta);
      const r = await crearTurnoFijo({ ...parsed.data, ...abono });
      if (r.ok) { toast.success('Turno fijo creado'); onOpenChange(false); }
      else toast.error(r.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nuevo turno fijo</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="tf-cancha">Cancha</Label>
            <select id="tf-cancha" value={canchaId} onChange={(e) => setCanchaId(e.target.value)} className="w-full rounded-md border px-2 py-1.5">
              {canchas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tf-dia">Día</Label>
            <select id="tf-dia" value={diaSemana} onChange={(e) => setDiaSemana(e.target.value)} className="w-full rounded-md border px-2 py-1.5">
              {DIAS.map((d, i) => <option key={i} value={String(i)}>{d}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="tf-inicio">Hora inicio</Label>
              <HoraInput id="tf-inicio" value={horaInicio} onChange={setHoraInicio} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="tf-fin">Hora fin</Label>
              <HoraInput id="tf-fin" value={horaFin} onChange={setHoraFin} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="tf-whatsapp">WhatsApp</Label>
            <Input id="tf-whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="11 3662 0274" />
            {whatsapp.trim() !== '' && (
              previewWhatsapp(whatsapp)
                ? <p className="text-xs text-muted-foreground">Se guardará como: {previewWhatsapp(whatsapp)}</p>
                : <p className="text-xs text-destructive">Número inválido. Ingresá los 10 dígitos (ej: 11 3662 0274).</p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="tf-cliente">Cliente</Label>
            <Input id="tf-cliente" value={clienteNombre} onChange={(e) => setClienteNombre(e.target.value)} placeholder="Nombre del cliente" />
            {clienteEncontrado && <p className="text-xs text-emerald-600">Cliente existente</p>}
          </div>
          <div className="space-y-1">
            <Label htmlFor="tf-nota">Nota (opcional)</Label>
            <textarea id="tf-nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={500}
              placeholder="Ej: paga siempre en efectivo, trae su pelota…" className="w-full rounded-md border px-2 py-1.5 text-sm" />
          </div>
          <div className="space-y-1">
            <Label>¿Cómo paga?</Label>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Forma de pago">
              {([['semana', 'Por semana'], ['mensual', 'Por mes'], ['mes', 'Abono único']] as const).map(([v, label]) => (
                <button key={v} type="button" role="radio" aria-checked={modo === v} onClick={() => setModo(v)}
                  className={`rounded-md border px-3 py-2 text-sm font-medium ${modo === v ? 'border-emerald-600 bg-emerald-50' : 'border-neutral-300'}`}>
                  {label}
                </button>
              ))}
            </div>
          </div>
          {modo === 'semana' && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Cada semana se cobra por separado: después, en &quot;Cobro por semana&quot;, ponés el monto y si pagó.
                El período es opcional (ej. todo diciembre); sin fechas el turno queda todo el año.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sem-desde">Desde (opcional)</Label>
                  <input id="sem-desde" type="date" value={vigenciaDesde} onChange={(e) => setVigenciaDesde(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sem-hasta">Hasta (opcional)</Label>
                  <input id="sem-hasta" type="date" value={vigenciaHasta} onChange={(e) => setVigenciaHasta(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
              </div>
            </div>
          )}
          {modo === 'mensual' && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Cada mes del período se cobra por separado: después, en &quot;Cobros por mes&quot;, ponés el monto de cada mes y si pagó. Los turnos salen $0. Si más adelante alargás el período, aparecen los meses nuevos.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="men-desde">Desde</Label>
                  <input id="men-desde" type="date" value={vigenciaDesde} onChange={(e) => setVigenciaDesde(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="men-hasta">Hasta</Label>
                  <input id="men-hasta" type="date" value={vigenciaHasta} onChange={(e) => setVigenciaHasta(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="men-monto">Valor de cada mes</Label>
                <Input id="men-monto" type="number" min={1} value={montoMensual} onChange={(e) => setMontoMensual(e.target.value)} />
                <p className="text-xs text-muted-foreground">Cada mes se puede cambiar después.</p>
              </div>
            </div>
          )}
          {conAbono && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Los turnos de este fijo van a salir $0. El abono se registra como cobro al guardar.
              </p>
              <p className="text-xs text-muted-foreground">
                El turno solo figura dentro de este período: pasado el &quot;Hasta&quot; (inclusive) deja de
                aparecer y el horario queda libre. Para seguir, renovalo cargando un fijo nuevo.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="abono-desde">Desde</Label>
                  <input id="abono-desde" type="date" value={vigenciaDesde} onChange={(e) => setVigenciaDesde(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="abono-hasta">Hasta</Label>
                  <input id="abono-hasta" type="date" value={vigenciaHasta} onChange={(e) => setVigenciaHasta(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="abono-monto">Monto del abono</Label>
                  <Input id="abono-monto" type="number" min={1} value={montoAbono} onChange={(e) => setMontoAbono(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="abono-medio">Medio</Label>
                  <select id="abono-medio" value={medioAbono} onChange={(e) => setMedioAbono(e.target.value as 'EFECTIVO' | 'TRANSFERENCIA')} className="w-full rounded-md border px-2 py-1.5">
                    <option value="EFECTIVO">Efectivo</option>
                    <option value="TRANSFERENCIA">Transferencia</option>
                  </select>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={pagoParcial} onChange={(e) => setPagoParcial(e.target.checked)} />
                Pagó solo una parte (el resto lo paga después)
              </label>
              {pagoParcial && (
                <div className="space-y-1">
                  <Label htmlFor="abono-pagado">Pagó ahora</Label>
                  <Input id="abono-pagado" type="number" min={0} value={montoPagado} onChange={(e) => setMontoPagado(e.target.value)} placeholder="0 si todavía no pagó" />
                  <p className="text-xs text-muted-foreground">
                    Saldo pendiente: ${saldoAbono.toLocaleString('es-AR')}. Después lo registrás desde el turno fijo, en &quot;Cobros del abono&quot;.
                  </p>
                </div>
              )}
            </div>
          )}
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={pending}>{pending ? 'Guardando…' : 'Crear turno fijo'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
