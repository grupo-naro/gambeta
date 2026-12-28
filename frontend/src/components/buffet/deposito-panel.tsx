'use client';
import { useState, useTransition } from 'react';
import { Plus, Trash2, Warehouse } from 'lucide-react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ProductoBuffet, MovimientoDeposito } from '@/lib/types';
import { ingresarDeposito, pasarDeDeposito, devolverAlDeposito, type LineaDeposito } from '@/lib/buffet-admin-actions';

type Destino = { id: string; nombre: string };
type Modo = 'ingreso' | 'traslado' | 'devolucion';
type Fila = { productoId: string; cantidad: string };

const fechaCorta = (iso: string) => new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Argentina/Buenos_Aires' });

function LineasDialog({ modo, open, onOpenChange, productos, destinos }: {
  modo: Modo; open: boolean; onOpenChange: (o: boolean) => void; productos: ProductoBuffet[]; destinos: Destino[];
}) {
  const ingreso = modo === 'ingreso';
  const devolucion = modo === 'devolucion';
  // Para pasar a un mostrador solo se ofrece lo que hay en el depósito; para devolver, lo que hay en los mostradores.
  const elegibles = (ingreso ? productos.filter((p) => p.activo) : devolucion ? productos.filter((p) => p.stock > 0) : productos.filter((p) => (p.stockDeposito ?? 0) > 0)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const [filas, setFilas] = useState<Fila[]>([{ productoId: '', cantidad: '' }]);
  const [nota, setNota] = useState('');
  const [destino, setDestino] = useState(destinos[0]?.id ?? '');
  const [pending, start] = useTransition();

  const set = (i: number, patch: Partial<Fila>) => setFilas((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const enDeposito = (id: string) => productos.find((p) => p.id === id)?.stockDeposito ?? 0;

  function guardar() {
    const items: LineaDeposito[] = [];
    for (const f of filas) {
      if (!f.productoId && !f.cantidad) continue;
      const n = Number(f.cantidad);
      if (!f.productoId) { toast.error('Elegí el producto de cada línea'); return; }
      if (!Number.isInteger(n) || n <= 0) { toast.error('La cantidad tiene que ser un número entero mayor a 0'); return; }
      if (items.some((x) => x.productoId === f.productoId)) { toast.error('Un producto está repetido: sumá las cantidades en una sola línea'); return; }
      if (modo === 'traslado' && n > enDeposito(f.productoId)) {
        toast.error(`Del depósito de ${productos.find((p) => p.id === f.productoId)?.nombre} solo hay ${enDeposito(f.productoId)}`); return;
      }
      items.push({ productoId: f.productoId, cantidad: n });
    }
    if (items.length === 0) { toast.error('Agregá al menos un producto'); return; }
    if (!ingreso && !destino) { toast.error('Elegí a qué mostrador pasarlo'); return; }
    start(async () => {
      const r = ingreso ? await ingresarDeposito(items, nota.trim()) : devolucion ? await devolverAlDeposito(destino, items) : await pasarDeDeposito(destino, items);
      if (r.ok) {
        toast.success(ingreso ? 'Mercadería guardada en el depósito' : devolucion ? 'Mercadería devuelta al depósito' : `Pasado a ${destinos.find((d) => d.id === destino)?.nombre ?? 'el mostrador'}`);
        setFilas([{ productoId: '', cantidad: '' }]); setNota('');
        onOpenChange(false);
      } else toast.error(r.error);
    });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{ingreso ? 'Ingresar mercadería al depósito' : devolucion ? 'Devolver mercadería al depósito' : 'Pasar del depósito a un mostrador'}</DialogTitle></DialogHeader>
        <div className="min-w-0 space-y-3">
          <p className="text-sm text-neutral-600">
            {ingreso ? 'Cargá lo que llegó (por ejemplo, un camión). Queda guardado en el depósito, todavía sin estar en ningún mostrador.' : devolucion ? 'Elegí el mostrador del que sale la mercadería y lo que devolvés. Se descuenta de ese mostrador y vuelve a quedar guardada en el depósito.' : 'Elegí el mostrador y lo que le querés pasar. Se descuenta del depósito y queda disponible para vender ahí.'}
          </p>
          {!ingreso && (
            <div className="space-y-1">
              <Label htmlFor="dp-destino">{devolucion ? 'Devolver desde' : 'Mostrador'}</Label>
              <select id="dp-destino" value={destino} onChange={(e) => setDestino(e.target.value)} className="w-full min-w-0 rounded-md border px-2 py-1.5">
                {destinos.map((d) => <option key={d.id} value={d.id}>{d.nombre}</option>)}
              </select>
            </div>
          )}
          {elegibles.length === 0 ? (
            <p className="rounded-lg border bg-neutral-50 p-3 text-sm text-neutral-600">{ingreso ? 'No hay productos cargados todavía.' : devolucion ? 'No hay mercadería en los mostradores para devolver.' : 'No hay mercadería en el depósito. Primero ingresala.'}</p>
          ) : (
            <div className="space-y-2">
              {filas.map((f, i) => (
                <div key={i} className="flex min-w-0 items-center gap-2">
                  <select aria-label="Producto" value={f.productoId} onChange={(e) => set(i, { productoId: e.target.value })} className="min-w-0 flex-1 rounded-md border px-2 py-1.5">
                    <option value="">Elegí un producto…</option>
                    {elegibles.map((p) => <option key={p.id} value={p.id}>{p.nombre}{modo === 'traslado' ? ` (hay ${p.stockDeposito})` : ''}</option>)}
                  </select>
                  <Input aria-label="Cantidad" className="w-24 shrink-0" type="number" min="1" step="1" value={f.cantidad} onChange={(e) => set(i, { cantidad: e.target.value })} placeholder="Cant." />
                  <Button type="button" variant="ghost" size="icon" aria-label="Quitar línea" disabled={filas.length === 1} onClick={() => setFilas((fs) => fs.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setFilas((fs) => [...fs, { productoId: '', cantidad: '' }])}><Plus className="mr-1 h-4 w-4" /> Agregar otro producto</Button>
            </div>
          )}
          {ingreso && (
            <div className="space-y-1">
              <Label htmlFor="dp-nota">Nota (opcional)</Label>
              <Input id="dp-nota" value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Camión de bebidas, proveedor…" />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Cancelar</Button>
          <Button onClick={guardar} disabled={pending || elegibles.length === 0}>{ingreso ? 'Guardar en el depósito' : devolucion ? 'Devolver al depósito' : 'Pasar al mostrador'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Depósito del buffet: la mercadería llega acá y de acá se pasa a cada mostrador. */
export function DepositoPanel({ productos, destinos, movimientos, titulo = 'Depósito' }: { productos: ProductoBuffet[]; destinos: Destino[]; movimientos?: MovimientoDeposito[]; titulo?: string }) {
  const [modo, setModo] = useState<Modo | null>(null);
  const conMercaderia = productos.filter((p) => p.activo && (p.stockDeposito ?? 0) > 0);
  const unidades = conMercaderia.reduce((s, p) => s + (p.stockDeposito ?? 0), 0);

  return (
    <section className="rounded-lg border bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Warehouse aria-hidden className="h-5 w-5 text-neutral-500" />
          <div>
            <h2 className="font-medium">{titulo}</h2>
            <p className="text-sm text-neutral-600">{unidades > 0 ? `${unidades} unidades de ${conMercaderia.length} producto${conMercaderia.length === 1 ? '' : 's'} guardadas` : 'No hay mercadería guardada en el depósito.'}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setModo('ingreso')}>Ingresar mercadería</Button>
          <Button variant="outline" onClick={() => setModo('traslado')} disabled={unidades === 0}>Pasar a un mostrador</Button>
          <Button variant="outline" onClick={() => setModo('devolucion')}>Devolver al depósito</Button>
        </div>
      </div>
      {movimientos && movimientos.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-neutral-700">Últimos movimientos ({movimientos.length})</summary>
          <ul className="mt-2 divide-y rounded-lg border">
            {movimientos.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                <span>
                  <span className="text-neutral-500">{fechaCorta(m.creadoEn)}</span>{' · '}
                  {m.tipo === 'INGRESO' ? 'Entró' : m.tipo === 'TRASLADO' ? 'Pasó' : m.tipo === 'DEVOLUCION' ? 'Volvió' : 'Conteo'} {m.producto}
                  {m.destino ? (m.tipo === 'DEVOLUCION' ? ` ← ${m.destino}` : ` → ${m.destino}`) : ''}{m.nota ? ` · ${m.nota}` : ''}
                </span>
                <strong className={m.cantidad < 0 ? 'text-red-600' : 'text-emerald-700'}>{m.cantidad > 0 ? '+' : ''}{m.cantidad}</strong>
              </li>
            ))}
          </ul>
        </details>
      )}
      {modo && <LineasDialog key={modo} modo={modo} open onOpenChange={(o) => { if (!o) setModo(null); }} productos={productos} destinos={destinos} />}
    </section>
  );
}
