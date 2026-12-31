# Memoria — Usage Analytics

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida.

## Estados aceptados
- Pesajes de leche: junio 2026 tiene un hueco documentado y aceptado sobre CUANTAS
  vacas por sesion. Distinto del hallazgo abierto de que no hay NINGUNA sesion desde
  el 24-jun. [corrida: 2026-08-03-lunes]
- Filas creadas por el bot de Telegram llevan `created_by = NULL` (service role) —
  "Sin usuario" es el bot, no un bug de atribucion.
- Las correcciones pre-aprobacion del chequeo (ventana B0) NO dejan rastro en la DB:
  el commit borra e inserta fresco. La tasa de correccion NO es medible por SQL.
  No volver a buscarla. [corrida: 2026-08-03-lunes]
- Cadencia de chequeos del hato: ~65-71 dias (2026: 02-25 → 04-29 → 07-09). Proximo
  esperado ~2026-09-08 ± 1 semana. **Antes de esa fecha, cero chequeos nuevos NO es
  senal de abandono.** [corrida: 2026-08-03-lunes]
- **El escalamiento de alertas a 48h NO es un defecto todavia.** Los envios fueron el
  2026-08-01 05:45 y el umbral se cumple exactamente en el tick del 2026-08-03 05:45;
  la logica de `decidirAccionEscalamiento` (hatoAlertas.ts:447-460) es correcta.
  Confirmar el resultado del tick siguiente antes de tratarlo como bug.
  [corrida: 2026-08-03-lunes]
- **`hato_correcciones` (mig 084) con 0 filas NO es un defecto.** Los 5 triggers estan instalados y habilitados y `fn_hato_registrar_correccion` arranca con `IF auth.uid() IS NULL THEN RETURN`; las unicas escrituras desde su instalacion fueron migraciones (service role). Cero es el comportamiento contratado. Consecuencia a recordar: **un "0 correcciones" ahi NO es evidencia de que no hubo ninguna.** [corrida: 2026-08-10-lunes]
- Cadencia de chequeos: ultimo 2026-07-09, sin chequeos nuevos, que es lo ESPERADO (cadencia 65-71 dias, proximo ~2026-09-08). No reportar como abandono antes de esa fecha. [corrida: 2026-08-10-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| usage-analytics/monitoreo/colapso-y-vista-ciega | El monitoreo colapso y la priorizacion quedo ciega | Refutada por tres errores: (a) jun+jul son UNA ronda partida por calendario — agrupar por `ronda_id`, NUNCA por `fecha_monitoreo`; (b) el baseline 2025 es importacion masiva, no captura viva; (c) jun-ago son los 3 meses MAS BAJOS de 2025. Y la vista NO esta ciega. Sobrevivio una version menor: la cobertura cayo y los sublotes no visitados desaparecen sin indicador de "no revisado". | 2026-07-31-dryrun-lunes |
| usage-analytics/hato/martha-sin-cuenta-telegram | "El rol de campo del hato no tiene cuenta en el bot, asi que `/pesaje` y `/produccion` son inalcanzables para quien esta en el ordeño" | **REFUTADO en cuatro frentes.** (a) `/produccion` NO EXISTE: se retiro a proposito (bot.ts:21-25, SOW 3, decision 5 del dueño — la quincena pasa por `fin_ingreso_id NOT NULL` y el bot escribe con service_role). (b) "0 mensajes entrantes" es una TAUTOLOGIA: el unico INSERT a `telegram_mensajes` esta en `telegram/enviar.ts:73-76` con `direccion:'saliente'` hardcodeado — el bot nunca registra entrantes. (c) Existe ruta WEB desplegada y alcanzable: `/hato-lechero/produccion` bajo ModuleGuard hato_lechero, con foto y captura a mano; el bucket y la edge function estan en produccion desde 2026-08-06. (d) El dueño diseño Telegram FUERA del ordeño: `src/components/hato/CLAUDE.md:163` dice que la vista web "es el unico punto de entrada" y D-4 registra que **no hay internet en la finca**. Ademas la persona señalada nunca ha capturado NADA en ningun modulo — el operador real del hato es Santiago, por web. **Aprovisionarla resolveria un problema que nadie tiene.** | 2026-08-10-lunes |
| usage-analytics/hato/7-ciclos-pesaje-perdidos | "El pesaje semanal lleva 7 ciclos consecutivos sin producir filas; ~480 observaciones irrecuperables" | **REFUTADO como esta formulado**; el hueco de datos es real pero la cadencia, la magnitud y la irrecuperabilidad son falsas. (a) NINGUNA fila fue capturada en vivo jamas: las 376 llevan `fuente='importacion_leche_2026'`, cargadas de una sola vez el 2026-07-24 desde planilla de papel. No hay "sistema que se detuvo". (b) La superficie de captura NO EXISTIA durante la mayoria del hueco: `PesajeSemanalGrid` nacio el 2026-07-22 y la ruta foto/manual el 07-28/08-06. Miercoles perdidos CON superficie viva: **3, no 6/7**. (c) "Irrecuperable" es falso: la migracion `083b` recupero junio desde una foto de la planilla, transcripcion verificada dos veces. (d) ~480 esta inflado ~2,7x: el roster de ordeño es **35 vacas activas, no 68**. (e) El ciclo de entrada real es **una planilla MENSUAL por foto**, no 7 entradas semanales -> julio = 1 planilla pendiente. Severidad honesta: **P3**. | 2026-08-10-lunes |

## Navegacion
- `usuarios.last_login` es NULL en las 7 filas — inutil como senal de adopcion; usar
  `created_by` + `created_at` de las tablas de dominio. Hay dos cuentas 'Consuelito'.
- El campo `monitor` de `monitoreos` es senal de DOTACION: 'Clara, Daniela' hasta abril
  2026, 'Clara' sola desde mayo — explica la caida de cobertura mejor que cualquier
  hipotesis de software.
- **La migracion 074 FUNCIONA**: filas del 2026-07-28/29/31 tienen `registrado_por`
  NULL, y las del 2026-08-01 tienen 18/18 atribuidas. **Al leer atribucion, cortar
  siempre por `created_at >= 2026-07-31`**; antes de esa fecha el NULL es esperado y
  no es el bot. [corrida: 2026-08-03-lunes]
- **El rezago de captura de `fin_gastos` NO es senal util sin excluir marzo 2026**:
  ese mes tiene 4.046 filas de importacion historica con rezago mediano de 618 dias
  que domina cualquier promedio. Medianas reales: abr 14, may 12, jun 9, jul 16 dias.
  No volver a reportar "el rezago esta creciendo" sin filtrar marzo.
  [corrida: 2026-08-03-lunes]
- **`hato_toros` NO es tabla muerta**: 62 filas y 232 de 412 servicios (56%) con
  toro_id. Lo vacio es `hato_animales.padre_toro_id` (171/171 NULL), que es el padre
  de la vaca — campo distinto y menos urgente. No confundirlos.
  [corrida: 2026-08-03-lunes]
- **Censo de tablas vacias (count(*) explicito)**. CERO REAL: focos, focos_productos,
  cosechas, preselecciones, despachos, gan_pesos_historico, tareas_lotes, esco_memorias,
  logs_auditoria, hato_protocolos, hato_tratamientos, hato_tratamiento_pasos,
  hato_pajillas, hato_pajillas_uso. **NO estan vacias**: plagas_enfermedades_catalogo=32,
  fin_negocios=7, fin_regiones=7, clientes=4. Clasificacion: `hato_pajillas` tiene ruta
  UI viva = lanzada y nunca estrenada; `hato_protocolos`/`tratamientos` NO tienen ruta =
  nunca lanzadas. [corrida: 2026-08-03-lunes]
- **Antes de leer un pico del hato como adopcion, revisar `datos->>'origen_migracion'` y si todas las filas comparten el microsegundo de `created_at`.** El pico del 2026-08-06 (+21 eventos, +12 pesajes, +8 animales) era la migracion `083`, no uso. `fuente='web'`/`created_by=Santiago` los pone el script, no un navegador. [corrida: 2026-08-10-lunes]
- **La adopcion de la captura por foto se mide en `storage.objects` por bucket, no en las tablas de dominio**: chequeos-fotos 0 · hato-pesajes-fotos 0 · hato-liquidaciones-fotos 4. Ambas rutas de campo estan desplegadas — verificado por contenido en el bundle vivo (`ProduccionView-*.js` contiene `pesaje/commit`, `ChequeosList-*.js` contiene `chequeo/foto`). No re-diagnosticar como problema de despliegue. [corrida: 2026-08-10-lunes]
- **Al medir adopcion del bot, mirar `telegram_usuarios` ANTES que `telegram_mensajes`**: esta ultima arranca el 2026-08-01 y es el log del despachador de alertas, no la historia del bot, y solo registra salientes. [corrida: 2026-08-10-lunes]
- **Señal que SI vale la pena vigilar y que nadie vigilaba: `hato_produccion_quincenal`.** Es la unica serie del hato atada a dinero (`fin_ingreso_id NOT NULL`, $11M-$27M por quincena) y va ~1 ciclo atrasada. Es un indicador mas fuerte que el pesaje por vaca. Medirla cada lunes. [corrida: 2026-08-10-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Pulso semanal | registros_trabajo 62/sem (avg4w 56,3) · fin_gastos 25/sem (avg4w 27,0) · monitoreos 21 (Ronda 29 ABIERTA) · chat Esco 18 msgs/28d, 1 usuario · **telegram_mensajes 48 (TODAS salientes, 0 entrantes historicos)** · hato captura viva = 0 · clima sano | 2026-08-03-lunes |
| Monitoreo por ronda | R24=129 combos/18 sublotes/6 lotes · R26=103/19/7 · R27=55/12/4 · R28=44/12/4 · R29=21/6/2 (EN CURSO, **no comparable hasta que cierre**). R24 bajo de 134 a 129 por las migraciones 075/076, no por cambio de uso | 2026-08-03-lunes |
| Hato alertas y completitud | 46 enviada / 14 descartada / 1 respondida / 1 expirada / **0 pendiente** · destinatario = Santiago (chat id en `telegram_usuarios`) en los 5 tipos · **tasa de respuesta 1/47 = 2%** · 0 escaladas · activas 80: 80 sin raza, 19 sin fecha_nacimiento, 28 sin madre, 8 provisionales, **0 fichas completas** (sin cambio en 3 dias) | 2026-08-03-lunes |
| Quien escribe (28d) | David Garcia 45 · Consuelito 94 · Efrain 22 · Santiago 22 · **Martha Vega 0** · sin usuario 206 (previas al trigger 074) | 2026-08-03-lunes |
| Pulso semanal | registros_trabajo 61/sem (avg4w 56,0) · fin_gastos 38/sem (avg4w 28,8, **rezago mediano 14 -> 6 dias, el mejor en 6 semanas**) · monitoreos 24 (Ronda 29 ABIERTA) · movimientos_inventario 18 (12 = ajustes del arreglo de stock, 6 = entradas) · chat Esco 0 esta semana (rango historico 4-12/sem = RUIDO, no cliff) · telegram_mensajes 96 acumuladas, todas salientes · **captura viva del hato = 0 por 4a corrida** · clima sano (7/7 dias) | 2026-08-10-lunes |
| Quien escribe (7d) | David Garcia 87 (61 registros_trabajo + 24 monitoreos + 2 tareas) · Consuelito 38 (fin_gastos) · Santiago 22 (21 = migracion 083, 1 fin_ingreso real) · el rol de campo del hato 0 — **4a corrida en cero** · Efrain 0 · Maria Paula 0. Escriben **3 de 7 cuentas** en una semana tipica | 2026-08-10-lunes |
| Hato alertas y completitud | 62 descartada / 2 enviada / 0 pendiente · 45 escaladas · **tasa de respuesta 1/64 = 1,6%** (era 1/47) · destinatario = Santiago en los 5 tipos, que es la **decision D-14 del dueño** (mig 091, "las alertas van a Santiago mientras prueba") y NO debe revertirse · auto-descarte funciona (42 el 08-06 al salir 21 vacas) · activas **68**: 68 sin raza, 26 sin fecha_nacimiento, 35 sin madre, **0 provisionales** (eran 8), **0 fichas completas** | 2026-08-10-lunes |
| Pesajes de leche | mar 4 sesiones/80 filas · abr 4/80 · may 4/94 · jun 4/122 · **jul 0 · ago 0**. Ultimo dato 2026-06-24. **Las 376 filas son importacion, ninguna captura viva.** Miercoles perdidos con superficie viva: 3 | 2026-08-10-lunes |
| Monitoreo por ronda | R24=153 obs/18 sublotes · R26=137/19 · R27=55/12 · R28=44/12 · R29=45/12 (**ABIERTA**, monitor Clara). El nivel 12 sublotes/4 lotes es el NUEVO normal desde la salida de Daniela, no una caida en curso | 2026-08-10-lunes |


## Corrida 2026-08-24-lunes
- **SE ROMPIO LA RACHA DE CERO**: el rol de campo del hato paso de 0 (4 corridas seguidas) a 174 filas en 28
  dias. 169 pesajes con fuente='foto' en 6 sesiones, insertadas el 2026-08-11 y 08-12. Las 549 filas de
  hato_pesajes_leche ya NO son todas importacion: 376 importacion + 173 foto.
- hato_correcciones tiene sus primeras 10 filas (7 update a hato_animales, 2 delete y 1 update a hato_eventos),
  2 personas. La tabla ya NO esta vacia: a partir de ahora SI sirve como senal de revision humana.
- **REGLA NUEVA AL MEDIR ADOPCION POR FOTO: cotejar SIEMPRE objetos del bucket contra filas producidas.** Un
  objeto sin filas es un intento FALLIDO, no un exito. El 2026-08-19 entro a hato-pesajes-fotos un objeto de
  3.324.012 bytes byte-identico en tamano al que 57 s despues entro a hato-liquidaciones-fotos; el pesaje no
  produjo ninguna fila, la liquidacion si.
- chequeos-fotos sigue en 0 objetos y los 33 hato_chequeos se escribieron TODOS el 2026-07-23 (backfill).
  Ningun chequeo se ha capturado nunca en vivo. Proximo esperado ~2026-09-08 (cadencia 65-71 dias).
- Completitud del hato movida por primera vez: activas 68->65, sin raza 68->62, sin fecha_nacimiento 26->20,
  sin madre 35->32, fichas completas 0->1.
- **CORRECCION AL CLAUDE.md RAIZ: movimientos_diarios SI tiene created_by y esta poblada en 157/157 filas**,
  desde 2026-01-06. El contrato dice que 'aplicaciones y movimientos_diarios* no tienen columna de capturador';
  es falso para movimientos_diarios (si es cierto para aplicaciones y para movimientos_diarios_productos).
- **fin_gastos: la caida a 1 fila en la semana no es abandono, es RUIDO.** La captura es por lotes y el rezago
  mediano en agosto es 0 dias — el mejor de 2026 (abr 14, may 12, jun 9, jul 16). No reportar como abandono.
- **Monitoreo: 16 dias sin observaciones NO es abandono.** Cadencia de apertura de ronda R26 04-25, R27 05-20,
  R28 06-24, R29 07-29 -> proxima ~2026-09-01. R29 sigue abierta con 45 obs / 12 sublotes.
- Esco chat: 85 conversaciones / 350 mensajes, 0 vacias, 44 de un solo turno. Semana del 08-10: pico de 60
  mensajes y SEGUNDO usuario de la historia. esco_memorias 0 -> 1: la memoria de largo plazo se estreno.
- telegram_usuarios = 4 (2 gerencia, 2 campo), 2 altas nuevas el 08-11 y 08-12.
- SUPERFICIE NUEVA a vigilar cada lunes — acciones_recomendadas: nace 2026-08-17, 9 corridas, 63 acciones,
  acciones_silencios = 2 (descartes humanos reales de Gerencia).

## Archivo
(vacio)

---

## Corrida 2026-08-31-lunes

**Pulso semanal 2026-08-25 → 08-31** (vs semana previa / prom 4 sem)

| Tabla | Esta sem | Previa | Prom 4s |
|---|---|---|---|
| `registros_trabajo` | 67 | 87 | 67,3 |
| `monitoreos` | **44** | 0 | 17,0 |
| `hato_pesajes_leche` | **52** | 0 | 59,3 |
| `movimientos_inventario` | 8 | 0 | 6,5 |
| `chat_messages` (Esco) | 22 | 0 | 20,5 |
| **`rondas_inventario`** | **1 (primera)** | 0 | — |
| `fin_gastos` | 2 | 1 | 12,8 |
| `hato_chequeos` | 0 | 0 | 0 (esperado, proximo ~09-08) |

**Quien escribe (7d):** David Garcia 119 · Martha Vega 52 · Consuelito 2 · Santiago 0 · bot 1.
**Escriben 4 de 10 cuentas.** `usuarios` 7 → **10** (Fernando Jimenez 08-12 Administrador · Uriel Parada 08-28
**primer Verificador de la historia** · «Grok Bot» 08-30 **rol Gerencia**).

| Metrica | Valor |
|---|---|
| Ronda de inventario (NUEVA serie) | Nacio 2026-08-28. **1 ronda, ciclo completo cerrado en 13,5 h**, alcance 195 · 2 transcritos (1 confirmado, 1 `sin_confirmar` con `intentos_preview=4`) · 1 excepcion · 1 reporte · 2 avisos · **actor unico: la cuenta Telegram de Gerencia en los 6 campos de actor** |
| Hato: pesaje y fotos | 601 filas (376 importacion + **225 foto**) · bucket `hato-pesajes-fotos` **8 objetos, solo 3 produjeron filas** · rezago de captura 10 d (planilla 08-19) y 3 d (08-26) |
| Hato: motor de alertas | **7 corridas de `hato_alertas_tick_runs`, todas `ok`, todas `generadas=0`** · cobertura: 179 evaluados, 114 no_activa, **45 `sin_ciclo_reproductivo`, 20 `bajo_umbral`**; **29 `sin_chequeo`** en `rechequeo_due`; `tratamiento_paso` en 0 (protocolos vacios) · 176/179 sin raza |
| Hato: completitud | activas **65**, sin raza 62, sin fecha_nacimiento 20, sin madre 32, fichas completas 1. **Cero movimiento en 7 dias** |
| Motor de acciones | 16 corridas (eran 9), 14 `parcial` / 2 `ok` · 85 acciones, 77 vigentes · **`acciones_silencios` 2 → 8** |
| Esco chat | 88 conversaciones / 372 mensajes · semana: 3 conv / 22 msgs, **1 usuario** · `esco_memorias` sigue en 1 |

**Estados aceptados nuevos**
- **La trampa de fecha UTC esta cerrada y verificada, INCLUIDO el camino del bot.** 0 filas nuevas con
  `fecha > (created_at at time zone 'America/Bogota')::date` en 9 tablas. Las 19 historicas de `fin_gastos` son todas
  de navegador, **la ultima del 2026-08-03**, previas al arreglo. **Ninguna del bot.** *No volver a buscarla salvo que
  aparezca una fila nueva.* [corrida: 2026-08-31-lunes]
- **`acciones_corridas` en `estado='parcial'` NO es un fallo**: significa que las guardas de validacion rechazaron
  parte de las 9 acciones propuestas, que es el comportamiento contratado. Lo unico vigilable es que **las mismas dos
  rechazadas se repiten a diario** (`hato.lista_hato` con hecho `sin_dato`, `agu.cobertura_ronda` parcial sin ancla).
  P3, no filado. [corrida: 2026-08-31-lunes]
- **La cadencia de ronda de monitoreo se cumplio**: R30 abrio 2026-08-26 (prediccion previa: ~2026-09-01). 12 sublotes
  / 4 lotes / ~44 obs sigue siendo el normal post-salida de Daniela.
- **#25 sigue cerrado y no se refila**: `chequeos-fotos` 0 objetos. Estreno decidido para el chequeo de septiembre.

**Navegacion nueva**
- **Al medir la ronda de inventario, el actor NUNCA esta en `*_por_usuario`** — esos 4 campos estan todos en NULL
  porque el bot escribe con service role. La atribucion vive en los campos **`*_por_telegram`**, que apuntan a
  `telegram_usuarios.id` (NO a `usuarios.id`). **Contar actores distintos ahi es la unica forma de distinguir ensayo
  de adopcion.** [corrida: 2026-08-31-lunes]
- **`hato_alertas_tick_runs.cobertura` (mig 116) es ahora LA fuente para «por que el motor no genera»** — reparte los
  179 animales por razon de omision y por regla. **Leerla antes de cualquier hipotesis sobre umbrales o despacho.**
  Corrige el diagnostico del 2026-08-10, que trataba el problema como de DESPACHO: el cuello es que el motor **no
  tiene a quien evaluar**. [corrida: 2026-08-31-lunes]
- Columnas que costaron round-trips: `registros_trabajo.fecha_trabajo` (no `fecha`), `monitoreos.fecha_monitoreo`,
  `rondas_monitoreo` tiene `nombre`/`fecha_inicio`, `hato_correcciones` usa `tabla`/`corregido_en`/`corregido_por`,
  `acciones_corridas` usa `generado_at`, `telegram_usuarios` usa `nombre_display`/`rol_bot`,
  `movimientos_inventario.tipo_movimiento` es ENUM y necesita `::text` para `string_agg`.
- **NO se filo por el cupo de 12**: pesaje por foto, 5 de 8 subidas historicas sin producir filas y 4 intentos en 6 h
  esta semana (P2, confianza **Media** — desde SQL no se distingue una cancelacion deliberada de un fallo). **Para que
  suba de Media hace falta instrumentar el desenlace de `/hato/pesaje/foto`, como la 116 hizo con el tick.**

## Corrida 2026-09-07-lunes
- **Pulso 09-01→09-07**: `registros_trabajo` **83** (prev 34, prom4s 59,5) · `telegram_mensajes` **115** (prev 2 — **108 son la rafaga del hato de hoy**) · `movimientos_diarios` 12 · `acciones_recomendadas` 18 · `hato_pesajes_leche` **0** · `monitoreos` **0** · `chat_messages` 0 · `rondas_inventario` **0** · `informes_visita` 1 (serie nueva).
- **Quien escribe (7d)**: David Garcia 96 · Consuelito 2 · Martha Vega 1 · bot 1. **3 de 10 cuentas.** Fernando Jimenez: 0 escrituras pero **2 alertas respondidas** — es consumidor, no capturador.
- **NO FILAR, es cadencia y no abandono**: `monitoreos` en 0 (R30 cerro el 08-28; las rondas abren cada ~33-35 dias, proxima ~2026-09-23/30). `hato_chequeos` en 0 (**la ventana de septiembre arranca el 09-08**; a partir del 09-15 SI es senal).
- **`hato_produccion_quincenal` se puso AL DIA** (ago-Q2 capturada el 09-01). Ya no es senal de alarma.
- **Completitud del hato CONGELADA 14 dias**: 65 activas · 62 sin raza · 20 sin fecha nacimiento · 32 sin madre · **1 ficha completa**. Identico al 08-31.
- **Captura por foto del hato: 9 objetos, solo 3 produjeron filas.** Dos pares BYTE-IDENTICOS = reintento del mismo archivo. **Cotejar siempre objetos de Storage contra filas producidas antes de leer una subida como adopcion** — la foto se sube ANTES del OCR por contrato, asi que un objeto sin filas es un intento fallido o abandonado, no un exito.
- **`hato_alertas_tick_runs.cobertura` tiene `bajo_umbral` como PREAVISO DE RAFAGA**: un tipo con N animales en `bajo_umbral` estables durante dias son N alertas que saldran todas el mismo dia. Mirar ese numero, no solo `generadas`.
- **Al medir adopcion de la ronda, cruzar `telegram_alertas_suscripciones` contra `telegram_usuarios.telegram_id IS NOT NULL`.** Un suscriptor sin vincular cuenta como destinatario en la configuracion y como cero en la entrega, y `rondas_avisos` marca el aviso como enviado igual.
- **UPDATE #67**: Uriel Parada nunca se vinculo; su codigo expiro el 2026-09-04 17:33. **UPDATE #73**: el recordatorio salio el 09-01 y la clave quedo consumida; 6 dias despues no hay ronda de septiembre.
- **`informes-visita`: 52 objetos de Storage contra 25 filas.** Los ~27 huerfanos son el save fallido del 09-03 que la 136 no limpio. **No contarlo como adopcion.**

## Corrida 2026-09-14-lunes

### Lo que despegó
- **Primer chequeo capturado EN VIVO de la historia** (2026-09-08; los otros 33 comparten
  `created_at` del backfill de julio). **A partir de ahora `hato_chequeos` SÍ es señal de
  captura viva — pero medir siempre la COBERTURA, no solo si existe la fila.**
- **`hato_tratamientos` se estrenó**: 0 → 30 filas en cuatro días tras la migración 140.
  **Dejar de clasificarlas como tablas nunca lanzadas.** 24 de 30 sin paso de seguimiento,
  con tasa idéntica en los dos canales (14/18 telegram, 10/12 web) — **eso descarta defecto
  de una superficie: el campo es opcional y se está declinando.**
- **El motor de alertas del hato cerró su primer lazo completo**: el tick del 09-07 generó
  36 `rechequeo_due` y **35 de 36 fueron accionadas en una semana** (19 confirmada,
  17 descartada), contra una tasa histórica de 1 de 64. **Corrige la lectura del 08-10 y
  08-31** de que el problema era el despacho: era el umbral acumulándose.
  **OJO: el motor lleva caído desde el 09-12 — filado P1 esta corrida.**
- **5 de 10 cuentas escribieron, récord de la serie** (4 el 08-31, 3 el 09-07). Fernando
  pasa de consumidor a capturador por primera vez.

### Pulso 2026-09-08 → 09-14 (prev / prom 4 sem)
telegram_mensajes 125 (115 / 30,3) · registros_trabajo 73 (83 / 66,3) · fin_gastos 55
(2 / 3,5) · hato_eventos 18 (0 / 2,8) · acciones_recomendadas 13 (18 / 25,8) · chat_messages
7 (0 / 19,5) · hato_correcciones 5 · movimientos_diarios 3 (12 / 8,0) · hato_chequeos 1
(**primero en vivo**) · monitoreos 0 · hato_pesajes_leche 0 · movimientos_inventario 0 ·
rondas_inventario 0 · informes_visita 0 · aplicaciones 0 · fin_ingresos 0.
**Quién escribe (7d)**: David García 78 · Consuelito 55 · Martha Vega 17 · Santiago 3 ·
Fernando Jimenez 3.

### Cadencia que NO es abandono — no filar
`monitoreos` 0 por 2ª semana (R30 cerró el 08-28, las rondas abren cada ~33-35 días).
`fin_gastos` 55 tras dos semanas de 1-2: la captura es **por lotes**, no un repunte.

### Navegación
- **`rondas_avisos` solo ha emitido DOS claves en toda su vida**: `mes_omitido:<AAAA-MM>` y
  `reporte_cierre:<ronda_id>`. **`ronda_recordatorio` NUNCA ha dejado fila**, pese a existir
  en el catálogo con 2 suscriptores. **Corrige la nota del 09-03** que decía que el
  recordatorio salió el 09-01 — no hay fila que lo respalde.
- **El `mes_omitido` se emite aunque haya una ronda abierta sin cerrar**: la de agosto abrió
  el 08-28 23:14Z, el aviso salió el 08-29 12:00Z y la ronda cerró 46 min después. **Antes
  de leer un `mes_omitido` como «nadie hizo la ronda», cotejar contra `abierta_en`.**
- `list_edge_functions.updated_at` viene en **milisegundos epoch**.

### Líneas base para el próximo lunes
`hato` completitud: activas 65 · sin raza 62 · sin fecha_nacimiento 20 · fichas completas 1
— **CONGELADA 21 días**, es el #56, no refilar. `hato_alertas` por estado: 80 descartada /
23 confirmada / 13 enviada / 1 respondida / 1 escalada / 1 expirada. Chequeos: 34, cobertura
histórica 39-56, **09-08 = 19**. Pesajes: 601, última fecha 2026-08-26. Tratamientos: 30 /
6 pasos. Storage: chequeos-fotos 6 (era 0) · hato-pesajes-fotos 9 · informes-visita 52 ·
reportes-semanales 53. Ronda de inventario: **1 en toda su historia**, 0 en septiembre.
`telegram_usuarios`: 5, y **Uriel Parada sigue SIN vincular**.

## Corrida 2026-09-21-lunes

### Pulso 2026-09-15 → 09-21 (sem / prev / prom4s)
`registros_trabajo` 49 (73 / 69,8) · **`hato_pesajes_leche` 45 (0 / 13,0)** · `hato_chequeo_vacas` 34 (0 / 0,0, recaptura) · **`novedades_uso` 23 (serie NUEVA, nace 09-17)** · `telegram_mensajes` 21 (125 / 61,3) · `chat_messages` 12 (9 / 7,8) · `hato_eventos` 9 (18 / 4,8) · `movimientos_diarios` 7 (3 / 6,3) · **`hato_capturas_foto` 5 (serie NUEVA, 2 de 5 en `ocr_fallo`)** · `informes_visita` 4 (0 / 0,3) · `hato_alertas` 4 (16 / 13,8) · `hato_correcciones` 3 · `hato_pajillas_uso` 2 · `fin_ingresos` 1 · `hato_tratamientos` 1 (26 / 6,5) · `hato_produccion_quincenal` 1 · **ceros**: `fin_gastos` (55 prev), `monitoreos`, `movimientos_inventario`, `rondas_inventario`, `hato_chequeos`, `tareas`, `aplicaciones`, `gan_movimientos`, `reportes_semanales`, `rondas_monitoreo`.

**El número que más se movió**: `hato_pesajes_leche` 0 → 45. La captura vuelve a existir tras dos semanas en cero, pero **por Telegram y con 10 y 17 días de rezago**, y el miércoles 2026-09-16 sigue sin capturar.

**Quién escribe (7d)**: David García 56 (registros_trabajo 49 · movimientos_diarios 7) · Fernando Jiménez 46 (pesajes 45) · Santiago Forero 21 · **Grok Bot 9 (cuenta de pruebas)** · Martha Vega 6. **5 de 10 cuentas — iguala el récord; 4 humanas si se descuenta la de pruebas.** Cero escrituras: Consuelito, Efraín, María Paula, Santiago Admin, Uriel.

### Estados aceptados (nuevos)
- **`fin_gastos` en 0 después de una semana de 55 es cadencia por lotes. No filar.** Confirmado por tercera vez (09-07, 09-14, 09-21).
- **`monitoreos` en 0 por tercera semana NO es abandono.** R30 abrió el 08-26 y **cerró el 2026-09-18** con 44 obs / 12 sublotes, nivel normal post-salida de Daniela. Las rondas abren cada ~33-35 días: la próxima cae ~2026-09-23/09-30. **A partir del 2026-10-05, un cero SÍ es señal.** (Infra filó esto como P2 esta corrida midiendo sólo `max(fecha_inicio)`; el orquestador lo mató en consolidación con esta evidencia.)
- **`hato_chequeos` en 0 es lo esperado hasta ~2026-11-12.** Cadencia 65-71 días, último el 2026-09-08.
- **Las 4 alertas del hato en `pendiente` (09-15 y 09-16) no se filaron**: n=4 sobre 5 escritores es ruido, y el tick corre `ok` a diario. **Si el 2026-09-28 siguen pendientes, entonces sí.**
- **ESCO-107/109 siguen ACEPTADAS y la captura RESUMIÓ** — no se re-filaron. Lo que sí se filó es distinto: el fallo específico de la ruta WEB (ESCO-123).

### Navegación (nueva)
- **`hato_capturas_foto` NO tiene `ronda_id` ni `chequeo_id`.** Columnas útiles: **`creado_en`** (no `created_at`), `tipo` (`pesaje|chequeo`), `origen` (`web|telegram`), `desenlace`, `storage_ok`, `storage_rutas`, `celdas_leidas_ocr`, `celdas_confirmadas`, `filas_escritas`, `detalle`, `created_by`. **`detalle` trae el mensaje de error literal que vio el usuario — leerlo SIEMPRE antes de teorizar sobre un `ocr_fallo`.** ~~`fecha` está NULL en las 5 filas: la instrumentación no guarda para qué fecha escribió.~~ **CORREGIDO 2026-09-21 contra producción — esta frase era falsa.**
- **`novedades_uso` usa `ocurrido_at`, no `created_at`**; columnas `tipo` (`expansion|navegacion`), `fuente_novedad` (tabla de origen, NULL en expansiones), `usuario_id`.
- **`hato_chequeo_vacas` no tiene `ultima_cria` ni `issues`. `registros_trabajo` no tiene `created_by`** — la atribución vive en **`registrado_por`** (migración 074). Las dos costaron round-trips.
- **Un pico de `hato_chequeo_vacas` sin fila nueva en `hato_chequeos` es una RECAPTURA**: `fn_hato_commit_chequeo` borra e inserta las vacas del mismo encabezado. Esta semana: 34 filas nuevas, 0 encabezados. **Antes de leerlo como adopción, mirar `hato_chequeos.created_at`.**
- **`Grok Bot` es una cuenta de `usuarios` con rol Gerencia y los 4 módulos, alta 2026-08-30. Escribe filas indistinguibles de uso humano** (8 de 23 `novedades_uso` y 1 de 5 `hato_capturas_foto` esta semana). **Descontarla de cualquier conteo de adopción** hasta que se decida lo contrario (ESCO-122).

### Baselines
Hato completitud: **activas 66** (era 65) · sin raza 63 · sin fecha_nacimiento 20 · sin madre 31 · provisionales 0 · fichas completas 1. **Sigue siendo el #56, NO refilar.**
`hato_alertas` por estado: 83 descartada / 24 confirmada / 10 escalada / 4 pendiente / 2 expirada (123 total). `hato_alertas_tick_runs` corre a diario `ok`, 179 evaluados; generadas 09-15=2, 09-16=2, **cero del 09-17 al 09-21**. El tick NO está caído.
Chequeos: 9 filas; el del 2026-09-08 pasa de 19 a **34** vacas tras la recaptura del 09-15. **34 de 66 activas = 52%**, contra 39-45 en los ocho históricos (ESCO-124).
Pesajes: 646 filas, última fecha 2026-09-09, `fuente='telegram'` por primera vez. **Cobertura por sesión descendente seis semanas seguidas: 27, 27, 26, 26, 23, 22.**
Rondas de monitoreo: R30 inicio 08-26, **fin 2026-09-18**, 44 obs / 12 sublotes. **OJO: R29 sigue con `fecha_fin` NULL (nunca se cerró).**
Storage por bucket (objetos / nuevos esta semana): informes-visita 201/149 · reportes-semanales 55/0 · hato-pesajes-fotos 13/4 · hato-liquidaciones-fotos 13/1 · chequeos-fotos 10/4 · facturas 5/0 · photos 2/0 · monitoreo-fotos 1/0.
`informes_visita`: 5 filas / 170 filas de foto / 78 snippets contra 201 objetos = **31 huérfanos**, que son el guardado fallido del 09-03. Esta semana 149 objetos contra 145 filas de foto: sano.

---

## ESCO-122 — RESUELTO 2026-09-21. `Grok Bot` se queda, y se MIDE APARTE.

**Decisión de Santiago, literal:** «Deja la cuenta, tengo un bot que efectúa cosas por
web y hay que monitorearlo igual para tener observabilidad y trazabilidad».

Esto **cierra** la nota provisional de más arriba («descontarla … hasta que se decida lo
contrario»), y la cierra en una dirección distinta de la que esa nota anticipaba. La regla
decidida no es descontar. Es **separar**:

1. **La cuenta no se borra ni se desactiva.** Es un agente que opera por la web y su
   trabajo es parte de la operación real de la finca.
2. **Nunca se suma a la adopción humana.** Una cifra de adopción que incluye al bot
   contesta una pregunta que nadie hizo. «5 de 10 cuentas escribieron» es falso si una
   es el bot; lo cierto es «4 humanas + el bot».
3. **Tampoco se omite.** Omitirla pierde la trazabilidad que Santiago pide. El bot
   aparece en su **propia línea**, con su propio conteo, en todo informe donde se cuenten
   escrituras.
4. **Formato obligatorio en el informe semanal**: `N humanas + bot` — nunca un solo
   número, nunca una nota al pie.

**Cómo identificarla.** Fila de `usuarios`, rol Gerencia, los 4 módulos, alta
2026-08-30, nombre `Grok Bot`. **No hay ninguna columna que la marque como agente**: sus
filas son indistinguibles de las humanas en `novedades_uso`, `hato_capturas_foto` y
cualquier otra tabla con atribución. El discriminante es el `usuarios.id`, y hay que
resolverlo por nombre en cada corrida.

**Consecuencia que conviene tener presente y NO se filó:** si algún día existe una segunda
cuenta de agente, esta regla no escala — la detección por nombre es manual. La solución
estructural sería una columna `usuarios.es_agente`, que es una migración `ddl_aditivo` y
una decisión de producto, no un arreglo de medición. Se anota acá; no se filó porque hoy
hay exactamente un agente y la regla manual alcanza.

**Cero código.** Se verificó que `novedades_uso` **sólo la escribe `useNovedades.ts` y no
la lee ninguna pantalla**, así que no hay ningún consumidor que hoy esté mezclando bot y
humano en una cifra mostrada al usuario. El riesgo era de medición, y vivía acá.

### Corrección 2026-09-21 — `hato_capturas_foto` SÍ guarda el período. No filar.

La nota de navegación de arriba decía que «la instrumentación no guarda para qué fecha
escribió». **Es falso, y casi cuesta un PR.** Un agente lo leyó, propuso «un cambio de una
línea en la edge function» para persistir `fecha`/`anio`/`mes`, y la comprobación contra
producción lo refutó antes de despacharlo.

Estado real de las 5 filas:

| tipo | origen | `anio` | `mes` | `fecha` |
|---|---|---|---|---|
| chequeo ×2 | web | NULL | NULL | NULL |
| pesaje ×3 | telegram / web ×2 | **2026** | **9** | NULL |

**Los dos call sites ya pasan todo lo que tienen**, y las dos formas son deliberadas:

- **Pesaje** se identifica por `anio` + `mes` (la liquidación es mensual), y los pasa.
  `fecha` no aplica; no hay un día único que persistir.
- **Chequeo** se identifica por su fecha, y `hato-chequeo-foto.ts:397` sólo la persiste
  **si un humano la mandó**. El comentario del código lo dice literal: «una fecha leída de
  la imagen nunca se persiste». Es la misma regla que gobierna todo el módulo — un dato
  que el modelo dedujo no entra como hecho. Un NULL acá es el contrato funcionando.

**El hueco que SÍ existe es otro, y no es una línea**: `hato_capturas_foto` no tiene
`chequeo_id` ni `pesaje_id`, así que una carga `ok` no se puede enlazar con las filas de
dominio que escribió. **No se filó** — es `ddl_aditivo`, la 146 es de hace 8 días y hoy
hay 5 filas. **Condición de disparo: si pasa de ~30 filas o si hace falta auditar una
carga concreta, entonces sí vale la columna.**

**Lección de método, que es lo que se guarda acá:** el informe de un agente sobre el
estado de producción es una hipótesis, no un hecho. Esta se refutó con un solo `SELECT`.

## Corrida 2026-09-28-lunes
- Pulso 09-22→09-28 (sem/prev/prom4s): registros_trabajo 63/49/59,8 · movimientos_diarios 8/7/6,3 · hato_eventos 2/8/6,3 · hato_alertas 2/4/14,5 · novedades_uso 2/23/5,8 · fin_gastos 1/0/14,3 · movimientos_inventario 1/0/1,3 (= Ajuste 168) · tareas 1/0/1,0 · CEROS: hato_pesajes_leche (45 prev), hato_chequeo_vacas, hato_tratamientos, hato_capturas_foto, hato_correcciones, telegram_mensajes (21 prev), chat_messages (12 prev), monitoreos, rondas_monitoreo, rondas_inventario, compras, aplicaciones, informes_visita.
- Quien escribe (7d): David Garcia 72 · Fernando Jimenez 2 · Santiago 2 (solo novedades_uso) · Consuelito 1. Captura del hato = 2 eventos Telegram, 0 web: la semana mas baja desde que arranco la captura viva.
- ALERTAS WEB-ONLY SIN LECTOR (filado ESCO-134, P2): parto_proximo/servicio_sin_confirmacion/rechequeo_due recibe=false para todos desde 142/152 -> quedan pendiente con 0 envios. Accionadas por humanos: 38 (sem 09-07), 4 (sem 09-14), 0 desde 09-17. `pendiente` con 0 envios es el estado NORMAL de esos 3 tipos: medir "accionadas por semana", no "pendientes".
- EL TICK NO CIERRA UNA ALERTA CUANDO OCURRE EL HECHO: ENIGMA pario 09-20 y su parto_proximo sigue abierto (fase 0 solo retira regla_superada).
- Pesaje: miercoles 09-16 y 09-23 sin captura; ultima fecha 09-09. Cubierto por ESCO-107/109/123: NO refilar.
- Monitoreo: sin R31 (R30 abrio 08-26). Desde 2026-10-05 un cero SI es senal.
- Clima: 288 lecturas/dia 09-20..09-27. 09-26 = primer `reconstruido` visto (0,00 mm).
- Esco chat: 393 msgs / 97 conversaciones; 0 esta semana = ruido (rango 0-22).
- Baselines: hato activas 66 · sin raza 63 · sin fecha_nacimiento 20 · sin madre 31 · provisionales 0. hato_alertas 125: 83 descartada / 24 confirmada / 9 escalada / 6 pendiente / 3 expirada. hato_tratamientos 27. Aplicaciones abiertas: Drench Septiembre (En ejecucion) + Aplicacion Enmienda (Calculada desde 07-24).
- Navegacion: aplicaciones.nombre_aplicacion (no nombre); rondas_avisos.enviado_en (no created_at); hato_alertas sin columna mensaje (texto en datos->>'mensaje'). Rutas /functions/ estan en function_edge_logs, no en edge_logs.

## Corrida 2026-10-05-lunes

- sin_hallazgos. Pulso 09-28→10-04 (w0/w1/prom4s): pesajes 60/0/11,3 · registros_trabajo 54/63/67,0 · fin_gastos 52/1/14,3 · monitoreos 26/0/0 (R31) · novedades_uso 5/2/6,3 · mov_inventario 4/1/1,3 · ceros: movimientos_diarios, chat_messages (2.ª semana; último 09-20), hato_tratamientos, chequeos, informes_visita, compras, rondas_inventario. [corrida: 2026-10-05-lunes]
- Quién escribe (7 d): 5 humanos + bot 0, récord de la serie: David 81 · Fernando 62 · Consuelito 52 · Martha 5 · Santiago 5. [corrida: 2026-10-05-lunes]
- R31 abrió 2026-10-02 (37 d tras R30): 26 obs / 12 sublotes / Clara, en curso. Próxima esperada ~2026-11-05. El cero dejó de ser señal. [corrida: 2026-10-05-lunes]
- El pesaje del hato es 100 % Telegram desde septiembre (Fernando). Una foto puede escribir VARIAS sesiones (la del 10-01 escribió 09-16 y 09-23). Leer pesajes por `fecha` de sesión, no por `created_at`. Rezago 8–15 d. [corrida: 2026-10-05-lunes]
- `rondas_avisos` tiene clave nueva `recordatorio:<AAAA-MM>` (primera 2026-10-01): corrige la nota del 09-14 de que el recordatorio no deja fila. Octubre sin ronda 4 d después (ESCO-100 aceptado). [corrida: 2026-10-05-lunes]
- Alertas web-only expiran en lote: 10 el 09-30 y 1 el 10-01, sin acción humana (ESCO-134). GALLEGA #148 parto_proximo (FPP 09-28) pendiente sin parto registrado: revisar 10-12. [corrida: 2026-10-05-lunes]
- Navegación: `hato_alertas_tick_runs` usa `ejecutado_at`/`fecha_referencia`; `chat_messages` se atribuye vía `chat_conversations.user_id` + `role='user'`. [corrida: 2026-10-05-lunes]
- Mensual sep (ago): registros_trabajo 268 (256) · alertas generadas 61 (3) · fin_gastos 67 (51) · pesajes 45 Telegram (237) · eventos 27 [Tg 23] (31 [web 29]) · tratamientos 27 (0) · chat 21 (82) · monitoreos 0 (89) · rondas_inventario 0 (1) · compras 0 (6). Baselines hato: activas 66 · sin raza 63 · sin fnac 20 · sin madre 31 · completas 1 (congelada 6 semanas). [corrida: 2026-10-05-lunes]

## Corrida 2026-10-12-lunes
- Pulso 10-05→10-11 (w0/w1/prom4s): registros_trabajo 89/54/65,5 (récord, rezago mediano 1 d) · chat_messages 15/0/7,3 · telegram_mensajes 11/2/8,5 · fin_gastos 6/52/14,8 (lotes) · hato_eventos 3/1/3,5 · hato_alertas 2/1/2,3 · novedades_uso 2/5/8,0 · gan_movimientos 2/0/0,5 · CEROS: hato_pesajes_leche (60 prev), monitoreos (R31 abierta), movimientos_inventario, movimientos_diarios, hato_tratamientos, capturas_foto, chequeos, compras, rondas_inventario, aplicaciones. [corrida: 2026-10-12-lunes]
- Quién escribe (7 d): 4 humanas + bot 0. David 90 · Santiago 11 · Consuelito 6 · Fernando 2 + 2 respuestas de alerta. Martha 0 escrituras, 5 alertas recibidas. [corrida: 2026-10-12-lunes]
- MAGNIFICA #103: lazo completo el día debido. Las alertas de CAMPO se responden el mismo día (2 de 2). [corrida: 2026-10-12-lunes]
- Mig 172 primera semana: alertas de gerencia LLEGAN (4 mensajes) pero 0 de 3 respondidas en 6 d; escalamiento de 48 h a los MISMOS dos destinatarios. INDIA #109 sin parto 3 d después de FPP 10-09. Filado ESCO-150 (P3 decision, Confianza Baja). Re-medir 10-19: respondidas/enviadas por canal. [corrida: 2026-10-12-lunes]
- CORRIGE la nota del 09-28 «el tick no cierra una alerta cuando ocurre el hecho»: GALLEGA (parto 10-05) y ENIGMA quedaron descartada por el tick del 10-06. Hoy SÍ cierra. [corrida: 2026-10-12-lunes]
- hato_tratamientos en 0 por 4 semanas NO es abandono: las 27 filas son 9 de julio + 18 de septiembre, alrededor de la visita veterinaria. Próximo pico con el chequeo ~11-12. Flujo de confirmar paso (#307/177): ningún paso venció 10-07..10-11; próximo ELECTRA 11-09. [corrida: 2026-10-12-lunes]
- Navegación: chat_messages.metadata->'tool_interactions' ({tool,args,result_summary}) mide el uso de Esco por herramienta y sus errores. hato_alertas_envios se une a telegram_usuarios con telegram_id::text. hato_alertas.respondida_por es bigint. hato_alertas_tick_runs usa animales_evaluados. hato_tratamiento_pasos.fecha_ejecutada marca el paso confirmado. [corrida: 2026-10-12-lunes]
- Esco get_climate_data falló 4 de 5 llamadas desde 09-17 (ESCO-149), todas antes del deploy v273 del 10-10. Confirmar el 10-19 que hay llamadas de clima sin error. get_inventory_status con category falló 1 vez el 09-18 (categoria_producto ~~* unknown); n=1, no filado — revisar si repite. [corrida: 2026-10-12-lunes]
- Baselines hato: activas 68 (+2 = crías #216/#217, no adopción) · sin raza 65 · sin fnac 20 · sin madre 31 · completas 1 (8 semanas congelada). hato_alertas 128, 0 pendiente. Pesajes 706, última sesión 09-23 (09-30 y 10-07 sin capturar; señal sólo si el 10-19 falta la del 09-30). R29 sigue con fecha_fin NULL. [corrida: 2026-10-12-lunes]

## Corrida 2026-10-19-lunes
- Pulso 10-12→10-18 (w0/w1/prom4s): registros_trabajo 75/89/70,3 (71 el domingo 10-18; rezago mediano 3 d, era 1) · hato_pesajes_leche 51/0/27,8 · monitoreos 37/0/15,8 (R32) · movimientos_inventario 16/0/5,3 · telegram_mensajes 16/11/7,3 · fin_gastos 14/6/18,3 · hato_alertas 8/2/3,3 · movimientos_diarios 5/0/3,3 · hato_capturas_foto 3/0/1,5 · fin_ingresos 2/0/0,8 · hato_eventos 1/3/1,8 · hato_produccion_quincenal 1/0/0,5 · gan_movimientos 1/2/0,8 · novedades_uso 1/2/2,5 · CEROS: chat_messages (ultimo 10-09), hato_tratamientos, chequeos, informes_visita, compras, rondas_inventario. [corrida: 2026-10-19-lunes]
- VIGILANCIA DEL JUEVES 10-15 RESUELTA: las escrituras de dominio volvieron el 10-16 y el 10-18. 10-13..10-15 casi cero = festivo + semana corta. [corrida: 2026-10-19-lunes]
- Quien escribe (7 d): 5 humanas + bot 0. Administrador de campo 119 · encargado del hato 52 (pesajes) · contabilidad 14 · gerencia hato 5 · Santiago 1. [corrida: 2026-10-19-lunes]
- HALLAZGO ESCO-157: la fecha de hato_pesajes_leche es DERIVADA (semana N = N-esimo miercoles, hato-pesaje-pipeline.ts:376). NO medir rezago de pesaje con fecha vs created_at hasta que se confirme el dia real. [corrida: 2026-10-19-lunes]
- La foto de pesaje del 10-12 se APROBO el 10-16 (actualizado_en): conversacion de Telegram abierta 4 dias (antes minutos). n=1, no filado. [corrida: 2026-10-19-lunes]
- Cargas / Produccion v2 (#335), primera semana: 2 liquidaciones web el 10-16 → 1 quincena nueva (oct Q1) + sep Q2 re-guardada + venta de GALLEGA. Las filas liquidacion de hato_capturas_foto quedan en `pendiente` = estado final sano (mig 160). [corrida: 2026-10-19-lunes]
- Monitoreo: R32 abrio 10-13 (37 obs / 12 sublotes, cargadas 10-16). R29, R31, R32 con fecha_fin NULL; cerrar ronda es cosmetico (obtenerRondaActiva sin llamadores). No filado. [corrida: 2026-10-19-lunes]
- Alertas de gerencia: servicio_sin_confirmacion saco 7 en 2 dias (10-16: 3, 10-17: 4), 0 respondidas, 3 escaladas. ESCO-150 aceptado: NO refilar, solo volumen. hato_alertas 136. [corrida: 2026-10-19-lunes]
- Esco: 0 mensajes en 10 dias. Si el 10-26 sigue en cero (3 semanas), evaluar abandono del chat web. [corrida: 2026-10-19-lunes]
- Baselines hato: activas 67 · sin raza 64 · sin fnac 20 · sin madre 30 · total 180. Pesajes 10-07 = 25, 10-14 = 26 vacas. Ultimo chequeo 09-08; proximo ~11-08. [corrida: 2026-10-19-lunes]
- Navegacion: hato_alertas NO tiene respondida_en; hato_pesajes_leche NO tiene updated_at; rondas_monitoreo usa `nombre`; hato_capturas_foto.actualizado_en marca la aprobacion; hato_correcciones no tiene created_at. [corrida: 2026-10-19-lunes]
- La cuenta bot se renombró 'Grok Bot' → 'Les Bots' (bot@escocia.com, id 8386189a-91c3-432e-a668-22f436664833). Resolver el bot por id o email, nunca por nombre. [corrida: 2026-10-26-lunes]
- El bot captura TODAS las ventas de aguacate (9 de 9 desde 08-15, en lotes con hasta 39 d de rezago): contarlas como captura bot, no adopción humana. [corrida: 2026-10-26-lunes]
- 2026-10-17: Santiago apagó servicio_sin_confirmacion para todos en Telegram desde la UI. Medir esa regla como solo-web desde esa fecha; 'pendiente' con 0 envíos es normal. [corrida: 2026-10-26-lunes]
- R31 y R32 cerradas el 10-21; próxima ronda ~11-15. Esco volvió el 10-19 (20 msgs, 0 errores): retirar la vigilancia de 3 semanas en cero. [corrida: 2026-10-26-lunes]
- Navegación: compras.fecha_compra; movimientos_inventario sin compra_id; hato_alertas_envios sin created_at; hato_eventos tiene cria_destino/cria_id y no nota; telegram_alertas_suscripciones tiene updated_at/updated_by. [corrida: 2026-10-26-lunes]
- Novedades: revisión 2026-10-29 (ESCO-162). Después, dejar de seguir novedades_uso salvo que la decisión sea 'seguir'. Totales: 27 eventos humanos en 6 semanas, 1 cuenta. [corrida: 2026-10-26-lunes]
- Pulso 10-19..10-25: rt 67 · Esco 20 · gastos 16 · ingresos 9 (bot) · mov_inv 6 · compras 3 (primeras desde 08-05) · pesajes 0 (última sesión 10-14) · monitoreos 0 (cadencia). 5 cuentas humanas + bot; Martha 0. ESCO-164 filado (doble conteo de saldo de apertura). [corrida: 2026-10-26-lunes]
- DECISIÓN de Santiago: Novedades SE MANTIENE (ESCO-162 cerrado, Aceptado). No refilar el uso bajo de Novedades como hallazgo; seguir novedades_uso solo como tendencia. [sesion en vivo 2026-10-26]

## Corrida 2026-10-29-jueves
- Pulso 10-22→10-28 (w0/w1/prom4s): registros_trabajo 47/117/72,5 (lotes: 3 días de captura) · fin_gastos 23/15/18,5 · chat_messages 18/10/6,3 (1 usuario, 0 errores) · telegram_mensajes 12/15/7,3 · gan_movimientos 7/4/1,5 · hato_alertas 6/8/3,3 · mov_inventario 6/16/5,3 · fin_ingresos 5/11/3,0 · compras 3/0/0 · CEROS: hato_pesajes_leche (51 prev), monitoreos (cadencia, R32 cerró 10-21), capturas_foto, chequeos, tratamientos, informes_visita, rondas_inventario, inventario_operaciones. [corrida: 2026-10-29-jueves]
- Quién escribe (7 d): 5 humanas + bot 0. David 53 · Santiago 19 · Efrain 15 (vuelve a escribir gastos) · Consuelito 8 · Fernando 2. [corrida: 2026-10-29-jueves]
- Cadencia del pesaje por foto: una foto Telegram cada 11-12 días que escribe 2 sesiones (09-19, 10-01, 10-12). Última sesión 10-14. Si no hay foto nueva para el 2026-11-02, ES señal. [corrida: 2026-10-29-jueves]
- inventario_operaciones (mig 185) en 0 filas NO es defecto: ninguna escritura de inventario después de la migración. Re-medir el 11-02: cada movimiento nuevo debe tener su recibo. [corrida: 2026-10-29-jueves]
- ESCO-164 en uso real: el 10-24 Acidurez y Focus muestran que el usuario corrige el doble conteo a mano. Evidencia para ESCO-164; no refilar. [corrida: 2026-10-29-jueves]
- Secado por alerta: 3 secado_due 10-25/26, 2 confirmadas (Fernando, Santiago), RICARENA #88 escalada sin respuesta. El secado_real usa la fecha de la respuesta con fecha_confianza='aproximada' (contrato): no leer ese rezago como error. Si RICARENA sigue sin secado el 11-02, mirar. [corrida: 2026-10-29-jueves]
- Navegación: hato_alertas.respondida_por guarda texto (nombre) tras #356. hato_alertas_envios se une a telegram_usuarios por telegram_id::text. [corrida: 2026-10-29-jueves]

## Corrida 2026-11-05-jueves
- Pulso 10-29→11-04: monitoreos 39/0 · pesajes 50/0 · registros_trabajo 57/47 · fin_gastos 14/17 · chat_messages 483 pero 465 son del bot (evaluación); humanos 10. Escritores: David 104, Fernando 55, Consuelito 14, Martha 2; Efraín, María Paula, Uriel 0. [corrida: 2026-11-05-jueves]
- Vigilancia del pesaje resuelta: la foto del 11-02 escribió 10-21 y 10-28. `filas_escritas` incluye UPDATEs de semanas previas de la hoja mensual (pipeline:759); no es doble escritura. [corrida: 2026-11-05-jueves]
- Monitoreo: una ronda = un lote de carga, no una visita. R33 (5 subl), R34 (1), R35 (6) son una visita (10-28 + 11-03); filado ESCO-172. Agrupar por ventana de fechas antes de comparar cobertura por ronda. [corrida: 2026-11-05-jueves]
- `inventario_operaciones` y `aplicaciones_productos_alternativos` en 0: esperado (el cierre no escribe recibo; ESCO-170 sin enviar). [corrida: 2026-11-05-jueves]
- Esco 2.0: medir uso en `function_edge_logs` (path `esco-consultas`), no en `chat_messages`. Hasta 11-05 solo tráfico de prueba. [corrida: 2026-11-05-jueves]
- Desde 2026-11-16, cero chequeos es señal (último 09-08). RICARENA #88 secado_due escalada desde 10-25 sin secado_real (cae en ESCO-111/150). [corrida: 2026-11-05-jueves]
- Navegación: `fin_gastos_lote_operaciones` no existe; buscar el nombre real de la tabla de la 187 en information_schema. [corrida: 2026-11-05-jueves]

## Corrida 2026-11-12-jueves
- Pulso 11-05→11-12: rt 43/57 · chat 44 (19 turnos SQL humanos el 11-10) · produccion 12 + etapas 8 (bot, ESCO-177) · gan_mov 11 · mov_inv 7 · CEROS: pesajes, monitoreos, fin_gastos (último 11-02), chequeos, tratamientos. Escritores: David 52, Santiago 24, Fernando 1. [corrida: 2026-11-12-jueves]
- Esco SQL web: primer uso real el 11-10 (`chat_messages.metadata->>'motor'='sql'`). En function_edge_logs, user agent Linux x86_64 en ráfagas de 50+ = eval/prueba; Mac o iPhone = Santiago. [corrida: 2026-11-12-jueves]
- Labores se captura en lote los sábados: un jueves sin registros_trabajo NO es señal. [corrida: 2026-11-12-jueves]
- RICARENA cerrada (secado por web el 11-08, fecha 10-25). INDIA tiene 2 secado_real de agosto (n=1, histórico): no filar. [corrida: 2026-11-12-jueves]
- Vigilar el 11-16/11-19: (a) foto de pesaje nueva, (b) chequeo nuevo, (c) fin_gastos sin filas desde 11-02, (d) ronda nueva de monitoreo = prueba real de ESCO-172, (e) retención de Esco SQL (turnos SQL/semana). [corrida: 2026-11-12-jueves]
- Navegación: novedades_uso usa `ocurrido_at`; hato_capturas_foto usa `creado_en`; gan_movimientos.created_by solo se llena en compra y venta (filado ESCO-179). [corrida: 2026-11-12-jueves]

## Corrida 2026-11-19-jueves
- Pulso 11-12→11-18: pesajes 47/0 (foto 11-17 = sesiones 11-04 y 11-11) · rt 43/43 · mov_inv 21 · compras 14 · monitoreos 14 (R35) · chat 14 · fin_gastos 4. Cero: gan_mov, produccion, hato_eventos, fin_ingresos (última 11-01), tratamientos, chequeos. Escriben 3 humanos (admin de campo 65, hato 47, contabilidad 4); Santiago solo Esco. [corrida: 2026-11-19-jueves]
- Cadencia de foto de pesaje ~15 días, 2 sesiones por foto (10-12, 11-02, 11-17). Próxima esperada ~12-02. [corrida: 2026-11-19-jueves]
- Cadencia de chequeo 61–105 días; 72 días el 11-19 no es señal; lo es después de ~12-22. [corrida: 2026-11-19-jueves]
- MONITOREO: desde 10-28 la visita va por mitades (lotes 1–2 / 3–4, 6–10 días). Comparar cobertura por par de lotes, no por ronda. Propuesta filada ESCO-184 (con feature-strategy). [corrida: 2026-11-19-jueves]
- Esco SQL: 26 turnos, todos de Santiago (11-09 13, 11-10 6, 11-14 7), luego 0 hasta 11-19; 0 turnos Telegram desde la activación P6 del 11-17; ningún turno con recibo P6 todavía. Snapshot Telegram en telegram_sessions.session->'escoSql'->'mensajes' (no es log de turnos). [corrida: 2026-11-19-jueves]
- Navegación: salud del webhook en function_edge_logs (url '%telegram/webhook%'), causa en function_logs ('[Session] read <chat_id>'). compras sin created_by; chat_conversations sin columna de canal. 2026-11-16 fue festivo en Colombia. [corrida: 2026-11-19-jueves]

## Corrida 2026-11-26-jueves
- Chequeo 2026-11-24 = 2º chequeo vivo, 1º por foto: 6 subidas de 1 foto, 1 commit, 13 vacas guardadas; la página de 19 vacas nunca se comiteó (ESCO-189, propuesta ESCO-190). La cadencia del próximo chequeo cuenta desde 11-24. [corrida: 2026-11-26-jueves]
- Un commit de chequeo por foto REEMPLAZA todas las vacas de esa fecha (fn_hato_commit_chequeo borra por chequeo_id; verificarReemplazoChequeo pide confirmar). Para medir cobertura, contar hato_chequeo_vacas por chequeo contra las vacas aún activas del chequeo anterior, nunca solo «existe un chequeo». [corrida: 2026-11-26-jueves]
- hato_capturas_foto.celdas_leidas_ocr = FILAS (vacas) leídas, no celdas; fotos_recibidas distingue subida de una o varias páginas; detalle NULL. Contar commits en function_edge_logs (url '%hato/chequeo/commit%'); cada fila 'pendiente' es un preview no aprobado. [corrida: 2026-11-26-jueves]
- Tratamientos 2026-11-24: 7/7 con paso de seguimiento (vs ESCO-104 ~80% sin paso). Re-medir en la próxima visita antes de llamarlo tendencia. [corrida: 2026-11-26-jueves]
- Líneas base hato: activas 67 · sin raza 57 · sin fnac 14 · sin madre 25 · total 181. La completitud se mueve otra vez tras ~6 semanas quieta. [corrida: 2026-11-26-jueves]
- Vigilar 11-30/12-03: (a) foto de pesaje ~12-02, (b) nueva media ronda de monitoreo (última 11-14), (c) turnos humanos de Esco (0 desde 11-14), (d) si el chequeo 11-24 se resube con las dos páginas. [corrida: 2026-11-26-jueves]

## Corrida 2026-12-03-jueves
- Pulso 11-26→12-03: pesajes 51/0 (foto 11-28 = sesiones 11-18 y 11-25; rezago 3 d, récord) · rt 103/73 · chequeo_vacas 19 (2.ª página vía 202) · mov_inv 8 · fin_gastos 2. Ceros: monitoreos (último 11-14), hato_eventos, hato_alertas, tratamientos. 5 humanas: David 117, Fernando 52, Santiago 10, Consuelito 2, Martha 1. [corrida: 2026-12-03-jueves]
- Filas de ganado 12-02 a nombre de Santiago son las migraciones 207/208, no uso. [corrida: 2026-12-03-jueves]
- Chequeo 2026-11-24 = 32 vacas (13 + 19 por la ruta agregar), tras 6 previews. 0 eventos derivados: un chequeo con 0 derivados NO es fallo (los servicios ya entran por Telegram/web). [corrida: 2026-12-03-jueves]
- Esco SQL: 33 turnos humanos en total, 1 usuario; 0 del 11-15 al 11-30; 7 el 12-01. FILADO ESCO-192 (JSON crudo 12/33). Telegram Esco ≈ 0. La campaña P6 no tiene uso humano medible en su ventana. [corrida: 2026-12-03-jueves]
- Monitoreo: 19 días sin escritura al 12-03. Si el 12-10 sigue en cero, es señal. [corrida: 2026-12-03-jueves]
- Navegación: telegram_sessions.session usar ::text; chat_messages SQL guarda consultas en metadata->'consultas'; function_edge_logs 24 h da timeout, usar 1–2 h. [corrida: 2026-12-03-jueves]

## Corrida 2026-12-10-jueves
- Pulso 12-03→12-10 (w0/w1): rt 98/99 · fin_gastos 55/2 (lote del 12-09: 29 gastos de noviembre por $53,7M) · hato_eventos 6/0 (todos Telegram) · pesajes 0/51 · mov_inv 0/8 (sin aplicación en ejecución) · monitoreos 0 (último 11-14) · chat 0/14 · Esco SQL Telegram 0. Escritores: 3 humanos + bot 0. [corrida: 2026-12-10-jueves]
- Finanzas se captura en lotes mensuales (3–8 días de captura al mes desde junio): una semana con 2 gastos no es una caída. [corrida: 2026-12-10-jueves]
- Pesaje: fotos con brechas de 21/15/11 días, cada una con 2 sesiones. 12-02 y 12-09 vencen ~12-12; el cero es señal desde ~12-14. [corrida: 2026-12-10-jueves]
- Monitoreo: brechas de 2026 = 37/28/21/35/13/14 días. El 12-17 la brecha desde el 11-14 pasa a ser la más larga del año (evidencia en ESCO-194). [corrida: 2026-12-10-jueves]
- Alertas: 5 de 11 respondidas desde 11-01 (agosto 1 de 64). servicio_sin_confirmacion 0 de 3 (Martha y Santiago tienen recibe=false). FILADO ESCO-200 (secado_due no se cierra con un parto). [corrida: 2026-12-10-jueves]
- Esco: primera semana con 0 turnos humanos en web y Telegram (evidencia en ESCO-198). [corrida: 2026-12-10-jueves]
- `hato_pajillas_uso` = 14 filas: sacarla de la lista «lanzado y nunca usado». Siguen sin uso: focos, focos_productos, cosechas, preselecciones, despachos, hato_protocolos, tareas_lotes. [corrida: 2026-12-10-jueves]
- Navegación: `usuarios.nombre_completo` (no `nombre`); `hato_alertas` no tiene `respondida_en`; `aplicaciones.nombre_aplicacion`; `chat_conversations` no tiene `usuario_id`. [corrida: 2026-12-10-jueves]

## Corrida 2026-12-17-jueves
- Pulso 12-10→12-17 (w0/w1/avg4): rt 124/98/99,5 · fin_gastos 46/55/33,5 · pesajes 46/0/24,3 · monitoreos 24/0/6,0 (R36 abrió 12-16, cierra un hueco de 32 días) · chat 18/0/8,0 · eventos 5/4 (Telegram) · mov_inv, mov_diarios, compras, aplicaciones 0 (sin aplicación desde 11-28: estacional). 6 humanos + bot 0. [corrida: 2026-12-17-jueves]
- reportes_semanales: S31–S49 semanales sin hueco, 41/42 manuales, sin cron. S50 falta (ESCO-206). Re-medir el 12-21. [corrida: 2026-12-17-jueves]
- Completitud del hato: sin_raza 57→48 por 10 updates web el 12-14 · sin_fnac 14 · sin_madre 25 · activas 68 · provisionales 0. [corrida: 2026-12-17-jueves]
- Pesaje: foto del 12-12 = sesiones 12-02 y 12-09, 23 vacas cada una. Próxima foto esperada ~12-26. [corrida: 2026-12-17-jueves]
- Inventario quieto: leerlo junto con `aplicaciones.estado`. Si no hay ninguna abierta, 0 movimientos es estacional. [corrida: 2026-12-17-jueves]
- Navegación: `hato_animales.estado` ('activa'/'vendida'/'muerta'), no `activa`. `hato_capturas_foto` no tiene `estado`. `reportes_semanales` usa `numero_semana`/`generado_por`. `monitoreos` no tiene columna de capturador. function_edge_logs no muestra la generación del reporte semanal. Ratio chat 1.001/319 = 3,14. [corrida: 2026-12-17-jueves]
- Gastos atrasados: el 12-16 contabilidad cargó 24 gastos fechados 2026-02-23..11-27 (~$22,2M). Vigilar si se repite antes de llamarlo problema de flujo. [corrida: 2026-12-17-jueves]

## Corrida 2026-12-24-jueves
- Pulso 12-17→12-24 (semana / anterior / prom. 4 previas): registros_trabajo 37/124/99,5 · fin_gastos 46/46/33,5 · monitoreos 18/24/6 (R36 completa: 42 obs, 12 sublotes) · pesajes 0/46 · hato_eventos 1/3 · Esco 7/9 turnos, 1 usuario. Escribieron 4 personas. Sin caída real. [corrida: 2026-12-24-jueves]
- FILADO ESCO-209: el aviso de mes incompleto termina el día 15; oct 19 % y nov 24 % del valor entró desde ese día. Corrige la base «nov 100 %» del 12-10. [corrida: 2026-12-24-jueves]
- REFUTADO: medir datos tardíos del reporte semanal con `reportes_semanales.created_at`. Regenerar es un upsert que no lo cambia; usar `storage.objects.updated_at` del PDF y `datos_entrada`. [corrida: 2026-12-24-jueves]
- Festivo: las labores del 12-19 al 01-03 del año pasado entraron juntas el 2026-01-05 (75 filas). Cero labores es señal solo después del ~2027-01-08. [corrida: 2026-12-24-jueves]
- Aplicaciones: 22 de 29 se crean después de iniciar y 11 de 29 después de terminar; estable desde enero. `fin_gastos.proveedor_id` NULL en 590 de 593 desde 06-01. Conductividad: faltan 12-05 y 12-12. [corrida: 2026-12-24-jueves]

## Corrida 2026-12-31-jueves
- Pulso 12-24→12-31 (semana / anterior / prom. 4): registros_trabajo 63/37/89,5 · pesajes 53/0/24,3 (foto 12-28 = sesiones 12-16 y 12-23) · monitoreos 36/18/10,5 (R37, media visita) · hato_eventos 9/1/2,3 · fin_gastos 0/46/37,3 · Esco web 0/14/11,5. 3 humanas + bot 0. Festivo: no es tendencia. [corrida: 2026-12-31-jueves]
- FILADO ESCO-214: 5 partos de novilla a 106–118 d de su única monta. Fechas de monta fijadas por la 153 y confirmadas por Santiago el 09-15; la causa no está probada. ESPERANZA, BRILLANTINA y MARTHA siguen abiertas con la misma duda. [corrida: 2026-12-31-jueves]
- Primer posible uso del aviso de ESCO-205: 4 partos sin servicio en ventana guardados en 5 min el 12-28 y ningún servicio agregado después (n = 1 sesión). [corrida: 2026-12-31-jueves]
- Cambio de año verificado sin defecto: S53, cosecha, DD/MM de Telegram, selectores de año. FILADO ESCO-215: listas de Finanzas en YTD. [corrida: 2026-12-31-jueves]
- Gastos digitados en un mes posterior a su fecha: 259 de 506 (jun–nov 2026). Medir en enero los de diciembre antes de hablar de caída. [corrida: 2026-12-31-jueves]
