import Link from 'next/link';
import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import { agruparPorTipo, type Notificaciones } from '@/lib/notificaciones';

export default async function NotificacionesPage() {
  await requireAdmin();
  const { total, items } = await apiFetch<Notificaciones>('/notificaciones');
  const grupos = agruparPorTipo(items);
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Notificaciones</h1>
        <p className="text-sm text-neutral-600">{total === 0 ? 'No hay nada pendiente.' : `${total} ${total === 1 ? 'cosa pendiente' : 'cosas pendientes'}. Cada aviso desaparece solo cuando se resuelve.`}</p>
      </header>
      {grupos.map((g) => (
        <section key={g.tipo} className="space-y-2">
          <h2 className="text-sm font-semibold text-neutral-600">{g.etiqueta} ({g.items.length})</h2>
          <ul className="space-y-2">
            {g.items.map((n) => (
              <li key={n.id} className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-white p-3 ${n.severidad === 'alta' ? 'border-red-200' : 'border-amber-200'}`}>
                <div>
                  <div className={`text-sm font-semibold ${n.severidad === 'alta' ? 'text-red-700' : 'text-amber-700'}`}>{n.titulo}</div>
                  <div className="text-sm text-neutral-700">{n.detalle}</div>
                </div>
                <Link href={n.href} className="inline-flex h-8 items-center rounded-lg border bg-white px-3 text-sm font-medium hover:bg-neutral-50">Resolver</Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
