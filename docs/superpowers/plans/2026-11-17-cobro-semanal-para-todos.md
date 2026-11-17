# Cobro por semana para todos los fijos y bloqueos — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que la clienta pueda cobrar por semana cualquier turno fijo (también los que ya tienen abono) y cualquier bloqueo recurrente (incluido entrenamiento y un motivo nuevo "Cancha abierta"), cargando varias semanas de una y con un período opcional (ej. diciembre).

**Architecture:** Se extiende lo ya hecho en `56ed1f0` (cobro por semana): cada semana de un fijo sigue siendo la `Reserva` de esa fecha y cada semana de un bloqueo sigue siendo una fila `BloqueoSemana`. No hay tablas nuevas; la única migración agrega un valor al enum `MotivoBloqueo`. "Pasar a semanal" es poner `montoAbono = null` en el fijo, sin tocar cobros ya registrados (siguen en la caja). La carga de varias semanas es un endpoint por entidad que reutiliza el `fijarMonto` de una semana.

**Tech Stack:** Express 5 + Prisma 7 + zod + vitest (backend, npm); Next.js 16 App Router + Tailwind v4 (frontend, pnpm).

**Spec:** el pedido de la clienta (mensaje del 2026-11-17) y el análisis de requerimientos de esta conversación; no hay doc de diseño aparte.

## Decisiones tomadas (la clienta no respondió las preguntas; estos son los defaults)

1. **Período en fijos por semana:** opcional. Un fijo sin abono puede tener `vigenciaDesde`/`vigenciaHasta` (hoy el schema lo prohíbe: exige los 4 campos del abono juntos). Sin período sigue siendo indefinido.
2. **Fijo con abono → semanal:** se permite aunque tenga cobros. Los cobros del abono **no se tocan** (siguen en caja con su origen `ABONO`); solo dejan de mostrarse en "Cobros del abono". La operación es de un solo sentido (no hay semanal → abono).
3. **Entrenamiento:** cobra por semana **solo si no tiene valor mensual** (`valor == null`). Uno con valor mensual sigue por mes (academia, analíticas intactas). Para pasar uno existente a semanal, hoy se le saca el valor (la regla existente lo impide si ya tiene cobros mensuales; en ese caso se crea otro).
4. **Cancha abierta:** motivo nuevo `CANCHA_ABIERTA` (no se renombra `OTRO`, para no cambiar lo que ya ven).

## Global Constraints

- Código, comentarios y vocabulario en español: `cancha`, `fijo`, `bloqueo`, `cobro`, `semana`, `abono`.
- Capas del backend: `routes/ → services/ → repositories/ → db/prisma.ts`. Errores solo con las fábricas de `src/utils/errors.ts`.
- Prisma 7: tipos desde `src/db/client.ts`, cliente desde `src/db/prisma.ts`; correr `npx prisma generate` tras editar el schema y reiniciar el backend del demo.
- Las migraciones son aditivas. Nombre: `20261117120000_motivo_cancha_abierta`.
- Los `'use server'` del frontend solo exportan funciones `async`.
- Tests de integración (Testcontainers) requieren Docker; correrlos con PowerShell: `Set-Location "D:\gruponaroprojects\gambeta\backend"; npx vitest run <archivo>`. Los unitarios no necesitan Docker.
- Un monto de semana nunca puede quedar por debajo de lo ya cobrado esa semana (regla existente).
- Fallas previas que no son de este trabajo: backend `analytics` ×2 y `disponibilidad-tamano`; frontend `validators.test` ×2.

## Review Focus

1. Fijo con abono y cobros que pasa a semanal: los cobros anteriores siguen en caja, el total de caja del día no cambia, y el fijo no vuelve a pedir "Cobros del abono".
2. Fijo ya materializado con reservas en $0 (por haber tenido abono): esas semanas salen "sin monto" y se pueden editar; no se pierde ninguna reserva ni se duplica.
3. Carga de varias semanas donde alguna ya tiene cobros por más del monto nuevo: se guardan las demás y la omitida se informa, no se aborta todo.
4. Entrenamiento con valor mensual y con cobros de academia: sigue sin "Cobro por semana" y las analíticas de academia no cambian.
5. Período de un fijo semanal: las semanas fuera de `desde`/`hasta` no aparecen ni se pueden cobrar; editar el período a uno que choca con otra reserva da 409 como hoy.

---

### Task 1: Fijo por semana con período opcional

**Files:**
- Modify: `backend/src/validators/turnoFijo.schema.ts` (los `refine` de `crearTurnoFijoSchema`, ~líneas 48-57)
- Modify: `backend/src/services/turnoFijo.edicion.ts` (`aplicarEdicion`, líneas 36-40)
- Test: `backend/tests/unit/turnoFijo.edicion.test.ts` (nuevo casos), `backend/tests/unit/turnoFijo.schema.test.ts` (crear si no existe)

**Interfaces:**
- Consumes: `aplicarEdicion(actual: FijoEditable, cambios: CambiosFijo): FijoEditable`.
- Produces: el mismo `aplicarEdicion`, pero editar `vigenciaDesde`/`vigenciaHasta` ya no exige abono; editar `montoAbono` sin abono sigue rechazado. `crearTurnoFijoSchema` acepta `{vigenciaDesde, vigenciaHasta}` sin `montoAbono`/`medioAbono`.

- [ ] **Step 1: Tests que fallan**

```ts
it('un fijo sin abono puede editar su período', () => {
  const r = aplicarEdicion({ ...base, montoAbono: null, vigenciaDesde: null, vigenciaHasta: null }, { vigenciaDesde: '2026-12-01', vigenciaHasta: '2026-12-31' });
  expect(r.vigenciaDesde).toBe('2026-12-01'); expect(r.vigenciaHasta).toBe('2026-12-31');
});
it('un fijo sin abono sigue sin poder editar el monto del abono', () => {
  expect(() => aplicarEdicion({ ...base, montoAbono: null }, { montoAbono: 5000 })).toThrow(/no tiene abono/);
});
it('crear: período sin monto ni medio es válido; monto sin medio no', () => {
  expect(crearTurnoFijoSchema.safeParse({ body: { ...ok, vigenciaDesde: '2026-12-01', vigenciaHasta: '2026-12-31' }, query: {}, params: {} }).success).toBe(true);
  expect(crearTurnoFijoSchema.safeParse({ body: { ...ok, montoAbono: 5000 }, query: {}, params: {} }).success).toBe(false);
});
```

- [ ] **Step 2: Correr y ver que fallan** — `npx vitest run tests/unit/turnoFijo.edicion.test.ts` → FAIL ("no tiene abono").
- [ ] **Step 3: Implementar.** En `aplicarEdicion`, `tocaAbono` pasa a mirar solo `cambios.montoAbono !== undefined`. En el schema de alta, la regla de "los cuatro juntos" pasa a: `montoAbono` y `medioAbono` van juntos; si hay `montoAbono`, se exigen ambas fechas; las fechas solas son válidas.
- [ ] **Step 4: Correr de nuevo** — PASS, más `tsc --noEmit`.
- [ ] **Step 5: Commit** — `feat(fijos): el periodo se puede poner a un fijo sin abono`.

### Task 2: Pasar un fijo con abono a cobro por semana

**Files:**
- Modify: `backend/src/services/turnoFijo.service.ts` (nuevo método, junto a `editar`)
- Modify: `backend/src/routes/turnoFijo.routes.ts` (nueva ruta), `backend/src/validators/turnoFijo.schema.ts` (reusar `idFijoParamSchema`)
- Test: `backend/tests/integration/fijo-pasar-semanal.test.ts` (nuevo)

**Interfaces:**
- Consumes: `idFijoParamSchema`, `authJwt` + `requireRole('ADMIN')` como las demás rutas de fijos, `auditService.log`.
- Produces: `turnoFijoService.pasarASemanal(id: string): Promise<{ id: string; montoAbono: null; cobrosConservados: number }>` y `POST /turnos-fijos/:id/cobro-semanal` (200 con ese objeto).

- [ ] **Step 1: Tests que fallan** (integración):
  - fijo con abono y un cobro de $1000 → `pasarASemanal` deja `montoAbono = null`, `vigenciaDesde/Hasta` intactos, `cobrosConservados = 1`, el cobro sigue existiendo con `turnoFijoId` y la suma de cobros de la caja no cambia.
  - tras convertir, `turnoFijoSemanasService.semanas(id)` devuelve `abono: false` y `fijarMonto` ya no lanza "tiene abono".
  - fijo ya sin abono → 422 `BusinessRule('Este turno fijo ya cobra por semana')`; id inexistente o inactivo → 404.
  - por HTTP: sin token 401; con rol no ADMIN 403.
- [ ] **Step 2: Correr** — FAIL (método y ruta no existen).
- [ ] **Step 3: Implementar** `pasarASemanal` con un `prisma.turnoFijo.update({ data: { montoAbono: null } })` (no se borra nada) y `sheetsSync.marcarSemanaSucia()`. Ruta delgada: autenticar → servicio → `auditService.log` con acción `TURNO_FIJO_PASAR_SEMANAL` → responder.
- [ ] **Step 4: Correr** — PASS.
- [ ] **Step 5: Commit** — `feat(fijos): pasar un fijo con abono a cobro por semana`.

### Task 3: Cargar el mismo monto en varias semanas

**Files:**
- Modify: `backend/src/services/turnoFijo.semanas.ts`, `backend/src/services/bloqueo.service.ts` (junto a `fijarMontoSemana`)
- Modify: `backend/src/routes/turnoFijo.routes.ts`, `backend/src/routes/bloqueo.routes.ts`, `backend/src/validators/cobro.schema.ts`
- Test: `backend/tests/integration/semanas-fijo.test.ts` y `semanas-bloqueo.test.ts` (casos nuevos)

**Interfaces:**
- Consumes: `turnoFijoSemanasService.fijarMonto(id, fecha, monto)` y `bloqueoService.fijarMontoSemana(id, fecha, monto)`.
- Produces: `turnoFijoSemanasService.fijarMontoVarias(id: string, fechas: string[], monto: number)` y `bloqueoService.fijarMontoSemanas(id: string, fechas: string[], monto: number)`, ambos → `Promise<{ guardadas: string[]; omitidas: { fecha: string; motivo: string }[] }>`. Rutas `PUT /turnos-fijos/:id/semanas` y `PUT /bloqueos/:id/semanas` con body `montoVariasSemanasSchema = { fechas: string[1..60] (YYYY-MM-DD, sin repetir), monto: number >= 0 }`.

- [ ] **Step 1: Tests que fallan** (para fijo y para bloqueo):
  - 4 fechas, monto 65000 → `guardadas` son las 4 y `semanas()` muestra `monto: 65000` en cada una.
  - una de las 4 ya tiene un cobro de 70000 → esa va en `omitidas` con el motivo "no puede ser menor a lo ya cobrado", las otras 3 se guardan.
  - una fecha que no cae en el día de la semana → va en `omitidas`, no aborta.
  - más de 60 fechas o fechas repetidas → 400.
- [ ] **Step 2: Correr** — FAIL.
- [ ] **Step 3: Implementar** recorriendo las fechas en orden y llamando al método de una semana, atrapando `BusinessRule` por fecha para armar `omitidas`. Las rutas nuevas van **antes** de `/:id/semanas/:fecha` si hubiera ambigüedad de rutas (no la hay: distinto número de segmentos).
- [ ] **Step 4: Correr** — PASS.
- [ ] **Step 5: Commit** — `feat(semanas): cargar el mismo monto en varias semanas`.

### Task 4: Entrenamiento sin valor mensual cobra por semana

**Files:**
- Modify: `backend/src/services/bloqueo.service.ts` (`esSemanal`, línea 45; mensajes de error de las líneas 264 y 296)
- Test: `backend/tests/integration/semanas-bloqueo.test.ts` (casos nuevos)

**Interfaces:**
- Produces: `esSemanal(b: { recurrente: boolean; motivo: string; valor: unknown }): boolean` = `b.recurrente && !(b.motivo === 'ENTRENAMIENTO' && b.valor != null)`. Hay que pasar `valor` desde cada llamador (`registrarCobro`, `semanas`, `fijarMontoSemana`).

- [ ] **Step 1: Tests que fallan:** entrenamiento recurrente **sin** valor: `semanas()` responde 200, se puede fijar monto y cobrar, y el cobro sale con `origen: 'EVENTO'`. Entrenamiento **con** valor: `semanas()` sigue lanzando "se cobran por mes" y `registrarCobro` con `mes` funciona como hoy. Las analíticas de academia (`analytics.service.ts:287`, `valor: { not: null }`) no cambian con un entrenamiento sin valor.
- [ ] **Step 2: Correr** — FAIL.
- [ ] **Step 3: Implementar** el cambio de predicado y actualizar los dos mensajes ("Las clases de entrenamiento con valor mensual se cobran por mes…").
- [ ] **Step 4: Correr** esa suite y `tests/integration/academia*.test.ts` — PASS.
- [ ] **Step 5: Commit** — `feat(bloqueos): el entrenamiento sin valor mensual cobra por semana`.

### Task 5: Motivo de bloqueo "Cancha abierta"

**Files:**
- Modify: `backend/prisma/schema.prisma` (enum `MotivoBloqueo`)
- Create: `backend/prisma/migrations/20261117120000_motivo_cancha_abierta/migration.sql` → `ALTER TYPE "MotivoBloqueo" ADD VALUE 'CANCHA_ABIERTA';`
- Modify: `backend/src/validators/bloqueo.schema.ts` (los dos `z.enum` de motivo), `backend/src/services/bloqueo.service.ts` (tipos de `crear`/`editar`), `backend/src/services/sheets/expandir.ts` (etiqueta `'Cancha abierta'`)
- Modify (frontend): `frontend/src/lib/types.ts`, `frontend/src/components/bloqueos/bloqueo-dialog.tsx` (opción), `frontend/src/components/bloqueos/bloqueos-table.tsx` (`MOTIVO_LABEL`), `frontend/src/lib/validators.ts`, y la etiqueta de `calendario` si define una por motivo
- Test: `backend/tests/integration/semanas-bloqueo.test.ts`, `frontend/src/lib/calendario.test.ts`

**Interfaces:**
- Produces: `motivo: 'CANCHA_ABIERTA'` válido en alta/edición; con `recurrente: true` entra en `esSemanal` sin cambios.

- [ ] **Step 1: Tests que fallan:** crear un bloqueo recurrente `CANCHA_ABIERTA` → 201; `semanas()` responde 200; `etiquetaMotivo('CANCHA_ABIERTA')` → `'Cancha abierta'`; la exportación a Sheets (`expandir`) lo nombra sin romper.
- [ ] **Step 2: Correr** — FAIL (enum inválido).
- [ ] **Step 3: Implementar** schema + migración a mano + `npx prisma generate` + tipos y etiquetas. Reiniciar el backend del demo y correr `prisma migrate deploy` contra la base demo.
- [ ] **Step 4: Correr** backend `semanas-bloqueo` y frontend `pnpm test` — PASS (salvo las 2 fallas conocidas de `validators.test`).
- [ ] **Step 5: Commit** — `feat(bloqueos): motivo Cancha abierta`.

### Task 6: Pantalla de fijos — "Paga por semana", período y pasar a semanal

**Files:**
- Modify: `frontend/src/components/fijos/turno-fijo-dialog.tsx` (alta), `frontend/src/components/fijos/editar-turno-fijo-dialog.tsx`, `frontend/src/components/fijos/turnos-fijos-table.tsx`
- Modify: `frontend/src/lib/fijos-actions.ts` (nueva `pasarFijoASemanal(id): Promise<{ ok: true } | { ok: false; error: string }>`), `frontend/src/lib/validators.ts` (schema del alta con período sin abono)
- Test: `frontend/src/lib/validators.test.ts`

**Interfaces:**
- Consumes: `POST /turnos-fijos/:id/cobro-semanal` (Task 2) y el período sin abono (Task 1).
- Produces: en el alta, un selector de dos opciones **"Paga por mes (abono)" / "Paga por semana"** que reemplaza la casilla "Cobrar un abono por período"; con "por semana" se muestran `Desde`/`Hasta` **opcionales** (texto de ayuda: "Ej. diciembre. Sin fechas queda todo el año"). En el panel del fijo con abono, un botón **"Pasar a cobro por semana"** con confirmación ("Los cobros ya registrados del abono se conservan en la caja"). En editar, un fijo sin abono muestra y edita su período.

- [ ] **Step 1: Test que falla** en `validators.test.ts`: el schema del alta acepta `vigenciaDesde`+`vigenciaHasta` sin `montoAbono`.
- [ ] **Step 2: Correr** — FAIL.
- [ ] **Step 3: Implementar** los tres componentes y la acción (`'use server'`, `revalidatePath('/fijos')`). Mantener el comportamiento actual de "Paga por mes" idéntico al de hoy.
- [ ] **Step 4: Verificar:** `pnpm exec tsc --noEmit`, `pnpm lint`, tests de frontend; abrir el demo y crear un fijo "por semana" con período de diciembre.
- [ ] **Step 5: Commit** — `feat(fijos): elegir paga por mes o por semana, periodo y pasar a semanal`.

### Task 7: Carga rápida en "Cobro por semana" y botón para entrenamientos

**Files:**
- Modify: `frontend/src/components/semanas/semanas-dialog.tsx`, `frontend/src/lib/semanas.ts`, `frontend/src/lib/semanas-actions.ts` (nueva `fijarMontoVariasSemanas(tipo, id, fechas, monto)`), `frontend/src/components/bloqueos/bloqueos-table.tsx` (condición del botón), `frontend/src/lib/types.ts` (`valor` ya viene en `Bloqueo`)
- Test: `frontend/src/lib/semanas.test.ts`

**Interfaces:**
- Consumes: `PUT /turnos-fijos/:id/semanas` y `PUT /bloqueos/:id/semanas` (Task 3).
- Produces: `fechasEditables(semanas: SemanaCobro[]): string[]` en `lib/semanas.ts` (las que `semanaEditable` acepta y no están pagas por completo). En el diálogo, una barra arriba: **"Poner $ [monto] a las próximas [N] semanas  [Aplicar]"** que llama a la acción nueva y muestra un toast con cuántas se guardaron y cuáles se omitieron. En `bloqueos-table`, el botón "Cobro por semana" aparece si `recurrente && !(motivo === 'ENTRENAMIENTO' && valor != null)`.

- [ ] **Step 1: Tests que fallan:** `fechasEditables` devuelve solo las editables y sin saldo cerrado, en orden, y respeta un tope N; las liberadas y las pagas completas no entran.
- [ ] **Step 2: Correr** — FAIL.
- [ ] **Step 3: Implementar** la barra, la acción y el cambio de condición del botón.
- [ ] **Step 4: Verificar** tsc, lint y tests; en el demo cargar "65000 a las próximas 4 semanas" y comprobar que cada fila muestra el monto.
- [ ] **Step 5: Commit** — `feat(semanas): cargar un monto a varias semanas y cobro semanal en entrenamientos sin valor`.

### Task 8: Verificación de punta a punta y entrega

- [ ] **Step 1:** Correr todos los tests nuevos y las suites tocadas (`semanas-fijo`, `semanas-bloqueo`, `fijo-pasar-semanal`, `academia*`, `turnoFijo*`) y confirmar que las únicas fallas son las 4 conocidas.
- [ ] **Step 2:** En el demo: pasar "Familia Ledesma" (abono) a semanal, cargar 4 semanas de 65000, marcar una paga en efectivo y otra en transferencia; ver el total en Caja/Dashboard.
- [ ] **Step 3:** Crear un bloqueo recurrente "Cancha abierta" y un entrenamiento sin valor; comprobar "Cobro por semana" en ambos y que un entrenamiento con valor sigue por mes.
- [ ] **Step 4:** Actualizar el mensaje al cliente (explicar "Paga por semana", "Pasar a cobro por semana", "poner el mismo monto a varias semanas" y "Cancha abierta").
- [ ] **Step 5:** **No pushear** sin aprobación; la migración corre sola al desplegar y conviene hacerlo de madrugada, como la anterior.
