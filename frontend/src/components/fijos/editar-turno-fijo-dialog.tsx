'use client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { HoraInput } from '@/components/ui/hora-input';
import { Label } from '@/components/ui/label';
import { normalizeHora } from '@/lib/hora';
import { turnoFijoSchema } from '@/lib/validators';
import { editarTurnoFijo } from '@/lib/fijos-actions';
import { errorPeriodoFijo, periodoParaEditar } from '@/lib/fijo-cobro';
import { previewWhatsapp } from '@/lib/whatsapp';
import type { Cancha, TurnoFijo } from '@/lib/types';

/** 'YYYY-MM' del mes en curso (hora local del navegador, que es la del complejo). */
const mesDeHoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/**
 * Corrige un turno fijo ya cargado sin eliminarlo y rehacerlo. Se monta con `key={turno.id}` para
 * que el estado arranque con los datos del fijo elegido. Los pagos del abono NO se editan acá:
 * van por "Cobros del abono".
 */
export function EditarTurnoFijoDialog({
  turno, canchas, onClose, pasarAMensualInicial = false,
}: {
  turno: TurnoFijo;
  canchas: Cancha[];
  onClose: () => void;
  /** Abre el editor con "Pasar a cobro por mes" ya elegido (solo para fijos que cobran por semana). */
  pasarAMensualInicial?: boolean;
}) {
  const tieneAbono = turno.montoAbono != null;
  const tieneMensual = turno.montoMensual != null;
  const [canchaId, setCanchaId] = useState(turno.canchaId);
  const [diaSemana, setDiaSemana] = useState(String(turno.diaSemana));
  const [horaInicio, setHoraInicio] = useState(turno.horaInicio);
  const [horaFin, setHoraFin] = useState(turno.horaFin);
  const [clienteNombre, setClienteNombre] = useState(turno.clienteNombre);
  const [nota, setNota] = useState(turno.nota ?? '');
  const [whatsapp, setWhatsapp] = useState(turno.whatsapp ?? '');
  const [vigenciaDesde, setVigenciaDesde] = useState(() => (pasarAMensualInicial && (turno.vigenciaDesde ?? '').slice(0, 7) < mesDeHoy() ? mesDeHoy() + '-01' : (turno.vigenciaDesde ?? '')));
  const [vigenciaHasta, setVigenciaHasta] = useState(turno.vigenciaHasta ?? '');
  const [montoAbono, setMontoAbono] = useState(turno.montoAbono != null ? String(turno.montoAbono) : '');
  const [montoMensual, setMontoMensual] = useState(turno.montoMensual != null ? String(turno.montoMensual) : '');
  // Un fijo que cobra por semana puede pasar a cobro por mes: el valor mensual y el período pasan a ser obligatorios.
  const [pasaAMensual, setPasaAMensual] = useState(pasarAMensualInicial);
  const [pending, start] = useTransition();
  const esMensual = tieneMensual || pasaAMensual;

  function submit() {
    const hi = normalizeHora(horaInicio);
    const hf = normalizeHora(horaFin);
    if (!hi || !hf) { toast.error('Hora inválida. Usá formato 24h, ej: 21:00'); return; }
    const parsed = turnoFijoSchema.safeParse({ canchaId, clienteNombre, whatsapp, diaSemana, horaInicio: hi, horaFin: hf, nota: nota.trim() });
    if (!parsed.success) { toast.error(parsed.error.issues[0].message); return; }
    const errPeriodo = errorPeriodoFijo(tieneAbono ? 'mes' : esMensual ? 'mensual' : 'semana', vigenciaDesde, vigenciaHasta);
    if (errPeriodo) { toast.error(errPeriodo); return; }
    if (tieneAbono && !(Number(montoAbono) > 0)) { toast.error('Ingresá el monto del abono'); return; }
    if (esMensual && !(Number(montoMensual) > 0)) { toast.error('Ingresá el valor de cada mes'); return; }
    start(async () => {
      // El monto solo se manda si el fijo tiene abono (el backend rechaza editarlo si no); el período, siempre.
      const abono = tieneAbono ? { vigenciaDesde, vigenciaHasta, montoAbono: Number(montoAbono) }
        : esMensual ? { vigenciaDesde, vigenciaHasta, montoMensual: Number(montoMensual) }
        : periodoParaEditar(vigenciaDesde, vigenciaHasta);
      const r = await editarTurnoFijo(turno.id, { ...parsed.data, ...abono });
      if (r.ok) {
        toast.success(r.turnosCancelados > 0
          ? `Turno fijo actualizado. Se cancelaron ${r.turnosCancelados} turno(s) futuro(s) que tenían el horario anterior.`
          : 'Turno fijo actualizado');
        // El monto nuevo quedó por debajo de lo cobrado: se permite (suele ser un error de carga), pero
        // el cobro de más sigue en caja hasta que alguien lo anule.
        if (r.cobradoDeMas > 0) {
          toast.warning(`Ya se cobró $${r.cobradoDeMas.toLocaleString('es-AR')} de más que el nuevo monto. Revisá "Cobros del abono" y anulá el cobro que sobre.`, { duration: 10000 });
        }
        onClose();
      } else toast.error(r.error);
    });
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Editar turno fijo</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="ef-cancha">Cancha</Label>
            <select id="ef-cancha" value={canchaId} onChange={(e) => setCanchaId(e.target.value)} className="w-full rounded-md border px-2 py-1.5">
              {canchas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ef-dia">Día</Label>
            <select id="ef-dia" value={diaSemana} onChange={(e) => setDiaSemana(e.target.value)} className="w-full rounded-md border px-2 py-1.5">
              {DIAS.map((d, i) => <option key={i} value={String(i)}>{d}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="ef-inicio">Hora inicio</Label>
              <HoraInput id="ef-inicio" value={horaInicio} onChange={setHoraInicio} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ef-fin">Hora fin</Label>
              <HoraInput id="ef-fin" value={horaFin} onChange={setHoraFin} />
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="ef-whatsapp">WhatsApp</Label>
            <Input id="ef-whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} placeholder="11 3662 0274" />
            {whatsapp.trim() !== '' && (
              previewWhatsapp(whatsapp)
                ? <p className="text-xs text-muted-foreground">Se guardará como: {previewWhatsapp(whatsapp)}</p>
                : <p className="text-xs text-destructive">Número inválido. Ingresá los 10 dígitos (ej: 11 3662 0274).</p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ef-nota">Nota (opcional)</Label>
            <textarea id="ef-nota" value={nota} onChange={(e) => setNota(e.target.value)} rows={2} maxLength={500}
              placeholder="Vacía para borrar la nota" className="w-full rounded-md border px-2 py-1.5 text-sm" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ef-cliente">Cliente</Label>
            <Input id="ef-cliente" value={clienteNombre} onChange={(e) => setClienteNombre(e.target.value)} />
          </div>
          {tieneAbono && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Abono. Corregir el monto no modifica lo ya cobrado: los pagos se ven, se registran y se anulan en &quot;Cobros del abono&quot;. Podés bajarlo aunque ya se haya cobrado más.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="ef-desde">Desde</Label>
                  <input id="ef-desde" type="date" value={vigenciaDesde} onChange={(e) => setVigenciaDesde(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ef-hasta">Hasta</Label>
                  <input id="ef-hasta" type="date" value={vigenciaHasta} onChange={(e) => setVigenciaHasta(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ef-monto">Monto del abono</Label>
                <Input id="ef-monto" type="number" min={1} value={montoAbono} onChange={(e) => setMontoAbono(e.target.value)} />
              </div>
            </div>
          )}
          {tieneMensual && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Cobra por mes. Para seguir cobrando más meses, alargá el &quot;Hasta&quot;. Cambiar el valor rige desde el mes actual: los meses anteriores se quedan como estaban. Los pagos y el monto de cada mes se ven en &quot;Cobros por mes&quot;.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="ef-desde-m">Desde</Label>
                  <input id="ef-desde-m" type="date" value={vigenciaDesde} onChange={(e) => setVigenciaDesde(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ef-hasta-m">Hasta</Label>
                  <input id="ef-hasta-m" type="date" value={vigenciaHasta} onChange={(e) => setVigenciaHasta(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ef-monto-m">Valor de cada mes</Label>
                <Input id="ef-monto-m" type="number" min={1} value={montoMensual} onChange={(e) => setMontoMensual(e.target.value)} />
              </div>
            </div>
          )}
          {!tieneAbono && !tieneMensual && (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">
                Cobra por semana. Período opcional (ej. todo diciembre): fuera de esas fechas el turno no figura. Sin fechas queda todo el año.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="ef-desde-s">Desde</Label>
                  <input id="ef-desde-s" type="date" value={vigenciaDesde} onChange={(e) => setVigenciaDesde(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ef-hasta-s">Hasta</Label>
                  <input id="ef-hasta-s" type="date" value={vigenciaHasta} onChange={(e) => setVigenciaHasta(e.target.value)} className="w-full rounded-md border px-2 py-1.5" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox" checked={pasaAMensual}
                  onChange={(e) => {
                    setPasaAMensual(e.target.checked);
                    // Sugiere arrancar este mes (el período no puede empezar en un mes que ya pasó).
                    if (e.target.checked && vigenciaDesde.slice(0, 7) < mesDeHoy()) setVigenciaDesde(mesDeHoy() + '-01');
                  }}
                />
                Pasar a cobro por mes
              </label>
              {pasaAMensual && (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Se cobra un valor fijo por mes y los turnos del mes salen en $0. Elegí el período (obligatorio, desde este mes o un mes futuro). Lo ya cobrado por semana no cambia. Si ya cobraste semanas de este mes, ajustá el monto de ese mes en &quot;Cobros por mes&quot;.
                  </p>
                  <div className="space-y-1">
                    <Label htmlFor="ef-monto-p">Valor de cada mes</Label>
                    <Input id="ef-monto-p" type="number" min={1} value={montoMensual} onChange={(e) => setMontoMensual(e.target.value)} />
                  </div>
                </div>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Si cambiás el horario, los turnos futuros de este fijo que ya estaban generados se cancelan y se vuelven a generar con el horario nuevo.
          </p>
        </div>
        <DialogFooter>
          <Button onClick={submit} disabled={pending}>{pending ? 'Guardando…' : 'Guardar cambios'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
