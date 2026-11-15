/** Sin tildes ni mayúsculas, para comparar nombres. */
const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/**
 * Orden alfabético por nombre, sin distinguir mayúsculas ni tildes, y con los números "naturales"
 * (Coca 500 va antes que Coca 1500). No modifica la lista que recibe.
 */
export function ordenarProductos<T extends { nombre: string }>(productos: T[]): T[] {
  return [...productos].sort((a, b) => norm(a.nombre).localeCompare(norm(b.nombre), 'es', { numeric: true }) || a.nombre.localeCompare(b.nombre, 'es'));
}

/**
 * Filtra por nombre sin distinguir mayúsculas ni tildes. Cada palabra de la búsqueda tiene que estar
 * en el nombre, en cualquier orden: "2 coca" encuentra "Coca-Cola 2 L". Búsqueda vacía = todos.
 */
export function filtrarProductos<T extends { nombre: string }>(productos: T[], query: string): T[] {
  const palabras = norm(query.trim()).split(/\s+/).filter(Boolean);
  if (palabras.length === 0) return productos;
  return productos.filter((p) => { const n = norm(p.nombre); return palabras.every((w) => n.includes(w)); });
}

/** La letra con la que se agrupa un producto ('#' si no empieza con una letra). */
export function inicialDe(nombre: string): string {
  const c = norm(nombre.trim()).charAt(0).toUpperCase();
  return /[A-Z]/.test(c) ? c : '#';
}

/** Agrupa una lista ya ordenada por la inicial del nombre, para mostrar "A, B, C…" como separadores. */
export function agruparPorInicial<T extends { nombre: string }>(productos: T[]): { inicial: string; productos: T[] }[] {
  const grupos: { inicial: string; productos: T[] }[] = [];
  for (const p of productos) {
    const i = inicialDe(p.nombre);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.inicial === i) ultimo.productos.push(p); else grupos.push({ inicial: i, productos: [p] });
  }
  return grupos;
}
