'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Bell } from 'lucide-react';
import { textoContador, type Notificaciones } from '@/lib/notificaciones';

/** La campanita del encabezado: el número de notificaciones pendientes y, al tocarla, las 5 más urgentes. */
export function Campana({ notificaciones }: { notificaciones: Notificaciones }) {
  const [abierta, setAbierta] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const { total, items } = notificaciones;
  const contador = textoContador(total);

  useEffect(() => {
    if (!abierta) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierta(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAbierta(false); };
    document.addEventListener('mousedown', fuera);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fuera); document.removeEventListener('keydown', esc); };
  }, [abierta]);

  return (
    <div ref={caja} className="relative">
      <button
        type="button" onClick={() => setAbierta((a) => !a)} aria-expanded={abierta} aria-haspopup="true"
        aria-label={total > 0 ? `Notificaciones: ${total} pendientes` : 'Notificaciones'}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-neutral-600 transition hover:bg-neutral-100 hover:text-neutral-900"
      >
        <Bell className="h-5 w-5" />
        {contador && (
          <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold leading-none text-white">{contador}</span>
        )}
      </button>

      {abierta && (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-1.5rem)] overflow-hidden rounded-lg border bg-white shadow-lg">
          <div className="border-b px-3 py-2 text-sm font-semibold">Notificaciones{total > 0 ? ` (${total})` : ''}</div>
          {items.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-neutral-500">No hay nada pendiente.</p>
          ) : (
            <ul className="max-h-80 divide-y overflow-y-auto">
              {items.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <Link href={n.href} onClick={() => setAbierta(false)} className="block px-3 py-2 hover:bg-neutral-50">
                    <div className={`text-sm font-medium ${n.severidad === 'alta' ? 'text-red-700' : 'text-amber-700'}`}>{n.titulo}</div>
                    <div className="text-xs text-neutral-600">{n.detalle}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link href="/notificaciones" onClick={() => setAbierta(false)} className="block border-t px-3 py-2 text-center text-sm font-medium text-neutral-800 hover:bg-neutral-50">
            {total > 5 ? `Ver todas (${total})` : 'Ver todas'}
          </Link>
        </div>
      )}
    </div>
  );
}
