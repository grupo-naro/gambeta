'use client';
import { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import type { GastosDelMes } from '@/lib/gastos';
import type { SinCargoReporte } from '@/lib/sin-cargo';
import type { PeriodoPdf } from '@/lib/dashboard-pdf';

type Props =
  | { vista: 'gastos'; datos: GastosDelMes; periodo: PeriodoPdf }
  | { vista: 'sin-cargo'; datos: SinCargoReporte; periodo: PeriodoPdf };

/** Botón "Descargar PDF" de las pantallas que no son del dashboard (gastos, sin cargo). La librería se carga al tocarlo. */
export function DescargarPdfSimple(props: Props) {
  const [generando, setGenerando] = useState(false);
  async function descargar() {
    setGenerando(true);
    try {
      const { pdfGastos, pdfSinCargo, nombreArchivoPdf } = await import('@/lib/dashboard-pdf');
      const doc = props.vista === 'gastos' ? pdfGastos(props.datos, props.periodo) : pdfSinCargo(props.datos, props.periodo);
      doc.save(nombreArchivoPdf(props.vista, props.periodo));
    } catch { toast.error('No pude generar el PDF. Probá de nuevo.'); }
    finally { setGenerando(false); }
  }
  return (
    <Button type="button" variant="outline" onClick={descargar} disabled={generando}>
      <Download className="mr-1 h-4 w-4" /> {generando ? 'Generando…' : 'Descargar PDF'}
    </Button>
  );
}
