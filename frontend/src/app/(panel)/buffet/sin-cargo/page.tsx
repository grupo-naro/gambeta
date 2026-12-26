import { requireAdmin } from '@/lib/require-admin';
import { apiFetch } from '@/lib/api';
import { hoyAR } from '@/lib/fecha';
import { MOTIVOS_SIN_CARGO, etiquetaMotivo, rangoValido, type MotivoSinCargo, type SinCargoReporte } from '@/lib/sin-cargo';
import { SubNavBuffet } from '@/components/buffet/sub-nav';
import { DescargarPdfSimple } from '@/components/descargar-pdf-simple';

const money = (n: number) => '$' + Number(n || 0).toLocaleString('es-AR');
const fmt = (iso: string) => new Date(iso).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' });

export default async function SinCargoPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const hoy = hoyAR();
  const primero = hoy.slice(0, 8) + '01';
  const ok = rangoValido(sp.desde, sp.hasta);
  const desde = ok ? sp.desde! : primero;
  const hasta = ok ? sp.hasta! : hoy;
  const motivo = MOTIVOS_SIN_CARGO.some((m) => m.valor === sp.motivo) ? (sp.motivo as MotivoSinCargo) : undefined;
  const r = await apiFetch<SinCargoReporte>(`/buffet/sin-cargo?desde=${desde}&hasta=${hasta}${motivo ? `&motivo=${motivo}` : ''}`);
  const { resumen, consumos } = r;

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl font-semibold tracking-tight">Consumo sin cargo</h1>
        <p className="text-sm text-neutral-600">Cortesías, regalos y consumo del personal: salen del stock pero no suman a la caja.</p>
      </header>
      <SubNavBuffet activa="sin-cargo" />

      <form method="get" className="flex flex-wrap items-end gap-2 text-sm">
        <label className="flex flex-col gap-1">Desde<input type="date" name="desde" defaultValue={desde} className="rounded-md border px-2 py-1.5" /></label>
        <label className="flex flex-col gap-1">Hasta<input type="date" name="hasta" defaultValue={hasta} className="rounded-md border px-2 py-1.5" /></label>
        <label className="flex flex-col gap-1">Motivo
          <select name="motivo" defaultValue={motivo ?? ''} className="rounded-md border px-2 py-1.5">
            <option value="">Todos</option>
            {MOTIVOS_SIN_CARGO.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
          </select>
        </label>
        <button type="submit" className="h-9 rounded-lg bg-neutral-900 px-4 font-medium text-white">Ver</button>
        <DescargarPdfSimple vista="sin-cargo" datos={r} periodo={{ desde, hasta, etiqueta: motivo ? etiquetaMotivo(motivo) : 'Todos los motivos' }} />
      </form>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Unidades entregadas</div><div className="text-lg font-semibold">{resumen.unidades}</div></div>
        <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">A precio de venta</div><div className="text-lg font-semibold">{money(resumen.valor)}</div></div>
        <div className="rounded-lg border bg-white p-3"><div className="text-xs text-neutral-500">Lo que costó</div><div className="text-lg font-semibold">{money(resumen.costo)}</div>
          {resumen.unidadesSinCosto > 0 && <div className="text-xs text-amber-700">Sin costo cargado: {resumen.unidadesSinCosto} unidades</div>}</div>
      </div>

      {consumos.length === 0 ? (
        <p className="text-neutral-600">No hay consumos sin cargo en ese período.</p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-lg border bg-white p-3">
              <h2 className="mb-2 text-sm font-medium">Por motivo</h2>
              <ul className="divide-y text-sm">{resumen.porMotivo.map((m) => <li key={m.motivo} className="flex justify-between py-1.5"><span>{etiquetaMotivo(m.motivo)} · {m.unidades} u.</span><span className="tabular-nums">{money(m.valor)}</span></li>)}</ul>
            </section>
            <section className="rounded-lg border bg-white p-3">
              <h2 className="mb-2 text-sm font-medium">Por producto</h2>
              <ul className="divide-y text-sm">{resumen.porProducto.map((p) => <li key={p.productoId} className="flex justify-between py-1.5"><span>{p.nombre} × {p.unidades}</span><span className="tabular-nums">{money(p.valor)}</span></li>)}</ul>
            </section>
          </div>
          <ul className="space-y-2">
            {consumos.map((c) => (
              <li key={c.id} className="rounded-lg border bg-white p-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span><b>{etiquetaMotivo(c.motivo)}</b>{c.destinatario ? ` · para ${c.destinatario}` : ''}</span>
                  <span className="tabular-nums">{money(c.valor)}</span>
                </div>
                <div className="text-neutral-600">{fmt(c.creadoEn)} · {c.mostrador}</div>
                <div className="text-neutral-700">{c.lineas.map((l) => `${l.nombre} ×${l.cantidad}`).join(' · ')}</div>
                {c.nota && <div className="text-neutral-500">Nota: {c.nota}</div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
