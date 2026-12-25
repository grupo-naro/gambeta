# Academia: monto y pago por mes — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que cada mes de una clase de academia tenga su monto editable y se pueda marcar pagado o no, como las semanas de los turnos fijos.

**Architecture:** Tabla `BloqueoMesMonto` con el monto propio de un mes; sin fila vale `Bloqueo.valor`. Un único resolver (`montoDelMes`) lo usan `meses`, `listarCobros`, `registrarCobro`, `editar` y `analytics.academia`. El panel reemplaza el diálogo de meses por uno con filas editables, calcado de `semanas-dialog.tsx`.

**Tech Stack:** Express 5, Prisma 7 (migración a mano), Vitest + Testcontainers, Next.js 16, TypeScript.

**Spec:** `docs/superpowers/specs/2026-12-17-academia-montos-por-mes-design.md`

## Global Constraints

- Vocabulario en español (`mes`, `monto`, `cobro`, `clase`); mensajes de error para el usuario en español.
- Los meses son `'YYYY-MM'`; en la base el mes se guarda como `@db.Date` el día 1 (igual que `Cobro.bloqueoMes`).
- Monto máximo `99999999.99`, mínimo `0` (0 = "Sin cargo"). Como en `montoSemanaSchema`.
- Carga rápida: hasta 24 meses por llamada, sin repetidos.
- Backend con capas `routes → services → repositories`; errores con las fábricas de `src/utils/errors.ts` (`BusinessRule`, `NotFound`, `BadRequest`).
- Importar tipos de Prisma solo vía `src/db/client.ts`; correr `npx prisma generate` tras editar el schema.
- Tests de integración con PowerShell: `Set-Location "D:\gruponaroprojects\gambeta\backend"; npx vitest run <archivo>` (Docker Desktop encendido). Los unitarios del panel: `npx vitest run <archivo>` en `frontend`.
- Cada archivo de `'use server'` solo exporta funciones `async`.
- Commits locales con el trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. No se pushea sin aprobación.
- `resetTables()` en `backend/tests/helpers/db.ts` debe borrar `bloqueoMesMonto` antes de `bloqueo`.

## Review Focus

- Clase sin "Desde": los meses pasados se cuentan desde el mes de creación (igual que el dashboard) al congelar el valor.
- Mes con monto 0: no genera deuda, no se puede cobrar y el dashboard no lo cuenta.
- Bajar el monto de un mes por debajo de lo ya cobrado se rechaza con el monto cobrado en el mensaje.
- Carga rápida que cruza diciembre → enero, y con un mes que no se puede (queda en `omitidas`, el resto se guarda).
- Cambiar el valor de la clase: los meses anteriores sin monto propio conservan el valor viejo; los futuros toman el nuevo.
- Eliminar la clase borra sus montos (cascada); una clase sin valor (modo semanal) rechaza fijar montos por mes.

---

### Task 1: Tabla de montos y resolver del monto del mes

**Files:**
- Modify: `backend/prisma/schema.prisma` (modelo `Bloqueo` y nuevo modelo)
- Create: `backend/prisma/migrations/20261225120000_bloqueo_mes_monto/migration.sql`
- Modify: `backend/src/services/bloqueo.service.ts` (`meses`, `listarCobros`, `registrarCobro`)
- Modify: `backend/src/repositories/cobro.repo.ts`
- Modify: `backend/tests/helpers/db.ts`
- Test: `backend/tests/integration/academia-meses.test.ts` (nuevo)

**Interfaces:**
- Produces: modelo `BloqueoMesMonto { id, bloqueoId, mes: DateTime @db.Date, monto: Decimal(10,2) }` con `@@unique([bloqueoId, mes])` y relación `Bloqueo.mesesMonto BloqueoMesMonto[]` (`onDelete: Cascade`).
- Produces: `montosDeMeses(bloqueoId: string): Promise<Map<string, number>>` (mes `'YYYY-MM'` → monto propio) y `montoDelMes(valor: number | null, propios: Map<string, number>, mes: string): number` en `backend/src/services/academia.meses.ts` (archivo nuevo, funciones puras salvo la consulta).
- Produces: `cobroRepo.listByBloqueoMeses(bloqueoId: string, desde: string, hasta: string)` — cobros con `bloqueoMes` entre dos meses `'YYYY-MM'`, inclusive.
- Produces: cada elemento de `bloqueoService.meses(...).meses` pasa a `{ mes, monto, propio: boolean, pagado, saldo, cobros: { id, monto, medio }[] }`.

- [ ] **Step 1: Write the failing tests** en `academia-meses.test.ts` (supertest, mismo arranque que `semanas-bloqueo.test.ts`; helper que crea una clase `ENTRENAMIENTO` recurrente con `valor: 50000`):
  - `'cada mes arranca con el valor de la clase y sin monto propio'`: GET `/bloqueos/:id/meses` → todos con `monto: 50000`, `propio: false`, `pagado: 0`, `saldo: 50000`.
  - `'un mes con monto propio usa ese monto'`: crear `BloqueoMesMonto` de 30000 para el mes actual; GET → ese mes `monto: 30000`, `propio: true`, `saldo: 30000`; el resto sigue en 50000.
  - `'un mes en 0 no tiene saldo'`: monto propio 0 → `saldo: 0`.
  - `'el pago se topa con el monto del mes, no con el valor de la clase'`: monto propio 30000; POST `/bloqueos/:id/cobros` `{ monto: 40000, medio: 'EFECTIVO', mes }` → 422 con "faltan"; con 30000 → 201 y `saldo: 0`.
  - `'los pagos del mes vienen en la lista para poder anularlos'`: tras cobrar 10000, el mes trae `cobros` con ese pago.
- [ ] **Step 2: Run to verify it fails**: `npx vitest run tests/integration/academia-meses.test.ts` → FAIL (`bloqueoMesMonto` no existe).
- [ ] **Step 3: Add the model, the migration and `prisma generate`.** Migración a mano: `CREATE TABLE "BloqueoMesMonto"` con `id TEXT PK`, `bloqueoId`, `mes DATE`, `monto DECIMAL(10,2)`, índice único `(bloqueoId, mes)`, FK a `Bloqueo` con `ON DELETE CASCADE`. Agregar `p.bloqueoMesMonto.deleteMany()` en `resetTables`.
- [ ] **Step 4: Implement `academia.meses.ts`** (`montosDeMeses`, `montoDelMes`) y hacer que `meses`, `listarCobros` y `registrarCobro` (rama de mes) calculen el total con `montoDelMes`. `meses` trae los cobros con `cobroRepo.listByBloqueoMeses` y los agrupa por mes.
- [ ] **Step 5: Run to verify it passes** (el archivo nuevo y `tests/integration/semanas-bloqueo.test.ts`, `reserva.sena.test.ts` no deben romperse).
- [ ] **Step 6: Commit** `feat(academia): monto propio por mes y resolver del monto del mes`.

---

### Task 2: Fijar el monto de un mes y de varios

**Files:**
- Modify: `backend/src/services/bloqueo.service.ts`
- Modify: `backend/src/routes/bloqueo.routes.ts`
- Modify: `backend/src/validators/cobro.schema.ts`
- Test: `backend/tests/integration/academia-meses.test.ts`

**Interfaces:**
- Consumes: `montosDeMeses`, `montoDelMes` (Task 1); `fijarMontoEnLote` de `semanas.lote.ts` (su parámetro se llama `fechas` pero acepta cualquier clave string; el campo del resultado se reutiliza como `guardadas`/`omitidas[{ fecha, motivo }]` donde `fecha` lleva el mes — dejar un comentario en la ruta).
- Produces: `bloqueoService.fijarMontoMes(id: string, mes: string, monto: number): Promise<{ mes: string; monto: number }>` y `fijarMontoMeses(id: string, meses: string[], monto: number): Promise<ResultadoLote>`.
- Produces: `PUT /bloqueos/:id/meses/:mes` (`{ monto }`) y `PUT /bloqueos/:id/meses` (`{ meses: string[], monto }`), ambos `authJwt`, con auditoría `EDITAR`. Schemas `montoMesSchema` y `montoVariosMesesSchema` (`meses`: 1 a 24, formato `YYYY-MM`, sin repetidos).

- [ ] **Step 1: Write the failing tests:**
  - `'fijar el monto de un mes lo guarda y lo devuelve en meses'`.
  - `'fijar de nuevo reemplaza el monto'`.
  - `'rechaza un monto menor a lo ya cobrado ese mes'` (cobrar 30000, fijar 20000 → 422 que menciona `$30.000`).
  - `'rechaza un mes fuera del período de la clase'`.
  - `'rechaza fijar montos por mes en una clase sin valor (semanal)'`.
  - `'la carga rápida guarda los que puede y devuelve omitidas'`: 3 meses, uno con cobrado mayor → `guardadas` de 2 y `omitidas` de 1 con motivo.
  - `'la carga rápida cruza diciembre a enero'` (meses `'2026-12'` y `'2027-01'`, clase con período que los incluye).
  - `'monto 0 es válido; negativo da 400'`.
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement** las dos funciones del servicio (valida: la clase existe, es mensual — `recurrente && motivo === 'ENTRENAMIENTO' && valor != null` —, `mesEnPeriodo`, `monto >= cobrado` del mes; `upsert` por `bloqueoId_mes`), los schemas y las dos rutas (la de `/:id/meses` en PUT convive con el GET existente).
- [ ] **Step 4: Run to verify it passes.**
- [ ] **Step 5: Commit** `feat(academia): fijar el monto de un mes o de varios`.

---

### Task 3: Cambiar el valor de la clase rige desde el mes actual

**Files:**
- Modify: `backend/src/services/bloqueo.service.ts` (`editar`)
- Test: `backend/tests/integration/academia-meses.test.ts`

**Interfaces:**
- Consumes: `montosDeMeses`, `mesEnPeriodo`, `sumarMeses` (existentes).
- Produces: al cambiar `valor` de una clase mensual (de un número a otro número distinto), `editar` guarda en `BloqueoMesMonto` el valor viejo para cada mes anterior al mes actual que caiga en el período, que no tenga monto propio. Parte de `vigenciaDesde` o, si no tiene, del mes de creación (zona `TZ_NEGOCIO`); tope de 60 meses.

- [ ] **Step 1: Write the failing tests:**
  - `'al subir el valor los meses pasados conservan el valor viejo'`: clase con `valor 50000` y `vigenciaDesde` 3 meses atrás; PATCH a `60000`; GET meses → pasados `monto: 50000`, mes actual y siguiente `60000`.
  - `'un mes pasado pago no vuelve a aparecer con deuda'`: pagado 50000 en un mes pasado, subir a 60000 → ese mes `saldo: 0`.
  - `'no pisa un monto propio ya cargado'`.
  - `'sin fecha Desde cuenta desde el mes de creación'`: clase creada hoy → no crea filas para meses anteriores.
  - `'el control de "no menor a lo cobrado" solo mira el mes actual y los siguientes sin monto propio'`: mes pasado con 50000 cobrado, bajar el valor a 40000 → permitido; mes actual con 50000 cobrado y sin monto propio, bajar a 40000 → 422.
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement** el congelado dentro de una transacción junto con el `update` del bloqueo (`createMany` con `skipDuplicates`) y reemplazar el cálculo `cobrado` de recurrentes (hoy el máximo de todos los meses) por el máximo de los meses `>= mesActual` sin monto propio.
- [ ] **Step 4: Run to verify it passes** (también `tests/integration/bloqueo*.test.ts` existentes).
- [ ] **Step 5: Commit** `feat(academia): cambiar el valor de la clase rige desde el mes actual`.

---

### Task 4: El dashboard usa el monto de cada mes

**Files:**
- Modify: `backend/src/services/analytics.service.ts` (`academia`)
- Test: `backend/tests/integration/academia-meses.test.ts` (o el test de analíticas de academia existente, si lo hay: buscarlo con `Grep "academia" tests/integration`)

**Interfaces:**
- Consumes: `montoDelMes` (Task 1).
- Produces: `academia(desde, hasta)` calcula `falta` con el monto de cada mes (propio o valor de la clase); un mes en 0 no suma deuda ni cuenta como `mesesConDeuda`.

- [ ] **Step 1: Write the failing tests:** `'la deuda del dashboard usa el monto propio del mes'` (clase 50000, mes actual con monto propio 30000 y nada pagado → `debe` 30000 en ese mes); `'un mes en 0 no suma deuda'`; `'un mes pago con monto propio no debe'`.
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement**: traer los `BloqueoMesMonto` de todas las clases en la consulta paralela y usar `montoDelMes` en el bucle por mes.
- [ ] **Step 4: Run to verify it passes** y correr la suite de integración de analíticas.
- [ ] **Step 5: Commit** `feat(academia): el dashboard calcula la deuda con el monto de cada mes`.

---

### Task 5: Tipos, acciones y reglas del panel

**Files:**
- Modify: `frontend/src/lib/meses-bloqueo.ts`
- Modify: `frontend/src/lib/cobros-actions.ts`
- Test: `frontend/src/lib/meses-bloqueo.test.ts` (nuevo)

**Interfaces:**
- Produces: `MesBloqueo = { mes: string; monto: number; propio: boolean; pagado: number; saldo: number; cobros: { id: string; monto: number; medio: MedioPago }[] }`.
- Produces: `estadoMes(m: MesBloqueo): { tipo: 'pago' | 'parcial' | 'no-pago' | 'sin-cargo'; texto: string }` — `monto 0` → `'Sin cargo'`; `saldo 0` → `'Pagado'`; `pagado > 0` con saldo → `'Debe $X (pagó $Y)'`; si no, `'No pagó'`.
- Produces: `mesesParaCarga(meses: MesBloqueo[], mesActual: string, cantidad: number): string[]` — los primeros `cantidad` meses de la lista que sean `>= mesActual` (filtra solo por mes, no por monto ni por pago).
- Produces (server actions, `async`): `fijarMontoMesBloqueo(id: string, mes: string, monto: number): Promise<Result>` y `fijarMontoVariosMesesBloqueo(id: string, meses: string[], monto: number)` con el mismo retorno que `fijarMontoVariasSemanas` (`{ ok: true, guardadas, omitidas } | { ok: false, error }`); ambas hacen `revalidatePath('/academia')`.

- [ ] **Step 1: Write the failing tests:** `estadoMes` para sin cargo / pagado / parcial / no pagó (con los textos exactos de arriba); `mesesParaCarga` devuelve solo meses `>= mesActual`, respeta `cantidad` y no repite.
- [ ] **Step 2: Run to verify it fails**: `npx vitest run src/lib/meses-bloqueo.test.ts`.
- [ ] **Step 3: Implement** los tipos, las dos funciones puras y las dos acciones.
- [ ] **Step 4: Run to verify it passes** y `pnpm exec tsc --noEmit` (las pantallas que usan `MesBloqueo` se ajustan en la Task 6).
- [ ] **Step 5: Commit** `feat(academia): reglas y acciones del panel para los montos por mes`.

---

### Task 6: Diálogo "Cobros por mes" y botón en la lista

**Files:**
- Modify: `frontend/src/components/bloqueos/meses-bloqueo-dialog.tsx` (reescribir con filas editables)
- Modify: `frontend/src/components/academia/academia-lista.tsx`
- Modify: `frontend/src/lib/academia.ts` (`estadoClase` con `monto` en $0 → "Sin cargo este mes")
- Test: `frontend/src/lib/academia.test.ts`

**Interfaces:**
- Consumes: Task 5 (`estadoMes`, `mesesParaCarga`, acciones); `registrarCobroBloqueo` y `anularCobro` existentes; `getMesesBloqueo(bloqueoId, desde?, hasta?)` — ampliar con rango opcional (`?desde=&hasta=`) para los botones "Anteriores" / "Siguientes".
- Produces: `MesesBloqueoDialog` mantiene sus props (`bloqueoId`, `titulo`, `open`, `onOpenChange`). Cada fila: input del monto con "Guardar" si cambió, estado, "Registrar pago" (input del monto, precargado con el saldo, y botones Efectivo / Transferencia), lista de pagos con "Anular pago" (con confirmación). Arriba, carga rápida "Poner $X a los próximos N meses".

- [ ] **Step 1: Write the failing test:** `estadoClase` con el mes actual en monto 0 devuelve `tipo: 'pago'` y texto `'Sin cargo este mes'`.
- [ ] **Step 2: Run to verify it fails.**
- [ ] **Step 3: Implement** el diálogo siguiendo `semanas-dialog.tsx` (misma estructura de `FilaSemana` y `CargaRapida`), reemplazar los botones "Pagar" y "Meses" de `academia-lista.tsx` por un único "Cobros por mes" (la clase sin valor conserva "Poner valor") y quitar el `CobrosDialog` de esa pantalla.
- [ ] **Step 4: Run** `npx vitest run src/lib` y `pnpm exec tsc --noEmit` y `pnpm lint` sobre los archivos tocados.
- [ ] **Step 5: Commit** `feat(academia): diálogo de cobros por mes con montos editables`.

---

### Task 7: Verificación completa

**Files:** ninguno nuevo.

- [ ] **Step 1:** `npx vitest run` en `backend` (PowerShell, Docker encendido) y `npx tsc --noEmit`. Los 3 fallos previos conocidos no cuentan; cualquier otro hay que arreglarlo.
- [ ] **Step 2:** `npx vitest run` en `frontend`. Solo pueden fallar los 2 tests de canchas conocidos.
- [ ] **Step 3:** Levantar el entorno demo (ver CLAUDE.md del proyecto), aplicar `prisma migrate deploy` a la base demo y probar a mano: crear una clase con valor 50.000, abrir "Cobros por mes", cambiar un mes a 30.000, registrar un pago parcial en efectivo, anularlo, poner un mes en $0, cargar $45.000 a 3 meses, cambiar el valor de la clase y comprobar que los meses pasados no cambian.
- [ ] **Step 4:** Confirmar con `git status` que no quedó nada sin commitear. No pushear.
