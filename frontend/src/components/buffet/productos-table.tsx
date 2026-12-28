'use client';
import { useState, useTransition } from 'react';
import { Plus, Search } from 'lucide-react';
import { toast } from 'sonner';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { ProductoBuffet } from '@/lib/types';
import { estaBajo } from '@/lib/stock-buffet';
import { filtrarPorCategoria, margenProducto, resumenCostos, type CategoriaProducto } from '@/lib/costos-buffet';
import { filtrarProductos, ordenarProductos } from '@/lib/mostrador-productos';
import { ProductoDialog } from './producto-dialog';
import { reponerStock, ajustarStock, ajustarDeposito } from '@/lib/buffet-admin-actions';

const money = (n: number | string) => '$' + Number(n || 0).toLocaleString('es-AR');

/** `mostradorId`: si son los productos propios de un mostrador (el tercero), así los crea en su catálogo. */
export function ProductosTable({ productos: todos, mostradorId }: { productos: ProductoBuffet[]; mostradorId?: string }) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ProductoBuffet | null>(null);
  const [seleccion, setSeleccion] = useState<ProductoBuffet | null>(null);
  const [cantidad, setCantidad] = useState('');
  // Ajuste: el total que debería haber (arranca en el stock actual) y por qué se corrige.
  const [totalAjuste, setTotalAjuste] = useState('');
  const [motivoAjuste, setMotivoAjuste] = useState('');
  // Conteo del depósito: la cantidad exacta que hay guardada.
  const [totalDeposito, setTotalDeposito] = useState('');
  const [pending, start] = useTransition();
  const [query, setQuery] = useState('');
  const [categoria, setCategoria] = useState<CategoriaProducto | 'todos'>('todos');
  // Siempre en orden alfabético. Se busca por nombre (varias palabras) o por código de barras.
  const q = query.trim();
  const deCategoria = filtrarPorCategoria(todos, categoria);
  const productos = ordenarProductos(q ? [...new Map([...filtrarProductos(deCategoria, q), ...deCategoria.filter((p) => p.codigoBarra?.includes(q))].map((p) => [p.id, p])).values()] : deCategoria);

  const resumen = resumenCostos(deCategoria);
  const margenTexto = (p: ProductoBuffet) => { const m = margenProducto(p); return m ? `${money(m.ganancia)} (${m.porcentaje}%)` : '—'; };

  function nuevo() { setEditing(null); setDialogOpen(true); }
  function editar(p: ProductoBuffet) { setSeleccion(null); setEditing(p); setDialogOpen(true); }
  function abrir(p: ProductoBuffet) { setCantidad(''); setTotalAjuste(String(p.stock)); setMotivoAjuste(''); setTotalDeposito(String(p.stockDeposito ?? 0)); setSeleccion(p); }

  function reponer() {
    if (!seleccion) return;
    const n = Number(cantidad);
    if (!n || n <= 0) { toast.error('Ingresá una cantidad mayor a 0'); return; }
    start(async () => {
      const r = await reponerStock(seleccion.id, n);
      if (r.ok) { toast.success('Stock repuesto'); setSeleccion(null); }
      else toast.error(r.error);
    });
  }

  function ajustar() {
    if (!seleccion) return;
    const n = Number(totalAjuste);
    if (totalAjuste.trim() === '' || !Number.isInteger(n) || n < 0) { toast.error('Ingresá un total entero, 0 o más'); return; }
    if (n === seleccion.stock) { toast.error('El total es igual al stock actual'); return; }
    start(async () => {
      const r = await ajustarStock(seleccion.id, n, motivoAjuste.trim());
      if (r.ok) { toast.success(`Stock ajustado a ${n}`); setSeleccion(null); }
      else toast.error(r.error);
    });
  }

  function contarDeposito() {
    if (!seleccion) return;
    const n = Number(totalDeposito);
    if (totalDeposito.trim() === '' || !Number.isInteger(n) || n < 0) { toast.error('Ingresá un total entero, 0 o más'); return; }
    if (n === (seleccion.stockDeposito ?? 0)) { toast.error('El total es igual a lo que ya hay en el depósito'); return; }
    start(async () => {
      const r = await ajustarDeposito(seleccion.id, n, motivoAjuste.trim());
      if (r.ok) { toast.success(`Depósito ajustado a ${n}`); setSeleccion(null); }
      else toast.error(r.error);
    });
  }

  return (
    <>
      <div className="mb-5 flex items-center justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar producto o código…" aria-label="Buscar producto" className="pl-9" />
        </div>
        <Button onClick={nuevo}><Plus className="mr-1 h-4 w-4" /> Nuevo producto</Button>
      </div>

      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Tipo de producto">
        {([['todos', 'Todos'], ['BUFFET', 'Buffet'], ['ACCESORIO', 'Accesorios']] as const).map(([v, label]) => (
          <button key={v} type="button" aria-pressed={categoria === v} onClick={() => setCategoria(v)}
            className={`rounded-full border px-3 py-1 text-sm ${categoria === v ? 'border-emerald-600 bg-emerald-50 font-medium' : 'border-neutral-300 bg-white'}`}>
            {label} ({filtrarPorCategoria(todos, v).length})
          </button>
        ))}
      </div>

      {todos.length > 0 && (
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Stock a costo</div><div className="text-lg font-semibold">{money(resumen.stockACosto)}</div></div>
          <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Stock a precio de venta</div><div className="text-lg font-semibold">{money(resumen.stockAPrecio)}</div></div>
          <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Ganancia si se vende todo</div><div className="text-lg font-semibold">{money(resumen.gananciaPotencial)}</div>{resumen.sinCosto > 0 && <div className="text-xs text-amber-700">Faltan cargar {resumen.sinCosto} {resumen.sinCosto === 1 ? 'costo' : 'costos'}</div>}</div>
        </div>
      )}

      {productos.length === 0 ? (
        <p className="rounded-lg border bg-white p-8 text-center text-sm text-neutral-600">{todos.length === 0 ? 'No hay productos todavía.' : 'Sin resultados.'}</p>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block rounded-lg border bg-white">
            <Table>
              <TableHeader>
                <TableRow><TableHead>Nombre</TableHead><TableHead>Código de barras</TableHead><TableHead>Precio</TableHead><TableHead>Costo</TableHead><TableHead>Ganancia</TableHead><TableHead>Stock</TableHead><TableHead>Depósito</TableHead><TableHead>Botonera</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {productos.map((p) => {
                  const bajo = estaBajo(p);
                  return (
                    <TableRow key={p.id} onClick={() => abrir(p)} className={`cursor-pointer hover:bg-neutral-50 ${p.activo ? '' : 'opacity-60'}`}>
                      <TableCell className="font-medium">{p.nombre}{p.categoria === 'ACCESORIO' && <span className="ml-2 rounded-full bg-neutral-100 px-2 py-0.5 text-xs font-normal text-neutral-700">Accesorio</span>}</TableCell>
                      <TableCell className="text-neutral-600">{p.codigoBarra || '—'}</TableCell>
                      <TableCell>{money(p.precio)}</TableCell>
                      <TableCell className="text-neutral-600">{p.costo != null ? money(p.costo) : '—'}</TableCell>
                      <TableCell className={(margenProducto(p)?.ganancia ?? 0) < 0 ? 'text-red-600' : 'text-neutral-600'}>{margenTexto(p)}</TableCell>
                      <TableCell className={bajo ? 'font-medium text-red-600' : ''}>
                        {p.stock}
                        {(p.asignado ?? 0) > 0 && (
                          <span className="ml-1 text-xs font-normal text-neutral-500">({p.asignado} en el secundario)</span>
                        )}
                      </TableCell>
                      <TableCell className="text-neutral-600">{p.stockDeposito ?? 0}</TableCell>
                      <TableCell className="text-neutral-600">{p.enBotonera ? 'Sí' : 'No'}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          {/* Mobile stacked cards */}
          <div className="md:hidden space-y-3">
            {productos.map((p) => {
              const bajo = estaBajo(p);
              return (
                <button key={p.id} type="button" onClick={() => abrir(p)} className={`block w-full rounded-lg border bg-white p-3 text-left transition active:scale-[0.99]${p.activo ? '' : ' opacity-60'}`}>
                  <span className="block text-sm font-medium">{p.nombre}</span>
                  <span className="mt-2 block space-y-1 text-sm text-neutral-600">
                    <span className="block"><span className="text-xs text-neutral-500">Código</span> {p.codigoBarra || '—'}</span>
                    <span className="block"><span className="text-xs text-neutral-500">Precio</span> {money(p.precio)}</span>
                    <span className="block"><span className="text-xs text-neutral-500">Costo</span> {p.costo != null ? money(p.costo) : '—'} · <span className="text-xs text-neutral-500">Ganancia</span> {margenTexto(p)}</span>
                    <span className="block">
                      <span className="text-xs text-neutral-500">Stock</span>{' '}
                      <span className={bajo ? 'font-medium text-red-600' : ''}>{p.stock}</span>
                      {(p.asignado ?? 0) > 0 && <span className="text-xs text-neutral-500"> ({p.asignado} en el secundario)</span>}
                    </span>
                    <span className="block"><span className="text-xs text-neutral-500">Depósito</span> {p.stockDeposito ?? 0}</span>
                    <span className="block"><span className="text-xs text-neutral-500">Botonera</span> {p.enBotonera ? 'Sí' : 'No'}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}

      <Sheet open={seleccion !== null} onOpenChange={(o) => { if (!o) setSeleccion(null); }}>
        {seleccion && (
          <SheetContent>
            <SheetHeader>
              <SheetTitle>{seleccion.nombre}</SheetTitle>
              <p className="text-sm text-neutral-600">{seleccion.codigoBarra || '—'} · {money(seleccion.precio)} · Stock {seleccion.stock} · Depósito {seleccion.stockDeposito ?? 0}</p>
            </SheetHeader>
            <div className="flex flex-col gap-3">
              <Button className="h-11 w-full" disabled={pending} onClick={() => editar(seleccion)}>Editar</Button>
              <div className="space-y-1">
                <Label htmlFor="pb-cantidad">Reponer stock</Label>
                <div className="flex gap-2">
                  <Input id="pb-cantidad" type="number" min="1" value={cantidad} onChange={(e) => setCantidad(e.target.value)} placeholder="Cantidad" />
                  <Button variant="outline" disabled={pending} onClick={reponer}>Reponer</Button>
                </div>
              </div>
              <div className="space-y-1 border-t pt-3">
                <Label htmlFor="pb-total">Ajustar stock (total)</Label>
                <div className="flex gap-2">
                  <Input id="pb-total" type="number" min="0" value={totalAjuste} onChange={(e) => setTotalAjuste(e.target.value)} placeholder="Total real" />
                  <Button variant="outline" disabled={pending} onClick={ajustar}>Ajustar</Button>
                </div>
                <Input value={motivoAjuste} onChange={(e) => setMotivoAjuste(e.target.value)} placeholder="Motivo (opcional): conteo, rotura…" />
                <p className="text-xs text-muted-foreground">Deja el stock en ese número exacto. Queda registrado quién lo cambió y de cuánto a cuánto.</p>
              </div>
              <div className="space-y-1 border-t pt-3">
                <Label htmlFor="pb-deposito">Contar el depósito</Label>
                <div className="flex gap-2">
                  <Input id="pb-deposito" type="number" min="0" value={totalDeposito} onChange={(e) => setTotalDeposito(e.target.value)} placeholder="Cantidad real" />
                  <Button variant="outline" disabled={pending} onClick={contarDeposito}>Ajustar</Button>
                </div>
                <p className="text-xs text-muted-foreground">Deja lo guardado en el depósito en ese número exacto (se usa el mismo motivo de arriba). Para ingresar mercadería nueva usá &quot;Ingresar mercadería&quot;.</p>
              </div>
            </div>
          </SheetContent>
        )}
      </Sheet>

      <ProductoDialog key={editing?.id ?? 'new'} open={dialogOpen} onOpenChange={setDialogOpen} producto={editing} mostradorId={mostradorId} />
    </>
  );
}
