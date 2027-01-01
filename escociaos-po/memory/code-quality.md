# Memoria — Code Quality

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida. **Solo corre el primer lunes de cada mes.**

## Estados aceptados
- ~~Varias clases Tailwind escritas en JSX no existen en el build congelado de
  `src/index.css` y silenciosamente no hacen nada.~~ **CERRADO por F1 de
  `docs/plan_tailwind_pipeline.md`** — ⚠️ **efectivo solo cuando `feat/tailwind-pipeline`
  se mergee a `main`; hasta entonces lo de arriba sigue siendo cierto para el código que
  corre en producción**: `tailwindcss` + `@tailwindcss/vite` son
  dependencias reales y el compilador corre en cada build; `index.css` es un entry
  point de dos `@import`. Ya no hay clases muertas por ausencia en el build, y las
  4 guardas estáticas que lo verificaban se retiraron. **No re-reportar esta deuda.**
- **Paridad de archivos espejo VERIFICADA LIMPIA; no re-auditarla desde cero cada
  mes.** Los 3 generadores de `docs/hato/` pasan (`regenerar-copias-importhato.py
  --check` = "OK: 24 copias al dia"; `regenerar-copias-hato-alertas.py --check` = "OK:
  2 copias"; **`regenerar-copias-servidor.py` NO tiene modo `--check`, reescribe** —
  correrlo y luego `git status`, un arbol limpio es la prueba). Ambos arboles edge
  coinciden bajo `tail -n +2` + `diff -w`, incluidos los subdirectorios `importHato/`,
  `telegram/` y `telegram/conversations/`, que hay que recorrer explicitamente porque
  el diff de nivel superior solo los lista como ONLY-IN. [corrida: 2026-08-03-lunes]
- **Deuda difusa medida y DESCARTADA a proposito; no re-reportar sin razon nueva**:
  171 formateos numericos inline en `src/components` (toFixed/toLocaleString) que
  deberian pasar por `src/utils/format.ts` — coste cosmetico y equivalente en pantalla,
  no justifica un PR en un producto de 5 usuarios. Menor: `docs/README.md` no indexa 4
  archivos que si estan en `docs/`. Y el CLAUDE.md raiz dice "(001-064)" cuando la
  ultima migracion es 076 — cae dentro del hallazgo abierto de deriva del ledger.
  [corrida: 2026-08-03-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| code-quality/hato/useRegistrarSalidaHato-muerto | `useRegistrarSalidaHato.ts` esta muerto entero (lo insinuaba el CLAUDE.md del hato) | `registrarMuerte` sigue vivo via `MuerteAnimalDialog.tsx` y el helper puro `construirEventoVentaHato` sigue cubierto por `hatoSalida.test.ts`. Solo el metodo `registrarVenta` esta huerfano. El PR #99 borra unicamente el componente `VentaAnimalDialog.tsx` y corrige esa linea del CLAUDE.md. | 2026-08-03-lunes |

## Navegacion
- **Metodo para probar codigo muerto en este repo** (las rutas son `React.lazy` y hay
  imports dinamicos, asi que grep solo no basta): correr
  `VITE_SUPABASE_URL=x VITE_SUPABASE_ANON_KEY=x npx vite build --sourcemap` y extraer
  las fuentes con `cat build/assets/*.map | grep -oE '\.\./\.\./src/[A-Za-z0-9_./-]+\.(ts|tsx)'`.
  Da el grafo real de modulos (367 archivos al 2026-08-03). **TRAMPA CONOCIDA: los
  barrels de solo re-exports los elide rollup, asi que NO aparecen en el sourcemap
  aunque esten vivos** (p. ej. `src/components/dashboard/index.ts`, que `Dashboard.tsx:14`
  si importa). La ausencia del bundle no prueba nada para barrels; confirmar con `tsc`
  despues de borrar. Los huerfanos bajo `src/utils/importHato/` y `hatoAlertas.ts`
  tampoco son muertos: corren del lado servidor. [corrida: 2026-08-03-lunes]
- **`registros_trabajo.fraccion_jornal` es un ENUM de Postgres** ('0.25','0.5','0.75','1.0'),
  no un numeric — cualquier consulta que lo sume necesita `(fraccion_jornal::text)::numeric`.
  El casteo directo falla. [corrida: 2026-08-03-lunes]
- **Motores puros vivos SIN ningun test**, ordenados por lo que cuestan si fallan:
  `laborCosts.ts` (286 lineas, 7 importadores, DINERO — ver el hallazgo del divisor),
  `calculosAplicaciones.ts` (345, 2), `calculosReporteAplicacion.ts` (241, 6),
  `fetchDatosReporteCierre.ts` (210, 3), `reportesFinancierosComun.ts` (135, 2).
  `calculosMonitoreo.ts` salio de esta lista con el PR #100. Comprobacion:
  `grep -rlE "from ['\"].*/<modulo>['\"]" src/__tests__/`. [corrida: 2026-08-03-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Salud del repo | npm test 72 archivos / 1.725 tests · lint 0 errores / 1.031 warnings (715 no-explicit-any, 195 no-unused-vars, 86 exhaustive-deps, 35 react-compiler) · tsc limpio · vite build: grafo de **367 archivos src/**. **Identico al 2026-07-31 — el baseline NO se esta degradando** | 2026-08-03-lunes |
| Dependencias | ~40 paquetes atrasados, 24 Radix menores, @supabase/supabase-js 2.86.0 vs 2.112.0. ~~**NO TOCAR Tailwind: congelado y fuera del build a proposito**~~ → **al mergear `feat/tailwind-pipeline` (F1), Tailwind 4.3 pasa a estar en el build; un major sigue siendo trabajo propio con pasada antes/despues, no un bump de rutina. Mientras no se mergee, sigue vigente el "no tocar"** | 2026-08-03-lunes |
| Asimetria de tipos | `@types/react` 19.2.14 con `react` 18.3.1. Probado: codigo exclusivo de React 19 (`<Ctx value={}>` como provider) pasa `tsc --noEmit` sin un error. Nada roto hoy, pero la red de seguridad no esta | 2026-08-03-lunes |

## Archivo
(vacio)

## Corrida 2026-09-07-lunes (run mensual)
- **EL BASELINE MEJORA, NO SE DEGRADA.** vs 2026-08-03: lint **1.031 → 906 warnings** (-12%; `no-explicit-any` 715→652, `no-unused-vars` 195→143) · tests **72 ficheros/1.725 → 160/3.459** (+100%) · `tsc` limpio en ambos. `laborCosts.ts` y `fetchDatosReporteCierre.ts`, dos motores de dinero que estaban sin test hace un mes, ya tienen importador de test.
- **Paridad de los dos arboles edge, medida exacta**: 77 modulos, **54 byte-identicos, 23 que difieren SOLO en la primera linea `// ARCHIVO:`, 0 con deriva real.**
- **PRs abiertos**: #197 (guarda de paridad del arbol COMPLETO — verificada fallando ante deriva inyectada, no solo pasando en limpio) y #200 (contrato de inventario al dia con 131 y 132).
- **Motores puros vivos SIN test, lista actualizada**: `calculosAplicaciones.ts` (367 lineas, 3 importadores, **DOSIS + lista de compras, GlobalGAP**), `calculosReporteAplicacion.ts` (241), `reportesFinancierosComun.ts` (135), `reporteSemanalService.ts` (549). Comprobacion: `grep -rl "utils/<modulo>['\"]" src/__tests__/`.
- **De los 5 generadores de copias, `regenerar-copias-servidor.py` y `regenerar-copias-liquidacion-pomar.py` NO tienen `--check`**; los otros tres si, cableados a un test.
- **La deriva del ledger de migraciones es medible en un comando**: por cada `src/sql/migrations/NNN_*.sql`, `grep '\*\*NNN\*\*'` sobre `CLAUDE.md`. Hoy: **123, 131 y 132 sin entrada**, mas **120 y 133 rotuladas SIN APLICAR estando aplicadas**.
- **`CLAUDE.md` raiz: 180.849 bytes / 846 lineas, +7,7% en 7 dias. La seccion `### Migrations` son 111.344 bytes = 62% del fichero.** Propuesta de mover el ledger a `docs/` = decision de Santiago, NUNCA dentro de una barrida.
- **NO RE-REPORTAR**: los formateos numericos inline (deuda difusa, descartada dos veces). El `any` se concentra en `src/components/finanzas` (146), `fetchDatosReporteSemanal.ts` (95, frontera de dominio real) y `useReporteAplicacion.ts` (38); solo el segundo compra seguridad de verdad y es trabajo propio (M/L), nunca parte de una barrida.
- **REGRESION DE WORKTREES** — ver `_compartida.md` y el hallazgo contra la operacion de esta corrida.

## Corrida 2026-09-11-viernes (drenaje) — hallazgo #48

### NAVEGACION — como se busca una constante de negocio duplicada en este repo
**Por nombre NO sirve, y eso es el hallazgo entero.** El corte de gravedad tenia una copia llamada
`calcularGravedad` y `grep clasificarGravedad` no la veia; `grep -rn calcularGravedad src/__tests__/`
devolvia **cero**. Se busca **por FORMA**: un numero comparado cerca del rotulo que produce.

Barrida validada sobre **879 ficheros** de `src/` + `supabase/` con **cero falsos positivos**: rotulo
entre comillas + `(?:>=|<=|>|<)\s*\d+` en una ventana de ±3 lineas, contra una lista blanca explicita.
Guarda resultante: **`src/__tests__/umbralGravedadContract.test.ts`**. Mismo patron que
`jornalDivisorContract.test.ts`.

**La guarda se valido plantando una sonda** con otro nombre (`nivelDeAfectacion`) y otra forma
(`switch (true)`). Las dos redes la cazaron. Sonda retirada. **Una guarda estatica que no se probo
contra una copia sintetica no esta probada.**

### `src/supabase` NO LO MIRA NI `tsc` NI ESLINT
`tsconfig.json` lo **excluye** y `eslint.config.js` lo **ignora**. Los dos arboles de edge function
quedan fuera del typechecker y del linter. **Cualquier deuda que viva ahi solo la puede encontrar un
test estatico.** Es la razon estructural de por que la cuarta copia sobrevivio: no habia herramienta
que la leyera.

### `priorizacion-scouting.ts` es el sitio correcto para logica pura compartida del arbol Deno
**No tiene ni un import** y ya esta en el bundle desplegado (`chat.tsx` y `acciones-paquete.ts` lo
importan). Importarlo desde una conversacion de Telegram **no cuesta bundle**. Es preferible a
reimplementar.

### Cuanto valia el agujero del #48 (medido, no estimado)
`monitoreos` = **4.244 filas**, todas con `gravedad_texto`. **0** violan el corte 10/30 vigente.
**658 violarian un corte 15/30** — ese era el radio expuesto. Util como plantilla: **cuantificar una
duplicacion latente contando las filas que un umbral divergente habria marcado distinto.**

### Baseline
`main@0aba907`: lint **906 warnings** antes / **898** despues del PR #221 (ninguno nuevo; la baja es por
el codigo borrado), `tsc` limpio, `npx vitest run` **173 ficheros / 3.717 tests con 1 ROJO PREEXISTENTE**
(`hatoSchemaContract.test.ts`, prefijo de migracion `140` duplicado). **Ese rojo no es de ningun PR de
esta corrida** — filado como hallazgo contra la operacion.

## Corrida 2026-10-05-lunes (run mensual)

- PRs: #300 (docs: entrada 171, 147/171 aplicadas en contratos anidados) → ESCO-144; #301 (.pyc) → ESCO-142. Hallazgos sin PR: ESCO-143 (database.ts, 46 tablas sin tipo), ESCO-145 (calculosAplicaciones sin tests, 3.er mes). [corrida: 2026-10-05-lunes]
- Baseline main@22b2265: lint 0 err / 919 warn (any 667, unused-vars 140, exhaustive-deps 76, React Compiler 34) · tsc 0 · vitest 192 / 3.977 VERDE. [corrida: 2026-10-05-lunes]
- Medir deuda tipada con `grep -rnE "getSupabase\(\) as any|supabase as any\)" src` (sin tests): 80 (64 en 0aba907). Causa: database.ts desactualizado. Regenerarlo es trabajo propio (M), nunca parte de un barrido. [corrida: 2026-10-05-lunes]
- El chequeo de deriva del ledger debe incluir los contratos ANIDADOS (`src/components/*/CLAUDE.md`): grep 'SIN APLICAR' / 'tiene que aplicarse'. [corrida: 2026-10-05-lunes]
- Para un commit sobre origin/main sin cambiar de rama: plumbing (`GIT_INDEX_FILE=tmp git read-tree origin/main` → update-index → write-tree → commit-tree → push sha:refs/heads/…). Editar archivos con python, no con sed y `#` como delimitador. [corrida: 2026-10-05-lunes]
- Commit a4f3ce6 (2026-09-16) re-agrega casi todo src/: `git log --since` por archivo engaña antes de esa fecha. [corrida: 2026-10-05-lunes]

## Corrida 2026-10-09-viernes
- `calculosAplicaciones.ts` sale de la lista de motores sin test (PR #321, 23 pruebas). Quedan `calculosReporteAplicacion.ts`, `reportesFinancierosComun.ts`, `reporteSemanalService.ts`. [corrida: 2026-10-09-viernes]
- `src/types/database.ts` se regenera con `mcp__Supabase_Escritura__generate_typescript_types` (solo lectura; salida JSON `{types}` de ~220k caracteres que llega como fichero). Es generado puro, sin exports a mano. Casts de cliente: 83 en main → 70 tras PR #323. Cast mantenido a proposito: `hato_pesajes_leche.created_at` nullable vs `useSubidasPesajeMes` que supone string. [corrida: 2026-10-09-viernes]
- Linea base: lint 921 warnings en main (906 el 2026-09-07). [corrida: 2026-10-09-viernes]

## Corrida 2026-10-16-viernes
- ESCO-151 en PR #329: `extraerTamanoPresentacion` tiene una sola copia, exportada desde `calculosAplicaciones.ts` (coma decimal, `<=0` → 1). `'sin_stock'` salio del union de `alerta`: produccion `aplicaciones_compras.alerta` solo tiene normal/sin_precio. (b) liquidos en fertilizacion y (c) redondeo ceil siguen siendo reglas de Santiago. [corrida: 2026-10-16-viernes]

## Corrida 2026-11-05-jueves (primer jueves del mes)
- Filados ESCO-173 (compositor de Esco 2.0 retirado por #415 sigue en código; m3-funcion.md D25 falso) y ESCO-174 (16 componentes muertos sostienen 10 dependencias). Ambos VIERNES. [corrida: 2026-11-05-jueves]
- Barrido de código muerto con build de scratch: `npx vite build --sourcemap --outDir <scratch>`, luego extraer rutas `src/` del sourcemap (546 ficheros). Nunca escribir build/ dentro del worktree. [corrida: 2026-11-05-jueves]
- Dependencias usadas solo por ficheros muertos: bucle sobre deps de package.json con `grep -rlE "from ['\"]$d"` excluyendo tests, contra la lista de muertos. [corrida: 2026-11-05-jueves]
- 13 workflows `*-once.yml` + 26 scripts `scripts/*-once*.mjs` (4.187 líneas) de releases de un solo uso, anclados a versiones 282–294 (prod v295); abortan por 'Baseline drift', inertes. Propuesta de limpieza posible, no urgente. [corrida: 2026-11-05-jueves]
- Dos pruebas dependen del reloj (supabaseGuardHook '<1000ms', escoFamiliasContratoIndependent timeout 5 s): fallan solo con lint/tsc en paralelo. Correr la suite sola. [corrida: 2026-11-05-jueves]
- calculosReporteAplicacion.ts sin prueba pero solo tiene helpers de división/formato; no re-reportar como crítico. database.ts sin tablas 186/187/189; regenerar dentro de ESCO-170 si F2 lee alternativos. [corrida: 2026-11-05-jueves]
- Líneas base: lint 0 errores / 907 warnings (921 el 10-09) · tsc limpio · 320 ficheros / 7.567 pruebas · `as any` cliente 71 · npm outdated 53. [corrida: 2026-11-05-jueves]

- **No re-filar**: code-quality/esco2/compositor-muerto (ESCO-173) quedó cerrada como Obsoleto. Santiago la descartó el 2026-11-08: «Ignora esco 173 - estoy trabajando en un revamp». No vuelvas a proponer limpiezas de código muerto en `src/utils/esco2/` ni en `docs/esco2/` mientras dure el revamp de Esco 2.0; es un área activa del dueño. [corrida: 2026-11-06-viernes]

## Corrida 2026-11-20-viernes
- Una migración puede estar viva sin fila en el ledger (196, como 035–039/093). Para la deriva del ledger mira también el hueco en la lista del `CLAUDE.md` raíz; confirma con `to_regclass` + `pg_policies`, no con `list_migrations`, y busca comentarios rancios con `grep -rn 'no está aplicada\|sin aplicar' src docs`. [corrida: 2026-11-20-viernes]
- Baseline main@c3970c3: lint 0 errores / 873 warnings (907 el 2026-11-05), tsc limpio, vitest 447 / 9.155. [corrida: 2026-11-20-viernes]

## Corrida 2026-12-03-jueves
- Baseline main@ad4a603: lint 0 / 881 warnings (any 638, unused 139, exhaustive-deps 75) · tsc limpio · vitest 457 / 9.311 · casts de cliente 74 · npm outdated 47 (12 majors). [corrida: 2026-12-03-jueves]
- Paridad árboles edge: 128 módulos, 0 deriva. Generadores importhato / hato-alertas / cria-automatica en --check OK. [corrida: 2026-12-03-jueves]
- Tercera forma de deriva del ledger: migración aplicada cuyo fichero vive SOLO en un PR abierto (#501 → ESCO-195). Comparar schema_migrations (nombres sin prefijo también) contra ls de main y barrer origin/*. [corrida: 2026-12-03-jueves]
- fincaCanonica duplicado (costoVentaGanado.ts:109 y reportes-financieros.ts:236), sin test que compare; todos los valores vivos mapean (12-03). No filado. Filado ESCO-196 (catch que traga errores de fin_inventario_ganado_movimientos en chat.tsx). [corrida: 2026-12-03-jueves]
- database.ts (2026-11-08) sin fin_inventario_ganado_movimientos (208) ni produccion_etapas_lote (196). [corrida: 2026-12-03-jueves]
- Patrón para lógica Deno no testeada: mover la decisión a un export puro de un módulo que Vitest ya importa (p. ej. `reportes-financieros.ts`) y poner una guarda estática sobre las dos copias de `chat.tsx`. [corrida: 2026-12-04-viernes]
- `supabaseQueryPage` (chat.tsx) solo pone `source_error:<status>` en el mensaje (código solo para 42703, 42501, PGRST002): la única señal de tabla inexistente del lado de Esco es el 404. [corrida: 2026-12-04-viernes]
- Línea base `cb2eb40` + ESCO-196: lint 0 errores / 881 warnings, tsc limpio, vitest 458 ficheros / 9.318 pruebas. [corrida: 2026-12-04-viernes]

## Corrida 2026-12-11-viernes
- ESCO-201 → PR #524 (`154dbeb`). `src/utils/reportesFinancierosComun.ts` y sus motores están en el grafo de imports cerrado de `esco-consultas`: importar ahí un archivo nuevo (p. ej. `./fechas.ts`) rompe `esco2P4Task{2,4,6}*EdgeGraph` si el detector de deriva no lo vigila. `reportesFinancierosComun.ts` ya tiene pruebas (`capturaRecienteReportes.test.ts`). [corrida: 2026-12-11-viernes]
- Línea base en `8e67ae9` + ramas del día: lint 0 errores / 881 warnings; 464 archivos / 9.433 pruebas en verde (con la variable de ESCO-202). [corrida: 2026-12-11-viernes]

## Limpieza de los viernes — punto de partida (2026-12-24)
- `knip.json` nuevo. Primer resultado: 3 archivos sin uso, 18 módulos con exports sin uso y 9 con tipos sin uso. Sin la configuración `knip` da 170 archivos, casi todos falsos positivos (espejos de edge functions, `archive/`).
- Archivos muertos, confirmados también con el sourcemap del build: `src/components/produccion/components/{GraficoRendimientoSublotes,GraficoTendenciasHistorico,KPICardsProduccion}.tsx`. Empieza por ellos.
- No son muertos aunque `knip` sin configuración lo diga: `src/utils/{importHato,rondaInventario,informesVisita}/` y `hatoLiquidacionPomar.ts` son la fuente de copias que usan las edge functions.
- Siguen pendientes los 13 workflows `*-once.yml` y sus scripts (ver la corrida 2026-11-05-jueves).

## Corrida 2026-12-25-viernes (primera limpieza)
- PR #542: borrado `GraficoRendimientoSublotes.tsx` (234 líneas). [corrida: 2026-12-25-viernes]
- Muertos pero recientes, no tocar antes de la fecha: `GraficoTendenciasHistorico.tsx` (cambió 2026-11-08 → desde 2027-01-08) y `KPICardsProduccion.tsx` (cambió 2026-12-01 → desde 2027-01-31). [corrida: 2026-12-25-viernes]
- **El clon de la rutina es superficial: `git log` de un archivo miente.** Sacar la fecha del último cambio con `gh api -X GET repos/sforero94/escociaos/commits -f path=<archivo>`. [corrida: 2026-12-25-viernes]
- Siguiente: los 18 módulos con exports sin uso (sin estudiar). Línea base main@a8c139a: lint 0 / 881, tsc limpio, vitest 469 / 9.531. [corrida: 2026-12-25-viernes]

## Corrida 2027-01-01-viernes
- PR #550: 14 exports y 2 tipos muertos de `calculosReporteAplicacion.ts` y `types/shared.ts` (154 líneas). [corrida: 2027-01-01-viernes]
- No borrar: `convertirACanecas200LEquivalente` y `convertirBultosAKilos`, citadas en `docs/esco2/p3-source-contract.md`. `LOT_NAMES` y `METRICA_UNITS` (`types/produccion.ts`) caen junto con `GraficoTendenciasHistorico.tsx` (desde 2027-01-08; `types/produccion.ts` cambió el 2026-11-09). [corrida: 2027-01-01-viernes]
- Siguiente, con fecha de cambio ya revisada: `laborCosts.ts` (2026-09-13), `fechas.ts` (2026-09-17), `fetchDatosReporteCierre.ts` (2026-08-24), `AuthContext.tsx` `useRequireRole` (2026-09-08), `reporteSemanalService.ts` `generarReporteRapido` (2026-10-27). [corrida: 2027-01-01-viernes]
- Línea base main@1878227 + ramas del día: lint 0 / 879, tsc limpio, vitest 472 / 9.568 (#550) y 9.575 (#547). [corrida: 2027-01-01-viernes]
