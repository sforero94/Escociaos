# Memoria — Release Changelog

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida.

## Estados aceptados
- **Una BD de hallazgos vacia durante el barrido es NORMAL, no un lazo roto**: el
  orquestador escribe en Fase 5, despues de que vuelvan todos los agentes, y Release
  corre ultimo entre los agentes pero antes de esa escritura. Consultar el listado de
  fases en `escociaos-po/CLAUDE.md` antes de filar un "el lazo esta roto". Las corridas
  en seco (sufijo `-dryrun-`) no escriben nada en Notion por diseno.
  [corrida: 2026-08-03-lunes]
- **No existe cron de reportes semanales, y nunca existio.** `cron.job` tiene exactamente 3 trabajos: `clima-sync-wu`, `clima-daily-rollup`, `hato-alertas-tick`. `git grep cron.schedule -- src/sql/migrations/` da solo 030, 036, 060 y 068. `019_auto_reporte_semanal.sql` NO programa nada — solo agrega `html_storage` y `generado_automaticamente`, columnas del boton de generacion rapida. **Una semana sin reporte es cadencia humana, no un defecto de Reportes.** Al 2026-08-10 el ultimo es la S31/2026 (2026-08-01); la S32 no se genero. [corrida: 2026-08-10-lunes]
- **`hato_correcciones` (084) con 0 filas es el estado correcto.** El trigger arranca con `IF auth.uid() IS NULL THEN RETURN`, asi que solo traza sesiones humanas de navegador; migraciones, `service_role` y el bot no dejan rastro por diseño. Verificar los 5 triggers en `pg_trigger` antes de concluir nada del conteo. [corrida: 2026-08-10-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|

## Navegacion
- Verificacion de deploys sin Vercel MCP: `pull_request_read` con `get_status` trae el
  commit status de Vercel por PR. Currency del edge function: comparar
  `list_edge_functions.updated_at` contra `git log -1 -- supabase/functions/make-server-1ccce916`.
- **Verificar el frontend POR CONTENIDO**: `curl https://escociaos.vercel.app/`, extraer
  `/assets/*.js` del index.html y hacer grep en el chunk lazy relevante de una cadena que
  solo exista despues del commit bajo prueba. Los chunks lazy llevan el nombre de su
  componente. Prueba por contenido > check verde de CI. [corrida: 2026-08-03-lunes]
- **Antes de reportar sobre un lote de PRs con la misma base, SIMULAR los merges**:
  `git worktree add /tmp/mo <base>` y fusionar cada rama en secuencia. **Un conflicto
  modify/delete (un PR borra un archivo que otro edita) es invisible en el CI por PR —
  todos siguen verdes.** Deteccion barata previa: para cada rama,
  `git diff --name-only <base> origin/<rama>` | `sort | uniq -d`.
  [corrida: 2026-08-03-lunes]
- **`supabase_migrations.schema_migrations` NO es un registro confiable de lo que
  shippeo, y falla en las dos direcciones**: 035/036/046 estan aplicadas (los objetos
  existen) pero ausentes; `hato_registrar_salida` (20260724181919) figura pero la
  funcion no existe ni tiene archivo (la 070 la sustituyo); `drop_compra_a_gasto_trigger`
  (20260702173945) no tiene archivo en el repo. **Verificar siempre consultando el objeto
  vivo del catalogo, nunca la fila del ledger.** [corrida: 2026-08-03-lunes]

- **Probar un PR de frontend por contenido: el chunk lazy lleva el nombre del
  componente RUTA, no del archivo tocado.** `GastoForm.tsx` vive dentro de
  `GastosView-*.js` (se confirma buscando la etiqueta "Nuevo Gasto"). Metodo que
  funciono: identificar un literal que EXISTIA antes del PR y ya no
  (`toISOString().split("T")[0]`, `>=30?"rojo"`) y contarlo en el chunk — **la
  ausencia prueba mas que la presencia**, porque los nombres de funcion se minifican
  pero los literales y los nombres de propiedad sobreviven. [corrida: 2026-08-06-jueves]
- **Los guards estaticos con regex de patron literal se evaden aliaseando.**
  `hatoFechaLocalGuard.test.ts` exige `new Date().toISOString()` pegado;
  `const now = new Date(); now.toISOString()` pasa limpio. **Al verificar que un PR
  cerro una clase de bug, correr el grep de la CLASE, no el del guard.**
  [corrida: 2026-08-06-jueves]
- **Numeros de migracion duplicados entre PRs son invisibles para git y para el CI**
  (archivos con nombre distinto ⇒ sin conflicto). Antes de reportar sobre un PR
  abierto con migracion, comparar su numero contra `ls src/sql/migrations/` en main,
  ademas de simular el merge. [corrida: 2026-08-06-jueves]
- **Los respaldos `backup_*` desaparecen sin dejar rastro en el ledger.** Verificar
  su existencia con `information_schema.tables` sobre TODOS los esquemas; no confiar
  en lo que digan la migracion ni el CLAUDE.md. [corrida: 2026-08-06-jueves]
- La edge function puede figurar con `updated_at` unos minutos ANTERIOR al timestamp
  de autoria del commit que contiene su cambio: el flujo real es desplegar y despues
  commitear. **No es evidencia de que falte redesplegar.** Antes de reportarlo,
  comprobar si el archivo tocado tiene consumidor del lado edge — los espejos de
  paridad (`priorizacion-scouting.ts`, `calculosHato.ts`, `hatoAlertas.ts`,
  `importHato/*`) a menudo no lo tienen. [corrida: 2026-08-06-jueves]
- **Sonda de contenido para un cambio de BUILD, no de componente**: el banner del CSS servido lleva la version del compilador. `curl .../assets/index-*.css | head -c 80` da `/*! tailwindcss v4.3.3 */`; el artefacto congelado del commit anterior decia `v4.1.3`. **Una version de herramienta en el artefacto servido prueba un cambio de pipeline que ninguna sonda de literal alcanza**, porque el cambio no agrega texto de UI. Guardar tambien el conteo de `@property` (91 hoy). [corrida: 2026-08-10-lunes]
- **Como distinguir "desplegaron y despues commitearon" (benigno) de "commit varado" (real) sin leer el bundle**: convertir `list_edge_functions.updated_at` (ms epoch) a UTC y compararlo contra `git log --format=%aI` de CADA commit que toca el arbol edge. Si el despliegue cae a **segundos** de un commit y el siguiente queda minutos u horas despues, el despliegue ES ese commit y el posterior esta varado. Caso 2026-08-06: v200 a las 21:37:29Z, `ddc62cb` +25 s, `23baf4d` +41 min afuera. Esto **acota** la nota del jueves sobre el falso positivo: esa nota aplica cuando el despliegue precede al commit DEL MISMO cambio. [corrida: 2026-08-10-lunes]
- **`pg_policies` renderiza el predicado NORMALIZADO, no como se escribio.** Un `(SELECT es_usuario_gerencia())` sale como `( SELECT es_usuario_gerencia() AS es_usuario_gerencia)` — con espacio tras el parentesis y con alias. Un `LIKE '%(SELECT es_usuario_gerencia())%'` da 0 aciertos y hace parecer que 093 no se aplico. Buscar `'%( SELECT es_usuario_gerencia()%'`. [corrida: 2026-08-10-lunes]
- **No adivinar el id de un bucket de Storage por el nombre del archivo de migracion.** `086_storage_pesajes_fotos.sql` crea `hato-pesajes-fotos`, no `pesajes-fotos`; `085` crea `hato-liquidaciones-fotos`. Consultar `select id, public, created_at from storage.buckets`; un `count(*) = 0` sobre un id inventado se lee igual que "la migracion no se aplico". [corrida: 2026-08-10-lunes]
- **El ledger de migraciones del `CLAUDE.md` raiz tambien se queda atras, no solo el de Supabase.** Al 2026-08-10 documenta 084 y 093 pero le faltan 083, 083b, 085, 086, 089, 090, 091 y 092, y la entrada de 093 dice "Not applied yet" estandolo. **Para elegir el proximo numero de migracion, `ls src/sql/migrations/`, nunca el CLAUDE.md ni `list_migrations`.** Proximo libre: **094**; 087 y 088 son huecos deliberados. [corrida: 2026-08-10-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Estado de despliegue | HEAD main **d797b3f** · edge function **v198** desplegada 2026-08-03T17:04:25Z · migraciones **001-082** aplicadas y verificadas contra el catalogo VIVO (067 y 079 son archivos de registro, no huecos) · frontend de produccion verificado POR CONTENIDO en `index-B_XkmZw2.js` · **nada pendiente de desplegar** | 2026-08-06-jueves |
| Lints de seguridad Supabase | **11** (bajo desde 51 tras 082). Composicion estable y esperada — **no re-diagnosticar como hallazgos nuevos** | 2026-08-06-jueves |
| Estado de despliegue (anterior) | HEAD main 7c232f6 · edge function v197 · migraciones 001-076 | 2026-08-03-lunes |
| Cadencia (primera medicion, ventana 2026-06-08→2026-08-03, 8 semanas) | 22,9 commits/sem · 6,4 aterrizajes first-parent/sem · fix share **46,8%** de feat+fix (bajando: 68,8% 1a mitad → 41,0% 2a, **pero la 2a esta sesgada por el build-out del hato**) · lag de deploy del edge function ~1h44m, frontend automatico. **No existe ventana previa comparable: la historia del repo empieza efectivamente el 2026-06-09** — tratar como primera medicion, NO como tendencia | 2026-08-03-lunes |
| Estado de despliegue | HEAD main **b32585b** · edge function **v200** (2026-08-06T21:37:29Z = `ddc62cb`+25s), **1 commit atrasada** (`23baf4d`) · migraciones **001-093** aplicadas y verificadas contra el catalogo VIVO (067/079 son archivos de registro; 087/088 huecos deliberados; el ledger de Supabase se congelo en 80 filas y NO registro ninguna de las 10 de agosto) · frontend verificado POR CONTENIDO, sirviendo b32585b | 2026-08-10-lunes |
| Cadencia (2a medicion, 9 semanas al 2026-08-10) | 23,8 commits/sem · 6,1 aterrizajes first-parent/sem · fix share **53,5%** (46 fix / 40 feat), SUBIENDO desde 46,8% · lag de deploy: frontend automatico, edge `ddc62cb` 25 s pero `23baf4d` 4+ dias. **El alza del fix share esta sesgada por UNA campaña**: el PR #109 (pipeline de Tailwind + recorrida de movil) aporta los 17 `fix` de la semana. Es amortizacion de deuda de UI, no calidad degradandose. La medicion limpia es la de Code Quality del 2026-09-07 | 2026-08-10-lunes |
| Crons | 3/3 sanos, **0 fallos**: clima-sync 41.582 corridas, rollup 125, hato-alertas-tick 19/19 (ultima 2026-08-10) | 2026-08-10-lunes |


## Corrida 2026-08-24-lunes
- **EL LAG DE DESPLIEGUE DE LA EDGE FUNCTION ES AHORA LA METRICA IMPORTANTE DE ESTE ROL.** Paso de 25 s
  (2026-08-06) a **3 dias 17 h** (2026-08-24). Chequeo de una linea, cada corrida: convertir
  list_edge_functions.updated_at (epoch ms) a UTC y compararlo contra
  `git log -1 --format=%aI -- supabase/functions/make-server-1ccce916`.
- Cuando el despliegue vivo es ANTERIOR al commit por DIAS (no por segundos), el falso positivo conocido de
  'desplegaron y despues commitearon' queda descartado sin necesidad de la comparacion byte a byte, que ademas
  desborda el limite de tokens.
- **ESCO-1 SE CERRO CONTRA EL MERGE Y NO CONTRA EL DESPLIEGUE, y ese es el error de proceso de la corrida.**
  Regla del rol que hay que hacer cumplir explicitamente: un hallazgo cuyo arreglo toca `supabase/functions/**`
  NO se cierra con el merge; se cierra con updated_at posterior al commit.
- **LA 105 BLOQUEA EL DESPLIEGUE.** 0a7308c pone la puerta verificarAccesoClima en /clima/sync y /clima/backfill,
  y el job 1 clima-sync-wu no manda el encabezado. Verificar SIEMPRE con
  `select (command ilike '%x-clima-sync-secret%') from cron.job where jobid=1` antes de recomendar un deploy.
  Orden obligatorio: Vault -> CLIMA_SYNC_SECRET en la funcion -> migracion 105 -> deploy.
- **Hallazgo #15 CERRADO como Obsoleto**: los respaldos de 075/076 se borraron a proposito
  (`20260803170340 drop_backups_075_076_monitoreo`, issue #96 item 12, aprobado por Santiago).
  **Un respaldo backup_* que desaparece puede ser deliberado, y la unica forma de saberlo es
  `select statements from supabase_migrations.schema_migrations where name ilike '%backup%'`.
  La ausencia de la tabla no prueba descuido.**
- **PR #118 (arregla #35) YA NO FUSIONA** desde que cf894d5 corrigio el estado de la 093. Verificado sin tocar
  el arbol compartido con `git merge-tree --write-tree --messages 2d0006e refs/po/pr118` — **esa es la forma de
  simular un merge en un checkout compartido.**
- Los 15 'DESYNC' entre los dos arboles de edge function siguen siendo SOLO la primera linea `// ARCHIVO:`
  (verificado con diff completo, no solo -w). Y index.tsx vs index.ts difiere de nombre a proposito. Ninguna de
  las dos cosas es un hallazgo. No re-investigar.
- **El fix share NO es interpretable en ventanas de 4 dias**: tres periodos seguidos con un sesgo identificable
  distinto (Tailwind, features, cosecha del propio PO). Reportarlo mensual. Esta ventana: 72,2% fix, pero 5 de
  los 13 fix son PRs de esta misma operacion.
- Cadencia: 29 commits sin merge en 3,76 dias = 54/semana, pero TODO cabe en 27 horas y despues hay 2 dias 15 h
  sin un solo commit. Es un pico, no un ritmo.

- **SONDA DE CONTENIDO — el control positivo se elige entre cadenas de DOMINIO, no entre nombres de
  funcion.** El 2026-08-24 use `obtenerFechaHoy` como control y dio 0: no sobrevive al minificado. No
  invalido el resultado porque lo buscado era una PRESENCIA (`anioISO`, que si aparecio), y un hit prueba
  presencia — un control roto solo hace ininterpretable una AUSENCIA. La segunda sonda uso `tarifa_jornal` /
  `fraccion_jornal` / `salario` y funciono: ahi si se pudo afirmar que `4.33` tiene 0 ocurrencias y `/22` una.
- #144 y #145 se mezclaron el 2026-08-24 15:49 UTC (main = b70206e). **#27 cerro (frontend puro, Vercel
  despliega solo). #3 NO cerro: su mitad de Telegram vive en telegram/conversations/jornal.ts y necesita el
  deploy de la edge function.** Mientras tanto hay una ventana real en la que el bot cotiza el jornal 8,25%
  por debajo del navegador Y LO ESCRIBE a registros_trabajo.costo_jornal. Es el caso de libro de por que la
  regla 'merge != deploy' importa.

## Corrida 2026-08-27-jueves

### Estados aceptados
- **`contador_congelado > 0` en `clima_resumen_diario` NO refuta la reparacion de la 122.** Al
  2026-08-27 quedan 27 filas y **las 27 son de `station_id = 'wunderground-historico'`** (2020-2025);
  la serie Ecowitt esta en cero, que es lo que la 122 afirma. **Agrupar SIEMPRE por `station_id` antes
  de concluir nada sobre confianza de lluvia** — hay dos estaciones y solo una alimenta el sistema hoy.
- **`hato_alertas_tick_runs` con `generadas = 0` es el motor funcionando**, no una falla: 179
  evaluados / 176 sin raza / 0 generadas, tres dias seguidos `estado='ok'`. El cero es consecuencia
  del dato faltante, y ese era justamente el punto de la migracion 116. **No filar como «el motor esta
  caido».**
- **`productos.updated_by` en 0 filas tras la 112 es correcto**: el trigger solo dispara en `UPDATE` de
  sesion humana de navegador, y en 3 dias no hubo ninguno. Misma familia que `hato_correcciones`.

### Navegacion
- **`VERCEL_GET_*` por Composio exige `limit` como STRING** (`"3"`), no entero: un entero devuelve
  `400 Invalid request data — Input should be a valid string on parameter 'limit'`. Ese 400 se lee
  igual que «el conector sigue roto». **Composio quedo VERIFICADO el 2026-08-27** — fallo el 08-24 por
  no resolver; hoy resuelve y devuelve el proyecto.
- **Prueba de que una RUTA existe en el bundle desplegado, sin leerlo y sin escribir**: `POST` anonimo
  a la ruta contra `POST` a una ruta hermana inventada. **401 = la ruta existe y su puerta esta puesta;
  404 = no esta desplegada.** Mas barato que `get_edge_function` (~1 MB) y mas fuerte que comparar
  timestamps. Cumple la regla de la sonda idempotente: el gate corta antes de tocar dominio.
- **`net._http_response` no tiene columna `url`**, asi que no se puede correlacionar por endpoint.
  Correlacionar por `created` al segundo contra `cron.job_run_details.start_time`, y **desempatar por
  la FORMA del `content`, no por proximidad temporal** — dos jobs pueden disparar en el mismo minuto
  (1 y 8 a las 11:00). Un `JOIN LATERAL` por cercania devuelve el cuerpo del job equivocado y se ve
  perfectamente plausible.
- **`status_code IS NULL` + `error_msg` con `Timeout of 5000 ms` NO significa que el endpoint fallara**
  — es pg_net rindiendose, con la funcion corriendo del otro lado. Distinguir por el efecto en las
  tablas de dominio, nunca por el `status_code`.

### Baselines
| Que | Valor | Corrida |
|---|---|---|
| Cadencia | Ventana de 3 dias, **NO interpretable como tendencia**: 63 commits, 41 aterrizajes, fix share 31/32 = 97%. **Es el drenaje del backlog, no calidad degradandose.** La medicion limpia es mensual | 2026-08-27-jueves |
| Backlog | **8 abiertos** (eran 25 antes del drenaje). Mas viejo: 24 dias. **0 estancados** (>60 dias) | 2026-08-27-jueves |

### Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| release/clima/122-no-reparo-congelados | Quedan 27 `contador_congelado`, luego la reparacion historica de la 122 no funciono | Las 27 son de `wunderground-historico`, otra estacion. La serie Ecowitt esta en 0, exactamente como la 122 declara | 2026-08-27-jueves |
| release/frontend/reconstruido-ausente-del-bundle | El bundle servido no contiene `reconstruido`, luego no es la build de #178 | El literal `'reconstruido'` **no existe en el fuente** de `calculosClima.ts` en `d1627f6` — es un valor solo de base de datos, el frontend no lo nombra. La build se probo con marcadores de dominio (`sin lluvia >=`) y control negativo (`text-amber-600 mt-0.5` ausente) | 2026-08-27-jueves |

## Archivo
(vacio)


## Estados aceptados (corrida 2026-08-20-jueves)
- **`acciones_corridas` con `estado='parcial'` es el motor funcionando, no una falla.** El
  validador anti-invento rechaza acciones individuales (`LONGITUD` >90 caracteres,
  `SIN_DATO_MAL_USADO`, `NUMERAL_EN_LETRA`) y publica el resto; `parcial` = hubo rechazos,
  `ok` = ninguno. 4 de las 5 primeras corridas fueron `parcial` y publicaron 7-8 acciones
  igual. **No filar como defecto sin mirar `rechazos`.** [corrida: 2026-08-20-jueves]
- **`acciones-render.ts` no tiene importador del lado edge** — el validador re-implementa el
  render. Su ausencia del bundle desplegado es correcta, igual que `acciones-tipos.ts`,
  `importHato/tipos.ts` y `telegram/types.ts`, que son `import type` y se borran al transpilar.
  [corrida: 2026-08-20-jueves]
- **Los 16 "DESYNC" entre `src/supabase/functions/server/` y `supabase/functions/make-server-1ccce916/`
  son solo el comentario `// ARCHIVO:` de la primera linea.** Verificar con `diff -w` antes de
  reportar paridad rota. [corrida: 2026-08-20-jueves]
- **Migracion aplicada sin archivo commiteado**: `ganado_revertir_duplicado_carga_inicial`
  (version 20260817152442) removio 43 cabezas del inventario (Bosque -19 toros, Mochuelos
  Repele -11 novillos, Quebradas -13 toros) para revertir un duplicado de la carga inicial.
  Es del mismo patron que 067 y 079 — el cuerpo se recupera de
  `supabase_migrations.schema_migrations.statements`. Debe archivarse como `NNN_ganado_revertir_duplicado_carga_inicial.sql`
  marcado "archivo de registro, no aplicar" con la aritmetica 163+238-43=369 en el encabezado.
  [corrida: 2026-08-20-jueves]

## Navegacion (corrida 2026-08-20-jueves)
- **El ref local `main` puede estar semanas atrasado respecto a `origin/main`, y `git show
  main:<path>` falla en silencio semantico** (devuelve un arbol viejo, o `exists on disk, but
  not in 'main'` si el archivo es nuevo). **Arrancar toda corrida con `git rev-parse main HEAD
  origin/main` y leer por el SHA de la corrida, nunca por `main:`.** Esta corrida el ref estaba
  29 commits atras (cfae769 vs 8306dbf). [corrida: 2026-08-20-jueves]
- **Verificacion fuerte del edge function: comparacion byte a byte, no timestamp.**
  `get_edge_function` → guardar el JSON → `files: [{name, content}]` → comparar cada uno contra
  `git show <sha>:supabase/functions/make-server-1ccce916/<n>`. Da tres listas (solo-repo /
  solo-desplegado / contenido distinto) y elimina la ambiguedad de "desplegaron antes de
  commitear". [corrida: 2026-08-20-jueves]
- **Sonda de contenido para un hook compartido: el chunk lleva el nombre del HOOK, no de la
  ruta.** Los RPC de ganado no estan en `GanadoDashboard-*.js` ni en `GanadoMovimientos-*.js`
  sino en `useGanadoInventario-*.js`. Extraer el grafo completo con
  `grep -oE '[A-Za-z0-9_-]+-[A-Za-z0-9_-]{8}\.js'` sobre `main.js` **y sobre los chunks de
  ruta**, no solo sobre el index. [corrida: 2026-08-20-jueves]
- **Un PR adjunto a una fila de Notion no prueba que esa fila este arreglada.** El PR #100
  estaba adjunto al hallazgo #12 y nunca toco `CargaMasiva.tsx`. **Verificar `git show --stat
  <merge>` contra el archivo que el hallazgo nombra**, antes de cualquier veredicto de cierre.
  [corrida: 2026-08-20-jueves]

## Baselines (corrida 2026-08-20-jueves)
| Estado de despliegue | HEAD main **8306dbf** · edge function **v213** (2026-08-18T01:36:38Z), **byte-identica a HEAD** (56/56 archivos, 0 diferencias) · migraciones **001-102 aplicadas y verificadas contra el catalogo VIVO** (067/079 archivos de registro; 087/088 huecos deliberados; `ganado_revertir_duplicado_carga_inicial` aplicada sin archivo) · frontend verificado POR CONTENIDO en `index-CeSmVn6y.js` sirviendo 8306dbf, incluida la ultima commit · **nada pendiente de desplegar** | 2026-08-20-jueves |
| Crons | **4/4 sanos** (nuevo: `acciones-recomendadas-tick` a `50 10 * * *`), todos `succeeded` el 2026-08-20 | 2026-08-20-jueves |
| Cadencia (ventana corta 2026-08-10→08-18, 8 dias) | 34,1 commits/sem (sube desde 23,8) · fix share **31,8 %** (baja desde 53,5 %). **Empujon de features, no calidad degradandose** | 2026-08-20-jueves |
| Motor de acciones | 5 corridas · 38 acciones · 9 publicadas hoy · `estado` hoy `ok` | 2026-08-20-jueves |
| Handoff del hato a captura viva | **173 pesajes + 10 eventos** desde 2026-08-10 via Telegram — el hallazgo #8 ("nunca hizo el handoff") **cambio de estado en los hechos** | 2026-08-20-jueves |

## Corrida 2026-08-24-drenaje-cierre

- **Cuando el criterio de cierre de un hallazgo es un PROXY, verifica la regla y
  no el proxy.** El runbook mandaba cerrar #3 si `version > 215`. La version sigue
  en 215 y el arreglo **igual estaba vivo**: el despliegue (15:52:43Z) es
  posterior al merge del PR #144 (15:49:12Z). La regla real del contrato §5 —
  `list_edge_functions.updated_at` posterior al commit — si se cumplia. Cerrar por
  el proxy habria dejado abierto un hallazgo ya resuelto durante otra semana.
- **Un solo despliegue puede resolver dos hallazgos en direcciones OPUESTAS.** El
  mismo v215 llevo el arreglo de #3 (`jornal.ts`, `mtime` 15:52:01Z, 42 s antes
  del deploy) y **no** llevo el de #11 (`bot.ts`, `mtime` del 2026-08-21). No
  asumas que un despliegue arrastra todo lo fusionado antes: mira fichero por
  fichero. La receta esta en `_compartida.md` («Verificar un despliegue de edge
  function SIN leer el codigo desplegado»).
- **Un hallazgo puede tener dos superficies y hay que probar las dos.** #3 vivia
  en la edge function Y en el navegador. La mitad de Vercel se probo con sonda de
  contenido sobre los 192 chunks; receta y trampas en `_compartida.md`.
- Cerrado esta corrida: **#3** (`Arreglado`). Backlog 23 -> 22.

[corrida: 2026-08-24-drenaje-cierre]

---

## Corrida 2026-08-31-lunes

**Baselines**

| Que | Valor |
|---|---|
| Estado de despliegue | HEAD `cc19bdb` · **frontend Vercel AL DIA**, probado por contenido (`"No tienes permisos para eliminar"` de `c60c9ef` presente en `Contratistas--runZII5.js`, control positivo `tarifa_jornal` presente) · **edge function v236 REGRESADA al bundle de la v224** (`ezbr_sha256` `4fba67c3…` identico), 11 commits / 17 ficheros / +6.062 lineas fuera de produccion · **migraciones 001-132 todas aplicadas**. Cero fusionadas-sin-aplicar, cero aplicadas-sin-fusionar |
| Crons | **6 jobs, todos `active`** (nuevo: jobid 9 `ronda-inventario-tick`, 12:00 UTC). **Los 6 sin `timeout_milliseconds`** — el #55 crece a tres jobs |
| Backlog | **6 abiertos al inicio → 18 al cierre** (13 filados, 1 cerrado). Mas viejo: 28 dias (#4). **0 estancados** |
| Cadencia (6,58 dias) | 90 commits sin merge = **95,7/sem** (record) · 54 aterrizajes = **57,4/sem** · fix share **78,8%** — **NO interpretable**, cuarta ventana seguida con sesgo distinto (ahora: drenaje del viernes). **80 de 90 commits caben en DOS dias**: es un pico doble, no un ritmo |

**Primera semana con el drenaje del viernes en operacion, y el efecto es medible**: el 28-ago concentra 24 commits sin
merge y 4 PRs (#180-#183) fusionados en 23 segundos, contra un backlog que **no crecio** hasta esta corrida. La rutina
hace lo que se diseno para hacer.

**Navegacion (nuevo)**
- **La regla de los tres testigos tiene un ATAJO DE UN PASO cuando lo que se sospecha es una REVERSION**: comparar
  `ezbr_sha256` contra el hash de la ultima version verificada por contenido, que esta memoria ya guarda. Si coincide
  exacto, el bundle vivo es aquel arbol y **no hace falta leer 1 MB de `get_edge_function`**. Hoy la v236 devolvio el
  hash de la v224 y eso fijo el cutoff sin una sola descarga. **Guardar SIEMPRE el hash de toda version verificada.**
- **Con el cutoff fijado, la consecuencia release-side se calcula con
  `git diff --stat <sha-del-bundle> HEAD -- supabase/functions/make-server-1ccce916/`**, separando los **modulos de
  runtime nuevos** de los de solo-tipos: la ausencia de `acciones-tipos.ts`, `importHato/tipos.ts`,
  `telegram/types.ts` y `acciones-render.ts` es **esperada**; la de cualquier otro `.ts` con exports de runtime, no.
- **Un modulo puede estar MEDIO vivo y hay que decirlo asi**: la ronda tiene frontend en Vercel y las 9 migraciones
  aplicadas, pero cero superficie servidor. No es «el modulo no existe» sino **«el modulo es de solo lectura y el cron
  dispara al vacio»**.

**Estados aceptados**
- **`verificaciones_inventario` 1 fila / `verificaciones_detalle` 223 con `contado=false` es el estado CORRECTO y
  congelado.** #49 cerrado esta corrida como `Aceptado (no se arregla)` — superado por la ronda, no arreglado.
  **No re-filar.**
- **La entrada `132_fn_ronda_proponer_ajuste_cantidad_confirmada` del ledger lleva el prefijo numerico DENTRO del
  campo `name`**, a diferencia de las otras diez de esa tanda. Un barrido que empareje `name` contra el fichero la
  marca como huerfana. Cosmetico, ya anotado, **no re-investigar**.
- **`escociaos-po/CHANGELOG.md` NUNCA se creo** pese a que el brief lo manda desde la primera corrida
  (`.claude/agents/release-changelog.md:52`). El contenido existe repartido en `escociaos-po/reports/`. **NO se filo
  por el cupo de 12**; es P3 `decision` y hay dos salidas legitimas y opuestas: crearlo con bootstrap desde los
  reportes, o **retirar el mandato del brief** si el reporte por corrida ya cubre la necesidad. Lo que no es
  defendible es el estado actual: un entregable obligatorio que lleva un mes sin producirse y que ninguna corrida
  reporto como faltante. **La entrada de changelog de esta semana esta escrita dentro de
  `escociaos-po/reports/2026-08-31-lunes.md`, lista para migrar si se decide crearlo.**


## Corrida 2026-09-03-jueves

### Baselines
| Que | Valor |
|---|---|
| Estado de despliegue | HEAD `297a230` · edge **v238** (2026-09-01T01:53:38Z), hash **`487359f9568e1a5d353fd78ede4091a76d54a53cc5445eba7a341c591d5547e0`** — GUARDADO, es el nuevo punto de comparacion para el atajo de reversion · migraciones **001-133 todas aplicadas**, cero fusionadas-sin-aplicar y cero aplicadas-sin-fusionar · frontend sin nada que desplegar (0 ficheros de `src/` en la ventana) |
| Backlog | **17 abiertos** al inicio; 2 cerrados y 4 nuevos -> **19** al cierre. Mas viejo: 31 dias. **0 estancados (>60 dias)** |
| Cadencia (mensual, 4 semanas 08-06 -> 09-03) | 28,5 commits/sem · 17,3 aterrizajes/sem · fix share **81,0 %** (51 fix / 12 feat), sube desde 53,5 % y 31,8 %. **Primera ventana mensual completa desde el 08-10 y aun asi sesgada**: 30 de 114 son `docs` y el pico del 28-ago aporta la mayoria de los fix, que son iteracion sobre codigo naciente, no regresiones. Handoff a Code Quality con esa advertencia |
| Ventana propia | 5 commits en 2,5 dias. **Cero ficheros de `src/`.** Una semana silenciosa, y eso es informacion |

### Navegacion (nuevo)
- **La prueba de despliegue mas fuerte no es el hash ni el grep: es una FILA DE DOMINIO escrita por el
  codigo desplegado.** El cierre del P1 de la v236 se apoyo en `rondas_avisos.clave =
  'recordatorio:2026-09'`, `enviado_en 2026-09-01 12:00:03Z`, tres segundos despues del cron. Ninguna
  objecion de «artefacto de bundler» sobrevive a eso. **Cuando el codigo desplegado tiene un cron,
  buscar primero la fila que ese cron escribe** — sale mas barato que descargar 1,5 MB.
- **El agujero de un despliegue regresivo se ve como un HUECO en la tabla de efectos, no como un error.**
  `rondas_avisos` tiene filas el 08-29, 08-30 y 09-01 y **ninguna el 08-31**, que es exactamente la
  ventana de la v236 (desplegada 08-30 20:49Z, corregida 09-01 01:53Z). El `cron.job_run_details` del
  08-31 dice `succeeded` igual. **Un hueco de un dia entre filas regulares es la firma de un bundle
  regresivo, y se lee sin tocar el bundle.**
- **La sonda de ruta anonima quedo probada en las dos direcciones el mismo dia**: 401 en
  `/inventario/ronda/tick` y en `/hato/alertas/tick` (control positivo), 404 en
  `/inventario/ronda/no-existe-control` (control negativo). **Un control negativo con el prefijo REAL
  vale mas que uno con prefijo inventado** — descarta que el 404 venga del enrutador de nivel superior.

### Estados aceptados
- **La migracion 133 se aplico 5 min 24 s despues de su merge** (merge `297a230` 2026-09-01T02:18:11Z,
  ledger `20260901022335`). El reloj de 7 dias de la constitucion **nunca arranco**. No re-abrir como
  deriva: el `CLAUDE.md:341` que dice «SIN APLICAR» es documentacion rancia, no estado real.
- **`rondas_inventario` con una sola fila `cerrada` no refuta que el tick funcione.** El tick manda el
  recordatorio; la ronda la abre un humano por Telegram. Verificar el efecto en `rondas_avisos`.
- **`supabase_migrations.schema_migrations` no tiene columna `inserted_at`.** La marca de tiempo esta
  DENTRO de `version` (`AAAAMMDDHHMMSS`).

### Pendiente
- `escociaos-po/CHANGELOG.md` sigue sin existir; **filado esta corrida** como P3 `decision` con las tres
  salidas ya registradas y recomendacion explicita por la (b), `escociaos-po/reports/CHANGELOG.md`.
  **No inventar una cuarta.** La entrada de changelog de esta semana esta en el reporte de la corrida.

## Corrida 2026-09-07-lunes
- **Estado de despliegue**: `make-server-1ccce916` **v238 del 2026-09-01T01:53:38Z, CERO despliegues en la ventana** — 18 ficheros / +1143/-23 varados, 4 modulos de runtime nuevos. `informes-visita-proponer` **v2 (2026-09-03T12:03:08Z) SI desplegada y viva**. Frontend Vercel AL DIA verificado por CONTENIDO. Migraciones 001-136 todas aplicadas, cero en ambas direcciones.
- **EL ATAJO MAS BARATO NO ES EL HASH, ES LA SONDA HTTP.** Ver `_compartida.md`. Si `version`, `updated_at` y `ezbr_sha256` estan los tres identicos al baseline, ademas, no hubo despliegue **en absoluto** — distinguir eso de una reversion importa al escribir la accion: la reversion pide arreglar el worktree, el no-despliegue pide simplemente desplegar.
- **`hato_alertas_tick_runs` es la prueba de dominio que cerro el #4, y su FORMA vale para el futuro**: 14 filas, la primera la manana siguiente al merge del PR #168. **Una tabla que SOLO escribe el codigo del arreglo, con su primera fila justo despues del merge, es evidencia mas fuerte y mas barata que cualquier grep de bundle. Buscarla siempre antes de descargar el bundle.**
- **Un hueco en `rondas_avisos` NO siempre es un bundle regresivo.** El verificador lo probo: `resolverDestinatarios` devuelve `["null", "<telegram_id de un suscriptor valido>"]`, longitud 2, asi que la guarda de `length===0` nunca dispara y **el recordatorio de septiembre SI se entrego**. Antes de culpar al despliegue, comprobar si alguna clave quedo reclamada sin envio — y si hay un co-destinatario valido.
- **`supabase/functions/informes-visita-proponer/` es un TERCER arbol** y ninguna guarda lo cubre (`arbolEdgeFunctionParidad.test.ts:46-47` e `informesVisitaParidadSnippets.test.ts:90-98` fijan los dos de siempre). Filado esta corrida.
- **Para el defecto del destinatario fantasma la columna es `telegram_usuarios.telegram_id IS NULL`, no `usuario_id`.** Un join por `usuario_id` da 0 y hace parecer que no aplica.
- **Backlog**: 19 abiertos al inicio, 12 nuevos, 1 cerrado (#4). **0 estancados (>60 dias).**
- **Cadencia**: 22 commits en 6,6 dias = 23,3/sem, **feature-pesada** (el modulo Informes de visita). **Lag de despliegue del edge function: 6 dias — en rojo por TERCERA vez en tres semanas** (v223 regresiva, v236 republico un bundle viejo, ahora un no-despliegue).
- **`CHANGELOG.md` sigue sin existir — QUINTA corrida.** #71 bloqueado en decision de Santiago. La entrada de esta semana quedo escrita en el reporte de la corrida.

---

## Corrida 2026-09-10-jueves

### Estado de despliegue
HEAD `main` `3cd5509` · frontend Vercel **AL DIA, verificado POR CONTENIDO** (`destare_kg_cabeza` y
`peso_total_kg` en `TransaccionGanadoForm-ClY_0Cwu.js`, 0 apariciones en el arbol de `1a97b2d` como
control negativo, `kilos_pagados` como control positivo; y el literal
`"[RouteErrorBoundary] la ruta falló al renderizar"` en `index-DJx7QYFE.js`) · edge
`make-server-1ccce916` v248 · `informes-visita-proponer` v2 · **migraciones 001-141 todas aplicadas, cero
deriva en las dos direcciones**.

### Ventana 2026-09-07 11:00Z → 2026-09-10 08:55Z (3,0 dias)
45 commits, 22 aterrizajes first-parent, **16 PR fusionados** (#197 #198 #199 #200 #202 #203 #205 #206
#207 #208 #209 #210 #211 #212 #214 #216), **5 migraciones aplicadas** (137, 138, 139, 140 x2 con su
renumeracion, 141), **0 PR abiertos al cierre**.
**NO interpretable como tendencia**: 40 de los 45 commits caen en las noches del 08 y del 09 (drenaje).
La medicion limpia sigue siendo la mensual.

### LA PRUEBA DE DESPLIEGUE MAS BARATA DE ESTA CORRIDA
**El cambio de FORMA DE UNA CLAVE DE IDEMPOTENCIA es una prueba de contenido gratuita.** El arreglo de
#74 cambio `regla_clave` de `rechq:<animal_id>:<fecha>` a `rechq:hato:<fecha>`; **una sola fila** de
`hato_alertas` posterior al despliegue lo demuestra sin bajar un byte de bundle. Buscar siempre si el
arreglo cambia el valor de una columna que el codigo escribe — vale mas que un hash y mas que un grep.
El bundle edge tambien se puede acotar POR ABAJO con dos filas de dominio de fechas distintas:
`rechq:hato:*` (`6a93ded`, 09-08 15:56Z) y `hato_tratamientos.fuente='telegram'` (`9ced7ca`, 09-09
00:16Z).

### Lo que NO se pudo probar por contenido, y por que
`ad0ce1b` / PR #214 («tratamiento exige fecha con año»): el cambio vive dentro de una conversacion de
Telegram, no anade ruta HTTP y no deja firma en las filas que escribe. **Lo resolvio Infra en paralelo**
con los marcadores `sin_anio`/`requiereAnio` del bundle. Leccion: cuando un agente no puede probar algo
por su via, **el orquestador tiene que cruzarlo con lo que otro si midio antes de filar**.

### Documentacion rancia detectada (anexado a #69, no filado aparte)
El `CLAUDE.md` raiz declara **137 y 141** como «ESCRITA, SIN APLICAR» y **las dos estan aplicadas y
verificadas en vivo** (`pg_get_functiondef(get_user_role)` ya filtra `activo`;
`information_schema.columns` da `peso_total_kg` y `destare_kg_cabeza`). Falta ademas la entrada de la
**139**, y `src/sql/migrations/` tiene **dos ficheros numerados 140**. Es la direccion OPUESTA al #69
original — la entrada existe y miente — y por eso es mas dificil de detectar.

### Cierres y no-cierres
- **#74 CERRADO** (Arreglado), por forma de la clave. **Dejo residuo**: las 36 filas viejas escalaron
  solas el 09-09 → hallazgo nuevo de esta corrida.
- **#77 NO se cerro con el PR #197**: `arbolEdgeFunctionParidad.test.ts` cubre solo los dos arboles de
  siempre; el tercero (`supabase/functions/informes-visita-proponer/`) sigue sin guarda.
- **#78 y #66 siguen abiertos**: ningun PR de la ventana toco `.github/`.

## Corrida 2026-09-14-lunes

### Estado de despliegue
HEAD `2eb472e` · frontend Vercel **AL DÍA, verificado POR CONTENIDO** (cadenas de
`35223e3` y de `6dada44` —el último commit de la ventana— presentes en los chunks, con
controles positivos) · edge `make-server-1ccce916` **v253, 2026-09-14T02:13:55Z**, hash
`a38bd3329c1b3f4bf7011804abc16f104836dda9d5db145c4d39f722633c73b4` — **guardado como nuevo
punto de comparación** · `informes-visita-proponer` v3 · migraciones **142-149 aplicadas
MENOS la 147**, la única fusionada-sin-aplicar.

### EL HALLAZGO DE LA CORRIDA, Y SU FORMA VALE MÁS QUE EL DEFECTO
**Una tabla de bitácora con un HUECO DE TRES DÍAS mientras `cron.job_run_details` dice
`succeeded` los tres.** Cadena completa de por qué nadie lo vio: (1) `pg_cron` solo encola;
(2) `net._http_response` da `status_code IS NULL` + `Timeout of 5000 ms` — **pg_net se rinde
a los 5 s y nunca llega a ver el 500**, así que la nota vieja «timeout NO significa que
fallara» es cierta pero acá **ESCONDE un fallo real**; (3) la única prueba es la tabla de
dominio. **Secuencia barata, en este orden: tabla de efectos → `cron.job_run_details` →
`net._http_response` → `query_logs` sobre `source='function_logs'`.**

### Una tabla de bitácora que se escribe AL FINAL no sirve para diagnosticar
`hato_alertas_tick_runs` (migración 116) existe para contestar «por qué el motor no generó
nada», y **no puede contestar «por qué el motor murió»** porque su fila se inserta cuando el
tick termina (`hato-alertas-tick.ts:704`, última sentencia). La **146** hace lo contrario y
esa es la lección transferible: **la fila `pendiente` va ANTES de la parte que puede fallar.**

### Cierres y no-cierres
- **#77 CERRABLE** (Arreglado) por el merge del PR #243: es una **guarda de repositorio**,
  así que el merge SÍ es el despliegue. Dejó residuo desbloqueado → hallazgo nuevo.
- **#91 y #95 NO cierran con sus PRs**: los dos shippearon la PREVENCIÓN y sus propios
  mensajes de commit dicen que el dato histórico queda aparte. **Leer el cuerpo del commit
  antes de cerrar contra un PR que «arregla» un hallazgo de datos.**
- **#87 y #56** no cambiaron: el PR #242 mejora el diálogo (prevención), los 13 registros y
  las razas NULL siguen igual.

### Navegación
- **La sonda de ruta anónima probó la RETIRADA de un bloqueo, no solo una presencia**: el
  test de paridad de #77 dejó escrito «la ruta responde 404 en el bundle publicado,
  verificado 2026-09-13»; hoy responde **401**. **Un comentario de código que documenta un
  bloqueo de despliegue caduca con el siguiente despliegue — buscarlos después de cada deploy.**
- `hato_alertas_tick_runs` usa **`ejecutado_at`**, no `creado_en`.

### Cadencia
60 commits / 26 aterrizajes / 18 PRs en 2,3 días, **58 de 60 en una sola tarde**. Quinta
ventana seguida con un sesgo identificable distinto; **sigue sin ser interpretable fuera de
la medición mensual.**

## Corrida 2026-09-17-jueves

### SEMANA DE RELEASE LIMPIA — todo lo fusionado esta vivo, probado POR CONTENIDO
`2eb472e` -> `55ca4af`: 20 commits, 6 PR fusionados (#248,#250,#252,#260,#265,#264),
6 migraciones aplicadas, 1 despliegue de edge function, 1 PR abierto (#247, sostiene el 150).
**El hueco de despliegue que este rol existe para cazar NO ocurrio.**

### LA 147 SE APLICO, PERO **NO CON SU FICHERO** — hallazgo nuevo, filado ESCO-112
El ledger lo confiesa en su propia cabecera: «Full-file 147 aborted on post-check looking for
'Ajuste' (single quotes) while body has "Ajuste" (double quotes)».
Comprobado en el fichero: `:160` escribe `"Ajuste"` (dobles), `:261` exige `'%''Ajuste''%'`
(simples). **La post-condicion no puede casar nunca con el cuerpo que protege: el fichero es
inejecutable para siempre.** Lo vivo es un `CREATE OR REPLACE` compuesto a mano
(md5 `611a7d7b6ba8bc5e101e8782c0a40f49`), nunca revisado como fichero.
**LECCION: leer el ledger ENTERO, no solo `version` y `name`.** La explicacion completa
estaba en el texto de `statements` y cuatro agentes reportaron «147 aplicada» sin verla.
Ademas `limpieza_chequeo_prueba_qa_2020_01_15` (`20260916022812`) borro filas de dominio y
**no dejo fichero** (el directorio salta 154 -> README).

### REFUTACION PROPIA QUE VALE GUARDAR — el «orden invertido» de la 147
Los timestamps desnudos sugerian que la migracion corrio 36 min ANTES de su despliegue,
invirtiendo el orden que su cabecera declara obligatorio. **Falso.** La historia en git de
`scripts/deploy-drift-state/make-server-1ccce916.json` muestra que el lado app salio con
**v253 el 09-14**, dos dias ANTES. El orden se respeto y nunca se abrio ventana de RAISE.
**`git log -p --follow` sobre ese fichero es un registro de despliegues gratis: da, por
fecha, el commit y el `ezbr_sha256` vivos. Mirarlo ANTES de acusar un orden de despliegue.**

### LA RETIRADA DE UNA EDGE FUNCTION SE PRUEBA EN TRES PUNTOS, NO EN UNO
`list_edge_functions` devuelve una sola funcion **+** `POST /functions/v1/<slug-retirado>`
da 404 **+** el slug aparece en **0 de 203** chunks del frontend mientras el gemelo si
aparece. Los tres juntos prueban que cliente y servidor quedaron de acuerdo.

### EL DETECTOR DE DERIVA AVISA A NADIE — diferido por el tope, refilar el lunes
Corrida #23 (09-15) = `failure`, **verdadero positivo**. Log literal:
`TELEGRAM_BOT_TOKEN: ` y `TELEGRAM_CHAT_ID: ` vacios, seguido de
`##[warning] ... no se pudo avisar. Ver hallazgo ESCO-78`. **El paso sale 0, asi que el
silencio es por construccion.** Ventanas de deriva reales medidas: **42 h** (`e28e362`) y
**25,5 h** (`25341a3`). Solo Santiago puede poner los secretos.

### BASELINES
- Frontend Vercel **al dia, verificado por contenido** sobre 203 chunks, con control negativo
  (`"Horas-sol"` = 0 chunks).
- Edge `make-server-1ccce916` **v260, 2026-09-16T16:21:08Z**, hash
  `43608caa571ecac4cf37b54a77a3d2bb7c5b56a7c306f0959d386e58a3cb3c02`, commit `a4f3ce6`.
- Migraciones hasta 154 aplicadas. 6/6 crons `active`.
- Cadencia (2,2 dias): 20 commits, 6 PR, 6 migraciones, fix share 5/9 = 55,6%. **Sexta
  ventana seguida con sesgo distinto: sigue sin ser interpretable fuera de la medicion mensual.**

## Corrida 2026-09-21-lunes

### Estados aceptados (nuevos)
- **Migraciones 155 y 156 están aplicadas SIN fila de ledger**, verificado contra el catálogo vivo (`novedades_uso` + `fn_novedades_autores` existen; `acciones-recomendadas-tick` ausente; `acciones_recomendadas` lleva el COMMENT de retiro). Misma familia que 035–039, 041, 046, 093. **No re-filar como «sin aplicar».**
- **`cron.job` tiene 5 jobs, no 6.** La 156 desprogramó `acciones-recomendadas-tick` (jobid 6) el 2026-09-17. **La línea base de «6/6 crons activos» queda superada: 5/5 es el estado sano.**
- **`list_edge_functions` devolviendo exactamente una función es correcto**: `informes-visita-proponer` sigue retirada desde el 2026-09-16.
- **Paridad de árboles re-verificada: 74 ficheros, 0 diferencias reales** tras quitar la línea `// ARCHIVO:`; `index.tsx` vs `index.ts` idénticos desde la línea 2. **El conteo de `diff -w -q` creció de 16 a 24 porque los árboles crecieron — el conteo NO es la señal, el diff sin la línea 1 sí.**

### Navegación (nueva)
- **`scripts/deploy-drift-state/<funcion>.json` es un registro de despliegue gratis, y leerlo POR COMMIT gana a leer su `git log -p`.** `for c in <shas>; do git show $c:scripts/deploy-drift-state/make-server-1ccce916.json; done` da el par `{commit, hash}` en cada corrida; `git log -p` sólo imprime las líneas que cambiaron, así que una corrida donde el hash se mantuvo no muestra línea de hash y la secuencia parece discontinua. **Es lo que destapó el falso positivo del 09-18** (ESCO-126).
- **`novedades_uso` es la prueba de dominio del bloque Novedades.** Columna **`ocurrido_at`** (no `creado_en`). **Su primera fila precede al commit de fusión por 41m45s** — otro caso de desplegar-antes-de-commitear, ahora del lado frontend.
- **`cron.job_run_details` no tiene columna `jobname`** — unir a `cron.job` por `jobid`.
- **Un ref de rama que falla `--is-ancestor` NO prueba que esté sin fusionar.** `cursor/telegram-usuario-lookup-0cc0` falla el test y aun así su contenido está en `main` bajo otro sha (squash merge del #274). **Comparar títulos/cuerpos de commit antes de declarar una rama abandonada.**

### Baselines 2026-09-21
| Qué | Valor |
|---|---|
| Estado de despliegue | HEAD `1672794` · edge **v264, 2026-09-19T15:43:43Z**, hash **`7139fbadbb26a16458ef1a04db000560764b586a0d04cbaa75426669ad218b6d`** — **nuevo punto de comparación** · una sola edge function · frontend al día, probado por dominio · migraciones **hasta 158 aplicadas**, 155/156 sin ledger · **nada pendiente de desplegar** |
| Lag merge→deploy | **66 s** (`a5e5987` 15:42:37Z → v264 15:43:43Z). Segundo mejor de la historia (récord 25 s). Tercera corrida seguida en verde |
| Crons | **5/5 `active`** |
| Cadencia de la ventana (09-14 → 09-21) | 31 commits → **31,5/sem** · 19 aterrizajes first-parent → 19,3/sem · **15 PRs** · **9 migraciones** · fix share **57,1 %** (8 fix / 6 feat) |
| Cadencia MENSUAL (08-24 → 09-21, 4 sem) | 27,3 commits/sem (109) · 14,8 aterrizajes/sem (59) · fix share **73,2 %** (30 fix / 11 feat), **baja 7,8 pts** desde 81,0 % **con throughput plano** · `docs` 10 de 109 (9 %) vs 30 de 114 (26 %) |
| Salud del release | `main` **rojo** en `tsc` y en 1 fichero de Vitest desde `a5e5987` (09-19), desplegado 66 s después. **No hay gate de CI de lint/typecheck/test en PR** — sólo `deteccion-deriva-despliegue.yml`. PR #275 lo arregla |

**Lectura de la cadencia mensual, para Code Quality**: el fix share cayó por primera vez desde que se mide, y cayó con el throughput plano — o sea que no es un empujón de features diluyendo el denominador. La advertencia del traspaso del 09-03 sigue en pie pero **más débil, no más fuerte**: la mayoría de los `fix` siguen siendo iteración sobre código escrito días antes (Novedades, la ruta de foto del chequeo, el sol del clima), no regresiones contra código añejo. **Es la primera ventana mensual cuya línea de tendencia vale citar, y la tendencia es levemente favorable.** Entregarlo con ese encuadre, no como «mejoró la calidad».

**Contraseñal que no aparece en los ratios**: lag rápido + sin gate de CI significa que la corrección depende enteramente del autor. La métrica que este rol persiguió tres semanas («el lag es lo importante») está resuelta; **lo que falta es el gate.**

### PRs abiertos al cierre de la corrida
#275 (0 d, `clean`, abierto por esta corrida — **`main` está rojo hasta que se fusione**) · #272 (3 d, arregla el falso positivo de deriva, ESCO-126) · #270 (4 d, **borrador**, marca la 158 aplicada — plegar ahí también la corrección de `CLAUDE.md:378`, ESCO-118) · #247 (7 d, **estancado sin actividad desde el minuto en que se abrió**, retiene el slot de migración 150) · #228 (10 d, **borrador y con base que NO es `main`** — apunta a `cursor/hato-gestor-alertas-fb81`, 93 commits atrás y no ancestro; **no puede fusionarse nunca así: cerrarlo o reapuntarlo**).
**Ramas muertas, seguras de borrar**: `cursor/telegram-usuario-lookup-0cc0` (fusionada en contenido como #274) y `cursor/tratamiento-fecha-anio-746a` (fusionada como #214, 100 commits atrás).

### Cierre el mismo día (2026-09-21, ~11:56Z)
Santiago fusionó **#275 y #272** ~35 min después de la notificación de la corrida. **ESCO-125 (P1) y ESCO-126 (P2) cerrados como `Arreglado` el mismo día en que se filaron.** `main` verificado verde de forma independiente contra el árbol fusionado: lint exit 0 (0 errores / 919 warnings), typecheck exit 0, **vitest 186 ficheros / 3.862 pruebas exit 0**. Las 3.862 (vs 3.857) son pruebas que trajo el propio #272.
**Lo que NO cierra**: sigue sin haber gate de CI. La única comprobación que corrió sobre el #275 fue el preview de Vercel — **el PR que arregló dos días de rojo tampoco estuvo verificado por CI**. Nuevo HEAD de `main`: `7a4ede4`.

## Corrida 2026-09-24-jueves

### Estado de despliegue
HEAD `db0897e` · edge **v265, 2026-09-23T09:26:28Z**, hash
**`86d6f5cbff2e3035709b704106f701ceb6c5dd9d25ade013a69dfe091f58fe49`** — **nuevo punto de
comparacion**, corresponde al commit `ba2aeb6` · frontend al dia, probado POR CONTENIDO
(presencia + ausencia, las dos con control positivo) · migraciones **hasta 166 aplicadas**,
155/156 siguen sin fila de ledger · **0 PR abiertos** · **nada pendiente de desplegar**.
Lag merge->deploy **7 m 02 s**; cuarta corrida seguida en verde.

### LA PRUEBA MAS BARATA DE ESTA CORRIDA: la ausencia de una etiqueta de catalogo
El retiro de la llave `gastos` de `TELEGRAM_MODULES` borra el literal `'Registrar gastos'`
del bundle y deja intacto `'Registrar ingresos'` **en el mismo chunk**
(`ConfiguracionDashboard-*.js`). La sonda de ausencia trae su control positivo incorporado,
en el mismo fichero, sin elegirlo a mano. **Cuando un PR retira UN elemento de un array de
catalogo, sus hermanos son el control positivo perfecto.**

### UN COMMIT QUE DICE «falta el deploy» CADUCA EN MINUTOS
`5cdddcc` se titulo asi a las 09:22:37Z; la v265 salio a las **09:26:28Z**. Esta corrida
arranco con ese titulo como premisa y la premisa era falsa. **Un mensaje de commit NO es
estado de despliegue.**

### La linea del ledger que NO hay que volver a leer mal
150/159/160/161/162 se aplicaron el 2026-09-21 13:28-15:35Z y sus ficheros y entradas de
`CLAUDE.md` llegaron a `main` el 2026-09-23 09:16-09:27Z: **1 d 17 h 50 m aplicadas sin
fusionar**, dentro del umbral de 7 dias, **no es P1 y no se filo**. Septima vez que resbala
el paso de «marcarla aplicada en la misma sesion» — **pero la tendencia mejora**: la 163 se
documento a 1 minuto, la 164 a 26, la 166 a 9. Hoy: **0 aplicadas sin fusionar**, y las 12
entradas de 155-166 existen y dicen «Aplicada».

### Recomendaciones de cierre de esta corrida (las tres llevan `Requiere aprobacion`)
- **ESCO-121 -> cerrar `Arreglado`**: cumplio su propio criterio, 28/28 tramos `hecho`, cron
  autodesprogramado, `contador_congelado` en 0, dias con sol de 1 a 92.
- **ESCO-114 -> cerrar `Arreglado`**: la capacidad esta restaurada por Composio y se
  ejercito con 4 migraciones. El conector sigue sin `apply_migration`, pero eso es otro
  problema y se cubre en ESCO-130.
- **ESCO-127 -> mantener abierta, bajando la urgencia**: 0 PR, cero trabajo hecho, y la
  deuda historica que la motivaba en parte ya la pagaron las migraciones 164-166. Queda como
  el boton recurrente para el proximo apagon.

### Estados aceptados (nuevos)
- **`hato_capturas_foto` sin ninguna fila `tipo='liquidacion'` es correcto**: la liquidacion
  es quincenal y el productor (#280) lleva un dia vivo.
- **13 dias en `cobertura_parcial` es el estado sano tras el backfill**, no un residuo, y
  los 13 estan explicados uno por uno.
- **Un dia restaurado por la 166 vuelve con `cobertura_hueco_max_min` en NULL**, porque la
  restauracion repone la fila entera anterior a la 159. No es una columna sin poblar.
- **`cron.job` con 5 jobs es el estado sano** (el 10, temporal, se autoelimino).

### Cadencia
Ventana 2026-09-21 11:53Z -> 2026-09-24 08:02Z (2,84 dias): 25 commits = **61,6/semana**,
13 PR, 9 migraciones, 1 deploy. Fix share 5 fix / 3 feat = 62,5 %. **No interpretable como
tendencia** — septima ventana seguida con sesgo propio; esta es el drenaje del lunes
aterrizando dos dias tarde, con 11 de 13 PR en una rafaga de 4 minutos. **La medicion
mensual sigue siendo la unica legible.**

## Corrida 2026-09-28-lunes
- Baseline: HEAD `ad8d7ce` · edge v266, hash = drift-state de `f33a943` · migraciones hasta 170 aplicadas, todas con archivo · 0 PRs abiertos · 5/5 crons · nada pendiente de despliegue.
- Prueba de dominio del candado de clima: `select row_to_json(c) from clima_candado_backfill c`. `dueno` conserva el ultimo dueno tras soltar; `vence_en` NULL = libre.
- El gate de CI existe (ESCO-132): revisar `verificacion-pr.yml` cada corrida. Un `cancelled` en un push de merge suele ser reemplazo por el push siguiente, no fallo.
- Notion: el orquestador o una sesion en vivo suelen cerrar fichas con PR antes de que corra Release; leer el estado actual antes de planear cierres. ESCO-127/128/130/131/132/133 ya estaban Done/Arreglado.
- ESCO-129: Estado In progress + Resolucion Arreglado se contradicen; mantener abierta hasta que exista fila en aplicaciones_cierre para Drench Septiembre.
- Cadencia (09-24 → 09-28, ~4 dias): 20 commits no-merge, 3 PRs, 4 migraciones, 1 deploy edge. La medida mensual toca el primer lunes de octubre (2026-10-05).

## Corrida 2026-10-01-jueves
- Baseline: HEAD 7eb15b7 · edge v266, hash cc85e523… = drift-state de f33a943, sin cambio desde 2026-09-25 · migraciones hasta 170, todas con fichero · 0 PR abiertos · 5/5 crons, 0 fallos · Vercel prod = HEAD · nada pendiente de despliegue. Barrido de ramas 160–179: 0 colisiones.
- ESCO-129 cerrado esta corrida contra filas vivas (ver data-integrity). CHANGELOG: entrada "Nothing shipped".
- Navegacion de esquema: `aplicaciones.nombre_aplicacion` (no `nombre`); `telegram_alertas_suscripciones.alerta_clave` (texto, sin FK); `alertas_catalogo` no tiene `id`, la clave es `clave`; `hato_alertas_envios.enviado_at`; `hato_chequeo_vacas` sin `updated_at`.
- Una semana quieta (solo el commit de memoria) igual dispara un deploy de produccion en Vercel: un deployment en HEAD no prueba que algo visible haya salido.
- ESCO-134: alertas de gerencia pendientes bajaron de 6 a 4 (3 parto_proximo + 1 servicio_sin_confirmacion); recibe/escalamiento siguen en 0.

## Corrida 2026-10-05-lunes

- Sin hallazgos; ningún cierre (ESCO-134/135/136 esperan merge + deploy + 172/173/174). [corrida: 2026-10-05-lunes]
- **El clon del worktree es SHALLOW** (historia sólo hasta 2026-09-16). Antes de cualquier conteo de cadencia: `git fetch --shallow-since=<mes-1> origin main`. Sin eso septiembre dio 60 commits en vez de 153. [corrida: 2026-10-05-lunes]
- `git merge-tree --write-tree` devuelve un TREE; para encadenar merges simulados envolverlo con `git commit-tree <tree> -p <prev> -p <pr>`. Traer cabezas de PR como `refs/po/prN` vía `pull/N/head`. [corrida: 2026-10-05-lunes]
- Baseline: HEAD `22b2265` · edge v266 = `f33a943`, sin deploy desde 09-25 · migraciones hasta 171, todas con archivo · Vercel prod = HEAD (sondeo de contenido en `ProduccionView-Cz7hKvtg.js`) · 4 PRs abiertos (#299–#302), todos verdes, merge limpio en secuencia. [corrida: 2026-10-05-lunes]
- Cadencia mensual septiembre 2026: 35,7 commits/semana · 28,2 aterrizajes/semana · 83 PRs · fix share 75,3 % (55/18); agosto 68,9 % (82/37). Lag: edge 66 s / 7 min / mismo día; migración 171 a 35 s del merge (récord). Próxima medición mensual: 2026-11-02. [corrida: 2026-10-05-lunes]
- La cabecera de la 171 sigue diciendo «ESCRITA, SIN APLICAR» (mismo patrón que la 170): leer el ledger, no la cabecera. [corrida: 2026-10-05-lunes]

## Corrida 2026-10-08-jueves
- Linea base: HEAD `bd565c5`; edge = `abadada` (hash `ed115fab…`); migraciones hasta 178, 0 aplicadas sin fusionar; Vercel prod = HEAD. [corrida: 2026-10-08-jueves]
- ESCO-140 cerrada (Arreglado) por la 176. Verificar el lunes que el `secado_due` de MAGNIFICA salio tras el tick del 10-09. [corrida: 2026-10-08-jueves]
- Deriva de "ESCRITA, SIN APLICAR": 175/176 es la octava vez (ESCO-147). [corrida: 2026-10-08-jueves]
- El hook deniega `COMPOSIO_REMOTE_BASH_TOOL` a los subagentes: para leer campos de cierre de Notion, pedirlos al orquestador en el contexto de despacho. [corrida: 2026-10-08-jueves]

## Corrida 2026-10-12-lunes
- Línea base: HEAD a852d3e · edge v273 (2026-10-10T15:25:46Z) = drift-state de da5f5a6 · migraciones hasta 178, sin nuevas · Vercel prod = HEAD · 2 PR abiertos (#324 draft, #325) · nada pendiente de despliegue. [corrida: 2026-10-12-lunes]
- El viernes se cerraron ESCO-146 y ESCO-149 a las 15:23Z con motivo «redeploy pending», 2 min ANTES del deploy v273 (15:25:46Z). Resultado correcto, pero viola merge != deploy. Al revisar cierres, comparar last_edited_time de la ficha con list_edge_functions.updated_at. La línea de despliegue quedó en el reporte del lunes, no en el motivo (reescribir el campo por API lo pisa entero). [corrida: 2026-10-12-lunes]
- Notion vía Composio: filtro {"property":"ID","unique_id":{"greater_than_or_equal_to":N}} funciona. Estado does_not_equal Done da el backlog abierto en una llamada pequeña. [corrida: 2026-10-12-lunes]
- PR #324 (draft, Codex+Santiago): 8 candidatos SQL SIN numerar en src/sql/security-candidates/ → no compite por número. Cuando salga de draft: candidatos a migraciones numeradas con barrido de ramas, y orden migración → deploy CLI. [corrida: 2026-10-12-lunes]
- Sonda de contenido #318: literales de toast (Reporte listo para compartir) dentro de InventoryList-*.js. [corrida: 2026-10-12-lunes]

## Corrida 2026-10-15-jueves
- Linea base: HEAD ca28ef1 · edge v274 (2026-10-12T15:41:28Z), hash 432e499b… = drift-state de d631168 · migraciones hasta 180, 0 aplicadas sin fusionar · Vercel prod = ca28ef1 · 1 PR abierto (#324 draft) · nada pendiente de despliegue. Barrido 181–185: 0 colisiones. [corrida: 2026-10-15-jueves]
- Orden 180 → deploy correcto: ledger 15:41:08Z, edge 15:41:28Z (20 s). [corrida: 2026-10-15-jueves]
- ESCO-154 y ESCO-138 cerrados Arreglado. ESCO-152 sigue In progress: mitad de codigo entregada pero sin ejercitar (clima_avisos 0 filas). Para cerrar: primera alerta real + mitad de mantenimiento (decision). [corrida: 2026-10-15-jueves]
- query_logs: `request.path` no existe en edge_logs; usar source='function_edge_logs' con positionCaseInsensitive(event_message,'clima/sync'). `gh pr list` falla (GraphQL 403); usar `gh api repos/.../pulls?state=open`. [corrida: 2026-10-15-jueves]

## Corrida 2026-10-19-lunes
- Linea base: HEAD 2947270 · edge v275 (2026-10-18T23:01:23Z) · migraciones hasta 181 (ledger 20261018225955), 0 aplicadas sin fichero · Vercel prod = 2947270 · PR abiertos: #324 (draft, Codex), #333 (182, espera fechas), #336, #337 (Bug Triage de hoy). Nada pendiente de despliegue. [corrida: 2026-10-19-lunes]
- Lag edge: #330 merge 10-17 20:26Z → v275 10-18 23:01Z = 26 h 35 min. La 181 se aplico 1 min 28 s antes del deploy, en sesion en vivo. [corrida: 2026-10-19-lunes]
- La 181 no tiene entrada en CLAUDE.md y su cabecera dice «ESCRITA, SIN APLICAR» (patron ESCO-147). Bajo el umbral de 7 dias: no se filo. Revisar el jueves 10-22; si sigue sin entrada el lunes 10-26, filar. [corrida: 2026-10-19-lunes]
- ESCO-143: database.ts ya no tiene clima_avisos (180) ni lotes.fecha_erradicacion (181). Comprobar con `grep -c '      <tabla>: {' src/types/database.ts`. [corrida: 2026-10-19-lunes]
- ESCO-152: patron de cortes jueves a sabado (10-01/02, 08/09/10, 16/17); el 10-09 no tiene fila de resumen. Consulta: `clima_resumen_diario` con `cobertura_hueco_max_min` y `extract(isodow from fecha)`. [corrida: 2026-10-19-lunes]
- Desde 10-03, `reconstruido` aparece en 8 de 12 dias completos (apoyo a ESCO-155). [corrida: 2026-10-19-lunes]

## Corrida 2026-10-22-jueves
- Linea base: HEAD `95f9076`. Edge v276 = redespliegue (ezbr `a8eda6f8…` = estado de deriva de `0e49aaa`). Migraciones hasta 183, 0 aplicadas sin archivo. PR abiertos #324 (borrador), #336, #337. Nada pendiente de deploy. Barrido 184–188: 0 colisiones, 184 libre. [corrida: 2026-10-22-jueves]
- Probar la 183 con md5(prosrc) = `6228f11a…`, no con ilike sobre pg_get_functiondef. [corrida: 2026-10-22-jueves]
- Una version edge nueva con el arbol sin cambio es benigna si su ezbr_sha256 es igual al del estado de deriva del mismo commit. [corrida: 2026-10-22-jueves]
- La 181 ya tiene entrada en CLAUDE.md: no filar el 10-26. Las cabeceras de 181/183 siguen 'ESCRITA, SIN APLICAR' (patron ESCO-147, CLAUDE.md correcto). [corrida: 2026-10-22-jueves]
- Línea base 2026-10-26: HEAD 6f43bae · edge v277 = 56ac927 · migraciones hasta 184 · PR abiertos #324 (borrador), #340, #341 · nada pendiente de deploy. ESCO-160 y ESCO-143 cerrados (Arreglado). [corrida: 2026-10-26-lunes]
- ESCO-159 cierra sólo cuando exista un reporte semanal posterior al 2026-10-23: select created_at, fecha_inicio from reportes_semanales order by created_at desc limit 1 (hoy el último es S42, 10-19). [corrida: 2026-10-26-lunes]
- 184 sin ejercitar: 0 fin_ingresos creados después de 2026-10-23 19:53Z. El jueves comprobar que las ventas nuevas de aguacate traen etiqueta. [corrida: 2026-10-26-lunes]
- database.ts se atrasa tras cada migración aditiva (faltan 180 y 181 desde 10-16). Si crece, filar aparte, no como ESCO-143. [corrida: 2026-10-26-lunes]
- Ráfaga del 10-23: 3 PR fusionados en 27 s. Próximo chequeo de cadencia mensual: 2026-11-02 (primer lunes). [corrida: 2026-10-26-lunes]
- Fusionados tras la corrida: #342 (guard de chat-id de Telegram, 27aecef), #340 (475d1d6), #341 (0a95d60). Abierto: #343 (ESCO-164). #342 solo toca un test (telegramWebhookSecretoGuard.test.ts): sin despliegue. [sesion en vivo 2026-10-26]

## Corrida 2026-11-02-lunes
- Navegación: el worktree es un clon superficial que arranca en el HEAD de la corrida anterior; una cadencia mensual da 0 en semanas anteriores en silencio. Correr `git fetch -q --shallow-since=<inicio de ventana − 7 días> origin main` antes de medir. [corrida: 2026-11-02-lunes]
- Navegación: para probar vigencia del edge en una ventana de varios PRs, ubicar el commit del drift-state de la versión viva (v288 = d88f6db) y `git diff --stat <sha> origin/main -- supabase/functions/make-server-1ccce916 src/supabase/functions/server`; sólo lo listado está sin desplegar. [corrida: 2026-11-02-lunes]
- Estado aceptado: un cambio de Esco fusionado y no desplegado NO es hallazgo mientras su PR `chore(esco): prepare … release` esté abierto o fusionado; el detector se pone rojo en ese hueco por diseño. [corrida: 2026-11-02-lunes]
- Baseline despliegue: HEAD 48a925c, frontend PROMOTED (verificado por contenido); edge v288 = d88f6db, un PR atrás (#391, release #392); migraciones hasta 188; ledger del CLAUDE.md sin 186 (filado ESCO-168, VIERNES). [corrida: 2026-11-02-lunes]
- Baseline cadencia mensual (10-05→11-02): 38,8 commits/semana, 29,5 aterrizajes/semana; fix 83,6% (72,7% sin el programa de fidelidad de Esco); lag edge ~21 h por workflow de release; frontend automático. [corrida: 2026-11-02-lunes]

## Corrida 2026-11-09-lunes
- Baseline: HEAD `16c7157`. Frontend = HEAD, proved by content (`Abrir Esco SQL (beta)` in `index-*.js`). make-server v297 (2026-11-08T18:07:21Z, ezbr `cffe7300…`) = #459/#460. esco-consultas v12 (20:52:30Z, ezbr `5b1ea753…`). Migrations up to 192, all with a file. Open PRs: #470 (1 day, clean), #324 (draft, 30 days). Nothing waits for a deploy. [corrida: 2026-11-09-lunes]
- Navigation: in Actions logs, lines prefixed `[36;1m` are the step's script text, not output; look for `##[warning]` lines without that prefix. [corrida: 2026-11-09-lunes]
- Navigation: Notion SQL on Mantenimiento uses `"userDefined:ID"`, `"Ultima actualizacion"`, `"Motivo cierre"`; rows mode with 15 rows exceeds the token limit, use SQL with substr. [corrida: 2026-11-09-lunes]
- Accepted state: the drift-state file can lag the live edge version by one run when a deploy comes after the 18:00Z scheduled run. Not drift. [corrida: 2026-11-09-lunes]
- Open note: ESCO-78 is Done with Resolucion NULL (September). [corrida: 2026-11-09-lunes]

## Corrida 2026-11-16-lunes
- sin_hallazgos. Baseline: HEAD ea8f16d · make-server v302 = 438d607 (no make-server diff after it) · esco-consultas v19 = af0bc63 · migrations up to 197; 196 live with no ledger row → ESCO-181. Open PRs: #478 (6 d), #471 (7 d, docs), #324 (draft, 37 d). Nothing waits for a deploy. [corrida: 2026-11-16-lunes]
- Accepted state: #484 changed only import paths in the shared accounting engines (`@/` → relative `.ts`) so they run under Deno; no accounting-rule change, no parity edit needed. [corrida: 2026-11-16-lunes]
- Week-over-week: migrations 192 → 197; make-server v297 → v302; esco-consultas v12 → v19; open PRs 2 → 3; 37 commits / 14 PRs in the window. [corrida: 2026-11-16-lunes]

## Corrida 2026-11-23-lunes
- sin_hallazgos. Baseline: HEAD 4a043ea · make-server v304, ezbr fc5a6f72… = drift-state of 80c50dc (= v303 bundle) · esco-consultas v21, ezbr a0885ae3… = drift-state of 80c50dc (= v20 bundle) · migrations up to 197 · Vercel prod = HEAD · open PRs #487 (ESCO-182, deploy after merge), #486 (ESCO-181). Nothing waits for a deploy. [corrida: 2026-11-23-lunes]
- Accepted state: root CLAUDE.md records make-server v303 / esco-consultas v20, live is v304 / v21 with identical ezbr hashes — benign redeploy, not drift, not a doc finding. [corrida: 2026-11-23-lunes]
- Both Esco SQL flags on (web since 2026-11-10, Telegram since 2026-11-17). P6 two-week campaign ends ~2026-12-01; check then for an acceptance or rollback commit. [corrida: 2026-11-23-lunes]
- Next monthly cadence signal: Monday 2026-12-07. [corrida: 2026-11-23-lunes]

## Corrida 2026-11-30-lunes

- Baseline: HEAD b744fab · make-server v306 ezbr `2209985b…` = drift-state 15fa4a3 · esco-consultas v23 ezbr `e717518a…` · migrations applied up to 203 (200, 201 on main, unapplied) · Vercel prod = HEAD · open PRs #494 (draft, ESCO-187), #324. 12 PRs merged in the window, all in production. [corrida: 2026-11-30-lunes]
- Navigation: per-route edge traffic is in `source='function_edge_logs'` (event_message `METHOD | status | url`); `edge_logs` request.path does not show `/functions/` paths. Use it to see whether the Telegram webhook receives calls. Telegram traffic is sparse (pesaje days, e.g. 11-17 and 11-28), so 0 calls over a weekend is normal. [corrida: 2026-11-30-lunes]
- Closed this run: ESCO-181, 184, 185, 190 (Arreglado). Follow-ups: ESCO-182 closes after one webhook 200 on v306; ESCO-186 and ESCO-188 close after migrations 200 and 201; ESCO-189 waits on whether GALLEGA #148 is on the paper planilla. P6 Esco SQL campaign ends ~2026-12-01: look for an acceptance/rollback commit next Monday (first Monday of December, also the cadence signal). [corrida: 2026-11-30-lunes]

## Corrida 2026-12-07-lunes
- Baseline: HEAD 42ee7d7 · make-server v307 (2026-12-02T18:38:38Z) ezbr ed06d428… = drift-state b7fc1e0 · esco-consultas v24 (2026-12-03T15:22:17Z) ezbr ae3bfa15… = drift-state b7fc1e0 · migrations applied up to 208; 205/206 live without file on main (ESCO-195, crosses 7 d on 12-07 17:35Z / 23:39Z) · Vercel prod = HEAD · open PRs #501 #502 #507 #508 + drafts #494 #504 #506 #324. Nothing waits for a deploy. [corrida: 2026-12-07-lunes]
- ESCO-182 closed: 21/21 webhook POST = 200 on 2026-12-06 14:27–14:31Z (v307). [corrida: 2026-12-07-lunes]
- Navigation: GitHub deployments API (repos/.../deployments?environment=Production + /statuses) proves the Vercel prod SHA without Composio. `esco_sql_turnos` does not exist. [corrida: 2026-12-07-lunes]
- 208 runs with only 4 apertura rows (12-02 17:54Z); check Thursday for the first traslado/muerte/faltante row. [corrida: 2026-12-07-lunes]
- Cadence Nov 2026: 37.6 commits/week (161), 34 merges, fix share 53.7% (29 fix/25 feat) vs Oct 83.6%, Sep 75.3%. Next monthly signal: Monday 2027-01-04. [corrida: 2026-12-07-lunes]
- P6 Esco SQL: no acceptance/rollback record by 12-07; filed as FDS decision. [corrida: 2026-12-07-lunes]

## Corrida 2026-12-14-lunes
- Baseline: HEAD 0719037 · make-server v313 (2026-12-11T14:40:31Z) ezbr 2a65cc1c… = drift-state d05e73b · esco-consultas v33 (2026-12-12T12:43:44Z) ezbr 93f28697… = drift-state d05e73b · migraciones hasta 216, todas con fichero · Vercel prod = HEAD · 0 PRs abiertos · nada espera deploy. Cerradas: ESCO-192, 195, 196, 197, 199, 200, 201. Filada ESCO-203 (v33 sin registro). [corrida: 2026-12-14-lunes]
- Navegación: desde #526 el JSON de drift-state trae desplegado (= updated_at); es el único registro automático de un deploy que nadie anota. Compararlo con CLAUDE.md cada lunes. [corrida: 2026-12-14-lunes]
- Navegación: hato_alertas no tiene columna motivo_descarte; leer datos->>'motivo_descarte', datos->>'descartada_por'. [corrida: 2026-12-14-lunes]
- Navegación: escociaos.vercel.app da 403 del proxy en esta rutina. Probar el SHA de prod con la API de deployments de GitHub + /statuses. [corrida: 2026-12-14-lunes]
- Estado aceptado: la ruta válida del changelog es siempre escociaos-po/reports/CHANGELOG.md, aunque una tarea nombre memory/. [corrida: 2026-12-14-lunes]

## Corrida 2026-12-21-lunes
- sin_hallazgos. Baseline: HEAD 08f145b · make-server v314 (2026-12-14T17:57:35Z) ezbr 01587e30… = drift-state beaf6ac · esco-consultas v34 (2026-12-15T13:58:38Z) ezbr 3fb5972e… = drift-state beaf6ac · migrations up to 217 (ledger 20261214172211), all with file · Vercel prod = HEAD · open PRs #528, #529, #530 (draft). Nothing waits for a deploy. [corrida: 2026-12-21-lunes]
- Navigation: esco-consultas depends on the hato engines (`src/utils/esco2/hato.ts` imports `../calculosHato.ts` and `../hatoConfigDesdeTabla.ts`; `leche.ts` imports `calculosHato`). A hato engine change needs an esco-consultas redeploy too, not only make-server. Check `git grep -l "calculosHato\|hatoConfigDesdeTabla" src/utils/esco2` before calling a new esco-consultas version an orphan. [corrida: 2026-12-21-lunes]
- Accepted state: make-server versions are not all recorded in CLAUDE.md (v304–v307, v314). Drift-state + run report is enough; only esco-consultas versions are tracked line by line (ESCO-203). [corrida: 2026-12-21-lunes]
- ESCO-194 evidence: ronda 36 (12-16..17, 42 obs) covered lotes 1–4 only; active lote 10. Santa Rosa last monitored 2026-04-25. Eradicated lotes 5/6/8/9 have `activo=false` + `fecha_erradicacion` — filter them before counting stale lotes. [corrida: 2026-12-21-lunes]
- Cadence (12-14 → 12-21): 7 commits, 1 product (#527), 0 fix; quiet week. #527 merge→deploy lag: Vercel 38 s, make-server 27 min, esco-consultas 20 h 28 min. Next monthly signal: Monday 2027-01-04. [corrida: 2026-12-21-lunes]

## Corrida 2026-12-28-lunes
- Baseline: HEAD 7340fd0 · make-server v316 (2026-12-25T19:02:51Z, ezbr d9fb4eea…) · esco-consultas v35 (2026-12-22T17:08:12Z, ezbr 588b01bb…) · migrations up to 223 (20261225192604), all with file and ledger entry · Vercel prod = HEAD · 0 open PRs. sin_hallazgos. [corrida: 2026-12-28-lunes]
- Navigation: in scripts/deploy-drift-state/*.json, `commit` is the last watched commit on main at check time, NOT the deployed commit. Prove a deploy with `desplegado` + `hash`. [corrida: 2026-12-28-lunes]
- Pending live proof: first Telegram parto of a novilla on v316 (ESCO-204), a parto with no servicio (ESCO-205), first real aplicación delete (ESCO-210), first reporte-semanal-tick on 2026-12-29 15:00Z. [corrida: 2026-12-28-lunes]
- Cadence (12-21 → 12-28): 26 commits, 17 PRs, 6 migrations, 5 fix / 4 feat. Merge→deploy: Vercel ~30-75 s, make-server 66 min and 3 h 51 min, esco-consultas 30 s. Next monthly signal: Monday 2027-01-04. [corrida: 2026-12-28-lunes]
