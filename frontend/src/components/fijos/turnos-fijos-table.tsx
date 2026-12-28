'use client';
import { useState, useTransition } from 'react';
import Link from 'next/link';
import { Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm';
import type { Cancha, TurnoFijo } from '@/lib/types';
import { TurnoFijoDialog } from './turno-fijo-dialog';
import { ExcepcionDialog } from './excepcion-dialog';
import { CobrosDialog } from '@/components/reservas/cobros-dialog';
import { SemanasDialog } from '@/components/semanas/semanas-dialog';
import { MesesBloqueoDialog } from '@/components/bloqueos/meses-bloqueo-dialog';
import { mesesApiFijo } from '@/lib/meses-api';
import { EditarTurnoFijoDialog } from './editar-turno-fijo-dialog';
import { eliminarTurnoFijo, desactivarTurnoFijo, pasarFijoASemanal } from '@/lib/fijos-actions';
import { hoyAR } from '@/lib/fecha';
import { textoDeudaMensual } from '@/lib/fijo-cobro';

const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

// Vencido = el abono terminó antes de hoy (solo aplica a fijos con abono: uno por semana no "se renueva"). Acá no hay una fecha "que se está mirando" como en
// la agenda: la lista de fijos siempre se compara contra el día real.
function abonoVencido(t: TurnoFijo): boolean {
  return t.montoAbono != null && t.vigenciaHasta != null && t.vigenciaHasta < hoyAR();
}

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

// Lo que falta cobrar del abono. null si el fijo no tiene abono o ya está todo pago.
function saldoAbono(t: TurnoFijo): number | null {
  if (t.montoAbono == null) return null;
  const saldo = Math.max(0, Number(t.montoAbono) - Number(t.abonoPagado ?? 0));
  return saldo > 0 ? saldo : null;
}

function BadgeDebeAbono({ saldo }: { saldo: number }) {
  return (
    <span className="ml-1 inline-block rounded bg-amber-500 px-1.5 py-0.5 text-xs font-bold text-white">
      DEBE {money(saldo)}
    </span>
  );
}

function BadgeDebeMes({ d }: { d: TurnoFijo['deudaMensual'] }) {
  const texto = textoDeudaMensual(d);
  if (!texto) return null;
  return <span className="ml-1 inline-block rounded bg-amber-500 px-1.5 py-0.5 text-xs font-bold text-white">{texto}</span>;
}

function BadgeAbonoVencido() {
  return (
    <span className="ml-1 inline-block rounded bg-red-600 px-1.5 py-0.5 text-xs font-bold text-white">
      ABONO VENCIDO — RENOVAR
    </span>
  );
}

export function TurnosFijosTable({ fijos, canchas }: { fijos: TurnoFijo[]; canchas: Cancha[] }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [excepcionOpen, setExcepcionOpen] = useState(false);
  const [selectedTurno, setSelectedTurno] = useState<TurnoFijo | null>(null);
  const [seleccion, setSeleccion] = useState<TurnoFijo | null>(null);
  const [cobrosFijoId, setCobrosFijoId] = useState<string | null>(null);
  const [editando, setEditando] = useState<TurnoFijo | null>(null);
  // Abrir el editor ya en "pasar a cobro por mes" (atajo del menú de un fijo que cobra por semana).
  const [editandoAMensual, setEditandoAMensual] = useState(false);
  const [semanasDe, setSemanasDe] = useState<TurnoFijo | null>(null);
  const [mesesDe, setMesesDe] = useState<TurnoFijo | null>(null);
  const [pending, start] = useTransition();
  const confirm = useConfirm();

  function abrirExcepcion(t: TurnoFijo) { setSeleccion(null); setSelectedTurno(t); setExcepcionOpen(true); }
  function act(fn: () => Promise<{ ok: boolean; error?: string }>, okMsg: string, close = false) {
    start(async () => { const r = await fn(); if (r.ok) { toast.success(okMsg); if (close) setSeleccion(null); } else { toast.error(r.error ?? 'Error'); } });
  }
  async function eliminar(t: TurnoFijo) {
    if (await confirm({ title: '¿Eliminar el turno fijo?', description: `Vas a eliminar el turno fijo de ${t.clienteNombre}. No se puede deshacer.${t.montoAbono != null || t.montoMensual != null ? ' Lo ya cobrado se conserva en la caja.' : ''}`, confirmLabel: 'Eliminar', destructive: true })) {
      act(() => eliminarTurnoFijo(t.id), 'Turno fijo eliminado', true);
    }
  }
  async function pasarASemanal(t: TurnoFijo) {
    setSeleccion(null);
    if (await confirm({ title: '¿Pasar a cobro por semana?', description: `El turno de ${t.clienteNombre} deja de cobrar ${t.montoMensual != null ? 'por mes' : 'un abono'} y pasa a cobrarse semana por semana. Lo ya cobrado se conserva en la caja. No se puede volver atrás.${t.vigenciaHasta ? ` Ojo: el turno sigue figurando solo hasta el ${t.vigenciaHasta.split('-').reverse().join('/')} (fin del período); si va a seguir, cambiá el período desde Editar.` : ''}`, confirmLabel: 'Pasar a semanal' })) {
      act(() => pasarFijoASemanal(t.id), 'Ahora cobra por semana', true);
    }
  }
  async function desactivar(t: TurnoFijo) {
    // Desactivar oculta el fijo y libera el horario sin borrarlo (útil para renovar con un fijo
    // nuevo). Eliminar también se puede con abono: el cobro se conserva en la caja.
    if (await confirm({ title: '¿Desactivar el turno fijo?', description: `Vas a desactivar el turno fijo de ${t.clienteNombre}. Deja de mostrarse y libera el horario, pero no se borra.`, confirmLabel: 'Desactivar', destructive: true })) {
      act(() => desactivarTurnoFijo(t.id), 'Turno fijo desactivado', true);
    }
  }

  return (
    <>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Turnos fijos</h1>
        <div className="flex gap-2">
          <Link href="/turnos-fijos/disponibilidad" className="inline-flex h-8 items-center rounded-lg border bg-white px-3 text-sm font-medium hover:bg-neutral-50"><Search className="mr-1 h-4 w-4" /> Ver disponibilidad</Link>
          <Button onClick={() => setDialogOpen(true)}><Plus className="mr-1 h-4 w-4" /> Nuevo turno fijo</Button>
        </div>
      </div>

      {fijos.length === 0 ? (
        <p className="rounded-lg border bg-white p-8 text-center text-sm text-neutral-600">No hay turnos fijos todavía.</p>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block rounded-lg border bg-white">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Cliente</TableHead><TableHead>Cancha</TableHead><TableHead>Día</TableHead><TableHead>Horario</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {fijos.map((t) => (
                  <TableRow key={t.id} onClick={() => setSeleccion(t)} className="cursor-pointer hover:bg-neutral-50">
                    <TableCell className="font-medium">{t.clienteNombre}{abonoVencido(t) && <BadgeAbonoVencido />}{saldoAbono(t) != null && <BadgeDebeAbono saldo={saldoAbono(t)!} />}<BadgeDebeMes d={t.deudaMensual} />{t.nota && <span className="mt-0.5 block text-xs font-normal text-neutral-500">{t.nota}</span>}</TableCell>
                    <TableCell className="text-neutral-600">{t.cancha?.nombre ?? '—'}</TableCell>
                    <TableCell>{DIAS[t.diaSemana] ?? t.diaSemana}</TableCell>
                    <TableCell>{t.horaInicio}–{t.horaFin}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Mobile stacked cards */}
          <div className="md:hidden space-y-3">
            {fijos.map((t) => (
              <button key={t.id} type="button" onClick={() => setSeleccion(t)} className="block w-full rounded-lg border bg-white p-3 text-left transition active:scale-[0.99]">
                <span className="block text-sm font-medium">{t.clienteNombre}{abonoVencido(t) && <BadgeAbonoVencido />}{saldoAbono(t) != null && <BadgeDebeAbono saldo={saldoAbono(t)!} />}<BadgeDebeMes d={t.deudaMensual} /></span>
                <span className="mt-2 block space-y-1 text-sm text-neutral-600">
                  <span className="block"><span className="text-xs text-neutral-500">Cancha</span> {t.cancha?.nombre ?? '—'}</span>
                  <span className="block"><span className="text-xs text-neutral-500">Día</span> {DIAS[t.diaSemana] ?? t.diaSemana}</span>
                  <span className="block"><span className="text-xs text-neutral-500">Horario</span> {t.horaInicio}–{t.horaFin}</span>
                  {t.nota && <span className="block"><span className="text-xs text-neutral-500">Nota</span> {t.nota}</span>}
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      <Sheet open={seleccion !== null} onOpenChange={(o) => { if (!o) setSeleccion(null); }}>
        {seleccion && (
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{seleccion.clienteNombre}{abonoVencido(seleccion) && <BadgeAbonoVencido />}<BadgeDebeMes d={seleccion.deudaMensual} /></SheetTitle>
              <p className="text-sm text-neutral-600">{seleccion.cancha?.nombre ?? '—'} · {DIAS[seleccion.diaSemana] ?? seleccion.diaSemana} {seleccion.horaInicio}–{seleccion.horaFin}</p>
              {seleccion.nota && <p className="text-sm text-neutral-600">Nota: {seleccion.nota}</p>}
              {seleccion.montoMensual != null && (
                <p className="text-sm text-neutral-600">Cobra por mes · {money(seleccion.montoMensual)} por mes{seleccion.vigenciaDesde && seleccion.vigenciaHasta ? ` · del ${seleccion.vigenciaDesde.split('-').reverse().join('/')} al ${seleccion.vigenciaHasta.split('-').reverse().join('/')}` : ''}</p>
              )}
              {seleccion.montoAbono != null && (
                <p className="text-sm text-neutral-600">
                  Abono {money(seleccion.montoAbono)} · pagado {money(Number(seleccion.abonoPagado ?? 0))}
                  {saldoAbono(seleccion) != null
                    ? <> · <span className="font-medium text-amber-700">debe {money(saldoAbono(seleccion)!)}</span></>
                    : Number(seleccion.abonoPagado ?? 0) > Number(seleccion.montoAbono)
                      ? <> · <span className="font-medium text-red-600">cobrado de más {money(Number(seleccion.abonoPagado) - Number(seleccion.montoAbono))}</span></>
                      : ' · al día'}
                </p>
              )}
            </SheetHeader>
            <div className="flex flex-col gap-2">
              {seleccion.montoAbono != null ? (
                <Button className="h-11 w-full" disabled={pending} onClick={() => { setCobrosFijoId(seleccion.id); setSeleccion(null); }}>Cobros del abono</Button>
              ) : seleccion.montoMensual != null ? (
                <Button className="h-11 w-full" disabled={pending} onClick={() => { setMesesDe(seleccion); setSeleccion(null); }}>Cobros por mes</Button>
              ) : (
                <Button className="h-11 w-full" disabled={pending} onClick={() => { setSemanasDe(seleccion); setSeleccion(null); }}>Cobro por semana</Button>
              )}
              {(seleccion.montoAbono != null || seleccion.montoMensual != null) && (
                <Button variant="outline" className="h-11 w-full" disabled={pending} onClick={() => void pasarASemanal(seleccion)}>Pasar a cobro por semana</Button>
              )}
              {seleccion.montoAbono == null && seleccion.montoMensual == null && (
                <Button variant="outline" className="h-11 w-full" disabled={pending} onClick={() => { setEditandoAMensual(true); setEditando(seleccion); setSeleccion(null); }}>Pasar a cobro por mes</Button>
              )}
              <Button variant="outline" className="h-11 w-full" disabled={pending} onClick={() => { setEditandoAMensual(false); setEditando(seleccion); setSeleccion(null); }}>Editar</Button>
              <Button variant="outline" className="h-11 w-full" disabled={pending} onClick={() => abrirExcepcion(seleccion)}>Liberar fecha</Button>
              {seleccion.activo && (
                <Button variant="outline" className="h-11 w-full" disabled={pending} onClick={() => desactivar(seleccion)}>Desactivar</Button>
              )}
              <Button variant="ghost" className="h-11 w-full text-red-600" disabled={pending} onClick={() => eliminar(seleccion)}>Eliminar</Button>
            </div>
          </SheetContent>
        )}
      </Sheet>

      <SemanasDialog key={semanasDe?.id ?? 'none'} tipo="turnos-fijos" id={semanasDe?.id ?? null} titulo={semanasDe ? `${semanasDe.clienteNombre} · ${semanasDe.cancha?.nombre ?? '—'} · ${DIAS[semanasDe.diaSemana] ?? semanasDe.diaSemana} ${semanasDe.horaInicio}–${semanasDe.horaFin}` : ''} open={semanasDe !== null} onOpenChange={(o) => { if (!o) setSemanasDe(null); }} />
      <MesesBloqueoDialog key={`m-${mesesDe?.id ?? 'none'}`} api={mesesApiFijo} bloqueoId={mesesDe?.id ?? null} titulo={mesesDe ? `${mesesDe.clienteNombre} · ${mesesDe.cancha?.nombre ?? '—'} · ${DIAS[mesesDe.diaSemana] ?? mesesDe.diaSemana} ${mesesDe.horaInicio}–${mesesDe.horaFin}` : ''} open={mesesDe !== null} onOpenChange={(o) => { if (!o) setMesesDe(null); }} />
      <CobrosDialog fijoId={cobrosFijoId} open={cobrosFijoId !== null} onOpenChange={(o) => { if (!o) setCobrosFijoId(null); }} />
      {editando && <EditarTurnoFijoDialog key={editando.id + String(editandoAMensual)} turno={editando} pasarAMensualInicial={editandoAMensual} canchas={canchas} onClose={() => setEditando(null)} />}
      <TurnoFijoDialog open={dialogOpen} onOpenChange={setDialogOpen} canchas={canchas} />
      <ExcepcionDialog key={selectedTurno?.id ?? 'none'} open={excepcionOpen} onOpenChange={setExcepcionOpen} turno={selectedTurno} />
    </>
  );
}
