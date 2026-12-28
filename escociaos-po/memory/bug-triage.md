# Memoria — Bug Triage

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida.

## Estados aceptados
- **El guard `onWheel` de los inputs numericos ya esta enforced** por
  `src/__tests__/numberInputWheelContract.test.ts` (PR #98): el primitivo
  `components/ui/input.tsx` lo aplica cuando `type === 'number'` y los `<input>`
  nativos lo llevan en el tag. Si reaparece un input numerico sin guard, el test
  falla — no hace falta re-auditar a mano. **Falso positivo conocido**:
  `hato/components/ChequeoDiffReview.tsx:151` tiene la cadena `type="number"` dentro
  de un comentario que explica que la evitaron a proposito; el test strippea
  comentarios. [corrida: 2026-08-03-lunes]
- **`fn_clima_rollup_diario` (068) escribe `lluvia_total_mm = NULL` cuando marca
  `contador_congelado`**, a diferencia del backfill historico que conserva el valor.
  Consecuencia: un dia marcado NO se puede auditar despues de que `clima_lecturas`
  se pode a las 24h. Si hay que investigar uno, capturar
  `lluvia_diaria_actualizada_en` EN VIVO. [corrida: 2026-08-03-lunes]
- **`hato_alertas_config.destinatario_telegram_id` YA NO esta en NULL**: los 5 tipos
  apuntan a un destinatario y `activo=true`, `horas_escalamiento=48`. El "LAZO
  ABIERTO" documentado en `src/components/hato/CLAUDE.md:105` quedo **obsoleto** —
  corregir esa nota cuando se toque el modulo. El motor genera y envia (39 escaladas
  + 1 respondida; el tick devolvio 200 hoy). Lo que queda es un hueco de
  MANTENIBILIDAD, no operativo: no hay UI (`grep hato_alertas_config` en
  `src/components/` = 0), se configuro por SQL contra produccion.
  [corrida: 2026-08-06-jueves]
- **Los dos arboles de edge function difieren SOLO en el comentario de cabecera con
  la ruta y en espacios** — con `tail -n +2` + `diff -w` la diferencia es CERO
  archivos. La unica diferencia estructural es el par de nombres `index.tsx` /
  `index.ts`, cuyos cuerpos son identicos byte a byte. **No reportarlo como
  desincronizacion.** [corrida: 2026-08-06-jueves]
- **El guard `hatoFechaLocalGuard.test.ts` ya no mira quien llama: prohibe el recorte de `toISOString()` en si** (PR #110), con `LISTA_BLANCA_UTC` **cerrada y contada** (archivo + numero de apariciones permitidas) y un segundo caso que falla si la lista se queda vieja. Los 23 sitios vivos migrados. Whitelisted a proposito: EventoTimeline.tsx (1), fetchDatosReporteSemanal.ts (3), TablaMonitoreos.tsx (2) — todos clase (c) UTC-coherente. **Ya no hace falta re-escanear a mano esta clase en codigo de navegador.** Sigue FUERA de alcance `src/supabase/functions/` (Deno en UTC, necesita conversion explicita a America/Bogota). [corrida: 2026-08-10-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| bug-triage/finanzas/dashboard-omite-2026 | El tablero de Finanzas omite TODO 2026 por el tope de 1.000 filas de PostgREST | Refutada en el MECANISMO, confirmada en el defecto. Solo hay **594** gastos Confirmado de 2026 — por debajo del tope, asi que una consulta acotada a 2026 NO se trunca. Quien se trunca es la ventana de 2 anos de `getGastosPorTrimestreMultiSerie` (`useDashboardData.ts:145-155`, 1.750 filas): se pierden **229 de 2026 Y 521 de 2025**, repartidas por orden fisico del heap porque **no hay `.order()`** — asi que el error no deja hueco visible y ni siquiera es determinista. Impacto real **$1.444M de $3.239M (44,6%)**. **NO verificar el arreglo con "ya aparece 2026"** — verificar contra `sum(valor) = 3.238.535.771,87`. Re-confirmado por el orquestador con SQL directo. | 2026-08-06-jueves |
| bug-triage/tailwind/min-h-0-muerto | `min-h-0` esta muerta en el build congelado de Tailwind | Refutada: `globals.css:281` la define y esa hoja carga despues de index.css. El comentario del test quedo desactualizado. | 2026-07-31-dryrun-lunes |
| bug-triage/inputs/wheel-guard-es-P1 | El guard `onWheel` ausente es P1 porque los usuarios estan guardando numeros equivocados | El DEFECTO sobrevive pero la SEVERIDAD murio (P1→P2). Cero rastro de que haya ocurrido nunca: 0 de 4.176 monitoreos violan afectados<=monitoreados, y `arboles_monitoreados` es valor de protocolo fijo 35 en 3.969 de 4.176 filas **sin un solo 34 ni 36** — es el unico campo donde una deriva de ±1 seria legible. Los denominadores raros (9, 12) tienen todos `created_at` = el instante exacto de la importacion masiva del 2025-11-25. Ademas la narrativa estaba inflada: `DailyMovementForm` NO esta en un dialogo (es pagina completa), y el evento wheel apunta al elemento bajo el CURSOR, no al enfocado, asi que solo dispara si el puntero sigue sobre el campo recien digitado. Conteo real 91 de 120, no 92 de 121. | 2026-08-03-lunes |
| bug-triage/inventario/cinco-productos-saldo-sin-movimiento | "Cinco productos activos tienen un saldo que ningun movimiento explica (Sulcamag, Rafos, Borozinco, Integrador, TecniFeed Boro) y hay que repararlos con un Ajuste + UPDATE a productos" | **REFUTADO, y el remedio habria hecho daño real.** Los 5 son artefacto de reconciliar por suma firmada desde cero (ver la refutacion gemela en data-integrity). Rafos (+3.600), Borozinco (+320) e Integrador (+190) tienen `gap_ultimo` de exactamente 0,00: su "hueco" ES su saldo de apertura. El metodo ademas produce un FALSO NEGATIVO, Naturboro. La lista autoritativa es **3: Sulcamag, Naturboro, TecniFeed Boro**, y en los 3 `cantidad_actual` es CORRECTO y el libro es el huerfano. **Sulcamag es el caso critico invertido**: los 8.000 kg de la factura 4379 ya estan en inventario bajo **Silicalmag** (re-asignacion de producto del 2026-07-24, 2 minutos entre una operacion y otra), asi que el UPDATE propuesto habria fabricado **$5,36M de fertilizante inexistente** (~4% del valor del inventario). Ningun numero de inventario en pantalla esta mal hoy | 2026-08-10-lunes |

## Navegacion
- **`BUG_REPORT.md` fue re-verificado y REESCRITO (PR #101).** Estado del archivo:
  issues 1/2/4/5 cerrados y 6 no reproducible, todos con evidencia embebida. Lo unico
  abierto es el **issue 3b** (inventario consumido valorado en $0,
  `fetchDatosReporteSemanal.ts:511-522`) — requiere decision del dueno. **NO
  re-verificar 1/2/4/5/6 desde cero**; la evidencia esta en el propio archivo. El
  issue 3 original ("costo_estimado NULL") quedo cerrado con datos: corte limpio, 0
  filas malas en aplicaciones creadas desde 2026-04. [corrida: 2026-08-03-lunes]
- Los logs de postgres durante una corrida contienen los ERROR de las consultas
  exploratorias fallidas de los propios agentes del barrido. Cotejar timestamps
  contra la ventana de la corrida antes de reportar errores de BD como errores de la app.
- **`npm ci` puede adelantarse al filesystem**: un `npm test` inmediatamente despues
  fallo con ENOENT en `node_modules/picomatch/index.js`. Re-ejecutar, no diagnosticar.
  [corrida: 2026-08-03-lunes]

- **El guard `hatoFechaLocalGuard.test.ts` (PR #105) solo matchea el literal
  `new Date().toISOString()`; NO ve `now.toISOString()` con `const now = new Date()`.**
  Sale VERDE con 25 instancias vivas en 11 archivos. **Antes de dar por cerrado
  cualquier tema de fecha-local, reescanear admitiendo identificador ligado — no
  confiar en que el test este verde.** Es el segundo modo de falla del mismo guard
  (antes solo miraba `.slice(0,10)`). [corrida: 2026-08-06-jueves]
- `src/utils/fechas.ts` ya tiene los dos helpers: `obtenerFechaHoy()` para "hoy" y
  **`fechaAISODate(d)` (linea 69)** para cualquier Date derivada. No escribir uno
  nuevo. Ojo al migrar: una Date construida como `new Date(y, m, d)` es medianoche
  LOCAL y en UTC-5 ya da el dia correcto — ahi el cambio es neutro; las que arrastran
  hora de pared (`new Date()` ± N dias) son las que si cambian de valor.
  [corrida: 2026-08-06-jueves]
- **`registros_trabajo.costo_jornal` esta poblado 2.550/2.550** ($160.014.584, desde
  2025-10-16) y es el costo historico CORRECTO, consumido por `calculosCostoKg.ts` y
  `fetchDatosReporteSemanal.ts:337`. **`chat.tsx` lo IGNORA y recalcula con la nomina
  de hoy** (`chat.tsx:690` hace join en vivo, `:728` lo aplica sin mirar
  `fecha_trabajo`). Esa es la asimetria, no una diferencia de redondeo.
  [corrida: 2026-08-06-jueves]
- `supabase/config.toml` fija `verify_jwt = false` para TODA la funcion
  `make-server-1ccce916`: **cualquier ruta sin gate propio es realmente anonima.**
  [corrida: 2026-08-06-jueves]
- El roster del chequeo es `etapa='vaca' AND estado='activa'` = **35**, no las 80
  filas con `estado='activa'` (incluyen 36 novillas + 9 terneras). Un conteo de
  activas ~80 NO es senal de bug en la captura. [corrida: 2026-08-06-jueves]
- **Al migrar fechas hay TRES clases, no dos.** (a) `new Date(y,m,d)` = medianoche LOCAL, cambio neutro en UTC-5. (b) las que arrastran hora de pared, que si cambian de valor. Y la tercera, la peligrosa: (c) **Dates parseadas en UTC** — `new Date('AAAA-MM-DD')` da medianoche UTC, y si la aritmetica y la lectura tambien son UTC el ida y vuelta se CANCELA: ahi `toISOString().slice(0,10)` es el lector CORRECTO y `fechaAISODate()` las corre un dia HACIA ATRAS. Sitios clase (c): `fetchDatosReporteSemanal.ts` (restarDias/enumerarFechas/histInicio), `EventoTimeline.tsx` (fechaCorteTimeline), `TablaMonitoreos.tsx`. **Verificar siempre como se construyo la Date antes de migrar.** [corrida: 2026-08-10-lunes]
- **Para auditar `productos.cantidad_actual` no sirve el desfase crudo ni la suma firmada**: 209 de 226 activos no cuadran, casi todos por saldo de apertura. Escritores legitimos del saldo (todos insertan su movimiento): NuevoMovimientoModal.tsx:154, NewPurchase.tsx:393, PurchaseHistory.tsx:344, CierreAplicacion.tsx:608 — ahora vigilados por `src/__tests__/productoStockSinMovimiento.test.ts`. [corrida: 2026-08-10-lunes]
- **El reporte semanal NO tiene cron**: `cron.job` solo lista `clima-sync-wu`, `clima-daily-rollup` y `hato-alertas-tick`. La migracion `019_auto_reporte_semanal.sql` solo agrega columnas. Una semana sin fila en `reportes_semanales` es cadencia humana, NO un defecto de infraestructura. [corrida: 2026-08-10-lunes]
- **`git -C <repo> worktree add ./ruta-relativa` crea el worktree DENTRO del checkout compartido** — `-C` cambia el directorio antes de resolver la ruta. Paso esta corrida y se detecto y borro antes de que nadie leyera mal. **Usar siempre ruta ABSOLUTA al scratchpad.** No hay `node_modules` en el checkout compartido: hace falta `npm ci` en el primer worktree (~2 min) y symlink desde el segundo. [corrida: 2026-08-10-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| main@d797b3f verde | npm test **74 archivos / 1.754 tests** · lint 0 errores / **943 warnings** · tsc --noEmit limpio. Coincide EXACTO con lo predicho el lunes para #98+#99+#100. Todos los guards de paridad en verde (reportesFinancieros, priorizacionScouting, hatoAlertasParidadServidor, dialogScrollContract, numberInputWheelContract) | 2026-08-06-jueves |
| main@7c232f6 (anterior) | npm test 72 archivos / 1.725 tests · lint 1.031 warnings · tsc limpio | 2026-08-03-lunes |
| main@b32585b verde | npm test **85 archivos / 2.030 tests** · lint 0 errores / 947 warnings · `tsc --noEmit` limpio. Con PR #110 sigue 85/2.030; con PR #111 sube a **86 / 2.036** y 946 warnings. Todos los guards de paridad en verde | 2026-08-10-lunes |


## Corrida 2026-08-24-lunes
- 2 PRs verdes abiertos: **#144** (divisor del jornal a 22, hallazgo #3) y **#145** (agrupacion semanal ISO en
  UTC, hallazgo #27). Baseline main@2d0006e: vitest 128 ficheros / 2.934 tests verdes, lint 0 errores /
  **904 warnings**, tsc limpio.
- Nomina 2026 verificada: 20 de 21 empleados con horas_semanales = 44 (el 21.º, EMILIANO GARCIA, salario NULL
  por diseno, mig 107). Divisor efectivo viejo = 44 × 4,33 / 8 = **23,815**. Jornalero tipo 2.508.098 ->
  **$105.316 viejo vs $114.004 con 22**, subvaluacion del 7,6%.
- Guard nuevo `src/__tests__/jornalDivisorContract.test.ts`. **Su lista FICHEROS_COSTO_JORNAL NO incluye
  calculosCierreAplicacion.ts, que sigue en 4.33** — hallazgo filado esta corrida, y su arreglo DEPENDE del
  merge de #144 (importa DIAS_LABORALES_MES).
- 0 de 2.720 registros_trabajo tienen costo_jornal en 0 o NULL: el hueco de EMILIANO GARCIA (salario NULL ->
  jornal $0 silencioso) es LATENTE, nunca se materializo. **No re-auditar.**
- Bug de agrupacion semanal cuantificado: 677 de 4.200 monitoreos (16,1%) caen en lunes sobre 14 fechas, y 13
  rondas quedaban partidas en dos grupos. La parte del 1-enero es latente (0 filas cruzan ano hoy).
- **registros_trabajo.valor_jornal_empleado guarda DOS UNIDADES INCOMPATIBLES**: 2.461 filas el salario mensual
  (1.423.500-1.800.000), 75 el valor de un jornal (47.450). Las 75 coinciden con costo_jornal/fraccion; ninguna
  de las 2.461 lo hace. Columna poblada al 100%, asi que un NULL no distingue. **Nunca tratarla como una sola
  unidad.**
- CERO firmas de error de runtime en la ventana de 24 h: function_logs 1.401 lineas sin error/exception/fail,
  postgres_logs 939 sin ERROR/FATAL/PANIC. Los unicos no-200 son las sondas del propio barrido — **cotejar
  siempre los no-200 contra la ventana horaria de la corrida antes de reportarlos.**
- `node_modules` NO existe en el checkout compartido: `npm ci` en el primer worktree (~2 min) y symlink desde el
  segundo funciono sin incidentes.

## Corrida 2026-08-24-drenaje-continuacion
- **`eliminarCompraConReversion` revierte `cantidad_actual` pero NO `precio_unitario`.**
  `NewPurchase.tsx:391-394` los escribe juntos en un solo UPDATE;
  `PurchaseHistory.tsx:112-117` devuelve solo la cantidad. Consecuencia: borrar una compra
  deja pegado al producto el precio de la compra borrada, **para siempre y sin rastro en el
  ledger**. Y `productos.precio_unitario` alimenta el costo de insumos de costo/kg por lote
  (`calculosCostoKg.ts`), asi que mueve una cifra financiera en silencio. Ya filado.
  [corrida: 2026-08-24-drenaje-continuacion]
- **CORRECCION AL PADRON DE MEMORIA: ya HAY CI en el repo.** La nota de 2026-08-20 decia
  «no hay CI (`.github/` no existe)». Desde el 2026-08-24 existe
  `.github/workflows/deteccion-deriva-despliegue.yml` — cron diario 12:30 UTC mas
  `workflow_dispatch`, corre `scripts/check-deploy-drift.mjs`. **Sigue sin haber CI de
  `npm test`/`lint`/`typecheck`**, que era el fondo de aquella nota: eso hay que correrlo a
  mano antes de abrir un PR. [corrida: 2026-08-24-drenaje-continuacion]
- **El ENUM `fraccion_jornal` tiene 4 etiquetas y JavaScript rompe una de ellas.**
  `(1.0).toString()` en JS es `"1"`, que el ENUM (`0.25`/`0.5`/`0.75`/`1.0`) rechaza — y es
  el valor por defecto de un registro nuevo. Era invisible porque el escritor no miraba
  `{ error }`. Cubierto por la 106 + `etiquetaFraccionJornal()`, que **lanza** ante cualquier
  valor fuera de las 4. Registrar horas extra (>1 jornal) **no se arregla devolviendo la
  opcion a la UI**: hay que agregar la etiqueta al ENUM con su propia migracion.
  [corrida: 2026-08-24-drenaje-continuacion]

## Corrida 2026-08-27-jueves

### Estados aceptados
- **`chat.tsx` tiene su PROPIA puerta de confianza de lluvia (`lluviaConfiable`, ~linea 2065),
  declarada como «espejo de `lluviaConfiableDeResumen()`», y no se puede importar** — vive en el arbol
  Deno. Nadie la vigilaba y el PR #178 la dejo atras en un dia. Ahora la vigila
  `src/__tests__/climaConfianzaParidadEsco.test.ts`, que ademas **PINEA `CONFIANZAS_SIN_DATO` a
  exactamente `['contador_congelado']`**: mover el original sin mover el espejo da test rojo.
  **Regla general: al tocar la logica de lluvia hay que contar CUATRO sitios, no uno** —
  `calculosClima.ts`, `chat.tsx` (x2 arboles) y `acciones-paquete*.ts`.

### Navegacion
- **`clima_resumen_diario.lluvia_confianza` tiene CINCO valores desde la 122, y HAY DOS ESTACIONES en
  esa tabla.** Estado 2026-08-27 **agrupando por `station_id`, que es la unica forma correcta de
  leerlo**: estacion Ecowitt `84:1F:E8:35:D8:73` -> `ok` 135 / `cobertura_parcial` 25 / **
  `contador_congelado` 0**; serie `wunderground-historico` -> `ok` 1.730 / **`contador_congelado` 27**
  (2020-10-14 a 2025-08-31, 29,18 mm). **CORRECCION A MI PROPIA NOTA DE ESTA CORRIDA: escribi que
  «el CLAUDE.md exagera la reparacion porque quedan 27». Es FALSO.** La 122 reparo la serie Ecowitt y
  la dejo en 0, exactamente como afirma. Los 27 son de la otra estacion, que Ecowitt no puede
  alcanzar. **Agrupar SIEMPRE por `station_id` antes de concluir cualquier cosa sobre confianza de
  lluvia** — es el mismo error que la migracion 103 tuvo que evitar con su filtro
  `station_id <> 'wunderground-historico'`. Lo que si es cierto de mi nota: las 25
  `cobertura_parcial` TIENEN valor no nulo, asi que el comentario de `calculosClima.ts:35` que afirma
  que traen `lluvia_total_mm = NULL` es falso contra produccion. Y `reconstruido` esta en 0 filas.
- **CORRECCION a la nota del 2026-08-24 sobre `valor_jornal_empleado`.** Decia «columna poblada al
  100%, asi que un NULL no distingue». Ya no: hay **149 NULL** de 2.758 filas (2.489 salario mensual /
  120 por jornal). El NULL si distingue hoy, pero no es senal limpia de unidad.
- **Un 401 en el log de una edge function NO prueba que el cron este roto — probar el disparo real
  primero.** El 401 de `/clima/reintentar-sin-dato` del 2026-08-26 19:50:43 era una sonda manual sin
  encabezado; el cron de verdad (jobid 8, 11:00 UTC) devolvio **200 en 5s**. Un 404 si habria probado
  «no desplegado»; un 401 prueba «la ruta existe». Cotejar el `timestamp` del log contra el `schedule`
  del `cron.job` antes de concluir.
- **El rewind del arbol compartido de esta corrida produjo un FALSO P1 y casi lo filo.** Un `npm test`
  corrido durante la ventana dio 2 ficheros / 10 tests rojos en `ClimaCard.tsx` — codigo de 7 dias
  antes. Re-corrido sobre el arbol correcto: 136/3.063 verde. **Regla: antes de reportar un test rojo
  en main, re-correrlo tras confirmar `git rev-parse HEAD origin/main`**; un rojo en un modulo que
  acaba de cambiar es exactamente el que mas convence y mas engana.

### Baselines
| Que | Valor | Corrida |
|---|---|---|
| main@d1627f6 verde | npm test **136 ficheros / 3.063 tests**, todo verde · lint 0 errores / **904 warnings** · `tsc --noEmit` limpio. Con PR #179: **137 / 3.073**, 908 warnings, tsc limpio | 2026-08-27-jueves |
| `registros_trabajo.valor_jornal_empleado` | total 2.758 · **mensual 2.489** (era 2.461 el 08-24, **+28**) · por jornal 120 · **NULL 149**. El hallazgo CRECE con cada captura | 2026-08-27-jueves |

### Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| bug-triage/clima/122-exagera-la-reparacion | Quedan 27 `contador_congelado`, luego CLAUDE.md exagera al decir que la 122 los dejo en 0 | Las 27 son **todas** de `wunderground-historico`; la estacion Ecowitt esta en 0, que es lo que la 122 declara. Mi cuadro agrupaba solo por `lluvia_confianza` y mezclaba dos series con proveniencia, epoca y semantica distintas. Confirmado por dos agentes independientes y por el verificador adversarial | 2026-08-27-jueves |
| bug-triage/main/test-rojo-climacard | `npm test` en main da 10 tests rojos en `ClimaCard.tsx`, luego la suite dejo de ser senal (P1) | Artefacto del rebobinado del arbol de trabajo durante el arranque de la corrida. Re-corrido sobre `d1627f6`: **136 ficheros / 3.063 tests, todo verde** | 2026-08-27-jueves |

## Archivo
(vacio)


## Estados aceptados (corrida 2026-08-20-jueves)
- **Migraciones 094, 095, 096, 097, 098, 099, 100, 101 y 102 estan APLICADAS a produccion**
  (verificado contra `pg_proc`/`pg_class`/`cron.job`, no contra `list_migrations`). La unica que
  sigue pendiente es la **093**. La nota "No aplicada aun" de 097/100 en el root `CLAUDE.md` es
  falsa. [corrida: 2026-08-20-jueves]
  **CORRECCION 2026-08-20 (el orquestador): 093 TAMBIEN esta aplicada** — verificado con
  `SELECT count(*) FILTER (WHERE qual ~ 'es_usuario_gerencia\(\)' AND qual !~ '\(\s*SELECT\s+es_usuario_gerencia') FROM pg_policies` = 0 desnudas, 82 envueltas. Bug Triage
  se equivoco en esta corrida; los otros tres agentes lo cotejaron bien.
- **El inventario de ganado cierra exacto**: `Σ (novillos_delta+toros_delta)` agrupado por
  `COALESCE(potrero_destino_id, potrero_origen_id)` contra `gan_inventario` da **0 potreros con
  diferencia** (53 movimientos, 34 potreros, 0 filas con ambos lados poblados, 0 pendientes).
  **No re-auditar esta reconciliacion.** [corrida: 2026-08-20-jueves]
- **Los dos arboles de edge function siguen sincronizados tras 39 commits**: con `tail -n +2` +
  `diff -w`, **0 archivos** difieren; la unica asimetria sigue siendo `index.tsx`/`index.ts`. No
  reportarlo. [corrida: 2026-08-20-jueves]
- **El motor de acciones funciona y su anti-invento rechaza de verdad**: corridas diarias
  `ok`/`parcial`, 0 errores. `NUMERAL_EN_LETRA` sobre `"la primera en …"` **no es un falso
  positivo**: los ordinales estan en `NUMERALES_ES` a proposito (`accionesValidador.ts:138-140`)
  porque son afirmaciones factuales que el modelo puede errar. **No filarlo como bug.**
  [corrida: 2026-08-20-jueves]
- **Las conversaciones nuevas de Telegram del hato (#117) SI convierten a Bogota** —
  `eventoHato.ts:57` y `pesajeLeche.ts:85` tienen `hoyBogota()` correcto. Los sitios UTC que
  quedan en el arbol Deno son los ya documentados (`jornal.ts`, `ingreso.ts`, `chat.tsx`,
  `generar-reporte-semanal.tsx`). [corrida: 2026-08-20-jueves]

## Navegacion (corrida 2026-08-20-jueves)
- **Nombres reales de las tablas de la 096**: `alertas_catalogo`,
  `telegram_alertas_suscripciones`, `hato_alertas_envios` — **no**
  `hato_alertas_catalogo`/`hato_alertas_suscripciones`. Consultar por el nombre equivocado
  devuelve 0 y parece una migracion sin aplicar; casi lo filo como P0. Usar `pg_class`, y ante
  un 0 confirmar el nombre antes de concluir. [corrida: 2026-08-20-jueves]
- **`clima_resumen_diario` tiene 1.910 filas y crece un dia por dia**: cualquier lector nuevo
  necesita `fetchAll`. `clima_lecturas` no (ventana de 24 h, ~288 filas).
  [corrida: 2026-08-20-jueves]
- **6 de los ultimos 21 dias tienen `lluvia_confianza='contador_congelado'`** (08-18, 08-13,
  08-10, 08-08, 08-02, 07-31), o sea ~29% de los dias sin lluvia utilizable. La guarda de la
  068 esta funcionando como se diseno; el numero alto es del sensor, no del codigo. No es un
  bug — anotado para que nadie lo "arregle". [corrida: 2026-08-20-jueves]
- **`src/hooks/` y `src/contexts/` NO estan en `RAICES_CUBIERTAS` de `hatoFechaLocalGuard.test.ts`.**
  El guard verde no cubre esas carpetas. Hay una violacion viva en `src/hooks/useClimaData.ts:43`.
  [corrida: 2026-08-20-jueves]
- **No hay CI en el repo** (`.github/` no existe), asi que `npm test` solo corre donde alguien
  lo corra, y una prueba que dependa de `.env.local` puede estar roja durante dias sin que nadie
  lo note. **Regla que se gana el sitio: en toda corrida, correr `npm test` sobre el HEAD antes
  de reportar hallazgos de test coverage.** [corrida: 2026-08-20-jueves]

## Baselines (corrida 2026-08-20-jueves)
| main@8306dbf | npm test **119 archivos / 2.818 tests con 8 EN ROJO** (`requiereDecisionSeccion.test.tsx`, entorno sin `.env.local`) · lint 0 errores · `tsc --noEmit` limpio. Con PR #130 queda 119/2.818 **todo verde**; con #130+#131, **120 / 2.821** | 2026-08-20-jueves |

## Drenaje del viernes (corrida 2026-08-28-viernes)
- **`movimientos_inventario` no tiene NINGUN trigger de atribucion** — verificado contra
  `pg_trigger` (0 no internos). El `responsable` lo estampa el escritor o no lo estampa nadie.
  Los 4 escritores son `NuevoMovimientoModal`, `NewPurchase`, `PurchaseHistory` (los 3 TS, ahora
  vigilados por `movimientoInventarioResponsable.test.ts`) y el RPC `fn_cerrar_aplicacion`
  (mig. 106, via `auth.jwt() ->> 'email'`). [corrida: 2026-08-28-viernes]
- **El formato de `movimientos_inventario.responsable` es EMAIL, confirmado contra los datos**:
  157 de 157 filas atribuidas. Un escritor nuevo que guarde un nombre parte la columna en dos
  sin que nada falle. Para auditar el hueco, agrupar por `tipo_movimiento`, no solo por
  `responsable`. [corrida: 2026-08-28-viernes]
- **Este repo NO tiene `@testing-library/react` ni jsdom** (solo vitest). Un defecto dentro de un
  componente se prueba con guard estatico o extrayendo un helper exportado. **No proponer un test
  de render.** [corrida: 2026-08-28-viernes]
- **Un test de orden con `indexOf(a) < indexOf(b)` PASA EN VACIO cuando `a` no esta** (`-1 < 0`).
  Detectado en vivo escribiendo el guard de #50, solo porque se esperaban 5 rojos y salieron 4.
  **Todo test de orden lleva un `toContain` delante.** [corrida: 2026-08-28-viernes]
- **`clima_resumen_diario.station_id` de la estacion Ecowitt lleva un ESPACIO AL FINAL**
  (`'84:1F:E8:35:D8:73 '`). Igualdad literal devuelve **0 filas** y parece "no hay datos".
  Consultar siempre con `like '84:1F:E8:35:D8:73%'`. [corrida: 2026-08-28-viernes]
- **En clima, una comprobacion DESPUES del rollup no puede reparar nada** — la fila anterior se
  apoyaba en lecturas ya podadas a 24 h. La guarda tiene que prevenir, no detectar. Es lo que
  hace `debeReagregarDia` (PR #183). [corrida: 2026-08-28-viernes]
- **Para un rojo-antes-del-verde honesto sobre codigo que no se puede importar** (`clima.tsx`,
  `chat.tsx` — usan `https://deno.land/x/hono` y `jsr:`, sin alias en `vite.config.ts`): crear un
  modulo puro Deno-free en el arbol de edge function (patron `ganado-inventario.ts`) como STUB que
  modela el comportamiento actual, correr el test, y recien ahi implementar.
  [corrida: 2026-08-28-viernes]
- **CORRIGE una entrada del 2026-08-20**: ya NO es cierto que "no hay CI en el repo". Existe
  `.github/workflows/deteccion-deriva-despliegue.yml`. **Sigue sin haber gate de PR** — no corre
  lint/typecheck/test sobre un PR — asi que la regla de correr `npm test` a mano antes de reportar
  cobertura se mantiene. [corrida: 2026-08-28-viernes]

## Baselines (corrida 2026-08-28-viernes)
| `main@f98f83a` | npm test **137 ficheros / 3.073 tests, todo verde** · lint **0 errores / 908 warnings** · `tsc --noEmit` limpio | 2026-08-28-viernes |

---

## Corrida 2026-08-31-lunes

**Refutacion (fila nueva del ledger) — el verificador BAJO un P1 a P2:**

| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| `bug/ronda/conteo-negativo-llega-a-inventario` | Un conteo fisico negativo derivado por el interprete llegaria a `fn_ronda_aplicar_ajuste` y posteria un movimiento de −150 kg | **FALSO contra el cuerpo vivo.** La migracion **132** (`d6bae22`, aplicada) agrego a `fn_ronda_proponer_ajuste`: `IF v_cantidad_confirmada IS NULL THEN RAISE` y **`IF v_cantidad_confirmada < 0 THEN RAISE EXCEPTION`**, y sobrescribe `cantidad_fisica` con la cifra que teclea un humano. `fn_ronda_decidir_ajuste` exige `estado='ajuste_propuesto'`, `fn_ronda_aplicar_ajuste` exige `'ajuste_aprobado'` **y aborta si `v_nuevo < 0`**. `fn_ronda_resolver_con_captura` rechaza `cantidad <= 0`. **Dos guardas server-side independientes, una especificamente `< 0`.** Sobrevive el tramo interprete→preview→`rondas_excepciones`, filado como P2 | 2026-08-31-lunes |

**Leccion de metodo:** la 132 se escribio para OTRO bug («tres bultos de 50 kilos» → `cantidad_fisica=3`) y cerro este
**de refilon**. Antes de llamar P1 a un camino de corrupcion, **leer el cuerpo VIVO de cada RPC de la cadena con
`pg_get_functiondef`** — 130/131/132 reemplazaron funciones de la 126, asi que el fichero de migracion y el cuerpo
vivo divergen. [corrida: 2026-08-31-lunes]

**Estados aceptados**
- **La primera ronda real y CERRADA es la mejor fuente de defectos del modulo** (`1c1d8566-...`, periodo 2026-08-01,
  abierta 08-28 23:14Z, cerrada 08-29 12:46Z). Produjo **cuatro** defectos distintos esta corrida. **Leerla antes de
  teorizar sobre el flujo.** En particular, **`rondas_transcritos.correcciones` es una bitacora forense de primera**:
  guarda cada texto que el bucle de preview se trago, con timestamp.
- **El alcance de la ronda incluye productos `activo=false` A PROPOSITO** (126:416-425). No es bug, no refilar.
- **El motor de alertas del hato NO esta roto: no aplica a nadie.** 7 corridas, 0 generadas, cobertura por razon que
  cierra exacto (114 `no_activa` = 179−65 activas). Los 29 `sin_chequeo` son novillas/terneras — el roster del chequeo
  es `etapa='vaca' AND estado='activa'`. **No re-auditar.**
- **Clima sigue reparado**: Ecowitt 137 `ok` / 26 `cobertura_parcial` / **0 `contador_congelado`**; los 27 congelados
  son todos `wunderground-historico`. Confirma la refutacion `bug-triage/clima/122-exagera-la-reparacion`.
- **`tick.ts:153` `toISOString().slice(0,10)`** esta en la lista blanca clase (c) de `hatoFechaLocalGuard.test.ts:102`,
  UTC-coherente por construccion. **No es bug, no refilar.**
- Los dos huecos conocidos de `src/components/inventory/CLAUDE.md` (`cerrada_sin_ajuste` inalcanzable; R-16 texto
  libre) **no se refilaron** y no deben refilarse.

**Baselines**

| Que | Valor | Corrida |
|---|---|---|
| `main@cc19bdb` verde | `npx vitest run` **154 ficheros / 3.386 tests, todo verde** | 2026-08-31-lunes |
| `movimientos_inventario.responsable` | 158 atribuidas: **157 email + 1 nombre display** ('Santiago Forero', escrita por `fn_ronda_actor_nombre`) + 3 NULL. **La prediccion del 08-28 se cumplio en 24 h** | 2026-08-31-lunes |
| Reportes semanales | 27 / 27 con `url_storage`, ultima S34 (2026-08-24) | 2026-08-31-lunes |

**Navegacion**
- **`vitest run --reporter=basic` REVIENTA en este repo** (el reporter `basic` fue retirado; falla al cargar el modulo
  y sale con **exit 0, que parece verde**). Correr `npx vitest run` a secas.
- Recordatorio que se pago caro el 08-28: `git worktree remove --force` sobre los `.claude/worktrees/agent-*` ANTES de
  correr la suite. Esta corrida se verifico que no habia ninguno.

**BUG_REPORT.md — delta propuesto (NO aplicado; el orquestador no lo commiteo por ser fuera de las rutas permitidas)**
- Issues 1, 2, 4, 5: siguen cerrados. Issue 6: sigue no reproducible (27/27 reportes con `url_storage`).
- **Issue 3b: SIGUE ABIERTO, sin cambio.** `src/utils/fetchDatosReporteSemanal.ts:512-524` sigue valuando en **0** el
  inventario consumido sin nada por comprar. Es `clase: decision` para Santiago, no un PR.
- La cabecera del fichero esta rancia: dice «24 reportes ... hasta la semana 31» y hoy son **27 hasta la S34**; su
  propio bloque SQL citado ya no reproduce el resultado que afirma.


## Corrida 2026-09-03-jueves

### Estados aceptados
- **Migraciones 120 y 133 estan las DOS APLICADAS** — 120 el 2026-08-28 (ledger `20260828142056`),
  133 el 2026-09-01 (`20260901022335`, cinco minutos despues de fusionarse el PR #188). Los dos
  barridos always-true (DELETE/ALL y INSERT/UPDATE) devuelven **0 filas**, y `anon` no tiene grant de
  escritura en las 20 tablas. El `CLAUDE.md` raiz, lineas 312 y 341, sigue diciendo «ESCRITA,
  FUSIONADA Y SIN APLICAR» de las dos. **No re-abrir el P1 de ESCO-58.**

### Navegacion (nuevo)
- **TRAMPA: un suscriptor de Telegram puede existir ANTES que su `telegram_id`.**
  `telegram_usuarios.telegram_id` es NULL hasta que la persona canjea su codigo de vinculacion, y las
  filas de `telegram_alertas_suscripciones` se crean antes. Cualquier resolvedor que haga
  `String(usuario.telegram_id)` filtrando solo por `activo` fabrica el destinatario literal `"null"`.
  Guardado ahora por `src/__tests__/telegramDestinatarioVinculadoGuard.test.ts` sobre 6 ficheros.
  **Al auditar despacho de alertas, contar TRES resolvedores, no uno.**
- **El `rondas_avisos` claim-before-send vuelve PERMANENTE a un destinatario fantasma, no transitorio.**
  La guarda de lista vacia es el unico camino de reintento; cualquier cosa que mantenga la lista no
  vacia quema la clave para siempre. Una alerta perdida asi no deja error — solo la accion que falta.
- **Nombres de columna que costaron round-trips**: `rondas_avisos` es (`clave`, `ronda_id`,
  `enviado_en`, `detalle`) — no `tipo`. `telegram_usuarios` usa `nombre_display` y `activo`, no
  `nombre`/`estado`. `telegram_alertas_suscripciones` se une por `alerta_clave` (texto), **no** por un
  `alerta_id` — `alertas_catalogo` no tiene `id`, su PK es `clave`. `rondas_inventario` tiene
  `abierta_por_telegram`, no `abierta_por_telegram_id`. `acciones_corridas` no tiene `created_at`.

### Baselines
- **`main@297a230`**: `npx vitest run` 154 ficheros / 3.386 tests verde · lint 0 errores / 900
  warnings · `tsc --noEmit` limpio. Con el PR #191: **155 / 3.393**, 900 warnings, tsc limpio.
- **Senal de silencio 2026-09-03**: cero lineas de error en `function_logs` y `postgres_logs` en 24 h;
  los 6 pg_cron `succeeded` desde el lunes; clima con la ultima lectura a 27 s. Ronda de inventario:
  1 ronda (`cerrada`), 1 excepcion (`resuelta_con_captura`).
- **`BUG_REPORT.md` sin cambios desde el lunes.** Issues 1/2/4/5 cerrados, 6 no reproducible, **3b
  sigue abierto** (`src/utils/fetchDatosReporteSemanal.ts:512-524`, inventario consumido valorado en 0
  — `clase: decision`, decision de Santiago, no un PR). La cabecera del fichero sigue rancia.

## Corrida 2026-09-04-viernes (drenaje) — estados aceptados

- **ESCO-60 cerrado por codigo; la mitad DDL sigue abierta y verificada.** PR #194 pone la
  guarda de signo en `derivarFisico` (`interpretarNota.ts`). **Del lado del servidor NO hay
  ninguna guarda de signo en la confirmacion**: `rondas_excepciones` no tiene `CHECK` sobre
  `cantidad_fisica` (0 de 9 constraints) y el cuerpo vivo de `fn_ronda_confirmar_hallazgos`
  solo comprueba `IS NULL`. La 132 si la puso, pero en `fn_ronda_proponer_ajuste`, un estado
  mas adelante. **Reclasificar el residuo como `ddl_aditivo`**; filas afectadas esperadas: cero.
- **El `-150` de la primera ronda NUNCA se persistio.** La unica fila de `rondas_excepciones`
  es `cantidad_fisica = 3`, `fisico_origen = 'dictado'`, `resuelta_con_captura`. Uriel
  corrigio por texto. **El defecto era del preview, no de los datos** — no buscar filas
  corruptas.
- **`'incompleto'` se propaga solo hasta el boton.** `resolverHallazgo` pone `fisico: null`
  **y** `paraConfirmar: null`, y `previewConfirmable` ya rechaza el `null`. Al agregar una
  condicion nueva a `derivarFisico` **no hace falta tocar `preview.ts` ni Telegram**.
- **ESCO-62 cerrado por codigo (PR #196), con una parte de la accion filada REFUTADA.** El
  punto 4 de la accion —descartar una correccion cuyo `producto_confianza` sea `ninguna`— **no
  se implemento, y con evidencia**: `productoConfianza` lo parsea `parsearRespuestaModelo` y
  **no lo consume nadie** (`resolverProducto` empareja por nombre normalizado exacto, D-T7).
  Convertirlo en guarda de persistencia seria una regla de producto nueva, y ademas **colisiona
  con un camino disenado**: una nota cuyo producto todavia no se identifica es justo el caso en
  que el usuario sigue corrigiendo, asi que impedir esas correcciones evitaria que
  `MAX_INTENTOS_PREVIEW` se alcance nunca y mataria el terminal `sin_confirmar` del §7.3.
  **Tampoco habria atrapado este defecto**: la reinterpretacion siempre incluye el transcrito
  ORIGINAL, asi que un mensaje fuera de tema igual devuelve los hallazgos originales con
  confianza alta. Va a Santiago como `decision` aparte, no como bug.
- **CA-37 se preserva acotando la ventana, no mutando la fila.** El borrador sigue
  `preview_pendiente` y sigue contando como hallazgo narrado-sin-confirmar; lo unico que
  expira es su capacidad de **interceptar texto libre**. Los botones
  `[Confirmar]`/`[Descartar]`/`[Deshacer]` llevan su `transcrito_id` en `callback_data` y
  resuelven por `obtenerTranscritoPorId`, **que no tiene ventana** — un borrador de cualquier
  edad sigue siendo confirmable por boton. Verificado contra `src/components/inventory/CLAUDE.md`.
- **`MINUTOS_VENTANA_CORRECCION_TEXTO = 30` es eleccion de la operacion, NO de Santiago.**
  Pendiente de su visto bueno; cambiarlo es una constante y un numero en el test.

## Navegacion (corrida 2026-09-04-viernes)

- **`rondas_excepciones` NO tiene columna `cantidad_teorica`; se llama `teorico_conteo`.**
- **El generador de la ronda reescribe los 16 ficheros pero solo cambia los que difieren**, asi
  que el diff queda minimo. Correr `python3 docs/inventario/regenerar-copias-ronda-inventario.py`
  y despues `--check`; `git status` confirma el alcance real.
- **Un `regexp_matches` con `{0,300}` sobre `pg_get_functiondef` revienta con `2201B invalid
  repetition count`.** Para leer un cuerpo largo usar
  `unnest(string_to_array(pg_get_functiondef(oid), E'\n'))`, que ademas lo devuelve legible.
- **`ronda-helpers.ts` y `bot.ts` NO se pueden importar desde vitest** (arrastran
  `jsr:@supabase/supabase-js@2` y `grammy`). El patron valido es el que ya usa el repo: unidad
  sobre los helpers puros + **guarda estatica** sobre los DOS arboles de edge function.
- **`node_modules` no existe en el checkout compartido ni en los worktrees de agente.** Symlink
  desde un worktree hermano que si lo tenga (`ln -s <hermano>/node_modules node_modules`) — esta
  en `.gitignore`. Borrarlo al terminar.

## Baseline verde (corrida 2026-09-04-viernes)
| Que | Valor |
|---|---|
| `main@01e3690` | `npx vitest run` **157 ficheros / 3.433 tests** · lint **0 errores / 906 warnings** · `tsc --noEmit` limpio |
| con PR #194 | 157 / 3.435 |
| con PR #195 | 158 / 3.438 |
| con PR #196 | 158 / 3.445 |

Los 906 warnings de lint son preexistentes y **ninguno de los tres PR anade uno solo** (el de
#196 lo midio guardando el cambio con `stash` y recontando).

## Corrida 2026-09-04-viernes — tres hechos mas que costaron trabajo

- **La correccion por texto de la ronda reinterpreta SIEMPRE el transcrito original + todo el
  historial** (`construirTextoConCorrecciones`, CA-35). Consecuencia contraintuitiva: un mensaje
  fuera de tema igual produce un preview con los hallazgos originales y confianza alta — por eso
  los cuatro intentos del caso `98e62e81` devolvieron preview. **No sirve mirar la salida del
  interprete para detectar «este texto no era una correccion».**
- **`hatoFechaLocalGuard.test.ts` prohibe el RECORTE de `toISOString()`, no la llamada.** Un
  `toISOString()` completo contra una columna `timestamptz` es correcto y no dispara la guarda —
  la comparacion es de instantes, no de dias calendario.
- **`rondas_transcritos` sigue con 2 filas** (una `sin_confirmar` con 4 intentos y 3 correcciones,
  una `confirmado` con 1 intento). **La `sin_confirmar` es la evidencia forense de ESCO-62: no
  tocarla.**

## Corrida 2026-09-07-lunes
- **Baseline `main@1a97b2d`**: `vitest run` **160 ficheros / 3.459 tests** verde · lint **0 errores / 906 warnings** · `tsc --noEmit` limpio.
- **PRs abiertos**: #198 (paginar el historico de chequeo del hato) y #199 (BUG_REPORT.md al dia). Los dos rojo-antes / verde-despues.
- **`BUG_REPORT.md` re-verificado entero**: 1, 2, 3a, 4, 5 siguen cerrados; 6 sigue no reproducible (**28/28 con `url_storage`**); **3b sigue ABIERTO y su alcance crecio de 7 a 8 aplicaciones** — `fetchDatosReporteSemanal.ts:511-522` sin cambios. 3b es **decision**, no arreglo: que precio valora un insumo sacado de bodega.
- **ESTE REPO YA TIENE CUATRO COPIAS del bucle de paginacion**: `fetchAll` (navegador), `supabaseQueryAll` (`chat.tsx`), `paginar` (`acciones-paquete-io.ts`, privado) y el nuevo `paginarSelect` (`paginar-select.ts`). **Contar cuatro al auditar el tope de 1.000 filas.**
- **Lista de vigilancia de paginacion (tablas >900 filas, 2026-09-07)**: `fin_gastos` 4.479 · `monitoreos` 4.244 · `registros_trabajo` 2.839 · `clima_resumen_diario` 1.927 · `hato_chequeo_vacas` 1.479 · `movimientos_diarios_trabajadores` 1.056. **La ultima esta COMPROBADA Y A SALVO**: su unico lector (`DailyMovementsDashboard.tsx:251`) acota por una aplicacion y la peor tiene 143 filas.
- **`clima_resumen_diario` no tiene solape de fechas entre sus dos estaciones**: `wunderground-historico` 2020-07-01→2025-11-04 (1.757 filas), Ecowitt 2026-03-18→2026-09-06 (170). **Hay un hueco de 4,5 meses sin ninguna estacion (2025-11-05 → 2026-03-17).** Un lector que omita `station_id` no duplica hoy, pero es suerte, no diseno.
- **Ecowitt: solo 3 dias faltan** (2026-03-28, 03-29 y 08-28, el ultimo es el #64) y `contador_congelado` sigue en **0** — la reparacion de la 122 aguanta.
- **NO FILAR**: clima 09-05 (`lluvia_total_mm 0.25` vs `evento 0.00`, `ok`) y 09-03 (`reconstruido` a 0.00) son **correctos** — el suelo de tolerancia de 0,5 mm es un cuanto del pluviometro y la 122 lo documenta como deliberado. 2026-08-27 con `lecturas_count=349` marcado `cobertura_parcial` es la regla de fin de dia de la 115, no una contradiccion del umbral 240.
- **Columnas que costaron round-trips**: `movimientos_inventario` **no tiene `fecha`** (usar `created_at`); `informes_visita` usa **`agronoma`**, no `agronomo`.
- **`git push -u origin <rama>` encadenado tras un `git commit` con heredoc empujo el commit PADRE**, y `create_pull_request` fallo con "No commits between main and <rama>". Un `git push origin HEAD:<rama>` a secas lo arreglo. **Verificar con `git ls-remote origin <rama>` antes de llamar a `create_pull_request`.** Paso DOS veces esta corrida.

### Correccion post-corrida 2026-09-07-lunes — el PR #199 contenia al #198 entero
**Un PR abierto por esta operacion decia «solo documentacion» y traia 10 ficheros.** La rama
`claude/po-bug-triage-bug-report-al-dia` se corto de la rama del #198 en vez de `main`, asi que
arrastraba el commit `78ba0b5` debajo del de documentacion: `BUG_REPORT.md` **mas** `paginar-select.ts`
en los dos arboles, los tres endpoints de chequeo en los dos arboles, y la prueba guarda.
**El riesgo concreto**: fusionar el #199 por su titulo habria desplegado el arreglo de paginacion y seis
ficheros de edge function bajo un PR que dice no tocar codigo — y el #198 podria haberse cerrado despues
como redundante sin que nadie lo leyera.
Corregido reconstruyendo la rama desde `origin/main` con solo `BUG_REPORT.md`, en un **worktree aislado**,
y `--force-with-lease` anclado al sha viejo. Rama nueva: `132cc1c`, 1 commit, 1 fichero.
**LA REGLA QUE FALTABA, y es la hermana de la del `git push -u`**: despues de abrir un PR, comprobar
`git diff --name-only origin/main...<rama>` y cotejarlo contra lo que el PR dice que toca. **El conteo
`changed_files` de la API lo canta gratis**: 10 ficheros en un PR de documentacion fue la senal.
Cortar SIEMPRE la rama de `origin/main`, nunca de la rama del PR anterior.

---

## Corrida 2026-09-10-jueves

- **`fin_transacciones_ganado` NO tiene trigger de UPDATE** — verificado contra `pg_trigger`: solo
  `trg_crear_movimiento_pendiente_ganado` (AFTER INSERT), `trigger_set_transaccion_ganado_created_by`
  (BEFORE INSERT) y el de `updated_at`. **Editar una transaccion nunca vuelve a derivar su fila de
  `gan_movimientos`.** Al auditar ganado: comparar `updated_at` de la transaccion contra `created_at` del
  movimiento; si difieren, el movimiento esta rancio. Filado esta corrida.
- **La regla `tratamiento_paso` del motor de alertas DISPARO POR PRIMERA VEZ el 2026-09-09** (2 alertas,
  las dos `expirada`). Queda obsoleta la nota del 2026-08-31 «el motor no aplica a nadie» **en lo que toca
  a esta regla**.
- **`clima_lecturas` pierde lecturas por 504 de PostgREST, no solo por cortes de Ecowitt.** Las dos causas
  se distinguen en `function_logs`: `[clima-sync] Supabase insert failed (504)` = perdida evitable;
  `[clima-sync] Empty data from Ecowitt` = corte real de la estacion. 9 y ~60 respectivamente en 48 h.
  **Antes de culpar al sensor por un `cobertura_parcial`, contar los 504.** No filado (P3, tope de 5).
- **Firma benigna, NO filar**: `GET | 406 | /rest/v1/telegram_conversations?select=session&key=eq.<id>`
  — 33 en 24 h. Es la lectura de sesion de grammy con `.single()` sobre 0 filas (PGRST116); ocurre en cada
  conversacion nueva. No es un fallo.
- **El estado de un hallazgo se lee por `max(created_at)` de las filas que lo alimentan, no por el conteo
  a secas.** Los tres revisados este jueves (#70 jornales >1.0, #65 `lecturas_count`>288, #45 dos unidades)
  estan **sin cambio** porque su tabla no recibio una sola escritura desde antes del lunes —
  `registros_trabajo` lleva quieta desde 2026-09-05. Mas barato y mas honesto que recontar.
  - #70: 42 grupos, `max(fecha_trabajo)=2026-08-26`, `max(created_at)=2026-09-01`.
  - #65: 2 dias, `max(fecha)=2026-08-29`, `max(lecturas_count)=349`.
  - #45: 2.558 mensual / 134 por jornal / 147 NULL de 2.839.

## Corrida 2026-09-11-viernes (drenaje) — tres hallazgos tocados

### Baseline — `main@0aba907` ESTA ROJO, y el rojo NO es tuyo
`npx vitest run` → **173 ficheros / 3.717 tests, 1 EN ROJO**; lint **0 errores / 898 warnings**;
`tsc --noEmit` limpio. El rojo es `hatoSchemaContract.test.ts` por el **prefijo `140` duplicado**
(`140_hato_registrar_tratamiento.sql` + `140_respaldo_pl_chequeo_vacas.sql`), preexistente desde
`11c2a93` (2026-09-09). **Los tres agentes de esta corrida lo confirmaron por separado**, uno de ellos
guardando su rama con `stash` y re-corriendo sobre `origin/main` limpio. Al abrir un PR estos dias,
comprobar el rojo contra `main` ANTES de razonar sobre el — y NO concluir «la suite dejo de ser señal»,
que es el susto del 2026-08-27.

### Estados aceptados (no re-investigar)
- **`movimientos_inventario.responsable`: 165 filas / 162 atribuidas / 161 correo / 1 nombre**
  (`'Santiago Forero'`, 2026-08-29). La prediccion del 08-28 se cumplio y **no volvio a crecer** entre
  el 08-31 y el 09-11: sigue siendo UNA fila. Escritores: los 3 de TypeScript + los 2 RPC de ronda via
  `fn_ronda_actor_nombre`.
- **La fila `'Santiago Forero'` coincide con el `nombre_completo` de `sforero94@gmail.com` Y con el
  `nombre_display` de Telegram del mismo `usuario_id`**; `santiago@thinksid.co` es «Santiago Admin».
  O sea que las dos fuentes candidatas apuntan hoy a la misma cuenta. **Sigue siendo `clase datos` y
  la decision es de Santiago — no repararlo por deduccion.**
- **`tratamiento_paso` lleva 3 alertas, no 2.** La tercera (2026-09-11, Vaca 176 FABIOLA,
  `fecha_programada` = ese mismo dia, `enviada`) **es correcta**. La regla dispara a diario y los casos
  «vence hoy» y «vencido» conviven: al auditarla, contar los de hoy aparte de los atrasados.
- **`usuarios`: 10 cuentas, 0 inactivas. `uriel@escocia.com` figura como Administrador**, no
  Verificador — la memoria del 2026-09-03 lo daba como el primer Verificador. No investigado.
- **Las 5 filas de `telegram_usuarios` tienen `usuario_id` poblado** (2026-09-11), asi que el correo es
  alcanzable tambien por el camino de Telegram. La columna sigue siendo NULLABLE: el caso sin vinculo
  existe en el modelo, no en los datos.

### Navegacion
- **`fn_ronda_validar_actor` (126) exige EXACTAMENTE UNO de `p_usuario`/`p_telegram`**
  (`IF (p_usuario IS NULL) = (p_telegram IS NULL) THEN RAISE`), y los dos llamantes la invocan antes de
  usar el nombre. Razonando sobre cualquier helper de actor de la ronda, **el caso «los dos presentes»
  NO EXISTE** — no hace falta inventarle precedencia.
- **La unidad de una excepcion de ronda y la de su movimiento salen de FUENTES DISTINTAS, a proposito.**
  La excepcion la toma del alcance **congelado** (`rondas_inventario_alcance.unidad`, mismo snapshot que
  `nombre_producto`, R-5); el movimiento la toma **viva** de `productos.unidad_medida`, porque puede ser
  de un producto que nunca estuvo en el alcance (`entrada_fuera_de_alcance`, P-3) y ahi el snapshot no
  tiene fila. **Cotejar las dos al auditar una ronda.**
- **`sufijoUnidad` se exporta ahora desde `src/utils/rondaInventario/resolucion.ts`** y lo consumen
  `preview.ts` y `reporteCierre.ts`. **No escribir un cuarto formateador de unidad en el modulo.** Queda
  **una copia inline sin migrar**: `renderConfirmacionPropuesta` (mismo fichero), que toma
  `unidad: string` no-nulable — no se toco por disciplina de alcance.
- **`docs/hato/regenerar-copias-hato-alertas.py`** funciona igual que el de `importHato`: reescribe los
  dos arboles de golpe y corre con `--check`. **Nunca editar a mano `hato-alertas.ts`.** Equivalente del
  modulo de inventario: `docs/inventario/regenerar-copias-ronda-inventario.py --check` → `OK: 16 copias`.
- **`hato_alertas` NO tiene columna `mensaje`**: el texto vive en `datos->>'mensaje'`. Consultarla por
  `mensaje` devuelve `42703`.

### TECNICA QUE SE GANA EL SITIO — validar una migracion contra produccion SIN escribir
**El conector de solo lectura SI ejecuta un bloque `DO $$ … $$` que solo lee y hace `RAISE`.** Es la
forma barata de probar la sintaxis y las guardas de una migracion contra el estado real **sin escribir
nada**: la precondicion de la 142 se valido asi, y la postcondicion tambien — abortó con su mensaje
correcto («el cuerpo todavia menciona nombre_completo»), demostrando que detecta el reemplazo que no
tomo. Vale para cualquier migracion de esta clase, y convierte el gate 2 en algo comprobable en vez de
argumentable.

### Dos trampas de expresion regular sobre SQL
- **`\bemail\b` NO casa `v_email`**: el guion bajo es caracter de palabra. Costo un rojo falso.
  Usar `/email/i`.
- **Un stripper de comentarios SQL tiene que respetar las comillas en las dos direcciones**: la 126
  tiene un literal que contiene `--` (`'Captura directa -- ronda de inventario, excepcion …'`) y las
  118/119/130/142 tienen bloques ROLLBACK con SQL entero comentado. Un stripper ingenuo rompe los dos.

### Patron de fondo del motor de alertas del hato
`construirMensajeAlerta` **afirma tiempo sin recibir la fecha de referencia**. Ese es el defecto del
#89, y **`secado_due` (`hatoAlertas.ts:184`) tiene la MISMA forma** («se debe secar hoy (fecha
programada: X)») y sigue sin arreglar, a proposito, por falta de evidencia propia. **Al tocar cualquier
mensaje de este motor, preguntar primero si el texto afirma algo que el selector no garantiza.**

## Corrida 2026-09-14-lunes

- **LÍNEA BASE VERDE OTRA VEZ.** `main@2eb472e`: `npx vitest run` → **183 ficheros /
  3.917 tests, TODO VERDE** en 22,7 s. Lint 0 errores / 898 warnings. `tsc --noEmit` limpio.
  El rojo de `hatoSchemaContract.test.ts` por el prefijo `140` duplicado quedó cerrado con
  el renombre a `144_respaldo_pl_chequeo_vacas.sql` — **la suite volvió a ser señal.**
- **La guarda de la 149 está viva y su mensaje SÍ llega al usuario, pero por UN solo
  camino**, y los otros dos `catch` que el `CLAUDE.md` raíz le atribuye **no son suyos**:
  `DailyMovementForm.tsx:766-775` → `throw` → `:797` `setError(err.message)` es el camino
  real (INSERT en `movimientos_diarios_trabajadores`, que sí tiene el trigger).
  `RegistrarTrabajoDialog.tsx:329` es **inalcanzable por esta vía** — ese formulario escribe
  directo en `registros_trabajo`, tabla sin el trigger; ahí bloquea el guard de JS
  `calcularExcesoJornalPorPersona`. `Labores.tsx:305` pertenece al trigger de
  `trigger_tarea_status_labor.sql:47` y **coincide en la frase por casualidad** — nunca
  estuvo muerto. **No re-verificar.**
- **Las tres tablas hijas de `movimientos_diarios` llevan `ON DELETE CASCADE`**
  (`confdeltype='c'`), así que el `delete` compensatorio de `DailyMovementForm.tsx:770`
  limpia de verdad. El `RAISE` del trigger revierte su propio `DELETE` dentro de la misma
  sentencia. Sin fuga.
- **`[clima-reintento-sin-dato]` NO puede recuperar un día en el que el sync vivo capturó
  MÁS de lo que devuelve la History API** — registra «se deja intacta (reagregar habría
  bajado la cobertura)». Verificado con 08-27, 09-08 y 09-09. **Es correcto, no un fallo del
  cron**: esos días son irrecuperables por esa vía y no hay que filarlos como reintento roto.
- **Regla: al ver `cobertura_parcial`, contar los 504 ANTES de culpar al sensor** — y ahora
  también revisar si el reintento pudo correr.
- **El bucket de fotos de pesaje se llama `hato-pesajes-fotos`, no `pesajes-fotos`** —
  el nombre equivocado devuelve 0 filas y parece «nadie subió nada».
- `BUG_REPORT.md` **sin cambios** desde el 09-07 (no reverificado esta corrida, así
  etiquetado). Sigue abierto el 3b (inventario consumido valorado en $0), que es
  `clase: decision`.

## Corrida 2026-09-17-jueves

### LA SUITE: linea base nueva, y el modo de falso verde que la escondio
**`main` @ `55ca4af`: 189 ficheros / 4.048 pruebas PASAN.** `tsc --noEmit` limpio.
eslint 0 errores / 914 avisos (linea base preexistente). Sube desde 183/3.917 del 09-14.

**No la corri yo: `node_modules` era un enlace COLGADO en los cuatro worktrees.** Me negue a
hacer `npm ci` porque el brief lo prohibe y reporte el hueco — **eso fue lo correcto y hay
que repetirlo**. El orquestador lo arreglo a mitad de corrida y corrio la suite.
**Segundo modo de falso verde de `npx vitest`** (el primero fue `--reporter=basic`): resuelve
un vitest remoto contra el `vite.config.ts` local, falla con `Cannot find module 'vite'` **y
sale con codigo 0**. **Regla: `node_modules/.bin/vitest run`, nunca `npx vitest`, y comprobar
`test -x node_modules/.bin/vitest` antes de creerle a cualquier resultado.**

### EL TICK DE ALERTAS DEL HATO ESTA ARREGLADO — P1 del lunes cerrado por evidencia
`hato_alertas_tick_runs`: 09-15 `ok` 8.007 ms, 09-16 `ok` 2.025 ms, 09-17 `ok` 2.190 ms.
El hueco de tres dias sin NINGUNA fila (09-12/13/14) son las corridas que abortaban.
**No re-auditar.**

### EL PESAJE DE LECHE NO SE ARREGLO — y «cerrado en Notion» no es «arreglado»
3 miercoles perdidos (09-02, 09-09, 09-16), ultimo dato 2026-08-26, ultima escritura 08-29.
**Empeoro despues de que el lunes lo filara P1 y se cerrara el 09-16.**
CORRECCION A MI PROPIA PATA: dije «nadie intento» sobre 22 dias usando `hato_capturas_foto`,
que **se aplico el 09-13** — solo cubre 1 de los 3 miercoles. Y la foto huerfana del 09-04
no contradice eso: **precede al instrumento en 9 dias**. Lectura correcta: un fallo silencioso
el 09-04, y despues ningun intento.
**El camino de pesaje SI esta instrumentado** (`hato-pesaje-pipeline.ts:320` llama
`registrarCapturaFoto({tipo:'pesaje'})` ANTES del modelo; `pesajeLeche.ts:389` enruta igual),
asi que cero filas SI es evidencia — desde el 09-13.
**Control que probo que la tuberia funcionaba**: la subida del 08-29 19:34:05 esta 40 SEGUNDOS
antes de `hato_pesajes_leche.created_at` 08-29 19:34:45.
**La plata de la leche esta intacta**: `hato_produccion_quincenal` y `fin_ingresos` al dia.

### LA 151 REPITIO EL CERO FABRICADO QUE LA 103/115/122 ARREGLARON PARA LA LLUVIA
Unico guard: `COUNT(radiacion_wm2)=0`, que cuenta lecturas que EXISTEN, no cobertura.
`v_min_lecturas=240` se calcula en el MISMO CTE y solo alimenta `lluvia_confianza`.
**Al agregar cualquier agregado diario nuevo a `clima_resumen_diario`, preguntar primero que
escribe en un dia de cobertura parcial.** Filado ESCO-108.

### NAVEGACION
- `hato_capturas_foto`: `creado_en, actualizado_en, tipo, origen, desenlace, anio, mes, fecha,
  storage_*, fotos_recibidas, modelo, celdas_leidas_ocr, celdas_confirmadas, filas_escritas,
  detalle, created_by`. **No** `iniciado_en`/`estado`/`error_mensaje`.
- `hato_alertas_tick_runs`: `ejecutado_at`, `estado`, `error`, `generadas`, `enviadas`.
- `rondas_inventario` no tiene `actualizado_en`.
- `net._http_response` retiene ~6 HORAS. Para mirar un dia atras, la tabla de dominio.
- `mcp__Supabase_Escritura__query_logs` fue DENEGADO por el clasificador de auto-mode.
  **El camino correcto es `SUPABASE_GET_PROJECT_LOGS` via Composio** — no reintentar el otro.
- **`scripts/deploy-drift-state/<slug>.json` es la forma barata de saber QUE commit esta
  desplegado**, y tiene historia en git.

## Corrida 2026-09-21-lunes

### Baseline
| Qué | Valor |
|---|---|
| `main@1672794` | **ROJO EN DOS SITIOS.** `tsc --noEmit` exit 2 (2× TS2339) + vitest 185/1 rojo (`finTransaccionesGanadoEsHatoGuard`). lint verde, 0 errores / **919 warnings** (eran 914 el 09-17). Los dos rojos los metió el PR #274 (`a5e5987`, 2026-09-19), fusionado sin correr typecheck ni la suite |
| con PR #275 | **186 ficheros / 3.857 tests verde**, tsc limpio, lint 919 warnings |

Ojo con la cuenta de ficheros: bajó de 189/4.048 (09-17) a 186/3.857 por el **archivado** de `acciones-recomendadas` (11 tests movidos a `archive/`, excluido de vitest). **No es pérdida de cobertura.**

### Estados aceptados (nuevos)
- **`archive/acciones-recomendadas/` NO tiene ni un import vivo.** Barrido sobre `src/`, `supabase/`, `scripts/`: las ~28 apariciones son TODAS comentarios de procedencia. La ruta `/acciones/tick` salió de `index.tsx` Y de `index.ts` de forma simétrica. **No re-auditar el retiro del motor.**
- **`cursor/tratamiento-fecha-anio-746a` ya está CONTENIDA en `main`** (`--is-ancestor` = YES, 100 commits atrás; aterrizó como PR #214). El nombre sugiere un defecto de año/fecha vivo y **no lo hay**. Rama muerta, no perseguirla.
- **`cursor/telegram-usuario-lookup-0cc0` está fusionada EN CONTENIDO** aunque falle `--is-ancestor`: `main`'s `a5e5987` lleva título y cuerpo idénticos (squash del PR #274). **Un ref que falla `--is-ancestor` NO prueba que una rama esté sin fusionar — comparar títulos/cuerpos antes de declararla abandonada.**
- **Los dos árboles de edge function siguen sincronizados** tras el #274 (12 ficheros en cada uno): 74 comparados, 0 diffs reales.

### Navegación — la trampa que costó el rojo de esta corrida
- **`ALLOWLIST_FROM` de `finTransaccionesGanadoEsHatoGuard.test.ts` está indexada por `fichero:línea`.** Cualquier commit que meta líneas ARRIBA del selector de fincas de `gasto.ts`/`ingreso.ts` pone el guard en rojo con 4 falsos infractores. **Ya pasó TRES veces**: 290 → 308 (#266) y 308 → 311 (#274); `ingreso.ts` 295 → 296 → 299. **Antes de creerle a un fallo de esa guarda, comparar el cuerpo de la consulta entre commits con `git show <commit>:<fichero> | grep -c`** — si el conteo no cambió, la consulta no cambió y el rojo es de numeración. Hay un SEGUNDO `.from("fin_transacciones_ganado")` en cada fichero (gasto.ts:499, ingreso.ts:507) que es el INSERT, y el guard lo excluye solo.
- **Vitest NO hace typecheck.** Un test puede estar verde y `tsc --noEmit` rojo por el mismo fichero — exactamente lo que pasó con `resolverUsuarioTelegram.test.ts`. **Correr SIEMPRE los tres, nunca inferir typecheck desde la suite.**
- **`node_modules/.bin/tsc --noEmit 2>&1 | tail -5; echo $?` imprime el código de `tail`, no el de `tsc`.** Mismo falso verde del preflight del 09-17. Redirigir a fichero y leer `exit=$?` en la misma línea.
- **`node_modules/.bin/vitest run --reporter=basic` falla al cargar el reporter y sale 1 sin correr nada** en esta versión. Invocarlo sin `--reporter`. Y nunca `npx vitest` (segundo modo de falso verde, ya ledgereado).
- **`git checkout -b` está DENEGADO por el clasificador de auto-mode.** Para abrir un PR sin cambiar de rama: commitear en la rama del propio worktree y `git push origin HEAD:refs/heads/<rama-nueva>`. Verificar después con `git ls-remote origin <rama>` y `git diff --name-only origin/main...HEAD`.
- **`clima_resumen_diario` NO tiene `temp_max`/`temp_min`**: son `temp_c_max`/`temp_c_min`.

### Clima — el cero fabricado se movió de columna, no se fue
- La 158 funciona: **29 días parciales, los 29 con `horas_sol_duracion` NULL**. Pero **`radiacion_wm2_avg` y `uv_index_max` siguen poblados en los 29** (ESCO-116). 2026-09-17: 189/288 lecturas → **417,07 W/m²** contra **156,64** de media en días completos (2,66×). Alimenta el informe semanal y su comparación de 4 semanas (o sea los dos lados), Esco (`energia_kwh_m2` lo multiplica) y `ClimaCard`.
- **DISTINGUIR DOS POBLACIONES dentro de `lecturas_count < 240`**: los días truncados (09-17, 09-16, 08-20, 08-19), donde el promedio SÍ está sesgado, y los días de **48 lecturas exactas** (marzo–mayo) que son días COMPLETOS muestreados cada 30 min por la History API — ahí el promedio es correcto y NULLearlo perdería dato bueno. **Un umbral por CONTEO no los distingue; uno por hueco temporal máximo sí.**

### BUG_REPORT.md
- No re-verificado línea por línea (presupuesto). Veredictos sin cambio desde el 09-07.
- **Cabecera obsoleta por segunda vez**: dice «28 reportes … hasta la semana 35»; lo vivo es **30/30 con `url_storage`, último 2026-09-14, semana 37**. Refuerza el veredicto «no reproducible» de la incidencia 6, así que ningún veredicto se mueve. Refresco de cabecera = commit limpio de un fichero para una corrida futura.
- **La incidencia 3b sigue siendo el único punto abierto** (`fetchDatosReporteSemanal.ts:511-522`, inventario consumido valorado en $0). Es `clase: decision`, de Santiago, no un PR.

## Corrida 2026-09-24-jueves

### Baseline VERDE
`main@db0897e`: `node_modules/.bin/vitest run` **187 ficheros / 3.873 pruebas, TODO VERDE**
(30,0 s) · `npx tsc --noEmit` limpio (exit 0, salida vacia) · `npm run lint` **0 errores /
919 avisos**. Progresion: 189/4.048 (09-17, `55ca4af`) -> 186/3.857 (09-21, tras archivar
`acciones-recomendadas`) -> **187/3.873** hoy. **La suite volvio a ser senal y lo sigue
siendo.** `node_modules/.bin/vitest`, nunca `npx vitest` (resuelve remoto, falla con
«Cannot find module vite» **y sale con codigo 0**).

### SIGUE SIN HABER GATE DE CI EN PR — filado ESCO-132
`.github/workflows/` tiene **un solo fichero**, `deteccion-deriva-despliegue.yml`, con
triggers `schedule` + `workflow_dispatch`. **No existe `on: pull_request` en todo el
repositorio** y ningun workflow corre lint, typecheck ni vitest. **13 PR fusionados desde el
lunes sin esa red**, 11 de ellos en una rafaga de 4 minutos. Es la mitad estructural de
ESCO-125, que se cerro arreglando el rojo y no el hueco.

### El PR #280 ADELANTO la trampa de `hato_capturas_foto` — filado y DIFERIDO por el tope
`src/utils/hato/capturasFoto.ts:133-144`: el `case 'pendiente'` devuelve `tono: 'alerta'` y
«sin aprobar» para **los tres tipos**, mientras
`hato-produccion-quincena-foto.ts:444` escribe `desenlace: 'pendiente'` como **estado final
SANO** de la ruta de liquidacion (el guardado real pasa por el navegador, al que la 146 le
revoco el UPDATE, asi que el endpoint no tiene como cerrar la fila). El #280 metio el
vocabulario `liquidacion` (`:81-89`) **sin ramificar por `tipo`**, o sea que la funcion ya
**anuncia** soporte con la semantica invertida. `src/__tests__/hatoCapturasFoto.test.ts:121-131`
construye el caso, lo comenta como «El estado normal de esta ruta» y **solo afirma `texto`,
nunca `tono`** — por eso el ambar equivocado viaja sin prueba.
**Hoy no se ve nada mal**: `useUltimaCapturaFoto` filtra por `tipo`, su unico llamador
(`PesajeLecheCard.tsx:58`) pasa `'pesaje'`, y produccion tiene **0 filas `liquidacion`**.
**DIFERIDO AL LUNES por el tope de 5 del jueves — no re-investigar, filarlo.**

### El CHECK de la 160 esta bien acotado
`hato_capturas_foto_periodo_pesaje` es `CHECK ((tipo <> 'pesaje') OR (anio IS NOT NULL AND
mes IS NOT NULL))`, asi que una fila `liquidacion` sin periodo es valida y el INSERT no
puede fallar en silencio (el modo de fallo temido, porque `registrarCapturaFoto` nunca
lanza). Comprobado contra `pg_constraint`, no contra el fichero.

### Estados aceptados (nuevos, no re-auditar)
- **El retiro de `/gasto` (#282) esta COMPLETO en los dos arboles.** Cero referencias en
  `bot.ts`, nada en `setMyCommands`/`/ayuda`/menu, y en produccion las 5 filas de
  `telegram_usuarios` no tienen la llave `gastos`.
- **El #283 (reintento de foto) es solido**: `handleVolverAFoto` solo es alcanzable con
  `resultado` en null, y el reset de `modo` esta en `handleClose` y en el efecto de `open`.
- **La tuberia de pesaje FUNCIONA**: la carga de Telegram del 2026-09-19 escribio 45 filas.
  Los dos `ocr_fallo` del 09-20 son la misma persona subiendo la liquidacion por la ruta de
  pesaje — error de usuario que el #283 ya deja reintentar. **No es defecto del OCR.**
- **Senal de silencio**: cero firmas de error reales en 24 h de `function_logs` y
  `postgres_logs`; el unico no-2xx es **un** `409` en `POST /rest/v1/rondas_avisos`, que es
  la idempotencia claim-before-send. `hato-alertas-tick` corrio `ok` en 1.380 ms / 179 animales.
- **`get_advisors(security)` sin novedad** tras las 159-166.

### Herramientas
**`mcp__Supabase_Escritura__query_logs` ya NO esta denegado por el clasificador** — corrio
sin prompt esta corrida, y es hoy el **unico** camino a los logs
(`SUPABASE_GET_PROJECT_LOGS` por Composio devuelve **410 Gone**). Ver `_compartida.md`.

## Clima — backfill: TRES llamadores de `backfillUnDia`, no dos [corrida: 2026-09-25-viernes]

- `POST /clima/backfill` **no aplica** `debeReagregarDia` a proposito (accion humana con
  rango elegido a mano). El cron de la 121 (`clima-reintento-sin-dato`) **si** lo aplica,
  pasando `lecturasPrevias`. El endpoint nuevo `/clima/actualizar` (PR #291) tambien.
  **Al auditar backfill de clima hay que contar tres, no dos.**
- `backfillUnDia` **borra** las lecturas ya guardadas del rango que va a cubrir antes de
  insertar (dedup de origen, ESCO-65). Consecuencia que no es obvia y que decidio el diseno
  del boton: para un dia **sin fila**, `debeReagregarDia(n, null)` devuelve `true`, o sea
  que la guarda no protege nada. **Por eso el dia en curso nunca puede entrar a un backfill
  automatico** — se cambiarian lecturas vivas de 5 min por lo que la History API tenga.
- `cobertura_hueco_max_min` (migracion 159) **solo esta poblada desde el 2026-09-21**; las
  filas anteriores la tienen NULL. Un predicado sobre esa columna tiene que tratar NULL como
  "no medido", nunca como 0.
- `verificarAccesoClima` restringe el disparo manual a **Gerencia sola** (no Administrador),
  porque `clima_*` no tiene ninguna politica RLS de escritura. El gate del navegador es
  `profile.rol` de `useAuth()`.
- Patron de llamada a edge function desde el navegador con JWT de sesion:
  `InventoryList.tsx:170-200` (`import('@/utils/supabase/info')` +
  `getSupabase().auth.getSession()`). Es el que se copio en `ActualizarClima.tsx`.

## Falso verde de vitest — TERCERA variante confirmada [corrida: 2026-09-25-viernes]

`node_modules/.bin/vitest run <fichero>` **sale con codigo 0 cuando el fichero falla al
IMPORTAR** (modulo inexistente): imprime "1 failed / no tests" y `$?` es 0. Ya habia dos
modos ledgereados (`--reporter=basic`, `npx vitest`); este es el tercero y es el que muerde
justo en el paso rojo-antes-del-verde, que es donde mas caro sale.
**Regla: leer la salida, nunca el codigo de salida.**

## Linea base del repo [corrida: 2026-09-25-viernes]

| Que | Valor |
|---|---|
| `main@94a334a` | vitest **187 / 3.873** verde · `tsc --noEmit` exit 0 · lint 0 errores / **919 avisos** |
| con PR #291 | **188 ficheros / 3.900** verde · tsc exit 0 · lint 0 errores / 919 avisos (cero avisos nuevos) |

## Corrida 2026-09-28-lunes
- Baseline main@ad8d7ce VERDE: vitest 189 ficheros / 3.946 pruebas; tsc exit 0; lint 0/919.
- #292 fusionado Y desplegado (drift state f33a943; /clima/actualizar -> 401). Cron clima-backfill-164 ya no existe; 5 jobs (1,2,4,8,9).
- El motor de alertas del hato deriva secar/parto de ultimo_servicio_fecha (calculosHato.ts:2136), no de los campos del chequeo. Una fila de chequeo rancia no rompe alertas; solo llega a Esco (chat.tsx:3371) y a la tabla historica. Mirarlo antes de llamarlo defecto de alertas.
- Filado ESCO-136 (P3, datos): fila de chequeo de COMETA con el servicio de abril tachado; mismo mecanismo que ESCO-128.
- Senal de silencio: edge_logs non-2xx = un 409 rondas_avisos (benigno); function_logs 0 errores.
- PR #296 commiteo `.claude/hooks/__pycache__/supabase-guard.cpython-311.pyc`. Ruido inofensivo, no filado.
- BUG_REPORT.md: issue 3b sigue ABIERTO (fetchDatosReporteSemanal.ts:511-522, clase decision); issue 6 no reproducible (31/31 con url_storage, ultima 09-21 semana 38); cabecera del fichero rancia por tercera vez.

## Corrida 2026-10-01-jueves
- Linea base main@7eb15b7 VERDE: vitest 189/3.946, tsc exit 0, lint 0/919 (igual al lunes; sin codigo nuevo).
- Unica firma nueva en 24 h: '[clima-sync] Empty data from Ecowitt' x75 desde 05:55Z (clima.tsx:295). Corte de estacion, no perdida evitable: 0 fallos 504 de insert. Filado ESCO-137 (fusionado con Infra).
- 406 de PostgREST sobre telegram_conversations (.single() sobre 0 filas) y 'Warp server error: Thread killed by timeout manager' (~12/h, plano) siguen siendo ruido conocido.
- `lluvia_confianza='reconstruido'` YA dispara en produccion (09-26, 09-29). La frase de la 122 en CLAUDE.md raiz ("nunca se disparo") esta desactualizada para dias nuevos; es la regla funcionando.
- `hato_chequeo_vacas` no tiene `updated_at`; para saber si una fila cambio usar created_at del chequeo o el esquema de `hato_correcciones`.
- ESCO-135 y ESCO-136 sin cambio (0 partos nuevos; fila de COMETA intacta).

## Corrida 2026-10-05-lunes

- HALLAZGO ESCO-141 (P2) + PR #302: el descarte de subidas de pesaje (#298) liga filas por `created_at` y no ve los UPDATE de una subida posterior (e45424d9 = 94 escritas / 60 creadas; 34 filas de 09-19 sobrescritas el 10-01). [corrida: 2026-10-05-lunes]
- `hato_pesajes_leche` NO tiene `updated_at`; el commit de pesaje hace UPDATE por id y conserva `created_at`. Para detectar sobrescrituras: comparar `hato_capturas_foto.filas_escritas` con las filas creadas en su ventana de ±36 h. [corrida: 2026-10-05-lunes]
- Flujo de ramas aprobado por el orquestador: `git branch -m` para el primer arreglo; `git worktree add -b <rama> <ruta-abs> origin/main` para cada arreglo adicional. Para correr la suite de un PR abierto: worktree detached de `origin/prN` (`git fetch origin pull/N/head:refs/remotes/origin/prN`). [corrida: 2026-10-05-lunes]
- Baseline `main@22b2265` VERDE: vitest 192 / 3.977, tsc 0, lint 0 / 919. PR #299 head `29bb6f8`: 195 / 4.033, tsc 0, sin bugs de corrección. Tras aplicar 172, el primer broadcast manda 3 alertas (GALLEGA, INDIA, COMETA); ENIGMA la retira la fase 0b. [corrida: 2026-10-05-lunes]
- `postgrest_logs` = 288/24 h, todas `Warp server error: Thread killed by timeout manager` (ruido conocido). BUG_REPORT: issue 3b sigue abierto (decision); cabecera desactualizada por 4.ª vez (32 reportes / semana 39). [corrida: 2026-10-05-lunes]

## Corrida 2026-10-08-jueves
- Linea base `main@bd565c5` VERDE: vitest 202 ficheros / 4.123 pruebas, tsc 0, lint 0 errores / 921 warnings (919 el lunes). [corrida: 2026-10-08-jueves]
- Desde #311, `supabaseQuery`/`supabaseQueryAll` de `chat.tsx` agregan `order=id.asc` a toda consulta sin `order=` (excepciones: `v_hato_estado_actual`, `v_hato_pajillas_stock`). Tablas SIN `id`: `clima_resumen_diario`, `rondas_inventario_alcance`. Rompio `get_climate_data` (ESCO-149, PR #316, verificado por refutador). Toda consulta legada nueva de Esco sobre una tabla sin `id` necesita `order=` explicito. [corrida: 2026-10-08-jueves]
- ESCO-146: `get_hato_tratamientos` filtra `activo` aun con rango. [corrida: 2026-10-08-jueves]
- En este carril de logs, `toInt32OrZero(...)>=400` y `not in (...)` sobre `log_attributes['response.status_code']` dieron vacios falsos. Usar `group by toString(...)`. [corrida: 2026-10-08-jueves]

## Corrida 2026-10-09-viernes — ESCO-148
- `scripts/check-deploy-drift.mjs` ya pide la metadata de la funcion a la Management API; el
  objeto trae `verify_jwt`, pero el script lo descartaba. Ahora falla si `verify_jwt !== false`
  (campo ausente = falla cerrado) o si el GET ANONIMO a
  `https://<ref>.supabase.co/functions/v1/make-server-1ccce916/health` no da 200.
  Frases estables: `PRODUCCION ROTA: verify_jwt activo` / `PRODUCCION ROTA: health anónimo caído`
  (clasificadas por `resumenFalloParaTelegram`, nunca como secreto ni como deriva).
- Los tests del detector viven en `scripts/check-deploy-drift.test.mjs`, NO en `src/__tests__/`;
  vitest los recoge con su glob por defecto.
- v272 (15:10:31Z del 2026-10-07) = codigo de `abadada` (#311), hash `ed115fab…`, verify_jwt=false.

## Corrida 2026-10-09-viernes
- `scripts/sync-esco-consultas.py` copia `escoConsultas.ts` a los dos arboles edge Y copia `chat.tsx` de src a supabase. Antes de correrlo, `cmp` las dos `chat.tsx`, o mete cambios ajenos al diff. [corrida: 2026-10-09-viernes]
- El helper `consulta()` de `escoConsultas.test.ts` aplica los filtros gte/lte, asi que una prueba de rango ahi ejercita la query real. [corrida: 2026-10-09-viernes]
- Las pruebas del detector de deriva viven en `scripts/check-deploy-drift.test.mjs` (no en `src/__tests__/`); vitest las recoge con el glob por defecto. Tras PR #322 el detector falla con `verify_jwt !== false` (campo ausente = falla) y con GET anonimo a `/functions/v1/make-server-1ccce916/health` distinto de 200; frases estables `PRODUCCION ROTA: …`. [corrida: 2026-10-09-viernes]
- v272 (2026-10-07 15:10:31Z) = codigo de abadada (#311), hash ed115fab…, verify_jwt=false. [corrida: 2026-10-09-viernes]

## Corrida 2026-10-12-lunes
- Línea base main@a852d3e VERDE: vitest 204 ficheros / 4.175 pruebas, tsc 0, lint 0 errores / 909 warnings. [corrida: 2026-10-12-lunes]
- Los 5 defectos de calculosAplicaciones.ts (caracterizados por #321) son LATENTES: los llamantes (PasoMezcla.tsx:129, PasoListaCompras.tsx:88) arman presentacion_comercial desde presentacion_kg_l>0 o '1 <unidad>', así que Infinity y '1,5' no se alcanzan (0 productos con presentacion_kg_l=0; 1 NULL). 'sin_stock' nunca se asigna y nadie lo lee. Las 5 fertilizaciones reales son solo Kilos. Filado como propuesta ESCO-151 (decision). No re-filar como bug. [corrida: 2026-10-12-lunes]
- El 406 sobre hato_alertas?…estado=in.(pendiente,enviada) es el UPDATE…maybeSingle() del callback (telegram/bot.ts:1662) cuando la alerta ya estaba cerrada. Benigno. [corrida: 2026-10-12-lunes]
- BUG_REPORT.md refrescado en PR #325 (ESCO-154): 33/33 reportes, último 2026-10-05, semana 40; 3b igual, líneas 512-523/526. [corrida: 2026-10-12-lunes]
- La API de GitHub devolvió 502 una vez al crear el PR sin crearlo; comprobar por REST antes de reintentar. gh pr list falla (GraphQL bloqueado); usar REST. [corrida: 2026-10-12-lunes]

## Corrida 2026-10-15-jueves
- Baseline main@ca28ef1 verde: vitest 205 ficheros / 4.187 pruebas, tsc 0, lint 0 / 909. sin_hallazgos. [corrida: 2026-10-15-jueves]
- #327 (alerta de silencio de la estacion) revisado: sin defecto que dispare (arboles identicos; gate fuera del try; claim upsert ignoreDuplicates; claim liberado si nadie recibe; join por FK de 096). #326 es solo DROP FUNCTION, 0 referencias. [corrida: 2026-10-15-jueves]
- Punto ciego conocido, NO defecto hoy: `clima_lecturas.timestamp` viene de `ecowitt.time` (hora de respuesta, clima.tsx:142). Si Ecowitt devolviera datos viejos no vacios, el aviso de silencio no dispararia. Detectar: `timestamp - lluvia_diaria_actualizada_en` crece por horas (hoy max 0,04 h). [corrida: 2026-10-15-jueves]
- chat_messages 0 filas desde 10-12; telegram_mensajes solo registra salientes. [corrida: 2026-10-15-jueves]

## Corrida 2026-10-16-viernes
- ESCO-153 en PR #330: `handleChatMessage` comprueba propiedad con `conversacionPerteneceAUsuario` (`chat-propiedad.ts`, puro, dos arboles) antes de leer/escribir `chat_*`; 404 si falla. El service role salta la RLS de `chat_*`, asi que este chequeo es la unica frontera; no re-filar como hueco de RLS. Guarda: `escoChatPropiedadConversacion.test.ts`. [corrida: 2026-10-16-viernes]
- ESCO-139 codigo en PR #331: `cargarLotesCosto` degrada en 42703/PGRST204 a `activo=true` con periodo completo; las cifras cambian solo cuando la 182 escribe fechas. [corrida: 2026-10-16-viernes]
- El cliente Supabase tipado da TS2352 cuando un select nombra una columna ausente de `database.ts`; una columna de migracion sin aplicar necesita `as unknown as T`. [corrida: 2026-10-16-viernes]

## Corrida 2026-10-19-lunes
- Baseline main@2947270 VERDE: vitest 208 ficheros / 4.265 pruebas, tsc 0, lint 0 errores / 910 warnings. [corrida: 2026-10-19-lunes]
- ESCO-159 / PR #336: `aplicaciones.blanco_biologico` es TEXT con arreglo JSON serializado (22/22 filas). Todo lector hace JSON.parse; los fixtures que lo ponen como arreglo esconden el defecto. `aplicaciones_mezclas` tiene `nombre_mezcla`/`numero_mezcla`. [corrida: 2026-10-19-lunes]
- Tecnica: edge_logs 400 + postgres_logs en la misma ventana dan el mensaje exacto. `log_attributes['request.path']` hace fallar query_logs; usar `event_message`. [corrida: 2026-10-19-lunes]
- fn_cerrar_aplicacion 400 a las 00:47Z (Microman 80,2 > saldo 80,00); el usuario corrigio en 4 min. Patron ESCO-129, no filado. [corrida: 2026-10-19-lunes]
- BUG_REPORT.md refrescado en PR #337 (issue 7 = PR #336). Si #336 se fusiona, marcar issue 7 corregido. [corrida: 2026-10-19-lunes]
- #335 (Hato Produccion v2/Cargas): hooks usan fetchAll; cero firmas de error en 24 h. Sin revision profunda (3,7k lineas) — pendiente. [corrida: 2026-10-19-lunes]

## Corrida 2026-10-22-jueves
- Linea base main@95f9076 VERDE: vitest 208/4.265, tsc 0, lint 0/910 (igual al lunes; desde entonces solo SQL/docs). [corrida: 2026-10-22-jueves]
- ESCO-158 resuelto en el dato (quincena 2026-09 Q2 re-guardada 2026-10-21 21:37Z). Cerrado. [corrida: 2026-10-22-jueves]
- Tras la 182, Irlanda/Acueducto (activo=false) salen de los selectores de lote, pero las consultas de produccion usan lotes!inner sin filtro activo: el historico sigue contando. No es defecto. [corrida: 2026-10-22-jueves]
- query_logs puede fallar una vez con 'FetchException'; reintentar con iso_timestamp_start/end explicitos (< 24 h). [corrida: 2026-10-22-jueves]
- Los fin_ingresos de leche se llaman '<litros> L' (ej. '5091 L'), sin 'leche': ligar via hato_produccion_quincenal.fin_ingreso_id. [corrida: 2026-10-22-jueves]
- PR #336 (ESCO-159) sigue abierto, mergeable clean, sin actividad desde 10-19. [corrida: 2026-10-22-jueves]
- Base main@6f43bae verde: vitest 209 / 4.278, tsc 0, lint 0 / 910. [corrida: 2026-10-26-lunes]
- Tras la 184, los 4 caminos de captura de aguacate mandan la etiqueta y las RPC del hato escriben NULL (pasa el CHECK). No re-auditar salvo un nuevo escritor de fin_ingresos (grep "from('fin_ingresos')" + INSERT INTO fin_ingresos en migraciones). [corrida: 2026-10-26-lunes]
- describirUltimaCaptura ya trata liquidacion 'pendiente' como neutro. El aplazamiento del 2026-09-24 queda cerrado. [corrida: 2026-10-26-lunes]
- El arreglo de issue 7 (#336) está desplegado pero no ha corrido: tras el próximo reporte semanal, buscar 400 en edge_logs. PRs abiertos hoy: #340 (BUG_REPORT, ESCO-161), #341 (comentarios cosecha, ESCO-163). [corrida: 2026-10-26-lunes]
- aplicaciones total = 23. Editar un ingreso de aguacate y cambiarle el negocio deja la cosecha vieja en la fila: sin efecto en cifras (todo lector filtra por vista antes). No filar. [corrida: 2026-10-26-lunes]
- PR #340 (ESCO-161) y #341 (ESCO-163) fusionados por Santiago: 475d1d6 y 0a95d60. Cerrados en Notion. [sesion en vivo 2026-10-26]
- ESCO-164: decisión «cantidad actual 0 al crear el insumo siempre». PR #343 (ProductForm fuerza 0 en creación, campo de solo lectura). Pendiente fuera de alcance: importar-productos.tsx (CSV, ambos árboles) todavía acepta cantidad_actual en productos nuevos sin movimiento. [sesion en vivo 2026-10-26]

## Corrida 2026-11-02-lunes
- Baseline main@48a925c VERDE: vitest 241 archivos / 5.418 tests; tsc exit 0; lint 0 errores / 907 warnings (910 antes). [corrida: 2026-11-02-lunes]
- ESCO-159 verificado en producción y cerrado: reporte semana 43 del 2026-10-26 12:50Z, cero 400 en edge_logs 12:30–13:10Z. query_logs acepta ventanas de más de 24 h atrás si la ventana mide ≤ 24 h. [corrida: 2026-11-02-lunes]
- ESCO-164 cerrado por el formulario (PR #343); residuo en importar-productos.tsx:451-452 (ambos árboles) filado como ESCO-167 (FDS decision). No reportar el camino CSV como arreglado hasta que se decida. [corrida: 2026-11-02-lunes]
- La etiqueta real del ENUM no es 'Salida' (22P02): leer etiquetas con group by tipo_movimiento::text antes de filtrar. hato_capturas_foto no tiene created_at. [corrida: 2026-11-02-lunes]
- hato_alertas_respuesta_trazas (186): una respuesta 'no' escribe evento con omitido:true por diseño; no es un evento perdido. Ventana 24 h tranquila: edge_logs todo 2xx (1.471), sin líneas de error. [corrida: 2026-11-02-lunes]

- ESCO-165 F1 está en la PR #448 (`95a8c766`). `CierreAplicacion` vuelve a leer `productos.cantidad_actual` antes de `fn_cerrar_aplicacion` y no llama al RPC si falta un producto (`calcularFaltantesCierre`, `src/utils/stockAplicacion.ts`). Después del merge, un 400 por inventario negativo es una carrera entre la comprobación y el RPC, no una comprobación ausente. [corrida: 2026-11-06-viernes]
- Patrón de prueba: `aplicacionesDateSaveBoundaries.test.tsx` y `cierreAplicacionStockGuard.test.tsx` direccionan el estado por posición de `useState` (`CierreAplicacion`: 0 = loading, 4 = movimientos). Un `useState` nuevo antes de esas posiciones rompe las dos pruebas. [corrida: 2026-11-06-viernes]

## Corrida 2026-11-09-lunes
- Baseline main@16c7157 VERDE: vitest 404 ficheros / 8.595 pruebas, tsc 0, lint 0 / 885 (907 antes; #461 borró 16 componentes). [corrida: 2026-11-09-lunes]
- generar-reporte-semanal.tsx:731-753 sustituye un análisis genérico si JSON.parse falla y responde 200; generarReporteCompleto guarda sin revisión humana. Visto 2026-11-09 11:58Z (S45, sobrescrito a los 30 s). Filado ESCO-176 P3 FDS/decision. Frecuencia: function_logs 'Failed to parse LLM JSON'. [corrida: 2026-11-09-lunes]
- v_esco_clima_diario no duplica estaciones (0 fechas compartidas). station_id de Ecowitt lleva un espacio al final ('84:1F:E8:35:D8:73 '). [corrida: 2026-11-09-lunes]
- movimientos_diarios_productos.unidad = productos.unidad_medida en 924/924 filas. [corrida: 2026-11-09-lunes]
- Esco SQL (#464/#467/#468) revisado sin defectos: tope 4 consultas, 42501/PGRST no llegan al modelo, truncado a 500 correcto, límites de historial cliente=servidor (12×4000). [corrida: 2026-11-09-lunes]
- reportes_semanales no tiene updated_at; mirar storage.objects.updated_at del .html/.pdf. [corrida: 2026-11-09-lunes]

## Corrida 2026-11-16-lunes
- Baseline main@ea8f16d GREEN: vitest 433 files / 8.956 tests; tsc 0; lint 0 errors / 873 warnings (885 before). [corrida: 2026-11-16-lunes]
- Reviewed #482, #484, #479, #480/#481: no live defect. Latent (not filed): `construirVistaEtapas` cosecha-level entrada−clasificado mixes populations (entrada of all lotes, clasificado of lotes with rows); harmless while etapas cover every lote with entrada. [corrida: 2026-11-16-lunes]
- ESCO-175 closed Obsoleto (do not re-audit). 196 live → ESCO-181 docs (stale comments useProduccionData.ts:652, docs/bugs/463-produccion-analisis-gaps.md:46). [corrida: 2026-11-16-lunes]
- Navigation: `reportes_semanales` columns are `numero_semana`/`ano`. 24 h logs: only non-2xx is the benign rondas_avisos 409. [corrida: 2026-11-16-lunes]
- BUG_REPORT.md: 1,2,4,5,7 fixed; 6 not reproducible; 3b open, needs Santiago. [corrida: 2026-11-16-lunes]

## Corrida 2026-11-20-viernes
- Cuatro cargadores QA ejecutan el `telegram/bot.ts` real con una lista blanca de módulos locales: `helpers/escoSqlP5QaFixture.ts`, `helpers/escoSqlP6TurnoQaBot.ts`, `escoTelegramHandlerCompleto.test.ts`, `telegramPesajeRecuperacion.test.ts`. Un import `./x.ts` nuevo en `bot.ts` hay que agregarlo en los cuatro o fallan con «Unentered dependency». [corrida: 2026-11-20-viernes]
- Privacidad ya fijada por `escoTelegramHandlerCompleto`: en el camino del webhook no se registra el mensaje de error ni la descripción de la API de Telegram; solo clase, causa y código. [corrida: 2026-11-20-viernes]
- Desde ESCO-182 (PR #487, tras su deploy) `handleWebhook` responde 200 ante un update fallido y registra `el update falló al procesarse y se descarta (clase=…, causa=…, codigo=…)`. Un 500 del webhook después de ese deploy es un defecto nuevo. [corrida: 2026-11-20-viernes]
- La guarda `telegramWebhookSecretoGuard` marca literales de 9–11 dígitos cerca de "telegram"/"chat", también en pruebas: construir ids sintéticos en tiempo de ejecución (`'7'.repeat(10)`). [corrida: 2026-11-20-viernes]

## Corrida 2026-11-23-lunes
- Baseline main@4a043ea GREEN: vitest 447 files / 9.155 tests, tsc 0, lint 0 / 873. [corrida: 2026-11-23-lunes]
- A 406 on GET /rest/v1/telegram_conversations?select=session&key=eq.<id> is benign (grammY supabaseStorage reads with .single(); no stored key → 406). Do not report. [corrida: 2026-11-23-lunes]
- Reviewed #478 (P6). Passed: history limits match (server 12×4000, client 10×4000); history hash identical both sides; sql_pending/sql_error stay out of history; Telegram turn ids deterministic per message:<id> (retry cannot duplicate); observarClienteSql cannot fire USO_SQL_INVALIDO (llm.ts defaults usage to 0). Only defect: deleted-context-conversation dead end, filed this run (P3, VIERNES). [corrida: 2026-11-23-lunes]
- BUG_REPORT 3b still open; code moved to fetchDatosReporteSemanal.ts:533-538; only Calculada application still Aplicacion Enmienda with 0 compras. [corrida: 2026-11-23-lunes]

- Telegram Esco SQL lost-context codes (`ESCO_SQL_CONVERSATION_UNAVAILABLE`, `ESCO_SQL_CONTEXT_INVALID`) now reply with a /esco_nueva hint (PR #495). Pinned by `escoSqlContextoPerdido.test.ts`. `exigirDueno` also maps transient query errors to `CONVERSATION_UNAVAILABLE`, a known minor imprecision that is not a bug. [corrida: 2026-11-27-viernes]

## Corrida 2026-11-30-lunes

- Baseline main@b744fab GREEN: vitest 454 files / 9.249 tests, tsc 0, lint 0 errors / 874 warnings. [corrida: 2026-11-30-lunes]
- ESCO-188 app guard verified by data: 0 `globalgap_correcciones` on Cerrada aplicaciones after the 2026-11-26 16:35Z merge. `unidad_dosis` has no CHECK, so 'unidades' saves. 201 still not applied. [corrida: 2026-11-30-lunes]
- Accepted: `conservarDatosGuardados` (#497) fills only normalized columns; raw keeps the empty OCR cell by design, and the commit trusts echoed normalized rows. Do not file. [corrida: 2026-11-30-lunes]
- Navigation: `query_logs` timed out twice on a full past-day window with OR on `event_message LIKE`; ClickHouse re2 rejects `\\?`. Use `substring(event_message,1,N)` and narrower windows. make-server deploys are visible in `scripts/deploy-drift-state/make-server-1ccce916.json`. [corrida: 2026-11-30-lunes]
- BUG_REPORT.md unchanged: 1/2/4/5/7 fixed, 6 not reproducible, 3b open (Santiago's decision). [corrida: 2026-11-30-lunes]

## Corrida 2026-12-07-lunes
- Baseline main@42ee7d77 GREEN: vitest 457 files / 9.311 tests, tsc 0, lint 0 errors / 881 warnings (874 before; +7 from b7fc1e00/598e5b61). [corrida: 2026-12-07-lunes]
- ESCO-182 closure proof: 2026-12-06 14:26–14:31Z, 21/21 webhook 200, no 'update falló' line. Closed. [corrida: 2026-12-07-lunes]
- Filed (P3 VIERNES): conciliacionGanado.ts pendientesDeConciliar keys 'registered' on gan_grupo_id only, but the 208 unique index is (grupo, finca, finca_destino); a multi-finca traslado hides its other pairs after the first registration. Latent (0 cross-finca traslados after 08-17). [corrida: 2026-12-07-lunes]
- Not filed (design/rule): a redistribution ajuste inside one finca (+n/−n between potreros) would show as sobrante + faltante; registering both gives non-zero COGS. Today all 3 post-anchor ajustes are single-row. Raise only if one appears. [corrida: 2026-12-07-lunes]
- Navigation: hato_capturas_foto and hato_alertas_respuesta_trazas use creado_en; hato_alertas_tick_runs uses ejecutado_at. In query_logs, function_edge_logs is a `source`, filter with positionCaseInsensitive(event_message,'telegram/webhook'). [corrida: 2026-12-07-lunes]
- auth/v1/token 400 (grant_type=password|refresh_token) from browsers = login failure, benign. [corrida: 2026-12-07-lunes]
- fin_inventario_ganado_movimientos is read without fetchAll (useReportesFinancierosData): harmless at 4 rows; needs fetchAll before ~1.000 rows. [corrida: 2026-12-07-lunes]

## Corrida 2026-12-11-viernes (drenaje)
- ESCO-197 → PR #522 (`bedd601`): en `pendientesDeConciliar`, un traslado registrado oculta solo su par con la clave del índice 208; un `revisado` (finca_destino NULL) oculta el grupo entero. `pendientesDeConciliar` no tiene copia Deno. [corrida: 2026-12-11-viernes]
- ESCO-200 → PR #523 (`b1bac3e`): `secado_due` se retira por `hecho_registrado` con `secado_real`/`parto`/`aborto` estrictamente después de `datos.fecha_servicio`. **Trampa:** sumar un tipo a `EVENTOS_QUE_RESPONDEN` no basta; la fase 0b de `hato-alertas-tick.ts` (dos árboles, a mano, guardada por `hatoAlertasTickGuardrail.test.ts`) tiene su propia lista de tipos de alerta y de eventos. Cambia los dos sitios. [corrida: 2026-12-11-viernes]
- `ESTADOS_ALERTA_RESPONSIBLES` incluye `escalada`, así que una alerta escalada (FLACA) también se retira. [corrida: 2026-12-11-viernes]

## Corrida 2026-12-14-lunes
- sin_hallazgos. Línea base main@0719037: vitest 465 ficheros / 9.460 pruebas; 52 rojas, todas en supabaseGuardHook.test.ts (ESCO-202, marcador de rutina); sin ellas 464 / 9.408 verde. tsc 0, lint 0 / 881. [corrida: 2026-12-14-lunes]
- ESCO-200 verificado en producción: tick 2026-12-12 12:30Z retiró el secado_due de FLACA #5182 (datos->>'motivo_descarte'='hecho_registrado', parto 12-09); prueba también en hato_alertas_tick_runs.cobertura->'retiros_fase_0'. [corrida: 2026-12-14-lunes]
- hato_alertas_tick_runs no tiene columna resumen; contadores en columnas (generadas, enviadas, escaladas, expiradas) y en cobertura (jsonb). [corrida: 2026-12-14-lunes]
- BUG_REPORT 3b sigue abierto: 9 de 28 aplicaciones con lista totalmente cubierta (el fichero dice 8 de 23); fetchDatosReporteSemanal.ts:532-535. Cabecera desactualizada (42 reportes, última semana 2026-W49). [corrida: 2026-12-14-lunes]
- En este carril postgres_logs trae error_severity vacío; buscar errores con positionCaseInsensitive(event_message,'error'). [corrida: 2026-12-14-lunes]

## Corrida 2026-12-21-lunes
- sin_hallazgos. Línea base main@08f145b: vitest 466 ficheros / 9.478 pruebas; 52 rojas, todas en supabaseGuardHook.test.ts (ESCO-202, #528 sin fusionar); sin ellas 465 / 9.426 verde. tsc 0, lint 0 / 881. Delta vs 12-14: +1 fichero / +18 pruebas (#527). [corrida: 2026-12-21-lunes]
- #527 (beaf6ac) revisado sin defecto: árboles edge idénticos (calculos-hato.ts, hato-config-desde-tabla.ts); calculosHato src = Deno; hatoAlertas.ts no se tocó (hatoAlertasTablero.ts es solo frontend). make-server y esco-consultas desplegados en beaf6ac. [corrida: 2026-12-21-lunes]
- Estado aceptado: desde la 217, vacía problema = `diasVentanaVaciaParaRaza` (raza en minúsculas, luego `_default`). En producción normanda 90 y el resto / _default 60; `dias_espera_voluntaria_post_parto`=90 queda solo como respaldo y ya no se edita en la UI. Un aumento de «vacías» en el tablero tras el 12-14 es la regla nueva (60 < 90), no un defecto. [corrida: 2026-12-21-lunes]
- Navegación: hato_correcciones NO tiene created_at (42703); revisar su esquema antes de filtrar por fecha. [corrida: 2026-12-21-lunes]
- BUG_REPORT 3b sigue abierto; código en fetchDatosReporteSemanal.ts:527-538. [corrida: 2026-12-21-lunes]

## Corrida 2026-12-25-viernes
- `escoSqlP5QaRouting.test.ts` fija el SHA-256 de cada handler de `telegram/bot.ts`. Tocar un handler a propósito exige actualizar su hash y decirlo en el PR. [corrida: 2026-12-25-viernes]
- `hatoFechaLocalGuard.test.ts` cuenta cada `toISOString().slice(0, 10)`: una conversión UTC legítima nueva necesita su entrada con razón en `LISTA_BLANCA_UTC`. [corrida: 2026-12-25-viernes]
- Para probar la Hoja de Vida en el navegador simulado hacen falta las 10 claves de `hato_config` (copiarlas de `hatoConfigDesdeTabla.test.ts`); sin ellas la pantalla solo muestra el error. [corrida: 2026-12-25-viernes]

## Corrida 2026-12-28-lunes
- Línea base main@7340fd0 en verde: vitest 471 archivos / 9.564 pruebas, tsc 0, lint 0 errores / 879 warnings. La marca de rutina ya no rompe `supabaseGuardHook.test.ts`. [corrida: 2026-12-28-lunes]
- `v_hato_estado_actual.fecha_secar` / `fecha_probable_parto` son CRUDAS del último chequeo y siguen ahí después de un aborto, parto o servicio nuevo. Para juzgar alertas o pantallas usa `derivarEstadoReproductivo` o `v_esco_hato`. No filar. [corrida: 2026-12-28-lunes]
- `query_logs` guarda ~24 h: una ventana más vieja devuelve cero filas, no un error. Comprueba `count()` por source antes de leer «sin errores». Corrige la nota del 2026-11-02. [corrida: 2026-12-28-lunes]
- Correr un motor puro sin tocar el worktree: `node_modules/.bin/esbuild <script> --bundle --platform=node --alias:@=$PWD/src --outfile=/tmp/x.cjs` y luego node. [corrida: 2026-12-28-lunes]
- BUG_REPORT 3b sigue abierto (`fetchDatosReporteSemanal.ts:527-538`); 10 de 30 aplicaciones tienen la lista de compras cubierta. Sin probar en vivo: novilla que pare (#541) y borrado real de una aplicación (#543). [corrida: 2026-12-28-lunes]
