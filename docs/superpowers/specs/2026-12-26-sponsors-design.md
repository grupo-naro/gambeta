# Sponsors con canon mensual y aviso de vencimiento

**Pedido del cliente (punto 7):** cargar sponsors con nombre y valores, un canon mensual, y que avise cuando toca pagar.

## Decisiones (aprobadas con el usuario)
- El aviso va **solo en el panel** (cartel en todas las pantallas del admin + sección Sponsors). WhatsApp queda como extra aparte.
- Solo el administrador ve y maneja sponsors.
- El aviso empieza 5 días antes del vencimiento y sigue mientras el mes tenga saldo (se miran hasta 12 meses atrás).
- Baja del sponsor = fecha de fin del contrato (`hasta`); un sponsor con pagos no se elimina.

## Enfoque
Mismo esquema que academia y turnos fijos: `Sponsor` (canon, día de vencimiento 1–28, `desde`/`hasta` por mes) + `SponsorMesMonto` (monto propio de un mes). Los pagos son `Cobro` con `sponsorId`, `sponsorMes` y origen `SPONSOR`, por lo que entran a la caja (concepto "Sponsors"). El diálogo de cobros por mes se reutiliza vía `MesesApi`.
Alternativas descartadas: tabla de pagos aparte (no entraría a la caja) y aviso por WhatsApp vía n8n (otro alcance).

## Piezas
- Backend: `sponsor.calculo.ts` (vencimientos y alertas, puro), `sponsor.service.ts`, `/sponsors` (ADMIN), `GET /sponsors/alertas`, migración `20261229120000_sponsors` (amplía el CHECK `cobro_destino_unico`).
- Frontend: `/sponsors`, `AvisoSponsors` en el layout del panel, concepto Sponsor en caja.
