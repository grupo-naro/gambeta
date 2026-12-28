'use client';
import { useState, useTransition } from 'react';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ProductoBuffet } from '@/lib/types';
import { filtrarProductos, ordenarProductos } from '@/lib/mostrador-productos';
import { ajustarDeposito } from '@/lib/buffet-admin-actions';

/** Lo que hay de cada producto en el depósito y en los mostradores. Tocar un producto permite contar el depósito. */
export function DepositoTabla({ productos }: { productos: ProductoBuffet[] }) {
  const [query, setQuery] = useState('');
  const [soloConStock, setSoloConStock] = useState(false);
  const [seleccion, setSeleccion] = useState<ProductoBuffet | null>(null);
  const [total, setTotal] = useState('');
  const [motivo, setMotivo] = useState('');
  const [pending, start] = useTransition();

  const activos = productos.filter((p) => p.activo);
  const lista = ordenarProductos(filtrarProductos(activos, query.trim()).filter((p) => !soloConStock || (p.stockDeposito ?? 0) > 0));

  function abrir(p: ProductoBuffet) { setSeleccion(p); setTotal(String(p.stockDeposito ?? 0)); setMotivo(''); }
  function contar() {
    if (!seleccion) return;
    const n = Number(total);
    if (total.trim() === '' || !Number.isInteger(n) || n < 0) { toast.error('Ingresá un total entero, 0 o más'); return; }
    if (n === (seleccion.stockDeposito ?? 0)) { toast.error('El total es igual a lo que ya hay en el depósito'); return; }
    start(async () => {
      const r = await ajustarDeposito(seleccion.id, n, motivo.trim());
      if (r.ok) { toast.success(`Depósito ajustado a ${n}`); setSeleccion(null); } else toast.error(r.error);
    });
  }

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar producto…" aria-label="Buscar producto" className="pl-9" />
        </div>
        <label className="flex items-center gap-2 text-sm text-neutral-700">
          <input type="checkbox" checked={soloConStock} onChange={(e) => setSoloConStock(e.target.checked)} />
          Solo lo que tiene en el depósito
        </label>
      </div>
      {lista.length === 0 ? (
        <p className="rounded-lg border bg-white p-6 text-center text-sm text-neutral-600">{activos.length === 0 ? 'No hay productos todavía.' : 'Sin resultados.'}</p>
      ) : (
        <div className="rounded-lg border bg-white">
          <Table>
            <TableHeader><TableRow><TableHead>Producto</TableHead><TableHead>En el depósito</TableHead><TableHead>En los mostradores</TableHead><TableHead>Total</TableHead></TableRow></TableHeader>
            <TableBody>
              {lista.map((p) => (
                <TableRow key={p.id} onClick={() => abrir(p)} className="cursor-pointer hover:bg-neutral-50">
                  <TableCell className="font-medium">{p.nombre}</TableCell>
                  <TableCell className={(p.stockDeposito ?? 0) === 0 ? 'text-neutral-400' : 'font-medium'}>{p.stockDeposito ?? 0}</TableCell>
                  <TableCell className="text-neutral-600">{p.stock}</TableCell>
                  <TableCell className="text-neutral-600">{p.stock + (p.stockDeposito ?? 0)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Sheet open={seleccion !== null} onOpenChange={(o) => { if (!o) setSeleccion(null); }}>
        {seleccion && (
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{seleccion.nombre}</SheetTitle>
              <p className="text-sm text-neutral-600">En el depósito {seleccion.stockDeposito ?? 0} · En los mostradores {seleccion.stock}</p>
            </SheetHeader>
            <div className="space-y-1">
              <Label htmlFor="dt-total">Contar el depósito</Label>
              <div className="flex gap-2">
                <Input id="dt-total" type="number" min="0" value={total} onChange={(e) => setTotal(e.target.value)} placeholder="Cantidad real" />
                <Button variant="outline" disabled={pending} onClick={contar}>Ajustar</Button>
              </div>
              <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Motivo (opcional): conteo, rotura…" />
              <p className="text-xs text-muted-foreground">Deja lo guardado en el depósito en ese número exacto. Queda registrado en los movimientos. Para ingresar mercadería nueva usá &quot;Ingresar mercadería&quot;.</p>
            </div>
          </SheetContent>
        )}
      </Sheet>
    </>
  );
}
