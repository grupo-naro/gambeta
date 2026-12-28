'use client';
import { useState, useTransition } from 'react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TIPOS, TAMANOS_FUTBOL, tipoLabel } from '@/lib/canchas-catalogo';
import { ponerTarifaPartido, eliminarTarifaPartido } from '@/lib/tarifas-partido-actions';
import type { TarifaPartido } from '@/lib/tarifas-partido';

const money = (n: number) => `$${n.toLocaleString('es-AR')}`;
const MOTIVO_LABEL = { TORNEO: 'Torneo / liga', CANCHA_ABIERTA: 'Cancha abierta' } as const;
const tamanoTxt = (t: TarifaPartido) => (t.jugadores === 0 ? 'Todos los tamaños' : `Fútbol ${t.jugadores}`);

/** Lista de precios por partido de torneos, ligas y cancha abierta. Guía para completar el valor de un evento. */
export function PreciosPartido({ tarifas }: { tarifas: TarifaPartido[] }) {
  const [motivo, setMotivo] = useState<'TORNEO' | 'CANCHA_ABIERTA'>('TORNEO');
  const [tipo, setTipo] = useState('futbol');
  const [jugadores, setJugadores] = useState('0');
  const [monto, setMonto] = useState('');
  const [pending, start] = useTransition();

  function agregar() {
    const m = Number(monto);
    if (!m || m <= 0) { toast.error('Poné el precio por partido'); return; }
    start(async () => {
      const r = await ponerTarifaPartido({ motivo, tipo, jugadores: tipo === 'futbol' ? Number(jugadores) : 0, monto: m });
      if (r.ok) { toast.success('Precio guardado'); setMonto(''); } else toast.error(r.error);
    });
  }
  function quitar(id: string) {
    start(async () => { const r = await eliminarTarifaPartido(id); if (r.ok) toast.success('Precio quitado'); else toast.error(r.error); });
  }

  return (
    <Card>
      <CardHeader><CardTitle>Precios por partido</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-neutral-600">
          Lo que vale un partido de torneo, liga o cancha abierta, distinto al turno normal. Al cargar un bloqueo con partidos, el valor se completa solo (precio × partidos) y lo podés corregir.
        </p>
        {tarifas.length > 0 && (
          <ul className="divide-y rounded-lg border">
            {tarifas.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                <span>{MOTIVO_LABEL[t.motivo]} · {tipoLabel(t.tipo)} · {tamanoTxt(t)}</span>
                <span className="flex items-center gap-3">
                  <strong>{money(t.monto)} <span className="font-normal text-neutral-500">por partido</span></strong>
                  <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => quitar(t.id)}>Quitar</Button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="pp-motivo">Evento</Label>
            <select id="pp-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value as 'TORNEO' | 'CANCHA_ABIERTA')} className="w-full rounded-md border px-2 py-1.5">
              <option value="TORNEO">Torneo / liga</option>
              <option value="CANCHA_ABIERTA">Cancha abierta</option>
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-tipo">Deporte</Label>
            <select id="pp-tipo" value={tipo} onChange={(e) => setTipo(e.target.value)} className="w-full rounded-md border px-2 py-1.5">
              {TIPOS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-tam">Tamaño</Label>
            <select id="pp-tam" disabled={tipo !== 'futbol'} value={tipo === 'futbol' ? jugadores : '0'} onChange={(e) => setJugadores(e.target.value)} className="w-full rounded-md border px-2 py-1.5">
              <option value="0">Todos</option>
              {TAMANOS_FUTBOL.map((n) => <option key={n} value={n}>Fútbol {n}</option>)}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="pp-monto">Por partido</Label>
            <Input id="pp-monto" type="number" min="0" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder="35000" />
          </div>
        </div>
        <Button type="button" onClick={agregar} disabled={pending}>Guardar precio</Button>
      </CardContent>
    </Card>
  );
}
