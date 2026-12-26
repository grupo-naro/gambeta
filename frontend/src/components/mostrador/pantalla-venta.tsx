'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { tieneCupo, type CajaBuffetEstado, type ProductoCobro, type MedioPago, type ConciliacionPendiente, type StockAsignado, type TipoMostrador } from '@/lib/types';
import { abrirCaja, cerrarCaja, cobrar, entregarSinCargo, buscarPorCodigo, salirDelMostrador } from '@/lib/buffet-actions';
import { MOTIVOS_SIN_CARGO, type MotivoSinCargo } from '@/lib/sin-cargo';
import { asignadoPorProducto, productosDelMostrador } from '@/lib/mostrador-stock';
import { agruparPorInicial, filtrarProductos, ordenarProductos } from '@/lib/mostrador-productos';
import { BuscadorProductos } from './buscador-productos';

// Se sigue exportando desde acá: es de donde la importan los tests y la pantalla de cuentas.
export { filtrarProductos };

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');

/** Acumulador del lector: es un teclado que "tipea" el código y cierra con Enter. */
export function parseEscaneo(buffer: string, key: string): { buffer: string; codigo: string | null } {
  if (key === 'Enter') return buffer ? { buffer: '', codigo: buffer } : { buffer: '', codigo: null };
  if (key.length !== 1) return { buffer, codigo: null };
  return { buffer: buffer + key, codigo: null };
}

/** Vuelto: nunca negativo. */
export function calcularVuelto(pagado: number, total: number): number {
  return Math.max(0, Number(pagado || 0) - total);
}

interface Item { productoId: string; nombre: string; precio: number; cantidad: number }

export function PantallaVenta({ inicial, productos, mostrador, pendientes, asignado }: {
  inicial: CajaBuffetEstado | null;
  productos: ProductoCobro[];
  mostrador: { nombre: string; tipo: TipoMostrador };
  pendientes: ConciliacionPendiente[];
  asignado: StockAsignado[];
}) {
  const router = useRouter();
  const [caja, setCaja] = useState(inicial);
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [cobrando, setCobrando] = useState(false);
  const [medio, setMedio] = useState<MedioPago>('EFECTIVO');
  const [pagoTxt, setPagoTxt] = useState('');
  // Entregar sin cobrar (cortesía, regalo, personal).
  const [sinCargo, setSinCargo] = useState(false);
  const [motivo, setMotivo] = useState<MotivoSinCargo>('CORTESIA');
  const [destinatario, setDestinatario] = useState('');
  const [notaSC, setNotaSC] = useState('');
  const uidSinCargo = useRef<string>('');
  const [query, setQuery] = useState('');
  const buffer = useRef('');
  const foco = useRef<HTMLInputElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const uidCobro = useRef<string>('');
  // Espejo de `ocupado`/`cobrando` en refs: el refresco periódico los lee sin llevarlos como
  // dependencia del efecto, así el intervalo de 30s no se reinicia cada vez que uno cambia.
  const ocupadoRef = useRef(ocupado);
  const cobrandoRef = useRef(cobrando);
  useEffect(() => { ocupadoRef.current = ocupado; }, [ocupado]);
  useEffect(() => { cobrandoRef.current = cobrando || sinCargo; }, [cobrando, sinCargo]);

  const total = items.reduce((a, it) => a + it.precio * it.cantidad, 0);
  const vuelto = calcularVuelto(Number(pagoTxt), total);
  const esSecundario = tieneCupo(mostrador.tipo);
  const yaTiene = asignadoPorProducto(asignado);
  // El secundario solo ve lo que tiene asignado; el principal, todo el catálogo.
  const visibles = productosDelMostrador(productos, mostrador.tipo, asignado);
  // Siempre en orden alfabético; con una búsqueda se filtra, sin búsqueda se separa por letra.
  const lista = ordenarProductos(filtrarProductos(visibles, query));
  const grupos = query.trim() ? [{ inicial: '', productos: lista }] : agruparPorInicial(lista);
  // No alcanza con "no tiene filas": vender todo deja filas en cantidad 0 (el backend no las borra).
  const totalAsignado = asignado.reduce((a, f) => a + f.cantidad, 0);

  useEffect(() => {
    if (cobrando || sinCargo) return; // durante el cobro (o el sin cargo) el foco va a sus inputs
    const recuperar = () => {
      if (document.activeElement === search.current) return; // no pisar el buscador
      foco.current?.focus();
    };
    recuperar();
    const id = setInterval(recuperar, 1000);
    document.addEventListener('click', recuperar);
    return () => { clearInterval(id); document.removeEventListener('click', recuperar); };
  }, [cobrando, sinCargo]);

  // El aviso "Contar el cierre de X" depende de un evento que ocurre en OTRO dispositivo (el
  // secundario cerrando su caja): sin refrescar, el principal nunca se entera salvo que alguien
  // recargue la pestaña a mano. Solo aplica al principal — el secundario no tiene nada
  // equivalente que esperar. No se dispara mientras hay un cobro en curso, para no pisarle la
  // pantalla al cajero a mitad de una venta.
  useEffect(() => {
    if (mostrador.tipo !== 'PRINCIPAL') return;
    const id = setInterval(() => {
      if (ocupadoRef.current || cobrandoRef.current) return;
      router.refresh();
    }, 30000);
    return () => clearInterval(id);
  }, [mostrador.tipo, router]);

  function agregar(p: { id: string; nombre: string; precio: number }) {
    setError('');
    setItems((prev) => {
      const i = prev.findIndex((x) => x.productoId === p.id);
      if (i >= 0) { const cp = [...prev]; cp[i] = { ...cp[i], cantidad: cp[i].cantidad + 1 }; return cp; }
      return [...prev, { productoId: p.id, nombre: p.nombre, precio: p.precio, cantidad: 1 }];
    });
  }
  function cambiarCantidad(id: string, delta: number) {
    setItems((prev) => prev.flatMap((x) => x.productoId === id ? (x.cantidad + delta <= 0 ? [] : [{ ...x, cantidad: x.cantidad + delta }]) : [x]));
  }
  function vaciar() { setItems([]); }
  // Tocar un resultado lo suma al carrito y limpia la búsqueda, así se puede escribir el siguiente producto enseguida.
  function elegir(p: { id: string; nombre: string; precio: number }) {
    agregar(p);
    if (query) setQuery('');
  }

  async function onCodigo(codigo: string) {
    if (ocupado || cobrando || sinCargo) return;
    setOcupado(true);
    const r = await buscarPorCodigo(codigo);
    setOcupado(false);
    if (!r.ok) { setError(/no encontr|not found/i.test(r.error) ? 'Producto no cargado' : r.error); return; }
    // El backend recién rechaza esto al cobrar, y como el cobro es una transacción un ítem
    // de más ahí tira abajo toda la venta con el cliente adelante. Se corta acá, al escanear.
    if (esSecundario && (yaTiene[r.data.id] ?? 0) === 0) { setError('No tenés ese producto asignado'); return; }
    agregar(r.data);
  }

  async function confirmarCobro() {
    if (ocupado || items.length === 0) return;
    if (medio === 'EFECTIVO' && Number(pagoTxt) < total) { setError('El monto es menor al total'); return; }
    setOcupado(true);
    const r = await cobrar({
      uid: uidCobro.current,
      medioPago: medio,
      montoPagado: medio === 'EFECTIVO' ? Number(pagoTxt) : total,
      items: items.map((it) => ({ productoId: it.productoId, cantidad: it.cantidad })),
    });
    setOcupado(false);
    if (!r.ok) { setError(r.error); return; }
    setCaja(r.data.caja);
    setItems([]); setPagoTxt(''); setMedio('EFECTIVO'); setCobrando(false); setError('');
    // `asignado`/`pendientes` vienen de props del server component y no se actualizan solos:
    // sin esto, "Tenés N" y el aviso de sin-stock quedan congelados en el valor con el que se
    // abrió la pantalla, y la próxima venta del mismo producto puede pasarse del asignado.
    // Es seguro: `caja` vive en useState y no se pisa con la prop `inicial`, y el carrito ya
    // se vació arriba, así que no hay nada en pantalla que el refresh pueda arruinar.
    router.refresh();
  }

  async function confirmarSinCargo() {
    if (ocupado || items.length === 0) return;
    setOcupado(true);
    const r = await entregarSinCargo({
      uid: uidSinCargo.current, motivo, destinatario: destinatario.trim() || undefined, nota: notaSC.trim() || undefined,
      items: items.map((it) => ({ productoId: it.productoId, cantidad: it.cantidad })),
    });
    setOcupado(false);
    if (!r.ok) { setError(r.error); return; }
    setItems([]); setSinCargo(false); setDestinatario(''); setNotaSC(''); setMotivo('CORTESIA'); setError('');
    router.refresh();
  }

  // El principal necesita entregar stock o contar un cierre pendiente ANTES de abrir su propia
  // caja del día (típicamente lo primero que hace a la mañana) — por eso esto vive fuera del
  // guard de "no hay caja abierta" y se renderiza en las dos pantallas, no solo en la de venta.
  const barraIdentidad = (
    <>
      {/* Con dos puestos, cobrar en el mostrador equivocado ensucia la conciliación del cierre
          y no hay forma de darse cuenta después. Por eso la identidad va siempre visible. */}
      <div className="flex items-center justify-between rounded-2xl bg-neutral-100 px-4 py-2">
        <p className="font-semibold text-neutral-800">
          {mostrador.nombre}
          <span className="ml-2 text-xs font-normal uppercase text-neutral-500">{mostrador.tipo}</span>
        </p>
        <button
          type="button"
          onClick={() => { void salirDelMostrador().then(() => { window.location.href = '/mostrador/pin'; }); }}
          className="rounded-lg border border-neutral-300 px-3 py-1 text-sm font-medium text-neutral-700"
        >
          Salir
        </button>
      </div>

      {/* Las cuentas por cancha las usan los dos puestos. */}
      <Link href="/mostrador/cuentas" className="rounded-xl border border-violet-600 px-4 py-2 text-center font-semibold text-violet-700">
        Cuentas por cancha
      </Link>

      {mostrador.tipo === 'PRINCIPAL' && (
        <div className="flex flex-wrap items-center gap-2">
          <a href="/mostrador/entregar" className="rounded-xl border border-emerald-600 px-4 py-2 font-semibold text-emerald-700">
            Entregar a los puestos
          </a>
          <a href="/mostrador/alquileres" className="rounded-xl border border-sky-600 px-4 py-2 font-semibold text-sky-700">
            Alquileres
          </a>
          {/* El conteo es presencial: el secundario cierra, trae lo que sobro y se cuenta ahi
              mismo. Por eso el aviso va arriba de todo y no escondido en un menu. */}
          {pendientes.map((p) => (
            <a
              key={p.cajaId}
              href={`/mostrador/conciliar/${p.cajaId}`}
              className="rounded-xl bg-amber-500 px-4 py-2 font-bold text-white"
            >
              Contar el cierre de {p.mostradorNombre}
            </a>
          ))}
        </div>
      )}
    </>
  );

  if (!caja) {
    return (
      <main className="flex min-h-screen flex-col gap-4 p-6">
        {barraIdentidad}
        <div className="flex flex-1 items-center justify-center">
          <button type="button" disabled={ocupado} onMouseDown={(e) => e.preventDefault()}
            onClick={async () => { setOcupado(true); const r = await abrirCaja(); setOcupado(false); if (r.ok) setCaja(r.data); else setError(r.error); }}
            className="h-32 w-full max-w-md rounded-3xl bg-emerald-600 text-4xl font-semibold text-white active:scale-95">
            Abrir caja
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col gap-4 p-4">
      <input ref={foco} className="sr-only" aria-hidden tabIndex={-1} autoFocus
        onKeyDown={(e) => { const r = parseEscaneo(buffer.current, e.key); buffer.current = r.buffer; if (r.codigo) { e.preventDefault(); void onCodigo(r.codigo); } }}
        onChange={() => { /* el valor real vive en buffer.current */ }} value="" />

      {barraIdentidad}

      <header className="rounded-2xl bg-emerald-50 p-4 text-center ring-1 ring-emerald-600/20">
        <p className="text-sm font-medium text-emerald-700">Total del turno</p>
        <p className="text-3xl font-bold tabular-nums text-emerald-800">{money(caja.totalMonto)}</p>
        <p className="mt-1 text-sm text-emerald-700">Efectivo {money(caja.totalEfectivo)} · Transferencia {money(caja.totalTransferencia)}</p>
        {caja.totalAlquileres > 0 && (
          <p className="mt-1 text-sm text-emerald-700">Incluye {money(caja.totalAlquileres)} de alquileres</p>
        )}
      </header>

      <div aria-live="polite" className="min-h-8 text-center text-xl font-semibold text-red-600">{error}</div>

      {/* Carrito */}
      <section className="rounded-2xl border-2 border-neutral-200 bg-white p-3">
        <div className="flex items-center justify-between">
          <p className="text-lg font-semibold">Carrito</p>
          <p className="text-2xl font-bold tabular-nums">{money(total)}</p>
        </div>
        {items.length === 0 ? (
          <p className="py-4 text-center text-neutral-500">Escaneá o tocá un producto</p>
        ) : (
          <ul className="mt-2 divide-y">
            {items.map((it) => (
              <li key={it.productoId} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0 flex-1 truncate">{it.nombre} <span className="text-neutral-500">{money(it.precio)}</span></span>
                <div className="flex items-center gap-2">
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cambiarCantidad(it.productoId, -1)} className="h-9 w-9 rounded-lg border text-xl">–</button>
                  <span className="w-6 text-center tabular-nums">{it.cantidad}</span>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => cambiarCantidad(it.productoId, +1)} className="h-9 w-9 rounded-lg border text-xl">+</button>
                  <span className="w-20 text-right tabular-nums">{money(it.precio * it.cantidad)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Buscador: productos en orden alfabético; con texto se filtra, sin texto se agrupa por letra. */}
      <section className="flex min-h-0 flex-1 flex-col gap-2">
        <BuscadorProductos value={query} onChange={setQuery} inputRef={search}
          onEnter={() => { if (lista.length === 1 && !(esSecundario && (yaTiene[lista[0].id] ?? 0) === 0) && !ocupado) elegir(lista[0]); }} />
        <div className="min-h-0 flex-1 overflow-y-auto rounded-2xl border-2 border-neutral-200 bg-white">
          {grupos.map((g) => (
            <div key={g.inicial || 'resultados'}>
              {g.inicial && <div className="sticky top-0 z-[1] border-b bg-neutral-100 px-3 py-1 text-sm font-bold text-neutral-500">{g.inicial}</div>}
              {g.productos.map((p) => {
                const tiene = yaTiene[p.id] ?? 0;
                const sinAsignado = esSecundario && tiene === 0;
                return (
                  <button key={p.id} type="button" disabled={ocupado || sinAsignado} onMouseDown={(e) => e.preventDefault()}
                    onClick={() => elegir(p)}
                    className="flex w-full items-center justify-between border-b p-3 text-left text-lg active:bg-neutral-100 disabled:opacity-40">
                    <span>
                      {p.nombre}
                      {/* Sin esto, tocar un producto que no le entregaron termina en un error del
                          backend con el cliente adelante. */}
                      {esSecundario && <span className="block text-xs text-neutral-500">Tenés {tiene}</span>}
                    </span>
                    <span className="tabular-nums text-neutral-500">{money(p.precio)}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {lista.length === 0 && !(esSecundario && totalAsignado === 0) && (
            <p className="p-4 text-center text-neutral-500">Sin resultados</p>
          )}
          {esSecundario && totalAsignado === 0 && (
            <p className="p-4 text-center text-amber-700">
              No tenés stock asignado. Pedile al mostrador principal que te entregue.
            </p>
          )}
        </div>
      </section>

      {/* Pegado al borde inferior de la pantalla: con varios productos la página scrollea y Cobrar
          quedaba abajo de todo. -mx/-mb compensan el padding de <main> para que ocupe todo el ancho. */}
      <footer className="sticky bottom-0 z-10 -mx-4 -mb-4 flex gap-3 border-t bg-white px-4 pb-4 pt-3">
        <button type="button" disabled={ocupado || items.length === 0} onMouseDown={(e) => e.preventDefault()} onClick={vaciar}
          className="h-16 flex-1 rounded-2xl border-2 border-neutral-300 bg-white text-xl font-semibold active:scale-95 disabled:opacity-40">
          Vaciar
        </button>
        <button type="button" disabled={ocupado || items.length === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => { uidSinCargo.current = crypto.randomUUID(); setError(''); setSinCargo(true); }}
          className="h-16 flex-1 rounded-2xl border-2 border-violet-600 bg-white text-lg font-semibold text-violet-700 active:scale-95 disabled:opacity-40">
          Sin cargo
        </button>
        <button type="button" disabled={ocupado || items.length === 0} onMouseDown={(e) => e.preventDefault()} onClick={() => { setPagoTxt(''); setMedio('EFECTIVO'); uidCobro.current = crypto.randomUUID(); setCobrando(true); }}
          className="h-16 flex-[2] rounded-2xl bg-emerald-600 text-2xl font-bold text-white active:scale-95 disabled:opacity-40">
          Cobrar {money(total)}
        </button>
        <button type="button" disabled={ocupado} onMouseDown={(e) => e.preventDefault()}
          onClick={async () => { if (!confirm(`¿Cerrar la caja? Se vendieron ${money(caja.totalMonto)}.`)) return; setOcupado(true); const r = await cerrarCaja(); setOcupado(false); if (r.ok) { alert(`Caja cerrada.\nEfectivo ${money(r.data.totalEfectivo)} · Transferencia ${money(r.data.totalTransferencia)}`); setCaja(null); setItems([]); router.refresh(); } else setError(r.error); }}
          className="h-16 flex-1 rounded-2xl bg-neutral-900 text-lg font-semibold text-white active:scale-95">
          Cerrar caja
        </button>
      </footer>

      {/* Entregar sin cargo */}
      {sinCargo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSinCargo(false)}>
          <div className="w-full max-w-md rounded-3xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <p className="text-center text-xl font-semibold">Entregar sin cargo</p>
            <p className="text-center text-sm text-neutral-600">{items.map((it) => `${it.nombre} ×${it.cantidad}`).join(' · ')}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {MOTIVOS_SIN_CARGO.map((m) => (
                <button key={m.valor} type="button" onClick={() => setMotivo(m.valor)}
                  className={`h-12 rounded-xl border-2 text-base font-semibold ${motivo === m.valor ? 'border-violet-600 bg-violet-50' : 'border-neutral-300'}`}>{m.etiqueta}</button>
              ))}
            </div>
            <label className="mt-4 block text-sm text-neutral-600">¿Para quién? (opcional)</label>
            <input value={destinatario} onChange={(e) => setDestinatario(e.target.value)} maxLength={120} placeholder="Nombre del cliente, equipo…" className="mt-1 w-full rounded-xl border-2 border-neutral-300 p-3 text-lg" />
            <label className="mt-3 block text-sm text-neutral-600">Nota (opcional)</label>
            <input value={notaSC} onChange={(e) => setNotaSC(e.target.value)} maxLength={300} placeholder="Ej: final del torneo" className="mt-1 w-full rounded-xl border-2 border-neutral-300 p-3 text-lg" />
            {error && <p className="mt-3 text-center text-red-600">{error}</p>}
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => { setSinCargo(false); setError(''); }} className="h-14 flex-1 rounded-xl border-2 border-neutral-300 text-lg font-semibold">Cancelar</button>
              <button type="button" disabled={ocupado} onClick={() => void confirmarSinCargo()} className="h-14 flex-[2] rounded-xl bg-violet-600 text-xl font-bold text-white disabled:opacity-40">Entregar</button>
            </div>
          </div>
        </div>
      )}

      {/* Pantalla de cobro */}
      {cobrando && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setCobrando(false)}>
          <div className="w-full max-w-md rounded-3xl bg-white p-6" onClick={(e) => e.stopPropagation()}>
            <p className="text-center text-lg text-neutral-600">Total a cobrar</p>
            <p className="text-center text-5xl font-bold tabular-nums">{money(total)}</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setMedio('EFECTIVO')} className={`h-14 rounded-xl border-2 text-lg font-semibold ${medio === 'EFECTIVO' ? 'border-emerald-600 bg-emerald-50' : 'border-neutral-300'}`}>Efectivo</button>
              <button type="button" onClick={() => setMedio('TRANSFERENCIA')} className={`h-14 rounded-xl border-2 text-lg font-semibold ${medio === 'TRANSFERENCIA' ? 'border-emerald-600 bg-emerald-50' : 'border-neutral-300'}`}>Transferencia</button>
            </div>
            {medio === 'EFECTIVO' && (
              <div className="mt-4">
                <label className="block text-sm text-neutral-600">¿Con cuánto paga?</label>
                <input autoFocus inputMode="numeric" value={pagoTxt} onChange={(e) => setPagoTxt(e.target.value.replace(/\D/g, ''))}
                  className="mt-1 w-full rounded-xl border-2 border-neutral-300 p-3 text-3xl tabular-nums" />
                <p className="mt-2 text-center text-2xl font-semibold">Vuelto: <span className="tabular-nums">{money(vuelto)}</span></p>
              </div>
            )}
            {error && <p className="mt-3 text-center text-red-600">{error}</p>}
            <div className="mt-5 flex gap-3">
              <button type="button" onClick={() => { setCobrando(false); setError(''); }} className="h-14 flex-1 rounded-xl border-2 border-neutral-300 text-lg font-semibold">Cancelar</button>
              <button type="button" disabled={ocupado || (medio === 'EFECTIVO' && Number(pagoTxt) < total)} onClick={() => void confirmarCobro()}
                className="h-14 flex-[2] rounded-xl bg-emerald-600 text-xl font-bold text-white disabled:opacity-40">Confirmar</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
