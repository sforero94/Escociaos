# Memoria — Infra Perf

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida.

## Estados aceptados
- **Los `TIMEOUT` en `net._http_response` del clima son cosmeticos, no perdida de
  datos.** pg_net corta a 5.000 ms; los logs muestran `/clima/sync` con
  `execution_time_ms` de 1.829 a 18.709 y **status 200 en todos los casos**: la
  lectura se escribe aunque pg_net ya se rindio. Tasa 3 de 73 peticiones en ~6h,
  contra un solo hueco real de 10 min en 32h. **`net._http_response.status_code IS
  NULL` NO es evidencia de sync fallido para este endpoint** — cruzarlo contra
  huecos en `clima_lecturas`. [corrida: 2026-08-03-lunes]
- **El contador de lluvia congelado es hardware del sensor, no software, y su tasa
  es plana.** Ventanas de 30 dias: 5, 6, 6 congelados. 17 de 90 dias (19%), igual al
  baseline. La guarda de 068 opera como se diseno. **No refilar.** Hecho operativo
  estable: ~1 de cada 5 dias no tiene cifra de lluvia utilizable.
  [corrida: 2026-08-03-lunes]
- **Migraciones 077–082: verificadas sin regresion, no revisar de nuevo.** Advisors
  de performance 696 → **615** (auth_rls_initplan 62→0 por 077; duplicate_index 1→0
  y unused_index 63→46 por 078, exactamente los 17 indices de kv_store;
  no_primary_key 3→1, el sobreviviente es `respaldos.backup_080_*` tras 081).
  Advisors de seguridad **51 → 11**, el estado final documentado tras 082.
  `multiple_permissive_policies` sigue en 479 y `unindexed_foreign_keys` en 88 —
  ambos fuera de alcance A PROPOSITO. [corrida: 2026-08-06-jueves]
- **Los triggers de atribucion sobrevivieron el REVOKE EXECUTE de 082 — riesgo
  CERRADO.** Desde 2026-08-04: `fin_gastos` 38/38 con `created_by`,
  `registros_trabajo` 32/32 con `registrado_por`, `tareas` 2/2. Confirma en
  produccion lo que el CLAUDE.md ya afirmaba: Postgres verifica EXECUTE en
  `CREATE TRIGGER`, no en cada disparo. [corrida: 2026-08-06-jueves]
- **El fix de fechas locales (PR #105) esta vivo y funciona en la BD.** 15
  `fin_gastos` capturados el 2026-08-05 entre 23:15 y 23:38 Bogota, **0 con fecha
  en el futuro**. El incidente del 2026-08-03 (5 gastos a las 21:13–21:18 guardados
  como 2026-08-04) no se reproduce. OJO: eso valida el camino de CAPTURA; el guard
  estatico sigue siendo evadible y quedan 25 sitios de lectura vivos (hallazgo
  abierto). [corrida: 2026-08-06-jueves]
- **El 502 de `/clima/sync` del 2026-08-06 03:11 Bogota es un evento aislado**, NO
  el patron cosmetico de pg_net: la funcion misma devolvio 502 tras colgarse 63 s
  (upstream Ecowitt), frente a los TIMEOUT de pg_net que registran status_code NULL
  con la funcion en 200. Costo: 9 lecturas de 288 (3%), auto-sanado. **Si se repite,
  dejar de tratarlo como aislado y poner un AbortController de ~15 s en el fetch a
  Ecowitt.** [corrida: 2026-08-06-jueves]
- **El 502 de `/clima/sync` del 2026-08-06 NO se repitio — evento aislado, NO poner el AbortController todavia.** Medido con `clima_resumen_diario.lecturas_count` (288 = dia completo): 08-06 = **279** (las 9 lecturas perdidas, exactamente), 08-07 = 287, 08-08 = 288, 08-09 = 288. Perdidas de 1 a 6/dia son ruido normal. Una segunda ocurrencia de ~9 seguidas si cambia la recomendacion. [corrida: 2026-08-10-lunes]
- **El contador de lluvia congelado es hardware del sensor y su tasa es plana**: 5 de 30 dias (17%) contra 5/6/6 en ventanas anteriores. La guarda de 068 opera como se diseno. No refilar. [corrida: 2026-08-10-lunes]
- **La migracion 093 SI esta aplicada a produccion — el CLAUDE.md dice "Not applied yet" y esta desactualizado.** 47 policies llaman `es_usuario_gerencia()` y 50 `get_user_role()`, las 97 envueltas como `(SELECT ...)`, 0 desnudas. El efecto ya se ve: ninguna consulta de aplicacion aparece en el top-20 de pg_stat_statements, y `v_hato_estado_actual` (antes la mas lenta, 126,0 ms) ya no figura. [corrida: 2026-08-10-lunes]
- **La regla de 081 (respaldos fuera de `public`) se esta siguiendo.** Los 3 respaldos vivos (backup_080/083/090) estan en `respaldos`, RLS on, 0 policies, 0 grants para anon/authenticated. 0 tablas `backup_*` en `public`. El `rls_enabled_no_policy` sobre ellas es el estado final buscado. [corrida: 2026-08-10-lunes]
- **El backup nocturno de `thinksid/escocia-backups` es parte del perimetro de esta operacion y NADIE lo estaba mirando.** Fallo el 2026-08-12 y el 2026-08-13 con `Failed to CreateArtifact: Artifact storage quota has been hit` y se descubrio solo porque Santiago pregunto. Las dos noches el backup salio bien (dump validado, buckets bajados, cifrado verificado) y se descarto en el ultimo paso: el fallo estaba en el `upload-artifact`, no en el respaldo. Causa: PR #2 (2026-08-10) bajo el artefacto diario de ~77 MB a ~5,7 MB pero solo para los NUEVOS — los 27 anteriores al split seguian ocupando ~2,00 GB (99,4% del total) y no expiraban hasta el 08-21. **Leccion transversal: un arreglo de consumo que solo aplica a lo nuevo no es un arreglo hasta que se cuenta el tiempo de drenaje de lo viejo.** [corrida: 2026-08-13-jueves]
- **Chequear el estado del backup nocturno en toda corrida — son 10 segundos.** `actions_list` con `method: list_workflow_runs, owner: thinksid, repo: escocia-backups` y mirar `conclusion` de los ultimos 3. El repo casi no recibe commits, y **GitHub deshabilita los cron de repos sin actividad**, asi que "no hay noticias" no prueba que corrio. Desde 2026-08-13 hay latido semanal por Telegram en las corridas completas justamente por eso; si deja de llegar, el cron murio. [corrida: 2026-08-13-jueves]
- **La cuota de artefactos de Actions es de la CUENTA, la API es por REPOSITORIO.** `GET /repos/{owner}/{repo}/actions/artifacts` no ve lo que acumulen otros repos de `thinksid`. Verificado el 2026-08-16 contra *Usage by repository*: `escocia-backups` es el unico que consume, asi que esa hipotesis quedo descartada. [corrida: 2026-08-13-jueves, verificado 2026-08-16]
- **RESUELTO 2026-08-16 — la cuota de Actions se mide en GB-MES, no en bytes guardados. Esto invalida tres estimaciones previas de esta memoria y del RESTORE.md.** `0,5 GB included` es bytes × tiempo acumulado durante el ciclo de facturacion, no un techo de cuanto se puede tener guardado; la pagina lo rotula *Metered usage* y dice *"Included usage limits reset in N days"*. Dos consecuencias que cambian todo el diagnostico: **(a) borrar artefactos NO devuelve cuota** —solo frena lo que se siga acumulando, por eso purgar de 2,00 GB → 774 MB → 396 MB no destrabo nada— y **(b) agotada, queda agotada hasta que reinicia el ciclo**. La aritmetica cierra exacto: ~2 GB guardados del 1 al 11 de agosto = `2 × (11/30) ≈ 0,73 GB-mes` contra 0,5 incluidos, agotado hacia el 08-08/09 y bloqueando el 08-12 al recalcular. Ese 0,73 es **el mismo numero que RESTORE.md ya traia escrito** como consumo esperado del esquema de 30 dias. **Y bloqueo en vez de cobrar porque el presupuesto de Actions estaba en $0** (lo que el propio RESTORE.md advertia); se puso en USD 3 el 08-16 y el respaldo subio de inmediato. [corrida: 2026-08-16]
- **Ante cualquier `quota has been hit`: ir PRIMERO a Settings → Billing → Metered usage → Actions.** No estimar el techo a partir de cuando fallan las subidas — se hizo tres veces en este incidente (~2 GB, ~0,5 GB de bytes, <400 MB) y las tres estuvieron mal, porque median la magnitud equivocada. Esa pagina da el numero exacto, si el medidor esta agotado, cuando reinicia, y el consumo por repositorio. Cinco noches sin respaldo (08-12 → 08-16) es el costo de haberla mirado al final. [corrida: 2026-08-16]
- **Estado final del backup: verde.** Retencion 7 dias para los tres tipos (PR #4), purga con umbral 300 MB y palancas `dias_protegidos`/`minimo_artefactos` (PR #5), avisos a Telegram solo a Santiago funcionando —confirmado en corridas rojas y verdes—, y presupuesto en USD 3. Primer respaldo bueno tras el hueco: `escocia-backup-semanal-2026-08-16` (84,2 MB, completo, incluye `reportes-semanales`, expira a los 7 dias exactos). Regimen esperado ~111 MB ≈ 0,11 GB-mes, dentro de los 0,5 incluidos. **El hueco 08-12 → 08-15 no es recuperable**: no se perdio dato (la BD estaba intacta y el respaldo del 08-16 la captura entera), lo que falta es recuperacion punto-en-el-tiempo de esos cuatro dias. [corrida: 2026-08-16]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|

## Navegacion
- El cron de clima corre cada 5 min (mig 030); el rollup a las 00:15 Bogota (036/068).
  El bug del contador congelado ya esta resuelto — verificar regresiones, no
  redescubrirlo.
- Los dos arboles de edge function NO estan en drift real: `diff -rq` marca ~14
  archivos por el banner generado en la linea 1. Verificar con `tail -n +2` + `diff -w`.
- **El conector Vercel MCP sigue mal alcanzado (2a corrida).** Ya filado como P1
  contra la operacion. Sustituir con los commit statuses de GitHub y con verificacion
  de deploy POR CONTENIDO (curl del index.html + grep del chunk lazy).
  [corrida: 2026-08-03-lunes]
- **El P0 de despliegue del 2026-07-31 quedo CERRADO; no revisarlo otra vez.** La
  edge function se redesplego a v197 el 2026-07-31T19:11:40Z, despues de f6fdfa2
  (17:27:24Z). El bundle desplegado contiene `verificarAccesoGerencia` (5 ocurrencias)
  y `ROLES_PERMITIDOS` (8). El agujero de /usuarios NO esta abierto en produccion.
  [corrida: 2026-08-03-lunes]
- **Migraciones 073/075/076: verificadas sin regresion.** Una sola consulta las cubre:
  0 grants de UPDATE sobre `usuarios`, 0 politicas UPDATE, las 3 funciones muertas
  siguen eliminadas, `search_path` fijado, indice `plagas_catalogo_nombre_btrim_unique`
  presente. [corrida: 2026-08-03-lunes]
- **La alerta del hato YA tiene destinatario** — el pendiente heredado esta RESUELTO.
  Los 5 tipos tienen `destinatario_telegram_id`; 0 pendientes. El tick del 2026-08-03
  devolvio `{generadas:0, enviadas:0, escaladas:0}`. Que no se generen alertas nuevas
  es correcto: `regla_clave` es clave de idempotencia. [corrida: 2026-08-03-lunes]
- **`useDashboardData.ts` (tablero de Finanzas) no usa `fetchAll` en ninguno de sus
  12 call sites** (lineas 74, 81, 145, 225, 261, 345, 373, 403, 437, 465, 491, 521).
  La regla "todas las consultas de reportes pasan por fetchAll" se escribio para
  /finanzas/reportes (`useReportesFinancierosData.ts`, el unico que la cumple) y el
  tablero quedo fuera del contrato. **Ese es el sitio a revisar primero en cada
  barrido de Finanzas, no /finanzas/reportes, que esta bien.**
  [corrida: 2026-08-03-lunes]

- **`extensions.pg_stat_statements`, no `public`** — sin esquema falla con 42P01. El
  top de lentas esta dominado por introspeccion de la plataforma (pg_timezone_names
  303 ms, listado de extensiones 412 ms) y los COPY de pg_dump: filtrarlos. La
  consulta de APLICACION mas lenta es la vista `v_hato_estado_actual` por PostgREST,
  126,0 ms de media. [corrida: 2026-08-06-jueves]
- **Sonda de frontend por contenido que funciono**: `curl https://escociaos.vercel.app/`
  da el entry `assets/index-<hash>.js`; los chunks lazy se leen con
  `grep -oE '"\./[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.js"'` sobre ese entry. Positiva:
  la cadena `Sin lectura en la ronda actual` dentro de `DashboardMonitoreoV3-*.js`
  (solo existe desde PR #100). Negativa: `CargaCSV` debe estar AUSENTE (limpieza
  e018949). **La ausencia prueba mas que la presencia**: los nombres de funcion se
  minifican, los literales y nombres de propiedad no. [corrida: 2026-08-06-jueves]
- **El export `calcularCoberturaRonda` que 950350f agrego a los dos arboles de edge
  function NO lo consume nada del lado Deno** — solo el frontend. Por eso da igual
  que la v198 se desplegara 2 minutos ANTES del commit (deploy 17:04:25Z vs commit
  17:06:28Z): el flujo real es desplegar y despues commitear, y no hay consecuencia
  en runtime. **No gastar contexto en `get_edge_function` para verificar esto.**
  [corrida: 2026-08-06-jueves]
- **Para liveness del cron de clima usar `clima_resumen_diario.lecturas_count`, no `net._http_response` ni `cron.job_run_details`.** Columna ya existente, poblada por `fn_clima_rollup_diario`, 288 = dia completo, y sobrevive indefinidamente — mientras `clima_lecturas` se poda a 24h, `net._http_response` a ~7h y `cron.job_run_details` solo prueba que se encolo el POST. Una consulta da semanas: `select fecha, lecturas_count, 288 - lecturas_count as faltantes, lluvia_confianza from clima_resumen_diario where fecha >= current_date - 21 order by fecha desc`. [corrida: 2026-08-10-lunes]
- **El drift de edge function que importa NO es entre los dos arboles del repo, es entre `main` y lo desplegado.** Los dos arboles llevan 3 corridas identicos y los tests de paridad ya los cubren. Nadie cubre comparar `list_edge_functions.updated_at` contra `git log -1 --format=%cI -- supabase/functions/make-server-1ccce916`. **Hacer esa comparacion cada corrida — son 10 segundos y ya cazo un hallazgo.** El `entrypoint_path` delata desde que worktree se desplego. [corrida: 2026-08-10-lunes]
- **Para leer el bundle DESPLEGADO** (la unica prueba real, mejor que cualquier timestamp): `get_edge_function` trae `files: [{name, content}]` y pesa ~1 MB — volcarlo a fichero con python y hacer grep, nunca imprimirlo. Con eso se puede hacer `diff` fichero a fichero contra `git show <ref>:<path>` y aislar exactamente que commit falta. [corrida: 2026-08-10-lunes]
- **El top de `extensions.pg_stat_statements` por tiempo total esta dominado por pg_net, no por la aplicacion**: `net.http_post` 41.577 llamadas / 1.456.287 ms y el jardinero `DELETE FROM net._http_response` 103.797 / 172.620 ms. Filtrar esos dos ademas de la introspeccion de plataforma y los COPY de pg_dump. Filtrado todo, NO queda ninguna consulta de aplicacion problematica: la mas lenta recurrente es `fn_clima_rollup_diario()` a 100,5 ms de media, 1 vez al dia. [corrida: 2026-08-10-lunes]
- **El conector Vercel sigue roto — 4a corrida consecutiva**, 403 "must re-authenticate to this scope". Ya filado (Notion #5). Declarar bajo NO CORRIO, no re-diagnosticar. Colateral: no hay forma de saber si Web Analytics esta habilitado. [corrida: 2026-08-10-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Infra | DB **110 MB** (1,4% de 8 GB) — pero **59 MB de eso es `net._http_response` vacia** (72 filas vivas); datos reales ~51 MB. Storage 105 MB / 51 objetos. MAU 6. Edge function **v198** (2026-08-03T17:04:25Z). Frontend en d797b3f verificado POR CONTENIDO. 3 pg_cron: **870 corridas en 3 dias, 0 fallos** (clima 864/864). clima_lecturas 12 filas/hora. Payload inicial **366 KB gzip** en 5 chunks; jsPDF/xlsx/html2canvas siguen dinamicos | 2026-08-06-jueves |
| Advisors performance | **615 total** (era 696): 479 multiple_permissive_policies · 88 unindexed_foreign_keys · 46 unused_index · 1 no_primary_key (`respaldos.backup_080`) · 1 **table_bloat (NUEVO: `net._http_response`)**. Desaparecieron los 62 auth_rls_initplan y el duplicate_index | 2026-08-06-jueves |
| Advisors seguridad | **11 total** (eran 51): 5 rls_enabled_no_policy (kv_store, 3 telegram_*, respaldos.backup_080 — todos deny-all buscado) · 2 anon_security_definer (`es_usuario_gerencia`, `get_user_role` — **accept PERMANENTE**, 97 policies los llaman) · 3 authenticated_security_definer · 1 auth_leaked_password_protection. **No re-diagnosticar estos 11 como hallazgos nuevos** | 2026-08-06-jueves |
| Tamanos de tabla | `net._http_response` 59 MB (72 filas) · reportes_semanales 2.448 kB · clima_lecturas 2.192 kB · monitoreos 1.960 kB · fin_gastos 1.808 kB (4.464) · registros_trabajo 1.560 kB (2.550) · hato_chequeo_vacas 960 kB · hato_eventos 712 kB (735) | 2026-08-06-jueves |
| Latencia de tableros | Finanzas: 36 round trips por carga (1 + 7 negocios x 5), ~7 ms de DB cada una pero ~130 ms de ida y vuelta = ~5 s de espera puro transporte. Produccion: 7 consultas a una tabla de 205 filas, seq_scan 36.397 / 7,4M tuplas leidas | 2026-08-03-lunes |
| Infra | DB **111 MB** (1,4% de 8 GB) — 59 MB siguen siendo `net._http_response` (72 filas vivas, **0 dead tuples**: VACUUM normal NO lo recupera, requiere VACUUM FULL). Storage 105 MB / 55 objetos. MAU 6, 7 usuarios auth. Edge function **v200** (2026-08-06T21:37:29Z), **1 commit atrasada respecto de main**. Frontend verificado POR CONTENIDO en >=60ae9fe. 3 pg_cron: **2.030 corridas en 7 dias, 0 fallos**. Payload inicial **386 KB gzip** (359 JS + 25 CSS); 51 rutas React.lazy; jsPDF/xlsx/html2canvas siguen dinamicos | 2026-08-10-lunes |
| Advisors performance (por SQL) | unindexed_fks **89** (era 88) · unused_index **43** (era 46) · no_primary_key **3** (era 1; los 2 nuevos son respaldos.backup_083 y backup_090, estado final buscado, NO es hallazgo). **El conteo de multiple_permissive_policies NO es comparable con el del advisor** — la consulta SQL agrupa por (tabla, cmd, roles) y da 54; el advisor cuenta pares y reporta ~479. No cruzar las dos cifras | 2026-08-10-lunes |
| Tamanos de tabla | net._http_response 59 MB (72 filas) · reportes_semanales 2.448 kB · clima_lecturas 2.192 kB · monitoreos 1.960 kB (4.200) · fin_gastos 1.808 kB (4.464) · registros_trabajo 1.576 kB (2.579) · hato_chequeo_vacas 960 kB · hato_eventos 712 kB | 2026-08-10-lunes |


## Corrida 2026-08-24-lunes
- **LA SONDA DE RUTAS DE EDGE FUNCTION ES EL INSTRUMENTO MAS BARATO Y DECISIVO QUE TIENE ESTA ESPECIALIDAD**,
  pero usarla tiene una condicion que esta corrida dejo clara: **solo sobre endpoints IDEMPOTENTES, jamas
  sobre uno que escriba dominio.** El POST a /clima/sync probo la deriva en 3 segundos (200 anonimo, con
  control positivo /hato/alertas/tick -> 401 y negativo /ruta/que/no/existe -> 404) y fue benigno porque es
  exactamente lo que el cron hace cada 5 minutos — pero produjo una escritura efectiva, y la regla del §6 es
  diagnostico de solo lectura. Preferir la prueba por CONTENIDO del bundle (get_edge_function + grep de
  identificadores), que prueba lo mismo sin tocar produccion.
- **PRUEBA POR CONTENIDO DEL BUNDLE DESPLEGADO** (la que cierra la escapatoria de 'quiza se desplego desde una
  rama que ya traia el arreglo'): get_edge_function devuelve ~1,5M chars con las fuentes en linea; guardarlo a
  fichero y contar identificadores del arreglo. Control obligatorio: contar tambien un identificador que SI
  deba existir, para probar que el grep sirve.
- Deriva de despliegue medida: v213, updated_at 2026-08-18T01:36:38Z, contra 2 commits del 2026-08-20T18:03Z.
  **Lag 3d 17h**, contra 1h44m (08-03) y 25 s (08-06). Chequeo de una linea para cada corrida: convertir
  list_edge_functions.updated_at a UTC y compararlo contra
  `git log -1 --format=%aI -- supabase/functions/make-server-1ccce916`.
- El entrypoint_path de la v213 apunta a un worktree LOCAL de Mac: los despliegues salen de un worktree ad-hoc,
  no de un checkout de main. **Un despliegue puede no corresponder a ningun commit de main.**
- METODO — la sonda de contenido del FRONTEND estuvo a punto de dar un falso positivo. Los chunks referenciados
  desde el entry NO son el grafo completo: los componentes compartidos viven en chunks anidados. Bajar un nivel
  mas, y validar con un control POSITIVO (una cadena que exista en las dos versiones) antes de concluir ausencia.
  Sin ese control, 'no esta' significa 'no lo baje'.
- BASELINE: DB 114 MB (76 MB son maquinaria: net._http_response 59 MB con 74 filas vivas, cron.job_run_details
  17 MB / 45.786 filas). Storage 129 MB / 68 objetos (+24 MB en 14 dias). 4 pg_cron, 2.037 corridas en 7 dias,
  0 fallos. Consulta de aplicacion mas lenta: fin_gastos via PostgREST 314,1 ms; v_hato_estado_actual ~140 ms.
  Sin regresion.
- BASELINE motor de acciones: diario 10:50 UTC, ~USD 0,011/corrida, 10-15 s, 5-9 acciones. `estado='parcial'`
  en 8 de 9 corridas es el ESTADO NORMAL (tope de 90 chars), asi que **`estado` no sirve hoy como senal de
  salud — usar count(acciones_recomendadas) por corrida.**
- `query_logs` resuelve pero devolvio `Backend error! Retry your query.` en dos agregaciones sobre edge_logs.
  Ademas NO resuelve log_attributes['error_severity'] ni ['status_code'] en este proyecto (cadena vacia en el
  100% de las filas): filtrar por `event_message ilike` sobre source='function_logs'. La ventana es de 24 h
  EXACTAS; pedir 24h+5min falla.
- `COMPOSIO_MULTI_EXECUTE_TOOL` NO RESOLVIO en esta sesion pese a estar en la allowlist esperada. Vercel quedo
  sin cubrir por conector; la sonda de contenido lo cubrio igual. **Reverificar el conector antes de la proxima
  corrida** — es la segunda causa distinta que deja a Vercel fuera.


## Corrida 2026-08-24-drenaje
- **`list_edge_functions.updated_at` viene en epoch MILISEGUNDOS.** Leerlo como segundos da
  1970, que es anterior a cualquier commit, asi que un detector de deriva diria <<sin deriva>>
  PARA SIEMPRE. Validar el rango 2020–2100 y reventar en vez de mentir.
- **Para comparar contra el despliegue se usa `git log -1 --format=%cI` (committer date), NO
  `%aI`.** La fecha de autor es cuando se ESCRIBIO el commit y puede ser dias anterior a
  cuando aterrizo en `main`; usarla solo puede ESCONDER deriva. Correccion a lo que decia el
  hallazgo #22 original, que pedia `%aI`.
- En GitHub Actions: `fetch-depth: 0` es obligatorio para que `git log -1 -- <ruta>` encuentre
  el commit, y **nunca tubear a `tee`** — el shell es `bash -e` SIN `pipefail`, asi que el
  codigo de salida seria el de `tee` y el job no fallaria.
- El despliegue de la edge function del 2026-08-24 (v215) se hizo a las 15:52 UTC; el commit
  mas nuevo del arbol desplegado era de las 11:24. Deriva 0 hoy; durante ESCO-1 eran 153,8 h.

## Corrida 2026-08-27-jueves

### Estados aceptados
- **El cron 121 `clima-reintento-sin-dato` (jobid 8) FUNCIONA — no re-verificar el "esta inerte hasta
  desplegar".** Primera corrida real 2026-08-27T11:00:00Z, `POST /clima/reintentar-sin-dato 200 5s`,
  2 candidatos, `0/2 resueltos a ok`. **Que resuelva 0 es CORRECTO**: los candidatos son 2026-08-19/20,
  el apagon real de la finca, y Ecowitt tampoco tiene esas horas.
- **Migracion 122 verificada: `contador_congelado` esta en CERO en la estacion Ecowitt** (135 `ok` +
  25 `cobertura_parcial`). El rollup nuevo puebla `lluvia_mm_evento` desde el 2026-08-26.
- **Residual conocido y DELIBERADAMENTE no filado: 100 de los 135 dias `ok` no tienen
  `lluvia_mm_evento`** (2026-03-19 -> 08-25). Son los que la 122 nunca contrasto, y el cron de
  reintento no los mira (solo toma `contador_congelado`/`cobertura_parcial`). **La evidencia apunta a
  que estan bien**: en los 36 dias backfilleados `reconstruido` no se disparo ni una vez. Si alguna vez
  hay motivo para dudar de un dia `ok`, esta es la poblacion; hoy no lo hay.

### Navegacion
- **Para saber si un cron de edge function de verdad HIZO algo, `query_logs` sobre `function_logs`
  filtrando por el prefijo del `console.info` gana a todo lo demas.** `[clima-reintento-sin-dato]`
  devolvio en una consulta: cuantos candidatos, cuantas lecturas reagrego por dia, y cuantos resolvio.
  Eso contesto en 10 segundos lo que `cron.job_run_details` (siempre dice `succeeded`) y
  `net._http_response` (dice TIMEOUT) no pueden. **Los endpoints de este repo loguean con prefijo entre
  corchetes — usarlo como clave de busqueda.**
- **El barrido de errores de edge function mas barato**: `event_message like '-->%' and event_message
  not like '% 200 %'` agrupado, sobre `source='function_logs'`. Devuelve el 100% de las no-200 en una
  fila por firma, sin depender de `log_attributes['status_code']` (vacio en este proyecto).
- **El chequeo de drift entre los dos arboles de edge function da 0 hace 5 corridas.** 61 ficheros por
  lado; solo difiere el banner generado `// ARCHIVO:` de la linea 1. **Considerar bajarlo a verificacion
  mensual salvo que un PR toque ese arbol.**
- **El conector Vercel por Composio FUNCIONA** (cuenta `vercel_tetric-hash`), segunda corrida sana.
  `COMPOSIO_MULTI_EXECUTE_TOOL` **resolvio**, cerrando el «reverificar el conector» del 2026-08-24.
  **Trampa nueva: `limit` va como STRING (`"3"`), no entero** — un entero devuelve
  `400 Input should be a valid string`, que se lee igual que «el conector sigue roto».

### Baselines
| Que | Valor | Corrida |
|---|---|---|
| Infra | DB **115 MB** (1,4% de 8 GB, plano vs 114 MB del 08-24). **5 pg_cron**: **2.038 corridas en 7 dias, 0 fallos**. Edge **v221** (2026-08-27T02:02:45Z), al dia con `d1627f6`. Dos arboles de edge: **0 drift real**, 61 ficheros por lado. Vercel 5/5 READY/PROMOTED, ultimo `d1627f6` con build de **29,5 s**. Errores de edge en 24 h: **1 no-200 de ~325 peticiones** (un 401 manual). `clima_lecturas` viva, 289 filas, 0 min de atraso | 2026-08-27-jueves |
| Consultas mas lentas | La mas lenta de aplicacion sigue siendo **`fn_clima_rollup_diario()` a 233,9 ms** (34 llamadas; subio de 229,7 ms el 08-20 pero corre 1 vez/dia y ahora hace mas trabajo por la 122: irrelevante). **Ninguna consulta de aplicacion problematica**; `v_hato_estado_actual` no aparece en el top-12 | 2026-08-27-jueves |

### Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| infra/clima/cron-121-inerte | El cron de la 121 sigue inerte devolviendo 404 porque el endpoint no esta desplegado (asi lo dice la entrada de la 121 en CLAUDE.md) | Corrio el 2026-08-27T11:00:00Z contra la v221 y devolvio **200**, procesando sus 2 candidatos. **La advertencia de CLAUDE.md quedo OBSOLETA con el despliegue de la v221** (02:02:45Z del mismo dia) | 2026-08-27-jueves |

## Archivo
(vacio)


## Estados aceptados (corrida 2026-08-20-jueves)
- **El drift de edge function y de frontend NO existio esta corrida — los dos estan en HEAD
  `8306dbf`.** Edge v213 desplegada 2026-08-18T01:36:38Z, 25 s DESPUES de b257671 (el ultimo
  commit que toca `supabase/functions/make-server-1ccce916`); los dos commits posteriores
  (91c7100, 8306dbf) no tocan ese arbol. Frontend verificado POR CONTENIDO en 8306dbf.
  Los hallazgos #21/#22 siguen abiertos por estructura pero NO hay evidencia nueva.
  [corrida: 2026-08-20-jueves]
- **La estacion Ecowitt estuvo caida el 2026-08-19/20 y es de un orden de magnitud distinto al
  ruido conocido.** Baseline previo: perdidas de 1-6 lecturas/dia = ruido; 9 seguidas (08-06) =
  evento aislado. Esto fue **121 de 288 el 08-19** (hueco diurno 10:55→17:00) mas **13,5 h y
  contando** desde el 08-19 21:05. En 40 dias los unicos dias bajo 280 lecturas son 08-06 (279)
  y 08-19 (167). Si vuelve a pasar, ya no es hardware esporadico: es la estacion.
  [corrida: 2026-08-20-jueves]
- **`contador_congelado` subio de 5/30 (17%) a 8/30 (27%) y 19/90 (21%).** La memoria previa lo
  tenia como "plano, no refilar"; ya no lo es. El sensor se esta degradando; considerar accion
  aparte cuando lleguen los ~14/30 que serian claramente epidemicos. [corrida: 2026-08-20-jueves]

## Refutaciones (corrida 2026-08-20-jueves)
| CLAUDE.md 097/100/093 «No aplicada aun» | Que las migraciones 093, 097 y 100 esten pendientes en produccion | Las tres estan aplicadas y verificadas contra el catalogo vivo: las 2 RPC de 097 existen en `pg_proc`, el indice 044 `gan_movimientos_transaccion_confirmado_unique` esta en 0 y el trigger `trg_gan_validar_cabezas_transaccion` presente; `respaldos.backup_100_*` existen y 48/53 `gan_movimientos` llevan `grupo_id`; 093 da 0 llamadas desnudas y 82 envueltas. **No hay carrera migracion-vs-frontend y no hay ruptura en produccion por este lado.** 101/102 tambien aplicadas (3 tablas `acciones_*`, jobid 6 corriendo). | 2026-08-20-jueves |

## Navegacion (corrida 2026-08-20-jueves)
- **Sonda de ruta de edge function, mejor que cualquier timestamp y cuesta 3 curl:**
  `curl -s -o /dev/null -w '%{http_code}' -X POST <fn>/<ruta>` — una ruta desplegada que exige
  secreto da **401**, una inexistente da **404**. Control positivo `hato/alertas/tick` (401),
  control negativo `ruta/que/no/existe` (404). Con eso se prueba que `/acciones/tick` esta
  desplegada sin gastar 1 MB de contexto en `get_edge_function`. [corrida: 2026-08-20-jueves]
- **`cron.job_run_details` = 'succeeded' Y el edge log = 200 Y `net._http_response.status_code` = 200
  pueden ser los TRES verdes con CERO datos entrando.** `/clima/sync` responde
  `{"message":"No data available","synced":0}` con status 200 cuando Ecowitt no tiene datos. **La
  unica prueba de liveness del clima es el dato mismo**: `select round(extract(epoch from
  (now()-max(timestamp)))/60) from clima_lecturas` (minutos sin lectura) y
  `clima_resumen_diario.lecturas_count` (288 = dia completo). Anadir a esa consulta el
  `left(content,200)` de `net._http_response`, que es lo que delato la causa en 10 segundos.
  [corrida: 2026-08-20-jueves]
- **El chequeo obligatorio del backup nocturno NO se pudo hacer: `actions_list` sobre
  `thinksid/escocia-backups` devuelve `Access denied ... Allowed repositories: sforero94/escociaos`.**
  No es que el backup fallara — es que el scope de GitHub de la sesion no incluye ese repo.
  Hay que anadirlo al allowlist del despacho o mover el chequeo a quien tenga el scope, o la
  regla escrita el 2026-08-13 es inejecutable. [corrida: 2026-08-20-jueves]

## Baselines (corrida 2026-08-20-jueves)
| Infra | DB **113 MB** (1,4% de 8 GB) — 59 MB siguen siendo `net._http_response` (74 filas) y **16 MB `cron.job_run_details` con 0 filas vivas (NUEVO en el top-2)**; datos reales ~38 MB. 8 usuarios auth. Edge function **v213** (2026-08-18T01:36:38Z), **al dia con HEAD**. Frontend verificado POR CONTENIDO en 8306dbf. **4 pg_cron** (nuevo: `acciones-recomendadas-tick`, `50 10 * * *` UTC): 2.903 corridas en 10 dias, 0 fallos. Edge log 24h: 310 peticiones, **0 no-200**. Motor de acciones: corre diario, ~USD 0,010/dia, estados ok/parcial | 2026-08-20-jueves |
| Advisors performance (por SQL) | unindexed_fks **89** (igual) · unused_idx **80** (era 43 — el salto es por indices nuevos nunca escaneados en `gan_lotes`/`acciones_*`/`pest_*`, `stats_reset` es NULL asi que no hubo reinicio de estadisticas; **NO es hallazgo**) · sin_pk **9** (eran 3; los 6 nuevos son `respaldos.backup_095/099×3/100×2`, estado final buscado). Consulta de aplicacion mas lenta: `v_hato_estado_actual` por PostgREST 149,2 ms / 6 llamadas; `fn_clima_rollup_diario` subio de 100,5 a **229,7 ms** de media (27 llamadas, 1/dia — irrelevante) | 2026-08-20-jueves |

## Correccion de causa (corrida 2026-08-20-jueves, post-barrido)
- **La caida de la estacion Ecowitt del 2026-08-19/20 fue un CORTE DE LUZ prolongado en la
  finca, confirmado por Santiago** — no degradacion del sensor. **Revisar la entrada de arriba
  que decia "si vuelve a pasar, ya no es hardware esporadico: es la estacion": esa inferencia
  quedo refutada por el dueno.** Antes de escalar una caida de clima a hallazgo de hardware,
  preguntar por la luz: la finca tiene cortes largos y son la explicacion mas simple de un
  silencio total (a diferencia del `contador_congelado`, que si es del sensor).
  [corrida: 2026-08-20-jueves]
- **Implicacion de diseno que sobrevive a la causa**: los cortes de luz recurren, asi que la
  ausencia de reja de frescura en `ClimaCard`/`useSaludDatos` y la ausencia de gate de cobertura
  en `fn_clima_rollup_diario` son defectos **periodicos**, no anecdoticos. El peor caso del
  rollup es la restauracion de luz a media jornada: produce un dia parcial que pasa el gate de
  frescura de la 068 y se sella `ok`. Un dia sin NINGUNA lectura no inserta fila y es seguro.
  [corrida: 2026-08-20-jueves]

## Corrida 2026-08-24-drenaje-cierre

- **El detector de deriva (`scripts/check-deploy-drift.mjs`, PR #152) esta
  fusionado, es correcto, y NO ha corrido nunca.** `gh run list` sobre
  `deteccion-deriva-despliegue.yml` devuelve cero corridas y `gh secret list`
  devuelve vacio: falta el secreto de repositorio `SUPABASE_ACCESS_TOKEN`. Sin el
  el script sale 1 a proposito (falla cerrado), asi que **dispararlo antes de
  cargarlo no prueba nada**.
- **Validado todo lo que no depende del token**, y la logica acierta contra
  produccion: con el `updated_at` real del despliegue vivo
  (`1787586763349` = 2026-08-24T15:52:43.349Z) y
  `git log -1 --format=%cI origin/main -- supabase/functions/make-server-1ccce916`
  (2026-08-24T16:25:54Z), `evaluarDeriva()` devuelve `hayDeriva: true`,
  `horasDeDeriva: 0.6`. Es exactamente el agujero del webhook de Telegram: **el
  detector lo habria cantado**. Sus 8 tests unitarios pasan.
- **Ojo con el criterio de cierre de #22**: mientras la deriva sea real, el
  workflow sale ROJO **con razon**. Sale verde recien despues del despliegue que
  cierra #11. Un rojo aqui no es un fallo del detector.
- **El worktree no trae `node_modules` propio**: vive dentro del repo principal,
  asi que Node resuelve hacia arriba y usa el de `/Users/santiagoforero/Codigo/Escociaos`.
  Ese install esta incompleto (`@tailwindcss/node` declarado en `package.json` y
  ausente de `node_modules`), y **`npm run typecheck` falla por eso, no por el
  cambio de la sesion**. Se arregla con `npm ci` DENTRO del worktree. No
  diagnostiques ese error como una regresion del PR.

[corrida: 2026-08-24-drenaje-cierre]

---

## Corrida 2026-08-31-lunes

**Refutacion (fila nueva del ledger):**

| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| `infra/edge/cierre-por-updated_at` | Un despliegue de edge function con `updated_at` posterior al ultimo commit del arbol edge esta al dia | v236 tiene `updated_at` 2026-08-30T20:49:18Z contra un ultimo commit de 2026-08-29T02:21:02Z — **pasa la regla y aun asi le faltan 13 modulos de runtime y el modulo de inventario completo**. La regla de 2026-08-28 (cierre por contenido) ya lo decia; hoy queda probado que aplica tambien al **chequeo periodico**, no solo al cierre de un hallazgo. `scripts/check-deploy-drift.mjs` implementa la regla refutada — filado | 2026-08-31-lunes |

**Baselines:**

| Que | Valor | Corrida |
|---|---|---|
| Infra | DB **116 MB** (1,4 % de 8 GB; 77 MB siguen siendo maquinaria: `net._http_response` 59 MB/72 filas, `cron.job_run_details` 18 MB/0 vivas). **6 pg_cron activos**, los 6 `succeeded`, nuevo `ronda-inventario-tick` (jobid 9, `0 12 * * *`). Edge **v236** (2026-08-30T20:49:18Z) — **REGRESIVA, bundle = v224**. Vercel 5/5 READY/PROMOTED, alias en `cc19bdb` = HEAD. Errores edge 24 h: **1 no-200 de ~325** (un 500 en `/usuarios/crear`). `clima_lecturas` 292 filas, 3 min de atraso | 2026-08-31-lunes |
| Advisors (por SQL) | unindexed_fks **107** (era 89 — el salto son las 8 tablas `rondas_*`, 0–2 filas; fuera de alcance a proposito) · unused_idx **77** (era 80) · sin_pk **14** (eran 9; los 5 nuevos son respaldos de 107/129 en `respaldos`, estado final buscado). **Ninguno es hallazgo** | 2026-08-31-lunes |
| Consultas mas lentas | La mas lenta de aplicacion sigue siendo **`fn_clima_rollup_diario()` a 231,4 ms** (38 llamadas, 1x/dia) — plano contra 233,9 ms del 08-27. Ninguna consulta de aplicacion problematica | 2026-08-31-lunes |

**Navegacion:**
- **`get_edge_function` ya NO revienta el contexto**: el harness lo persiste solo a `tool-results/mcp-Supabase-get_edge_function-*.txt` y se le hace `grep` ahi. La nota vieja de «guardar a fichero con python» quedo obsoleta. Coste real: cero contexto.
- **`net._http_response` retiene ~HORAS, no dias.** Buscar ahi la respuesta de un cron de hace 2 dias no devuelve nada, y **eso NO es evidencia de que no corriera**. Para un job diario la ventana util es el mismo dia; si no, ir a `function_logs` por prefijo o al efecto en tablas de dominio.
- El cron 127 `ronda-inventario-tick` (jobid 9) **si disparo y el POST si llego**: `--> POST /make-server-1ccce916/inventario/ronda/tick 200 2s` el 2026-08-30T12:00:03Z. **Ese 200 es la prueba de que el modulo SI estuvo desplegado y luego se perdio** — el deploy regresivo fue 8 h despues.
- **NO se filo** (deliberadamente): `/usuarios/crear` devuelve 500 en vez de 409 ante correo duplicado (P3, 1 ocurrencia en 24 h, doble clic). Cortado por el cupo de 12. Arreglo: capturar `error.code === 'email_exists'` en `usuarios.tsx` y deshabilitar el submit en vuelo.


## Corrida 2026-09-03-jueves

### Estados aceptados
- **HASH VIGENTE VERIFICADO POR CONTENIDO: `487359f9568e1a5d353fd78ede4091a76d54a53cc5445eba7a341c591d5547e0`
  (v238, 2026-09-01T01:53:38.221Z, SANA).** Reemplaza al `4fba67c3...` de la v236 (regresiva) y al
  `3469d16c...` de la v223. El bundle es byte-identico al arbol de despliegue de `297a230`.
- **El P1 de la v236 quedo CERRADO en 4 llamadas.** La regresion la arreglo un despliegue del
  2026-09-01 01:53Z, **10 horas antes** del tick de arranque de septiembre (12:00Z), asi que el dano
  que el hallazgo predecia NO ocurrio. `rondas_avisos` tiene `recordatorio:2026-09` con
  `enviado_en = 2026-09-01T12:00:03Z`.

### Navegacion
- **EL CONTEO DE FICHEROS ES EL PRIMER PASO, NO EL TERCERO.** `get_edge_function` -> volcar a disco ->
  `find | wc -l` de los dos lados. 71 contra 71 alcanzables cerro la pregunta antes de elegir un solo
  identificador. Con la v236 daba 58 contra 71. **Cuesta una llamada y no exige acertar el marcador.**
- **Volcar el bundle a disco y diffear TODO el arbol es mas barato que el metodo de los tres testigos,
  y prueba mas.** Un `python3` que escribe los 71 ficheros, `comm` de las dos listas y un bucle de
  `diff -q`: da a la vez los ausentes, los sobrantes y los que difieren. Los tres testigos siguen
  valiendo cuando solo se sospecha de UN arreglo; para «se perdio un modulo entero», esto.
- **`rondas_avisos.clave` es la prueba conductual del tick de inventario** — formato
  `recordatorio:AAAA-MM`, `mes_omitido:AAAA-MM`, `reporte_cierre:<ronda_id>`. Una fila ahi prueba que
  el tick **hizo algo**, cosa que `cron.job_run_details` ('succeeded' siempre) no puede.
  Columnas reales: `clave, ronda_id, enviado_en, detalle` — **no hay columna `tipo`**.
- `rondas_inventario` se identifica por **`periodo`**, no por `mes`/`anio`.

### Baselines
| Que | Valor | Corrida |
|---|---|---|
| Infra | Edge **v238** (2026-09-01T01:53:38Z), **71/71 ficheros, byte-identica a `297a230`**. Vercel 4/4 READY, alias PROMOTED en `297a230` = HEAD, build **28,3 s**. **6 pg_cron activos, 0 fallos en 3 dias**; ronda-inventario-tick (jobid 9) 200 el 09-02. Errores de edge en 24 h: **0 no-200**. `clima_lecturas` 289 filas, **1 min de atraso**; 288/288 los dias 08-30 a 09-02, los cuatro `ok` | 2026-09-03-jueves |

### Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| `infra/edge/v236-regresiva-vigente` | La superficie servidor de la ronda de inventario sigue ausente y el arranque de septiembre se rompe | La v238 la restauro el 2026-09-01 01:53Z. Los 71 ficheros del bundle son byte-identicos al arbol de HEAD, `index.ts` incluido con su ruta `/inventario/ronda/tick`, y el aviso `recordatorio:2026-09` se escribio a las 12:00:03Z de ese mismo dia | 2026-09-03-jueves |

## Corrida 2026-09-07-lunes
- **Linea de salud**: Vercel 5/5 READY + 1 CANCELED benigno (cuatro merges en 100 s, Vercel cancela el build superado — **no filarlo como build fallido**), alias PROMOTED en HEAD, build 29,0 s · **edge `make-server-1ccce916` v238 del 2026-09-01, SIN DESPLEGAR desde entonces** · 0 errores de edge en 293 peticiones/24 h · consulta de aplicacion mas lenta `fn_clima_rollup_diario()` 219,9 ms 1x/dia · DB **119 MB** (1,5% de 8 GB; 78 MB son maquinaria: `net._http_response` 59 MB, `cron.job_run_details` 19 MB) · **6 pg_cron, 2.051 corridas en 7 dias, 0 fallos** · `clima_lecturas` 3 min de atraso, 288/288 los dias 09-05 y 09-06.
- **Advisors por SQL**: unused_idx 82 (era 77) · sin_pk 14 · 110 tablas. **Ninguno es hallazgo.**
- **LA SONDA HTTP SUSTITUYE A LA DESCARGA DEL BUNDLE.** Ver `_compartida.md`. `/health` 200 + ruta nueva 404 = bundle anterior a esa ruta, sin depender de `updated_at` ni de hashes guardados.
- **El detector de deriva `deteccion-deriva-despliegue.yml` NO tiene ningun paso de aviso.** Escribe en `$GITHUB_STEP_SUMMARY` y sale distinto de cero; el `actor` del cron es `thinksid`, asi que el correo va a `subs@thinksid.co`. **Rojo desde el 09-04 (corridas 12, 13, 14) y nadie se entero en 3 dias.** Un `conclusion: failure` en Actions NO es una notificacion. Filado aparte del #66: aquel es la comparacion, este es la ausencia de aviso.
- **`net._http_response` retiene ~6 horas exactas.** Los ticks de 10:45/10:50/11:00 UTC caben; el de 12:00 no ha corrido cuando el barrido de las 11:00 lo busca. **Consultarla SIN join a `net.http_request_queue`** — la cola se drena y el join borra filas que si existen.
- **#55 con evidencia nueva**: los tres `net._http_response` de hoy llevan `status_code NULL` y `err = "Timeout of 5000 ms reached"`. **La duracion real del tick del hato fue 31.054 ms, 6x el presupuesto de pg_net**, y aun asi completo bien (36 generadas, 36 enviadas). El timeout sigue siendo cosmetico, pero 31 s es marca nueva.
- **`mcp__github__actions_list` sobre `thinksid/escocia-backups` NO CORRE** desde esta sesion (alcance de repos). No es fallo de allowlist. **El chequeo de respaldos no es ejecutable aqui — dejar de intentarlo.**
- **`postgrest_logs` lleva un ~12/hora estable de "Warp server error: Thread killed by timeout manager"** (296 en 24 h, plano en todas las horas). **Ruido de fondo, no senal de defecto.**

---

## Corrida 2026-09-10-jueves

### Linea de salud
Vercel 6/6 READY/PROMOTED, alias en `3cd5509` = HEAD, build 27,2 s, ultimo despliegue 2026-09-10T08:55:33Z
· edge `make-server-1ccce916` **v248 (2026-09-09T09:22:25Z), VERIFICADA POR CONTENIDO, al dia con
`origin/main`** · edge `informes-visita-proponer` **v2 (2026-09-03T12:03:08Z), DERIVADA 7 dias** · 6
pg_cron, 876 corridas en 3 dias, 0 fallos · advisors de seguridad identicos al baseline · DB 120 MB ·
`clima_lecturas` 0 min de atraso.

### Verificacion por contenido de la v248 — los marcadores que sirven
`sin_anio` x4 y `requiereAnio` x11 (solo existen desde `ad0ce1b`, 2026-09-09T09:16:48Z, el commit mas
nuevo del arbol edge). Control positivo `leerFechaFutura` x7. Tambien `exitAll` x2 (`c808ec5`) y
`fn_hato_registrar_tratamiento` x2.
**El conteo de ficheros cierra la pregunta antes que cualquier grep**: bundle 78, repo 81, y la diferencia
son EXACTAMENTE los 4 solo-tipo ya conocidos (`acciones-render.ts`, `acciones-tipos.ts`,
`importHato/tipos.ts`, `telegram/types.ts`); 0 ficheros en el bundle que no esten en el repo.

### El detector de deriva solo mira UNA de las dos edge functions
`scripts/check-deploy-drift.mjs:23-24` fija `FUNCION_POR_DEFECTO` / `RUTA_DESPLEGADA_POR_DEFECTO` a
`make-server-1ccce916`. El script **ya lee** `EDGE_FUNCTION` y `EDGE_FUNCTION_PATH` del entorno (lineas
117, 128), asi que cubrir la segunda es cambio de **workflow**, no de codigo. Anexado al hallazgo #78.
`informes-visita-proponer` se desplego **6h27m ANTES** del commit que la modifica (`3b3ffd3`) y no se ha
vuelto a desplegar; probado por contenido (el repo declara `temas`, el bundle desplegado no contiene esa
cadena). No rompe nada hoy: `clienteProponer.ts:80,90` rellena los chips en el navegador.

### Firma nueva de error — primera aparicion 2026-09-08T20:55:09Z
`[clima-sync] Supabase insert failed (504): {"message":"Gateway Timeout"}`, siempre con
`--> POST /clima/sync 500 6s`. 0 en las 24 h previas, 5 el 08-09, 3 el 09-10.
**Cada 500 cuesta exactamente una lectura**: los huecos de 10 min en `clima_lecturas` casan uno a uno con
los 500. `postgres_logs` limpio en la misma ventana → el fallo es de PostgREST/gateway, no de la base.
**El cron dice 864/864 sin fallos**, o sea que por el lado de `cron.job_run_details` esto es invisible.
Arreglo propuesto y no filado (P3, tope de 5): un reintento acotado sobre 5xx; el write es idempotente por
`UNIQUE(station_id, timestamp)` de la 029.

### El cron 121 y el guardarrail `debeReagregarDia` FUNCIONAN — dejar de dudarlo
Corrida 2026-09-10T11:00Z: 5 candidatos, `0/5 resueltos a 'ok', 3 dejado(s) intacto(s) por cobertura
menor`, con la razon por dia en el log (`Ecowitt devolvió 206 lectura(s) y la fila ya declara 225`).
**Ese mensaje es la forma mas barata de saber si un hueco es de la estacion o del sync**: si Ecowitt
tampoco tiene las horas, el sync no tuvo la culpa.
Consecuencia aceptada: un dia parcial **se queda parcial para siempre** cuando Ecowitt tampoco las tiene.

### El tick del hato bajo de 31.054 ms a 11.899 ms
(2026-09-10T10:45:14Z, 179 animales, HTTP 200 en 12 s). Ya no roza el presupuesto de `pg_net` como el
09-07.

### Sin novedad, para no re-mirarlo
Las 23 tablas sin PK estan TODAS en `respaldos`, 0 en `public` — estado final buscado por la 081.
`unused_idx` 80 (era 82 el lunes). Advisors: 26 `rls_enabled_no_policy`, 2 `anon_security_definer`
(accept permanente), 3 `authenticated_security_definer`, 1 `auth_leaked_password_protection`.
**El chequeo de respaldos de `thinksid/escocia-backups` sigue FUERA DEL ALCANCE de repos de la sesion.
No es fallo de allowlist y no se vuelve a filar.**

## Corrida 2026-09-14-lunes

- **Línea de salud**: Vercel PROMOTED en `2eb472e` = HEAD (build 27,8 s) · edge
  `make-server-1ccce916` **v253 (2026-09-14T02:13:55Z), VERIFICADA POR CONTENIDO: 78/78
  ficheros byte-idénticos al árbol de HEAD, 0 diffs** · `informes-visita-proponer` v3 —
  **la deriva de 7 días del 09-10 quedó CERRADA, no re-filar** · 6 pg_cron, 0 fallos
  aparentes en 7 días · DB 122 MB.
- **`[clima-sync] Supabase insert failed (504)` escaló 30×**: 3/24 h el 09-10 → **143 de 288
  corridas en 24 h (49,7%)** hoy. Quiebre el **2026-09-08**. `lecturas_count` diario:
  288 hasta el 09-06 → 221 · 225 · 284 · 240 · 149 · 150. **La base NO es la causa y ya está
  descartado**: 1688 kB, 176 filas, 0 muertas, 16/60 conexiones, `postgres_logs` limpio.
- **`Warp server error: Thread killed by timeout manager` ya NO es ruido inocuo.** El 09-07
  se midió 296/24 h con 0 errores de clima y se declaró ruido; hoy son 165 **con 143 fallos
  reales**. **No usarla sola, pero tampoco descartarla sin cruzarla contra los no-200.**
- **EL VOLCADO DEL BUNDLE ANIDA BAJO `make-server-1ccce916/`.** Los `files[].name` salen como
  `make-server-1ccce916/chat.tsx`. Un `comm` contra el árbol del repo sin quitar el prefijo
  devuelve **78 «solo en bundle» y 82 «solo en repo»**, o sea una falsa deriva total.
- **Para saber si la edge function está desplegada NO hace falta `get_edge_function`
  (~1 MB).** `list_edge_functions` da `version` y `updated_at` en **epoch MILISEGUNDOS**;
  compararlo contra `git log -1 --format=%aI -- supabase/functions/make-server-1ccce916` es
  el criterio del propio `scripts/check-deploy-drift.mjs`. Barato y concluyente.
- **`scripts/deploy-drift-state/<slug>.json` es la línea base de hash y se lee gratis del
  repo.** Comparar contra `list_edge_functions.ezbr_sha256`: si difieren, hubo despliegue
  nuevo (bundle fresco, **no** republicación).
- **El despliegue ya NO sale de un worktree local de Mac**: el `entrypoint_path` de la v253
  apunta a `/home/runner/work/...`, o sea GitHub Actions. **La nota del 2026-08-24 sobre
  «un despliegue puede no corresponder a ningún commit de main» ya no describe el mecanismo.**
  Ojo: `.github/workflows/deteccion-deriva-despliegue.yml` **DETECTA, no despliega** — no
  volver a buscar un workflow de despliegue, no lo hay.
- **Un despliegue al día NO implica que la migración compañera haya corrido.** La 147 lo
  probó al revés de lo habitual: mitad de edge desplegada, migración sin aplicar.
- **Consulta de aplicación más lenta: ninguna.** El top por media son las consultas del
  propio barrido contra `cron.job_run_details` (~19 MB) — **descontarla del top** como ya se
  descuenta `pg_net`.

### 2026-09-14 (sesion en vivo) — la causa raiz, y DOS refutaciones de lo filado esta manana
- **El fallo es del carril edge-runtime -> PostgREST, NO de la plataforma entera.** Navegador
  263 peticiones / 0 fallos contra edge-runtime 416 / 153 fallos en la misma ventana. Ver la
  consulta canonica en `_compartida.md`. **Partir `edge_logs` por User-Agent antes de culpar
  al gateway.**
- **REFUTADA la serie de duracion del tick del hato como sintoma de degradacion.** `duracion_ms`
  no sigue al volumen de datos sino a los **mensajes de Telegram** (~280 ms por `sendMessage`
  secuencial): 09-07 = 108 mensajes / 31.054 ms; 09-11 = **3 mensajes / 3.293 ms**.
  `animales_evaluados` es **179 en las 18 corridas** y no se mueve. **El dia antes de la caida
  el tick corrio en 3,3 s.** La lectura de «degradacion lenta que termino en caida dura», que
  el verificador de la manana dio por buena, es falsa.
- **REFUTADO el diagnostico de que un INSERT de una fila tarda >6 s.** La base esta sana:
  `v_hato_estado_actual`, la lectura mas pesada del tick, corre en **123 ms** (`EXPLAIN ANALYZE`,
  796 buffers, todos aciertos). 22 conexiones, 1 activa, transaccion mas larga 00:00:00.
  **Un ticket de soporte redactado como «INSERT lento» manda a Supabase a mirar la base, que
  esta bien.** El sintoma que se reporta es el reparto navegador-contra-edge-runtime.
- **Un handler que devuelve error sin registrarlo es invisible tres dias.**
  `respuestaError` de `hato-alertas-tick.ts` descarta el mensaje, y `registrarCorridaTick` es
  la ULTIMA sentencia — asi que un fallo temprano no deja ni log ni fila. **Al auditar un
  endpoint, mirar si su camino de error escribe algo ANTES de confiar en el silencio.**

## Corrida 2026-09-17-jueves

### EL CARRIL edge-runtime -> PostgREST ESTA CERRADO — refuta mi propio P1 del lunes
| Huella | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| `infra/postgrest/carril-edge-runtime-504` | El carril falla ~37% con 504 | 09-16T11:10Z->09-17T11:00Z: **edge-runtime 66 peticiones, 0 de 5xx**; navegador 1.113/0. Confirmado en tabla de dominio: `lecturas_count` 288/283/288 y `hato_alertas_tick_runs` `ok` 15/16/17 | 2026-09-17-jueves |
| `infra/postgrest/warp-es-senal` | «Warp server error: Thread killed by timeout manager» ya no es ruido | 157 en 24 h con **0** peticiones fallidas. Vuelve a ser ruido. Nunca usarla sola; cruzarla contra los no-200 | 2026-09-17-jueves |

### LA CONSULTA DE ORIGEN, CORREGIDA PARA COMPOSIO
`SUPABASE_RUN_READ_ONLY_QUERY` **NO ve la tabla `logs`** (`42P01`). Por Composio va
`SUPABASE_GET_PROJECT_LOGS` y las fuentes son NOMBRES DE TABLA, sin `source=` ni
`log_attributes`:
```sql
select case when h.user_agent like 'Deno/%' then 'edge-runtime'
            when h.user_agent like 'Mozilla/%' then 'browser' else 'otro' end as origen,
       resp.status_code as status, count(*) as n
from edge_logs
cross join unnest(metadata) as m
cross join unnest(m.request) as r
cross join unnest(r.headers) as h
cross join unnest(m.response) as resp
where r.url like '%/rest/v1/%' group by 1,2
```
**Sin `iso_timestamp_start`/`iso_timestamp_end` la ventana es ~1 HORA, no 24.** Una primera
consulta dio 24 filas y parecia «casi no hay trafico»; con ventana explicita, 1.179.

### FIRMA DE ESTACION MUERTA (distinta de carril caido) — y su severidad real
`net._http_response` devuelve **200** sostenido con `{"message":"No data available","synced":0}`
y el reintento de la 121 devuelve `consultaOk:false / "sin datos de Ecowitt para ese dia"`.
Cuando la History API tampoco tiene el dia, el dia es **IRRECUPERABLE**; no esperar a que
venza la ventana de 21 dias. Misma firma que 2026-08-28, el unico dia ausente en 90.
**PERO NO ES P1**: el Tablero General ya muestra «Sin dato reciente del clima»
(`Dashboard.tsx:100` -> `ClimaCard.tsx:132`) y ~27 h iguales pasaron el 27-28 de agosto.
Lo que falta es la alerta PUSH: **cero claves `clima.*` en `alertas_catalogo`** (5 hato,
3 inventario). Filado P3.

### EL CRON 121 REPARA HACIA ATRAS Y SE PUEDE MEDIR
Los dos dias que el lunes reporte en 149 y 150 lecturas hoy estan en **240 y 271**. Al
evaluar una perdida de clima, **volver a consultar `lecturas_count` unos dias despues**
antes de darla por definitiva.

### LA AUSENCIA DE FILA ES LA SENAL
Faltan `hato_alertas_tick_runs` de los dias 09-12/13/14 y existen 09-11 y 09-15: son
exactamente las corridas que abortaban con 500. `registrarCorridaTick` corre ultimo, asi que
un aborto temprano no deja nada. **Un camino de error que no escribe es invisible.**

### ESTADOS ACEPTADOS
- Vercel 5/5 READY/PROMOTED, alias en `55ca4af`. Deriva de despliegue 0
  (`scripts/deploy-drift-state/` fija `a4f3ce6`, el ultimo commit que toca el arbol edge).
- 6 pg_cron activos. 0 no-200 de edge function en 24 h.
- **Falsa alarma descartada**: `a4f3ce6` retira `informes-visita-proponer` y manda al
  navegador al gemelo; parece la mina de la leccion 105 y NO lo es — el gemelo existe en el
  paquete desplegado desde `0607a09` (09-08).
- El reintento de la PR #265 esta vivo en los dos arboles (`clima.tsx:300`,
  `hato-alertas-tick.ts:212`) pero **todavia no lo ejercito un 504 real**: shipped, no probado.

## 2026-09-18 — el conector de escritura perdio `apply_migration` (ESCO-114, P1)

Hecho completo, con la refutacion que lo acompana, en `_compartida.md`
(seccion "Corrida 2026-09-18-viernes"). Resumen de tres lineas para no re-investigarlo:

- `mcp__Supabase_Escritura__apply_migration` **no existe en la sesion**; el `execute_sql` que
  aparece en su lugar resuelve **`supabase_read_only_user`, `default_transaction_read_only = on`**.
- **NO es un agujero de seguridad** — esa lectura se filo y **murio en verificacion**. El conector
  perdio escritura, no gano. Falla del lado seguro.
- El carril `ddl_aditivo` del viernes queda inerte hasta que Santiago lo restaure en la Routine.
  **Ningun rodeo por Composio** (`CLAUDE.md` §6/§12 lo prohiben en cualquier fase).

## Corrida 2026-09-21-lunes

### Estados aceptados (nuevos)
- **Las migraciones 155 y 156 NO tienen fila en el ledger y SÍ están aplicadas.** `schema_migrations` salta de `20260916154436` (147) a `20260917204545` (158). La prueba está en el catálogo vivo, no en el ledger: `cron.job where jobname like '%acciones%'` = 0, y `novedades_uso` existe con 23 filas. **Sexta confirmación de que el ledger no es autoritativo. No refilar como «migración sin aplicar».**
- **El doble `ocr_fallo` de pesaje del 2026-09-20 04:59Z es usuario, no defecto.** Subieron la liquidación de El Pomar por la ruta de pesaje; el mensaje de error pregunta literalmente eso y el usuario se corrigió en 34 s (objeto en `hato-liquidaciones-fotos` a las 05:00:34Z). **No volver a leer un `ocr_fallo` como fallo de tubería sin mirar qué bucket recibió objeto en los 60 s siguientes.**
- **`acciones-recomendadas-tick` confirmado retirado.** `cron.job` tiene **5 jobs, no 6**; 5/5 `active` es el estado sano y la línea base de 6/6 queda superada.
- **`list_edge_functions` devolviendo UNA sola función es correcto**: `informes-visita-proponer` sigue retirada desde el 2026-09-16.
- **La 140 SÍ está desplegada** (ya estaba en `_compartida.md:1539`, reconfirmado): 18 filas `hato_tratamientos` con `fuente='telegram'` entre 09-09 y 09-12. El `CLAUDE.md:378` que dice lo contrario es el hallazgo ESCO-118, no una duda técnica.

### Refutación de esta corrida
- **El hallazgo «monitoreo congelado 26 días» NO se filó, y la razón importa.** Se midió con `max(fecha_inicio)` de `rondas_monitoreo` = 2026-08-26. Pero la ronda R30 **cerró el 2026-09-18** con 44 obs / 12 sublotes, y la cadencia real es de ~33-35 días entre rondas, así que la próxima cae ~09-23/09-30. **`max(fecha_inicio)` no mide abandono; hay que mirar `fecha_fin` y la cadencia.** Usage Analytics lo tenía en su sección «cadencia que NO es abandono». Umbral acordado: **a partir del 2026-10-05 un cero sí es señal.**

### Navegación (nueva)
- **`net._http_response` NO tiene columna `url`.** Columnas: id, status_code, content_type, headers, content, timed_out, error_msg, created. Para separar endpoints hay que filtrar por `content` (`not like '%Ecowitt%'` aísla lo que no es el sync de 5 min). Ventana viva ~6 h, no 7. **Tres consultas se perdieron esta corrida por asumir `url`.**
- **`hato_alertas_tick_runs` usa `ejecutado_at`, no `created_at`**, y los contadores son `generadas`/`enviadas`/`escaladas`, sin prefijo.
- **Verificar el despliegue de edge function cuesta 2 llamadas y es concluyente**: `list_edge_functions` da `ezbr_sha256`, y `scripts/deploy-drift-state/<slug>.json` lo trae del repo. Iguales = cero deriva. No hace falta `get_edge_function` (~1 MB).
- **La paridad de los dos árboles edge se comprueba con `tail -n +2` + `diff -q` en bucle**: 74 ficheros, 0 diffs reales hoy. **El conteo crudo de `diff -w -q` creció de 16 a 24 ficheros porque los árboles crecieron — el conteo NO es la señal, el diff sin la línea 1 sí.**
- **Leer `scripts/deploy-drift-state/<fn>.json` POR COMMIT**, no con `git log -p`: este último sólo imprime líneas que cambiaron, así que una corrida donde el hash se mantuvo no muestra línea de hash y la secuencia parece discontinua. La forma por-commit es la que destapó el falso positivo del 09-18 (ESCO-126).

### Baselines 2026-09-21
DB **124 MB** / 8 GB (18/60 conexiones) — **80 de los 124 son bloat de plataforma**: `net._http_response` 59 MB / 72 filas vivas y `cron.job_run_details` 21 MB / 0 tuplas vivas (crece ~2 MB/semana). Storage **251 MB / 300 objetos** en 8 buckets: reportes-semanales 121 MB/55, **informes-visita 59 MB/201 (el que más rápido crece)**, chequeos-fotos 43 MB/10, hato-liquidaciones 13 MB/13, hato-pesajes 10 MB/13.
Edge **v264** (2026-09-19T15:43:43Z), `ezbr_sha256` **`7139fbadbb26a16458ef1a04db000560764b586a0d04cbaa75426669ad218b6d`** = commit `a5e5987`, **deriva 0, desplegada 66 s después del commit**. Vercel **5/5 READY**, prod alias = HEAD `1672794`, build 31,7 s.
**5 pg_cron activos, TODOS verificados a HTTP 200 en `net._http_response`** (no en la señal verde de `cron.job_run_details`, que miente). Clima: última lectura 2026-09-21 11:10:01Z, **288 lecturas/24 h**, `lecturas_count` 09-18/19/20 = 288/287/288.
**Estación RECUPERADA** tras el corte: silencio actual 0,03 h. **Perdidos permanentemente 2 días**: 09-16 (11 lecturas) y 09-17 (189), ambos sellados `cobertura_parcial`.
`hato_alertas_tick_runs`: **7 corridas `ok` seguidas** (09-15..09-21), 179 animales, 1.643–2.428 ms. **ESCO-106 y ESCO-97 aguantan.**
Rendimiento: ninguna consulta de aplicación por encima de ~100 ms de media. La mayor real es `fn_clima_rollup_diario()` a 205,3 ms × 59 llamadas, una vez al día.

## Corrida 2026-09-24-jueves

### Linea de salud
Vercel PROMOTED en `db0897e` = HEAD · edge **v265 (2026-09-23T09:26:28Z)**, `ezbr_sha256`
**`86d6f5cbff2e3035709b704106f701ceb6c5dd9d25ade013a69dfe091f58fe49` = commit `ba2aeb6`**,
deriva 0 · **320 peticiones de edge function / 0 no-200 en 24 h** · edge-runtime -> PostgREST
**591 / 0 de 5xx** · `postgres_logs` 0 errores · **5 pg_cron, 907 corridas / 0 fallos en
3 dias** · clima 2 min de atraso, 288/288 los dias 09-21/22/23 · DB 125 MB / 8 GB ·
migraciones 160-166 en `main` Y en el ledger · arboles edge 74/74, **0 diffs reales**.

### EL DESPLIEGUE QUE `5cdddcc` DABA POR FALTANTE YA HABIA OCURRIDO
v265 salio **7 minutos despues** del ultimo commit del arbol edge (`ba2aeb6` 09:19:26Z ->
09:26:28Z) y **el hash se movio** de `7139fbad…` a `86d6f5cb…`, que es la pata que
`updated_at` no puede dar. Tercera pata: la corrida **#31** de
`deteccion-deriva-despliegue.yml` con `conclusion: success`.
**`scripts/deploy-drift-state/<slug>.json` se escribe con `if: always()`**, asi que su sola
existencia NO prueba ausencia de deriva — la prueba es la `conclusion` del workflow, via
`actions_list method=list_workflow_runs`. Barata y concluyente; anadirla al chequeo de cada
corrida.

### TRAMPA CARA: `SUPABASE_GET_PROJECT_LOGS` DEVUELVE **410 GONE** (ESCO-131)
El slug de Composio sigue pegandole a `analytics/endpoints/logs.all`, que Supabase retiro
(changelog 48235). **El camino que SI funciona es `mcp__Supabase_Escritura__query_logs`**,
con la forma **VIEJA**: tabla `logs`, `source='edge_logs'`,
`log_attributes['response.status_code']` — no `cross join unnest(metadata)`. El match es
`positionCaseInsensitive(...)>0`, **no `ILIKE`**, y **la ventana es ~24 h** (dos dias atras
da `FetchException`). **Agregar `query_logs` al preflight**: este preflight paso en verde
con el lane de logs roto, porque resolver un slug no es lo mismo que el slug funcione.

### EL BACKFILL DE LA 164 TERMINO SOLO Y SE DESPROGRAMO SOLO
28/28 `hecho`, todos HTTP 200, `intentos = 1`, cero `fallo`; tramo 28 cerrado
2026-09-24T10:43Z. `cron.job` vuelve a **5 jobs**. `cobertura_parcial` bajo de **25 a 13**,
`lluvia_total_mm` NULL en **0 de 187 dias**, y `reconstruido` **disparo por primera vez**:
2026-04-15, contador y evento coinciden en 12,70 mm. **2026-09-16 es irrecuperable**
(`"sin datos de Ecowitt para ese dia"`), misma firma que el 2026-08-28.
**Columna de orden de `respaldos.clima_backfill_164_tramos` es `n`, no `orden`.**

### LA GUARDA DE LA 166 PROTEGE LA LLUVIA Y REGALA EL SOL — residuo de ESCO-121
Los 6 dias «restaurados desde la foto» vuelven a la fila ANTERIOR al backfill, que es de
antes de que `horas_sol_duracion` se calculara nunca. Resultado: **3 dias de cobertura buena
se quedan sin sol para siempre** — 2026-07-09 (268 lecturas, `ok`, 28,19 mm), 2026-08-21
(249), 2026-08-29 (288) — y `clima_lecturas` se poda a 24 h, asi que no hay segunda
oportunidad. **El log del tramo dice «restaurado desde la foto», que se lee como «sin
dano», y no lo es del todo.** Global: 95 de 187 sin sol, pero **82 son el grupo B**
(decision del dueno); el grupo A quedo 67 de 79.

### Cero liquidacion en `hato_capturas_foto` NO es defecto
El ultimo objeto de `hato-liquidaciones-fotos` es del 2026-09-20T05:00:34Z, **anterior** al
despliegue de la v265. No ha habido carga que instrumentar. **Antes de leer una tabla de
instrumentacion vacia como fallo, mirar si el bucket recibio algo despues del despliegue.**

## Corrida 2026-09-28-lunes
- Linea de salud: Vercel 5/5 READY/PROMOTED, alias en ad8d7ce. Edge v266 (2026-09-25T12:50:21Z), ezbr_sha256 cc85e523… = f33a943 (ultimo commit del arbol edge). Drift run #37 success; #33/#34 rojos = secreto 401/403 que arreglo #294, no deriva. DB 126 MB (81 MB = net._http_response 59 + cron.job_run_details 22). Storage 253 MB / 302 objetos. 21 conexiones.
- PR #292 VIVO, verificado por contenido: hash edge coincide; POST anonimo /clima/actualizar -> 401 (ruta desconocida -> 404); 'clima/actualizar' presente en ClimaDashboard-*.js; candado 169 funciona.
- CANDADO 169: `vence_en IS NULL` = LIBRE. `dueno` no nulo NO significa tomado (soltar solo pone vence_en NULL).
- Paridad de arboles: 0 diffs reales.
- Tolerancia de lluvia 'ok' (122) medida y descartada: GREATEST(0,5 mm;10%) > un tic (0,25) -> 3 dias de 117 con evento 0 y contador 0,25 (05-14, 08-06, 09-20), 4,38 mm en total, invisible bajo UMBRAL_LLUVIA_MATERIAL_MM=10. NO re-investigar.
- Alertas hato generadas con 0 envios = por diseno (web-only 142). Tick 1,2-1,8 s, ok 8 dias seguidos.
- Build Vercel subiendo: 44,8 s (ad8d7ce) vs 27-31 s en septiembre; vite build local 23,1 s -> el extra es install/cola. Vigilar, no hallazgo.
- Payload inicial 402 KB gzip (373 JS + 28,6 CSS) vs 386 KB el 08-10. vendor-recharts 124 KB gz eager por modulepreload = el mayor.
- Suite: 189 ficheros / 3.946 pruebas verdes; tsc limpio; lint 0/919.
- NAVEGACION: en query_logs el trafico de la edge function esta en `function_edge_logs` (log_attributes['response.status_code']); `edge_logs` filtrado por make-server da VACIO. edge_logs solo para PostgREST.

## Corrida 2026-10-01-jueves
- Linea de salud: Vercel 7eb15b7 = HEAD, READY/PROMOTED, build 34,1 s. **El pico de 44,8 s era cola/install, no tendencia: vigilancia cerrada.** Edge v266, hash = f33a943, deriva 0; detector #38/#39/#40 success. function_edge_logs 301/301 en 200 (24 h). 5 pg_cron, 0 fallos en 3 dias. DB 126 MB, 13 conexiones.
- **Estacion muerta otra vez desde 2026-10-01 05:50Z** (ESCO-137, P2): 200 + {"No data available","synced":0}, '[clima-sync] Empty data from Ecowitt' en cada sync. Tercer episodio (08-28, 09-16/17, 10-01). Pasa a P1 si supera 48 h (2026-10-03 05:50Z). Re-medir lecturas_count de 10-01 el lunes 10-05.
- clima-backfill-164 desprogramado; respaldos.clima_backfill_164_tramos 28/28 'hecho'. cron.job = 5 jobs.
- Clima 09-25..09-30: 288/288, hueco max <= 5,67 min; 'reconstruido' disparo 09-26 y 09-29 (0,00 mm). Sano.
- El 404/NULL de net._http_response a las 12:00:00Z es timeout cosmetico de pg_net (aceptado), no fallo.
- thinksid/escocia-backups no esta permitido para las tools de GitHub de esta sesion: el estado del backup nocturno NO CORRIO.

## Corrida 2026-10-05-lunes

- sin_hallazgos. ESCO-137 cerrado con evidencia: oscuridad 2026-10-01 05:50Z → ~10-02 13:50Z (~32 h). Días perdidos permanentes: 10-01 (11 lecturas; Ecowitt «sin datos») y 10-02 (183, `omitido`). Cuarto episodio (08-19/20, 08-28, 09-16/17, 10-01/02): corte del lado de la finca; la History API tampoco tiene los datos. [corrida: 2026-10-05-lunes]
- MÉTODO: para fechar el regreso de la estación cuando `clima_lecturas` ya se podó y `query_logs` da vacío, usar `fecha 05:00Z + cobertura_hueco_max_min`, contrastado con `288 − hueco/5 ≈ lecturas_count`. Vale cuando `ultima_lectura_en` está al final del día. `query_logs` sobre una ventana de más de 2 días devuelve n=0 sin error: no es evidencia de nada. [corrida: 2026-10-05-lunes]
- Baselines: DB 127 MB (60 net._http_response + 23 cron.job_run_details). Storage 256 MB / 305 objetos. Edge v266 `cc85e523` = `f33a943`, deriva 0; detector #41–#44 en verde. Vercel PROMOTED en `22b2265`, build 38,5 s. 5 crons, 2.044 corridas en 7 d, 0 fallos. Advisors: ufk 110, unused_idx 39, no_pk 48 (todo respaldos), mpp 479. Consulta más lenta `fn_clima_rollup_diario` 197,3 ms. [corrida: 2026-10-05-lunes]
- `unused_index` bajó de 80 a 39 con `stats_reset` NULL: son escaneos nuevos de índices recientes, no un reset. No filar. [corrida: 2026-10-05-lunes]

## Corrida 2026-10-08-jueves
- Edge **v272** (2026-10-07T15:10:31Z, `verify_jwt=false`), `ezbr_sha256` `ed115fab0b35188f598ac6a02e73c936127b681d53ab106843e4eb708060caa7` = `abadada`. Drift 0; detector #47 verde. Supera los hashes de v269 `22ccd277…` y v271 `7ecfd539…` (verify_jwt=true). [corrida: 2026-10-08-jueves]
- METODO: un 401 en `function_edge_logs` SIN linea en `function_logs` = el gateway rechazo (verify_jwt), no el handler. 503 + `worker boot error` = bundle que no arranca. Revisar `verify_jwt` en `list_edge_functions` cada corrida: el detector de deriva no lo mira (ESCO-148). [corrida: 2026-10-08-jueves]
- `lluvia_confianza='reconstruido'`: 0 → 1 → 2 → 3/3 por semana desde 09-21. La 122 lo cubre (valor del acumulador de evento). Vigilar tendencia; no filar mientras `lluvia_mm_evento` este poblado. [corrida: 2026-10-08-jueves]
- 1 `[Esco] stream controller cannot close or enqueue` (10-07 13:41:38Z). Filar solo si se repite. [corrida: 2026-10-08-jueves]
- Lineas base: DB 127 MB, 17 conexiones. 5 pg_cron, 0 fallos en 3 dias. hato-alertas-tick a las 12:30Z, 10-07 `ok` 1.471 ms. Build local 24,4 s. [corrida: 2026-10-08-jueves]

## Corrida 2026-10-12-lunes
- Apagón 5 de la estación (patrón ESCO-137): oscura de 2026-10-09 00:45:02Z a ~2026-10-10 14:10Z (~37 h). 10-09 SIN fila en clima_resumen_diario, perdido (Ecowitt «sin datos»). 10-08 (238) y 10-10 (178) cobertura_parcial. Episodios: 08-19/20, 08-28, 09-16/17, 10-01/02, 10-08/10; intervalo ya de 7 días. Filado ESCO-152 (P2 decision): no hay clave clima en alertas_catalogo. [corrida: 2026-10-12-lunes]
- MÉTODO: un día sin fila en clima_resumen_diario no aparece con un `where fecha >= …`. Usar generate_series + left join. cobertura_hueco_max_min > 45 oculta filas viejas donde la columna es NULL. [corrida: 2026-10-12-lunes]
- Edge v273 (2026-10-10T15:25:46Z, verify_jwt=false), ezbr 0adeb2c4…6524 = drift-state de da5f5a6 (#316 + #320 en vivo). Drift 0. Detector #49–#51 success tras #322. /health anónimo 200. [corrida: 2026-10-12-lunes]
- Baselines 2026-10-12: DB 128 MB (net._http_response 60 MB, cron.job_run_details 24 MB, +1 MB/semana), 17 conexiones · Storage 259 MB / 307 objetos · Vercel PROMOTED a852d3e, build ~33 s · payload inicial 405 KB gzip · 5 crons, 1.236 corridas en 72 h, 0 fallos · hato tick 6 ok seguidos · suite 204 ficheros / 4.175 pruebas, tsc limpio, lint 0 / 909 warnings, vite build 18,7 s · árboles edge 78/78, 0 diffs reales (index.tsx difiere sólo en newline final) · consulta más lenta fn_clima_rollup_diario 195,5 ms. [corrida: 2026-10-12-lunes]

## Corrida 2026-10-15-jueves
- sin_hallazgos. Edge v274 (2026-10-12T15:41:28Z, verify_jwt=false), ezbr `432e499b…` = drift-state `d631168`, deriva 0; detector #52–#54 success. Vercel PROMOTED `ca28ef1`, build 39,9 s. [corrida: 2026-10-15-jueves]
- METODO: `VERCEL_GET_DEPLOYMENTS` sin `target` devuelve primero los previews (hoy los de la PR #324). Pasar `"target":"production"`. [corrida: 2026-10-15-jueves]
- Firma nueva, aislada: `[clima-sync] Ecowitt API HTTP 525` → 502 en 2026-10-15 02:20Z, una lectura perdida, upstream. Filar solo si se repite ≥3 veces en 24 h. [corrida: 2026-10-15-jueves]
- ESCO-152 / 180: clima_avisos = 0 filas (sin silencio >3 h desde el deploy). Shipped, no probado. En el proximo apagon verificar fila en clima_avisos y log `[clima-silencio]`. [corrida: 2026-10-15-jueves]
- `reconstruido` 8 de 29 dias en 30 d: la causa la explica ESCO-155 (lectura de medianoche con contador de ayer), no degradacion del feed. Re-medir despues del arreglo. [corrida: 2026-10-15-jueves]
- Lineas base: DB 129 MB, 21 conexiones, 5 crons / 873 corridas / 0 fallos en 72 h, suite 205 / 4.187, lint 0 / 909, tsc limpio, entry JS 106 KB gzip, arboles edge 79/79. [corrida: 2026-10-15-jueves]

## Corrida 2026-10-19-lunes
- sin_hallazgos. Edge **v275** (2026-10-18T23:01:23Z, verify_jwt=false), ezbr `a8eda6f8…`, desplegada tras el ultimo commit edge `0e49aaa` (ESCO-153). Detector #58 (10-18 16:03Z) FALLO con razon — fix sin desplegar — y aviso por Telegram; deploy ~7 h despues. #57 verde por la regla sticky-hash (#272): el fix de seguridad estuvo ~60 h sin desplegar. [corrida: 2026-10-19-lunes]
- **ESCO-152 / 180 disparo por primera vez en vivo**: clima_avisos `estacion_sin_datos:2026-10-17T03:00:03.000Z`, creada 06:00:04Z; function_logs 06:00:05Z '[clima-silencio] aviso enviado' (lo vio bug-triage dentro de su ventana). Una fila persistida = al menos un envio OK (el codigo borra el reclamo si nadie lo recibe). Apagon 6: 10-17 03:00Z -> ~06:30-08:30Z; 10-16 (265) y 10-17 (247) cobertura_parcial. [corrida: 2026-10-19-lunes]
- METODO: pg_stat_statements vive en `extensions.pg_stat_statements`. Filtrar por `userid` del rol de app; si no, el top son las sondas PO sobre net._http_response (2–4,5 s por el bloat). [corrida: 2026-10-19-lunes]
- METODO: query_logs sobre function_logs con varios positionCaseInsensitive OR da FetchException; un GROUP BY simple sobre event_message si funciona. [corrida: 2026-10-19-lunes]
- Lineas base 2026-10-19: DB 130 MB (85 = net._http_response + cron.job_run_details), 23 conexiones · Storage 268 MB / 315 objetos · Vercel PROMOTED 2947270, build 50,7 s (atipico; los 5 anteriores ~23–28 s) · vite build local 21,1 s, entry 106,6 KB gz · 5 crons / 876 corridas / 0 fallos en 72 h · hato tick 9 ok seguidos · advisors ufk 110, unused 38, no_pk 55, mpp 479, table_bloat 1 (net._http_response, INFO) · consulta app mas lenta fn_clima_rollup_diario 193,5 ms · arboles edge 80/80, 0 diffs reales · lluvia_confianza 30 d: ok 14 · reconstruido 9 (ESCO-155) · cobertura_parcial 6 · falta 1. [corrida: 2026-10-19-lunes]

## Corrida 2026-10-22-jueves
- sin_hallazgos. Edge **v276** (2026-10-19T13:21:21Z, verify_jwt=false), ezbr `a8eda6f8…` igual a v275: redespliegue sin cambio de contenido, deriva 0. Detector #59–#61 success. Vercel PROMOTED en `95f9076` = HEAD de main. [corrida: 2026-10-22-jueves]
- La 183 funciona en vivo: 10-18..10-21 = 4/4 dias ok, 288 lecturas, evento = contador. Solo mirar si `reconstruido` reaparece. [corrida: 2026-10-22-jueves]
- Timeouts pg_net en clima: 12 de 74 en ~6 h (antes 3 de 73), funcion siempre 200 y 288/288 lecturas. Cosmetico. Filar solo si lecturas_count baja de ~280 sin apagon. [corrida: 2026-10-22-jueves]
- METODO: hato_alertas_tick_runs se ordena por `ejecutado_at` (id es uuid). hato_capturas_foto no tiene created_at. query_logs sobre edge_logs dio 'Backend error!' dos veces en el arranque; function_logs funciona. [corrida: 2026-10-22-jueves]
- METODO: thinksid/escocia-backups no es legible desde la sesion GitHub MCP (solo sforero94/escociaos): va a NO CORRIO. [corrida: 2026-10-22-jueves]
- Lineas base: DB 131 MB, 22 conexiones · 5 crons / 876 corridas / 0 fallos en 72 h · consulta app mas lenta monitoreos via PostgREST 168,3 ms · 0 respuestas no-200 de la edge en 24 h. [corrida: 2026-10-22-jueves]
- sin_hallazgos. Edge v277 (2026-10-23T19:47:46Z, verify_jwt=false), ezbr fb9fcd63… = drift-state 56ac927; detector #61–#65 success. Vercel PROMOTED 6f43bae = HEAD, build 31,5 s; #339 verificado por contenido ('Debe seleccionar la cosecha' en el grafo de IngresosView). [corrida: 2026-10-26-lunes]
- entrypoint_path de v277 vuelve a ser el checkout local de Mac: despliegue por CLI local. Irrelevante mientras el hash = drift-state. [corrida: 2026-10-26-lunes]
- MÉTODO: clima_avisos no tiene enviado_en; columnas clave, created_at, detalle. [corrida: 2026-10-26-lunes]
- La 183 se sostiene: 10-18..10-25 = 8/8 días ok, 288 lecturas; reconstruido no aparece desde 10-15. [corrida: 2026-10-26-lunes]
- Líneas base: DB 132 MB (net._http_response 60 + cron.job_run_details 26), 20 conexiones · Storage 268 MB / 315 objetos, 0 nuevos en 7 d · 5 crons / 876 corridas / 0 fallos en 72 h · edge 300/300 en 200 · suite 209 / 4.278, lint 0 / 910, tsc limpio · entry 106,1 KB gz · árboles edge 81/81 · consulta app más lenta monitoreos 180,8 ms. [corrida: 2026-10-26-lunes]

## Corrida 2026-10-29-jueves
- sin_hallazgos (sonda P0). Vercel PROMOTED 47d1386 = HEAD. Edge **v280** (2026-10-28T19:37:58Z, verify_jwt=false), ezbr `dc67ed8b…ff00`, desplegada 3m47s después de ad5455f (#356); /health anónimo 200. Migración 186 aplicada 42 s ANTES del deploy (ledger 20261028193716): orden correcto. [corrida: 2026-10-29-jueves]
- **cron.job = 6 jobs desde la 186**: se suma `hato-alertas-respuesta-trazas-retencion` ('20 8 * * *', SQL puro, sin HTTP). 6/6 activos es el estado sano; la línea base anterior era 5. [corrida: 2026-10-29-jueves]
- El drift-state del repo quedó en baddd4e porque la corrida #68 del detector fue anterior al deploy v280. Que el hash difiera hasta la #69 no es deriva. [corrida: 2026-10-29-jueves]
- Líneas base: suite 218 ficheros / 4.757 pruebas en verde, tsc limpio · árboles edge 82/82 · clima 288/288 los días 10-25..10-28 · 871 corridas de clima-sync en ~72 h, 0 fallos · edge 333×200 + 1×404 (19:38:14Z, 16 s tras el deploy) en 24 h · pg_net 4 timeouts en ~6 h (cosmético). [corrida: 2026-10-29-jueves]

## Corrida 2026-11-02-lunes
- sin_hallazgos. Edge v288 (2026-11-01T17:26:53Z, verify_jwt=false), ezbr `7c258362…` = drift-state `d88f6db`. Detector #70–#72 success. `a453e2b` (#391, esco-consultas) fusionado 02:39Z y no desplegado al cierre: los releases de Esco van por un workflow aprobado aparte, un hueco de horas tras el merge es esperado — no filar. Un detector rojo antes de ese release es correcto. [corrida: 2026-11-02-lunes]
- MÉTODO: para commits de Esco, leer `docs/esco/faithfulness/PROGRESS.md` antes de llamar deriva a código edge sin desplegar. [corrida: 2026-11-02-lunes]
- Baselines: DB 134 MB (net._http_response 60 MB + cron.job_run_details 27 MB) · 22 conexiones · Storage 269 MB / 318 objetos · 6 crons, 0 fallos en 72 h · edge 306/306 200 · PostgREST 0 5xx de 1.471 · clima 288/283/281/288 (10-29..11-01) · hato tick 8 ok, 180 animales · suite 241/5.418 · lint 0/907 · tsc limpio · vite build 17 s, entry 106,8 KB gz, CSS 29,3 KB gz · árboles edge 84/84 · Vercel build ~29 s. [corrida: 2026-11-02-lunes]

## Corrida 2026-11-05-jueves (sonda P0)
- Sonda P0 sin hallazgos. Vercel PROMOTED en `ba9003d` = HEAD. Detector #71–#75 en verde. `make-server` 329/329 en 200 en 24 h. No-200 solo de `esco-consultas` (4×401 `/health` anónimo, 1×401 GET raíz, 1×403 POST de Administrador): esperado con `verify_jwt=true`. [corrida: 2026-11-05-jueves]
- MÉTODO: en `query_logs`, agrupar `function_edge_logs` por `log_attributes['request.pathname']` separa `make-server` de `esco-consultas`; no hace falta `list_edge_functions`. [corrida: 2026-11-05-jueves]
- Drift-state de `esco-consultas` = `0596352` (fuente de v2); v3/v4 salieron de `f58d36c8`/`095a5c50`, y main ya tiene #421 encima. Confirmar el hash de v4 con el detector #76+. [corrida: 2026-11-05-jueves]
- Tick del hato: 0 alertas generadas del 11-01 al 11-05 (semanas previas 1–8), estado `ok`, `saltadas_sin_destinatario: 4` el 11-05. Vigilar con la cobertura por razón; no filar todavía. [corrida: 2026-11-05-jueves]
- Líneas base: suite 320 ficheros / 7.567 pruebas, tsc limpio · árboles edge 112/112 · 6 crons, `clima-sync` 864 corridas/72 h, 0 fallos · clima 288/287/288/288 (11-01..11-04) · pg_net 2 timeouts en ~6 h (cosmético). [corrida: 2026-11-05-jueves]

## Corrida 2026-11-09-lunes
- sin_hallazgos. Vercel PROMOTED 16c7157 = HEAD. make-server v297 (2026-11-08T18:07:21Z, verify_jwt=false), ezbr `cffe7300…`. esco-consultas v12 (20:52:30Z, verify_jwt=true), ezbr `5b1ea753…`. [corrida: 2026-11-09-lunes]
- Detector #79 rojo (esco-consultas, reloj 52,2 h + hash sin cambio) RESUELTO por la v12: `git diff de18f61b 16c7157` sobre EDGE_FUNCTION_PATH + src/utils/escoSql = vacío. Drift-state de make-server quedó en `5e578169…` porque la #79 corrió antes de la v297. Un rojo en #80 sí es hallazgo. [corrida: 2026-11-09-lunes]
- MÉTODO: un deploy desde la rama de un PR luego fusionado por squash NO comparte SHA con main; verificar con diff de contenido sobre las rutas del detector. [corrida: 2026-11-09-lunes]
- Firma nueva: `Failed to parse LLM JSON` (generar-reporte-semanal.tsx:735) 2026-11-09T11:58:58Z → filada por bug-triage como ESCO-176. [corrida: 2026-11-09-lunes]
- MÉTODO: reportes_semanales.html_storage es una RUTA; para ver regeneraciones mirar storage.objects.updated_at del bucket reportes-semanales. function_logs no admite unnest(metadata): usar positionCaseInsensitive sobre event_message. [corrida: 2026-11-09-lunes]
- Hato tick: 11-07/11-08 1 generada, 11-09 2 generadas / 2 enviadas; se cierra la vigilancia de "0 generadas" del 11-05. [corrida: 2026-11-09-lunes]
- Líneas base: DB 136 MB (net._http_response 60 + cron.job_run_details 28), 23 conexiones · Storage 271 MB / 324 objetos · 6 crons / 0 fallos en 72 h · clima 288 / 24 h · edge 329×200 + 2×401 esperados · PostgREST 0 no-2xx de 2.617 · árboles edge 113/113 · monitoreos vía PostgREST 220,7 ms media (180,8 el 10-26; vigilar). [corrida: 2026-11-09-lunes]

## Corrida 2026-11-12-jueves (sonda P0)
- sin_hallazgos. Vercel PROMOTED 0853589 = HEAD. make-server v301 (2026-11-10T02:47:06Z, verify_jwt=false), ezbr 2151cd0a…; esco-consultas v17 (2026-11-09T22:18:07Z, verify_jwt=true), ezbr 903db296…. Detector #80–#82 verde. [corrida: 2026-11-12-jueves]
- 196 produccion_etapas_lote: viva sin fila en el ledger y cabecera «NO APLICADA». Tratarla como 035–039/093 (aplicada fuera de apply_migration) hasta reconciliar (ESCO-177). No re-filar como P0. [corrida: 2026-11-12-jueves]
- MÉTODO: el `entrypoint_path` de la edge function delata el origen del deploy (worktree local vs CI /tmp/user_fn_…). v301 salió de un worktree local `.claude/worktrees/novillas-upload-diagnosis-…` a las 02:47Z, 20 s después del merge de #479; el detector #82 dice que coincide con main. [corrida: 2026-11-12-jueves]
- Líneas base: suite 432 ficheros / 8.940 pruebas, tsc limpio · 6 crons, clima-sync 864/72 h, 0 fallos · clima 288/288/278/288/288 (11-07..11-11) · edge 24 h: 292×200 make-server + 2×401 esco-consultas, 0 5xx · pg_net 7 timeouts en ~6 h (cosmético), 0 >=400. [corrida: 2026-11-12-jueves]

## Sesión de respuesta 2026-11-14 (primer despliegue desde una sesión en la nube)
- esco-consultas SÍ se despliega desde la nube: `npx supabase@2.117.0 functions deploy esco-consultas --project-ref ywhtjwawnkeqlwxbvgup --use-api`, con la credencial de red `api.supabase.com` y `SUPABASE_ACCESS_TOKEN=sbp_` + 40 ceros como marcador. v19, ezbr 34e2b3c2…, verify_jwt=true, /health anónimo 401, con anon 200. [corrida: 2026-11-14-sabado-respuesta]
- make-server-1ccce916 NO se despliega desde la nube hoy. Vía API: 413 `request entity too large` (≈6 MB de fuente, 3,3 MB son `telegram/vendor/escoSqlWasm.ts`), con CLI 3.1.0 y 2.117.0. Vía Docker: la imagen edge-runtime no confía en la CA del proxy (`UnknownIssuer` contra registry.npmjs.org) ni con DENO_CERT/SSL_CERT_FILE en la imagen. v301 salió del Mac de Santiago. Un 413 NO cambia producción (verificado: sigue v301). [corrida: 2026-11-14-sabado-respuesta]
- `npx supabase` sin versión instala la 3.x, que exige `--yes` en modo agente (HostedMutationConsentRequiredError). Fijar 2.117.0. [corrida: 2026-11-14-sabado-respuesta]
- CORRECCIÓN 2026-12-11: make-server-1ccce916 SÍ se despliega desde la VM cloud con `scripts/cloud-vm/deploy-edge.sh` (Docker + shim con red host, proxy y su CA vía DENO_CERT; imagen edge-runtime traída de GHCR). v312 → v313, eszip 7,6 MB subió por el proxy, verify_jwt=false, ezbr 2a65cc1c…. Es la ruta preferida; la Mac queda como alternativa. [sesión: 2026-12-11-hilo-duet]

## Corrida 2026-11-16-lunes
- sin_hallazgos. make-server v302 (2026-11-14T17:27:27Z, verify_jwt=false, ezbr 72951698…, /health 200), deployed by Santiago from a dedicated checkout 41 min after 438d607 (413 blocker of 11-14 worked around). esco-consultas v19 (verify_jwt=true, ezbr 34e2b3c2…, /health 401). Drift detector #81–#86 green. Vercel PROMOTED ea8f16d = HEAD. [corrida: 2026-11-16-lunes]
- METHOD: `diff -r -I '^// ' -I '^ \*' -I 'import '` on the two edge trees leaves only the expected deno.json `@esco-sql/` path line. [corrida: 2026-11-16-lunes]
- Baselines: DB 138 MB (net._http_response 60 + cron.job_run_details 30), 24 connections · Storage 270 MB / 324 objects, 0 new in 7 d · 6 crons, 0 fail in 7 d, clima-sync 2.016/7 d · clima 288/day except 11-09 (278, cobertura_parcial) · edge 24 h 0 5xx · pg_net 6 timeouts in ~6 h (cosmetic) · hato tick 8/8 ok, 180 animals · monitoreos via PostgREST 224,4 ms mean (flat vs 220,7) · edge trees 80/80, 0 real diffs. [corrida: 2026-11-16-lunes]

## Corrida 2026-11-19-jueves (sonda P0)
- Edge make-server v304 (2026-11-17T00:25:37Z, verify_jwt=false), ezbr fc5a6f72… = drift-state 80c50dc; esco-consultas v21 (2026-11-17T00:19:01Z, verify_jwt=true), ezbr a0885ae3…. Detector #86–#89 verde. Vercel PROMOTED cd9d4d7 = HEAD. [corrida: 2026-11-19-jueves]
- FIRMA NUEVA (filada ESCO-182, P1, refutación CONFIRMADA): un 500 del webhook de Telegram BLOQUEA EL BOT ENTERO hasta 24 h. Telegram reintenta el mismo update (mismo content_length) y retiene los siguientes. 2026-11-17T22:14Z→11-18T22:13Z ≈943×500, 0×200, un solo chat sin fila en telegram_usuarios. Señal: '[Telegram] Webhook error: WEBHOOK_PROCESSING_FAILED' + GET telegram_usuarios 406. handleWebhook descarta el error; el fin exacto a +24 h = Telegram descartó, no arreglo. [corrida: 2026-11-19-jueves]
- MÉTODO: agrupar function_edge_logs por request.pathname + status separa el webhook del resto. Un 406 de PostgREST sobre telegram_usuarios = `.single()` con 0 filas (usuario no registrado), no un fallo de RLS. Tráfico normal del webhook: ~7 updates/día, así que 0×200 en 24 h ya es señal. [corrida: 2026-11-19-jueves]
- Líneas base: suite 447 ficheros / 9.155 pruebas, tsc limpio · 6 crons, 0 fallos en 72 h · clima 288 los días 11-15..11-17, 11-18 = 274 (Ecowitt vacío 19:35–20:40Z) · hato tick 4/4 ok · pg_net 0 ≥400, 6 timeouts. [corrida: 2026-11-19-jueves]

## Corrida 2026-11-23-lunes
- sin_hallazgos. make-server v304 / esco-consultas v21 unchanged since 2026-11-17 (the dispatch context said v303/v20: stale — verify against list_edge_functions, not ctx). No edge commits after 80c50dc. Detector #89–#93 green. Vercel PROMOTED 4a043ea = HEAD, build 31,5 s. [corrida: 2026-11-23-lunes]
- ESCO-182 webhook: 0×500 in 4 daily slices (11-19..11-23), 19×200. Latent risk remains until PR #487 is merged AND deployed (bot.ts + new webhookRespuesta.ts in both trees → requiere_deploy; make-server deploys only from Santiago's Mac, 413 in the cloud). Weekend with 0 webhook updates is normal. [corrida: 2026-11-23-lunes]
- Baselines: DB 139 MB (net._http_response 60 + job_run_details 31), 24 connections · Storage 272 MB / 331 obj, 7 new in 7 d · 6 crons, 0 fail in 7 d, clima-sync 2.016 · clima 288/day 11-13..11-22 except 11-18 (274) · pg_net 9 NULL/75 in ~6 h, 0 ≥400 · PostgREST 24 h 0 5xx (1×406, 1×409) · hato tick 8/8 ok, 1,5–3,5 s · monitoreos 228,5 ms, fin_gastos 202,2, registros_trabajo 171,6 ms mean. [corrida: 2026-11-23-lunes]

## Corrida 2026-11-26-jueves (sonda P0, ventana desde 11-23 12:00Z)
- Sin hallazgos. Vercel PROMOTED 90b4308 = HEAD. make-server v304 / esco-consultas v21 sin cambios desde 2026-11-17 (verify_jwt false/true, /health anónimo 200/401). [corrida: 2026-11-26-jueves]
- ESCO-182: 0×500 en el webhook desde 11-23 (1, 6 y 0 requests en las tres franjas diarias, todas 200). El riesgo latente sigue hasta fusionar y desplegar #487. [corrida: 2026-11-26-jueves]
- MÉTODO: un GROUP BY de query_logs sobre todos los paths en 24 h completas puede dar timeout (HttpException). Filtrar con positionCaseInsensitive(pathname,'telegram') en la misma ventana funciona. [corrida: 2026-11-26-jueves]
- Líneas base: suite 447 ficheros / 9.158 pruebas, tsc limpio · 6 crons, 0 fallos en 72 h, clima-sync 864 · clima 288/día 11-21..11-25, todo ok · pg_net 8 NULL / 75, 0 ≥400 · PostgREST 24 h 0 5xx (1×409) · hato tick 5/5 ok. [corrida: 2026-11-26-jueves]

## Corrida 2026-11-30-lunes

- sin_hallazgos. make-server **v306** (2026-11-29T15:06:56Z, verify_jwt=false, ezbr `2209985b…` = drift-state `15fa4a3`) and esco-consultas **v23** (15:07:03Z, verify_jwt=true, ezbr `e717518a…`); they ship #487 (ESCO-182) and #495 (ESCO-185), 75 s after the merge. Detector run 46308505587 green. Vercel PROMOTED `b744fab` = HEAD. [corrida: 2026-11-30-lunes]
- New deploy origin: `entrypoint_path` `/workspace/escociaos-deploy-20261129/...` (not the Mac, not CI); the 413 blocker did not apply. Irrelevant while hash = drift-state. [corrida: 2026-11-30-lunes]
- `get_edge_function` on make-server returns `InternalServerErrorException: Failed to retrieve function bundle` (~6 MB). Verify by hash vs drift-state + /health instead. [corrida: 2026-11-30-lunes]
- ESCO-182 fix deployed but not exercised: 0 Telegram webhook requests from deploy to 11-30 11:30Z. Next run: check webhook status codes after v306. [corrida: 2026-11-30-lunes]
- Baselines: DB 141 MB (net._http_response 59 + job_run_details 31), 22 connections · Storage 297,5 MB / 343 obj (+25,5 MB / +12 in 7 d) · 6 crons / 0 fail / clima-sync 2.016 in 7 d · clima 288/day 11-22..11-29 all ok · pg_net 7 NULL, 0 ≥400 · PostgREST 24 h 0 5xx (1×409) · hato tick 8/8 ok, 181 animals · mean ms monitoreos 235,9 / fin_gastos 210,4 / registros_trabajo 177,9 (+3–4 %/week, watch). [corrida: 2026-11-30-lunes]

## Corrida 2026-12-03-jueves (sonda P0)
- sin_hallazgos. make-server **v307** (2026-12-02T18:38:38Z, verify_jwt=false, ezbr `ed06d428…`) = redeploy PEPS (b7fc1e0). esco-consultas v23 sin cambio. Vercel PROMOTED ad4a603 = HEAD. Detector último verde 12-02 11:05Z, ANTES de v307: un rojo en la próxima corrida es real. [corrida: 2026-12-03-jueves]
- ESCO-182: 0 peticiones al webhook desde v306 (11-29 15:07Z) hasta 12-03 13:00Z (~94 h). Último tráfico 11-28 15:06–15:08Z (8×200). Gate anónimo = 401, salida funciona. Si el lunes sigue en 0: pedir /start + getWebhookInfo. [corrida: 2026-12-03-jueves]
- MÉTODO: webhook con igualdad de pathname en franjas de 8–12 h no da timeout; 24 h con positionCaseInsensitive sí. telegram_mensajes guarda solo SALIENTES. hato_alertas_tick_runs usa ejecutado_at; hato_alertas_respuesta_trazas usa creado_en. [corrida: 2026-12-03-jueves]
- Líneas base: suite 457 / 9.311, tsc limpio · 6 crons / 0 fallos / clima-sync 864 en 72 h · clima 288/288/284/288/288 (11-28..12-02) · edge 24 h 0 5xx · hato tick 5/5 ok, 0 generadas (11-29..12-03) · DB 142 MB. [corrida: 2026-12-03-jueves]

## Corrida 2026-12-07-lunes
- sin_hallazgos. Vercel PROMOTED 42ee7d7 = HEAD (~38 s). make-server v307 (12-02T18:38:38Z, verify_jwt=false, ezbr ed06d428… = drift-state b7fc1e0). esco-consultas v24 (2026-12-03T15:22:17Z, verify_jwt=true, ezbr ae3bfa15… = drift-state b7fc1e0). Detector red 12-03 15:13Z was the expected one (ran before v307); 12-04..12-06 green. [corrida: 2026-12-07-lunes]
- ESCO-182 CLOSED with: 21×200 POST /telegram/webhook 2026-12-06 14:27:00–14:31:51Z (v307), 0 non-200 on telegram paths 12-03..12-07; 2 hato_eventos servicio fuente=telegram at 14:29:55Z / 14:31:50Z. [corrida: 2026-12-07-lunes]
- METHOD: query_logs rejects a window of 24 h + 10 min; use ≤24 h slices exactly. To prove a webhook 200 did real work, cross-check hato_eventos.created_at / fuente='telegram' in the same minutes. [corrida: 2026-12-07-lunes]
- METHOD: gh has no access to thinksid/escocia-backups from these sessions (403); backup check NO CORRIÓ. [corrida: 2026-12-07-lunes]
- Small signal, not filed: 7×400 on /auth/v1/token 12-06 14:35–16:33Z (failed sign-ins/refreshes). Refile only if it grows or repeats daily. [corrida: 2026-12-07-lunes]
- Baselines: DB 143 MB (net._http_response 60 + job_run_details 33), 25 connections · Storage 297,9 MB / 347 obj (+4 in 7 d) · 6 crons / 0 fail / clima-sync 2.016 in 7 d · clima 288/day 11-28..12-06 except 11-30 (284) and 12-03 (287), all ok · pg_net 8 NULL / 75, 0 ≥400 · edge 24 h 0 5xx · hato tick 8/8 ok · mean ms monitoreos 237,3 / fin_gastos 213,6 / registros_trabajo 178,1 (growth <1,5 %/week) · edge trees 80/80. [corrida: 2026-12-07-lunes]

## Corrida 2026-12-10-jueves (sonda P0)
- Sonda P0 sin hallazgos. Edge: make-server v309 (2026-12-08T19:38:35Z, verify_jwt=false, ezbr 7ca52939… = drift-state 302a39e). esco-consultas v29 (2026-12-10T04:11:51Z, verify_jwt=true, ezbr f34c4643…), desplegada 14 s después del merge de e1b6c9e (#515), con la migración 213 aplicada 6 min antes. Vercel PROMOTED e1b6c9e = HEAD. [corrida: 2026-12-10-jueves]
- METHOD: `query_logs` keeps about 24 h. Slices older than ~now−24 h come back EMPTY, which is not "0 errors". For older windows prove liveness with clima_resumen_diario.lecturas_count, hato_alertas_tick_runs and cron.job_run_details. [corrida: 2026-12-10-jueves]
- METHOD: in the project-routine sessions the log lane is `mcp__Supabase_Routines__query_logs`, and curl to `*.supabase.co` is blocked by the proxy (403); use the /health entries in `function_edge_logs` (the drift detector calls /health). [corrida: 2026-12-10-jueves]
- Watch, not filed: pg_net NULL responses 24/75 in 72 h (baseline 7–9), 0 ≥400, 0 timeouts, clima days complete. esco-consultas v29 has no authenticated POST yet (0 human turns): on Monday look for real POST 200s. [corrida: 2026-12-10-jueves]
- Baselines: suite 462 files / 9.409 tests, tsc clean · 6 crons / 0 fail / clima-sync 864 in 72 h · clima 288/day 12-05..12-09 ok · edge 24 h 0 5xx · PostgREST 24 h 0 5xx · hato tick 5/5 ok. [corrida: 2026-12-10-jueves]

## Corrida 2026-12-14-lunes
- sin_hallazgos. Vercel READY/PROMOTED 0719037 = HEAD (build ~32 s). make-server v313 (2026-12-11T14:40:31Z, verify_jwt=false, ezbr 2a65cc1c… = drift-state d05e73b); post-check of the new VM route correct: /health 200 in function_edge_logs; entrypoint_path /home/user/Escociaos/... marks a cloud-VM deploy. [corrida: 2026-12-14-lunes]
- esco-consultas is v33 (2026-12-12T12:43:44Z, ezbr 93f28697… = drift-state d05e73b), redeployed to publish #524 (watched path). No record in reports or CLAUDE.md (filed ESCO-203). Read the version from list_edge_functions, never from the run context. [corrida: 2026-12-14-lunes]
- METHOD: an edge_logs select filtered ≥400 that returns empty proves nothing alone; confirm with count(*) over the same window (today 1.349 rows, 0 ≥400). [corrida: 2026-12-14-lunes]
- Baselines: DB 144 MB (net._http_response 60 + job_run_details 34), 24 connections · Storage 298 MB / 349 obj · 6 crons, 0 fail in 7 d, clima-sync 2.016/2.016 · clima 288/day 12-05..12-13 (12-10 = 287), all ok · pg_net 14 NULL / 75, 0 ≥400 (watch) · edge and PostgREST 0 5xx in 24 h · hato tick 8/8 ok · mean ms monitoreos 239,4 / fin_gastos 218,1 / registros_trabajo 184,0 (1–3 %/week) · edge trees 133/133. [corrida: 2026-12-14-lunes]

## Corrida 2026-12-17-jueves (sonda P0)
- Sonda sin hallazgos. Vercel prod `0f5c055` = main READY. make-server v314 (2026-12-14 17:57Z, `beaf6ac`, ezbr 01587e30… = drift-state) después de aplicar la 217. esco-consultas v34 (2026-12-15 13:58Z, ezbr 3fb5972e… = drift-state `beaf6ac`), sin cambio de fuente esco: evidencia sumada a ESCO-203. [corrida: 2026-12-17-jueves]
- pg_net TIMEOUT en clima-sync: 31 de 75 (~41 %) en 6 h, contra 3/73 en agosto y 14/75 el 12-14. Lecturas siguen en 288/día y la función responde 200 (máx 18,3 s). Pendiente lunes: p50/p95 de `execution_time_ms` de `/clima/sync` en 24 h; si p95 sube, AbortController ~15 s en el fetch de Ecowitt. [corrida: 2026-12-17-jueves]
- Método: los ficheros `scripts/deploy-drift-state/*.json` dan commit y hash; compararlos con el ezbr vivo es la prueba más rápida de prod = main. `net._http_response` usa `created` (no `created_at`), retención ~6 h. `unnest(metadata)` y `select *` los rechaza el sandbox de query_logs. [corrida: 2026-12-17-jueves]
- 6 crons, 0 fallos en 72 h (clima-sync-wu 864/864). Suite 9.426/9.478; las 52 rojas = ESCO-202. [corrida: 2026-12-17-jueves]

## Corrida 2026-12-21-lunes
- sin_hallazgos. Vercel PROMOTED 08f145b = HEAD (36,6 s). make-server v314 (2026-12-14T17:57:35Z, ezbr 01587e30… = drift-state beaf6ac), esco-consultas v34 (2026-12-15T13:58:38Z, ezbr 3fb5972e… = drift-state beaf6ac); no edge source commit after beaf6ac. [corrida: 2026-12-21-lunes]
- pg_net NULL on clima-sync: 41/75 (14 → 31 → 41 in one week), all timeouts, 0 ≥400. FIRST p95 baseline of `/clima/sync` (function_edge_logs, 24 h, n=287): p50 4.793 ms, p95 7.000, max 8.888, 116/287 > 5 s, p50 flat per 4 h bucket. The NULL rate is the tail of a median right on pg_net's 5 s budget, not failure: readings 288/day. Next step only if p95 > 10 s or lecturas_count < 280 without an outage. Optional FDS: timeout_milliseconds ~15.000 on the clima cron, so the metric measures failures again. [corrida: 2026-12-21-lunes]
- METHOD: query_logs keeps ~24 h of function_edge_logs; a slice from 7 days ago returns 0 rows, so week-over-week latency has to come from this memory. status_code in log_attributes is empty: group by substring(event_message,1,14) ("POST | 200 | h"). Regex with backslashes is rejected by the sandbox. hato_alertas_tick_runs uses `ejecutado_at`. get_advisors performance = 231 KB: parse the saved file, result.lints[].count. [corrida: 2026-12-21-lunes]
- Baselines: DB 146 MB (net._http_response 60 + job_run_details 35), 24 connections · Storage 304,5 MB / 367 obj (+18 in 7 d) · 6 crons, 0 fail in 7 d, clima-sync 2.016 · clima 288/day 12-13..12-20 (12-18 = 287), all ok · edge 24 h 0 5xx (2.902 edge_logs + 311 function_edge_logs) · hato tick 8/8 ok, max 2,9 s · mean ms monitoreos 238,1 / fin_gastos 209,4 / registros_trabajo 179,4 (flat) · advisors ufk 113 (public), no_pk 70 (all respaldos), unused 33, mpp 479, table_bloat 1. [corrida: 2026-12-21-lunes]

## Corrida 2026-12-24-jueves
- Sonda P0 sin hallazgos. Vercel PROMOTED f16f137. make-server v315 (2026-12-22T16:17:39Z, ezbr 03e72717… = drift-state 22e09cf); esco-consultas v35 (17:08:12Z, ezbr 588b01bb… = drift-state d5b1d7a). verify_jwt correcto en las dos. [corrida: 2026-12-24-jueves]
- cron.job = 8 jobs desde la 219: 14 `monitoreo-vencido-tick`, 15 `reporte-semanal-tick` (primer disparo 12-28 12:15Z y 12-29 15:00Z). Un 200 con `nada_que_avisar` no deja fila en `alertas_semanales_avisos`: probar el disparo por estado HTTP, no por la tabla. [corrida: 2026-12-24-jueves]
- El P&G de Telegram lo sirve esco-consultas (`ejecutorPygActor`): un cambio en `escoSql/pyg.ts` no exige redesplegar make-server. [corrida: 2026-12-24-jueves]
- pg_net NULL bajó a 6/75 (14 → 31 → 41 → 6), 0 ≥400, clima 288/día. Líneas base: suite 469 / 9.531, tsc limpio, 0 5xx, DB 147 MB. [corrida: 2026-12-24-jueves]

## Corrida 2026-12-28-lunes
- `monitoreo-vencido-tick`: primer disparo probado 12-28 12:15Z, 200 `nada_que_avisar` (lotes a 11-12 días). `reporte-semanal-tick` usa la misma URL, header y secreto. Ninguno ha enviado un Telegram real. Si no hay monitoreo nuevo, el aviso del 01-04 es correcto. [corrida: 2026-12-28-lunes]
- Detector de deriva rojo por esco-consultas/#539 hasta redesplegarla: compara la fecha del commit con la del deploy, así que esperar no lo limpia. Envía 1 Telegram por corrida roja y función. Sin efecto en Esco (`escoSql/pyg.ts` no pasa `leido_en`). Leer los logs POR JOB: la roja del 12-25 mezclaba un positivo real de make-server, ya resuelto. [corrida: 2026-12-28-lunes]
- /clima/sync 24 h: p50 3,2 s, p95 5,0, máx 8,9; 13/288 >5 s; pg_net NULL 5/76. La subida del 12-14 al 12-21 se revirtió sola. [corrida: 2026-12-28-lunes]
- Líneas base: DB 148 MB, Storage 305,2 MB / 373 objetos, 24 conexiones, 8 crons / 0 fallos, entry 112,1 KB gz, carga inicial ~363 KB gz; advisors FK 113, sin PK 73 (respaldos), sin uso 32, permisivas 479. [corrida: 2026-12-28-lunes]
- `/pesaje` por foto reenvía la planilla del mes completa: decenas de PATCH 204 sobre semanas ya cargadas más un POST 201 es lo normal. [corrida: 2026-12-28-lunes]
