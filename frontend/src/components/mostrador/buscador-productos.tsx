'use client';
import type { Ref } from 'react';
import { Search } from 'lucide-react';

/**
 * Buscador de productos de las pantallas del mostrador: grande (se usa con el dedo), con lupa y un botón
 * para borrar. Con Enter elige el producto cuando la búsqueda dejó uno solo (`onEnter`).
 */
export function BuscadorProductos({ value, onChange, onEnter, inputRef }: {
  value: string; onChange: (v: string) => void; onEnter?: () => void; inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div className="relative">
      <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 h-6 w-6 -translate-y-1/2 text-neutral-400" />
      <input
        ref={inputRef} type="text" value={value} autoComplete="off" enterKeyHint="search"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }}
        placeholder="Buscar producto…" aria-label="Buscar producto"
        className="w-full rounded-2xl border-2 border-neutral-300 py-3 pl-12 pr-14 text-xl"
      />
      {value && (
        <button
          type="button" aria-label="Borrar búsqueda"
          onMouseDown={(e) => e.preventDefault()} onClick={() => onChange('')}
          className="absolute right-2 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-2xl text-neutral-500 active:bg-neutral-100"
        >
          ×
        </button>
      )}
    </div>
  );
}
