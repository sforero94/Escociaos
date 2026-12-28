# Changelog — Escocia OS maintenance operation

What the maintenance operation actually shipped to production, newest first.

**This is a living file, appended once per run.** The `release-changelog` agent runs last
in every sweep and adds one section for that run, on top. It is never rewritten from
scratch and never regenerated — earlier sections are the record and stay as written.
There is no automation for this; the agent appends it by hand as part of the Phase 5
memory commit.

**Scope.** Only what landed: merged PRs and migrations applied to production. Findings
that were filed, discussed, deferred or refuted belong in the run report
(`escociaos-po/reports/<fecha>-<corrida>.md`), not here. A run that shipped nothing says
so plainly — a quiet week is information.

**Why this path.** The `release-changelog` brief asked for a `CHANGELOG.md` "in the PO
folder", which reads as `escociaos-po/CHANGELOG.md`. Constitution §6 limits the memory
commit to `escociaos-po/memory/**` and `escociaos-po/reports/**`, so that file could
never be committed and the changelog lived scattered across five run reports for a month.
Santiago decided on 2026-09-09 (option (b) of three registered): the changelog moves
here, inside an already-permitted path. The constitution was not weakened and no extra PR
per run is needed. **Do not invent a fourth outlet.**

---

## 2026-12-28 — corrida lunes (window 2026-12-21 → 2026-12-28)

### Hato Lechero
- A novilla becomes a vaca when her parto is saved, from Telegram or from the web. Partos
  that come out of a chequeo are not covered. (30e221e, #541; make-server v316)
- Telegram warns when a parto is registered and no servicio on record explains it. It does
  not block the save. (27001b4, #540; make-server v316)
- PAZ #184 is now a vaca after her parto of 2026-12-16. (54f98af, #530; migration 218)
- The false dry-off of CUÑA #43 (2026-10-28) is deleted. (e180954, #531; migration 220)
- Nine rows of the 2026-11-24 chequeo are corrected against the paper planilla, and the
  aborto of BRIGIDA #108 is registered with an approximate date. (060ffc9, #544; migration 223)

### Aguacate · Aplicaciones
- Deleting an aplicación now returns its products to inventory, and the screen shows first
  what goes back. A product with a later stock adjustment is not returned; it is listed for
  a manual check. (b6525ea #538, 262bab6 #543; migration 222)

### Alertas · Telegram
- Two weekly alerts: on Monday, active lotes with more than 14 days without monitoreo; on
  Tuesday, last week's reporte semanal is missing. Nothing to report, no message. Hour and
  recipients are editable in Configuración → Alertas. (22e09cf, #532; migration 219;
  make-server v315)

### Finanzas
- The «gastos pueden estar incompletos» notice in P&G and Flujo de Caja stays for the whole
  month after the close; before, it stopped on day 15. No figure changes. (b3667e9, #539)

### Esco
- Esco SQL is the official engine (Santiago, 2026-12-22). It sees 37 views, states the date
  range and the known gaps of the data it used, and gives the P&G by month or single quarter
  and the cash flow, also in Telegram for Gerencia. (d5b1d7a, #533; migration 221;
  esco-consultas v35)

### Interno
- New `verify` skill (656b338, #535). Product, design and security principles (27181a9, #536).
- The Friday run can open a dead-code cleanup PR; first use removed an unused chart.
  (a8c139a #537, c7dbabc #542)
- Guard-hook tests no longer fail inside a routine. (d0a0c7b, #528)
- CLAUDE.md records esco-consultas v33, v34 and v35. (de2a0bc #529, b2cda7e #534)

### Caution zones
- Migrations applied: 218–221 (2026-12-22), 222 and 223 (2026-12-25), all with file and
  ledger entry on `main`.
- Edge functions: make-server v314 → v315 → **v316** (2026-12-25 19:02:51Z); esco-consultas
  v34 → **v35** (2026-12-22 17:08:12Z). Vercel production = `7340fd0`.

### Requiere despliegue manual
- None. esco-consultas v35 is behind only by #539, with no behaviour change.

---

## 2026-12-21 — corrida lunes (window 2026-12-14 → 2026-12-21)

A quiet week: one product change.

### Hato Lechero
- The cow's ficha (create and edit) now offers raza as a dropdown of the breeds in Configuración → Hato, instead of free text. A raza saved outside the catalog is shown flagged and is never lost. (beaf6ac, #527)
- «Vacía problema» now uses a per-breed empty window (`dias_ventana_vacia_por_raza`, days from parto to next servicio): normanda 90, every other breed and no breed 60. It is editable in Configuración → Hato and replaces the global voluntary-wait value, which stays as fallback. Engine, tablero, the Tablero General hato card, the alert engine (make-server) and Esco's hato answers (esco-consultas) all read it. (beaf6ac, #527)

### Interno
- Drift-state files (make-server and esco-consultas at `beaf6ac`) and PO run reports 12-17, 12-18, 12-19.

### Caution zones
- Migration 217 `hato_raza_catalogo_ventana_vacia` applied 2026-12-14 17:22:11Z (ledger `20261214172211`): normalizes 20 razas to lowercase keys with backup, seeds the new key. File and ledger entry on `main`.
- Hato engine contract changed in both edge trees (`calculos-hato.ts`, `hato-config-desde-tabla.ts`).
- Edge functions: make-server v313 → **v314** (2026-12-14 17:57:35Z, ezbr `01587e30…` = drift-state `beaf6ac`, 26 min after merge). esco-consultas v33 → **v34** (2026-12-15 13:58:38Z, ezbr `3fb5972e…` = drift-state `beaf6ac`): a dependency redeploy, because `src/utils/esco2/hato.ts` and `leche.ts` import the changed hato engines. Its approval is not recorded (ESCO-203, PR #529 open).
- Vercel production = `08f145b` = `main` HEAD (GitHub deployment 8688333246, success); `beaf6ac` itself deployed 38 s after merge.

### Requiere despliegue manual
- None.

## 2026-12-14 — corrida lunes (window 2026-12-07 → 2026-12-14)

### Hato Lechero
- A «se debe secar» (secado_due) alert now closes by itself once a parto, aborto or secado real is registered for the cow after the service; it no longer keeps sending and escalating. First live case: FLACA #5182, retired by the 12-12 tick with motivo `hecho_registrado`. (f04984e, #523; make-server v313)

### Finanzas
- P&G and Flujo de Caja now show «Último gasto registrado: dd/mm (hace N días)» and warn when the month that just closed may still be missing gastos. No figure changes. (d05e73b, #524; screen and Esco via make-server v313)
- The Ganado reconciliation card no longer hides a pending traslado to a second finca after the first leg of the same group is registered. (36d3528, #522)
- Esco's P&G (make-server) now reports an error reading the cattle inventory movements instead of answering with numbers that silently skip them. (eec008a, #508)

### Aguacate · Aplicaciones · Producción
- The database block on deleting closed aplicaciones (migration 205) was reverted by migration 210; edit protection from 201 stays. (15c6494, #507; 210 applied 2026-12-08)
- Producción has one lote-level row per cosecha; La Unión Traviesa 2025 reads 2.357 kg. (d4756b6, #518; migration 215 applied 2026-12-10, backup in `respaldos`)

### Esco
- The separate Esco SQL entry (beta button, menu item, `/esco-sql` route) is gone; the normal Esco panel already runs the SQL engine. (b3c7e2b, #519)
- Esco SQL reads its own final JSON and follows new interpretation and completeness rules, can use subqueries and window functions, sees 9 more views (presupuesto, compras, kárdex, aplicaciones per lote and per day, tareas, ganado inventory, movements and weights), kg per hectare, invoice and pending-gasto columns, and reviews its answer before sending it. Model changed to `openai/gpt-6-sol` low. (302a39e #502, 3b6e855 #510, 3d08c9a #511, faf8756 #514, e1b6c9e #515, 4bfa586 #517, 7075ac0 #520; migrations 211–214 and 216 applied 2026-12-09 → 12-11; esco-consultas v32 2026-12-11 01:55Z, v33 2026-12-12 12:43Z)

### Interno
- Edge functions can now be deployed from a Claude Code cloud VM (`scripts/cloud-vm/deploy-edge.sh`); first use v313. (6481af3, #525)
- The drift detector records `updated_at` and no longer reports a «content» drift when nothing was redeployed. (e481158, #526)
- The PO guard hook denies in unattended project routines through a marker file. (bb4d2e4, #516)
- Prompt and CLAUDE.md audit, ledger entries for 210–216, migration files 205/206 committed. (93522a5 #513, e578637 #509, b731ce5 #512, 5819bd8 #521, 15c6494 #507)
- Drift-state files and PO run reports.

### Caution zones
- Edge functions: make-server v307 → **v313** (2026-12-11 14:40:31Z, ezbr `2a65cc1c…` = drift-state d05e73b; carries #508, #523, #524). esco-consultas v24 → **v33** (2026-12-12 12:43:44Z, ezbr `93f28697…` = drift-state d05e73b). No edge source changed after d05e73b: both functions = `main`.
- **esco-consultas v33 has no human record**: CLAUDE.md stops at v32, PR #526 says «sin deploy», and the 12-12 report does not name it. Only the automatic drift-state commit fa616ad shows it.
- Migrations applied: 210 (12-08), 211 (12-09), 212–215 (12-10), 216 (12-11). Every one has its file on `main`; 205/206 files landed (ESCO-195).
- Hato and Finanzas engine contracts changed (#523 alert lifecycle; #524 notice in both engine trees, parity kept).
- Vercel production = 0719037 = `main` HEAD (GitHub deployment 8507302520, state success).

### Requiere despliegue manual
- None.

## 2026-12-07 — corrida lunes (window 2026-11-30 → 2026-12-07)

### Finanzas
- Reportes has a new «Unidades» tab (Aguacate, Ganado, Hato, Global): cost and income per kilo and per head, a per-figure detail that sums back to the P&G, a glossary, and an inventory-at-cutoff card. Ganado labels changed: «Costo de compra del animal», «Costo de engorde», «Precio promedio por kilo vendido»; «Margen por cabeza vendida» is now operating profit per head. (598e5b6, #503)
- Cattle cost of sales is now FIFO (PEPS) per finca instead of a moving weighted average; deaths and shortfalls enter «Costo de compra del animal». The inventory card shows a monthly reconciliation per finca against the physical count and lets Gerencia record pending movements. (b7fc1e0, #505; migration 208 applied 2026-12-02 with 4 aperturas, 529 heads)
- The missing 2026 santimp purchase from Papá (2026-04-06, 12 novillos, $44.755.200) is now in Finanzas on both sides. (7bdec53, #503; migration 207 applied 2026-12-02)

### Esco
- Esco's P&G answers (web and Telegram) use the same PEPS rules and Ganado labels as the screen. (b7fc1e0; make-server v307, esco-consultas v24)

### Interno
- Ledger entries for migrations 200, 207 and 208 in CLAUDE.md. (6907e09 #500, cfd752a, afcd985)
- Drift-state files and PO run reports.

### Caution zones
- Edge functions: make-server v306 → v307 (2026-12-02 18:38Z, 1 m 54 s after merge) and esco-consultas v23 → v24 (2026-12-03 15:22Z); both ezbr hashes match the drift-state of b7fc1e0.
- Migrations applied this window: 200, 201 (2026-11-30), 205 and 206 (2026-11-30, files NOT on main — PR #507, ESCO-195), 207, 208 (2026-12-02).
- Vercel production = 42ee7d7 = `main` HEAD.

### Requiere despliegue manual
- None now. PR #508 (make-server) and PR #502 (esco-consultas + make-server) need a deploy after merge.

## 2026-11-30 — corrida lunes (window 2026-11-23 → 2026-11-30)

### Hato Lechero
- A chequeo planilla of several pages can now be approved page by page with «Agregar al chequeo existente»; the second page no longer erases the first. (ac01ff2, #493; migration 202 applied 2026-11-26)
- Chequeo by photo: the user can pick a photo already taken, sees one card per cow on the phone, can set fecha/veterinario on the phone, gets the Agregar/Reemplazar warning early and sees why Aprobar is disabled. (74bf95f #496, 3151e59 #499, e5245b4 #498)
- An empty OCR cell no longer erases a value already saved in the chequeo. (16b1077, #497)
- Selling a calf from the mother's Hoja de Vida no longer marks the mother as sold; GALLEGA #148 reactivated. (90b4308, #489; migration 199 applied 2026-11-25)
- Deleting a parto now also deletes the automatic calf record it created. (f701de2, #490) The cleanup of the existing VENUS #151 ghost record (migration 200) is NOT applied.

### Aguacate · Aplicaciones
- A closed aplicación can no longer be edited from the calculadora, so its plan cannot be rewritten after cierre. (4b8e3c6, #491) The database trigger for the same rule (migration 201) is NOT applied.
- Evergreen pro consumption corrected ×100 in two closed fumigations; stock and costs follow. (3920dec, #488; migration 198 applied 2026-11-23)

### Aguacate · Monitoreo
- Scouting priority and Esco show the current state per lote, using each lote's latest reading within 14 days, so lotes visited in an earlier round are no longer hidden. (31e30cb, #492; migration 203 applied 2026-11-27)

### Telegram / Esco
- The Telegram webhook answers 200 on a failing update, so one bad update can no longer block the bot's queue for hours. (3ee4db7, #487; make-server v306)
- When an Esco SQL conversation was deleted, Telegram now tells the user to send /esco_nueva instead of failing silently. (15fa4a3, #495; make-server v306)

### Interno
- Migration 196 documented as applied; two stale comments fixed. (5125385, #486)
- Drift-state files and PO run reports. (b744fab, 23a8503, a189c5b, 39e0d15, 4a4cc4c, 1da977d, 2af261a)

### Caution zones
- Edge functions: make-server v304 → v306 and esco-consultas v21 → v23 on 2026-11-29; v306 ezbr `2209985b…` matches the drift-state of 15fa4a3. Both match `main`.
- Migrations applied this window: 198, 199, 202, 203. On `main` but not applied: 200 (VENUS ghost), 201 (aplicaciones trigger).
- Vercel production = b744fab = `main` HEAD.

---

## 2026-11-23 — corrida lunes (window 2026-11-16 → 2026-11-23)

### Esco
- Esco SQL keeps one shared conversation history for the web chat and for Telegram (last 10 messages), and each answer carries a cost receipt for its turn. (e247b70, #478; esco-consultas v20, make-server v303)
- Esco SQL is now the engine on both channels: Telegram since 2026-11-17 (`ESCO_MOTOR_TELEGRAM=sql`), and the web chat since 2026-11-10 (`VITE_ESCO_MOTOR_WEB=sql`). Rollback: unset the flag. (196cfcc)
- Web chat: the stop button now also stops a SQL turn cleanly. (e247b70, #478)

### Interno
- Release notes for P6, the make-server v303 deploy and the flag dates are in CLAUDE.md. (47ce13f, 0101249, 196cfcc)
- Migration plan to the SQL engine, with the state of each phase. (ed197cb)
- Drift-state files updated to `80c50dc` for both edge functions. (4c6aa04, cd9d4d7)
- The edge functions were redeployed as make-server v304 and esco-consultas v21 on 2026-11-17 with the same bundles (same ezbr hashes as v303/v20).

### Caution zones
- Edge functions: make-server v302 → v304 and esco-consultas v19 → v21. Both match `main`.
- No migrations. The ledger top is still 197.

### Requiere despliegue manual
- None. Open PRs: #487 (ESCO-182 Telegram webhook fix; needs a make-server deploy after merge), #486 (ESCO-181 docs).

## 2026-11-16 — corrida lunes (window 2026-11-09 → 2026-11-16)

### Aguacate · Producción
- The production dashboard separates the harvest year from the date of the movement. Gerencia can filter by date and read one harvest or several at the same time. Principal 2027 is now visible. (edcec8c, #470)
- The dashboard shows **clasificado**, **despachado** and the net change for each lote and harvest, from the new table `produccion_etapas_lote`. (7ea3e7a, #480; migration renumbered to 196 in 2582524, #481)
- The "today" guard in production uses local time again, not UTC. (f9daf5e, #473)

### Esco
- Esco SQL answers are more correct: income includes cattle sales, application costs match the application report, closing dates no longer move back one day, and climate days without data say "sin dato". (5839ff6, #472, migrations 193 and 195)
- Esco SQL reads the herd's reproductive state the same way as the Hato screen, and reads milk weighings, fortnight litres and the latest monitoring round correctly. (#472, migration 195)
- Esco SQL answers the P&G with the official accounting engine, so its numbers agree with `/finanzas/reportes`. (af0bc63, #484, esco-consultas v19)
- The answer contract can show tables, charts and KPI cards built from the query rows. (3ab06fa, #474)
- Web chat: the SQL engine can stream its progress and keep a snapshot of each turn. Off until `VITE_ESCO_MOTOR_WEB=sql` is set. (74539c6, #475)
- Telegram: a SQL adapter that sends HTML, CSV and PNG answers is deployed, but Telegram still uses the legacy engine (`ESCO_MOTOR_TELEGRAM` not set). (4175218, #477)
- Telegram Esco SQL keeps only complete question → answer pairs in its history; `/esco_nueva` starts a new conversation. (4df1b65, #479)

### Reportes
- When the weekly report cannot make its AI analysis, it now fails visibly instead of archiving a placeholder. (438d607, #482, make-server v302)

### Ganado
- Every new cattle movement records its author; the 62 older movements are attributed to Santiago. (ac3bec2, #483, migration 197)

### Caution zones
- Migrations 193/194/195 applied 11-09; 194 closes app access to `esco_sql_lectura(text)` (ESCO-175 closed Obsoleto).
- Migration 196 `produccion_etapas_lote`: live since 2026-11-10 with no ledger row and no CLAUDE.md entry → ESCO-181 (VIERNES, docs).
- Migration 197 applied 11-14 and documented (#485).
- Edge functions: make-server v297 → v302, esco-consultas v12 → v19.

### Requiere despliegue manual
- None. Both edge functions match `main`. Open PRs: #478 (6 d), #471 (7 d, docs), #324 (draft, 37 d).

## 2026-11-09 — corrida lunes
### Aguacate · Aplicaciones
- Closing an application now stops before saving and lists every product that is short of stock, instead of failing inside the close (96ebc44d, #448).
- The calculadora lets each plan line carry alternative products with their own dosis, and keeps them when a saved application is reopened (242fbdb1, #455; table from migration 189, 7a2271de, #399).
- Movimientos diarios offer the principal product and its alternatives in alphabetical order, with coverage warnings (2753b357, #457).
### Aguacate · Monitoreo
- A Telegram monitoring reading dated inside a closed ronda's window now joins that ronda instead of opening a new one (5ab09bd1, #460).
- Data fix: the Salto de Tequendama S1 capture moved into Ronda 33, and the old Ronda 35 is now «Ronda 34» (migration 191, 082e8b96, #453).
### Aguacate · Producción
- The production dashboard builds its year and cosecha filters from the data and can analyse one or several cosechas (1f94f342, #465); the lot detail uses the standard table (29e0113b, #466).
### Inventario
- Importing products from CSV no longer sets a starting stock without an inventory movement (34885fdd, #459).
### Hato Lechero
- Telegram /pesaje explains pending operations before it replays them (7d95a3ec, #395).
### Esco
- Gerencia has Esco SQL (beta): the /esco-sql page and a second floating button next to classic Esco (a8d881ed #467, 1b2b7df7 #468), backed by migration 192 and esco-consultas v12 (09a622ad, #464). First measurement: 80,1 % correct over 122 questions (16c71574, #469).
- Esco 2.0 (esco-consultas v3→v11, Gerencia only) learned labor by day and type, application quantities, costs and shortages, monitoring by ronda, soil CE, climate history, herd records and fortnight milk litres (#407–#447).
- Classic Esco answers named application status from fresh records and keeps the user's scope (#392–#406).
### Seguridad
- Migration 190: a deactivated or profile-less session can no longer read lotes or registros_trabajo (d6ff7575 #410, applied 2026-11-04).
### Interno
- 16 dead UI components and 9 dependencies only they used were removed (b3774fba, #461).
- The CLAUDE.md migration ledger gained entries 186–192 (4bd95f32 #462, dfe381f4 #454); Esco 2.0 deploy records and evaluation evidence (#414–#449).
### Requiere despliegue manual
- Nothing pending. make-server-1ccce916 v297 (2026-11-08 18:07Z) carries #459/#460; esco-consultas v12 matches main.

## 2026-11-02 — corrida lunes

**25 PRs merged** (2026-10-26 → 2026-11-02) and **four migrations applied** (185 ledger
`20261028014545`, 186 `20261028193716`, 187 `20261029183837`, 188 `20261030023201`). The
frontend is on `48a925c` (Vercel READY/PROMOTED, verified by content). The edge function
`make-server-1ccce916` is v288 (2026-11-01T17:26:53Z = drift state of `d88f6db`). Only #391
(Esco wording, `esco-consultas.ts`) waits for its release workflow (draft PR #392).

### Inventario
- A new product always starts at stock 0; the first purchase no longer doubles the stock (ESCO-164, #343). The CSV product import still has the old behaviour (ESCO-167).
- Purchases, inventory movements and purchase deletes save in one transaction, with a retry that cannot duplicate (#353, migration 185).

### Hato Lechero
- A "Sí" reply to a Telegram alert records who answered, closes an escalated alert, dates the drying in Bogotá time and confirms. Each reply step is kept 90 days (#356, migration 186).

### Aplicaciones
- An application cannot be saved with a start date after its end date, planned or real. Existing rows unchanged (#371, migration 188).

### Finanzas
- A batch of expenses saves with a retry that cannot create duplicates (#360, #362, migration 187).

### Reportes
- The weekly report PDF is again a readable 16:9 deck (#347); Monitoreo is one slide per page (#348). The planned-application queries no longer return 400 (ESCO-159, #336, verified on the week-43 report).

### Clima
- Today's live rain groups readings by the Bogotá day, not the browser's day (#349).

### Esco
- Answers about applications use fresh, permitted facts, keep month and year, and separate recorded consumption from planned quantity (#376–#389). Empty or malformed final answers are rejected (#367, #376). Milk answers keep animal identity and source evidence (#377). Each backend change shipped through its own approved release (v282 → v288).

### Interno
- Offline Esco faithfulness evaluation (#357–#366); one-time pinned release tooling (#368–#370, #372, #374, #379–#390); security review S1–S5 closed (#354, #373); PO operation updates (#344, #345, #350–#352, #365, #375); Telegram chat-id guard (#342); docs refreshes (#340, #341).

### Requiere despliegue manual
- #391 (`esco-consultas.ts`, both trees): not on the edge yet; goes through the approved Esco release (draft PR #392). Until then the drift detector reports a difference.

## 2026-10-26 — corrida lunes

**Three PRs merged** (#336, #337 and #339, all on 2026-10-23 within 27 seconds) and **one
migration applied** (184, ledger `20261023195321`). Everything is live. The frontend is on
`6f43bae` (Vercel READY/PROMOTED, includes all three PRs). The edge function
`make-server-1ccce916` is v277 (2026-10-23T19:47:46Z, hash = drift state of `56ac927`),
deployed before migration 184 as its order requires. Nothing waits for a deploy.

### Finanzas
- Every aguacate sale now asks which harvest it belongs to (Principal or Traviesa and the year), in the income form, the batch table, the bulk CSV load and Telegram `/ingreso`. The harvest is no longer guessed from the sale date, because the sale windows changed in 2026 (ESCO-160, #339).
- The database rejects an aguacate sale without a harvest tag, or with a tag that is not `Principal AAAA` / `Traviesa AAAA`. The 95 earlier sales keep their tags (#339, migration 184).
- The P&G per-harvest view now offers next year, so Principal 2027, already on sale, can be read (#339).

### Reportes
- The weekly report now gets the biological targets of the planned applications, and the report wizard shows the real number of mixes, not "0 mezclas". Before, both queries failed in silence (ESCO-159, #336). The first weekly report that uses this is S43.

### Interno
- BUG_REPORT.md refreshed against production (#337). CLAUDE.md marks migration 184 as applied.

### Requiere despliegue manual
- None.

## 2026-10-22 — corrida jueves

**Two PRs merged** (#338 and #333, both on 2026-10-19) and **two migrations applied**
(183, ledger `20261019131820`; 182, ledger `20261019152017`). Everything is live. The
frontend is on `95f9076` (Vercel READY/PROMOTED); no frontend code changed. The edge
function `make-server-1ccce916` is v276 (2026-10-19T13:21:21Z), a redeploy of the unchanged
tree (hash `a8eda6f8…` = drift state of `0e49aaa`). Nothing waits for a deploy.

### Aguacate · Producción
- The cost-per-kilo table uses the real eradication dates: Pedregal 2026-02-12, La Unión 2026-04-08, Irlanda 2026-06-25, Acueducto 2026-07-17. Santa Rosa stays active (ESCO-139, #333, migration 182).
- Irlanda and Acueducto are now inactive, so they no longer appear in lote selectors that show active lotes only (#333).

### Clima
- A dry day no longer inherits yesterday's drizzle at midnight. Since 2026-10-19 every day closes `ok` with counter = event sum (0,00 / 5,08 / 17,78 mm), and `reconstruido` stopped appearing (ESCO-155, #338, migration 183).

### Requiere despliegue manual
- None.

## 2026-10-19 — corrida lunes

**Five PRs merged** (#329–#332 on 2026-10-17, #335 on 2026-10-16) and **one migration
applied** (181, ledger `20261018225955`). Everything is live. The frontend is on `2947270`
(Vercel `dpl_DtQPa2P72Ytn6bNKvvWzYuVp4jRW`, READY/PROMOTED, includes all five PRs). The edge
function `make-server-1ccce916` is v275 (2026-10-18T23:01:23Z), 26 h 35 min after #330
merged. Migration 181 went in 1 min 28 s before that deploy; the edge code does not
depend on it. Nothing waits for a deploy.

### Hato Lechero
- Producción and Cargas are now two pages. `/hato-lechero/produccion` only shows figures: one period selector (last 3 months or year to date), each figure against the same span a year or 3 months back, sales (real data, Gerencia only) kept apart from weighed milk (approximate), and a cow comparison with gaps, never zeros (#335).
- The new page `/hato-lechero/cargas` (new sidebar item, phone first) lists what is missing now: milk sale per fortnight, weighing days of the month, animal sales, and an upload history with a link to each photo (#335).
- Martha can now continue a milk-sale upload she left half done. The fortnight dialog keeps a draft, the cow count is optional, and a fortnight saved without it shows "Falta # de vacas" on its card (#335).
- Removed from Producción: the 2-week projection, the productivity tracker, the cow ranking, the sales KPIs and the Registrar tab (#335).

### Aguacate · Aplicaciones
- The shopping list of an application no longer shows infinite units and cost for a product with a "0" presentation, and reads "1,5 L" as 1.5, not 1 (ESCO-151, #329).

### Aguacate · Producción
- The cost/kg overhead split now weighs each lote by trees × days active in the year, and reads inactive lotes too (ESCO-139, #331). **No figure changes yet**: every `lotes.fecha_erradicacion` is NULL, so lotes 8/9/10 still count the full year. The change shows when Santiago's eradication dates load (migration 182, PR #333, open).

### Esco
- Esco web chat now rejects a `conversation_id` that belongs to another user, so a user cannot continue or load someone else's conversation (ESCO-153, #330, edge v275).

### Interno
- Migration 181 adds `lotes.fecha_erradicacion` (nullable, additive, 0 rows changed) (ESCO-139, #332). Caution zone: migration. **`CLAUDE.md` has no ledger entry for 181 yet**, and the file header still says "ESCRITA, SIN APLICAR".
- CLAUDE.md sidebar line and `src/components/hato/CLAUDE.md` updated for Producción v2 + Cargas (#335). Caution zone: Hato module contract.
- Drift-detector state updated (`2947270`, bot commit).

### Requiere despliegue manual
- None.

## 2026-10-15 — corrida jueves

A short window: **four PRs merged** (#325–#328), all on 2026-10-12, and **two migrations
applied** (179, 180). Everything is live. The frontend is on `ca28ef1` (Vercel READY; no
frontend source changed). The edge function `make-server-1ccce916` is v274
(2026-10-12T15:41:28Z, hash = drift-state of `d631168`). Migration 180 went in 20 s before
the edge deploy, in the required order. Nothing waits for a deploy.

### Clima
- Santiago now gets a Telegram message when the weather station sends no readings for 3 hours, one message per outage (ESCO-152, migration 180, #327). It has not fired yet: the station has had no outage since the deploy.

### Finanzas
- A dormant database function that could create a pending gasto for every compra is gone. Nothing called it, so no screen changes (ESCO-138, migration 179, #326).

### Interno
- `BUG_REPORT.md` figures refreshed against production (ESCO-154, #325).
- CLAUDE.md marks migrations 179 and 180 as applied (#328).
- Drift-detector state updated to `d631168` (`ca28ef1`, bot commit).

### Requiere despliegue manual
- None.

## 2026-10-12 — corrida lunes

A cleanup week. **Seven PRs merged** (#316, #318–#323), all on 2026-10-08 and 2026-10-10,
and **no migrations** (the ledger stays at 178). Everything is live: the frontend is on
`a852d3e` (Vercel READY), and the edge function `make-server-1ccce916` is v273
(2026-10-10T15:25:46Z, hash = drift-state of `da5f5a6`). The two Esco fixes went live
about 1 h 36 min after merge. Nothing waits for a deploy.

### Aguacate · Inventario
- From the inventory list, a user can now export current stock to Excel or PDF, filtered by group or category, ready to share (#318).

### Esco
- Esco answers climate questions again: `get_climate_data` stopped failing on every call (ESCO-149, #316).
- When asked about treatments in a date range, Esco now includes finished and cancelled treatments, not only active ones (ESCO-146, #320).

### Interno
- The daily drift check now fails if the edge function is published with `verify_jwt=true` or if anonymous `GET /health` is not 200. That is the failure behind the 16-minute outage of 2026-10-07 (ESCO-148, #322).
- 23 characterization tests pin the current behaviour of `calculosAplicaciones.ts` (dosis and shopping list, GlobalGAP) without changing it (ESCO-145, #321).
- `src/types/database.ts` regenerated from the live schema; hato alert hooks lost their `as any` casts. About 70 casts remain (ESCO-143 partial, #323).
- CLAUDE.md marks migrations 175 and 176 as applied (ESCO-147, #319).

### Requiere despliegue manual
- None.

## 2026-10-08 — corrida jueves

A busy window: **15 PRs merged** (#299–#315 except #311, which landed through #314) and
**7 migrations applied** (172–178). Everything is live: the frontend is on `bd565c5`, the
edge function `make-server-1ccce916` is v272 with the hash of `abadada` (drift 0), and
every migration is in the ledger with its post-state checked against live rows.

### Hato Lechero
- Gerencia (Martha, Santiago) now receives the "parto próximo" and "servicio sin confirmación" alerts by Telegram; field accounts do not (172, #299).
- COMETA #124 no longer shows a pregnancy derived from the wrong service; its current service is 2026-08-12 (173, #299).
- The calves of ENIGMA and PACIENCIA have fichas #216 and #217, linked to their partos (174, #299).
- Daily hato alerts now arrive at 07:30 Bogotá instead of 05:45, and Gerencia can change the send hour from Configuración → Alertas (175, 08830c3).
- Four Telegram services with day and month swapped now carry their real dates (MAGNIFICA 03-09, FUERZA 04-09, FLACA 05-09, ESMERALDA 04-09) (176, #304, ESCO-140).
- A chequeo upload with the same date as an existing one asks for confirmation before replacing it (#305).
- The chequeo reader recognizes the printed calf sex and does not invent birth events (#306).
- Telegram asks to confirm pending treatment steps before it records a new treatment (177, #307).
- A pesaje upload whose rows another upload overwrote can no longer be discarded (#302).
- PACHA is chapeta #202 again; the spurious MOROCHA ficha is gone (178, #313).

### Esco
- 22 new evidence tools: partos and events by period, genealogy, treatments, chequeos, operational reconciliations; Esco refuses to deny a fact when a query fails (#311/#314).
- **Regression found this run:** the same change broke `get_climate_data` (ESCO-149, fix in PR #316, needs an edge redeploy).

### Interno
- Docs: ledger 171–178, the 2026-10-07 deploy record, the 11-Aug discard audit, the #263 labor revalidation, contract reconciliation (#300, #303, #308, #309, #310, #315).
- The permission-hook bytecode is no longer tracked (#301).

### Requiere despliegue manual
- After PR #316 merges: `npx supabase functions deploy make-server-1ccce916` (CLI, not the connector — ESCO-148).

## 2026-10-05 — corrida lunes

A quiet week. **One PR merged since the last entry** (#298, 2026-10-01 23:07 UTC), **one
migration applied** (171, 35 seconds after the merge), **no edge-function deploy needed**
(#298 touched no edge file; `make-server-1ccce916` v266 still matches `f33a943`, drift 0).
Vercel production is at `22b2265` = `main`, and the served `ProduccionView-*.js` chunk
carries the new strings. Nothing merged after 2026-10-02. Four PRs are open at the close,
all with green CI; none is merged, so none of their changes is in production.

### Hato Lechero
- **Gerencia can now open any week of the milk-weighing tracker and correct it.** A click
  on a weekly bar opens that week read-only, with morning and afternoon side by side and
  the planilla photo; "Editar" unlocks every cell for one save, and "Borrar" names the
  milking it removes. (PR #298)
- **Gerencia can discard a whole planilla upload from Producción → "Subidas del mes".**
  Discard deletes the photo, the litres that upload created and the upload record. (PR #298,
  migration 171)
- **Known hole, fix pending in PR #302 (ESCO-141):** an upload whose rows a later upload
  overwrote can today be discarded and delete the wrong litres (34 rows of the 09-19 upload
  carry the 10-01 values). Nobody has pressed Discard yet; until #302 merges, do not discard
  September uploads.

### Interno
- Nothing merged. Open and green: #300 (docs — migration 171 ledger entry; 147/171 marked
  applied in the module contracts), #301 (stop tracking the hook `.pyc`), #302 (above).

### Requiere despliegue manual
- Nothing for what shipped. **PR #299** (ESCO-134/135/136) changes five edge files: when it
  merges, the order is deploy `make-server-1ccce916` → apply 172 → 173 and 174.

## 2026-10-01 — corrida jueves

**Nothing shipped.** No PR merged and no migration applied since 2026-09-28. The only
commit on `main` is the PO memory commit `7eb15b7`. The ledger still ends at 170. Edge
function v266 (`ezbr_sha256` = drift state of `f33a943`) and Vercel production
(`7eb15b7`, READY/PROMOTED) both match `main`. 0 PRs open.

## 2026-09-28 — corrida lunes

A small, clean week. **Three PRs merged** (#292, #294, #296), **four migrations applied**
(167, 168, 169, 170), **one edge-function deploy** (v266, bundle hash matching `f33a943`,
the last commit that touched either edge tree) and **zero open PRs** at the close.
Frontend is at `ad8d7ce` (PR #296), READY and promoted. Four other PRs of the window
(#289, #290, #291, #295) were closed unmerged because later ones absorbed them. For the
first time, every merge this week passed a CI gate before landing.

### Clima
- **Gerencia can now repair the last seven days of weather with one click.** A new
  "Actualizar" button in the Clima view picks only the incomplete days of the last seven,
  asks Ecowitt again one day at a time, never leaves a day worse than it was, and re-reads
  each day to confirm it improved. Only Gerencia sees it; the server enforces the same rule.
  (PR #292, ESCO-127)
- **The three weather repair paths can no longer overwrite each other.** The button, the
  manual backfill and the daily 06:00 retry take a shared lock before they touch a day; if
  the lock cannot be checked, the endpoint refuses to run. Verified live: this morning's
  06:00 retry took the lock and released it. (PR #292, migration 169, ESCO-133)

### Hato Lechero
- **COPITA #166 now shows her real calving date** (2026-11-13), so "parto próximo" fires on
  time; the raw cell that held COMETA's handwritten date is cleared so a re-upload cannot
  bring the false service back. (PR #292, migration 167, ESCO-128)
- **A milk-liquidation photo no longer looks like an alarm**: for liquidación, "pending" is
  the normal final state and renders neutral. (PR #292)

### Aplicaciones · Inventario
- **Drench Septiembre can now be closed.** By Santiago's decision a +0,6 kg Adjustment of
  Nutrifeed menor was recorded (author, reason, "not a physical count"), and closing now
  rounds each product total to 4 decimals. **The application is still "En ejecución"**:
  someone must press Close. (PR #292, migration 168, ESCO-129)

### Interno
- **CI runs lint, typecheck and tests on every PR and every push to `main`** (not required
  yet; it already stopped two broken commits of #296). (PR #292, ESCO-132)
- **The deploy-drift check reports an expired token as an expired token**, not as drift, and
  alerts by Telegram when the bot secrets exist. (PR #294)
- **Maintenance runs can test hypotheses on production with no side effect** via `po_sonda`
  (always rolls back, service role only). Unattended runs deny anything that would prompt;
  no Routine writes to the database (option A). (PR #296, migration 170)
- The Supabase permission hook decides by tool name; the log lane is `query_logs` only.
  (PR #292, ESCO-130, ESCO-131)

### Requiere despliegue manual
- Nothing. `make-server-1ccce916` v266 matches `f33a943`; `POST /clima/actualizar` answers
  401 to an anonymous call.

### Known holes in this record
- `.claude/hooks/__pycache__/supabase-guard.cpython-311.pyc` was committed with #296 and no
  `.gitignore` rule excludes it. Harmless, but it should not be in the repository.
- Migration 170's file header still says "ESCRITA, SIN APLICAR"; the ledger
  (`20260927085358`) and root `CLAUDE.md` say applied. Read the ledger, not the header.

## 2026-09-24 — corrida jueves

The busiest release window on record, and a clean one. **13 PRs merged** (#270, #272,
#275, #277–#288), **nine migrations applied** (150, 159, 160, 161, 162, 163, 164, 165,
166), **one edge-function deploy** (v265, 2026-09-23 09:26 UTC — **7 minutes 2 seconds**
after the commit that needed it) and **zero open PRs** at the close. Frontend and edge
function are both at `main` (`db0897e`), verified by content against the served bundle.
The three-day sunshine-and-rain backfill that ran unattended across this window finished
**today at 10:43 UTC**, all 28 legs done, and unscheduled its own cron.

### Clima
- **Sunshine hours are real data again, for 92 days instead of one.** The daily summary
  now measures coverage by the **largest gap in time** rather than by counting readings,
  so a day sampled every 30 minutes is no longer mistaken for a truncated day, and a day
  that stopped recording at 15:50 is no longer sealed as complete. 2026-08-27 — 288
  readings but 8 h 10 min unmeasured — is the case no reading-count threshold could ever
  find. (PR #279, migration 159)
- **A temporary robot re-asked Ecowitt for 95 missing days, one leg at a time.** It ran
  every 10 minutes from 2026-09-23 12:53 UTC to 2026-09-24 10:43 UTC, in series, never in
  parallel, with a control day first and a stop-on-harm guard after every leg. It removed
  itself when it finished. **Frozen rain counters are now at zero** across the Ecowitt
  series; 173 days read `ok`, 13 stay `cobertura_parcial` and every one of those 13 is
  explained (four March–April days sampled hourly, the August blackout, and the days the
  station genuinely cut out). (PRs #286 #287, migrations 164, 165, 166)
- **Two false alarms and one real one, all handled without losing data.** The robot
  stopped twice on days that only looked worse (2026-06-30 lost 4 readings with coverage
  intact; 2026-07-05 dropped 1,78 mm that was a duplicate of 07-04) — migration 165 taught
  it to tell those apart. Then 2026-07-09 came back from Ecowitt's history with **less**
  data than the live feed had captured, so migration 166 restored it from the snapshot and
  carried on. Six days in total were restored rather than overwritten. The lesson is worth
  keeping: **the history API is not always better than what was recorded live.**

### Hato Lechero
- **A failed milk-liquidation photo no longer dead-ends.** When the reader cannot make
  sense of the photos, the screen now offers the two real exits in place — discard these
  photos and pick others, or type the month in by hand — instead of forcing the user to
  close the dialog and start over. The photos already sent stay saved as backup, and
  typing by hand opens a blank sheet: nothing is pre-filled. This was measured, not
  guessed: two failures 24 seconds apart, no third attempt, and that month's weighing was
  never captured. (PR #283)
- **The milk-liquidation photo route is now instrumented like the other two.** Every
  attempt leaves a row, so "the reader failed", "nobody approved it", "the server broke"
  and "it saved, in another month" stop looking identical from outside. Note for whoever
  builds the card: for liquidación, `pendiente` is the healthy final state, not an alert.
  (PR #280, migration 160)
- **COPITA and COMETA now read as the vet's sheet says.** Four events were removed: a
  service the photo reader picked up from the row above (Martha's handwritten `12/08/26`
  belonged to COMETA, not COPITA), a duplicate February service, and two dry-off events
  that were not real. COPITA keeps two 2026 events; COMETA keeps its August service.
  (PR #285, migration 163)

### Telegram
- **The `/gasto` command is gone, key and all.** The flow wrote to the finance tables with
  the service role, which bypasses the only permission check those 13 tables have. The
  expense half was contained — everything it wrote landed as `Pendiente` and the reports
  only count `Confirmado` — but the cattle half wrote straight into the ledger that drives
  the moving-average cost of every animal ever sold, across all years. No live row is
  attributable to it. `/ingreso` is untouched. The key is also out of the Configuración →
  Telegram screen, so it cannot be granted again by accident. (PR #282, migration 162)

### Seguridad
- **A deactivated account is now shut out everywhere, not almost everywhere.** 45 policies
  across the database read the user table inline instead of going through the helper that
  filters `activo`, so a disabled account kept its access through them. All 45 now go
  through the helper. Nobody lost a capability today — the register is 10 active users,
  none disabled — and no row changed. Verified after the fact: the sweep for
  write-anything policies now returns **zero**. Storage buckets are still open and cannot
  be closed from the migration lane. (PR #281, migration 161)

### Inventario
- **The 15-15-15 test stock is off the books.** Santiago confirmed those 150 kg were a
  trial during the August round and never physically existed. The purchase entry is
  voided rather than deleted, so the round that recorded it stays intact. The Inventory
  dashboard's Entradas total drops $654.000; P&G and cash flow are unchanged.
  (PR #284, migration 150 — a record file, applied 2026-09-21 before its file existed)

### Interno
- Supabase writes for the maintenance operation moved to Composio, and the dispatch
  template now carries the do-not-refile set. (PR #278)
- Supabase reads and recoverable writes no longer stop for a permission prompt; DELETE,
  DROP, TRUNCATE and `cron.unschedule` still ask, with a push to the phone. (PR #288)
- Migration 158 and the `/evento → Tratamiento` deploy were marked applied in the root
  `CLAUDE.md`. (PRs #270, #277)

### Requiere despliegue manual
- Nothing. `make-server-1ccce916` is at **v265**, bundle hash
  `86d6f5cbff2e3035709b704106f701ceb6c5dd9d25ade013a69dfe091f58fe49`, matching the repo's
  own drift-state file at commit `ba2aeb6` — the last commit that touched either edge
  tree. The two trees are 74 files each with no difference beyond a trailing newline, and
  `telegram/conversations/gasto.ts` is gone from both.

### Known holes in this record
- Migrations **159, 160, 161 and 162** reached production on 2026-09-21 at 15:26–15:35 UTC
  and their files and `CLAUDE.md` entries only landed on 2026-09-23 — applied-but-unmerged
  for **1 day 18 hours**. Well inside the 7-day threshold, and closed now, but it is the
  seventh time the "mark it applied in the same session" step has slipped.
- No row with `tipo = 'liquidacion'` exists in `hato_capturas_foto` yet, so PR #280's
  producer is deployed but has not been exercised. Expected — liquidación is fortnightly.

---

## 2026-09-21 — corrida lunes

A clean release week. 15 PRs merged (#248–#274), nine migrations applied (147, 151, 152,
153, 154, 155, 156, 157, 158) and four edge-function deploys, ending at **v264 on
2026-09-19 at 15:43 UTC — 66 seconds after the commit that needed it**. The deployed
bundle hash matches the repo state file, the two edge trees are byte-identical across 74
files, and nothing is waiting on a manual deploy. This section also covers the 2026-09-17
Thursday and 2026-09-18 Friday runs, whose sections were never written.

### Tablero General
- **"Novedades" replaces "Acciones recomendadas".** The daily LLM engine is retired: its
  cron no longer runs, its `/acciones/tick` route is gone, and its four tables are kept
  untouched as historical evidence. Its code was archived rather than deleted, in
  `archive/acciones-recomendadas/`. The new feed is live and in use — 23 interactions by
  two accounts between 2026-09-17 16:32 UTC and 2026-09-20 05:00 UTC. (issue #266, PR
  #267, migrations 155 and 156)

### Clima
- The figure the screen called "horas-sol" was daily energy in kWh/m², not time. Sunshine
  is now measured as hours with radiation at or above 120 W/m² and shown separately; the
  energy figure keeps its own, correct label. (PR #250, migration 151)
- A day with too few readings no longer reports a fabricated `0.00` hours of sun — it
  reports no data. 2026-09-16 (11 readings) and 2026-09-17 (189) are now blank, while
  09-18, 09-19 and 09-20 carry 9.42, 8.58 and 9.25 hours on full coverage. (PR #269,
  migration 158, ledger `20260917204545`)

### Hato Lechero
- Fernando is the only Telegram recipient of the secado and tratamiento alerts. The tick
  had been sending them to Gerencia as well, with 48-hour escalation on top. (PR #251,
  migration 152)
- Uploading a chequeo no longer creates a second copy of a service already registered by
  Telegram on the same day. The date boundary excluded exactly the day of the visit.
  (PR #259)
- The 2026-09-08 vet check was corrected against the paper planilla: real service dates
  for seven cows, the right bull for two more, four duplicate treatments removed, one
  treatment that was never captured added, and **#177 (MOTONETA) and #178 (COMINA)
  reactivated** — both were written off in the August inventory cleanup but are alive and
  were served in September. (migrations 153 and 154)
- A row the planilla could not anchor to a cow is now promoted for review instead of being
  dropped, and the printed planilla always carries ten spare rows. (PR #260)
- A QA test chequeo dated 2020-01-15 was removed from production. (migration 157)

### Telegram
- Every write path — jornal, gasto, ingreso, monitoreo, pesaje, evento, ronda — resolves
  who is writing from `telegram_usuarios`. `/pesaje` had been treating Fernando as an
  unlinked user, which is why milk weighing had stalled. (PR #274)
- A gasto captured by Telegram after 19:00 Bogotá no longer saves with tomorrow's date.
  (PR #267)

### Finanzas
- Saving a gasto or ingreso dated more than a day ahead asks for confirmation in the batch
  grids as well as the dialogs. A date like 14/12/26, which has only one reading, no longer
  triggers the ambiguity question. (PR #264)

### Inventario
- Resolving a count difference with a supporting document now asks David for the physical
  count, separately from the movement quantity. The two are different numbers, and the
  voice interpreter's figure used to survive all the way into the closing report — that is
  what made the "three bags of 15-15-15" correction necessary. (migration 147, ledger
  `20260916154436`)

### Interno
- `informes-visita-proponer` was retired as a separate edge function; the browser now calls
  its twin on `make-server-1ccce916`. One function is deployed where there were two.
  (PR #264)
- The hato alert tick and the 5-minute clima sync retry PostgREST 504s instead of dying
  mid-run. (PR #265)
- The maintenance operation's Supabase reads and Notion access moved to Composio, leaving
  `Supabase_Escritura` as the sole write exception. (PR #248)

### Requiere despliegue manual
- Nothing. `make-server-1ccce916` is at v264 and its published hash (`7139fbad…`) matches
  the last commit that touched the deployed tree.

### Known holes in this record
- Migrations **155** and **156** are live in production with **no row** in
  `supabase_migrations.schema_migrations` — applied outside `apply_migration`, the same
  path as 035–039, 041, 046 and 093. Verified against the live catalog instead:
  `novedades_uso` and `fn_novedades_autores` exist, and the `acciones-recomendadas-tick`
  cron is gone.
- Migration **147** was applied by hand. Its file still cannot run: the post-condition
  looks for `'Ajuste'` in single quotes while the body writes `"Ajuste"` in double quotes
  (ESCO-112). Do not re-run the file.
- `main` shipped **red** on 2026-09-19 (`a5e5987`) and deployed 66 seconds later. Two days
  of red typecheck and one failing test followed. Fixed in PR #275, opened by this run.

## 2026-09-14 — corrida lunes

18 PRs merged (#229–#246) and migrations 142, 146, 148 and 149 applied in the 2,3 days
since the Friday drain. The edge function was redeployed on 2026-09-14 at 02:13 UTC — the
first deploy in this window — and the frontend is at `main`. One migration (147) is merged
and still waiting.

### Hato Lechero
- Every photo-capture attempt (pesaje and chequeo) now leaves a record of how it ended.
  Nine uploads since 2026-08-11 had produced no rows and no explanation; "the OCR failed",
  "nobody approved it" and "the server broke" used to look identical from outside.
  (migration 146, ledger `20260913221334`, PR #236)
- An alert that has been superseded is now retired instead of sitting in the queue, and the
  coverage report says which of the two reasons kept an animal out of a rule. (PR #234)
- The ambiguous-date dialog marks the most likely reading instead of offering two equal
  options. (PR #242)
- Alert defaults are on the record: Fernando receives only `secado_due` and
  `tratamiento_paso`; the three management alerts stay web-only until Gerencia turns them
  on. The screen used to show a matrix the engine did not honour. (migration 142, ledger
  `20260912195023`)
- The alert history and "who receives what" tabs use the shared table component. (PR #230)

### Labores
- A person can no longer be registered with more than one full jornal on the same day,
  however the day is split across lotes and tareas. Both the browser and the database block
  it. The historical cases are left as they are — correcting them is a separate, case-by-case
  decision. (migration 149, ledger `20260913224221`, PR #246)
- `valor_jornal_empleado` now stores the rate of one jornal, not the raw monthly salary.
  2.619 of 2.694 historical rows were repaired, derived from each row's own
  `costo_jornal / fraccion_jornal` — never from today's salary, which has already changed.
  (migration 148, ledger `20260913223447`, PRs #229, #244)

### Finanzas
- Saving a gasto dated more than a day in the future now asks for confirmation. It never
  blocks — a scheduled payment is legitimate — but a typo no longer makes the record vanish
  from the historial for five days. (PR #239)

### Ganado
- Editing a cattle transaction re-derives its `gan_movimientos` instead of leaving the old
  ones behind. (PR #237)

### Clima
- The daily backfill deletes at source before reinserting, so a re-run cannot leave two
  readings for the same instant. (PR #245)

### Aguacate · Informes de visita
- The third, separately-deployed copy of the anti-invention rules is now guarded by a parity
  test. It had none. (PR #243)

### Interno
- Deploy-drift detection got a second signal: it compares the published bundle's own content
  hash against the previous run, covers both edge functions in a matrix, and notifies by
  Telegram when it fails. Clock-only checking had reported green over two real regressions.
  (PR #232)
- The migration ledger in the root `CLAUDE.md` was corrected for 120, 123, 131, 132, 133,
  137, 139, 141 and 142 — several said "written, not applied" while live. (PR #231)
- This changelog now exists at `escociaos-po/reports/CHANGELOG.md`, bootstrapped from the
  run reports. (PR #233)

### Requiere despliegue manual
- Nothing. `make-server-1ccce916` is at v253 (2026-09-14T02:13:55Z), later than every commit
  in the window; `informes-visita-proponer` is at v3 and unchanged.

### Pendiente de aplicar
- **Migration 147** (`fn_ronda_resolver_con_captura_cantidad_confirmada`) is merged with no
  ledger row. Its edge half shipped with v253, so Telegram already asks David for the
  physical count and the live RPC still discards it.

## 2026-09-11 — corrida viernes (drenaje)

8 PRs merged, migrations 143 and 145 applied, edge function deployed and verified by
bundle content. `main` back to green (175 files / 3.759 tests) — the first full green
since 2026-09-09.

### Hato Lechero
- A treatment-step alert no longer says "due today" over a step that expired in July. It
  now names the real due date. (PR #219)

### Inventario · Ronda
- The monthly closing report prints the unit of measure. It used to contradict itself —
  "3" in the narrative against "Entrada de 150" in the movement, for the same finding.
  (PR #220)
- The August round's exception row was corrected from `3` to `150` kg: Uriel dictated
  "three 50-kg sacks" and the system stored the number without the unit. Stock and the
  already-issued report were left untouched — an issued report is frozen by contract.
  (migration 145, ledger `20260911192621`)
- `movimientos_inventario.responsable` now receives an account email instead of a display
  name. The new `fn_ronda_actor_correo` serves the two RPCs that write that column;
  `fn_ronda_actor_nombre` is untouched, so the closing report still signs
  `-- Santiago Forero` and the Telegram message still says `Martha Vega`.
  (migration 143, ledger `20260911161812`, PR #222)

### Aguacate · Monitoreo
- The severity threshold had a fourth hidden copy in the Telegram bot, invisible to every
  guard because it was named differently. All five copies now agree at 10% / 30%, and a
  new guard matches by shape rather than by name. (PR #221)

### Interno
- The duplicate `140_*` migration prefix is gone. Two files shared it since the 09-09
  renumbering and had kept `hatoSchemaContract.test.ts` red for two days. (PR #224, #226)
- Agent dispatch now gives each agent its own `git worktree` with `node_modules`
  symlinked, so four agents can run lint, typecheck and the suite without moving each
  other's tree. A shared checkout is what made a red `main` invisible to the Thursday
  review. (PR #226, #227)

---

## 2026-09-10 — corrida jueves

16 PRs merged and 5 migrations applied (137–141) in the window. Edge function v248
deployed 2026-09-09, verified by content.

### Hato Lechero
- A treatment can be registered and its follow-up step scheduled in one transaction.
  `hato_tratamientos` / `hato_tratamiento_pasos` existed since July with zero rows, so the
  `tratamiento_paso` alert rule had never fired once — not because it failed, but because
  no step existed to remember. Clinical detail stays free text in `nota` by owner
  decision. (migration 140, PR #211)
- Registering a treatment through Telegram now demands a date with the year. (PR #214)
- Jericó's straw stock reads 0, the real physical count. The same ELECTRA insemination had
  been registered twice through two different Telegram paths. (migration 138, PR #208)
- A guardrail against duplicate hato records. (migration 139)

### Ganado
- A ceba sale is captured the same way from Finanzas and from Inventario, with origin
  potrero and destare in the same modal, so heads decrement in the same save.
  (migration 141, PR #216)

### Seguridad
- Deactivating a user now revokes access. `get_user_role()` ignored `usuarios.activo`,
  so a deactivated account still passed ~125 policies — and a deactivated Gerencia could
  reactivate itself. `ProtectedRoute` shows a "cuenta desactivada" screen.
  (migration 137, PR #202)

### Aguacate · Hato · Interno
- The chequeo history read is paginated, so PostgREST can no longer truncate it. (PR #198)
- A parity guard over the whole mirrored edge-function tree. (PR #197)
- `BUG_REPORT.md` re-verified against production; the inventory module contract updated
  for migrations 131 and 132. (PR #199, #200)

---

## 2026-09-09 — sesión de decisiones

**Nothing shipped.** An interactive session with Santiago, no production writes and no
findings filed. It collected seven decisions the backlog was waiting on — including the
one that produced this file — and corrected two misclassifications that would have cost
the Friday drain a week each.

---

## 2026-09-04 — corrida viernes (drenaje)

**Nothing reached production.** Three fixes drained to green PRs (#194, #195, #196), each
reproduced with a red test first; zero migrations applied. The `ddl_aditivo` lane had no
eligible candidate at all. All three need an edge-function deploy to take effect.

---

## 2026-09-07 — corrida lunes

The Informes de Visita module arrived (already carrying 1 report and 19 captured notes)
and four fixes merged. Migrations 134–136 were applied 2026-09-03.

### Aguacate · Informes de visita
- The agronomist's monthly Word report can be uploaded, parsed into notes tagged by
  theme, searched in Spanish full text, and read by Esco. Photos go to a private bucket.
  Nothing persists until a human confirms the preview. (migrations 134, 135, 136)

### Interno
- The deployment of `make-server-1ccce916` stalled at the 2026-09-01 build for a week —
  the third deployment incident in three weeks. Caught by an HTTP probe for a route that
  only exists in the new code, not by a timestamp.

---

## 2026-09-03 — corrida jueves

### Seguridad · Base de datos
- Writing to 20 tables stops being open to any authenticated account. Inserting and
  updating monitoreos, producción, lotes, sublotes, registros de trabajo, movimientos
  diarios and the GlobalGAP chain now requires Gerencia or Administrador; the browser's
  `anon` key loses the direct grant on all 20. Zero rows affected; exactly one account of
  ten loses capability, and it is the Verificador account that has never signed in.
  (migration 133, PR #188 — merged 02:18Z, applied 02:23Z)

### Despliegue
- The ronda de inventario module got its server back. The 08-30 deploy had republished a
  bundle from 08-28, leaving 17 files out of production. v238 restored them on 09-01 at
  01:53Z, ten hours before the September start tick. Measured cost: exactly one lost tick,
  the one on 08-31.

### Para el usuario
- Nothing. No screen changed and no new function reached the field: zero `src/` files in
  the five commits of the window.

---

## 2026-08-31 — corrida lunes

Record development week: 133 commits, almost all of the new ronda de inventario module.

### Inventario · Ronda de inventario (issue #175, fases 0–6)
- Replaces the Verificación module, which in 25 days never counted a single product.
  Uriel dictates the count as a Telegram voice note; the system transcribes it, groups the
  scope by category, marks the findings, and routes them to David to explain and to
  Santiago to approve. **An approved adjustment now actually moves `productos` and
  `movimientos_inventario` in one transaction** — the loop the old module never closed.
  Web history at `/inventario/rondas`. (migrations 124–130, plus 131 and 132
  post-launch)
- Six post-launch fixes the same week: informal address, `ctx.telegramUser` in the replay,
  CA-4, scope by category, quantity reconfirmed (migration 132), and "cancelar" to release
  the correction loop.

### Aguacate · Clima
- The "days without material rain" streak stops breaking on a false gap: it went from
  reporting 5 days to the real 36. 31 mis-flagged historical days repaired against the
  Ecowitt History API.

### Hato Lechero
- Productivity tracker: total in bars, per-cow average as a line, projection with the herd
  frozen. (#186)

### Configuración
- Deleting a contratista or lote that RLS hides no longer says "eliminado" when nothing
  was deleted. (ESCO-46)

---

## 2026-08-28 — corrida viernes (primer drenaje)

First run of the Friday drain lane. Four findings drained: three code fixes to green PRs
and one security migration applied to production.

### Seguridad
- `contratistas` stops exposing cédula and teléfono to every authenticated session. No
  personal data was loaded yet — the door was closed before there was anything behind it.
  (migration 123, PR #182)
- Deleting from 8 monitoreo and producción tables now requires a role. All 8 carried
  `DELETE USING (true)` for any authenticated session and none of them is traced.
  (migration 120, ledger `20260828142056`, PR #176 — merged 08-24, applied today)

### Inventario · Clima (merged later)
- A purchase's unit price no longer stays stuck to the product after the purchase is
  deleted — a figure that feeds cost per kilo. (PR #180)
- Manual inventory adjustments record who made them. (PR #181)
- The daily clima retry cron stops rewriting a historical day with fewer readings than it
  already had. (PR #183)

---

## 2026-08-27 — corrida jueves

Edge function v221 deployed 2026-08-27T02:02:45Z, after the last commit of its tree.
Nothing left pending to deploy.

### Aguacate · Clima
- **The dashboard no longer says it rained when it did not, nor erases the figure when it
  did.** Daily rainfall stopped depending on a single cumulative counter; it is now checked
  against a second independent signal the station had been recording every 5 minutes (the
  per-event accumulator). Two identical drizzles in a row — 0,25 mm is *one tick* of the
  gauge, the most common non-zero value — used to read as "the counter froze" and the day
  was discarded. It happened on **31 of 159 days, one in five**. (migration 122)
- **The dry-spell streak stopped breaking at the first gap.** It counted 5 days when the
  real answer was 37. Days without data no longer cut the count; they are reported apart
  as "(N sin dato)".
- **History repaired, not just the rule.** The 36 suspicious days were re-fetched from the
  Ecowitt History API: `contador_congelado` went from 31 days to zero. What surfaced is not
  zeroes — 09-jun had 10,16 mm of real rain hidden; 10-jul dropped from 28,19 to 0,00 (it
  was the duplicate of 09-jul); 04-jul settled at 1,78 instead of 2,79.
- A day that was cut off mid-afternoon is no longer sealed as complete. (migration 115)
- The system now repairs itself: a daily cron at 06:00 Bogotá re-asks Ecowitt for any day
  in the last three weeks still without reliable data. (migration 121)

### Aguacate · Monitoreo
- 48 monitoreos carried the wrong severity label. The bulk import used a 15% threshold
  where the project's is 10%, so foci that should have shown amber showed green. The
  written data and the code that wrote it were both corrected. (migration 117, PR #151)

### Aguacate · Inventario
- Deleting a purchase no longer erases the trail. It used to revert the stock but drop the
  ledger entry, leaving orphan entries with no purchase behind them. (PR #157)
- The two entries the defect had already left were cleaned: the duplicate 8 kg Acondicionador
  sys `Entrada` (the balance was never doubled — the ledger lied, not the stock) and the
  orphan 8.000 kg Sulcamag `Entrada` that was really Silicalmag.
  (migrations 118 and 119)
  > Gerencia will see a number drop: the Inventario dashboard's Entradas total falls
  > $5.675.648 by stopping double-counting the same purchases. P&G and Flujo de Caja are
  > untouched — they do not read that table.

### Aguacate · Aplicaciones
- The closing report's labour cost is computed live instead of from a snapshot frozen at
  calculation time, so a later payroll change is reflected. (PR #165)

### Hato Lechero
- **The alert engine now records why it did NOT alert.** Every daily run stores, per alert
  type, how many animals were excluded and why. Without this there was no way to tell "there
  is nothing to alert" from "the rule is broken". (migration 116, PR #168)
  > First production data (3 runs): 179 animals evaluated, 176 with no breed registered,
  > 0 alerts generated.
- A pesaje photo that matches no cow in the roster is rejected with an explicit message
  instead of being accepted silently. (PR #164)
- The chequeo roster uses the calculated stage, not the raw column. (PR #159)

### Seguridad y trazabilidad
- Deleting GlobalGAP traceability data now requires Gerencia or Administrador — 7 tables
  whose delete policy had the predicate literally `true`. (migration 110, PR #167 chain)
- Deleting a contratista or a lote is no longer a free path either. The delete cascades
  into those same tables, and **child-table RLS is not evaluated during a cascade**.
  (migration 114, PR #166)
- Every browser edit or delete of GlobalGAP traceability is now recorded with the whole
  row before and after. (migration 113)
- `logs_auditoria` stopped accepting unauthenticated writes — an anonymous mailbox open
  from the internet, on the table the system believes is its audit log. (migration 111)
- The Telegram bot webhook demands its shared secret. The gate existed and a March
  regression had deleted it, so a deploy was enough; no secret was rotated. (P0, PR #150)
- Deleting an archived weekly report is reserved for Gerencia — the 49 reports that hold up
  the GlobalGAP certification. (migration 109, applied by hand from the Storage panel,
  which the migration lane cannot reach)
- Product edits are attributed to whoever made them. (migration 112, PR #162)

### Interno
- CI that detects edge-function deployment drift — the exact cause of the ESCO-1 security
  fix living four days merged and undeployed. (PR #152)
- Regression test against real production data for rainfall.
- The actions engine retries the rank-0 action once when the validator rejects it only for
  length. (PR #158)
- `CLAUDE.md` brought up to date with migrations 094–096 and 109–119. (PR #172, #173)

---

## 2026-08-24 — corrida lunes + tres sesiones de drenaje

The heaviest day of the operation: **ten migrations applied (110–119) and 22 PRs merged
(#150–#171)**, plus the Monday sweep's own merges and the documentation pair. The three
data surgeries each carried an explicit per-item go. Backlog 25 → 20 open.

Most of what shipped here is described in the 2026-08-27 section above, which is the run
that verified it live in production. What belongs to this date specifically:

### Labores
- The jornal divisor is 22 across all three trees. The app had been dividing by ~23,8 while
  Esco used 22. Labour cost per jornal moved from $105.316 to $114.004 and cost per kilo
  moved with it — the app had been under-valuing by 7,6%. (PR #144, owner decision of
  2026-08-20)

### Aguacate · Monitoreo
- Weekly grouping in the Monitoreos table uses ISO weeks in UTC and is no longer off by a
  day. (PR #145)

### Interno · operación
- The Telegram webhook P0 closed: deployed v215 → v216, an anonymous POST went from
  accepted to 401, and `/start` still answered. No secret rotated.
- The deployment-drift detector ran green for the first time with its
  `SUPABASE_ACCESS_TOKEN` in place, and now runs itself daily at 12:30 UTC.
- Migration 109 could not be applied by the migration lane at all: `ALTER POLICY` on
  `storage.objects` requires table ownership, and `apply_migration` runs as `postgres`,
  which is no longer the owner. **No future Storage policy change is applicable by this
  lane.**

---

## 2026-08-20 — corrida jueves

Two PRs merged during the run, then seven more at the 2026-08-21 close.

### Aguacate · Clima
- The Clima period cards have data again after ~4,5 months blank. The query hit PostgREST's
  1.000-row cap and silently lost 910 days. (PR #131, verified deployed by content probe)
- A day whose capture was partial is no longer sealed into permanent history as complete
  and reliable. (migration 103, applied 2026-08-21)

### Finanzas
- The gastos chart stops losing $1.444M. The two-year window truncated at 1.000 rows with
  no `.order()`, so the error scattered across every quarter without leaving a visible gap.
  (PR #135)

### Seguridad
- `verificaciones_inventario` and `verificaciones_detalle` stop accepting unauthenticated
  reads and writes through the browser's public key. (migration 104, PR #132)
- The five server routes that accepted anonymous writes from the internet were gated.
  (PR #133)

### Interno
- `main` stopped failing on a clean checkout — 8 tests failed in any fresh clone. (PR #130)
- A two-connector policy (read-only for diagnosis, write-capable for remediation) and a fix
  to migration 103's own guard, which compared against an absolute literal on a table a cron
  writes to daily and would have aborted against itself. (PR #138, #139)

---

## 2026-08-10 — corrida lunes

Ten migrations applied to production between 08-06 and 08-09 (083, 083b, 084, 085, 086,
089, 090, 091, 092, 093). The week belonged to the Hato Lechero.

### Hato Lechero
- **The herd inventory is current.** 21 animals were retired, 8 new records created and 8
  ear tags renumbered: 68 active animals over 179 historical records.
- **Each animal's category is computed by the system, and can be overridden by hand when
  it computes wrong.** The chip on the record and the grouping tab used to come from two
  different sources and could disagree; they now come from one. Calves are separated by
  feeding stage: Leche (0–3 months), Concentrado (3–12 months) and Sin dato de edad, which
  is its own deliberate bucket — a calf with no birth date is never forced into either.
- **The monthly pesaje sheet and the Pomar's fortnightly settlement can be uploaded as a
  photo.** The system reads the grid, shows a per-cow per-week diff, and writes nothing
  until someone approves. The photo is always stored even if the read fails — it is the
  evidence any later doubt is audited against. A cell the model cannot read enters blank
  and flagged, never guessed. The settlement stores the gross alongside the net (the 2,25%
  ICA withholding is an editable parameter, not written into the code).
- 12 June 2026 pesajes that were on the paper sheet and had never been entered were loaded
  (FABIOLA, FLACA, VICTORIA), transcribed and verified twice independently.
- **Hato alerts now reach Telegram.** Stale alerts hanging off the past were discarded —
  some were scheduled in 2019.
- **Every manual correction to the hato is recorded**: editing or deleting an event,
  pesaje, quincena, record or chequeo row stores what was there before and after.
  (migration 084)

### Interno · interfaz y rendimiento
- **The Tailwind compiler is on.** Until this week the project served a frozen 5.577-line
  CSS file maintained by hand; a screen using a class that was not in it simply did not
  render — which is how the hato selectors were found rendering as plain text. The entry
  file went from 5.577 lines to 3.
- A full mobile pass on top: dashboard KPIs no longer clip their text, the Inventario
  movements row becomes a card, Ganado's date filters separate, the Finanzas budget is
  legible, Aplicaciones actions are grouped into a menu, the menu button is a real 44×44 px,
  and the active sidebar item scrolls into view.
- **Finance reports and large queries got faster.** The 97 remaining permission rules
  evaluated their condition once per row; now once per query. Measured in production:
  counting confirmed gastos went from **126 ms to 3 ms**, and over monitoreos from
  **155 ms to 3 ms**. (migration 093, PR #104 renumbered)

---

## 2026-08-06 — corrida jueves

Migrations 077–082 applied; PRs #98 and #99 merged 2026-08-03 in the required order.

### Finanzas · captura de gastos e ingresos
- A gasto or ingreso captured after 7 pm is no longer stored with tomorrow's date, and no
  longer vanishes from the historial the moment it is saved. (Verified against real data:
  15 gastos captured 2026-08-05 between 23:15 and 23:38 Bogotá, none with a future date.)
- Scrolling the mouse wheel over a numeric field no longer changes the value, anywhere in
  the app. (PR #98)

### Aguacate · Monitoreo
- Incidence traffic lights use the same cutoffs (10% / 30%) on every screen. They used to
  be written by hand in each one and had already diverged in one place (15%), so the same
  pest could read amber on one dashboard and red on another. (PR #100)
- Scouting priority now says how many sublotes of the current round were left unchecked,
  and which — instead of silently omitting them.

### Hato Lechero
- 33 births that cannot have happened were deleted (two births of the same cow less than
  270 days apart), across 31 animals: 333 → 300. Those cows are left empty on purpose;
  Martha re-registers the pregnancies by hand. No date was invented and no event merged.
  (migration 080)

### Interno · base de datos y seguridad
- Forensic backups left the public schema — anyone with the project URL could read or
  destroy them with the key that ships in the browser. (migration 081)
- An RPC that deleted `fin_gastos` rows without asking for authentication was closed,
  EXECUTE was revoked from 31 trigger functions and `search_path` pinned on 39: security
  linter warnings **51 → 11**. (migration 082)
- `kv_store`: 19 duplicate indexes → 2. (migration 078)
- The 2026-07-02 removal of the compra → gasto automatism was archived as migration 079.
- 28 unreachable modules left the repo (−8.449 lines). (PR #99)

---

## 2026-08-03 — corrida lunes (primera corrida programada)

Migrations 073–076 applied 2026-07-31.

### Configuración · Usuarios
- Creating, editing and deleting users now requires a real Gerencia session; those
  endpoints used to accept the app's public key. No user can change their own role.
  (Read-only forensic review: no evidence of exploitation; the 7 accounts keep their
  roles.) (migration 073, PR #97)

### Aguacate · Monitoreo
- The heat map shows a single "Beneficos" row again — there were two catalog entries, one
  with a trailing space, splitting one concept into two series. 78 duplicate observations
  from CSV re-imports were removed: the total drops from 4.233 to 4.155, a correction and
  not a loss. *58 groups are left unresolved on purpose*: duplicates with values that
  differ from each other, where no defensible automatic rule exists. (migrations 075, 076)

### Trazabilidad
- Monitoreos and registros de trabajo now record who captured them (previously 0 of 4.233
  and 0 of 2.500). Forward-only; rows from the Telegram bot still have no user because it
  writes with a service credential. (migration 074)

---

## 2026-07-31 — ensayo en seco

**Nothing shipped.** The operation's first run was a dry run of the Monday runbook: zero
rows in Notion, zero PRs, zero pushes, zero DDL/DML against production. It is the start
date of the operation, not a release.
