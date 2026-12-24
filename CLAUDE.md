# CLAUDE.md — Escocia OS

## Project Overview

Escocia OS is a comprehensive agricultural management system for avocado (aguacate Hass) cultivation with GlobalGAP certification compliance. It is a single-page application built with React + TypeScript, backed by Supabase (PostgreSQL), and deployed on Vercel.

The system manages: inventory, phytosanitary applications (fumigation/fertilization/drench), pest monitoring, labor/tasks, employees/contractors, finances, production tracking, and weekly reporting — all with full **operational** traceability (who performed the work, when, on which lote, with which product).

**There is no change-history audit log.** The `logs_auditoria` table exists but has never received a row and nothing writes to it — see the Audit entry under Key Domains. Attribution of *who captured a record* comes from per-table `created_by`-style columns, and it is not uniform: migrations 040/050/063/074 cover `tareas`, `fin_gastos`, `fin_ingresos`, `fin_transacciones_ganado`, `monitoreos` and `registros_trabajo`, migration 112 adds `productos`, but `aplicaciones` and `movimientos_diarios*` still have no capturer column, and rows created by the Telegram bot (service role, `auth.uid()` is NULL) are unattributed everywhere.

**Original design**: Figma prototype at https://www.figma.com/design/lXwuvZRqDgLunTJyrVebjU/Escocia-OS

---

## Tech Stack

See `package.json` for the full dependency list. The three facts it does **not** tell you:

- **Tailwind CSS 4.3 compiles at build time** via `@tailwindcss/vite`. `src/index.css` is a three-line entry point, not a compiled artifact. See the CSS caution zone below.
- There is no `tailwind.config.js` (CSS-first config); theme lives in `src/styles/globals.css`, which reaches the compiler through `index.css`, not through a JS import.
- TypeScript runs in strict mode with `@/*` aliased to `./src/*`.

## Security Review Continuation

For the bounded security review after F1, read [`docs/security-review/session-guide.md`](docs/security-review/session-guide.md), then the linked plan and progress tracker. Work one recorded scope at a time. At every scope close-out, update and commit the tracker and conclude the response with a copy-ready prompt to start the next scope; do not silently start it. Assessment does not authorize remediation or production changes.

## Quick Reference Commands

Standard npm scripts — see `package.json`. `npm run dev` serves on port 3000; `npm run build` outputs to `/build` (not `dist`).

## Environment Variables

Create a `.env.local` file at the project root with:

```
VITE_SUPABASE_URL=<your-supabase-project-url>
VITE_SUPABASE_ANON_KEY=<your-supabase-anon-key>
```

These are consumed in `src/utils/supabase/client.ts` via `import.meta.env`. The app will throw on startup if they are missing.

---

## Project Structure

Run `ls`/`find` over `src/` — the layout is conventional and self-describing. Non-obvious placement rules that the tree does not show:

- Pure business logic lives in `src/utils/calculos*.ts` and `fetch*.ts`; components must not re-derive it inline.
- Types are per-module in `src/types/`; SQL migrations in `src/sql/migrations/`.
- Edge-function source is duplicated in `src/supabase/functions/server/` and `supabase/functions/make-server-1ccce916/` — both must stay in sync.
- Import-pipeline logic lives in `src/utils/importHato/` (typechecked), never in `scripts/` (not typechecked, not linted).
- **`archive/` (repo root, new 2026-09-17, issue #266)** — retired features whose code is preserved instead of deleted, when the owner explicitly asks for it (the default for this project is still to delete and rely on git history + a CLAUDE.md note — see `067`/`079`/`108` for that pattern). Excluded from `tsc` (outside `tsconfig.json`'s `include`), ESLint and Vitest (`eslint.config.js`, `vite.config.ts`'s `test.exclude`) — nothing in it compiles, lints or runs. Each retirement gets its own subdirectory plus a companion doc under `docs/archive/implementation/` explaining what moved and how to restore it. First occupant: `archive/acciones-recomendadas/` (the "acciones recomendadas" motor, replaced by "Novedades" — see migration 156 and `docs/archive/implementation/motor_acciones_recomendadas_retiro.md`).

## Architecture & Key Patterns

### Component Hierarchy

```
App
├── BrowserRouter
│   └── AuthProvider              # Global auth context
│       └── SafeModeProvider      # Safe-mode context
│           └── AppContent        # Auth-aware routing
│               ├── /login → Login
│               └── /* → ProtectedRoute
│                       └── Layout (sidebar + nav)
│                           └── Suspense (loading spinner)
│                               └── LayoutRoutes (nested routes, all React.lazy)
```

All route components are lazy-loaded via `React.lazy()` with a shared `<Suspense>` boundary. Heavy libraries (jsPDF, xlsx, html2canvas) are dynamically imported on demand, not bundled in the initial load.

### State Management

- **AuthContext** — Global authentication state (user, profile, session, role-based access). Uses Supabase auth listeners for session management.
- **SafeModeContext** — UI toggle for confirming critical operations. Persisted in localStorage.
- **No Redux/Zustand** — The app uses React Context + local component state. Data is fetched directly from Supabase in components and hooks.

### Form Persistence

All non-trivial forms auto-save to localStorage to prevent data loss. Two hooks cover different state patterns:

| Hook | Use when | How |
|------|----------|-----|
| `useFormPersistence` | Form has a single `formData` useState object | Drop-in useState replacement. Auto-restores on mount. |
| `useFormDraft` | Form uses many separate useStates | Observes a snapshot. Manual restore via banner. |

Both use `form_autosave_` prefix, 7-day retention, and version tracking. The shared `FormDraftBanner` component provides the restoration UI (two variants: `restored` for auto-restore, `available` for manual restore).

When adding persistence to a new form: prefer `useFormPersistence` if the form has a single state object; use `useFormDraft` if refactoring state is too risky. Always call `clearFormData()`/`clearDraft()` on successful save and cancel.

### Data Flow

1. Components call Supabase client directly (`getSupabase().from('table')...`)
2. Heavy data aggregation lives in `src/utils/fetch*.ts` and `src/utils/calculos*.ts`
3. Types are defined per module in `src/types/`
4. PDF generation utilities consume aggregated data and produce downloadable files

### Path Aliases

The `@/` alias resolves to `src/`. Use it for all imports:
```ts
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { getSupabase } from '@/utils/supabase/client';
```

---

## Routing Map

Routes are defined in [`src/App.tsx`](src/App.tsx) (`LayoutRoutes`). All routes except `/login` are protected. Read that file rather than relying on a transcribed table.

## Module Access Control (per-user)

Per-user module visibility governs 4 modules: **`aguacate`, `hato_lechero`, `ganado`, `finanzas`**.

- **Source of truth**: `usuarios.modulos_acceso text[]` (migration 049).
- **Pure rule**: `puedeAccederModulo(profile, moduloKey)` in `src/utils/modulosAcceso.ts` (unit-tested in `src/__tests__/modulosAcceso.test.ts`):
  1. `profile == null` → **true** (fail open)
  2. `profile.rol === ''` → **true** (temporal/unconfirmed profile — fail open so Gerencia is never briefly locked out during `AuthContext`'s 2s profile window)
  3. `profile.rol === 'Gerencia'` → **true** (Gerencia always has every module)
  4. else → `profile.modulos.includes(moduloKey)`
- **Administrador / Verificador start with `'{}'`** and see only non-governed items until a Gerencia user configures them.
- **Enforced at two layers, both driven by that one function**: the sidebar filter in `Layout.tsx`, and `ModuleGuard` layout routes in `App.tsx` (deny → `<Navigate to="/" replace/>`).
- **NOT a data boundary** — no RLS changes. Existing role-based RLS is untouched.
- **Configured** from Configuración → Usuarios (`UsuariosConfig.tsx`, Gerencia-only), persisted via the `usuarios/crear|editar` edge-function endpoints.
- **Exception — Producción**: `/produccion` sits under the Aguacate group but stays **Gerencia-only** (cost/rentabilidad data). Its sidebar leaf carries `soloGerencia: true` and `ProduccionDashboard` keeps its inner `RoleGuard allowedRoles={['Gerencia']}`.
- The Finanzas screens no longer carry inner Gerencia `RoleGuard`s — they are governed purely by the `finanzas` module. **Exception — Reportes**: `/finanzas/reportes` keeps an explicit `RoleGuard allowedRoles={['Gerencia']}`. Every `fin_*` table except `fin_proveedores` (Administrador SELECT/INSERT, migration 037) and `fin_transacciones_ganado` (Administrador policies, migration 059) is Gerencia-only at the RLS layer (verified against `pg_policies` 2026-12-09). The tables the P&G reads (`fin_gastos`, `fin_ingresos`) are Gerencia-only, so without the guard a non-Gerencia user with the module granted would see a P&G full of zeros — indistinguishable from "no data" — instead of an explanation.
- `Monitor` role is unaffected: still fully blocked by `ProtectedRoute` (Telegram-only).
- Deactivated accounts (`usuarios.activo = false`): `ProtectedRoute` shows a «cuenta desactivada» screen (ESCO-81 / migration 137). The real gate is RLS via `get_user_role()` returning NULL.

Sidebar structure (`Layout.tsx` `NAV`): Tablero General · **Aguacate** (group: Labores, Monitoreo, Informes visita, Aplicaciones, Inventario, Clima, Producción, Reportes) · **Hato Lechero** (group: Tablero, Producción, Cargas, Hato, Chequeos, Alertas, Pajillas) · Ganado · **Finanzas** (group: Dashboard, Gastos, Ingresos, Reportes, Presupuesto, Configuración) · Configuración.

Design/implementation plan: `docs/plan_sidebar_modulos.md`.

---

## Database

### Overview

PostgreSQL hosted on Supabase with ~120 tables in `public` (counted 2026-12-09), custom ENUM types, Row-Level Security (RLS) and triggers. There is no change-history audit log (see the Audit entry below). Full schema documentation is in `docs/supabase_tablas.md`.

### Key Domains

- **Configuration**: `lotes`, `sublotes`, `empleados`, `terceros`, `usuarios`, `productos`
- **Applications**: `aplicaciones`, `aplicaciones_calculos`, `aplicaciones_mezclas`, `aplicaciones_productos`, `aplicaciones_lotes`, `aplicaciones_lotes_planificado`, `aplicaciones_compras`, `aplicaciones_cierre`, `movimientos_diarios`, `movimientos_diarios_productos`
- **Inventory**: `movimientos_inventario`, `compras`, `verificaciones_inventario`, `verificaciones_detalle` (legacy, frozen read-only by migration 124 — see below), `rondas_inventario`, `rondas_inventario_alcance`, `rondas_transcritos`, `rondas_excepciones`, `rondas_reportes`, `rondas_avisos`, `inventario_causas_raiz`, `inventario_parametros` (the "ronda de inventario" module — full contract in [`src/components/inventory/CLAUDE.md`](src/components/inventory/CLAUDE.md))

> **Corregido 2026-08-17 contra `information_schema`.** Este listado nombraba dos tablas que
> **no existen**: `aplicaciones_lotes_compras` (la real es **`aplicaciones_compras`**) y
> `compras_productos` (no existe — `compras` es plana, con `producto_id`/`cantidad` en la
> propia fila). Y omitía **`aplicaciones_cierre`**. El error costó tiempo real: un agente
> intentó apoyar una guarda del motor de acciones en `compras_productos` y tuvo que dejarla
> sin poblar. Verifica contra el catálogo vivo, nunca contra este listado ni contra
> `src/types/database.ts`, que también está desactualizado (le faltan las 15 tablas `hato_*`,
> `fin_presupuestos` y `fin_parametros`).
>
> **`aplicaciones_compras` es un *snapshot* del momento del cálculo, no un dato vivo.** Trae
> `inventario_actual`, `cantidad_necesaria`, `cantidad_faltante`, `costo_estimado` y `alerta`
> congelados cuando se corrió la calculadora. Comprobado 2026-08-17: sus 8 filas vigentes se
> calcularon el 2026-08-08 y ya divergen del inventario real (Naturboro figura con 40 L; hoy
> hay 20), y **la aplicación "Enmienda" —Calculada, arranca el 18-ago— no tiene ni una fila**,
> así que su faltante de 4.694 kg de Silicalmag es invisible en esa pantalla. Cualquier
> consumidor que necesite el faltante **de hoy** tiene que derivarlo en vivo de
> `aplicaciones_productos.cantidad_total_necesaria` (agregado por `producto_id`, porque un
> producto puede repetirse en varias mezclas) contra `productos.cantidad_actual`.
- **Monitoring**: `monitoreos` (denormalized: one row per pest observation, includes `incidencia`, `lote_id`, FK to `plagas_enfermedades_catalogo`, floración fields: `floracion_sin_flor`, `floracion_brotes`, `floracion_flor_madura`, `floracion_cuaje`), `sublotes`, `plagas_enfermedades_catalogo`, `rondas_monitoreo`, `mon_conductividad` (soil CE readings), `mon_colmenas` (beehive health), `apiarios` (apiary config)
- **Labor**: `tareas`, `registros_trabajo`, `empleados_tareas`
- **Finance**: `fin_gastos`, `fin_ingresos`, `fin_transacciones_ganado`, `fin_conceptos_gastos`, `fin_proveedores`, `fin_categorias_gastos`, `fin_categorias_ingresos`, `fin_medios_pago`, `fin_regiones`, `fin_negocios`, `fin_compradores`, `fin_presupuestos` (budget allocations by concepto, year, negocio), `fin_parametros` (accounting inputs the system cannot derive: `cabezas_inventario_inicial`, `costo_cabeza_inventario_inicial`, `saldo_inicial_caja`)
- **Cattle inventory**: `gan_ubicaciones`, `gan_fincas` (hectáreas), `gan_potreros`, `gan_inventario` (snapshot per potrero: novillos/toros/peso promedio), `gan_movimientos` (event log: compra/venta/muerte/traslado_entrada/traslado_salida/ajuste; estado pendiente/confirmado/descartado), `gan_pesos_historico`
- **Dairy herd (Hato Lechero)** (migrations 053–060): `hato_toros` (bull catalog), `hato_animales` (individual registry, `numero` permanent chapeta), `hato_chequeos` + `hato_chequeo_vacas` (bimonthly vet check: raw + normalized layers), `hato_eventos` (append-only reproductive/lifecycle log), `hato_pesajes_leche` (weekly per-cow), `hato_produccion_quincenal` (fortnightly camión volume), `hato_protocolos` + `hato_tratamientos` + `hato_tratamiento_pasos`, `hato_alertas` + `hato_alertas_config` (Telegram closed-loop queue), `hato_pajillas` + `hato_pajillas_uso` (insemination straws), `hato_config` (editable formula params), `hato_alertas_envios` (one row per recipient of a broadcast alert, with its `message_id`). Views: `v_hato_estado_actual`, `v_hato_pajillas_stock`
- **Alert subscriptions (cross-module)** (migration 096): `alertas_catalogo` (one row per alert type of ANY module; `clave` = `modulo.tipo`) + `telegram_alertas_suscripciones` (`recibe` / `escalamiento` per Telegram user per alert). **Adding an alert for aguacate or ganado is an `INSERT`, not a code change** — the Telegram config screen renders its checkboxes from the catalog. Alert *instances* stay per-module.
- **Production**: `produccion`, `reportes_semanales`
- **Climate**: `clima_lecturas` (rolling 24h window of 5-min Ecowitt readings — pruned daily by cron; `lluvia_diaria_actualizada_en` since migration 068 carries Ecowitt's own freshness timestamp for the cumulative daily rain counter), `clima_resumen_diario` (pre-aggregated daily summaries: min/max/avg temp, humidity, wind, rainfall, radiation, UV — one row per day, scales indefinitely; `lluvia_confianza` since migration 068 — see that entry for the frozen-counter bug it fixes)
- **Audit**: `logs_auditoria` — **declared but never wired**. Zero rows, zero historical inserts, no trigger or function writes to it, and no app code reads it (the only repo reference is the generated type in `src/types/database.ts`). Its `WITH CHECK (true)` INSERT policy — an anonymous write mailbox on the table the system believes is its audit trail — **was closed by migration 111 (2026-08-24)**; the table is still unwired, and hardening it did not wire it. There is no `audit_log` table; that name was a documentation error corrected 2026-07-31. Change history that *does* exist: `hato_correcciones` (084) for 5 hato tables and `globalgap_correcciones` (113) for the GlobalGAP traceability tables — both trace **browser sessions only** (`auth.uid() IS NULL → RETURN`), so service-role, migration and Telegram-bot writes leave no row.

### Applications Data Architecture

The applications module has two distinct tracking layers — **do not confuse these**:

| Layer | Tables | Purpose |
|---|---|---|
| **Planned** | `aplicaciones_calculos`, `aplicaciones_productos`, `aplicaciones_mezclas` (`aplicaciones_lotes_planificado` está vacía — ver la nota debajo) | What was planned before execution (lot targets, product dosis, mixes) |
| **Real** | `movimientos_diarios`, `movimientos_diarios_productos` | What actually happened per day (canecas, bultos, products used) |

`movimientos_diarios` is the canonical source for real execution data. Never substitute it for a planned-layer table.

> **Corregido 2026-08-20 contra producción. `aplicaciones_lotes_planificado` está VACÍA — 0 filas, las 20 aplicaciones — y nunca se escribió.** Esta línea la llamaba "the canonical source for planned tree counts and lot assignments"; no lo es, y la migración 023 la marcó "KEEP - actively used" con el mismo error. **Leerla no falla: devuelve vacío**, que es la trampa — el consumidor cae a su fallback y nadie se entera.
>
> **El mapeo mezcla→lote real vive en `aplicaciones_calculos.mezcla_id`** (59 de 67 filas, 16 de 20 aplicaciones). Ese es el que hay que leer. Ya costó un defecto: `CalculadoraAplicaciones.tsx` rehidrata las mezclas sin `lotes_asignados` — la tabla `aplicaciones_mezclas` no tiene esa columna — así que reabrir una aplicación guardada muestra "0 lotes" y volver a guardar escribe el vacío encima de un mapeo que el usuario no ve que todavía tenía.
>
> **La tabla NO se borró a propósito.** `src/hooks/useReporteAplicacion.ts` la lee en 8 sitios (la prefiere para conteo de árboles y cae a `aplicaciones_lotes`) y `chat.tsx` de Esco una vez. Borrarla rompe el Reporte. Eliminarla exige primero sacar esos lectores, y es un cambio aparte — no un rediseño.

> **Removed tables** (migration 022): `aplicaciones_lotes_real`, `aplicaciones_productos_real`, `aplicaciones_productos_planificado`, `aplicaciones_mezclas_productos` — these were ghost tables from an abandoned design; they were never populated or queried.

### Migrations

Sequential SQL migrations live in `src/sql/migrations/` (numbered from 001). **The per-migration ledger lives in [`docs/migraciones/ledger.md`](docs/migraciones/ledger.md)** (moved out of this file 2026-12-09). Read it before you touch a table a migration changed. Add the entry for each new migration there, not here. Run instructions: `src/sql/migrations/README_MIGRATION.md`.

Rules that apply to every migration:

- `src/sql/migrations/` is the ONLY location. There is no `supabase/migrations/`; `supabase migration new` / `supabase db pull` recreate it silently. Do not recreate it.
- Migrations 019–028 carry two parallel numbering series, offset by one. The ledger documents the LOWER series. Do not delete the redundant half.
- Pick the number only after a sweep of `main`, every remote branch, `supabase_migrations.schema_migrations` and schema `respaldos`. Collisions happened at 140, 142–144 and 209.
- Never edit an applied migration. Its header can say "ESCRITA, SIN APLICAR" long after it ran. The live ledger decides.
- The Supabase ledger is not complete: 035–039, 041, 046, 093 and 196 are applied with no row. Reconcile against the live catalog (`pg_proc`, `pg_trigger`, `pg_policies`, `information_schema`).
- A migration that ran with no file: recover its body with `select statements from supabase_migrations.schema_migrations where version = '…'` and save it as a record file marked **NO APLICAR**.
- Forensic backups go in schema `respaldos`, never `public` (081).
- Policies on `storage.objects` cannot be applied by the migration lane: `postgres` is not the table owner (109). Use the Storage dashboard.
- Guards use relative baselines, never absolute row counts (103, 120).
- Code that depends on a migration must not deploy before it. Check for merged security code whose database half has not run (105).

### Hato Lechero Module (`/hato-lechero`)

Full contract lives in [`src/components/hato/CLAUDE.md`](src/components/hato/CLAUDE.md) — read it before touching anything in this module. Two rules that apply from **outside** that directory, so they stay here:

- **`src/utils/calculosHato.ts` and `src/utils/hatoAlertas.ts` are mirrored** into both edge-function trees, and `src/utils/importHato/*` is mirrored by `docs/hato/regenerar-copias-importhato.py`. Change the logic in **all** copies in the same commit, and **never hand-edit a generated copy to silence a parity failure — regenerate it.**
- **`scripts/import-hato/load.ts` is backfill-only, forever.** Re-running it after any live chequeo exists would FK-fail or orphan live history. Chapeta corrections are in-place `UPDATE`s, never a re-Load.

The October 6–7 changes (#253/#255/#257/#258/#263), verified migrations 177/178 and remaining blockers are indexed in [`docs/hato/sesion-2026-10-06-07.md`](docs/hato/sesion-2026-10-06-07.md). Applied migration headers can retain their original pending label; use the live ledger and the entries above, never reapply from a header alone. Deployment history and later observed drift are distinguished in [`docs/hato/despliegue-2026-10-07.md`](docs/hato/despliegue-2026-10-07.md).

### Monitoring Module (`/monitoreo`) — incidencia aggregation

`monitoreos` is denormalized: **one row per pest observation per visit** — a monitor only inserts a row for a pest they chose to record, so there is NO explicit "0%, not found" row. Absence of a row means "not checked", not "not present". Rows link to a real round via `monitoreos.ronda_id` → `rondas_monitoreo` (a round can span several calendar dates depending on the lote — always group by `ronda_id`, never by `fecha_monitoreo`).

The three dashboard views (`DashboardMonitoreoV3.tsx`) were homologated 2026-07 so they never disagree on the same number. Two display contracts:

- **Single-datum views** (most-recent value): use the latest `ronda_id` per (lote/sublote × plaga). The Snapshot table filters to one selected `ronda_id`.
- **Multi-datum views** (matrix/trend): group by the last N distinct `ronda_id`. A pest with no row in a given round renders **blank (`—`), never 0%**, so "not checked" is never confused with "found in 0 trees". The Mapa de Calor's row/column "Prom" is computed over the SAME visible round window as the chained cells (not a wider history).

Weighted incidencia everywhere via `calcularIncidencia(afectados, monitoreados)` and the shared `clasificarGravedad` color buckets (10% / 30%) from `src/utils/calculosMonitoreo.ts` — never re-derive inline or use a different color scale.

**Scouting priority** (`PriorizacionScoutingView.tsx` → `usePriorizacionMonitoreo.ts` → pure engine `src/utils/priorizacionMonitoreo.ts`, hand-ported to `src/supabase/functions/server/priorizacion-scouting.ts` for Esco/Telegram — keep byte-identical, guarded by `priorizacionScoutingParidad.test.ts`): only a (sublote, plaga) with a reading in the **most recent round** (`rondaActualId`) is shown. A combination whose last reading is from an older round is excluded entirely — surfacing a stale reading as if current would fire alerts (and potentially an application) on months-old data. Combinations with a single round show the value without a trend arrow.

### Production Module (`/produccion`)

Redesigned 2026-06 around two goals: agronomic yield analysis and cost-per-kilo. Key facts:

- `produccion` holds one consolidated record per (lote, sublote, año, cosecha_tipo) — no harvest dates. Records exist at BOTH lote level (historic 2023–2025) and sublote level (2024+). All aggregation queries must consolidate via the `consolidarRegistros` pattern (lote-level record wins; otherwise sum sublotes) — never filter `sublote_id IS NULL` alone, it silently drops sublote-registered cosechas.
- **Cost-per-kilo engine** (`src/utils/calculosCostoKg.ts`, pure + tested; fetching in `src/components/produccion/hooks/useCostoKg.ts`): direct lote costs (lote-tagged `registros_trabajo` labor + `movimientos_diarios_productos` × `productos.precio_unitario` insumos) + farm overhead (`fin_gastos` Confirmado, Aguacate Hass negocio, excluding labor/insumo categories to avoid double-counting) allocated by `lotes.total_arboles` (NOT hectares; zero-tree lotes excluded). Per-cosecha figures split lote-year cost proportionally by kg. Lote-level cost data only exists from 2026 (labor starts Oct 2025, insumos Dec 2025); earlier years fall back to farm-level totals. Cost/kg is lote-level only — no cost source reaches sublotes.
- **Bulk capture grid** (`CapturaCosechaGrid.tsx` + `useCapturaCosecha.ts`): replaces the removed `RegistrarProduccionDialog`. All lote/sublote rows for a selected cosecha in one editable table (supports backfilling past cosechas), kg/árbol outlier detection against the lote's history with mandatory confirmation, UPDATE-by-id then INSERT (never PostgREST upsert — UNIQUE treats NULL sublote_id as distinct).
- Dashboard: 3 KPIs (kg totales, kg/árbol, costo/kg) + 2 tabs (Rendimiento, Rentabilidad). The old Edad vs Rendimiento tab was removed.

### Financial Reports (`/finanzas/reportes`) — P&G + Flujo de Caja

Two reports × four views (Global, Aguacate Hass, Ganado, Hato Lechero). Global includes *every* negocio — Oficina Central, Caballos, Agrícola, Finca de Descanso have no view of their own. Design doc: `docs/plan_reportes_finanzas.md`. Per-view UI and list contracts (Gastos/Ingresos historial, the ganado merge, table CSS): [`src/components/finanzas/CLAUDE.md`](src/components/finanzas/CLAUDE.md).

**Accounting rules the engine enforces** (approved by the owner; changing one is a business decision, not a refactor). These live here, not in the finanzas directory file, because the same rules are enforced by the pure engines in `src/utils/` and re-implemented in the Deno port `src/supabase/functions/server/reportes-financieros.ts` — sessions touching either never open `src/components/finanzas/`:

- **Only `estado='Confirmado'` gastos count.** Pendientes are excluded and surfaced as a warning with their total.
- **Buying cattle is not an expense — it is inventory.** The purchase never appears in the P&G; only the COGS of animals actually sold (plus deaths and count shortfalls) crosses the line, costed **PEPS by finca** (`costoVentaGanado.ts`; owner decision 2026-12-02, replaced the moving weighted average): each purchase is a lot at its real price per head, each sale consumes the oldest lots **of its finca**, and a no-payment transfer between own fincas moves lots at their original cost. A steer stays 2–3 years in fattening, so the lag PEPS assigns is real. Per head and not per kilo on purpose: the animal is bought thin and sold fat, so costing sold kilos at purchase price would charge the fattening twice — feed and vet are already in `fin_gastos`. The purchase *is* a cash outflow in the Flujo de Caja: that asymmetry is the single most misread thing in these two reports and carries its own labelled line.
- **The COGS calculation is path-dependent** — the hook fetches the *entire* `fin_transacciones_ganado` history, never just the year. Truncating the series changes the answer (there is a test that proves it).
- **Ganado inventory reconciliation (owner decisions 2026-12-02, migration 208).** The physical count in the Ganado module is the truth; Finanzas follows it. Table `fin_inventario_ganado_movimientos` holds what moves the herd **without money**: `apertura` (one per finca, the herd before 2023: Escocia 307, santimp 38, Supatá 119, Macondo 65 = 529 heads at $2.693.242, the 2023 purchase average — derived as the physical count of 2026-08-17 minus Finanzas' net to that date), `traslado` (between own fincas, no payment), `muerte` / `faltante` / `sobrante`, and `revisado` (reviewed, no effect). Deaths and shortfalls enter «Costo de compra del animal» with **no P&G row of their own** — they show in that figure's detail. A papá (Escocia) ↔ hijos (santimp) transaction **with payment is real**: it goes to `fin_transacciones_ganado` with both sides. The finca of a transaction is free text grouped by `fincaCanonica()` (Carrizal, Andalucía → Supatá; «aumento emilio», Maryland, Mochuelos → Escocia). The monthly reconciliation (Finanzas vs physical per finca, plus the Ganado movements still to register) lives in the inventory card of Reportes → Unidades → Ganado; pure logic in `src/utils/conciliacionGanado.ts`, anchor `FECHA_ANCLA_CONTEO_GANADO = 2026-08-17`.
- **Cosecha assignment (aguacate only)**: `Traviesa N` ← egresos ene–jun of N; `Principal N` ← egresos jul–dic of **N−1** (it is sold nov N−1 → abr N, so that is the semester the fruit was worked). Controlled by the single constant `DESFASE_ANIO_PRINCIPAL` in `periodosReporte.ts`.
- **The ingreso's cosecha is a tag chosen at registration, not derived from the date** (owner decision 2026-10-23, ESCO-160: the sale windows changed in 2026 — Principal 2027 started selling in September). Every capture path asks for it for Aguacate Hass: `IngresoForm`, `IngresosBatchTable`, `CargaMasivaIngresos` (via `src/utils/cosechaAguacate.ts`) and Telegram `/ingreso` (via the Deno copy `cosecha-aguacate.ts`, parity in `cosechaAguacate.test.ts`). Historical rows keep the tag the 043 date rule gave them. Migration **184** turns trigger `trg_set_cosecha_aguacate` from a guess (it used `fn_cosecha_aguacate()`, which still encodes the **old** windows) into a rejection: an aguacate sale without a tag fails with 23502, and a CHECK enforces the canonical `Principal AAAA` / `Traviesa AAAA` format. The P&G per-cosecha view offers next year so a `Principal N+1` already on sale can be read.
- **No prorrateo between negocios.** `fin_gastos.negocio_id` is NOT NULL, so every gasto already has its business. Note the consequence: Oficina Central (~$2.356M historical, zero income) is pure shared overhead that no per-business utility carries — it only shows up in Global.
- **P&G columns are cumulative** (Q1 ⊂ Q1–Q2 ⊂ Q1–Q3 ⊂ Año); the Flujo de Caja is 12 calendar months.
- **Ganado unit economics (owner decisions 2026-12-01, PRD «Costo de producción por unidad»).** «Margen por cabeza vendida» = **utilidad operativa ÷ cabezas** (ingreso − costo total), no margen de contribución. The cost of the animals sold is labelled **«Costo de compra del animal»** (was «Costo de venta de ganado»); everything else of the Ganado negocio is **«Costo de engorde»**. Ganado's price is **«Precio promedio por kilo vendido»** (kilo pagado). Each negocio keeps its own vocabulary: Aguacate keeps «Precio promedio por kilo» / «Costo por kilo vendido». Changed in `calculosPyG.ts` **and** the Deno port `reportes-financieros.ts` (both trees, parity test) — the edge function needs a redeploy for Esco to see it.
- **Vista «Unidades»** (third tab of `/finanzas/reportes`): pure engine `src/utils/calculosUnidades.ts` consumes `construirPyG` output and only divides by units; its per-figure detail (`construirDetalleCifra`) re-selects the transactions with the P&G's own rules and compares their sum against the P&G total (CA-01). Glossary data: `src/utils/glosarioUnidades.ts` — every label of the view must have an entry (`glosarioUnidades.test.ts`). «Datos al corte: {fecha}» goes **once per table**, never per cell. The lender package (PDF/Excel) is **out of scope**.

**Contracts that hold outside `src/components/finanzas/`:**

- `valores`/`meses` are **always positive**; the sign lives in `esResta`/`signo`. Never infer sign from the value.
- `sinDato[]` marks cells that render `—` rather than `0` — the difference between "the margin was 0%" and "there were no sales, so there is no percentage".
- **All report queries must go through `fetchAll`** (`src/utils/supabase/fetchAll.ts`). There are ~1.250 gastos per year and PostgREST silently caps at 1.000.
- **Never feed these reports from `movimientos_diarios_productos`, `movimientos_inventario`, `compras` or `registros_trabajo`.** Those are operational costing (cost/kg per lote) and would double-count insumos that are also captured in `fin_gastos` (by hand since 2026-07-02 — see 079 — and by the compra→gasto trigger before that). The only sources are `fin_gastos`, `fin_ingresos` and `fin_transacciones_ganado`.

### Cattle Inventory Module (`/ganado`, issue #51)

Live head-count inventory layered on top of the finance transactions. Hierarchy (4 niveles desde la 098/099): `gan_ubicaciones` → `gan_fincas` (hectáreas) → **`gan_lotes`** → `gan_potreros` (`lote_id`, `etapa`) → `gan_inventario`. `gan_movimientos` is the source of truth; a DB trigger applies confirmed movements to the `gan_inventario` snapshot (CHECK constraints prevent negative counts).

**Esto es ganado de CEBA y nada más.** El Hato Lechero es otro negocio y vive en `hato_*`; el módulo no consulta ninguna tabla `hato_`. La única tabla compartida es `fin_transacciones_ganado`, que **siempre** se lee con `es_hato = false` — sin ese filtro una venta de vaca de descarte del Hato entra como movimiento de ceba.

**La etapa productiva es atributo del potrero, no del inventario** (`terneros` | `levante` | `ceba` | `repele`, NULL = sin clasificar). Decisión de producto: así no hubo que recapturar 369 cabezas — son etiquetas puestas una vez sobre 34 potreros — y cambiar de etapa ya es un traslado, que se registra. **Precio aceptado conscientemente: la etapa no tiene historia.** Un movimiento viejo se lee con la etapa de HOY, y «cuántas cabezas tenía en ceba en marzo» **no se puede responder y no se debe construir** sobre este modelo.

**Contratos de visualización del módulo** (los mismos que el resto del proyecto, acá con nombre propio):
- Un potrero sin etapa cae en un bucket **`sin_clasificar` propio y visible**, nunca se reparte entre las otras ni se cuenta como 0. Σ buckets = total, siempre.
- **La variación de 30 días mide el cambio real del hato**: solo `compra`, `venta` y `muerte`. El traslado es interno (no cruzó una portera) y el `ajuste` es corrección de datos, no biología — contarlos hacía que el KPI dijera «+214» en agosto de 2026 cuando lo único que entró de verdad fueron 19 cabezas. La lista vive en `TIPOS_CAMBIO_REAL` (`calculosGanado.ts`) y está **duplicada a propósito** en `ganado-inventario.ts` (los dos árboles de edge function no cruzan la frontera de import): si cambia una y no la otra, la pantalla y Esco contestan distinto sobre el mismo hato.
- Un traslado N→M, una compra/venta repartida y un conteo físico se muestran como **un evento**, agrupados por `grupo_id` o por `transaccion_ganado_id`. **Ante cualquier forma inesperada se degrada a filas sueltas — jamás se inventa un agrupamiento.**
- Si la lectura del inventario falla, las pantallas muestran un **estado de error explícito**, nunca 0 ni el vacío accionable: con las migraciones sin aplicar, «Cargar inventario inicial» habría ofrecido duplicar las 369 cabezas existentes.
- `gan_inventario.peso_promedio_kg` **está mal nombrado**: guarda el peso del último evento que tocó el potrero, no un promedio de los animales. La UI lee el último peso de `gan_pesos_historico` y lo rotula «Último peso».

How `fin_transacciones_ganado` rows surface inside the Gastos/Ingresos lists — and why they cannot be filtered by negocio/región/categoría as query predicates — is in [`src/components/finanzas/CLAUDE.md`](src/components/finanzas/CLAUDE.md).

Pending-confirmation flow (anti double-count): saving a `TransaccionGanadoForm` fires a DB trigger that creates a `pendiente` movement carrying the signed head count in `novillos_delta` (negative for ventas) and derived peso promedio (`peso_total_kg` / cabezas when present — migration 141 — else `kilos_pagados` / cabezas). **A new ceba venta** requires origin potrero in the same modal (Finanzas or Inventario → Movimientos → Venta) and immediately confirms that pending row via `fn_ganado_confirmar_pendiente_multi`, so heads decrement in the same save. **Compras** still wait: the user confirms from `/ganado/movimientos`, **repartiendo las cabezas entre uno o varios potreros** (cada fila con su propio split novillos/toros); el total debe cerrar exactamente contra las cabezas de la transacción. Solo entonces se actualiza `gan_inventario`. Pendientes can be `descartado` if already registered manually. If the venta confirm step fails after the finance insert, the pending remains and is the recovery path — there is no second write pipeline. Hato sales (`es_hato`) still skip the trigger.

**El reparto múltiple (migración 097) es la forma normal, no un caso raro** — un lote llega repartido y sale repartido. Reglas que valen fuera del módulo:

- **La granularidad es el potrero, nunca la finca.** `gan_inventario` vive por potrero; "12 a Mochuelos" no es asignable porque Mochuelos es una finca con dos potreros.
- **Ni la confirmación ni el traslado pasan por `insert`/`update` directo** — van por los RPC de 097 (`fn_ganado_confirmar_pendiente_multi`, `fn_ganado_registrar_traslado_multi`) porque N filas tienen que aplicarse en una sola transacción. Con inserts sueltos, una venta que excede las existencias de un potrero dejaba el reparto aplicado a medias.
- **No hay confirmación parcial**: el botón solo se habilita cuando el reparto cierra. Un pendiente a medias no existe como estado.
- La validación pura (totales, potreros repetidos, existencias, cierre del traslado por categoría) vive en `src/utils/calculosGanado.ts` y está duplicada dentro de los RPC a propósito: el navegador da el mensaje entendible, la base es la que garantiza.

Key files:
- `src/components/ganado/GanadoDashboard.tsx` — KPIs (total cabezas, novillos, toros, variación 30 días, cabezas/ha por ubicación), cascading filters, inventory table, pending banner, bulk-adjust dialog, and initial-load dialog
- `src/components/ganado/components/InventarioInicialDialog.tsx` — "Cargar inventario inicial" per finca (no potrero setup needed): heads land as confirmed `ajuste` movements on an auto-created "General" potrero per finca. Surfaced as an empty-state banner when total inventory is 0; warns on fincas that already have heads (the load sums, not replaces)
- `src/components/ganado/GanadoMovimientos.tsx` — event log + **Venta** (opens the same `TransaccionGanadoForm` as Finanzas) + manual registration (muerte/traslado/ajuste) + pending confirmation of compras
- `src/components/ganado/components/RepartoPotreros.tsx` — lista editable "potrero + novillos + toros" compartida por la confirmación de pendientes y por el traslado; muestra las cabezas disponibles al sacar y no reofrece un potrero ya usado
- `src/components/ganado/hooks/useGanadoInventario.ts` — all Supabase access for the module
- `src/utils/calculosGanado.ts` — pure logic (KPIs, traslado building, split validation, bulk-adjust diffing); tested in `src/__tests__/calculosGanado.test.ts`
- `src/utils/calculosVentaGanado.ts` — destare math and the origin-potrero guard for a ceba sale (issue #215); tested in `src/__tests__/calculosVentaGanado.test.ts`
- `src/components/configuracion/GanadoConfig.tsx` — CRUD for ubicaciones/fincas/potreros (Configuración → Ganado tab)
- `src/components/finanzas/dashboard/components/InventarioGanadoKPIs.tsx` — inventory KPI strip embedded in the finance Ganado tab (renders nothing until migration 044 is applied)

UI write actions are gated to Administrador + Gerencia (matching RLS); other roles see read-only views.

> **Note**: There are two files with the `019_` prefix (`019_auto_reporte_semanal.sql` and `019_storage_policies_reportes.sql`) due to a naming conflict. Check which have been applied before creating new migrations.

### Supabase Edge Functions

The edge function server uses **Hono** (via Deno/npm imports) and lives in `src/supabase/functions/server/`. Endpoints include:
- Health check
- CSV product import
- User CRUD
- Product toggle
- Weekly report generation (calls `google/gemini-3.1-flash-lite-preview` via OpenRouter — `generar-reporte-semanal.tsx`, constant `model`; fetches 4-week historical context from DB + Notion)
- **Esco chat agent** (`chat.tsx`) — conversational data assistant for farm management. Uses Gemini 3 Flash Preview (`google/gemini-3-flash-preview`) via OpenRouter with tool-calling loop (`tool_choice: 'required'` on round 0). Exports `llmToolLoop(messages, userId?)` and `getSystemPrompt(memorias?)` (used by telegram bot). 56 tools (count the `case` labels of `executeTool`; 2026-12-09) cover: labor summaries, employee activity, monitoring (with floración + per-sublote aggregation), **agronomist visit reports (`get_informes_visita`: Word monthly visit — distinct from `get_monitoring_data` / `rondas_monitoreo`)**, applications, **per-lote/per-árbol cost analysis (`get_application_cost_by_lote`, `get_cost_by_lote`)**, inventory, finances, budget/presupuesto, production, harvests, lot info, purchases, inventory movements, application details, weekly overviews, climate data (Ecowitt + OpenWeatherMap forecast), soil conductivity (CE), beehive/apiario health, **live cattle inventory (`get_ganado_inventory`: head counts by ubicación/finca/potrero, cabezas/ha, 30-day variation, pending confirmations — distinct from `get_financial_summary type=ganado` which covers money)**, **P&G and cash flow (`get_pyg_flujo_caja`) — same accounting rules as `/finanzas/reportes`, see below**, **agronomic web search with citations (Tavily)**, **user-triggered long-term memory (`propose_memory_save`, `commit_memory_save`, `forget_memory`)**, and **Hato Lechero (S7: `get_hato_animal` ficha+genealogía+eventos, `get_hato_reproduccion` herd reproductive picture with the same four-category rule as the UI, `get_hato_produccion` pesajes+quincenal — `hato_config` read live on every call, provisional chapetas 800–999 flagged, missing pesajes are "sin dato" never 0; `get_ganado_inventory` explicitly excludes the hato)**. Pure logic (cost rollup, Tavily/OpenWeather parsing, memory proposals, cattle inventory aggregation, hato aggregation) lives in `cost-aggregation.ts`, `external-tools.ts`, `memory.ts`, `ganado-inventario.ts`, `hato-aggregation.ts` and `reportes-financieros.ts` so each module is unit-testable from Vitest without crossing the Deno boundary. The Telegram bot inherits all tools automatically via `llmToolLoop`.
- **Telegram bot webhook** — registered at `/make-server-1ccce916/telegram/webhook` in `index.ts`. Uses Grammy with conversations plugin. The `handleWebhook` import in `index.ts` is critical — without it the bot returns 404. Both `index.ts` copies must stay in sync.
- **Hato Lechero pesaje pipeline (shared)** — `hato-pesaje-pipeline.ts`. The photo→OCR→roster→diff→per-cell-commit pipeline lives here so the HTTP endpoint (`/hato/pesaje/foto`) and the Telegram `/pesaje` conversation share ONE implementation. There is no second cell reader: `importHato/ocrPesaje.ts` remains the only one. Telegram writes carry `fuente='telegram'` and an explicit `created_by` from `telegram_usuarios.usuario_id` — the bot uses the service role, where `auth.uid()` is NULL and no attribution trigger fires.
- **Hato Lechero chequeo upload preview (B0/V10)** — `POST /make-server-1ccce916/hato/chequeo/preview` (`hato-chequeo-preview.ts`). Parses an uploaded chequeo `.xlsx` and returns a diff for approval (plus `filasNormalizadas` for the commit step); never commits. See "Hato Lechero Module" above for the full contract.
- **Hato Lechero chequeo commit** — `POST /make-server-1ccce916/hato/chequeo/commit` (`hato-chequeo-commit.ts`). The Aprobar step: re-validates the echoed approved rows against fresh DB state and writes atomically via the `fn_hato_commit_chequeo` RPC (migration 065, service-role only). See "Chequeo commit path" under Hato Lechero.
- **Hato Lechero chequeo por FOTO (Fase 3b)** — `POST /make-server-1ccce916/hato/chequeo/foto` (`hato-chequeo-foto.ts`, hand-synced pair). Twin of the preview endpoint: Martha photographs the printed, hand-filled planilla and uploads 1..6 images (`multipart/form-data`, field `fotos`; optional `fecha` field `AAAA-MM-DD`). **The OCR replaces only the grid read, never the pipeline** — the vision model (`google/gemini-3-flash-preview` via the same `OPENROUTER_API_KEY` as Esco, one call per photo, `response_format` json_schema, temperature 0) produces the SAME raw-string matrix `grilla.ts` would, which then goes through the SAME `normalizarHojas` + `construirDiffChequeo`. There is no second cell parser: `parseSX`/`parseToro`/`parseEstado` stay the only interpreters. 503 before doing anything if `OPENROUTER_API_KEY` is unset. Never writes to domain tables; uploads the photos to the 072 bucket first (raw layer) and reports a Storage failure explicitly instead of silently. Pure logic — roster, anchor cotejo (anti-row-drift), raw-matrix build, missing-cow report, prompt and JSON schema — lives in `src/utils/importHato/ocrChequeo.ts` (mirrored by the same generator as the rest of `importHato/`), tested with model-response fixtures in `src/__tests__/importHatoOcrChequeo.test.ts`. Two hard rules it enforces: a row whose printed `#`+`Nombre` do not match the roster of active cows is marked **no leída** and never shifted; a cell the model marks `baja`/`ilegible` enters as an **empty cell + a flag**, never a guess. `chequeoFecha` is `null` unless a human sent `fecha` — a title read off the photo comes back only as `chequeoFechaSugerida`.
- **Hato Lechero alertas tick (S6)** — `POST /make-server-1ccce916/hato/alertas/tick` (`hato-alertas-tick.ts`). Called daily at 07:30 Bogotá by the 060 pg_cron (moved from 05:45 by migration 175); auth is a double door: `x-hato-tick-secret` for the cron, or JWT + Gerencia for a manual run (same pattern as `acciones-tick` / `ronda-inventario-tick`). Aborting PostgREST reads retry 3 times on 5xx/network only (ESCO-106); a mid-tick abort writes `hato_alertas_tick_runs.estado='error'` so a 500 leaves a row. Generates/dispatches/escalates `hato_alertas`. Full contract under "S6 — Motor de alertas" in the Hato Lechero section.
- **Telegram: hato producción conversations (S5)** — `pesajeLeche` (weekly per-cow weighing, date defaults to the configured `dia_pesaje_semanal`) and `produccionQuincenal` (replaces the daily `litrosCamion`), registered in `telegram/bot.ts` with `/pesaje` and `/produccion` commands. `telegram/types.ts` (BotContext) was restored from git history in S5 — a prior resync had deleted the only copy, which would have broken the whole bot at next deploy.
- **Clima station-silence alert (ESCO-152, migration 180)** — `clima-silencio.ts` (pure, both trees) + `vigilarSilencioEstacion()` in `clima.tsx`, called from a `finally` in `handleClimaSync`, so it runs on every 5-min `clima-sync-wu` call and never changes the sync response. If the newest `clima_lecturas` row is older than **3 h**, it claims `clima_avisos.clave = estacion_sin_datos:<last reading ISO>` (one message per outage; if the table is empty after the 24 h prune, one reminder per Bogotá day) and sends to `telegram_alertas_suscripciones` of `clima.estacion_sin_datos` (seeded: Santiago only). If no recipient gets it, the claim is released and the next sync retries. **Order: apply 180 first, then `functions deploy`** — without the table the claim fails, is logged, and nothing is sent. It cannot detect its own outage (edge function or cron down).
- **Weekly alerts (ESCO-194 / ESCO-206, migration 219)** — `POST /make-server-1ccce916/alertas/semanales/tick` with `{"trabajo":"monitoreo"|"reporte"}`: `alertas-semanales.ts` (pure) + `alertas-semanales-tick.ts` (I/O). Monday: active lotes with more than 14 days without monitoreo (lotes under 100 trees do not count). Tuesday: last week's `reportes_semanales` row is missing. Nothing to report → no message; a failed read → 500 and no message. One message per week via `alertas_semanales_avisos`. Reuses `INVENTARIO_TICK_SECRET`. Recipients and hour: Configuración → Alertas.
- Key-value store (`kv_store.tsx`)

#### Esco Chat Agent (`chat.tsx`)

**Issue #311 — consultas de evidencia (2026-10-07).** Esco añade 22 herramientas de consulta (56 en total) con motor autocontenido en `src/utils/escoConsultas.ts`; `scripts/sync-esco-consultas.py` regenera las copias `esco-consultas.ts` y sincroniza `chat.tsx` en ambos árboles. Incluye partos/eventos por período, genealogía, tratamientos, chequeos, conciliaciones operativas y cobertura. Preguntas de partos ocurridos fuerzan `get_hato_partos`; consulta fallida/incompleta bloquea la negación fabricada. Lecturas paginadas con conteo, contexto estructurado y últimos 20 mensajes. Consultas legadas se marcan como cobertura no garantizada. No cambia modelo, captura ni motores contables. Matriz, límites y validación: `docs/esco/311-consultas-prioridad-alta.md`. Prioridades medias quedan en #312.


The chat agent ("Esco") is a non-streaming tool-calling loop that queries farm data via PostgREST, aggregates results, and returns structured JSON to the LLM for natural language response.

Key behaviors:
- **Gastos**: Only `estado=Confirmado` records are included (matches finance dashboard)
- **Ingresos**: Includes negocio join, extended columns (`cantidad`, `precio_unitario`, `cosecha`, `cliente`, `finca`), and category aggregation
- **Ganado**: Aggregates compra/venta totals and per-finca breakdown
- **Labor costs**: Computed as `(salario + prestaciones_sociales + auxilios_no_salariales) / 22` per jornal for employees; `tarifa_jornal` for contractors
- **Financial search**: `search_term` parameter filters gastos/ingresos by `nombre` (ilike)
- **Negocio filter**: Resolves `negocio_name` to IDs and applies to gastos and ingresos queries

**`get_pyg_flujo_caja` and the parity contract.** `src/supabase/functions/server/reportes-financieros.ts` is a hand-maintained Deno-side port of the frontend engines (`calculosPyG`, `calculosFlujoCaja`, `costoVentaGanado`, `periodosReporte`, `clasificacionCostos`) — `chat.tsx` cannot import across the deployment-tree boundary, same constraint that produced `priorizacion-scouting.ts`. Only the numbers are ported; the flat line array, the PDF contract and the expand/collapse stay in the frontend.

`src/__tests__/reportesFinancierosParidad.test.ts` feeds BOTH implementations the same fixtures and asserts the totals match exactly. **Touching the accounting logic on one side without the other fails that test** — that is the point. When changing a rule, change both files in the same commit.

`execPygFlujoCaja` reads through `supabaseQueryAll` (paginated). A plain `supabaseQuery` would silently cap at 1.000 rows and `fin_gastos` spans two years (~2.500 rows), producing a P&G that looks normal and is wrong.

Esco's system prompt carries the accounting rules verbatim (cattle purchases are inventory not expense, cosecha semesters cross calendar years, no prorrateo of Oficina Central) so the model explains discrepancies instead of inventing them. `get_financial_summary`'s description now explicitly steers away from profitability questions: subtracting its gastos from its ingresos contradicts the P&G, because there cattle purchases count as an outflow.

> **`clima_lecturas` NO es la tabla de historia — y este error ya salió dos veces.** Guarda una ventana rodante de ~24 h que un cron poda a diario (migración 036); la historia, una fila por día desde 2020-07-01, vive en `clima_resumen_diario`. Leer la primera cuando querés la segunda no falla: devuelve vacío, o devuelve el pedacito de hoy como si fuera el período completo. Pasó en `fetchClimaResumenSemanal()` (2026-04-16) y otra vez en `execClimateData()` de Esco (2026-08-16), donde además hizo que el modelo **fabricara cifras** — reportó «47 días sin lluvia» cuando habían pasado 4. `src/__tests__/climaTablaCorrectaGuard.test.ts` es la guarda: lleva la lista blanca de los sitios a los que la ventana de 24 h les sirve de verdad (tablero en vivo, ingestor, backfill del día en curso) y se pone roja ante cualquier lector nuevo. Incidente: `docs/archive/incidents/2026-08-16-esco-clima-ventana-24h.md`.

**Traza en vivo del tool-calling loop (`tool_start` / `tool_done`).** `llmToolLoop` acepta un tercer parámetro opcional `onEvent`, y `handleChatMessage` lo reenvía por el SSE. Antes el cliente solo conocía `text_delta | done | error` y mostraba un spinner estático durante toda la espera (medido: 27 s de 30,4 s). **Los eventos son aditivos por contrato** — el bot de Telegram llama `llmToolLoop(messages, userId)` sin `onEvent` y se comporta igual que siempre; cualquier cliente que no los conozca los ignora.

- **No se reporta conteo de filas**, solo `ms` y `ok`. Habría que adivinarlo hurgando el JSON de cada herramienta, y un número inventado es peor que ninguno en un sistema que distingue «sin dato» de «0». `ok` sale de `toolResultOk()`, que detecta el `{ error }` que `executeTool` devuelve en vez de lanzar.
- **La traducción de los nombres técnicos de todas las herramientas vive en el cliente** (`src/utils/escoHerramientas.ts`), no en el edge function: así no paga el costo de mantenerse sincronizada entre los dos árboles duplicados, y Telegram queda libre de formatear distinto. `src/__tests__/escoHerramientas.test.ts` lee los `case` de `executeTool` y falla si alguna herramienta ejecutable se queda sin etiqueta, o si sobra una etiqueta huérfana.
- **La traza medió algo que no se sabía**: las herramientas tardan 24–229 ms. Prácticamente toda la espera es el round-trip del LLM, no la base de datos — por eso el estado que más se ve es «Redactando la respuesta…».

**Required edge function secrets** (set via Supabase Dashboard → Project Settings → Edge Functions):
- `OPENROUTER_API_KEY` — OpenRouter API key (Esco chat, the weekly report, the photo OCR routes and `esco-consultas` all call models through OpenRouter)
- `NOTION_TOKEN` — Notion integration token (for owner call summaries; optional, graceful fallback if absent)
- `ECOWITT_APP_KEY` — Ecowitt application key for climate data sync
- `ECOWITT_API_KEY` — Ecowitt API key
- `ECOWITT_MAC` — Ecowitt weather station MAC address (84:1F:E8:35:D8:73)
- `TAVILY_API_KEY` — Tavily search API key (used by Esco's `web_search_agronomic` tool for cited agronomic Q&A)
- `OPENWEATHER_API_KEY` — OpenWeatherMap API key (used by Esco's `get_weather_forecast` tool for 5–7 day forecast)
- `FARM_LAT`, `FARM_LON` — optional. Override the default farm coordinates for the weather forecast. Defaults to Aguadas, Caldas (≈ 5.6094, -75.4582)
- `HATO_ALERTAS_TICK_SECRET` — shared secret for the hato alertas tick endpoint; must equal the Vault secret `hato_alertas_tick_secret` that the 060 pg_cron sends in the `x-hato-tick-secret` header. Both provisioned 2026-07-23. Second door: JWT + Gerencia, for a manual run (ESCO-106). **Unset AND no JWT → 503, never runs open**, same contract as `ACCIONES_TICK_SECRET` / `INVENTARIO_TICK_SECRET`.
- ~~`HATO_ALERTAS_ESCALAMIENTO_TELEGRAM_ID`~~ — **dead since migration 096 (2026-08-14). Nothing reads it.** Escalation recipients now come from `telegram_alertas_suscripciones.escalamiento`, per alert type. Worth knowing why the switch was free: `supabase secrets list` confirmed the variable **was never set**, so escalation had been silently doing nothing since July — unanswered alerts were marked `escalada` and died there. 096 therefore seeds `escalamiento = false` for everyone: turning it on is now a checkbox, and a scaffolding migration must not switch on a feature that was off.
- ~~`ACCIONES_TICK_SECRET`~~ — **dead since the "acciones recomendadas" motor was retired (issue #266, migration 156, 2026-09-17).** The route it gated (`POST /make-server-1ccce916/acciones/tick`) no longer exists — removed from `index.tsx`/`index.ts` in both edge-function trees, and the cron that called it (`acciones-recomendadas-tick`, migration 102) was unscheduled by name. The motor's code was **not deleted** — it lives, untouched, in `archive/acciones-recomendadas/`; see `docs/archive/implementation/motor_acciones_recomendadas_retiro.md` for the full retirement note and the exact `cron.schedule` to recreate the job if this is ever restored. Not removed from Vault/edge-function secrets by this migration (harmless to leave provisioned; nothing reads it).
- `CLIMA_SYNC_SECRET` — shared secret for the two clima **write** endpoints (`POST /make-server-1ccce916/clima/sync`, `POST /make-server-1ccce916/clima/backfill`), sent by the `clima-sync-wu` pg_cron in the `x-clima-sync-secret` header (migration 105 reschedules the 030 job to send it). Second door: JWT + Gerencia, for the manual backfill. **Unset → both endpoints answer 503 and do nothing** (never open), so it must be provisioned in Vault (`clima_sync_secret`) *and* here **before** deploying the function, or the 5-minute clima sync stops writing. **Provisionado 2026-08-24** en ambos lados (Vault + secretos de la edge function), con el mismo valor; el cron lo resuelve en tiempo de disparo por nombre, así que el valor no está en ningún archivo versionado. Se toma **sin redesplegar**: configurar el secreto basta para que la función corriendo lo lea. **ESCO-97:** the 5-min `/clima/sync` insert retries twice on 5xx/network only (`reintento.ts`, both edge trees). UNIQUE(station_id, timestamp) + `ignore-duplicates` makes a retry of a 504-that-wrote safe. Ecowitt and backfill stay one-shot. Never invents rainfall.
- `TELEGRAM_WEBHOOK_SECRET` — shared secret for the Telegram bot webhook (`POST /make-server-1ccce916/telegram/webhook`), compared against the `X-Telegram-Bot-Api-Secret-Token` header Telegram itself sends. It is not a JWT: the caller is Telegram, and the function runs with `verify_jwt=false`, so the gate lives inside `handleWebhook` (`telegram/bot.ts`, both trees). **Unset → the endpoint answers 503 and does nothing** (never open), same fail-closed contract as `HATO_ALERTAS_TICK_SECRET`, `ACCIONES_TICK_SECRET` and `CLIMA_SYNC_SECRET`. Two steps, in this order: set the secret here, **then** re-register the webhook with `setWebhook(url, { secret_token })` using the same value — Telegram only starts sending the header after that call, so deploying the gate without re-registering leaves every update answered 401 and the bot mute.
- `INVENTARIO_TICK_SECRET` — shared secret for the ronda de inventario tick (`POST /make-server-1ccce916/inventario/ronda/tick`), sent by the `ronda-inventario-tick` pg_cron (migration 127, 07:00 Bogotá) in the `x-inventario-tick-secret` header. Second door: JWT + Gerencia, for a manual run. **Unset → 503, never runs open**, same contract as `HATO_ALERTAS_TICK_SECRET`/`ACCIONES_TICK_SECRET`/`CLIMA_SYNC_SECRET`. Provisioned 2026-08-28 in Vault (`inventario_tick_secret`) and here, same value, resolved at trigger time by name — never in a versioned file. Full module contract: `src/components/inventory/CLAUDE.md`.
- ~~`ACCIONES_MODELO`~~ — **dead since the motor was retired (migration 156, 2026-09-17). Nothing reads it.** Original entry: overrode the model used by the recommended-actions engine. Defaults to `google/gemini-3-flash-preview` (the same one Esco uses). Reuses `OPENROUTER_API_KEY`; if that is unset the tick still runs and persists the paquete, publishing **zero actions** with the failure recorded — the pipeline never depends on the model being up.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` — auto-injected by Supabase

**Deploy command**: `scripts/cloud-vm/deploy-edge.sh make-server-1ccce916` from a Claude Code cloud VM (preferred), or `npx supabase functions deploy make-server-1ccce916 --project-ref ywhtjwawnkeqlwxbvgup` from the Mac — only under the rule in "Edge Function Deployment" below.
Note: The local source in `src/supabase/functions/server/` must be kept in sync with `supabase/functions/make-server-1ccce916/` manually — changes to one must be applied to the other.

---

## Styling & Theming

- **Tailwind CSS 4.3** — `tailwindcss` + `@tailwindcss/vite` are real devDependencies and the compiler runs on every build. Utility-first, **CSS-first configuration**: no `tailwind.config.js`, no `postcss.config.js`; the plugin sits in `vite.config.ts` after `react()`.
- **CSS Variables** — theming via `:root` custom properties (green/agricultural palette), re-exported to Tailwind through `@theme inline` in `globals.css`
- **Primary color**: `#73991C` (olive green)
- **Font**: Visby CF (loaded from CDN in globals.css)
- **UI components**: Radix UI primitives wrapped in `src/components/ui/` with Tailwind + `cn()` utility (`clsx` + `tailwind-merge`)
- **`tw-animate-css`** supplies the `animate-in` / `slide-in-from-*` / `fade-out-*` utilities that `Sheet`, `Drawer` and the Radix overlays use. They are **not** Tailwind core — if it is ever dropped, those transitions disappear silently
- **`index.css`** is the entry point (three `@import`s: `tailwindcss`, `tw-animate-css`, `./styles/globals.css`) — nothing else belongs in it, and it is never hand-edited
- **`src/styles/globals.css`** is the source of truth for tokens, `@font-face` declarations, base typography and the project's own CSS. It carries the Tailwind directives (`@custom-variant`, `@theme`, `@layer`) and only works because `index.css` imports it

---

## Testing

Tests use **Vitest** and live in `src/__tests__/`. They mock the Supabase client.

```bash
npm test             # Single run
npm run test:watch   # Watch mode
```

Selected test files (the directory holds ~460 — run `ls src/__tests__/` for the full set):
- `aplicacionesReales.test.ts` — Real applications data handling
- `generarReporteSemanal.test.ts` — Report generation logic
- `laborImprovements.test.ts` — Labor module improvements
- `laborRegistration.test.ts` — Labor registration & DB trigger shapes
- `reporteSemanal.test.ts` — Weekly report logic
- `dialogScrollContract.test.ts` — Static guard: every `DialogContent` must scroll (see Dialog Size System)

When adding new tests, place them in `src/__tests__/` and follow existing patterns for mocking Supabase.

---

## Linting

ESLint is configured in `eslint.config.js` with:

- **Base**: JS recommended + TypeScript ESLint recommended
- **React Hooks**: all standard rules enforced; React Compiler rules set to **warn** (optimization hints, not correctness bugs)
- **`@typescript-eslint/no-explicit-any`**: warn
- **`@typescript-eslint/no-unused-vars`**: warn (ignores `_` prefixed vars)
- **Ignored directories**: `node_modules`, `build`, `dist`, `src/supabase`, `supabase`

Run lint before committing:
```bash
npm run lint
```

---

## Code Conventions

### File Naming
- **Components**: PascalCase (e.g., `InventoryList.tsx`, `KanbanBoard.tsx`)
- **Utilities/hooks**: camelCase (e.g., `calculosAplicaciones.ts`, `useFormPersistence.ts`)
- **Types**: camelCase (e.g., `aplicaciones.ts`, `finanzas.ts`)
- **Tests**: `*.test.ts` in `src/__tests__/`

### Component Patterns
- Functional components only (no class components)
- Props typed with `interface` definitions
- Event handlers prefixed with `handle` (e.g., `handleSubmit`, `handleDelete`)
- Loading states managed with local `useState<boolean>`
- Data fetching inside `useEffect` or custom hooks

### Imports
- Always use the `@/` path alias for project imports
- Group imports: React/libraries first, then project modules
- Named exports preferred (except default exports where React Router expects them)

### Language
- Code comments and variable names are in **Spanish** (the app's domain language)
- UI text is in Spanish
- Technical/config files and CLAUDE.md are in English

### TypeScript
- Strict mode enabled — avoid `any` (use `unknown` + type narrowing)
- Prefix intentionally unused variables with `_`
- Define types in `src/types/` for shared domain models
- Inline types are acceptable for component-local props

---

## Caution Zones

### ⚠️ CSS: `src/index.css` is an entry point, not a build artifact

Tailwind 4.3 **compiles on every `vite dev` / `vite build`** (`@tailwindcss/vite`, wired in `vite.config.ts`). **There is no closed list of usable classes** — any valid utility works, including arbitrary values (`bg-[#E7EDDD]`) and opacity modifiers (`bg-primary/10`). The old `grep -cF '<class>' src/index.css` check verified membership in a frozen compiled file; that file no longer exists. Do not reintroduce it, and treat any doc still describing it as stale.

| File | Role |
|---|---|
| `src/index.css` | The CSS entry point — three lines: `@import "tailwindcss";`, `@import "tw-animate-css";`, `@import "./styles/globals.css";`. The **only** stylesheet `main.tsx` imports. Never hand-edit |
| `src/styles/globals.css` | Source of truth for tokens (`:root`, `@theme inline`), `@font-face`, base typography, and the project's own CSS rules |

> **`--input` dejó de ser `transparent` (2026-08-20).** `input.tsx` pinta `border-input` sobre
> `bg-input-background` (#ffffff), así que con el token en `transparent` **todo `Input` de la app era
> una caja blanca con borde invisible**: se leía como campo sobre el fondo off-white de la página
> (`#F8FAF5`) y desaparecía dentro de una `Card` blanca — que es donde viven casi todos los
> formularios. En la misma pantalla, `DateInput` sí trae su propio borde (`border-primary/20`), así
> que dos campos vecinos se veían distintos sin ningún motivo. Ahora es el olivo de marca con algo
> más de peso que `--border`, que está calibrado para separadores y no para bordes de campo.
> **Lo consumen 54 archivos**: cualquier cambio a este token se ve en todos los módulos a la vez.
| `src/components/finanzas/dashboard/components/dashboardTables.css` | Plain CSS imported directly by 4 finance table components. No Tailwind directives, so it does not depend on the import chain |

**The import chain is load-bearing.** `globals.css` must enter through `index.css`, never through a JavaScript `import`. Tailwind only reads `@theme`, `@custom-variant` and `@layer base` from files reachable via the `@import "tailwindcss"` chain — import `globals.css` from `main.tsx` instead and the build still passes, CSS is still emitted, and every token silently stops existing.

**The rule that replaced "check before you use":** need a style → **use the Tailwind utility**. Hand-written CSS in `globals.css` is the exception, reserved for what utilities genuinely cannot express — domain selectors like `.tabla-financiera`, `.chat-markdown`, `.kpi-grid-hato`, `.filtros-colapsables`. It is no longer the way to work around a missing class, because no class is missing.

**If you do hand-write a rule, wrap it in `@layer`.** An unlayered rule beats *every* rule inside `@layer utilities` — regardless of specificity or source order — so an unlayered hand rule silently overrides the real utility forever. That is exactly how `.shadow-none` and `.data-[variant=outline]:shadow-xs` came to live in `globals.css`, and why they killed the `focus-visible:ring-*` outline on every `Toggle`/`ToggleGroup`: they wrote a final `box-shadow` value instead of composing the `--tw-*` layers the focus ring lives in. **Never redefine a Tailwind utility name by hand.**

**`index.css` is not edited by hand — the last time it was, it cost a whole phase.** The old compiled file had been amended twice against its own contract: a near-duplicate copy of `globals.css` in the middle, and 16 `!important` overrides at the end (`.text-brand-brown`, `.bg-primary`, `.bg-gradient-to-r`, `.hover\:bg-primary-dark`…). `text-brand-brown` was alive across ~100 files *only* because of that appendix, while all ~650 uses of `text-brand-brown/<opacity>` were dead — a hand-written class cannot cover opacity variants. Both edits are gone; the compiler regenerates those utilities from `@theme`, opacity modifiers included.

See `src/guidelines/Guidelines.md` for the full design system.

### Supabase Migrations (`src/sql/migrations/`)
- **Do NOT modify existing migration files** — they may have already been applied to production
- New migrations must use the next sequential number (e.g., `023_description.sql`)
- Always test migrations against a development Supabase instance first
- RLS policies are critical for data security — review carefully before modifying

### Authentication & Security (`src/contexts/AuthContext.tsx`, `src/utils/supabase/client.ts`, `src/components/auth/`)
- The auth flow has careful timeout handling and fallback logic — do not simplify without understanding why
- RLS policies in the database enforce row-level access — changes to auth affect what data users can see
- Never expose the Supabase service role key in frontend code
- The `ProtectedRoute` and `RoleGuard` components are security boundaries

### Database Triggers
- Several triggers auto-sync data between tables (e.g., applications ↔ tasks)
- Modifying table schemas may break triggers — check `src/sql/migrations/` for trigger definitions
- See `src/sql/migrations/README_APLICACIONES_LABORES_SYNC.md` for the sync architecture
- **There is no purchases → expenses trigger.** `crear_gasto_pendiente_de_compra()` and `trigger_compra_a_gasto` were dropped from production on 2026-07-02 (migration 079); a compra posts nothing to `fin_gastos`. `src/sql/trigger_compra_a_gasto.sql`, `src/sql/update_trigger_compra_a_gasto.sql` and migration 038 are historical — do not re-run them. New triggers that touch cross-role tables should still use SECURITY DEFINER (the 038/039 precedent).
- The `fn_cleanup_compra_dependencies()` RPC function uses SECURITY DEFINER for the same reason (migration 039). Purchase deletion calls this via `.rpc()` instead of direct `fin_gastos.delete()`.

### ⚠️ "Hoy" siempre se toma en hora LOCAL, nunca en UTC

`new Date().toISOString().split('T')[0]` (o `.slice(0, 10)`) is **not** today — it is the **UTC** day. Bogotá is UTC-5, so from 19:00 to midnight it already returns **tomorrow**. Always use `obtenerFechaHoy()` from `@/utils/fechas`, which builds the string from local `getFullYear`/`getMonth`/`getDate`.

This is a data-corrupting trap, not a rendering nit, and it bites twice over:

- The **form** defaults `fecha` to the UTC day and persists a future date.
- The **list** filters with `fecha <= obtenerFechaHoy()` (local) — `periodo: 'ytd'` via `calcularRangoFechasPorPeriodo` (`fechas.ts`) is the default in Gastos/Ingresos and the Finanzas dashboard.

So the record saves correctly and then **vanishes from the screen**, which reads as data loss to the user. Verified live 2026-08-03: Consuelito captured 5 gastos at 21:13–21:18 Bogotá, all stored `Confirmado` with `fecha = 2026-08-04`, none visible in the historial. 12 rows in `fin_gastos` carry this desfase historically — all 12 created after 19:00 Bogotá.

Fixed across all 36 browser call sites (finanzas, monitoreo, inventario, labores, ganado, aplicaciones, clima, PDF filenames). `src/__tests__/hatoFechaLocalGuard.test.ts` is the static guard — it now covers **all of `src/components/` and `src/utils/`** (it previously only watched `src/components/hato/`, and only the `.slice(0, 10)` spelling, which is why the 36 `.split('T')[0]` sites went unseen) plus a fixed-clock regression asserting the form default falls inside the list's default window.

**Edge functions are deliberately out of scope.** `src/supabase/functions/` runs on Deno servers already in UTC, where `obtenerFechaHoy()` reads local = UTC and fixes nothing; those sites need an explicit `America/Bogota` conversion instead. Still open: `chat.tsx`, `generar-reporte-semanal.tsx`, `telegram/bot.ts`, `telegram/conversations/{pesajeLeche,ingreso}.ts`.

### ⚠️ Un despliegue rompe las pestañas ya abiertas (carga diferida)

Casi todo lo pesado entra en diferido: las ~55 rutas por `React.lazy` y las librerías de exportación (`jspdf`, `jspdf-autotable`, `xlsx`, `html2canvas`) por `import()` dentro del handler. Cada una es una petición a un archivo con hash. Vercel publica hashes nuevos en cada despliegue y retira los viejos, así que **una pestaña abierta desde antes del despliegue pide un archivo que ya no existe**.

**`vercel.json` reescribe `/(.*)` a `/index.html`, así que el servidor NO responde 404**: responde el HTML de la aplicación con `Content-Type: text/html`. Por eso el navegador no dice "no encontrado" sino que se queja del tipo MIME — un mensaje que no se parece en nada a lo que pasó. Ocurrió en producción el 2026-09-08: Martha no podía generar la planilla de chequeo; el código estaba bien y recargar lo arregló.

- **`src/utils/errorCargaDiferida.ts`** (puro, con tests) reconoce las redacciones reales de Chrome/Firefox/Safari, la de tipo MIME y las de Vite/webpack. `mensajeErrorCargaDiferida(err, quePasaba)` es el único texto de este fallo en todo el repo. **No busca `Failed to fetch` a secas**: ese es el error genérico de `fetch` y lo produce cualquier consulta caída a Supabase — mandar a recargar ahí es mandar a hacer algo que no arregla nada.
- **`RouteErrorBoundary`** (`src/components/shared/RouteErrorBoundary.tsx`) envuelve `<Routes>` dentro del `Suspense` de `App.tsx`. Antes **no había ninguna barrera de errores en todo `src/`**, así que un chunk de ruta retirado dejaba la aplicación en blanco. Su `key={location.pathname}` es carga útil: un componente de clase conserva el estado de error, y sin remontarlo la aplicación quedaba igual de muerta al navegar. Debe importarse **estáticamente** — una barrera diferida no puede atrapar el fallo de una carga diferida.
- **Nunca un `catch {}` pelado alrededor de una exportación.** Vuelve indistinguibles todos los modos de fallo y el diagnóstico arranca de cero. `src/__tests__/exportacionesConDiagnostico.test.ts` es la guarda: deriva los puntos de entrada leyendo qué exportadas contienen el `import()` (más un salto para las que llaman a otra del mismo módulo, caso `descargarReporteDesdeHTML` → `convertirHTMLaPDF`) y exige el helper en cada llamador. **Una primera versión miraba el `import()` y el `catch` en el MISMO archivo y pasaba en verde con un `catch {}` puesto a mano** — no encuentra nada, porque el `import()` vive en `utils/` y el `catch` en el componente.
- El barrido del 2026-09-08 encontró además **cuatro sitios que fallaban en silencio absoluto** — sin `catch` alguno, o `try`/`finally` sin `catch`: `labores/ReportesView`, `aplicaciones/CierreAplicacion`, `aplicaciones/report/ApplicationResultsDashboard` y la plantilla de `monitoreo/CargaMasiva`. El usuario hacía clic y no pasaba nada: ni archivo, ni mensaje, ni nada que reportar.

### Dialog Size System (`src/components/ui/dialog.tsx`)
All dialogs use a fixed-size tier via the `size` prop on `DialogContent`: `sm` (448×384px), `md` (576×512px), `lg` (768×640px), `xl` (1024×704px). These are max dimensions in rem — they never fill the screen. The base `DialogContent` enforces `overflow-hidden`, so scrollable content MUST go inside `<DialogBody>`. Never put `overflow-y-auto` on `DialogContent` directly. `StandardDialog` was removed — use `Dialog` + `DialogContent` + `DialogHeader` + `DialogBody` + `DialogFooter` directly.

**When a `<form>` wraps the dialog content**, it becomes the flex child and must be able to shrink, or it clips the panel exactly as if `DialogBody` were absent:

```tsx
<form onSubmit={…} className="flex flex-col flex-1 min-h-0 gap-4">
  <DialogBody className="space-y-4">{/* fields */}</DialogBody>
  <DialogFooter className="gap-3">{/* buttons */}</DialogFooter>
</form>
```

`src/__tests__/dialogScrollContract.test.ts` enforces both rules across the codebase. See `docs/bugs/2026-07-21-dialog-sin-scroll-usuarios.md`.

---

## Known Issues

See `BUG_REPORT.md` for tracked bugs. As of 2026-12-09 every Reporte Semanal issue in it is marked corrected or not reproducible except **3b** (consumed inventory valued at $0). Read the file; do not trust this summary.

---

## Key Documentation

Start with [`docs/README.md`](docs/README.md) for the living-document index. Completed plans, resolved incidents and one-time setup guides live under [`docs/archive/`](docs/archive/README.md).

Five module contracts live as **nested `CLAUDE.md` files** (hato, inventory, aplicaciones, finanzas, informesVisita — see the table) rather than in this one — they load automatically only when Claude works with files under their directory, which keeps them out of unrelated sessions. Read them directly when working on those modules.

| Document | Location | Purpose |
|----------|----------|---------|
| Product principles | `docs/PRODUCT.md` | Read before proposing or changing a feature: users, principles, what we do not build |
| Design principles | `docs/DESIGN.md` | Read before creating or changing a screen: principles and settled visual decisions |
| Security principles | `docs/SECURITY.md` | Read before touching access, RLS, `service_role`, the bot or secrets: trust boundaries, threat model. The repo is public: never write open weaknesses there |
| Verify skill | `.claude/skills/verify/SKILL.md` | How to prove a change works: static checks, real app in Chromium against a simulated Supabase (never production), mirrors, migrations |
| Informes de visita | `src/components/informesVisita/CLAUDE.md` | Word agronómico, confirm-before-persist, FTS, Esco (auto-loads under that dir) |
| Hato Lechero contract | `src/components/hato/CLAUDE.md` | Full module contract (auto-loads under that dir) |
| Ronda de Inventario contract | `src/components/inventory/CLAUDE.md` | Full module contract — state machine, RPCs, Telegram surface, tick, two known gaps (auto-loads under that dir) |
| Aplicaciones contract | `src/components/aplicaciones/CLAUDE.md` | Dónde vive el plan real, qué comparaciones son legítimas, guardas del módulo (auto-loads under that dir) |
| PO maintenance operation | `escociaos-po/CLAUDE.md` | Scheduled audit operation: agent roster, run protocol, memory layer |
| Finanzas view contracts | `src/components/finanzas/CLAUDE.md` | Gastos/Ingresos historial, ganado merge, table CSS (auto-loads under that dir) |
| Novedades (Tablero General) | `docs/plan_novedades.md` (CPO) / `docs/plan_novedades_implementacion.md` (CTO) | The feed block that replaced "Acciones recomendadas" (issue #266) — grain rules, catalog, RLS, F1–F6 phases |
| Migration ledger | `docs/migraciones/ledger.md` | One entry per migration: applied when, guards, what it changed |
| Database schema | `docs/supabase_tablas.md` | Schema reference; validate against migrations |
| Financial-report rules | `docs/plan_reportes_finanzas.md` | Approved P&G and cash-flow accounting contract |
| Hato Lechero plan | `docs/plan_hato_lechero_module.md` | Active module design |
| CSV import guide | `docs/README_CARGA_CSV.md` | Monitoring bulk import |
| Lots / sublots guide | `docs/GUIA_CONFIGURACION_LOTES_SUBLOTES.md` | Configuration workflow |
| Application ↔ Labor sync | `src/sql/migrations/README_APLICACIONES_LABORES_SYNC.md` | Trigger architecture |
| Design guidelines | `src/guidelines/Guidelines.md` | UI/UX reference |
| SQL scripts index | `src/sql/README.md` | SQL script overview |
| Bug tracker | `BUG_REPORT.md` | Active known issues |
| Drift-detector runbook | `docs/runbook_detector_deriva.md` | Rotate `SUPABASE_ACCESS_TOKEN`; GitHub secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (issue #293). A Management API 401/403 is an expired secret, not clock or hash drift |

---

## Esco 2.0 update — 2026-11-03

- **New edge function `esco-consultas`** (Esco 2.0 M3, D27), deployed 2026-11-03 as version 1
  from commit `cc407600`; redeployed with Santiago's explicit chat approval on 2026-11-04 as
  version 2 from clean HEAD `30fb26e5` (deployable source identical to `main` `05963526`, PRs
  #412/#413). Live metadata: `ACTIVE`, `verify_jwt = true`; anonymous `GET /health` returned
  401. A real active-Gerencia session returned HTTP 200 with a composed answer through the
  local test screen on 2026-11-04; a real Administrador session returned HTTP 403 with the
  function's Gerencia-only message. Independent D31 completed on 2026-11-04 against `05963526`:
  50 scenarios, 300 attempts; 26 full-rubric passes and 23 attempts with critical failures.
  Acceptance was rejected. Aggregate report: `docs/esco2/d31-result-2026-11-04.md`.
  Redeployed 2026-11-04 as **version 3** from clean `main` `f58d36c8` (P2-A labor recovery
  plus deterministic Spanish answers, PR #415), with Santiago's approval in chat: `ACTIVE`,
  `verify_jwt = true`, anonymous `/health` 401. D31 rejection still stands; dev-set check and
  P3 decisions: `docs/esco2/p2-v3-devcheck-y-decisiones-p3.md`.
  Redeployed 2026-11-04 as **version 4** from clean `main` `095a5c50` (PRs #417 clarification
  buttons + one planner retry, #418 P3 source contract, #419 chat history back for
  interpretation only), with Santiago's approval in chat: `ACTIVE`, `verify_jwt = true`,
  anonymous `/health` 401.
  Redeployed 2026-11-05 as **version 5** from clean `main` `fbafdcf9` (PRs #421 application
  list by operational date and state, #422 exact plan/execution quantities — the bundle now
  includes `src/utils/calculosAplicaciones.ts` and `src/types/aplicaciones.ts`), with
  Santiago's approval in chat: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `6af29942…`,
  anonymous `/health` 401. With the anon key the function boots (`/health` 200) and a valid
  question returns 401 «sesión inválida» without a model call.
  Redeployed 2026-11-05 as **version 6** from clean `main` `a182ffc5` (PR #427: P3 Tasks 4–6 —
  application costs D34, labor linked by `tarea_id` D36, current input shortages D37; the
  bundle adds `src/utils/calculosNecesidadProductos.ts`, 37 files), with Santiago's approval in
  chat: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `b9394b94…`, anonymous `/health` 401, anon
  key `/health` 200, valid question 401 «sesión inválida». The real-session check (A0) passed
  later the same day with Santiago's login: Gerencia 9/9 HTTP 200, Administrador 403.
  Redeployed 2026-11-05 as **version 7** from clean `main` `88facd2e` (PR #430 plan/execution
  summary per application, PR #431 money rule with Colombian separators — `$934.567`,
  `$50,4M`, `$2.000M`; 38 files), with Santiago's approval in chat: `ACTIVE`,
  `verify_jwt = true`, `ezbr_sha256` `32c12d3f…`, anonymous `/health` 401, anon key `/health`
  200, valid question 401 «sesión inválida». P3 is still not accepted (`docs/esco2/p3-result-2026-11-05.md`).
  Redeployed 2026-11-05 as **version 8** from clean `main` `94839a26` (PR #435, which includes
  #434: planner coverage format repair, closed reason codes with a fixed retry instruction,
  follow-up quotes from earlier user messages, and the rule that an application's cost —
  insumos, mano de obra, total — comes from `consultar_costos_aplicacion`; 39 files), with
  Santiago's approval in chat: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `0a7f8e2c…`,
  anonymous `/health` 401, anon key `/health` 200, valid question 401 «sesión inválida». The
  handler log now carries `errorPlan`/`motivoPlan` (closed codes only). On the frozen 8-scenario
  P3 set the M4 measurement went 15/24 → 24/24 (`docs/esco2/m4-reparacion-planificador-2026-11-05.md`).
  Redeployed 2026-11-05 as **version 9** from clean `main` `5367e060` (PR #436: the coverage
  normalizer now validates carrier links, carrier arguments and each partial inventory before it
  repairs them, and the four-call limit applies to the original proposal), with Santiago's approval
  in chat: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `1a446e5c…`, anonymous `/health` 401, anon
  key `/health` 200, valid question 401 «sesión inválida». **M4 accepted** by Santiago the same day
  after Claude Code's adversarial check of #436: independent 12-scenario campaign, development 9/12
  automatic (12/12 manual), zero critical failures (`docs/esco2/m4-cierre-2026-11-05.md`).
  Redeployed 2026-11-06 as **version 10** from clean `main` `f4905250` (PR #445: M5 read tools for
  monitoring by round, soil CE, climate history with per-variable coverage, herd record and
  reproductive state, milk weighings per animal and fortnight litres without money — Codex stack
  #439–#444 plus Claude Code's adversarial fixes; 65 files), with Santiago's approval in chat:
  `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `473a214e…`, anonymous `/health` 401, anon key
  `/health` 200, valid question 401 «sesión inválida». **M5 accepted** the same day with fixes
  (`docs/esco2/m5-cierre-2026-11-05.md` §6). v10 also shipped a guard (`pesaje_como_quincenal`)
  that was **wrong** and was removed in v11 (below).
  Redeployed 2026-11-06 as **version 11** from clean `main` `8d7d461c` (PR #447), with Santiago's
  approval in chat: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `151733db…`, anonymous `/health`
  401, anon key `/health` 200, valid question 401 «sesión inválida». On this farm «¿cuántos litros
  se pesaron en octubre?» means herd production, answered from fortnight litres (≈ 10.148 L);
  `hato_pesajes_leche` is a weekly one-day sample per cow and never sums to monthly production.
  The rule lives only in the `consultar_litros_quincenales` tool description: two variants that
  touched the general planner prompt made unrelated labor cases worse (measured in §7).
  Redeployed 2026-11-08 as **version 12** from `de18f61b` (PR #464 branch, not yet merged: adds the selectable
  `motor: 'sql'` mode — Esco SQL loop over the `v_esco_*` views and RPC `esco_sql_lectura`, migration 192), with Santiago's
  approval in chat: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `5b1ea753…`, anonymous `/health` 401. Without `motor` the
  behavior is the v11 one. Deployed from the PR branch, so `main` is behind production until the PR merges.
  The local `/esco2-prueba` screen is excluded from the production build.
  The legacy function remains v295. `esco-consultas` is separate from
  `make-server-1ccce916`: it imports the core in `src/utils/esco2/` directly (single source, no
  copy), serves only active Gerencia (403 for anyone else), and reads with the caller's JWT so
  RLS applies. It does not import `chat.tsx`, and Telegram does not import it. Contract:
  `docs/esco2/m3-funcion.md`. Deploy with
  `npx supabase@2.117.0 functions deploy esco-consultas --project-ref ywhtjwawnkeqlwxbvgup --use-api`:
  Supabase CLI 3.0.0 hung with no output on 2026-11-03. The drift detector watches it
  (`verify_jwt` true, anonymous `/health` = 401).
- **Esco SQL is the official engine (Santiago, 2026-12-22)**, accepted after an evaluation with real use. Same day he asked for one structural block: 37 views (migration 221, applied 2026-12-22; `esco-consultas` **v35** deployed the same day from `d5b1d7a1`, `verify_jwt = true`, `ezbr_sha256` `588b01bb…`, anonymous `/health` 401; make-server untouched), automatic coverage notice, monthly P&G, cash flow and P&G in Telegram. **Every new column in `public` must reach a `v_esco_*` view or `src/utils/escoSql/columnasExcluidas.json` with its reason** (`escoSqlCobertura.test.ts`; update `fixtures/esquemaPublico.json` in the same PR). Prompt cap: 30,000 characters. Details: [`docs/esco2/esco-sql-cobertura-2026-12-22.md`](docs/esco2/esco-sql-cobertura-2026-12-22.md).
- **Esco SQL ronda 7 release (2026-12-11).** PR #520 merged as `7075ac08` (migration 216 columns, similar-values hint on 0 rows, prompt diet with the completeness list kept, review step before answering). With Santiago's approval in chat, `esco-consultas` deployed from clean `7075ac08` with CLI 2.117.0 `--use-api`, and secret `ESCO_SQL_REVISION=activa` set (turns the review on; delete it to turn it off, no redeploy). Live: **v32**, `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `178d883b…`, anonymous and invalid-JWT `/health` 401, anon-key `/health` 200, question without a session 401. make-server untouched (v310). Dev measurement with review on: 64,0 % (r6 62,0 %); review adds ~5–6 points at ~USD 0,03 per turn. A real Gerencia question was not run by this session.
- **esco-consultas v33 and v34 (2026-12-12, 2026-12-15) — deploys with no recorded approval (ESCO-203).** **v33**: 2026-12-12 12:43:44Z, drift-state commit `d05e73b` (PR #524 engine change), `ezbr_sha256` `93f28697…`, `verify_jwt = true`, anonymous `/health` 401; PR #526 (merged 3 min earlier) says «sin deploy», and the 12-12 Saturday report names only make-server v313. **v34**: 2026-12-15 13:58:38Z, drift-state commit `beaf6ac` (PR #527), `ezbr_sha256` `3fb5972e…`, `verify_jwt = true` (verified 2026-12-18 with `list_edge_functions`). Who deployed them and under which approval is **not recorded**; the only trace is the drift detector's state file `scripts/deploy-drift-state/esco-consultas.json`. The live version is therefore v34, not v32.
- **Esco SQL P6 release (2026-11-17).** PR #478 merged as `e247b70` (shared SQL history for web and Telegram, one cost receipt per turn, comparator v2). With Santiago's approval in chat, `esco-consultas` deployed as **v20** from `5b746d2` (the CI-green head of #478) with `npx supabase@2.117.0 functions deploy esco-consultas --project-ref ywhtjwawnkeqlwxbvgup --use-api`: `ACTIVE`, `verify_jwt = true`, `ezbr_sha256` `a0885ae3…`, anonymous and invalid-JWT `/health` 401, anon-key `/health` 200, question without a session 401 «sesión inválida». The request contract is unchanged (only response fields are added), so v20 works with make-server v302 and with the legacy web client. **`make-server-1ccce916` deployed by Santiago from his Mac as v303** (at the time a cloud deploy returned 413; since 2026-12-11 the cloud VM route works — see Edge Function Deployment): `ACTIVE`, `verify_jwt = false`, `ezbr_sha256` `fc5a6f72…`, anonymous `/health` 200, 13 of 13 calls 200 in the first minutes after the deploy. This session did not see the deployed commit; the deploy came after the merge. **Flags (verified against Vercel and Supabase, 2026-11-17):** `VITE_ESCO_MOTOR_WEB=sql` has existed in Vercel since 2026-11-10 UTC (production + preview, plain, comment «aprobado por Santiago»), so every production build since then — including `e247b70` and later — already runs the SQL engine in the web chat; repo docs that call it off are stale. `ESCO_MOTOR_TELEGRAM=sql` was created 2026-11-17 ~01:10 UTC with Santiago's approval in chat (Composio, Supabase account `escocia-os`; digest verified); the bot reads it at runtime, no redeploy. Both channels run SQL from that moment, for every eligible Gerencia account — this starts the P6 two-week campaign. Rollback: delete `ESCO_MOTOR_TELEGRAM` (or set `legacy`); for the web, change the Vercel variable and rebuild. Deno check of `telegram/bot.ts` on `5b746d2`: 53 diagnostics, the same set as `main` (the extra TS2589 that #478 reported is gone after the merge with `main`). No flag, secret or migration changed.
- **Esco SQL P4 release (2026-11-09).** With Santiago's explicit approval, deployed only `esco-consultas` as **v15** from remote candidate `8236c0ea` after applying194 (ledger `20261109221735`). Supabase CLI 2.117.0 `--use-api`, ACTIVE, `verify_jwt=true`, bundle `903db296ef4ecf9c77930dc32c3de936d78a16804a0de13c9c5d02e7711e6295`; anonymous/invalid-token health401, public-anon-JWT worker health200. The SQL pause ended after the new worker passed health. The raw RPC stays closed; capture/alerts source, make-server v297, secrets and flags were not changed. No paid/model/held campaign or real-profile query was run. [Release evidence](docs/esco2/esco-sql-p4-liberacion-2026-11-09.md).
- **Migration 190** `select_lotes_registros_trabajo_activo` — **Aplicada a producción
  2026-11-04**, ledger `20261104182847` (D28, Santiago's approval in session; do not reapply).
  The file header still says "ESCRITA, SIN APLICAR" and is not edited. It changes the
  always-true SELECT policies on `lotes` and `registros_trabajo` to
  `(SELECT get_user_role()) IS NOT NULL`, so an inactive or profile-less session stops reading
  and every active role keeps its access. Preconditions re-checked against the live catalog
  just before applying (both predicates `true`, 12 policies, 10/10 accounts active, number 190
  free on every remote branch). Verified after applying with `po_sonda` (all rolled back):
  active Gerencia and active Administrador 9 lotes / 3,388 registros; profile-less session 0/0;
  Administrador simulated as inactive 0/0; still 12 policies, 0 inactive accounts.
  Evidence: `docs/esco2/m3-rls.md`.
- **Esco SQL P6 local instrumentation (2026-11-10 UTC, NOT DEPLOYED).** PR #478 adds shared SQL-only persisted history (10 messages, complete bounded SQL), an actor/chat-bound durable Telegram context and `/esco_nueva`, and server-generated per-turn UUID/channel/history receipt with observed/partial/unknown cost propagated through JSON/SSE/snapshots. No timestamp-based billing correlation, automatic retry after uncertain writes, or content/hash logging. Offline v2 comparison requires linked response/snapshot/application-log receipts; v1 never certifies live P6. See [contract](docs/esco2/esco-sql-p6-contrato-turno.md), [protocol](docs/esco2/esco-sql-p6-preparacion.md), and [activation proposal](docs/esco2/esco-sql-p6-activacion.md). Separate synthetic QA is local evidence only. This runtime requires fresh approved frontend/esco-consultas/make-server releases and hosted verification before flags; prior P5 release approval does not cover it. No new migration/secret. P2–P5 remain open in the recorded release audit; main publication auto-builds Vercel and requires approval. Keep beta FAB/route until Santiago's real web checkpoint. No flag, merge, deploy, paid campaign, bank or held access is authorized by preparation; D6 stays closed.
- **Esco SQL P5 Telegram adapter (2026-11-09, DEPLOYED WITH LEGACY ROUTING).** Approved remote candidate `0a9883c227e550446230bcb8f18a9b5c8f2077b9` (tree `ab3e622c9e2c56b743698a0e2d54bcca4456d600`) deployed only to make-server with CLI 2.117.0: v299 ACTIVE, `verify_jwt=false`, anonymous health200, bundle `e2642bd441e6bffe84ad387c47829f66d3dd8bab7889f4e0a62acb9d44c939e2`. With explicit approval, created only project secret `ESCO_TELEGRAM_SECRET`, random32bytes generated in memory; names-only verification confirms presence and other names unchanged. `ESCO_MOTOR_TELEGRAM` remains absent (= legacy); no flag activation is authorized. esco-consultas metadata version16 keeps its previous deployment timestamp and bundle903db296..., `verify_jwt=true`/anonymous health401; no esco-consultas deploy command ran. SQL wiring selects only the last free-text fallback, calls the single HTTP engine with fresh active-Gerencia/consultas actor, and fails closed without legacy fallback. Local HTML/CSV/KPI/PNG, expiring scoped callbacks and complete snapshots use the P2 contract; no loop import or external graph service. Capture/alert handlers and capture types stay intact in both trees. D3 isolated-renderer trial passed45requests/180PNG at256MB/CPU2s; the full approved-server graph also passed45localHTTPbenchmarks/46realwebhookturns,161PNG/23CSV with3,731,697Bsyntheticresponses, cold/warm/concurrent workers and the same256MB/CPU2squota. Heap+external snapshots are not peak RSS; external services were simulated and production/P6 acceptance remains untested. Flags, web P3 availability and P6 use still require their separate approvals. [Configuration/release record](docs/esco2/esco-sql-p5-configuracion.md), [D3 evidence](docs/esco2/esco-sql-p5-d3-spike.md), [P5 delivery](docs/esco2/esco-sql-p5-telegram.md). No migration, paid campaign, production question, held run or PR merge in this release.
- **Esco SQL P3 web adapter (2026-11-09, deploy and activation pending).** The existing `ChatPanel`
  can select SQL with `VITE_ESCO_MOTOR_WEB=sql`; absent or any other value keeps legacy. Do not activate
  this flag without Santiago's approval. SQL requests opt into SSE via `Accept: text/event-stream`;
  input/auth/active-Gerencia gates precede the stream and JSON remains available. Completed turns
  persist blocks plus a timestamped snapshot and query traces without rows. Reopening and exporting
  use that snapshot. The beta FAB, the `/esco-sql` route and its sidebar entry were removed 2026-12-10 at
  Santiago's request: `ChatPanel` already runs the SQL engine, so they were a duplicate entry point.
  See [P3 web contract](docs/esco2/esco-sql-p3-web.md).
- **Esco SQL P2 answer contract v1 (backend deployed in v15, 2026-11-09).** `motor: 'sql'` returns
  `texto`, `bloques`, `sugerencias`, optional `aclaracion`, and query traces without rows. `respuesta`
  remains an alias of `texto`. `mostrar_visual` accepts column specifications only; the server builds
  visuals from query rows (up to 500), with at most four blocks and 60 chart points. Table adapters use
  `filasTablaParaCanal` (50 web / 15 Telegram); full projected rows remain available for CSV. Shared
  formatting lives in `src/utils/escoSql/formato.ts`. See [P2 contract](docs/esco2/esco-sql-p2-contrato-v1.md).
  The P2 contract itself needs no migration, secret or flag. Its backend was deployed with the approved P4 candidate in v15; frontend activation remains a separate gate.
- **Esco SQL is the Esco 2.0 baseline (2026-11-08).** PR #464 (migration 192, `esco-consultas` v12 with `motor: 'sql'`) replaces the
  planner approach; the planner stack stays in the repo but is no longer the line of work. The beta page `/esco-sql`
  (PR #467) and second floating button (PR #468) were removed 2026-12-10; the classic Esco panel now runs the SQL engine.
  First measurement: 122 questions × 3 runs, 80,1 % correct — `docs/esco2/esco-sql-baseline-2026-11-08.md`. The eval runner is
  `scripts/esco-sql-eval/`; the question bank, truth and answers are private (the repo is public) and live outside it.
- Migration 189 (`aplicaciones_productos_alternativos`) is in the live ledger as
  `20261103001246`; it was applied outside this work. Its entry is in the numbered list
  above (added 2026-11-08, ESCO-168).

## Deployment

The app is deployed on **Vercel** with:

```json
{
  "buildCommand": "npm run build",
  "outputDirectory": "build",
  "installCommand": "npm install",
  "framework": "vite",
  "rewrites": [
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

The `rewrites` rule ensures all routes are served by `index.html`, enabling React Router to handle client-side routing on page refresh.

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` as environment variables in the Vercel dashboard.

---

## Priority: Code Quality

When working on this project, prioritize:
1. **Type safety** — leverage strict TypeScript, avoid `any`
2. **Correctness** — ensure data integrity, test edge cases
3. **Readability** — clear naming, consistent patterns
4. **Maintainability** — modular code, reuse existing patterns and components from `src/components/ui/` and `src/components/shared/`
5. **Security** — respect RLS policies, validate inputs at boundaries

---

## Number Formatting (Colombian Standard)

All monetary and numeric values in the UI **must** follow Colombian formatting:

- **No decimals** on monetary values. Round to integers.
- **Colombian thousands separator**: use dots (e.g., `1.234.567`).
- **Abbreviate to millions**: `$95M` not `$95.343.110 COP`. Use `2.000M` format — never use billions (Colombia doesn't use that scale).
- **No `COP` suffix** in the UI — currency is implicit.
- **Quantities**: no decimals unless the unit requires it (e.g., kg can have 1 decimal).
- Formatting utilities live in `src/utils/format.ts` — always use them, never format inline.

---

## Responsive & Layout Rules

- **Never modify desktop layout without verifying mobile**. The sidebar collapses on mobile — body content must not hide behind it.
- **Number inputs**: must prevent scroll-to-change with `onWheel={(e) => e.currentTarget.blur()}`. This is a critical bug source — users accidentally change values by scrolling.
- **Modals/popups**: always use the `Dialog` component with a `size` prop and `DialogBody` for scrollable content. Never bypass Radix Dialog with `createPortal`.
- **Sidebar collapse**: when collapsed, hover tooltips must have opaque background — never transparent text on transparent background.

---

## Session Wrap-Up Checklist

Before committing at the end of a session:

1. Run `npm run lint` and fix any issues from this session's changes.
2. Verify the app loads on mobile viewport (sidebar collapsed state).
3. Update the right memory file if any of these changed: schema, routes, edge functions, env vars, dependencies.
   - Cross-cutting facts → this `CLAUDE.md`.
   - Module detail → the nested `CLAUDE.md` in that component directory (see Key Documentation). Do **not** grow this file with module-specific detail: every session loads it whole, and it is already over budget. Migration entries go in `docs/migraciones/ledger.md`, never here.
4. If edge functions were modified, say in the PR body that a redeploy is needed. Deploy only under the rule in "Edge Function Deployment" below.
5. **Whoever applies a migration updates its entry in [`docs/migraciones/ledger.md`](docs/migraciones/ledger.md) in this same session, against the live ledger (`supabase_migrations.schema_migrations`), never against the migration file's own header comment.** The header and the ledger drift apart in minutes, not weeks — 120, 133, 137 and 141 all sat marked "ESCRITA, SIN APLICAR" in this file for days after they were actually live, because applying and documenting are two separate steps and only the first has a mechanism. Verify with `SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version DESC LIMIT 20` (read-only connector) before writing "Aplicada" or "sin aplicar" anywhere in this file.

---

## Edge Function Deployment

After modifying any Supabase edge function source in `src/supabase/functions/server/`:

1. **Redeploy only when allowed**: in a maintenance session, or when Santiago writes a line that names the function (rule of 2026-11-14; full protocol in `escociaos-po/CLAUDE.md` §6). Otherwise, flag `requiere_deploy` in the PR and stop. The route below does not change who authorises a deploy.
2. **Sync source**: keep `src/supabase/functions/server/` and `supabase/functions/make-server-1ccce916/` in sync — changes to one must be applied to the other.
3. **Preferred route — a Claude Code cloud VM** (since 2026-12-11). Run the script from a clean checkout of `origin/main`:
   ```bash
   git fetch origin main && git checkout --detach origin/main
   scripts/cloud-vm/deploy-edge.sh make-server-1ccce916 --dry-run   # real Docker bundle, aborts before upload
   scripts/cloud-vm/deploy-edge.sh make-server-1ccce916             # real deploy
   ```
   `make-server-1ccce916` needs the Docker bundle: `--use-api` sends the source and returns 413 (≈6 MB, 3,3 MB of it `telegram/vendor/escoSqlWasm.ts`). The script starts `dockerd`, pulls `edge-runtime` from GHCR and re-tags it (ECR and Docker Hub answer «Data limit exceeded» / 429 from the VM), and puts `scripts/cloud-vm/shim/docker` first on `PATH`: the shim gives the bundler host networking, the VM proxy and its CA, so it can fetch `npm:`/`jsr:`. The VM proxy injects the `api.supabase.com` credential; the script only sets a placeholder `SUPABASE_ACCESS_TOKEN`. It ends by printing version, `verify_jwt` and `ezbr_sha256`. `esco-consultas` goes through the same script with `--use-api` (no Docker); `--dry-run` cannot stop an API upload, so the script refuses that pair. **First run, 2026-12-11:** v312 → **v313** from the VM, eszip 7,6 MB uploaded through the proxy, `verify_jwt = false`, `ezbr_sha256` `2a65cc1c…`, anonymous `/health` 200.
4. **Alternative route — Santiago's Mac**, with Docker running: `npx supabase functions deploy make-server-1ccce916 --project-ref ywhtjwawnkeqlwxbvgup`. Use it when the VM route fails.
5. **Verify, immediately**: `list_edge_functions` shows the new version `ACTIVE`; `make-server-1ccce916` has `verify_jwt = false` and anonymous `GET /health` = 200; `esco-consultas` has `verify_jwt = true` and anonymous `GET /health` = 401. In routine sessions the proxy blocks `*.supabase.co` (403): read `/health` in `function_edge_logs` instead.
6. **Rollback**: deploy the previously deployed commit the same way (`git checkout --detach <commit>`, then the script), and repeat the verification. A 413 or a failed bundle changes nothing in production.
7. **Publish only with the Supabase CLI** (the script calls it; it reads `verify_jwt = false` from `supabase/config.toml`). Never use a connector's bundle/publish path: on 2026-10-07 it set `verify_jwt=true` and broke production for ~16 min (ESCO-148). The drift detector now fails if `verify_jwt` is not `false` or an anonymous `GET /health` is not 200.
8. Forgetting to redeploy is a common source of "it works locally but not in production" issues.

The daily check `.github/workflows/deteccion-deriva-despliegue.yml` compares production `make-server-1ccce916` with `main`. A Management API **401/403** is an invalid or expired repository secret `SUPABASE_ACCESS_TOKEN`. It is not clock drift and it is not hash drift. Sticky `ezbr_sha256` behavior from #272 stays: an unchanged hash with a green clock is a warning, not exit 1. On failure, the job sends Telegram when repository secrets `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` exist. If either is missing, the alert step prints a warning (ESCO-78) and does not fail silently. Rotation steps: [`docs/runbook_detector_deriva.md`](docs/runbook_detector_deriva.md).

---

## Language

- The user communicates in both **Spanish and English**. Respond in the language of the prompt.
- UI text and domain variable names are in **Spanish**.
- Code comments and domain variable names are in **Spanish** (see Code Conventions → Language). Config files and CLAUDE.md are in **English**; migration headers and module contracts may be in Spanish.

### Reply style — Simplified Technical English

Santiago set this preference on 2026-09-01. It applies to **replies in the chat**, not to
the repository.

Write replies to the user in **Simplified Technical English (ASD-STE100)**, and keep them
short. The core rules:

- Active voice. One idea in each sentence. Maximum 20 words in a procedural sentence, 25 in
  a descriptive one, 6 sentences in a paragraph.
- The same word for the same thing, every time — no synonyms, no idioms, no contractions.
- Keep the articles. Maximum 3 words in a noun cluster.
- The answer first, the reasons after it. Do not narrate a plan; report the result.

**This does NOT change anything written to the repository.** Code, code comments, commit
messages, PR bodies, migration headers and the documentation in `docs/` keep their existing
conventions — including the Spanish of the migration headers and of the module contracts.
Technical terms, file paths, function names and error messages are quoted exactly and are
never simplified.

The same preference is saved as a user-level output style at
`~/.claude/output-styles/simplified-technical-english.md`, which survives across projects.
This entry exists so the rule also reaches sessions that do not load that style.

#### Español Técnico Simplificado

When Santiago writes in Spanish, reply in Spanish and apply the same discipline. ASD-STE100
is an English-only standard, so this is its principles carried across — not a translation of
its approved word list. The rules that differ from the English ones, because Spanish makes
them easy to break:

- **Evita el gerundio.** "El sistema valida el actor", nunca "El sistema está validando el
  actor", y nunca el gerundio de consecuencia.
- **Voz activa, y eso incluye la pasiva refleja.** "La migración cierra la política", no "se
  cierra la política".
- **Sin perífrasis verbales** — "proceder a", "llevar a cabo", "dar lugar a" — usa el verbo
  directo.
- Instrucciones en imperativo: "Ejecuta las pruebas."

El resto es igual: voz activa, una idea por frase, máximo 20 palabras (procedimiento) o 25
(descripción), el mismo término para la misma cosa, sin sinónimos ni modismos, y máximo 3
palabras en un grupo nominal.

Las mismas excepciones aplican: esto no cambia nada de lo que se escribe al repositorio.
