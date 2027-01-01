# Memoria — Data Integrity

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida.

## Estados aceptados
- `logs_auditoria` (el CLAUDE.md raiz la llama mal `audit_log`; `audit_log` NO
  existe). Causa determinada: genuinamente vacia (n_tup_ins=0 historico), sin
  ningun camino de escritura. NO es RLS. Ya archivada como P2. No re-investigar.
  [corrida: 2026-08-03-lunes]
- Brecha documentada de cobertura de pesajes de leche en junio 2026 — conocida y
  aceptada por el owner. OJO: es sobre CUANTAS vacas por sesion, distinto del
  hallazgo abierto de que no hay ninguna sesion desde el 24-jun. [corrida: 2026-08-03-lunes]
- Los 30 grupos de eventos `servicio` duplicados mismo-dia son el balde
  `conflictosToroDistinto`, dejado intacto para revision de Martha. El unico par
  de partos <60 dias (RICARENA #88) es artefacto aceptado. Conteos re-verificados
  30 / 1. [corrida: 2026-08-03-lunes]
- 1 header de chequeo vacio en `hato_chequeos` (2024-01-17, id 210a470b) — sigue
  siendo exactamente 1, no aparecieron mas por el camino B0 en vivo.
  [corrida: 2026-08-03-lunes]
- **Las 26 filas de `compras` NO tienen fila enlazada en `fin_gastos`
  (`compra_id` NULL en las 4.426). Es ESPERADO**: la migracion
  `drop_compra_a_gasto_trigger` (2026-07-02) elimino el trigger y los gastos de
  compras se capturan a mano (verificado: la compra factura 4379 de $5.359.680
  tiene su gasto manual de $5.320.286). No re-investigar. **Ademas la tabla
  `compras_productos` que documenta el CLAUDE.md raiz NO EXISTE**: `compras` es
  una fila por producto. [corrida: 2026-08-03-lunes]
- Postura de backup/PITR: NO verificable con las herramientas de esta especialidad
  (el MCP no expone estado de backups ni restauraciones). Dicho una vez el
  2026-08-03 — **NO re-archivar cada corrida**. Pertenece a Infra con acceso al
  dashboard. [corrida: 2026-08-03-lunes]
- 47 intervalos parto-a-parto <270 dias en 31 animales (eran 46/31; la diferencia
  de 1 es el umbral usado, no datos nuevos — 0 partos creados desde entonces).
  Hallazgo ya abierto, no re-archivar. [corrida: 2026-08-03-lunes]
  **CERRADO por la migracion 080**: los partos bajaron de 333 a 300 y el hallazgo
  ya no aplica. [corrida: 2026-08-06-jueves]
- **Stock negativo RESUELTO — cerrar, no re-archivar.** El P2 abierto del lunes
  ("12 quimicos con stock negativo, −$2,4M") ya no aplica:
  `select count(*) from productos where cantidad_actual < 0` => **0**. Corregido el
  2026-08-03 22:05 UTC por sforero94@gmail.com con 12 movimientos `Ajuste` que
  llevaron cada saldo a 0.00. Proyeccion al cierre de las 2 aplicaciones abiertas:
  los 8 productos consumidos quedan positivos. [corrida: 2026-08-06-jueves]
- **Migraciones 077–082 verificadas contra el catalogo VIVO** (no el ledger): 0
  policies con `auth.uid()` desnudo · kv_store con 2 indices · 300 partos.
  **No re-verificar cada corrida.** [corrida: 2026-08-06-jueves]
- Los 2 partos post-venta (ROCHELA #33, OMA #54) son del backfill del 2026-07-23,
  NO una regresion. La baseline previa decia "0 eventos post-salida" — era incorrecta
  o usaba otra definicion. Hallazgo P3 abierto, esperando a Martha (puede estar mal
  la fecha de venta y no el parto). [corrida: 2026-08-06-jueves]
- **Los 148 productos con stock y sin ninguna fila en `movimientos_inventario` son
  saldos de apertura, NO un defecto.** Los dos caminos de creacion (`ProductForm`
  insert y el importador CSV, que solo hace INSERT) siembran `cantidad_actual` sin
  movimiento por diseno. No citarlos como exposicion de ningun hallazgo.
  [corrida: 2026-08-06-jueves]
- **Migracion 083 (`hato_inventario_definitivo_agosto_2026`) aplicada el 2026-08-06 — VERIFICADA, no re-auditar.** Dejo el hato en 68 activas: 21 bajas `tipo='venta'` + 8 fichas nuevas + 8 renumeraciones + 1 reactivacion + 1 correccion de etapa, en una sola transaccion. Las 3 postcondiciones se cumplen (68 activas, 0 chapetas duplicadas entre activas, `respaldos.backup_083` intacto con 31 filas). **Las 21 ventas SIN contraparte en Finanzas son la decision D-4 del dueño** y `fecha_estado` NULL en las 21 es deliberado. NO reportar nada de esto. [corrida: 2026-08-10-lunes]
- **`hato_correcciones` (mig 084) con 0 filas es correcto**: los 5 triggers estan instalados (`prosecdef=true`, verificado en pg_trigger) pero `fn_hato_registrar_correccion` hace `RETURN` cuando `auth.uid()` es NULL, y las escrituras de 083/083b fueron service role. Ademas 083b fueron INSERTs y el trigger es solo AFTER UPDATE OR DELETE. **Consecuencia: la correccion mas grande de la historia del modulo no dejo rastro en la tabla que existe para rastrear correcciones.** [corrida: 2026-08-10-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| data-integrity/inventario/productform-valor-rancio-P1 | Editar un producto sobrescribe `cantidad_actual` con un valor RANCIO, y eso es P1 con exposicion de 7 ediciones + 148 productos | El MECANISMO sobrevivio (el campo es editable, `dataToSave` lleva `cantidad_actual`, no hay trigger ni gate de rol, RLS deja pasar a Administrador y Gerencia) pero **el encuadre y la severidad murieron**. "Rancio" = 0 instancias: de las 7 ediciones post-movimiento, 4 reescribieron el MISMO valor (delta 0.00) — el formulario recarga de la BD al abrir. Las 2 escrituras daninas fueron cambios deliberados que ademas dejaron el stock FISICAMENTE CORRECTO (Naturboro: el usuario precargo 20 L al crear y la factura 68444 sumo los mismos 20 L; volver a 20 era la respuesta correcta). Sulcamag NO es este bug: su `precio_unitario` (669,96) no coincide con el derivado (996,00) y ProductForm siempre reescribe el derivado — fue un UPDATE a pelo del 2026-07-24. Los 148 sin ledger son saldos de apertura. **Radio real: 2 de 341, no 7 ni 148.** Ningun reporte consume `cantidad_actual` (las finanzas leen `fin_gastos`/`fin_ingresos`; costo/kg lee `movimientos_diarios_productos`). Baja a **P2**: a diferencia del caso del `onWheel`, este SI disparo — dos veces — y deja dos huecos permanentes sin explicacion en el libro. | 2026-08-06-jueves |
| data-integrity/globalgap/productos-escala-severidad | `productos`/`movimientos_inventario` heredan la escalada de severidad de GlobalGAP | Refutada por regla: §5 escala solo `aplicaciones*` y `movimientos_diarios*`. Ninguna de las dos tablas pertenece a esas familias. Hay un argumento sustantivo de trazabilidad de insumos, pero la regla tal como esta escrita no lo cubre — no escalar. | 2026-08-06-jueves |
| data-integrity/monitoreo/plagas-sin-umbral-omitidas | Las plagas sin fila en `pest_umbral_economico` se omiten de la priorizacion | Refutada leyendo el motor: `priorizacionMonitoreo.ts` construirSeries() les crea serie propia con grupo_key null y cae al tercil estadistico. Las 14 plagas activas sin umbral SI aparecen. | 2026-07-31-dryrun-lunes |
| data-integrity/hato/quincenal-julio-medido-sin-pesajes | La quincena 2026-07 Q1 marcada `origen_dato='medido'` con 34 vacas pero 0 pesajes en su ventana afirma una procedencia que no tiene | Refutada leyendo la migracion 070 (lineas 134-139): `num_vacas_ordeno_origen='medido'` significa **"lo digita Gerencia"**, en oposicion a `'derivado_chequeos'`. NO significa "derivado de pesajes por vaca". La fila es correcta por diseño: `litros_total` NULL (un CHECK lo exige para filas `medido`), los litros viven en `fin_ingresos.cantidad` leidos por el FK | 2026-08-10-lunes |
| data-integrity/aplicaciones/md-duplicado-mismo-dia | Los 2 `movimientos_diarios` de "Fumigacion control monalonion agosto" fechados ambos 2026-08-06 son un doble registro | Refutada: lotes distintos (`1. Piedra Paula` vs `2. Salto de Tequendama`) y cantidades distintas. El modelo es una fila por lote por dia. A escala: 0 duplicados sobre (aplicacion_id, lote_id, fecha_movimiento) en las 140 filas. **La clave de duplicado correcta es (aplicacion_id, lote_id, fecha_movimiento), nunca (aplicacion_id, fecha_movimiento)** | 2026-08-10-lunes |
| data-integrity/inventario/reconciliacion-por-suma-firmada | Sumar `movimientos_inventario` con signo (entrada +, salida -, ajuste +) desde cero identifica los productos cuyo saldo nadie explica | **REFUTADO, y es una trampa cara: casi provoca una correccion que habria inventado $5,36M de fertilizante.** El libro NO esta encadenado (72 de 84 filas encadenan, 12 rompen): `saldo_anterior` se re-lee de `productos.cantidad_actual` al escribir (NuevoMovimientoModal.tsx:106). Y 270 de 341 productos no tienen libro, porque el saldo de apertura se siembra al crear el producto sin movimiento. Resultado: la suma marca **62 de 71** productos con libro y da **52 sumas negativas**, todas artefacto. Identidad que lo prueba: `gap_suma = saldo_apertura + gap_ultimo`, exacta en los 6 productos examinados. **El comparador correcto es el ULTIMO `saldo_nuevo` ordenado por `created_at`** (marca 3 de 71), porque todo camino de escritura fija `productos.cantidad_actual = saldo_nuevo` en la misma operacion | 2026-08-10-lunes |

## Navegacion
- Los cuerpos SQL de migraciones aplicadas se recuperan con
  `select version, name, statements from supabase_migrations.schema_migrations`.
- **El ledger de migraciones NO es fuente de verdad, y falla en las dos
  direcciones**: 035/036/046 estan aplicadas (los objetos existen) pero NO figuran;
  `hato_registrar_salida` (20260724181919) SI figura pero la funcion no existe y no
  tiene archivo (la 070 la sustituyo). Comparar repo vs ledger por NOMBRE, nunca por
  numero. **Verificar siempre contra el objeto vivo del catalogo.**
  [corrida: 2026-08-03-lunes]
- **`movimientos_inventario` NO es un libro append-only fiable**: `saldo_anterior`
  se re-lee de `productos.cantidad_actual` al escribir, no se encadena. 0 filas
  fallan su propia aritmetica, pero 12 filas en 8 productos tienen
  `saldo_anterior != saldo_nuevo` del movimiento previo. **NO reconciliar sumando
  `sum(entradas - salidas)`** — da 62 de 68 productos "desalineados", artefacto de
  que los saldos iniciales de enero 2026 nunca se cargaron como Entrada. La prueba
  autoritativa es comparar el ULTIMO `saldo_nuevo` por producto contra
  `productos.cantidad_actual`: solo 2 discrepan. El enum `tipo_movimiento` tiene 4
  valores: Entrada | Salida por Aplicación | Salida Otros | Ajuste.
  [corrida: 2026-08-03-lunes]
- Columnas que rompen queries escritas de memoria: `monitoreos` usa
  `plaga_enfermedad_id` (NO plaga_id) y `fecha_monitoreo`; `rondas_monitoreo` NO
  tiene columna `estado`. **`monitoreos.ronda_id` es NULLABLE y nada lo obliga**
  (RegistroMonitoreo.tsx:270 lo envia pero no hay constraint); todos los
  consumidores filtran por ronda_id, asi que un NULL desaparece en silencio.
  [corrida: 2026-08-03-lunes]

- **`productos.cantidad_actual` se puede escribir SIN fila en `movimientos_inventario`**:
  `src/components/inventory/ProductForm.tsx` hace `.update({...formData})` con el objeto
  entero en modo edicion. Al reconciliar, un delta ledger-vs-stock puede venir de una
  edicion del producto, no de un movimiento perdido — cruzar siempre `productos.updated_at`
  contra el `created_at` del ultimo movimiento. **Huella para atribuir**: ProductForm
  recalcula y guarda `precio_unitario = precio_por_presentacion / presentacion_kg_l`; si el
  `precio_unitario` de una fila NO coincide con ese derivado, la escritura NO fue de
  ProductForm (fue SQL a pelo). [corrida: 2026-08-06-jueves]
- El ledger solo cubre **71 de 341 productos**. No asumir que cubre el catalogo.
  `productos.updated_by` es NULL en las 341 filas — inutil para atribuir.
  [corrida: 2026-08-06-jueves]
- Nombres de columna que rompen queries escritas de memoria: `movimientos_inventario` y
  `movimientos_diarios` **no tienen `fecha`** — es `fecha_movimiento`. `aplicaciones` no
  tiene `nombre`/`fecha_inicio`/`fecha_fin`: son `nombre_aplicacion` /
  `fecha_inicio_ejecucion` / `fecha_fin_ejecucion`. `hato_eventos` **no tiene `notas`**
  (`hato_animales` si). [corrida: 2026-08-06-jueves]
- **Las migraciones 083, 083b, 084, 085, 086, 089, 090, 091, 092 y 093 se aplicaron a produccion entre el 2026-08-06 y el 08-09 SIN fila en el ledger** (`supabase_migrations.schema_migrations` se quedo en 082). Verificadas una a una contra el objeto vivo. Regla de siempre, reconfirmada: verificar contra el catalogo, nunca contra `list_migrations`. [corrida: 2026-08-10-lunes]
- **La prueba autoritativa de libro-vs-stock es el ULTIMO `saldo_nuevo` por producto ordenado por `created_at`, NUNCA por `fecha_movimiento` ni por suma firmada** (ver refutacion). Ordenando por `fecha_movimiento` salen 5 y las 2 extra son artefacto de movimientos retro-fechados. [corrida: 2026-08-10-lunes]
- Columnas que rompen queries escritas de memoria: `hato_animales` no tiene `updated_at`; `hato_alertas` no tiene `enviada_at`; `hato_chequeo_vacas` no tiene `numero_raw`; `verificaciones_inventario` usa `fecha_inicio`/`fecha_completada`/`fecha_revision` y su detalle `cantidad_teorica`/`cantidad_fisica`; `movimientos_inventario` no tiene `motivo` **ni `compra_id`**; `clima_resumen_diario` usa `temp_c_min`/`humedad_pct_avg`/`radiacion_wm2_max`. Estados reales de `hato_alertas`: descartada | enviada. Enum `tipo_movimiento`: Entrada | Salida por Aplicacion | Salida Otros | Ajuste (`Salida Otros` con 0 filas). [corrida: 2026-08-10-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Deltas 72h | hato_* **0 escrituras** en TODAS sus tablas · monitoreos 0 · rondas 0 · fin_ingresos 0 · gan_movimientos 0 · movimientos_inventario +18 (137→155) · compras +6 (26→32) · movimientos_diarios +4 (132→136) · mdp +16 (661→677) · aplicaciones +2 (18→20) · fin_gastos +38 (4.426→4.464) | 2026-08-06-jueves |
| Conteos de dominio | hato_animales 171 (8 chapetas provisionales activas; el roster de chequeo es `etapa='vaca' AND estado='activa'` = **35**, no las 80 `activa`) · **hato_eventos 735** (era 768; −33 = migracion 080) · partos **300** · chequeos 33 / chequeo_vacas 1.479 · pesajes 364 (ULTIMO 2026-06-24, sin cambio) · ultimo chequeo 2026-07-09 · alertas 62, 0 abiertas · monitoreos 4.176 / 29 rondas (ultimo 2026-07-29) · productos 341 (226 activos, **0 con stock negativo**) · verificaciones_inventario 1 · fin_gastos 4.464 · logs_auditoria 0 | 2026-08-06-jueves |
| Integridad referencial | **0 huerfanos en TODAS las relaciones probadas.** 0 md sin lote · 0 incoherencias de unidad en compras y mdp · 0 chapetas duplicadas entre activas · 0 modulos_acceso invalidos · 0 gan_movimientos pendientes · 86 monitoreos con ronda_id NULL (sin cambio) · **2 eventos post-salida** (corrige el "0" de la baseline anterior) | 2026-08-06-jueves |
| Ledger vs stock | 3 divergencias de 71 productos con ledger: Sulcamag −8.000 (UPDATE a pelo del 2026-07-24, NO ProductForm) · Naturboro −20 (ProductForm, 2026-08-05) · TecniFeed Boro +18,69 (ProductForm, feb-2026) | 2026-08-06-jueves |
| fin_gastos 72h | 38 filas, todas Confirmado, **0 con fecha futura** (el bug UTC no reaparecio), 0 sin created_by, 0 sin negocio, 0 con valor invalido | 2026-08-06-jueves |
| Clima | Sync SANO: ultima lectura 0,1h · 0 duplicados (station,timestamp) · 90/90 dias con resumen · `contador_congelado` **16 de 90 (~18%)** — bajo de 17, PLANO. Umbral de escalamiento a Infra sigue en ~20% | 2026-08-06-jueves |
| Migraciones | 073–082 confirmadas aplicadas contra el catalogo vivo | 2026-08-06-jueves |
| Conteos de dominio | hato_animales 179 (68 activa / 111 vendida; roster chequeo 35; 27 novillas, 6 terneras; **chapetas provisionales activas 0**, eran 8) · hato_eventos 756 · partos 300 · chequeos 33 / chequeo_vacas 1.479 (ultimo 2026-07-09) · pesajes 376 (**ultimo 2026-06-24**) · quincenal 80 (**falta 2026-07 Q2 y todo agosto**) · alertas 64 · hato_correcciones 0 · monitoreos 4.200 / 29 rondas · productos 341 (0 negativos) · movimientos_inventario 155 · movimientos_diarios 140 / mdp 693 · aplicaciones 20 (2 abiertas) · compras 32 · fin_gastos 4.464 · fin_ingresos 230 · logs_auditoria 0 | 2026-08-10-lunes |
| Integridad referencial | **0 huerfanos en TODAS las relaciones probadas.** 0 FK y 0 CHECK sin validar en `public`. 0 tablas en public sin RLS. 0 gan_movimientos pendientes. 0 chapetas duplicadas entre activas. 0 duplicados en pesajes. Sin cambio: 86 monitoreos con ronda_id NULL · 30 grupos de servicio duplicados mismo-dia · 2 eventos post-salida · 0 partos con intervalo <270 dias. **Nuevo: 1 movimiento_diario fuera de la ventana de su aplicacion** (filado) | 2026-08-10-lunes |
| Clima | Sync SANO: ultima lectura 0,04h · 363 lecturas en 24h · 0 duplicados · 89/90 dias con resumen · 0 valores fisicamente imposibles en 90 dias · `contador_congelado` **17 de 90 (~19%)**, subio de 16 — SEGUNDA subida consecutiva; si llega a 18+ escalar a Infra | 2026-08-10-lunes |
| Inventario | Libro vs stock: **3 divergencias por el metodo correcto** (Sulcamag -8.000, Naturboro -20, TecniFeed Boro +18,69) — y en las 3 el que esta mal es el LIBRO, no el saldo. 0 productos con stock negativo. Proyeccion al cierre de las 2 aplicaciones abiertas: los 8 productos quedan POSITIVOS. La unica `verificaciones_inventario` (desde 2026-07-30) sigue ABANDONADA: 223 filas de detalle, **0 contadas** | 2026-08-10-lunes |


## Corrida 2026-08-24-lunes
- Baseline: hato_animales 179 (65 activa) · hato_eventos 766 (SIN CAMBIO desde 08-20) · partos 300 ·
  chequeos 33 / chequeo_vacas 1.479 (ultimo 2026-07-09) · pesajes 549 · quincenal 82 · alertas 65 ·
  hato_correcciones 10 · monitoreos 4.200 / 29 rondas (ultima 2026-07-29) · productos 341 (0 negativos) ·
  movimientos_inventario **155, congelado desde 2026-08-05 19:29** (NO desde el 08-10: correccion del
  verificador) · movimientos_diarios 157 / mdp 761 · aplicaciones 20 · compras 32 · fin_gastos 4.475 ·
  gan_movimientos 53 / 369 cabezas · logs_auditoria 0.
- Integridad referencial: 0 huerfanos en todas las relaciones probadas. Ganado concilia perfecto otra vez
  (369 = 369 en los 34 potreros; agrupar por coalesce(potrero_destino_id, potrero_origen_id)).
- METODO NUEVO: la proyeccion de inventario al cierre se calcula EXACTAMENTE como el payload —
  sum(mdp.cantidad_utilizada) por producto, filtrando SOLO por movimientos_diarios.aplicacion_id de UNA
  aplicacion. Nunca usar aplicaciones_productos (capa planeada). La conversion cc/g -> /1000 de
  calculosCierreAplicacion.ts es CODIGO MUERTO: enum unidad_medida solo tiene Kilos, Litros, Unidades.
- METODO NUEVO: aplicaciones.costo_total_mano_obra es un SNAPSHOT congelado al cierre, nunca re-derivado
  (fetchDatosReporteCierre.ts:133). Para detectar divergencia: comparar contra sum(registros_trabajo.costo_jornal)
  por a.tarea_id. Son 17 cerradas, 15 cuadran al centavo.
- REFUTADO ESTA CORRIDA (no re-investigar): 'los registros de mano de obra se crearon DESPUES del cierre'.
  Falso — `fecha_cierre` es una fecha TECLEADA por el usuario, no cuando corrio el cierre. La hora real esta
  en aplicaciones_cierre.created_at. Los 199 registros existian y estaban finales antes del cierre, por 23 y
  2 dias, y 0 tienen updated_at posterior. La causa real es que el operador tecleo $50.000 a mano.
- REFUTADO ESTA CORRIDA: 'costo_jornal es una tarifa por jornal'. Es un TOTAL POR REGISTRO — laborCosts.ts:171
  recupera la tarifa como costo_jornal/fraccion_jornal, y sum(costo_jornal*fraccion) no cuadra con ninguna
  aplicacion cerrada.
- REFUTADO ESTA CORRIDA: 'el cierre es el UNICO camino a movimientos_inventario'. Hay 39 Entrada y 12 Ajuste,
  con tres escritores fuera del cierre (NuevoMovimientoModal.tsx:135, PurchaseHistory.tsx:385, NewPurchase.tsx:405).
  El cierre es el unico escritor de 'Salida por Aplicacion'.
- La normalizacion de responsables de la 107 SE SOSTIENE: exactamente 6 grafias, 0 rastro de 'Libardo'.
- CLIMA recuperado: 288/288 el 08-22 y 08-23, contador_congelado 17/90 (bajo desde 19/90). La 103 opero por
  primera vez sobre un incidente real (08-19 y 08-20 marcados cobertura_parcial).

## Corrida 2026-08-24-drenaje-continuacion
- **La firma de escritura de `NewPurchase.tsx` es una herramienta forense, no un detalle.**
  Escribe siempre `compras` → `productos` → `movimientos_inventario` con **~0,5 s** entre la
  primera y la ultima (verificado en las 4 compras de la tabla: 0,67 s / 0,71 s / 0,62 s /
  0,45 s). Ante dos movimientos gemelos, **el que cae dentro de ese medio segundo del INSERT
  de la compra es el documentado; el otro es huerfano**. Asi se corrigio la migracion 118.
  `movimientos_inventario` **no tiene ninguna FK que lo referencie** (comprobado en
  `pg_constraint`), asi que borrar el huerfano no arrastra nada. [corrida: 2026-08-24-drenaje-continuacion]
- **REFUTACION — `registros_trabajo.costo_jornal` YA INCLUYE la fraccion de jornal.**
  Calcular `sum(costo_jornal * fraccion_jornal)` **infla ~40%** y hace parecer que 16
  aplicaciones tienen el costo de mano de obra mal. El calculo correcto es
  `sum(costo_jornal)` a secas, y cuadra al centavo con el snapshot en las 16. No re-abrir
  esto como hallazgo. [corrida: 2026-08-24-drenaje-continuacion]
- **El modulo de Verificacion de inventario NUNCA ha contado nada — es estado conocido, ya
  filado.** `verificaciones_inventario` tiene **1 fila en toda la historia** (`4a595f8c`,
  2026-07-30, «En proceso»), con 223 detalles y `contado = false` en los 223;
  `select count(*) from verificaciones_detalle where contado` es **0 en toda la tabla**.
  Los conteos fisicos que si ocurren entran como movimientos `Ajuste` manuales — y son **los
  unicos 3 de los 160 movimientos con `responsable` NULL**. Esta filado como decision de
  producto; **no volver a reportarlo como hallazgo de datos.** [corrida: 2026-08-24-drenaje-continuacion]
- **Migraciones 110-119 aplicadas y verificadas contra el catalogo vivo el 2026-08-24**
  (ledger `20260824200409` … `20260824222137`). La **109** sigue sin aplicar por el carril:
  `storage.objects` exige propiedad. No re-auditar ninguna. [corrida: 2026-08-24-drenaje-continuacion]

## Corrida 2026-08-27-jueves

### Estados aceptados
- **La reparacion del clima de la migracion 122 SE SOSTIENE — verificada, no re-auditar cada corrida.**
  Distribucion de la estacion Ecowitt al 2026-08-27: **135 `ok` / 25 `cobertura_parcial` / 0
  `contador_congelado`**. CLAUDE.md dice 134/25/0; el +1 es el dia nuevo que el rollup agrega cada
  noche — **usar linea base relativa, nunca el literal**. `reconstruido` no se ha disparado nunca.
  0 valores imposibles en 180 dias, 0 duplicados (station,timestamp), 0 dias sin resumen en 90.
- **Los 100 dias con `lluvia_mm_evento IS NULL` NO son el modo de fallo del backfill en paralelo.**
  Son todos anteriores a la 122: el mas nuevo es 2026-08-25, escrito por el rollup el 08-26 05:15 UTC.
  Ninguno pertenece al conjunto de 36 dias reparados. **La prueba de un backfill sigue siendo
  `lluvia_mm_evento IS NOT NULL`, pero hay que acotarla a los dias efectivamente disparados** — sobre
  la tabla entera marca 100 falsos positivos.
- **Los 4 dias que la 115 dejo sin re-evaluar (2026-08-21/249, 07-09/268, 06-23/272, 08-06/279)
  siguen sellados `ok` y ESO ES CORRECTO.** La posicion del hueco es irrecuperable y un contador
  truncado da cota inferior, no total. **No refilar.**
- **La cobertura del tick del hato (mig 116) NO indica un motor ciego.** `sin_ciclo_reproductivo: 45`
  y `sin_chequeo: 29` sobre 179 asustan, pero por etapa las **35 vacas activas estan al 100%** en
  ambas; los huecos son 24 novillas y 6 terneras, que la regla debe omitir. **Desglosar por `etapa`
  SIEMPRE antes de leer un contador de cobertura como defecto.**
- **El TIMEOUT de `pg_net` a los 5.000 ms no prueba que el endpoint fallo.** Corolario del hecho ya
  ledgereado de que `succeeded` no prueba nada: **`timeout` tampoco prueba lo contrario. La unica
  prueba es el efecto en los datos.**
- **La migracion 119 CERRO la divergencia de Sulcamag.** Quedan **2**, no 3: Naturboro -20,00 y
  TecniFeed Boro +18,69.
- **La migracion 113 (`globalgap_correcciones`) funciona end-to-end con actividad humana real.**
  38 filas, `corregido_por` no nulo en las 38. Caso 2026-08-26 20:37: borrado de 3 `movimientos_diarios`
  + 12 mdp + 23 trabajadores de «Drench agosto», recapturados 20:41-20:51. **Recaptura, no perdida.**
- **La migracion 117 se sostiene**: fronteras limpias (Baja max 9,09 · Media 10,00-28,57 · Alta min 30,00),
  0 mal etiquetadas en 4.200.

### Navegacion
- Columnas que rompen queries escritas de memoria: **`clima_resumen_diario` NO tiene `updated_at`** —
  no hay forma por SQL de saber si un backfill reescribio una fila; usar `lluvia_mm_evento` de testigo.
  `registros_trabajo` usa **`fecha_trabajo`**. `monitoreos` no tiene `gravedad`: son **`gravedad_texto`**
  (ENUM, castear a `::text`) y `gravedad_numerica`. `globalgap_correcciones` usa **`corregido_en`/
  `corregido_por`**. **`v_hato_estado_actual` se une por `animal_id`, NO por `id`.** El ENUM
  `estado_aplicacion` es **`'Cerrada'`**, no `'Cerrado'` — comparar con el literal malo aborta con 22P02.
- **Firma forense del cierre de aplicacion**: `fn_cerrar_aplicacion` (106) escribe todas las
  `Salida por Aplicacion` y la fila de `aplicaciones_cierre` con **el mismo `created_at` al microsegundo**.
  Permite emparejar un cierre con sus movimientos sin ninguna FK.
- **`NuevoMovimientoModal.tsx` no escribe `responsable` ni `factura`** (lineas 134-145). Por eso
  `responsable IS NULL` identifica exactamente las filas de ese modal. **En modo `Ajuste` la cantidad
  tecleada ES el saldo deseado, no el delta** (lineas 126-129).
- **`cron.job` tiene 5 jobs activos** (era 4): 1 clima-sync-wu (*/5) · 2 clima-daily-rollup (15 5) ·
  4 hato-alertas-tick (45 10) · 6 acciones-recomendadas-tick (50 10) · **8 clima-reintento-sin-dato (0 11)**.

### Baselines
| Que | Valor | Corrida |
|---|---|---|
| Deltas 72h | registros_trabajo +38 · mdp +16 · movimientos_inventario +7 (153->160) · movimientos_diarios +4 · fin_gastos +2 · hato_eventos +1 · hato_alertas +1 · **0 en monitoreos, rondas, aplicaciones, compras, productos, fin_ingresos, gan_movimientos y TODAS las hato_ de captura** | 2026-08-27-jueves |
| Dominio | hato_animales 179 (**65 activa**: 35 vaca/24 novilla/6 ternera) · eventos 767 · chequeos 33 / chequeo_vacas 1.479 (ultimo 2026-07-09, **49 dias**) · pesajes 549 (**ultimo 2026-08-12**) · alertas 65 · globalgap_correcciones **38** (eran 0) · monitoreos 4.200/29 rondas · productos 341 · mov_inventario 160 · mov_diarios 161/mdp 777 · aplicaciones 20 (**1 abierta**) · fin_gastos 4.477 · fin_ingresos 232 · gan 369 cabezas · clima_resumen_diario 1.917 · logs_auditoria 0 | 2026-08-27-jueves |
| Integridad | **0 huerfanos en TODAS las relaciones probadas** · 0 duplicados (aplicacion_id,lote_id,fecha) · 0 chapetas duplicadas · 0 provisionales · 0 pesajes duplicados · 0 modulos_acceso invalidos · 0 pendientes de ganado · 0 stock negativo. Sin cambio: 86 monitoreos con ronda_id NULL. Ganado 369 = 369 | 2026-08-27-jueves |
| Inventario | Libro vs stock: **2 divergencias** (Naturboro -20,00 · TecniFeed Boro +18,69). Sulcamag CERRADO. 3 de 160 sin `responsable`. Proyeccion al cierre de la unica aplicacion abierta: los 4 productos POSITIVOS | 2026-08-27-jueves |
| **VIGILAR** | **`hato_pesajes_leche` clavado en 2026-08-12.** Faltan 07-29, 08-19 y 08-26 (miercoles = `dia_pesaje_semanal`): **3 de las ultimas 6 sesiones**. No filado por ser de 1 dia. **Si el 09-02 tampoco entra, son 3 semanas seguidas y merece hallazgo propio** | 2026-08-27-jueves |

### Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| data-integrity/hato/motor-alertas-cobertura-ciega | Los contadores de `hato_alertas_tick_runs` prueban que el motor del hato esta ciego sobre la mayoria del hato | Desglosado por `etapa`: **vaca 35 -> 0 sin chequeo, 0 sin ciclo**. Novillas y terneras aportan el 100% de los huecos, correctamente. Lo unico que sobrevive es `raza`, por otra via, y se filo aparte como P3 | 2026-08-27-jueves |
| data-integrity/clima/evento-null-backfill-fallido | Los dias con `lluvia_mm_evento IS NULL` son el modo de fallo silencioso del backfill en paralelo | Los 100 NULL son anteriores a la 122; ninguno estaba en el conjunto de 36 reparados | 2026-08-27-jueves |
| data-integrity/inventario/ajustes-fabrican-stock | Los 3 `Ajuste` del 08-24 son stock inventado para burlar la guarda de la 106 | **Parcialmente refutada: el mecanismo es real, la acusacion no.** Las 3 traen razon declarada y dejan sobrante (0,76/0,18/0,18), no el minimo justo. **Regla reconfirmada: si la prueba de que una fila es mala sale de la misma fila o de su vecindad temporal, no es prueba.** Se reescribio a lo demostrable: falta `responsable` | 2026-08-27-jueves |

## Archivo
(vacio)


## Estados aceptados (corrida 2026-08-20-jueves)
- **El ganado concilia perfecto y NO hay doble conteo.** `gan_inventario` vs libro de
  `gan_movimientos` confirmados: **0 divergencias en los 34 potreros**, total 369 = 369.
  OJO CON EL METODO: hay que agrupar por `coalesce(potrero_destino_id, potrero_origen_id)` —
  los `traslado_salida` usan SOLO `potrero_origen_id` (11 filas) y agrupar solo por destino
  marca 3 falsos positivos de 131 cabezas en los potreros "General". Linea de tiempo verificada:
  131 (08-10) → 163 (compras) → 401 (conteo fisico de 238 el 08-16) → 369 (08-17, +11 compra
  −43 de la migracion huerfana `ganado_revertir_duplicado_carga_inicial`). Las 131 cabezas de los
  3 "General" son santimp (67) y Supata (19+45), fincas distintas de Escocia — no son duplicados.
  [corrida: 2026-08-20-jueves]
- **El motor de alertas del hato NO esta muerto pese a 11 dias sin generar nada.** Ultima alerta
  creada 2026-08-09; el tick responde `generadas: 0` a diario. Verificado que es correcto:
  `select ... from v_hato_estado_actual where estado='activa' and (fecha_probable_parto between
  current_date-30 and current_date+14 or fecha_secar <= current_date ...)` => **0 filas**. No
  re-investigar salvo que aparezcan vacas en ventana y siga en 0. [corrida: 2026-08-20-jueves]
- **El motor de acciones recomendadas (101/102) esta sano.** 5 corridas, todas por cron a las
  10:50 UTC, la de hoy `estado='ok'` con 9 acciones y 0 rechazos; las anteriores `parcial` con
  1-2 rechazos (el validador anti-invento operando, no un fallo). Las 9 acciones publicadas hoy
  son todas de plantilla+ranuras ligadas a `hecho_id` — 0 texto libre. [corrida: 2026-08-20-jueves]
- **Los 2 huecos de quincenal del hallazgo #26 se llenaron**: `hato_produccion_quincenal` tiene
  2026-07 Q2 (5.938 L) y 2026-08 Q1 (5.564 L), ambas `medido` con `litros_total` NULL como manda
  el CHECK de la 070. 2026-08 Q2 aun no vence. → **UPDATE #26, no refilar.**
  [corrida: 2026-08-20-jueves]
- **Las filas `derivado_mensual` de quincenal COMPARTEN un `fin_ingreso_id` entre Q1 y Q2 del
  mismo mes, y eso es correcto**: son el backfill mensual partido en dos, y `sum(litros_total)`
  de las dos cierra EXACTO contra `fin_ingresos.cantidad` en los 10 meses probados. No es doble
  conteo. Lo seria sumar `fin_ingresos.cantidad` a traves del FK; sumar `litros_total` es lo
  correcto. [corrida: 2026-08-20-jueves]
- **Migraciones 093, 097 y 100 ESTAN aplicadas a produccion.** El root CLAUDE.md dice lo
  contrario, con la advertencia de 097 invertida. Verificado contra el catalogo vivo por
  triangulacion (Data Integrity, Infra, Release + el orquestador): 0 llamadas desnudas a
  es_usuario_gerencia/get_user_role en 82 policies; las 2 RPC multi de 097 existen SECURITY
  INVOKER; 48/53 gan_movimientos con grupo_id. NO re-investigar. [corrida: 2026-08-20-jueves]

## Navegacion (corrida 2026-08-20-jueves)
- **El ref local `main` puede estar RANCIO frente a `origin/main`.** El 2026-08-20 estaba 29
  commits atras (cfae769 vs 8306dbf) y `git show main:<path>` devolvia codigo de 9 dias antes,
  sin fallar. **Regla: arrancar toda corrida con `git rev-parse HEAD main origin/main` y leer por
  `git show HEAD:<path>` si no coinciden.** [corrida: 2026-08-20-jueves]
- Columnas que rompen queries escritas de memoria: `gan_movimientos` **no tiene `potrero_id`** —
  son `potrero_origen_id`/`potrero_destino_id`, y los ajustes y compras usan `potrero_destino_id`
  incluso con delta negativo. `movimientos_diarios_productos` usa **`cantidad_utilizada`** (no
  `cantidad_usada`). `hato_eventos` no tiene `origen` (es `fuente`; `hato_animales` si tiene
  `origen`). `hato_alertas` usa `fecha_programada` (no `fecha_generada`). `hato_correcciones` y
  `acciones_corridas` **no tienen `created_at`** (`acciones_corridas` usa `generado_at`).
  [corrida: 2026-08-20-jueves]
- **El ledger `supabase_migrations.schema_migrations` gano 5 filas el 2026-08-17** (097-100 mas
  `ganado_revertir_duplicado_carga_inicial`, sin archivo). 083-096 y 101-102 siguen aplicadas SIN
  fila. La regla de comparar por NOMBRE y verificar contra el catalogo vivo se confirma otra vez.
  [corrida: 2026-08-20-jueves]
- `cron.job` tiene 4 jobs activos: 1 `clima-sync-wu` (*/5), 2 `clima-daily-rollup` (15 5 * * *),
  4 `hato-alertas-tick` (45 10), 6 `acciones-recomendadas-tick` (50 10). Un `succeeded` en
  `cron.job_run_details` NO prueba que el endpoint hizo algo: el 2026-08-20 las 360 corridas del
  clima fueron `succeeded` y las 71 ultimas devolvieron `{"message":"No data available"}`. La
  prueba real esta en `net._http_response.content`. [corrida: 2026-08-20-jueves]

## Baselines (corrida 2026-08-20-jueves)
| Deltas 10 dias (08-10 → 08-20) | hato_pesajes_leche **+173** (376→549, backfill de jul + 08-05 y 08-12) · gan_movimientos +27 (26→53) · movimientos_diarios +16 (140→154) · mdp +64 (693→749) · hato_eventos +10 (756→766) · fin_gastos +10 (4.464→4.474) · fin_ingresos +2 (230→232) · quincenal +2 (80→82) · **monitoreos 0, rondas 0, chequeos 0, movimientos_inventario 0, compras 0, aplicaciones 0** | 2026-08-20-jueves |
| Integridad referencial | **0 huerfanos en todas las relaciones probadas** (md↔aplicaciones, mdp↔md, mdp↔productos, md↔lotes). 0 mdp con cantidad invalida · 0 md con fecha futura · 0 gastos futuros (bug UTC no reaparecio) · 0 gastos/ingresos nuevos sin `created_by` · 0 gastos en estado != Confirmado · 0 productos con stock negativo · 0 movimientos ganado pendientes. Sin cambio: 86 monitoreos con ronda_id NULL (#7) · 1 md fuera de ventana (#24) · 3 divergencias libro-vs-stock, identicas (#29: Sulcamag −8.000, Naturboro −20, TecniFeed Boro +18,69) · 2 eventos post-salida · verificacion de inventario del 2026-07-30 sigue abandonada, 223 detalles / 0 contados | 2026-08-20-jueves |
| Clima | **Sync CAIDO al momento del barrido**: ultima lectura 9,1 h (2026-08-19 21:05 Bogota), 71/71 respuestas `No data available` en 12 h, cron OK. Ayer 164/288 lecturas (57%) con hueco de 7 h. `contador_congelado` **19/90 (21,1%) y 8/30** — la memoria de Infra lo tiene como «plano 5/30 (17%), no refilar»; **subio, conviene que Infra lo re-mida** | 2026-08-20-jueves |
| Conteos de dominio | hato_animales 179 · hato_eventos 766 · partos 300 · chequeos 33 / chequeo_vacas 1.479 (ultimo 2026-07-09, 42 dias — dentro del intervalo normal, no es hallazgo) · pesajes 549 (ultimo 2026-08-12; falta la semana del 07-29 y la del 08-19) · quincenal 82 · alertas 64 (ultima creada 08-09) · hato_correcciones 10 (eran 0) · monitoreos 4.200 / 29 rondas (ultima 2026-07-29, 22 dias — ambar en SaludDatos, rojo a los 28) · productos 341 · movimientos_inventario 155 · movimientos_diarios 154 / mdp 749 · gan_movimientos 53 / gan_inventario 34 potreros / **369 cabezas** · acciones_corridas 5 / acciones_recomendadas 38 | 2026-08-20-jueves |

---

## Corrida 2026-08-31-lunes

**Baselines** (deltas vs `2026-08-27-jueves`)

| Que | Valor |
|---|---|
| Dominio | hato_animales 179 (65 activa) · eventos 767 (=) · chequeos 33 / chequeo_vacas 1.479 (ultimo 2026-07-09, **53 dias**) · **pesajes 601 (+52, ultimo 2026-08-26 — la alerta VIGILAR se RESUELVE)** · quincenal 82 (=) · alertas 65 (=) · hato_correcciones 10 · globalgap_correcciones **51** (+13) · **monitoreos 4.244 (+44) / 30 rondas (+1: Ronda 30, 2026-08-26→28)** · productos 341 · mov_inventario **161** (+1) · mov_diarios 164 / mdp 789 · aplicaciones 20 (2 abiertas) · compras 32 (=) · **fin_gastos 4.477 (SIN CAMBIO en 4 dias)** · fin_ingresos 232 (=) · registros_trabajo 2.787 · gan 369 cabezas · clima_resumen_diario 1.920 · logs_auditoria 0 |
| Integridad | **0 huerfanos en TODAS las relaciones probadas** · 0 duplicados en Ronda 30 · 0 chapetas duplicadas · 0 provisionales activas · 0 partos <270 dias · 0 stock negativo · 0 gastos futuros/no-Confirmado · **ganado 369 = 369, 0 divergencias en 34 potreros**. Sin cambio: 86 monitoreos con ronda_id NULL (#7, ACEPTADO) · 1 md fuera de ventana (#24, ACEPTADO) |
| Inventario | Libro vs stock: **2 divergencias, identicas** (Naturboro −20,00 · TecniFeed Boro +18,69) — #29 sin cambio |
| Clima | Sync SANO (ultima lectura 0,01 h, 292 en ventana, 0 duplicados station+timestamp). **137 `ok` / 26 `cobertura_parcial` / 0 `contador_congelado`**. **1 dia sin resumen en 90: 2026-08-28** (filado) |

**Estados aceptados / confirmados**
- **La ronda de inventario (124-132) corrio su primer ciclo completo y esta SANA.** 1 ronda `2026-08-01`,
  `es_linea_base=true`, abierta 08-28 23:14Z, cerrada 08-29 12:46Z, 195 productos en alcance, 1 excepcion resuelta,
  1 reporte, 2 avisos idempotentes. **Los 195 del alcance NO son un hueco de cobertura**: `fn_ronda_abrir` congela
  `productos WHERE cantidad_actual > 0` (126:416-426) — los 33 activos que quedan fuera tienen saldo 0.
  **Incluye productos `activo=false` A PROPOSITO** (mismas lineas). No re-investigar ninguna de las dos cosas.
- **El aviso `mes_omitido:2026-08` del 08-29 NO es falsa alarma** pese a lo que sugiere el nombre de la clave: se
  disparo con la ronda `en_curso` (cerro 46 min despues) y el texto que manda es «La ronda de agosto **no se ha
  cerrado**» (`tick.ts:277`), que era cierto. **Refutado antes de filar — no re-abrir.**
- **`hato_alertas`: los estados reales son `descartada` (63) | `confirmada` (2)** — corrige la nota que decia
  «descartada | enviada». Las 2 `enviada` de la corrida previa se respondieron.
- **RESOLUCION #49 (cerrado esta corrida):** `verificaciones_inventario` en 1 fila y `verificaciones_detalle` en 223
  con `contado=false` es el estado **CORRECTO y congelado**, no un sintoma. La 124 rotulo la fila `Rechazada`; la 128
  hizo `DROP FUNCTION aplicar_ajustes_verificacion`. **No re-filar ninguna variante de «la verificacion de inventario
  nunca conto nada».**

**Navegacion (nuevo)**
- **`clima_resumen_diario.station_id` lleva un ESPACIO AL FINAL**: `'84:1F:E8:35:D8:73 '`, longitud 18. Viene del
  secreto `ECOWITT_MAC`. Consistente en todas las tablas, asi que hoy no rompe nada — pero **cualquier predicado
  escrito de memoria sin el espacio devuelve 0 filas EN SILENCIO.**
- **El sync en vivo escribe timestamps con segundos != 0 y el backfill de la History API con `:00` exactos.** Es la
  huella forense para distinguir un dia en vivo de uno backfilleado sin ninguna columna extra — y es tambien la causa
  de que el `UNIQUE(station_id,timestamp)` no atrape los duplicados (filado).
- **Un dia que falla en el reintento del clima NO deja linea en los logs.** `backfillUnDia` devuelve `{ok:false,error}`
  y el llamante solo lo mete en el array de respuesta. **Si un dia candidato no aparece en los logs con resultado
  propio, FALLO** — es la unica forma de detectarlo. Filado.
- Columnas que rompen queries escritas de memoria: `rondas_inventario` usa **`periodo`** (`date`, dia 1 del mes) y
  `abierta_en`/`cerrada_en`, NO `mes`/`anio`/`fecha_apertura`; `rondas_inventario_alcance` no tiene `id` (PK compuesta);
  `rondas_avisos` se identifica por **`clave`** (`mes_omitido:AAAA-MM`), sin `id`; `hato_alertas_tick_runs` usa
  `ejecutado_at`, no `created_at`.

**Cambios de vigilancia**
- **RETIRAR la alerta VIGILAR de `hato_pesajes_leche`**: la sesion del 2026-08-26 entro con 52 pesajes.
- **NUEVO VIGILAR — `hato_chequeos` clavado en 2026-07-09, 53 dias.** El modulo es bimensual, sigue en ventana, pero
  es el intervalo mas largo registrado. **A los 65 dias merece hallazgo propio.**
- **NUEVO VIGILAR — `fin_gastos` sin una sola fila nueva en 4 dias** (4.477 el 08-27 y el 08-31), contra un ritmo
  historico de ~10 por semana. No es defecto de datos; si sigue plano el jueves, es senal para Usage Analytics.
- **NO se filo por el cupo de 12**: la fila historica de `rondas_excepciones` dice 3 donde la realidad fue 150 kg
  (P3, `datos`). Su SQL exacta quedo dentro del hallazgo de «sin unidad de medida», PARTE B.


## Corrida 2026-09-03-jueves

### Baselines (deltas vs 2026-08-31-lunes)
| Que | Valor |
|---|---|
| Dominio | hato_animales 179 · eventos 767 (=, ultimo 08-24) · chequeos 33 / chequeo_vacas 1.479 (**ultimo 2026-07-09, 56 dias**) · pesajes 601 (=, ultima fecha 2026-08-26) · quincenal 83 (+1) · alertas 66 (+1, generada hoy) · hato_correcciones 11 (+1) · **globalgap_correcciones 115 (+64)** · monitoreos 4.244 (=) / 30 rondas · productos 341 · mov_inventario 161 (=) · mov_diarios 166 (+2) / mdp 797 (+8) · registros_trabajo 2.801 (+14 neto, 45 creados / 31 borrados) · aplicaciones 20 (2 abiertas) · compras 32 (=) · fin_gastos 4.479 (+2) · fin_ingresos 233 (+1) · gan_movimientos 53 (=) · clima_resumen_diario 1.923 · acciones_corridas 19 / acciones_recomendadas 91 · logs_auditoria 0 |
| Integridad | 0 huerfanos en TODAS las relaciones probadas · 0 duplicados (app,lote,fecha) · 0 stock negativo · 0 fechas futuras · 0 chapetas duplicadas · 0 provisionales · 0 pesajes duplicados. Sin cambio: 86 monitoreos con ronda_id NULL · 1 md fuera de ventana · 2 eventos post-salida · 1 chequeo vacio |
| Inventario | Libro vs stock: **2 divergencias identicas** (Naturboro -20,00 · TecniFeed Boro +18,69). Proyeccion al cierre de «Drench agosto» (23 md, 08-04 -> 09-01): los 4 productos POSITIVOS, minimo 0,95 L |
| Clima | Sync SANO (ultima lectura 1 min, 288 en 24h, 0 duplicados). **2026-08-28 sigue ausente tras 6 reintentos diarios**; lecturas_count>288 sigue en 08-27 (349) y 08-29 (311) y **NO se propago** |

### Estados aceptados
- **Los 64 `globalgap_correcciones` del 2026-09-01 son RECAPTURA, no perdida.** 6 md + 20 mdp + 34 mdt
  borrados 13:13-14:32 por el usuario 6b80a109 sobre «Drench agosto», y **los conteos recapturados
  coinciden EXACTO** (20 mdp / 34 mdt para las 5 fechas del lote de las 13:00). Mismo patron ya
  ledgereado del 2026-08-26. **Metodo para verificar una recaptura: sumar np/nt de los md nuevos por
  fecha contra los conteos borrados en `globalgap_correcciones`, no confiar en el delta neto.**
- **El motor de alertas del hato genero su primera alerta en 25 dias y es CORRECTA.** PACIENCIA #101:
  servicio 2025-12-17 + 9 meses = parto 2026-09-17, disparada 14 dias antes, con `secado_real`
  2026-08-11 coherente. No es alerta sobre dato rancio.
- **`num_vacas_ordeno` NULL en `hato_produccion_quincenal` es lo NORMAL: 72 de 83 filas.** No filar.

### Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| data-integrity/labores/registros-trabajo-duplicados | Los 10 grupos duplicados de (fecha_trabajo, empleado, tarea) son doble registro de la recaptura del 09-01 | Refutada al incluir `lote_id`: **0 grupos duplicados sobre (fecha, empleado, contratista, lote, tarea) en TODA la tabla**. Los 10 son la misma persona en lotes distintos el mismo dia, que es el modelo correcto. **La clave de duplicado de `registros_trabajo` incluye `lote_id` y `tarea_id`, siempre.** Lo que SI sobrevivio, por otra via, es la suma diaria >1,0 jornal — filado aparte | 2026-09-03-jueves |
| data-integrity/acciones/recomendadas-rancias-acumuladas | Las 83 acciones con `caducada_at IS NULL` de 18 corridas se le muestran a Gerencia | Refutada leyendo el consumidor: `useAccionesRecomendadas.ts:117-124` filtra `.eq('corrida_id', corridaVigente.id)` ademas de `.is('caducada_at', null)`. Las filas viejas nunca se renderizan | 2026-09-03-jueves |

### Navegacion
- **`fraccion_jornal` es un ENUM de texto**: para sumarlo hay que castear `fraccion_jornal::text::numeric`.
  Un `::numeric` directo aborta.
- **`acciones_recomendadas` NO se borra cada madrugada** pese a lo que sugiere el CLAUDE.md raiz sobre
  la 101. Se acumula (91 filas / 19 corridas) y el aislamiento lo da `corrida_id` en el consumidor.
- **`rondas_avisos` guarda los avisos de cadencia con `ronda_id` NULL** (`mes_omitido:2026-08`,
  `recordatorio:2026-09`); solo `reporte_cierre:<uuid>` lo lleva. Contar avisos por `ronda_id` subestima.
- El `content` de `net._http_response` para `clima-reintento-sin-dato` viene **NULL**, no vacio.

### Cambios de vigilancia
- **NUEVO VIGILAR — `hato_chequeos` clavado en 2026-07-09 lleva 56 dias.** Umbral fijado el 08-31: 65
  dias; **vence el 2026-09-12.**
- **`hato_pesajes_leche`: la sesion del miercoles 2026-09-02 aun no entra**, pero las dos anteriores se
  capturaron juntas el 08-29 con 3 dias de retraso. **No filar antes del lunes 09-07.**

## Corrida 2026-09-04-viernes (drenaje) — clima

**Navegacion**
- **El bucle de candidatos del reintento de clima descarta `r.ok === false` en silencio —
  CONFIRMADO en el codigo y en los logs (PR #195).** `handleClimaReintentoSinDato` mete `r.error`
  en el array `resultados` del cuerpo HTTP, que `pg_net` tira (`content = NULL`, timeout 5.000 ms).
  **La firma para detectarlo: contar los candidatos que anuncia la linea `N dia(s) candidato(s)`
  contra las lineas de resultado individuales. Si sobran candidatos, los que faltan fallaron.**
  El 2026-09-04: 4 anunciados, 3 con linea.
- **El backfill MANUAL si registra sus fallos** (`clima.tsx:625`, `console.warn`). **La asimetria
  entre los dos bucles es la prueba de que el silencio del automatico es defecto, no diseno.**
- **`DIAS_REINTENTO_SIN_DATO = 21`** (`clima.tsx:692`). Un dia sale de la ventana de recuperacion
  21 dias despues. Para 2026-08-28 el corte es **2026-09-18**.

**Estados aceptados**
- **2026-08-28 sigue ausente tras SIETE reintentos** (08-29 … 09-04, todos `succeeded`,
  `return_message = "1 row"`). El arreglo de codigo esta en PR #195, **sin desplegar**. La
  recuperacion del dia es **paso humano** (endpoint de escritura) y vence el 2026-09-18.
- **`reconstruido` se disparo por PRIMERA VEZ el 2026-09-03** (`lluvia_confianza =
  'reconstruido'`, `lluvia_total_mm = 0.00`, `lluvia_mm_evento = 0.00`, 288 lecturas). **La
  memoria anterior decia «`reconstruido` no se ha disparado nunca» — ya no es cierto.** Es la
  regla de las tres senales de la 122 operando como se diseno, no un defecto.

**Baseline clima al 2026-09-04 11:27 UTC**
Sync SANO (lectura de hace 2 min, 200/`synced:1` cada 5 min) · **1 solo dia sin fila en los
ultimos 90: 2026-08-28** (sin cambio desde el 08-31) · 08-27 sigue en 349 lecturas y 08-29 en
311, o sea `lecturas_count > 288` **vigente y sin propagarse**.

## Corrida 2026-09-07-lunes
- **Baselines**: hato_animales 179 · eventos 768 · chequeos 33 / chequeo_vacas **1.479 (ultimo chequeo 2026-07-09, 60 dias)** · pesajes 601 (ultima fecha 2026-08-26) · **hato_alertas 103 (+37)** · monitoreos 4.244 / 30 rondas · productos 341 · aplicaciones 21 · registros_trabajo 2.839 · fin_gastos 4.479 · clima_resumen_diario 1.927 · logs_auditoria 0.
- **Integridad**: 0 huerfanos en 19 relaciones. Libro vs stock: **1 sola divergencia** (TecniFeed Boro +18,69); **Naturboro CERRADA** (eran 2). Los 2 cierres nuevos cuadran a 0,0000 en los 8 productos.
- **REFUTADO — `data-integrity/hato/motor-alertas-hambriento`**: el motor NO esta hambriento, es **BIMODAL**. `dias_rechequeo_due=60` sobre un chequeo que es evento de hato entero hace vencer a las ~40 vacas el mismo dia: 0 alertas durante 58 dias y el hato completo el 59. El tick del 09-07 genero **36** alertas / **108** mensajes. Los ceros del #68 y el alud son el MISMO defecto.
- **`hato_alertas` estados reales**: `descartada|confirmada|enviada|respondida`. **El escalamiento SI ha disparado**: 46 de 103 con `escalada_at`, **45 el mismo dia (2026-08-04)**.
- **Navegacion**: `hato_alertas` no tiene `mensaje` ni `creada_en` (es `created_at`); `hato_alertas_envios` usa `enviado_at`; `hato_alertas_tick_runs` usa `ejecutado_at`. **Tres tablas de la misma familia, tres nombres de fecha distintos.**
- **Firma forense de una tormenta de alertas**: los 108 envios comparten `enviado_at` al MILISEGUNDO — el bucle de `hato-alertas-tick.ts:428-429` no tiene ni pausa ni lote.
- **`regla_clave` de rechequeo es `rechq:{animal_id}:{ultimo_chequeo_fecha}`** — anclada al ultimo chequeo, no a hoy. Por eso no se repite al dia siguiente, **pero si entera 60 dias despues de cada chequeo nuevo**.
- **VIGILAR 2026-09-12**: `hato_chequeos` clavado en 2026-07-09 (umbral 65 dias).
- **NO FILAR**: `hato_pesajes_leche` del 2026-09-02 esta dentro del ritmo de captura observado; lo cubre el hallazgo de captura por foto. El unico CHECK sin validar de la base es `realtime.messages_payload_exclusive`, tabla de plataforma — no es nuestro.

---

## Corrida 2026-09-10-jueves (ventana de 72 h)

### Linea base de deltas (desde 2026-09-07 11:00Z)
`hato_tratamientos` **0 → 28** (la tabla estrena uso real: 9 backfill del chequeo de julio + 19 de la
ronda del 09-09) · `hato_chequeos` 33→34 (**2026-09-08; rompe la vigilancia de los 65 dias, intervalo
real 61 — NO filar**) · `hato_chequeo_vacas` 1.479→1.498 · `hato_eventos` 767→783 (+16, todos `servicio`
salvo 1 `secado_real`) · `hato_alertas` 103→118 · `fin_gastos` 4.479→4.519 · `fin_transacciones_ganado`
94→95 · `gan_movimientos` 53→54 · `monitoreos` 4.244 (=) · `movimientos_inventario` 165 (=, ultimo
2026-09-05) · `movimientos_diarios` 171 / `mdp` 802 (=) · `compras` 32 (=) · `registros_trabajo` 2.839 (=)
· `hato_pesajes_leche` 601 (**=, ultima fecha 2026-08-26 — 15 dias, dos miercoles perdidos**) ·
`informes_visita` 1 (=) · `logs_auditoria` 0.
**`movimientos_inventario`, `movimientos_diarios*`, `compras`, `monitoreos`, `rondas_*` y
`registros_trabajo`: CERO escrituras en la ventana** — el barrido GlobalGAP de este jueves no tenia nada
que mirar.

### Como se mide un chequeo por FOTO: eventos derivados, NUNCA filas escritas
El 2026-09-08 escribio 19 filas correctas y **0 eventos**. Ningun conteo de filas muestra eso.
**PERO OJO — esta corrida lo filo como P1 y el verificador lo REFUTO**: cero eventos era la respuesta
CORRECTA (ninguna de las 19 vacas pario en la ventana; las 19 ya tenian su `parto` en la fecha exacta que
el chequeo reporta). Ver el ledger de refutaciones en `_compartida.md`. **La metrica sigue siendo util
como senal; no es por si sola un defecto.** Antes de filar: comprobar `ultima_cria_raw` contra
`max(hato_eventos.fecha where tipo='parto')` por animal, y `max(ultima_cria)` de la ronda.

### Deteccion barata de una transposicion de fecha, en cualquier tabla
Comparar la distribucion de dia-del-mes de la ventana contra la historica:
`count(*) FILTER (WHERE extract(day FROM fecha)=N) / count(*)`, por grupo.
Dio **73,3% (11/15) en la ventana contra 3,2% (13/412) historico**, con el resto de dias plano (4-36).
**Guardar esta consulta.** Y la prueba que de verdad cierra el caso no es estadistica sino biologica:
MARIPOSA #120 quedaba servida **11 dias post-parto** contra `dias_espera_voluntaria_post_parto = 90`.

### NO se puede voltear una fecha automaticamente
En el mismo lote de 15, PIRINOLA (2026-08-01) y ELECTRA (2026-08-11) son plausibles tal como estan, y las
tres filas con `pajilla_uso_id` (ELECTRA, MONZA, AMAPOLA) tienen fecha sana. La correccion exige el papel
de Martha, fila por fila.

### La chapeta 192 la comparten dos animales y NO es un duplicado
GRANADA (`vendida`) y GALLETA (`activa`) — reciclaje legitimo bajo el indice parcial de la 066.
`v_hato_estado_actual` devuelve las DOS filas, asi que **un JOIN por `numero` sobre esa vista duplica.
Unir siempre por `animal_id`.** Duplicados entre activas: ninguna.

### Otros hechos de la ventana
- **La migracion 141 esta APLICADA** (ledger `20260909130404`), contra lo que dice el `CLAUDE.md` raiz.
  `pg_get_functiondef` confirma la rama `peso_total_kg` viva en `fn_crear_movimiento_pendiente_ganado`.
- **Ganado concilia: 357 = 357** (`gan_inventario` contra la suma de deltas confirmados). Bajo de 369 por
  la venta de 12 cabezas del 09-09.
- **`hato_tratamientos` estreno con 2 duplicados de 28**, y confirma la brecha que la 138 dejo escrita:
  el patron es capturar por Telegram y volver a capturar por web horas despues (CAMILA #154 y ELECTRA
  #117, las cuatro filas con `fecha_inicio=2026-09-09`). No filado por volumen; **vigilar si 2/28 sube**.
- **Solo 6 de 28 tratamientos tienen paso de seguimiento** — y el paso es OPCIONAL por diseno
  (`fn_hato_registrar_tratamiento`, `p_fecha_proximo_paso DEFAULT NULL`; sin paso el tratamiento nace
  `completado`). **22 sin paso NO es un defecto. No refilarlo.**
- Clima SANO al 2026-09-10 11:00Z: ultima lectura hace 3 min; 90 dias con `ok:83 / cobertura_parcial:5 /
  reconstruido:1 / contador_congelado:0`; 1 solo dia sin resumen en 90 (el 2026-08-28, ya filado).
- 0 stock negativo en `productos`.
- **Tres respaldos nuevos rompen la convencion de nombre**: `respaldos.backup_20260908_jerico_merge`,
  `backup_20260908_martha_dup`, `backup_20260909_cuca_cuna_fechas` usan fecha en vez del numero de
  migracion (`backup_NNN_*`). Salen de sesiones de arreglo en vivo, no de migraciones. **Decidir si la
  convencion admite las dos formas.**
- **`animales_sin_raza` = 176 de 179** segun el resumen del tick, mientras el hallazgo #56 habla de 35
  vacas. **O el contador mide otra cosa o el numero crecio mucho — verificar antes de tocar #56.**

## Corrida 2026-09-14-lunes

### TÉCNICA NUEVA Y ES LA QUE PRODUJO UN P1: emparejar `storage.objects` contra la tabla de dominio por proximidad temporal
El pipeline de foto del hato escribe la fila de dominio **~30-60 s** después del objeto en
Storage (control positivo: 2 objetos el 2026-09-08 22:21:51/22:24:32 → 19
`hato_chequeo_vacas` a las 22:25:00). **Una carga sin fila dentro de esa ventana es un
intento perdido.** Más barata y más concluyente que leer logs, y **funciona
retroactivamente sobre meses**, que es lo que los logs de 24 h no permiten.
**PERO — y el verificador lo refutó a medias:** `/hato/chequeo/foto` es una ruta de
**preview** por contrato, y la escritura solo ocurre al pulsar Aprobar
(`/hato/chequeo/commit`). Así que «foto sin filas» es **también** la firma de un humano que
subió y se fue. **La técnica detecta el síntoma; no distingue la causa.** No escribir
«el sistema descarta» sin una fila de `hato_capturas_foto` que lo diga.

### DENOMINADORES: dos agentes dieron dos números y los dos estaban mal
El roster de un chequeo real **no es solo vacas**: el 2026-07-09 fue `vaca=36 + novilla=3
= 39`. Activos: `vaca=35, novilla=24, ternera=6` (65 en total). El chequeo del 09-08 tiene
19. **La comparación correcta es 19 contra ~39**, no contra 35 ni contra 65.
Los chequeos son **BIMENSUALES** (09-08, 07-09, 04-29, 02-25…), así que una ronda perdida
cuesta dos meses. El **pesaje sí es SEMANAL en miércoles** (`hato_config.dia_pesaje_semanal
= {"iso":3}`, y las 12 últimas fechas son miércoles a 7 días) — **la afirmación de que la
planilla es mensual es falsa y ya se refutó.**

### `pg_stat_user_tables.n_tup_del` detecta un borrado fuera de banda en una tabla append-only
Así se vio que `rondas_avisos` tiene `n_tup_ins=4, n_tup_del=2, n_live_tup=2` sin un solo
`.delete()` en todo el repo. **Correrlo cada corrida sobre las tablas que el diseño declara
append-only** (`rondas_avisos`, `hato_eventos`, `hato_pajillas_uso`,
`globalgap_correcciones`, `hato_correcciones`). Cuesta una consulta. **Prueba que hubo
borrados, NO cuáles** — por eso ese hallazgo va con Confianza Media.

### Estados verificados — no re-auditar
- **Migraciones 148 y 149 CONVERGIDAS.** 148: de 2.694 `registros_trabajo` con
  `empleado_id`, **0** con `valor_jornal_empleado` NULL y **0** que no reconstruyan
  `costo_jornal/fraccion_jornal` con tolerancia 1. 149: la guarda vive en el cuerpo de
  `auto_create_registro_trabajo_from_movimiento`, pero **0 escrituras desde el 09-13**, así
  que sigue sin ejercitarse.
- **`exceso_jornal` subió de 42 a 49.** Los 7 nuevos son todos de `fecha_trabajo=2026-09-10`,
  creados el 09-12 16:46-16:50, lote 1. Piedra Paula, **$447.013**. Filado aparte de #95 a
  propósito: es el único subconjunto resoluble de memoria.
- **`hato_capturas_foto` en 0 filas es CORRECTO, no un defecto de la 146**: no ha habido
  ninguna carga a ningún bucket desde que se aplicó (09-13). **No filarlo como «la 146 no
  funcionó».**
- Integridad referencial: **0 huérfanos en 15 relaciones**, 0 chapetas duplicadas,
  0 pesajes duplicados, **0 tratamientos duplicados (bajó de 2/28)**, 0 stock negativo.
- Inventario libro-vs-stock: **1 sola divergencia** (TecniFeed Boro −18,69), idéntica al
  09-07. Sin regresiones.
- Clima estructuralmente sano: 0 duplicados, distribución 90 días `ok:79 /
  cobertura_parcial:7 / reconstruido:2 / **contador_congelado:0**` — la 122 se sostiene.

### Navegación
`hato_capturas_foto` usa **`creado_en`**, no `created_at`. `registros_trabajo` **no tiene
`created_by`** (es `registrado_por`). `v_hato_pajillas_stock` **no tiene
`cantidad_disponible`**. `hato_alertas_tick_runs` usa **`ejecutado_at`**.
`telegram_alertas_suscripciones` usa **`alerta_clave` texto**, no FK.

### Vigilancia
- **RETIRAR** la vigilancia de los 65 días sin chequeo: el del 09-08 la cerró. **Sustituirla
  por la COBERTURA**: si el próximo chequeo tampoco completa el roster, es patrón.
- **NUEVO**: `monitoreos` congelado en 4.244 filas / última fecha 2026-08-28. Ámbar a los
  22 días, rojo a los 28. Dentro del intervalo histórico — **no filar todavía**.
- **NUEVO**: `movimientos_inventario` congelado desde 2026-09-05. Umbral útil ~20 días.
- **FECHA DURA 2026-09-18**: vence la ventana de recuperación del día de clima 2026-08-28.

## Corrida 2026-09-17-jueves

### REFUTADOS / CORREGIDOS ESTA CORRIDA (ledger)
| Huella | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| `data/clima/estacion-muda-nadie-avisa` | «29 h sin lectura y NADA avisa a un humano» -> P1 | El Tablero General (`Dashboard.tsx:100` -> `ClimaCard.tsx:132`) muestra «Sin dato reciente del clima». Y ~27 h iguales el 27-28 de agosto. **Bajo a P3** | 2026-09-17-jueves |
| `data/labores/anio-2025-costo-fantasma` | El error de ano «inventa un costo fantasma de 2025» | `calculosCostoKg.ts:46` `ANO_MIN_LOTE=2026` y `:274` cae a nivel finca para todo ano anterior. Las 7 filas se leen en una rama que nunca las usa. El hecho quedo MAS probado; el impacto es 2,1% del lote | 2026-09-17-jueves |
| `data/hato/pesaje-nadie-intento-22-dias` | «Nadie intento subir» en los 22 dias | `hato_capturas_foto` se aplico el 09-13. Solo cubre 1 de los 3 miercoles | 2026-09-17-jueves |

### METODO QUE ME FALTO Y HAY QUE APLICAR SIEMPRE
**Seguir la FK antes de filar.** Fila el error de ano con tres patas circunstanciales
(vecino 37 s despues, lote gemelo, aislamiento temporal) cuando la prueba decisiva estaba a
un join: `tareas.created_at` = 2026-09-03 para la tarea «Drench Septiembre», lo que hace
2025 **fisicamente imposible**. Ademas una de mis patas era erronea: la fila de DAVID es de
OTRA tarea (`416e4773`, «Otras actividades»), no de la misma.
Regla: **antes de filar un hallazgo de datos, preguntar que tabla padre haria imposible la
lectura inocente.**

### TECNICA CONFIRMADA — detectar un ano tecleado mal
Agrupar por `created_at`, buscar un lote que comparta cuadrilla+lote con su vecino pero
difiera un ano exacto, y comprobar AISLAMIENTO (`select fecha, count(*)` en +-6 semanas).
Un backfill legitimo trae vecinos; un error de ano no tiene ninguno. **La migracion 149 NO
lo detecta**: suma por `fecha_trabajo` y la fecha equivocada queda legal (7 filas a 1.0).

### LA GUARDA DE UNA COLUMNA NUEVA NO SE HEREDA DE SU VECINA
`clima_resumen_diario`: la lluvia esta protegida por `lluvia_confianza`; `horas_sol_duracion`
(mig 151) **no consulta esa senal en absoluto** — su unico guard es `COUNT(radiacion_wm2)=0`,
que cuenta lecturas que EXISTEN, no cobertura. Con 11 lecturas nocturnas escribe 0,00.
Sonda barata al auditar cualquier agregado diario nuevo:
`select ... where <col_nueva> is not null and lecturas_count < 240`.

### ESTADOS ACEPTADOS
- La 2a fila de `hato_capturas_foto` (09-16, `ok`, 42 filas) **no es fantasma**: es la prueba
  QA revertida a `respaldos.backup_qa_test_chequeo*`. Antes de filar «dice ok y no hay
  filas», mirar `respaldos`.
- `estado` NULL en `hato_chequeo_vacas` es NORMAL (29/34, 34/39, 36/40 historicamente).
- El chequeo del 09-08 **ya no esta corto**: Santiago lo recapturo el 09-15, 19 -> 34 filas.
- La migracion 149 se ejercito por primera vez y **aguanto**: 0 grupos (fecha, persona) > 1.0
  desde el 09-13. El conteo historico en exceso bajo de 49 a 42.

### BASELINE 2026-09-17 (ventana desde 09-14 11:00Z)
`hato_eventos` 792 (+7) · `hato_chequeos` 34 (=) · `hato_chequeo_vacas` 1.513 (+34) ·
`hato_pesajes_leche` 601 (=, ultima fecha 2026-08-26) · `hato_tratamientos` 27 (+1) ·
`hato_alertas` 123 (+4) · `hato_capturas_foto` 2 (+2) · `movimientos_inventario` 165
(**congelado desde 09-05**) · `movimientos_diarios` 175 (+2) · `monitoreos` 4.244
(**congelado, ultima fecha 08-28, 20 dias — umbral rojo 28 = 25-sep**) ·
`registros_trabajo` 2.920 (+15) · `fin_gastos` 4.534 (=) · `clima_resumen_diario` 1.937.
Integridad: 0 huerfanos en 11 relaciones, 0 stock negativo, 0 chapetas duplicadas activas.

## Corrida 2026-09-21-lunes

### Estados aceptados (nuevos)
- **La migración 158 está VIVA, verificada contra el dato y no contra el ledger**: 2026-09-16 (11 lecturas) y 2026-09-17 (189) tienen `horas_sol_duracion IS NULL`; todos los días con ≥240 llevan valor. **ESCO-108 cerrado. NO re-auditar `horas_sol_duracion`** — lo abierto son sus columnas hermanas (ESCO-116).
- **ESCO-110 NO regresó**: `registros_trabajo where fecha_trabajo < current_date - 120 and created_at > '2026-06-01'` → **0 filas**. Guardar esa consulta: es la sonda barata de la clase «año tecleado mal».
- **La migración 149 aguanta**: 0 grupos nuevos (fecha, persona) > 1,0 jornal; el más reciente es 2026-08-26, anterior a la guarda.
- **Las 2 cargas `ocr_fallo` de pesaje del 2026-09-20 04:59 NO son defecto de tubería**: el `detalle` nombra la causa real y 90 s después el usuario cargó bien por la ruta correcta. Es la 146 haciendo su trabajo.
- **`cron.job` tiene 5 jobs, todos `active`** (1 clima-sync-wu, 2 clima-daily-rollup, 4 hato-alertas-tick, 8 clima-reintento-sin-dato, 9 ronda-inventario-tick). El jobid 6 ya no existe: la 156 se sostiene. **5/5 es el estado sano; la línea base vieja de 6/6 está superada.**

### Navegación (nueva)
- **`hato_capturas_foto` tiene `tipo_check` acotado a `('pesaje','chequeo')`** — la instrumentación de la 146 **no puede** cubrir una tercera ruta sin DDL. `periodo_pesaje` exige anio+mes sólo cuando `tipo='pesaje'`. `origen_check` es `('web','telegram')`. **No tiene `error_mensaje`: el texto vive en `detalle`.** Tampoco tiene `fecha` poblada (NULL en las 5 filas).
- **Hay TRES rutas de carga por foto del hato, no dos**: `hato-pesajes-fotos` (13), `chequeos-fotos` (10) y **`hato-liquidaciones-fotos` (13)**, esta última servida por `hato-produccion-quincena-foto.ts` y **sin instrumentar** (ESCO-115). Al auditar cobertura, **enumerar `storage.objects` por `bucket_id`, nunca asumir dos rutas.**
- **`hato_produccion_quincenal` empuja la venta de leche a Finanzas** (`fin_ingreso_id` NOT NULL) y no aparece en ningún conteo de la familia `hato_*` de captura. Añadida a la línea base.
- **Un pico de `hato_chequeo_vacas` sin fila nueva en `hato_chequeos` es una RECAPTURA**, no un chequeo nuevo: `fn_hato_commit_chequeo` borra e inserta las vacas del mismo encabezado.

### Baselines 2026-09-21
`hato_eventos` 794 (+2) · `hato_chequeos` 34 · `hato_chequeo_vacas` 1.513 · **`hato_pesajes_leche` 646 (+45, sesiones 09-02 y 09-09 entraron el 09-19 por telegram; falta el 09-16)** · `hato_tratamientos` 27 · `hato_alertas` 123 · `hato_capturas_foto` 5 · `hato_produccion_quincenal` 84 · `monitoreos` **4.244 congelado, última fecha 2026-08-28** · `movimientos_inventario` **165, congelado desde 09-05** · `movimientos_diarios` 181 (+6) · **`compras` 32, congelado desde 2026-08-05 (47 días)** · `productos` 341 (0 negativos) · `registros_trabajo` 2.961 (+41) · `fin_gastos` 4.534 · `clima_resumen_diario` 1.941 · `gan_movimientos` 54 · `aplicaciones` 21 · `logs_auditoria` 0.
**Integridad: 0 huérfanos en 8 relaciones. 0 duplicados en 5 clases. 0 stock negativo.** Sin cambio: 86 monitoreos con `ronda_id` NULL · 2 partos post-salida.
**Inventario libro-vs-stock: 1 sola divergencia** (TecniFeed Boro +18,69), idéntica desde el 09-07.
**Clima SANO**: última lectura hace 0,02 h, 288 en 24 h, 0 duplicados.

### Vigilancia
- **`monitoreos` a 24 días sin fila nueva.** OJO: la ronda R30 abrió el 08-26 y **cerró el 2026-09-18** con 44 obs / 12 sublotes — o sea que las observaciones están congeladas desde el 08-28 pero la ronda SÍ se cerró. Usage Analytics fija el umbral real: las rondas abren cada ~33-35 días, la próxima cae ~09-23/09-30, y **a partir del 2026-10-05 un cero SÍ es señal.** No filar antes.
- **`compras` 47 días sin fila** mientras el consumo sigue. Cambia de naturaleza si algún insumo activo se acerca a cero.

### 2026-09-21 — ANULAR EN SITIO LE GANA A BORRAR, y corrige una propuesta propia
El stock de 15-15-15 (150 kg de una prueba del circuito de la ronda de agosto) se resolvio,
pero **NO como lo proponia el PR #247, que Santiago cerro sin fusionar**. Mi propuesta era
borrar la fila de `movimientos_inventario` invocando el precedente 119. El la **anulo en
sitio**: `cantidad` 150 -> 0, `saldo_nuevo` 150 -> 0, `valor_movimiento` 654.000 -> 0, y
anexo a `observaciones` el motivo con la referencia al PR.

**Por que su via es mejor, y vale como regla:** conserva la fila como evidencia de que la
prueba ocurrio, con su explicacion escrita al lado, y aun asi deja el libro cuadrado contra
el stock (`saldo_nuevo = 0` contra `cantidad_actual = 0`, sin divergencia). Borrar la fila
habria destruido la evidencia; compensar con una Salida habria escrito un consumo falso.
**La tercera via -- anular los importes y dejar la fila con su nota -- logra las dos cosas, y
no estaba en mi analisis.** `movimientos_inventario` no esta trazada por
`globalgap_correcciones`, asi que esa nota en `observaciones` ES el registro.

Estado final verificado: 1 movimiento, todo en 0,00, `cantidad_actual = 0,00`,
`activo = false`, las 2 filas de la ronda intactas. **Tema cerrado, no re-filar.**
El numero de migracion **150 quedo como hueco** (el repo sigue en 151-158); no reutilizarlo
sin comprobar antes, por la misma regla de siempre.

## Corrida 2026-09-24-jueves (ventana de 72 h)

### Linea base
`hato_eventos` **790 (-4, migracion 163)** · `hato_chequeos` 34 · `hato_chequeo_vacas` 1.513 ·
`hato_pesajes_leche` 646 (**ultima fecha 2026-09-09**) · `hato_tratamientos` 27 ·
`hato_alertas` 123 · `hato_capturas_foto` 5 · `hato_produccion_quincenal` 84 ·
`movimientos_diarios` 187 (+6) / `mdp` 819 (+7) · `movimientos_inventario` **165, congelado
desde 09-05** · `monitoreos` **4.244 congelado, ultima fecha 2026-08-28** · `compras`
**32, congelado desde 2026-08-05** · `registros_trabajo` 2.994 (+33) · `fin_gastos` **4.534,
ultimo write 2026-09-12** · `aplicaciones` 21 (**2 abiertas**) · `globalgap_correcciones`
164 (+17) · `logs_auditoria` 0.
Integridad: **0 huerfanos en 12 relaciones**, 0 duplicados en 3 clases, 0 stock negativo,
0 fechas futuras, 0 grupos (fecha, persona) > 1,0 jornal entre los 33 registros nuevos.
Libro vs stock: **1 divergencia** (TecniFeed Boro, libro -18,29 vs stock 0,40), identica
desde el 09-07.

### LA PROYECCION AL CIERRE DIO NEGATIVO POR PRIMERA VEZ (ESCO-129)
`Nutrifeed menor` en «Drench Septiembre»: stock 59,00 contra 59,600 consumidos = **-0,600**.
El cruce ocurrio DENTRO de la ventana (2026-09-23 19:55:28, movimiento del 09-22, acumulado
57,4 -> 59,6). `fn_cerrar_aplicacion` valida TODOS los productos antes de escribir, asi que
el cierre entero aborta. **Esta comprobacion estaba en el runbook y siempre habia dado
positivo; el dia que da negativo es un hallazgo, no una nota.**
**Bajado a P2 por el verificador**: existe salida en la app sin tocar la base —
`DailyMovementsDashboard.tsx:470-493` ofrece Eliminar movimiento a los mismos roles que
cierran. Pero **no hay camino de EDICION** de un movimiento diario (`DailyMovementForm` solo
inserta), asi que el unico arreglo en la app es destruir y recrear una fila de trazabilidad
GlobalGAP. **Siguiente en la fila: `Fosfato monopotasico`, 8,6 contra 9,80 = 1,2 de margen.**

### `v_hato_estado_actual` NO deriva la prenez de `hato_eventos` (ESCO-128)
`meses_prenez`, `fecha_secar` y `fecha_probable_parto` salen del `DISTINCT ON (cv.animal_id)`
sobre `hato_chequeo_vacas`, verificado en `pg_get_viewdef`. **Una migracion que corrige
`hato_eventos` NO corrige la pantalla.** Le paso a la 163 con COPITA #166: borro el servicio
falso del 12/08 y dejo `fecha_probable_parto = 2027-05-12` (contra `pp_raw = '13/11/2026'`) y
`meses_prenez = 0` en la fila `7cba844d`. La aritmetica prueba el linaje: 2026-08-12 + 9
meses = 2027-05-12 exacto; -2 meses = 2027-03-12 exacto. Consecuencia real: la regla
`parto_proximo` dispara 14 dias antes de la fecha almacenada, asi que **COPITA no recibe
alerta de parto** cerca de su fecha real de ~2026-11-13.

### SONDA BARATA NUEVA — normalizado contra crudo dentro del mismo chequeo
`abs(fecha_probable_parto - to_date(pp_raw,'FMDD/FMMM/YYYY')) > 20` sobre las filas con
`pp_raw ~ '^\d{1,2}/\d{1,2}/\d{4}$'`, agrupado por `hato_chequeos.fecha`. Dio **1 divergente
de 24 el 2026-09-08 y 0 de 222 en los nueve chequeos anteriores** — separa un error puntual
de OCR de un defecto del normalizador en una sola consulta. Guardarla.

### Migraciones 159-166 verificadas contra FILAS VIVAS, no encabezados — no re-auditar
162: 0 llaves `gastos` / 2 `ingresos` / 5 usuarios de telegram. 163: `hato_eventos`
794 -> 790, COPITA con exactamente 2 eventos en 2026. 159: 2026-08-27 (288 lecturas,
cierra 15:50) y 2026-09-17 (189) con radiacion, UV y temperatura en NULL;
`wunderground-historico` intacto en **1.757 de 1.757 con temperatura** — la trampa de la
103 no se disparo.

### El backfill de la 164 TERMINO y NO empeoro ningun dia
28/28 tramos `hecho` (ultimo 2026-09-24 10:43Z), el cron jobid 10 **se desprogramo solo**.
Contra `respaldos.clima_backfill_164_foto` (95 dias): **82 ganaron `horas_sol_duracion`,
0 lo perdieron, 0 perdieron lluvia.** Los 2 dias que perdieron radiacion y temperatura
(2026-07-10 hueco 110 min, 2026-08-04 hueco 90 min) **conservan sus lecturas** (255 y 271):
es la **159 operando**, no una regresion. Los 6 dias restaurados por la 166 coinciden
**exactos** con su foto.

### Estados aceptados (nuevos)
- **Las 17 `globalgap_correcciones` del 2026-09-23 19:51 son un re-guardado de «Drench
  Septiembre»** (1 usuario, 3 segundos, 4 lotes + 4 productos + 4 calculos + 4 compras), NO
  una perdida. Y **el defecto de rehidratacion del CLAUDE.md raiz NO se disparo**: las 4
  filas de `aplicaciones_calculos` traian `mezcla_id` antes y las 4 lo traen despues.
- **`fin_gastos` plano 12 dias no es senal**: la captura es a rafagas (55 filas la semana del
  09-07, 1 la del 08-17). Mirarlo por semana antes de concluir abandono.
- **`monitoreos` congelado 27 dias sigue sin ser senal.** Umbral acordado: **2026-10-05**.

### Navegacion (columnas que rompen queries escritas de memoria)
- **`novedades_uso` usa `ocurrido_at`**, no `created_at`.
- **`globalgap_correcciones` usa `fila_id`**, no `registro_id`, y lleva `aplicacion_id`
  propio — no hay que sacarlo del jsonb.
- **`aplicaciones_productos` NO tiene `aplicacion_id`**: cuelga de `mezcla_id`.
- **`hato_chequeo_vacas` NO tiene `ultima_cria`** (solo `ultima_cria_raw`) ni `origen_check`.
- **`hato_capturas_foto` no tiene `created_at`** (tiene `created_by`; la fecha util es `fecha`).
- `aplicaciones.estado` es ENUM: castear `::text`. Valores abiertos: `'En ejecución'`, `'Calculada'`.
- El join de productos es `movimientos_diarios_productos.movimiento_diario_id`, **no `movimiento_id`**.

## Corrida 2026-09-28-lunes
### Baselines (ventana desde 09-24)
hato_eventos 792 (+2) · hato_chequeos 34 · chequeo_vacas 1.513 · hato_pesajes_leche 646 (ultima fecha 09-09; faltan 09-16 y 09-23 — ESCO-107/109, NO refilar) · hato_tratamientos 27 · hato_alertas 125 (+2) · hato_capturas_foto 5 · hato_produccion_quincenal 84 · hato_correcciones 20 · activas 66 · monitoreos 4.244 (ultima 08-28) · movimientos_inventario 166 (+1 = ajuste 168) · movimientos_diarios 189 / mdp 823 · compras 32 (congelado desde 08-05) · registros_trabajo 3.024 · fin_gastos 4.535 · aplicaciones 21 / cierres 19 · clima_resumen_diario 1.948 · logs_auditoria 0.
Integridad: 0 duplicados manuales (indice 139 aguanta), 29 grupos cross-fuente, 0 pesajes dup, 0 tratamientos dup, 0 chapetas activas dup, 0 partos <270, 0 huerfanos, 0 stock negativo, libro-vs-stock 1 divergencia (TecniFeed Boro, =), 86 monitoreos ronda_id NULL (=).
Clima: 09-21..27 todos 288 lecturas, ok salvo 09-26 reconstruido 0,00. Candado 169 liberado y sano.
### Navegacion
- Sonda «ano tecleado mal» `fecha_trabajo < current_date-120 and created_at > '2026-06-01'` da FALSO POSITIVO (ventana deslizante). Usar `created_at::date - fecha_trabajo > 120`.
- UI y motor del hato leen fecha_secar/fecha_probable_parto DERIVADAS del ultimo servicio (calculosHato.ts:2136), NO las del chequeo en v_hato_estado_actual. PP rancio en la vista tras un parto/servicio nuevo NO es hallazgo de alertas; solo afecta Esco (chat.tsx:3371) y la tabla historica de chequeos.
- hato_eventos.cria_id: 0 de 303 partos, sin escritor (filado ESCO-135).
- globalgap_correcciones usa `corregido_en`. hato_pajillas_uso no tiene `fecha`. hato_alertas_tick_runs no tiene `resumen`.
- rondas_monitoreo «Ronda 29» sigue con fecha_fin NULL aunque la 30 cerro 09-18. Menor, no filado.
### Vigilancia
- ESCO-129: aplicacion completa en campo (952/952 canecas), cierre viable con 3 productos a 0,0000 (Nutrifeed, Fosfato, KP); sigue sin cerrar. El ultimo movimiento (544e4b67, 09-26) registra KP 5 kg y Fosfato 1,2 kg = exactamente el saldo restante; confirmar en campo antes de cerrar (GlobalGAP).
- monitoreos: umbral 2026-10-05 en pie.
- Terneras retenidas sin ficha: 2 (ENIGMA, PACIENCIA). Si sube con cada parto Telegram, patron confirmado.

## Corrida 2026-10-01-jueves
- **ESCO-129 RESUELTO y cerrado** (Done/Arreglado): «Drench Septiembre» cerrada 2026-09-28 13:03:19Z por aescociahass@gmail.com. Consumo vs Salida 0,0000 en los 4 productos; mano de obra 13.326.033,08 = sum(costo_jornal), 151 registros. No volver a vigilar. **Leer `created_at` de aplicaciones_cierre para fechar el cierre real; `fecha_cierre` (09-25) es la fecha declarada.**
- Unica aplicacion abierta: «Aplicacion Enmienda» (`Calculada`, 0 md). Proyeccion al cierre vacia hasta el primer movimiento diario.
- Baseline: hato_eventos 792 · chequeos 34 / chequeo_vacas 1.513 · pesajes 646 (ultima fecha 09-09; faltan 09-16, 09-23 y 09-30) · tratamientos 27 · alertas 126 · quincenal 84 · movimientos_inventario 170 · md 189 / mdp 823 · registros_trabajo 3.024 · monitoreos 4.244 (ultima 08-28; umbral 10-05) · fin_gastos 4.544 · aplicaciones 21 / cierres 20 · globalgap_correcciones 165 · clima_resumen_diario 1.951 · logs_auditoria 0.
- Hato: 0 escrituras en 72 h salvo 1 alerta tratamiento_paso (MARIMBA #169, confirmada). Pesaje: tres miercoles seguidos sin sesion (09-16/23/30).
- Integridad: 0 huerfanos, 0 stock negativo, 0 gastos futuros/sin autor/no confirmados, 0 duplicados. Libro vs stock: 1 divergencia conocida (TecniFeed Boro, libro -18,29, stock 0,40).
- pg_stat: `aplicaciones_cierre` n_tup_ins 24 / n_tup_del 1 / live 20 — hubo un borrado historico de un cierre (no se sabe cual). 20 cerradas = 20 cierres, no se filo. Linea base para detectar el proximo borrado.

## Corrida 2026-10-05-lunes

- HALLAZGO ESCO-140 (P1, datos, verificado por refutador independiente: CONFIRMED). 4 servicios Telegram (MAGNIFICA 2feb80b5, FUERZA 716fead3, FLACA 3e623fae, ESMERALDA 4242c49c) con fecha día/mes invertida (09-03/09-04/09-04/09-05 en vez de 03-09/04-09/04-09/05-09). Una sola transacción fuera de banda (xmin 519336) entre 2026-09-15 20:43Z y 2026-09-19 16:01Z, sin fila en hato_correcciones. Reversión ensayada con po_sonda (4 filas, 0 colisiones). Plazo: secado de MAGNIFICA 2026-10-09. [corrida: 2026-10-05-lunes]
- TÉCNICA NUEVA: `xmin` agrupa filas escritas en UNA transacción; acota su hora entre los `created_at` de filas con xmin vecino. `track_commit_timestamp` está apagado (`pg_xact_commit_timestamp` → 55000). [corrida: 2026-10-05-lunes]
- SONDA SEMANAL NUEVA (correrla cada lunes): servicio cuya fecha con día y mes intercambiados coincide con algún `hato_chequeo_vacas.fecha_servicio` del animal y cuya fecha guardada no coincide con ninguno. 2026-10-05 dio exactamente 4 (ESCO-140). [corrida: 2026-10-05-lunes]
- El motor proyecta secado/parto sólo desde `ultimo_servicio_fecha` (calculosHato.ts ~2132-2149); la vista sigue mostrando `fecha_secar` del chequeo. Comparar las dos detecta servicios con fecha posterior a la real. [corrida: 2026-10-05-lunes]
- HALLAZGO ESCO-138 (P3): `crear_gasto_desde_compra()` vive en producción sin trigger y sin archivo. Las otras funciones del esquema original sin migración (calcular_diferencias_verificacion, obtener_jornales_*, generar_codigo_tarea, update_*_updated_at) son legado conocido: no refilarlas una por una. [corrida: 2026-10-05-lunes]
- ESCO-137 cerrado: estación oscura 10-01 05:50Z → ~10-02 13:50Z; 10-01 (11 lecturas) y 10-02 (183) quedan `cobertura_parcial` permanentes. Últimos 90 días: ok 75 / cobertura_parcial 11 / reconstruido 3. [corrida: 2026-10-05-lunes]
- pg_stat: `n_tup_ins` cuenta también inserciones abortadas (incluido el rollback de po_sonda). No leer ins ≠ live como borrado; sólo cuenta `n_tup_del`. [corrida: 2026-10-05-lunes]
- Navegación: `hato_correcciones` usa `fila_id`; `hato_produccion_quincenal` no tiene `fecha` (anio/mes/quincena); `v_hato_pajillas_stock` usa `cantidad_actual`; estados reales de `hato_alertas`: pendiente | expirada | confirmada | descartada. [corrida: 2026-10-05-lunes]
- Nota no filada: Jericó cantidad_inicial 1 / usos 1, pero 2 servicios IA con Jericó en 2026 (MAGNIFICA 03-09 sin uso, puesto por la 153). Saldo 0 sin cambio. [corrida: 2026-10-05-lunes]
- Baselines: hato_eventos 793 · chequeos 34 / chv 1.513 · pesajes 706 (última fecha 09-23; falta 09-30) · tratamientos 27 · alertas 126 (4 pendiente) · quincenal 85 · capturas_foto 8 · hato_correcciones 21 · activas 66 · monitoreos 4.270 / 31 rondas · mov_inventario 170 · md 189 / mdp 823 · compras 32 (61 d congelado) · registros_trabajo 3.078 · fin_gastos 4.586 · aplicaciones 21 / cierres 20 · globalgap_correcciones 165 · clima_resumen_diario 1.955 · logs_auditoria 0. Integridad: 0 huérfanos, 0 duplicados, 0 stock negativo; TecniFeed Boro libro −18,29 vs stock 0,40 sin cambio. [corrida: 2026-10-05-lunes]

## Corrida 2026-10-08-jueves (ventana de 72 h)
- Sin hallazgos. Ventana casi vacia de escrituras de dominio: +1 parto (GALLEGA #148, `cria_destino='macho_vendido'`), +2 fichas (174), +6 gastos Confirmado, 1 venta de ceba de 11 cabezas con su ajuste. [corrida: 2026-10-08-jueves]
- **NO REFILAR**: los pares `servicio` de la misma fecha en MAGNIFICA/FUERZA/ESMERALDA son `importacion` (con `chequeo_vaca_id`, sin toro) + Telegram. La 139 los permite; la 176 les dio la misma fecha, lo que confirma el arreglo. Consulta estricta (mismo animal/tipo/fecha, una fila con `chequeo_vaca_id` y otra sin) = 3. No comparar con el "29 grupos" del 09-28, que usaba otra definicion. [corrida: 2026-10-08-jueves]
- 172–178 verificadas contra filas vivas; no re-auditar. Para la 177 el md5 documentado es `md5(pg_get_functiondef(oid))` = `10ba388b…`, no `md5(prosrc)` = `ca3a7e74…`. [corrida: 2026-10-08-jueves]
- Partos por Telegram traen `cria_destino`: `macho_vendido`/`muerta` = sin ficha, correcto. Cerrada la vigilancia "terneras sin ficha": 2 retenidas, 2 fichas. [corrida: 2026-10-08-jueves]
- Lineas base: `hato_eventos` 794 · animales 180 (68 activa) · chequeos 34 / chequeo_vacas 1.513 · pesajes 706 (ultimo 09-23) · tratamientos 27 (3 activo / 24 completado) / pasos 6 · alertas 126 · quincenal 85 · monitoreos 4.270 / 31 rondas · movimientos_inventario 170 · movimientos_diarios 189 / mdp 823 · compras 32 · aplicaciones 21 · fin_gastos 4.592 · fin_ingresos 235 · registros_trabajo 3.078 · ganado 345 = log · logs_auditoria 0. [corrida: 2026-10-08-jueves]

## Corrida 2026-10-12-lunes
- Un hallazgo P3 (decision), fusionado con el de infra en ESCO-152: apagones recurrentes de la estación Ecowitt. 2026-10-09 perdido para siempre (reintento: 'sin datos de Ecowitt para ese día'); 10-08 cobertura_parcial (hueco 255 min al cierre, 15,48 mm = cota inferior); 10-10 cobertura_parcial (hueco 550 min al arranque, regreso ~14:10Z). Apagón ≈37 h. 10-01 tampoco es recuperable. [corrida: 2026-10-12-lunes]
- MAGNIFICA #103: secado_due salió el 10-09 12:30Z con regla_clave de fecha corregida 2026-03-09, 1 envío a Fernando, confirmada, secado_real fuente='alerta' 20:27Z. Circuito cerrado. Cerrar la vigilancia. [corrida: 2026-10-12-lunes]
- Sonda semanal de día/mes invertido: 0 (la 176 se sostiene). [corrida: 2026-10-12-lunes]
- Deriva: ledger arriba en 178, ficheros 001–178, hueco sólo 087/088. 15 funciones heredadas sin migración (lista estable, incluye ESCO-138) y 9 tablas heredadas (clientes, cosechas, despachos, despachos_trazabilidad, focos, focos_productos, preselecciones, tareas_lotes, telegram_conversations). No re-listar. Comparación: grep -iE "function[^(]*\b<name>\b" src/sql/migrations/*.sql. [corrida: 2026-10-12-lunes]
- Navegación: hato_alertas_envios usa telegram_id (texto) y message_id; hato_tratamiento_pasos NO tiene estado (usar fecha_ejecutada IS NULL). net._http_response retiene ~6 h: para acotar un apagón de clima usar clima_resumen_diario.ultima_lectura_en + cobertura_hueco_max_min. [corrida: 2026-10-12-lunes]
- registros_trabajo sin lote: ~10-40/mes por diseño (Clasificación, Abono orgánico, Apoyo caballeriza, Otras, Certificaciones, Microbiología). No es hallazgo. [corrida: 2026-10-12-lunes]
- Líneas base: hato_eventos 796 · animales 180 (68 activa) · chequeos 34 / chv 1.513 (último 09-08) · pesajes 706 (última fecha 09-23) · tratamientos 27 / pasos 6 · alertas 128 · envíos 173 · quincenal 85 · capturas_foto 6 · hato_correcciones 21 · pajillas_uso 8 · monitoreos 4.270 / 31 rondas (R31 abierta desde 10-02, 26 obs) · mov_inventario 170 (último 09-28) · md 189 / mdp 823 (último 09-26) · compras 32 (congelado desde 08-05) · aplicaciones 21 / cierres 20 · registros_trabajo 3.167 · fin_gastos 4.592 · fin_ingresos 235 · globalgap_correcciones 165 · ganado 345 = log · clima_resumen_diario 1.961 · policies public 315 · logs_auditoria 0. Integridad: 0 huérfanos, 0 duplicados, 0 stock negativo, libro vs stock 1 (TecniFeed Boro, sin cambio). [corrida: 2026-10-12-lunes]

## Corrida 2026-10-15-jueves (ventana de 72 h)
- Ventana SIN escrituras de dominio: 0 filas nuevas en hato_*, inventario, md/mdp, registros_trabajo, monitoreos, fin_*, gan_movimientos, compras. Ultimas escrituras humanas: rt 10-10, hato_eventos 10-09, gastos 10-05, md 09-26; ultimo sign-in web 10-02. Lunes 10-12 festivo. Si el lunes 10-19 sigue en cero, es señal operativa (no de integridad). [corrida: 2026-10-15-jueves]
- 179 y 180 verificadas contra objetos vivos: funcion ausente; clima_avisos con RLS, 0 filas, anon sin SELECT; catalogo activo; 1 suscriptor (Santiago). No re-auditar. [corrida: 2026-10-15-jueves]
- ESCO-155 (P3 ddl_aditivo): la lectura de las 00:00:02 Bogota trae el contador diario de AYER (frescura 23:59:40) y fn_clima_rollup_diario la incluye en MAX(lluvia_diaria_mm). Explica 'reconstruido' de mas (oct 6/13). Dias 'ok' con el contador de ayer: 09-20 y 09-24. Confirmado por el orquestador. [corrida: 2026-10-15-jueves]
- TECNICA: para auditar un dia 'reconstruido' mirar la fila de 00:00:02 Bogota y su lluvia_diaria_actualizada_en (la poda de las 05:15Z borra las primeras lecturas del dia anterior). [corrida: 2026-10-15-jueves]
- Navegacion: hato_alertas_tick_runs usa `ejecutado_at`; telegram_alertas_suscripciones usa `alerta_clave` + `telegram_usuario_id`; clima_resumen_diario no tiene updated_at. [corrida: 2026-10-15-jueves]
- Lineas base: hato_eventos 796 · animales 180 · chv 1.513 · pesajes 706 · tratamientos 27 · alertas 128 · tick_runs 48 · quincenal 85 · capturas_foto 7 · hato_correcciones 21 · monitoreos 4.270 (86 ronda NULL) · mov_inventario 170 · md 189 / mdp 823 · compras 32 · rt 3.167 · fin_gastos 4.592 · fin_ingresos 235 · gan_movimientos 56 · aplicaciones 21 (1 abierta) · globalgap_correcciones 165 · clima_resumen_diario 1.964 · logs_auditoria 0 · ledger max 20261012154108. [corrida: 2026-10-15-jueves]

## Corrida 2026-10-16-viernes
- `lotes` no tiene triggers: un UPDATE no deja rastro en globalgap_correcciones ni hato_correcciones; el respaldo en `respaldos` es el unico registro. 16 FK entrantes; unica vista dependiente `vista_tareas_resumen`. [corrida: 2026-10-16-viernes]
- Evidencia de erradicacion de lotes: tarea «Socas», tipo «Erradicacion», en registros_trabajo. Pedregal 02-12; La Union 03-30..04-08; Irlanda 03-27..07-18 (cosecha 06-06); Acueducto 05-20..07-17; Santa Rosa sin registros. [corrida: 2026-10-16-viernes]
- po_sonda acepta el fichero entero de una migracion (varios bloques DO) como UN elemento del arreglo de pasos. [corrida: 2026-10-16-viernes]
- Una guarda que pasa una linea base entre bloques DO con set_config NO es «solo RAISE» y falla con 22P02 fuera de una transaccion: la revision adversarial la tumbo en la 181. Usar guardas autocontenidas por bloque. [corrida: 2026-10-16-viernes]
- Antes de un cambio de datos sobre `lotes.activo`, listar los ~12 lectores que filtran `activo=true`; useCostoKg saca el lote de TODOS los anios. [corrida: 2026-10-16-viernes]

## Corrida 2026-10-19-lunes
- HALLAZGO ESCO-158 (P1, datos, verificador CONFIRMADO): quincena leche 2026-09 Q2 a $210/L (fin_ingresos 24a25a35, quincenal 680d5267), valor 1.045.055 por 5.091 L; bruto con un cero perdido. Sale de la foto de liquidacion fb582ef5 (25 s antes del guardado). Re-guardada 4 veces el 10-16 sin notarlo (hato_correcciones). [corrida: 2026-10-19-lunes]
- SONDA SEMANAL NUEVA: `fi.precio_unitario <1000 or >4000` sobre hato_produccion_quincenal 'medido' join fin_ingresos. Ratio neto/bruto con ICA = 0,9775 (desde jul-2026). [corrida: 2026-10-19-lunes]
- HALLAZGO ESCO-156 (P2, decision, GlobalGAP): 'Ajuste por bodega' sin factura el 10-17 (Yara Abotek +949,05, Borozinco +10, Rafos +11, Genera K Entrada +8) consumidos exactos por el cierre de 'Fertilizacion mes de octubre' (30ec89b4, 10-19 00:51Z). compras congelada desde 2026-08-05. [corrida: 2026-10-19-lunes]
- NO ES HALLAZGO: 'Fertilizacion mes de octubre' se creo y borro 6 veces (10-17/10-18), todo trazado en globalgap_correcciones (165 -> 829), 0 huerfanos. Posible friccion de UX (no editar fechas/movimientos). [corrida: 2026-10-19-lunes]
- ESCO-139: lotes 5/6 tienen total_arboles=0 (columna generada) -> el prorrateo arbol-dia no les puede dar peso antes de la erradicacion aunque tengan fecha. Irlanda+Acueducto = 4.390 de 10.744 arboles ponderados (~41% del overhead 2026) mientras sigan activos sin fecha. [corrida: 2026-10-19-lunes]
- Navegacion: fraccion_jornal es ENUM -> sum(fraccion_jornal::text::numeric). tareas NO tiene aplicacion_id (vinculo = aplicaciones.tarea_id). lotes y hato_animales no tienen updated_at. hato_capturas_foto usa creado_en/actualizado_en. fin_ingresos no tiene estado. globalgap_correcciones: corregido_por. [corrida: 2026-10-19-lunes]
- Baselines: hato_eventos 797 · animales 180 (67 activa) · chequeos 34 / chv 1.513 · pesajes 757 (ultima 10-14) · tratamientos 27 · alertas 136 · tick_runs 52 · quincenal 86 · capturas_foto 9 · hato_correcciones 27 · monitoreos 4.307 / 32 rondas · mov_inventario 186 · md 194 / mdp 883 · compras 32 · aplicaciones 22 / cierres 21 · rt 3.242 · fin_gastos 4.606 · fin_ingresos 237 · gan_movimientos 57 · globalgap_correcciones 829 · clima_resumen_diario 1.968 · clima_avisos 1 · logs_auditoria 0 · ledger max 181. Integridad: 0 chapetas activas dup, 0 eventos manuales dup, 0 pesajes dup, 0 dia/mes invertido, 0 stock negativo, libro vs stock 1 (TecniFeed Boro, sin cambio). [corrida: 2026-10-19-lunes]

## Corrida 2026-10-22-jueves
- HALLAZGO ESCO-160 (P2, decision): 9 fin_ingresos Aguacate Hass (fecha 2026-09-12..10-12, 12.629 kg, $53,0M) creados 2026-10-21 21:46:48Z por sforero94@gmail.com en una transaccion (xmin 618574) con cosecha='Principal 2027'; fn_cosecha_aguacate da 'Traviesa 2026'. Son las UNICAS filas aguacate que difieren de la funcion. [corrida: 2026-10-22-jueves]
- SONDA SEMANAL NUEVA: `cosecha is distinct from fn_cosecha_aguacate(fecha)` sobre fin_ingresos Aguacate Hass. Linea base 9 (lote ESCO-160). Si sube, hay mas etiquetas a mano. El selector de anio del P&G llega solo al anio actual: una etiqueta de anio futuro es invisible y no da aviso. [corrida: 2026-10-22-jueves]
- El dueno llama «principal 2027» a la fruta de sep–oct 2026 (tarea 'Clasificacion cosecha principal 2027'). Un reetiquetado no es un error de digitacion: es una decision. [corrida: 2026-10-22-jueves]
- ESCO-158 arreglado en el dato 2026-10-21 21:37:38Z (precio_bruto 210 -> 2100, fin_ingresos 10.450.550,25 = 5091 x 2100 x 0,9775). Cerrado. No re-verificar. [corrida: 2026-10-22-jueves]
- 182 y 183 verificadas contra filas vivas (183 md5 6228f11a…, dias 10-18..21 ok con contador = evento). No re-auditar. [corrida: 2026-10-22-jueves]
- Lineas base: hato_eventos 797 (0 en 72 h) · activas 67 · hato_correcciones 28 · registros_trabajo +42 · fin_ingresos +9 · fin_gastos +1 · ganado 330 = log · aplicaciones abiertas 2 · globalgap_correcciones 829 · ledger max 183 · logs_auditoria 0. [corrida: 2026-10-22-jueves]
- La 184 se verificó contra objetos vivos: md5 prosrc 85810b6d…, md5 pg_get_functiondef ffb24838…, CHECK validado, trigger activo. No re-auditar. ESCO-160 cerrado. [corrida: 2026-10-26-lunes]
- RETIRADA la sonda semanal 'cosecha is distinct from fn_cosecha_aguacate(fecha)' (función obsoleta desde la 184; línea base final 9). La sustituye: cosecha IS NULL en ventas de aguacate creadas después del 10-23 (debe dar 0). [corrida: 2026-10-26-lunes]
- Patrón legítimo, NO hallazgo: dos Entrada de la misma factura con una 'Salida Otros' del mismo valor en medio = borrado de compra por eliminarCompraConReversion (PurchaseHistory.tsx:50-134). Caso Focus FVB1581981, 10-24. compras.n_tup_del = 10 como línea base. [corrida: 2026-10-26-lunes]
- Navegación: hato_eventos.cria_destino es COLUMNA (no clave de datos); no hay cria_sexo. monitoreos usa fecha_monitoreo. [corrida: 2026-10-26-lunes]
- VIGILAR: 'Fumigación control acaro octubre' (366a0197, En ejecución desde 10-22): plan > stock en Acondicionador sys (3,13 vs 0,76), Acidurez (3,13 vs 1,00), Potenzol ph-D (3,13 vs 2,00). Proyección al cierre hoy positiva (mínimo 0,36 kg); si el consumo sigue el plan sin compras, el cierre aborta como ESCO-129. [corrida: 2026-10-26-lunes]
- Ganado: las dos ventas de 12 cabezas de Supatá del 10-17 NO son duplicado (potreros y kilos distintos). [corrida: 2026-10-26-lunes]
- Líneas base: hato_eventos 798 · activas 67 · pesajes 757 (última 10-14) · alertas 141 · monitoreos 4.307 · mov_inventario 192 · compras 35 · md 196 / mdp 889 · aplicaciones 23 · rt 3.309 · fin_gastos 4.622 · fin_ingresos 246 · gan 330 = log · globalgap_correcciones 865 · clima_resumen_diario 1.975 · ledger máx 184 · siguiente libre 185. [corrida: 2026-10-26-lunes]

## Corrida 2026-10-29-jueves (sonda P0, ventana desde 10-26 11:00Z)
- Sin hallazgos P0. 185 y 186 en el ledger (20261028014545 / 20261028193716) con fichero en main. La 186 falta en la lista del CLAUDE.md raíz (para el lunes). [corrida: 2026-10-29-jueves]
- inventario_operaciones = 0 filas y 0 movimientos_inventario desde la 185: todavía no hay ningún guardado por fn_inventario_guardar que auditar. Re-medir el lunes. [corrida: 2026-10-29-jueves]
- NO ES HALLAZGO: el 2026-10-27 se capturaron con retraso 4 ventas de ceba de septiembre (42 cabezas); cada una vacía un potrero que el conteo del 2026-08-15 cargó con exactamente esas cabezas. La compra del 2026-04-01 (27 cabezas) quedó 'descartado', correcto por ser anterior al conteo. Inventario ganado 288 = log 288. [corrida: 2026-10-29-jueves]
- Menor, sin filar: ajuste gan_movimientos 1190bc4f (+1, Cortijo Repele, 2026-10-27, "para poder registrar la venta del novillo enfermo") con created_by NULL. [corrida: 2026-10-29-jueves]
- Navegación: gan_movimientos NO tiene potrero_id; usa potrero_origen_id y potrero_destino_id. [corrida: 2026-10-29-jueves]
- Líneas base: hato_eventos 800 · pesajes 757 (última 10-14) · chv 1.513 · tratamientos 27 · monitoreos 4.307 · mov_inventario 192 · compras 35 · md 199 · rt 3.331 · fin_gastos 4.630 · fin_ingresos 251 · gan_movimientos 67 · fin_transacciones_ganado 105 · aplicaciones_cierre 21 · hato_alertas_respuesta_trazas 0 · inventario_operaciones 0 · ledger máx 186, siguiente libre 187. pg_stat n_tup_del: compras 10, aplicaciones_cierre 1, hato_eventos 1.314, hato_chequeo_vacas 216, monitoreos 184, movimientos_inventario 3, hato_pesajes_leche 2, fin_ingresos 54, hato_animales 170. [corrida: 2026-10-29-jueves]

## Corrida 2026-11-02-lunes
- Baselines: hato_eventos 800 · animales 180 (67 activa) · chv 1.513 · pesajes 757 (última 10-14; 10-21/10-28 faltan, ESCO-107/109) · tratamientos 27 · alertas 145 (6 pendiente) · quincenal 87 · capturas_foto 10 · hato_correcciones 29 · respuesta_trazas 7 · monitoreos 4.323 / 33 rondas (R33 abierta desde 10-28) · mov_inventario 192 · inventario_operaciones 0 · compras 35 · md 203 / mdp 910 · aplicaciones 24 (3 abiertas) / cierres 21 · rt 3.377 · fin_gastos 4.630 · fin_ingresos 252 · gan 288 = log · globalgap_correcciones 963 · clima_resumen_diario 1.982 · políticas 319 · ledger 188 · logs_auditoria 0. [corrida: 2026-11-02-lunes]
- SONDA SEMANAL NUEVA (monitoreo): envíos por sublote por ronda, `count(distinct created_at)` agrupado por (ronda_id, sublote_id). En R31/R32 siempre 1. Un 2 junto a un sublote con 0 en la misma ronda = lote/sublote mal seleccionado. Línea base histórica: 42 grupos (2026-04) + 2 (R33, filado como ESCO-166). [corrida: 2026-11-02-lunes]
- RegistroMonitoreo.guardar() no comprueba fila existente (ronda, sublote, plaga); limpiarParaSiguiente() limpia lote y sublote en cada envío. [corrida: 2026-11-02-lunes]
- «Fuera de ventana de ronda» = 51 filas, todas Ronda 26 (abril). Línea base, no filar. [corrida: 2026-11-02-lunes]
- hato_alertas_respuesta_trazas (186) funciona punta a punta: 7 pasos por callback. Columnas: creado_en, paso, estado, detalle jsonb, update_id. [corrida: 2026-11-02-lunes]
- Navegación: hato_alertas_tick_runs corre 12:30Z (175). Una lectura del lunes antes de 12:30Z no ve la corrida del día; no es falla. [corrida: 2026-11-02-lunes]

## Corrida 2026-11-05-jueves (sonda P0)
- Sonda P0 sin hallazgos. Ledger máx 190 (`20261104182847`), sin versiones posteriores, 185–190 con fichero en main `ba9003d`. Siguiente libre 191 (barrer ramas igual). [corrida: 2026-11-05-jueves]
- La 189 no tiene entrada numerada en el CLAUDE.md raíz; añadido como evidencia a ESCO-168. [corrida: 2026-11-05-jueves]
- Primer cierre de aplicación desde la 188: "Foco monalonion piedra paula" (26a883cd), 2026-11-03, 3 salidas encadenadas, libro = stock. [corrida: 2026-11-05-jueves]
- Aplicación histórica 3bea3a70 con fin_planeada < inicio_planeada (enero 2026): línea base previa a la 188, no filar como P0. [corrida: 2026-11-05-jueves]
- Parto de VALENCIANA #123 del 2026-11-04 (Telegram) con cria_id NULL: no hay ficha de la cría. Revisar el lunes con Martha. [corrida: 2026-11-05-jueves]
- Líneas base: hato_eventos 804 · activas 67 · pesajes 807 (último 2026-10-28) · monitoreos 4.346 · mov_inventario 195 · inventario_operaciones 0 · compras 35 · md 204 / mdp 913 · aplicaciones 24 / cierres 22 · rt 3.388 · fin_gastos 4.637 · fin_ingresos 252 · gan 288 = log · globalgap_correcciones 964 · hato_correcciones 29 · clima_resumen_diario 1.985 · alternativos 0 · logs_auditoria 0. n_tup_del sin cambio desde 10-29. Divergencia libro/stock conocida: TecniFeed Boro. [corrida: 2026-11-05-jueves]

## Corrida 2026-11-09-lunes
- sin_hallazgos. 191 checked against live rows, do not audit again: Ronda 33 = 16 rows / 6 sublotes, Salto S1 2 rows (created 11-04, fecha 10-28), Piedra Paula S1 4 rows, 34 rondas, Ronda 34 (ex-35) open, respaldos backup_191_* 4 + 2 rows. [corrida: 2026-11-09-lunes]
- 192 checked against live objects, do not audit again: 10 v_esco_* security_invoker=true, anon 0 grants, counts reconcile with base tables; v_esco_monitoreo is grouped (4.122 vs 4.344 is not a gap). esco_sql_lectura INVOKER, ACL authenticated+service_role, md5(prosrc) fac6afb9…. [corrida: 2026-11-09-lunes]
- New baseline, submissions-per-sublote probe: 21 groups, all R19–R26; 0 from R33 after 191. Any group in a ronda after R31 is new. [corrida: 2026-11-09-lunes]
- hato_alertas_config.activo=false stops only the dispatch, not generation (hato-alertas-tick.ts:655). A rechequeo_due alert 'pendiente' with 0 envíos is normal. [corrida: 2026-11-09-lunes]
- n_tup_del also counts deletes that a po_sonda rollback undoes: subtract migration rehearsals before reading a delete delta as out-of-band. [corrida: 2026-11-09-lunes]
- First fn_inventario_guardar receipt = invoice 74901 (11-05, 2 compras + 2 Entradas, correct). Closed watches: 'acaro octubre' (closed 11-05, lowest balance 0,12), VALENCIANA calf (macho_vendido). 2026-10-31 clima 'reconstruido' 0,00 mm / 281 readings: not auditable (raw pruned), not filed. [corrida: 2026-11-09-lunes]
- Navigation: hato_capturas_foto has no periodo_pesaje column. [corrida: 2026-11-09-lunes]
- Baselines: hato_eventos 805 · animales 180 (67 activa) · chequeos 34 / chv 1.513 · pesajes 807 (last 10-28) · tratamientos 27 · alertas 149 (4 pendiente) · quincenal 87 · capturas_foto 11 · hato_correcciones 29 · respuesta_trazas 7 · monitoreos 4.344 / 34 rondas · mov_inventario 202 · inventario_operaciones 1 · compras 37 · productos 343 · md 209 / mdp 924 · aplicaciones 25 (2 open) / cierres 23 · rt 3.431 · fin_gastos 4.637 · fin_ingresos 252 · gan_movimientos 67 · globalgap_correcciones 1.036 · clima_resumen_diario 1.989 · logs_auditoria 0 · ledger max 192. [corrida: 2026-11-09-lunes]

## Corrida 2026-11-12-jueves (sonda P0)
- Sonda P0 sin hallazgos. Ledger máx `20261109221735` (194); 193/194/195 con fila y fichero en main 0853589. Siguiente libre 197 (barrer ramas igual). [corrida: 2026-11-12-jueves]
- **196 `produccion_etapas_lote` está VIVA sin fila en el ledger.** Creada y cargada el 2026-11-10 03:09:41Z (8 filas, carga Escocia Bot, Principal 2027, 4 lotes); estructura y 4 políticas idénticas al fichero, `anon` sin grants. Verificar con `to_regclass`, nunca con el ledger ni con la cabecera «NO APLICADA». No re-auditar la estructura. Evidencia añadida a ESCO-177. [corrida: 2026-11-12-jueves]
- Ganado 304 = log 304. Los 5 traslados del 11-09 con `created_by` NULL quedaron filados por usage-analytics como ficha FDS/datos (trigger de atribución en gan_movimientos). [corrida: 2026-11-12-jueves]
- Líneas base: hato_eventos 806 · activas 67 · pesajes último 2026-10-28 · monitoreos 4.344 · mov_inventario 202 · md 209 · rt 3.431 · fin_gastos 4.637 · fin_ingresos 252 · gan 304 = log · produccion_etapas_lote 8 · n_tup_del hato_eventos 1.315 / monitoreos 190. [corrida: 2026-11-12-jueves]

## Corrida 2026-11-16-lunes
- sin_hallazgos. 196 `produccion_etapas_lote` is LIVE with no ledger row (8 rows, Escocia Bot 2026-11-10 03:09Z, n_tup_del 0); the run context said "not applied" and was wrong. Docs gap filed as ESCO-181 (VIERNES). Always check "not applied" with `to_regclass`, never with a note. [corrida: 2026-11-16-lunes]
- 197 holds: 73 movements with Santiago, 2 NULL (compra/venta with tx, outside scope, accepted), 0 inserts after apply so trigger unexercised — confirm author on the next ganado insert. Inventory 304 = log 304. [corrida: 2026-11-16-lunes]
- Rondas de monitoreo go by lote pair (R34 lotes 3–4 open while R35 lotes 1–2 opens): two open rondas is normal. [corrida: 2026-11-16-lunes]
- Navigation: `clima_avisos` has no `creado_en`; `string_agg` over `pg_trigger.tgenabled` needs `::text` (42725). [corrida: 2026-11-16-lunes]
- Baselines: hato_eventos 806 · activas 67 · chv 1.513 · pesajes 807 (last 10-28) · alertas 150 (3 pendiente) · respuesta_trazas 21 · hato_correcciones 30 · monitoreos 4.358 / 35 rondas · mov_inv 223 · inventario_operaciones 13 · compras 51 · productos 347 · md 215 / mdp 956 · aplicaciones 27 / cierres 24 · rt 3.474 · fin_gastos 4.641 · fin_ingresos 252 · gan 78 · globalgap_correcciones 1.159 · clima_resumen 1.996 · ledger max 197. n_tup_del: compras 11, gan_movimientos 4, rondas_monitoreo 19. Clima 90 d: ok 64 / parcial 14 / reconstruido 10 (none after 183). [corrida: 2026-11-16-lunes]

## Corrida 2026-11-19-jueves (sonda P0, ventana desde 11-16 12:00Z)
- Sonda P0 sin hallazgos. Ledger máx sigue en 20261114164552 (197); 0 filas posteriores; ficheros hasta 197 en main cd9d4d7. [corrida: 2026-11-19-jueves]
- Única escritura de dominio en 72 h: 1 carga de pesaje por foto (hato_capturas_foto ok, 47 filas, 11-17 13:07Z, Telegram) con DOS fechas (11-04: 24, 11-11: 23). 0 duplicados, 0 fuera de rango. Pesajes: última fecha 2026-11-11. [corrida: 2026-11-19-jueves]
- El trigger de la 197 sigue sin ejercitarse (0 inserts en gan_movimientos). Confirmar el autor en el próximo insert. [corrida: 2026-11-19-jueves]
- Clima 2026-11-18 cobertura_parcial (274 lecturas, hueco 75 min); temperatura y sol en NULL de forma correcta. [corrida: 2026-11-19-jueves]
- Nueva línea base pg_stat: hato_capturas_foto n_tup_del 2 / live 12 (descarte de la 171). [corrida: 2026-11-19-jueves]
- Líneas base: hato_eventos 806 (último write 11-09) · pesajes 854 · monitoreos 4.358 · mov_inv 223 · md 215 · rt 3.474 · fin_gastos 4.641 · fin_ingresos 252 · gan 304 = log · compras 51 · libro vs stock 1 (TecniFeed Boro) · logs_auditoria 0. [corrida: 2026-11-19-jueves]

## Corrida 2026-11-23-lunes
- Filed ESCO-188 (P1, FDS decision, verifier CONFIRMED): closed aplicaciones re-saved from the calculadora rewrite their planned layer (no estado guard). Filed ESCO-186 (P3, orphan parto_automatico calf ficha a6068a6d from VENUS #151) and ESCO-187 (P3, CAMILA/CARLA history edits vs raw chequeo). [corrida: 2026-11-23-lunes]
- NEW WEEKLY PROBE: closed applications edited after cierre: globalgap_correcciones tabla='aplicaciones', operacion='update', corregido_en > aplicaciones_cierre.created_at + 1 min. Baseline 2 (3c3c353f, efb7d569; ESCO-188). Any increase is new. [corrida: 2026-11-23-lunes]
- NEW WEEKLY PROBES (hato): cria_huerfana_auto (parto_automatico ficha with no hato_eventos.cria_id) baseline 1 (a6068a6d, ESCO-186); muerte_ev_estado_no_muerta baseline 1 (same animal). [corrida: 2026-11-23-lunes]
- The calculadora re-save of a CLOSED application is traceable only through globalgap_correcciones: aplicaciones_productos deletes carry aplicacion_id NULL, so group by minute or by datos_anteriores->>'producto_id'. Row ids change on every re-save. [corrida: 2026-11-23-lunes]
- Evergreen pro is the only product with unidad_medida 'Unidades' (presentacion 0.08); the calculadora gives it unidad_dosis 'gramos'. Litros×gramos and Kilos×cc mismatches (27 rows) are numerically harmless; do not refile. [corrida: 2026-11-23-lunes]
- 11 animals have reproductive events before age 1 or before birth; 10 are import-era fecha_nacimiento values (baseline); CARLA's comes from 11-21 (ESCO-187). [corrida: 2026-11-23-lunes]
- Navigation: hato_correcciones and globalgap_correcciones use corregido_en (not created_at); aplicaciones_mezclas has no numero_orden; productos has unidad_medida/presentacion_kg_l/estado_fisico; aplicaciones_productos has producto_unidad/unidad_dosis. Composio can return a transient Cloudflare 502: retry once. [corrida: 2026-11-23-lunes]
- Baselines: hato_eventos 811 · animales 181 (66 activa, 1 descartada) · chv 1.513 · pesajes 854 (last 11-11) · alertas 152 (2 pendiente) · hato_correcciones 64 · quincenal 88 · capturas 15 · monitoreos 4.358 / 35 rondas · mov_inv 229 · inv_ops 13 · compras 51 · productos 347 · md 221 / mdp 977 · aplicaciones 27 / cierres 25 · rt 3.529 · fin_gastos 4.641 · fin_ingresos 253 · gan 304 = log · globalgap_correcciones 1.438 · clima_resumen 2.003 · policies 327 · funcs 78 / trigs 80 · ledger max 197, next free 198 · logs_auditoria 0. [corrida: 2026-11-23-lunes]

## Corrida 2026-11-26-jueves (sonda P0, ventana desde 11-23)
- Sonda P0 sin hallazgos. Ledger máx 20261125191509 (199); 198 en 20261123141255. GALLEGA #148 activa, en la vista, 0 ventas. No re-auditar 199. [corrida: 2026-11-26-jueves]
- La aplicación cerrada efb7d569 (corregida por la 198) se BORRÓ el 2026-11-23 14:27Z y se recreó como 25bc31ec (cerrada 14:54Z). Sus Salidas de movimientos_inventario desaparecieron sin traza y sin revertir stock; el usuario compensó con 6 Ajustes «por mal registro de fumigación» sin valor ni factura (Tapatío como Entrada, f887d32b). Evidencia agregada a ESCO-188, no ficha nueva. [corrida: 2026-11-26-jueves]
- Borrar una aplicación cerrada borra sus movimientos_inventario (n_tup_del 3→9) sin revertir productos.cantidad_actual. movimientos_inventario no tiene traza; el detalle sobrevive solo en globalgap_correcciones (mdp). [corrida: 2026-11-26-jueves]
- Sonda «cerradas editadas tras cierre»: ahora 1 (3c3c353f). Bajó porque se borró efb7d569, no por un arreglo. [corrida: 2026-11-26-jueves]
- Chequeo nuevo b327f463 2026-11-24: 13 vacas, 0 eventos derivados (ver ESCO-189). 7 tratamientos web 11-24 (BRIGIDA «Abortó» sin evento aborto: revisar el lunes). [corrida: 2026-11-26-jueves]
- Líneas base: hato_eventos 811 · animales 181 (67 activas) · chequeos 35 · pesajes 854 · monitoreos 4.358 · mov_inv 235 · aplicaciones 27 / cierres 25 · rt 3.541 · fin_gastos 4.672 · fin_ingresos 253 · gan 304 = log · gan_movimientos 78 · compras 51 · libro vs stock 1 (TecniFeed Boro). [corrida: 2026-11-26-jueves]

## Corrida 2026-11-30-lunes

- Filed BRIGIDA #108 (P3, FDS accion_externa): aborto only in `ttto_raw`/tratamiento text; the engine needs an `hato_eventos` 'aborto'. New weekly probe: `hato_tratamientos.nombre/nota` or chequeo `ttto_raw ~* 'abort'` with no aborto event later than the last servicio. Baseline 1 (BRIGIDA). [corrida: 2026-11-30-lunes]
- Migration 200 NOT applied (ficha a6068a6d + evento 8cd9073c alive, no `respaldos.backup_200_*`); 201 NOT applied (no fn/trg `bloquear_edicion_aplicacion_cerrada`). Verify with these rows, not the ledger. [corrida: 2026-11-30-lunes]
- Chequeo b327f463 (2026-11-24) closed in data: 32/33 active vacas in 2 batches via the 202 agregar path (13 on 11-24, 19 on 11-27). GALLEGA #148 missing because 199 reactivated her after the visit. 0 derived events is correct (every service already existed). [corrida: 2026-11-30-lunes]
- `estado 'ok'` → vacia_apta does NOT mean open in practice: historic vacia_apta rows with service >30 d before the chequeo calved at term ~52%, same as estado NULL. Never infer open cows from `estado_raw 'ok'`. [corrida: 2026-11-30-lunes]
- Navigation: `hato_capturas_foto` uses `creado_en`; `hato_alertas_tick_runs` uses `ejecutado_at`; `hato_pesajes_leche` has no `updated_at`; `hato_chequeo_vacas` has no `observaciones_raw` (use `ttto_raw`); `hato_eventos` has no `cria_sexo`; `movimientos_diarios_productos.unidad` is enum `unidad_medida` (cast `::text` before coalesce). [corrida: 2026-11-30-lunes]
- Monitoreo dup groups on (sublote, fecha, plaga, monitor) = 100, latest 2026-04-27: historic baseline incl. the 58 accepted pairs of 076. Any group with created_at after 2026-11 is new. [corrida: 2026-11-30-lunes]
- Baselines: hato_eventos 811 · chv 1.545 · pesajes 905 (last 11-25) · tratamientos 34 · alertas 154 · capturas 24 · monitoreos 4.358 / 35 rondas · mov_inv 240 · inv_ops 20 · compras 54 · md 229 / mdp 998 · aplicaciones 28 / cierres 26 · rt 3.640 · fin_gastos 4.672 · fin_ingresos 253 · gan_mov 78 · globalgap_corr 1.684 · clima_resumen 2.010 · n_tup_del hato_eventos 1.318 / chv 217 / mov_inv 9 / aplicaciones 25. [corrida: 2026-11-30-lunes]

## Corrida 2026-12-03-jueves (sonda P0, ventana desde 11-30)
- Sonda P0 sin hallazgos. Ledger máx 20261202175423 (208). 207 y 208 verificadas: 2 ftg + 2 gan_mov descartado (autor Santiago), gan 304 = log 304, 0 pendientes; fin_inventario_ganado_movimientos con RLS, 4 políticas, anon sin SELECT, 4 aperturas a 2.693.242 (307/38/119/65). No re-auditar 200/207/208. [corrida: 2026-12-03-jueves]
- 205 (bloquear_borrado_aplicaciones_cerradas, 20261130173552) y 206 (evergreen_dosis_unidades, 20261130233904) VIVAS; ficheros solo en PR #501 (rama claude/project-thread-8oq5ay), filado como ESCO-195. El nombre del ledger no lleva número. [corrida: 2026-12-03-jueves]
- Siguiente número libre tras barrer ramas: 210 (204 en po-fds-187, 209 en esco-sql-grafo-*). [corrida: 2026-12-03-jueves]
- El trigger de la 197 ya se ejercitó (inserts de la 207 con created_by de Santiago). [corrida: 2026-12-03-jueves]
- Líneas base: hato_eventos 810 · animales 180 (67 activas) · chv 1.545 · pesajes 905 (último 11-25) · tratamientos 34 · monitoreos 4.358 / 35 rondas · mov_inv 243 · aplicaciones 28 / cierres 27 · rt 3.640 (último 11-28) · fin_gastos 4.674 · fin_ingresos 254 · gan 304 = log · clima_resumen 2.013 · libro vs stock 1 (TecniFeed Boro). [corrida: 2026-12-03-jueves]
- REFUTADO por el orquestador: «traza evento_creado ok del 11-26 sin hato_eventos» — la respuesta fue «no» (parto_proximo), el detalle dice omitido=true motivo respuesta_sin_evento. No es pérdida. [corrida: 2026-12-03-jueves]

## Corrida 2026-12-07-lunes
- sin_hallazgos. Ledger max 20261202175423 (208). Branch sweep: 204 po-fds-187, 205/206 project-thread-8oq5ay + po-viernes-195-pr501-al-dia, 209 esco-sql-grafo-*. Next free 210. esco_glosario not live. [corrida: 2026-12-07-lunes]
- The 12-05 inseminations (PAULA #152, ENIGMA #119, Matt) are correct: pajilla_uso linked, lot 4a283fc0 7−6=1. Every Telegram parto since 09-15 has cria_destino; retenidas = fichas (2). Do not re-audit. [corrida: 2026-12-07-lunes]
- Ganado: since 08-17, 3 ajustes (net −1) and 5 traslados have no 208 row. This is the design of the monthly reconciliation card, do not file. Watch: a `muerte` gan_movimiento without a figm row. [corrida: 2026-12-07-lunes]
- n_tup_del: hato_eventos 1.320 (+2: 1 = migration 200, 1 = service-role create+delete, probably Telegram Deshacer) · mov_inv 13 (+4) · aplicaciones 26 (+1), net rows unchanged: probably 205/206 po_sonda rehearsals (unproved) · chv 217 · monitoreos 190 · compras 11 · gan_mov 4 · figm 0. [corrida: 2026-12-07-lunes]
- Navigation: hato_pajillas_uso uses fecha_uso; v_hato_pajillas_stock exposes cantidad_inicial/usos/cantidad_actual; hato_correcciones has no registro_id (use datos_anteriores->>'id'); aplicaciones has no `nombre`; fin_inventario_ganado_movimientos uses `finca` text; pg_policy.polcmd is "char" (cast before UNION); v_hato_estado_actual has no estado_reproductivo. [corrida: 2026-12-07-lunes]
- Baselines: hato_eventos 812 · animales 180 (67 activas) · chequeos 35 / chv 1.545 · pesajes 905 (last 11-25; 12-02 Wednesday missing, ESCO-107/109 pattern) · tratamientos 34 · alertas 155 (1 pendiente) · quincenal 89 · capturas 24 · hato_correcciones 67 · monitoreos 4.358 / 35 rondas (last fecha 11-13) · mov_inv 243 · inv_ops 20 · compras 54 · productos 347 · md 229 / mdp 998 · aplicaciones 28 / cierres 27 · rt 3.738 (last 12-05) · fin_gastos 4.674 · fin_ingresos 254 · ftg 108 · gan_mov 80 · gan 304 = log · figm 4 · globalgap_corr 1.685 · clima_resumen 2.017 · policies 331 · funcs 81 · logs_auditoria 0 · libro vs stock 1 (TecniFeed Boro). [corrida: 2026-12-07-lunes]

## Corrida 2026-12-10-jueves (sonda P0)
- Sonda P0 sin hallazgos. Ledger máx 20261210040559 (213, `esco_sql_ejecutor_subconsultas_ventanas`); 210–213 con fichero en main e1b6c9e y entrada «Aplicada» en ledger.md. Vivas: 0 triggers/función de la 205 (revertida por 210), 7 de la 201 activos, vistas v_esco_* nuevas con `security_invoker`, anon 0 grants, firma nueva de `expresion()`. No re-auditar 210–213. [corrida: 2026-12-10-jueves]
- mov_inv n_tup_del 13→19 sin cambio de filas vivas (243): ensayo po_sonda de la 210 (ledger.md:361). Nueva línea base 19. Vigilar: la 210 vuelve a permitir borrar una aplicación cerrada sin devolver stock (ESCO-188, decidido 12-07); aplicaciones n_tup_del 26. [corrida: 2026-12-10-jueves]
- Hato 12-07..12-10: 4 eventos Telegram correctos (MONA servicio, FLACA parto macho_vendido, RICARENA aborto ~259 d tras servicio 03-25 — confirmar con Martha, VERONICA parto con cría #218 enlazada). FLACA: servicio 05-09 → parto 12-09 = 214 d (ver ESCO-200). [corrida: 2026-12-10-jueves]
- Navegación: `registros_trabajo.fraccion_jornal` es enum (castear `::text::numeric`); `clima_resumen_diario` usa `lluvia_total_mm` y `lecturas_count`; `tareas` no tiene `aplicacion_id` (el vínculo es `aplicaciones.tarea_id`). [corrida: 2026-12-10-jueves]
- Líneas base: hato_eventos 816 · animales 181 (68 activas) · chv 1.545 · pesajes 905 (último 11-25) · monitoreos 4.358 · mov_inv 243 · productos 0 negativos · aplicaciones 28 / n_tup_del 26 · md 229 · tareas 83 · rt 3.738 · fin_gastos 4.729 · gan 304 = log · gan_mov 80 · clima_resumen 2.020 · libro vs stock 1 (TecniFeed Boro). [corrida: 2026-12-10-jueves]

## Corrida 2026-12-14-lunes
- sin_hallazgos. Catálogo→fichero limpio: el objeto vivo de oid más alto es v_esco_gastos_pendientes (216, oid 179961). Método: ordenar pg_class/pg_proc/pg_trigger/pg_policy por oid desc y mapear al fichero. No detecta un CREATE OR REPLACE (conserva el oid). [corrida: 2026-12-14-lunes]
- 12 funciones heredadas sin fichero en src/sql (generar_codigo_tarea, obtener_jornales_semana, update_*_updated_at…), oids bajos, anteriores a las migraciones. Línea base, no filar. [corrida: 2026-12-14-lunes]
- La 215 está aplicada: produccion 159, 0 grupos duplicados de nivel lote. No re-auditar. [corrida: 2026-12-14-lunes]
- ESCO-200 ejercitado en vivo (FLACA secado_due descartada por hecho_registrado el 12-12); ficha cerrada. [corrida: 2026-12-14-lunes]
- Grupos servicio mismo-día = 32, todos creados ≤2026-09-08. Nueva línea base 32. [corrida: 2026-12-14-lunes]
- Vigilar: La Vega Principal 2027 a 21–26 kg/árbol (máx histórico 17,8), consistente en produccion y etapas. 36,8 t despachadas sin fin_ingreso (último ingreso P2027 con fecha 10-12): retraso de captura, no defecto. [corrida: 2026-12-14-lunes]
- Navegación: hato_pesajes_leche usa litros_am/litros_pm; produccion usa ano y no tiene created_by; hato_eventos no tiene detalle; produccion_etapas_lote: etapa clasificado|despachado, kg, fecha_corte; castear relkind/tgname a ::text en uniones de catálogo (42725). [corrida: 2026-12-14-lunes]
- Deltas: hato_eventos 812→817 · pesajes 905→951 (hueco del 12-02 cerrado por foto el 12-12) · alertas 155→158 · fin_gastos 4.674→4.729 · monitoreos 4.358 (=, último 11-13) · mov_inv 243 (=, último 11-30) · gan 304 = log. [corrida: 2026-12-14-lunes]

## Corrida 2026-12-17-jueves (sonda P0)
- Sonda sin hallazgos. Ledger máx `20261214172211` (217), con fichero en main y `ledger.md:368`. Postcondiciones: 0 razas en mayúscula, clave `dias_ventana_vacia_por_raza` existe, respaldo 217 con 20 filas. No re-auditar la 217. [corrida: 2026-12-17-jueves]
- Un parto por Telegram NO cambia `etapa` novilla→vaca (ESCO-204). Línea base: 1 activa con parto y `etapa<>'vaca'` (PAZ #184). Cualquier aumento es nuevo. [corrida: 2026-12-17-jueves]
- Monitoreo se reanudó el 2026-12-16 (+24 filas). 2 grupos duplicados de Clara a 1,7 min (sublote ffaba306): vigilar. FUERZA #167 tiene 2 servicios del 04-09 (importación + Telegram 09-08), dentro del balde conocido de 32 grupos. [corrida: 2026-12-17-jueves]
- Navegación: `hato_eventos` tiene `fuente` y `cria_destino`. `monitoreos` tiene `monitor` (texto), `arboles_monitoreados`, `arboles_afectados`. [corrida: 2026-12-17-jueves]
- Líneas base: hato_eventos 819 · animales 181 · chv 1.545 · pesajes 951 (último 12-09) · monitoreos 4.382 · mov_inv 243 · aplicaciones 28 / n_tup_del 26 · md 229 / mdp 998 · rt 3.862 · fin_gastos 4.775 · fin_ingresos 255 · gan 304 = log · gan_mov 80 · figm 4 · libro vs stock 1 (TecniFeed Boro) · clima 288/24 h. [corrida: 2026-12-17-jueves]

## Corrida 2026-12-21-lunes
- Filed ESCO-207 (P3, FDS datos): CUÑA #43 secado_real 2026-10-28 (alerta 44a09cf2, «si» remoto de Gerencia) con 6 pesajes después (11-04..12-09, 9–14 L), sin parto; CUCA #141 (misma alerta, respondida en campo) sí dejó de pesarse. Evento c04d5799. [corrida: 2026-12-21-lunes]
- SONDA SEMANAL NUEVA: secado_real seguido de un pesaje >0 L sin parto/aborto entre medio. Línea base 10 eventos / 9 animales; único vivo CUÑA #43 (ESCO-207). Cualquier caso nuevo en esa condición es nuevo. El roster de pesaje (ocrPesaje.ts:117) no mira el secado. [corrida: 2026-12-21-lunes]
- 217 sostenida en uso real: 0 razas fuera del catálogo; 37 con raza (19 holstein, 10 jersey, 8 jerhol), 31 activas sin raza. Ediciones web del 12-14 en mayúscula fueron normalizadas por la 217; las del 12-18 entraron ya en minúscula. Tick animales_sin_raza 171→161→144 = 181−37. No re-auditar. [corrida: 2026-12-21-lunes]
- Monitoreo se reanudó: Ronda 36 (12-16..17, 42 obs, lotes 1–4). La premisa «sin rondas desde 11-13» de ESCO-194 quedó vieja; Santa Rosa (lote 10, activo) sin dato desde 2026-04-25. [corrida: 2026-12-21-lunes]
- Catálogo→fichero limpio: oid más alto = respaldos.backup_217_hato_animales_raza (180009). Ledger máx 20261214172211. [corrida: 2026-12-21-lunes]
- «Parcheo plateo» (dca063d6) creada, recapturada y cerrada el 12-21 12:18–12:41Z, con fecha declarada 12-17. Consumo = Salida. Las 158 globalgap_correcciones de esa ventana son previas al cierre: no es ESCO-188. [corrida: 2026-12-21-lunes]
- 6 gastos Caballos con fecha feb–jul creados 12-17 03:16Z: captura tardía legítima, 0 duplicados. [corrida: 2026-12-21-lunes]
- Navegación: hato_pesajes_leche NO tiene captura_foto_id (columnas: id, animal_id, fecha, litros_am, litros_pm, litros_total, fuente, created_at, created_by); globalgap_correcciones usa fila_id (no registro_id) y tiene aplicacion_id; hato_alertas tiene respuesta/respondida_por/destinatario_telegram_id/datos; hato_correcciones NO tiene created_at. [corrida: 2026-12-21-lunes]
- n_tup_del: aplicaciones_cierre 2 (era 1 en 10-01) · hato_eventos 1.325 · mov_inv 19 · aplicaciones 26 · chv 217 · monitoreos 190 · compras 11 · gan_mov 4 · pesajes 2. [corrida: 2026-12-21-lunes]
- Vigilar: MAGNIFICA #103 pasó su PP 2026-12-09 sin parto registrado (parto_proximo expirada). Si el jueves sigue sin parto, preguntar. Pesaje del miércoles 12-16 no está (último 12-09); patrón ESCO-107/109, no filado. [corrida: 2026-12-21-lunes]
- Líneas base: hato_eventos 819 · animales 181 (68 activas) · chequeos 35 / chv 1.545 (último 11-24) · pesajes 951 (último 12-09) · alertas 158 · hato_correcciones 102 · quincenal 90 · capturas 26 · monitoreos 4.400 / 36 rondas · mov_inv 245 · aplicaciones 29 / cierres 28 · md 233 / mdp 1.006 · compras 54 · rt 3.899 · fin_gastos 4.808 · fin_ingresos 255 · gan 304 = log · gan_mov 80 · figm 4 · globalgap_corr 1.843 · clima_resumen 2.031 (90 d: ok 71 / parcial 8 / reconstruido 10) · libro vs stock 1 (TecniFeed Boro) · logs_auditoria 0. [corrida: 2026-12-21-lunes]
- ESCO-187 (CAMILA #154 / CARLA #156) cerrada por Santiago sin corregir: «Cerremos». NO re-filar. ESCO-204 parte de datos aplicada (218): línea base de activas con parto y `etapa<>'vaca'` = 0. [corrida: 2026-12-22-respuesta]
- ESCO-207 cerrada: secado falso de CUÑA #43 borrado (220). La sonda secado→pesaje sin parto baja a 9 eventos y queda sin caso vivo. [corrida: 2026-12-22-respuesta]

## Corrida 2026-12-24-jueves
- Sonda P0 sin hallazgos. Ledger máx `20261222163943` (221); 218–221 verificadas contra los objetos vivos (37 vistas security_invoker, 0 legibles por anon), no re-auditar. [corrida: 2026-12-24-jueves]
- «Parcheo plateo» dca063d6 (Cerrada) se borró el 12-21 13:52Z y se recreó como 588213e3: sus salidas se fueron sin devolver stock. Filado ESCO-208. Reemplaza la nota del 12-21 sobre dca063d6. [corrida: 2026-12-24-jueves]
- TÉCNICA: una Cerrada borrada deja un salto en la cadena (`saldo_anterior` ≠ `saldo_nuevo` previo del producto) y sube `n_tup_del` de aplicaciones_cierre. «Último saldo contra stock» no lo ve. En `globalgap_correcciones`: `corregido_en`, `operacion` en minúscula; línea base 2 borrados con estado Cerrada. [corrida: 2026-12-24-jueves]
- Vigilar: MAGNIFICA #103 lleva 15 días después de su fecha probable (12-09) sin parto; preguntar a Martha. CUÑA #43 y CUCA #141: parto probable 12-26. [corrida: 2026-12-24-jueves]
- n_tup_del: aplicaciones 27 · aplicaciones_cierre 3 · mov_inv 21 · hato_eventos 1.327 · monitoreos 190 · compras 11 · gan_mov 4 · pesajes 2. Líneas base: hato_eventos 818 · pesajes 951 (último 12-09) · monitoreos 4.400 / 36 rondas · mov_inv 245 · aplicaciones 29 / cierres 28 · registros_trabajo 3.899 · fin_gastos 4.821 · ganado 304 = registro. [corrida: 2026-12-24-jueves]

## Corrida 2026-12-28-lunes
- ESCO-191 / BRIGIDA #108 CERRADA: tras el aborto de la 223 el motor da `vacia_por_servir` con fechas nulas; simulado al 2027-01-03, 0 alertas. Las fechas crudas de `v_hato_estado_actual` salen del último chequeo y nadie las usa para decidir preñez. No re-auditar. [corrida: 2026-12-28-lunes]
- `conservarDatosGuardados` (hatoCorreccionChequeo.ts) no mira abortos: filado ESCO-211. Vaca expuesta = activa, `ultimo_aborto_fecha >= ultimo_servicio_fecha` y parto probable del chequeo en el futuro. Línea base 1 (BRIGIDA). [corrida: 2026-12-28-lunes]
- SONDA NUEVA, gastos repetidos: self-join por valor+negocio+región+concepto, creados con <10 min, fechas a <=3 días, mismas 8 primeras letras del nombre, valor > 50.000, creados desde 2026-07-01. Línea base 2 pares, los dos VILLETA LUZ (2026-06 y 2026-11): ESCO-212. [corrida: 2026-12-28-lunes]
- 222 sin uso real todavía: 0 `inventario_operaciones` con `operacion='eliminar_aplicacion'`. md5 vivo de prosrc c3486dcd… = archivo. [corrida: 2026-12-28-lunes]
- Líneas base: hato_eventos 823 · animales 181 / activas 67 · pesajes 1.004 (último 12-23; 12-16 y 12-23 cargados el 12-28) · alertas 158 · correcciones 103 · monitoreos 4.400 / 36 rondas · mov_inv 249 · compras 58 · aplicaciones 30 / cierres 28 · registros_trabajo 3.931 · fin_gastos 4.821 · ganado 304. n_tup_del: aplicaciones 30, cierre 6, mov_inv 30 (ensayos po_sonda de la 222, inferido). oid vivo más alto 180349. [corrida: 2026-12-28-lunes]
- MAGNIFICA #103 resuelta: parto 12-25, muerte 12-26, registros coherentes. Vigilar CUÑA #43 y CUCA #141 (parto probable 12-26): preguntar si no paren hacia el 01-05. [corrida: 2026-12-28-lunes]
- Navegación: `hato_animales` no tiene updated_at; `hato_alertas` usa `fecha_programada`; `hato_capturas_foto` usa `desenlace`; `v_esco_hato` usa `chapeta`, no `numero`. [corrida: 2026-12-28-lunes]

## Corrida 2026-12-31-jueves
- Sonda P0 sin hallazgos. Ledger máx `20261225192604` (223), oid más alto 180349 (igual al lunes). 222 sin uso real: 0 `eliminar_aplicacion`. [corrida: 2026-12-31-jueves]
- FILADO ESCO-214: partos de #177, #178, #182, #192 (12-28) y #184 (12-16) a 106–118 días de su único servicio. GALLETA #192 tiene pesajes de 18,5 L (12-02) y 21 L (12-09) antes del parto registrado. [corrida: 2026-12-31-jueves]
- TÉCNICA: editar una aplicación borra y recrea lotes, cálculos, productos y compras; los movimientos diarios se corrigen por borrado y recaptura. Comparar `datos_anteriores` de `globalgap_correcciones` con lo vivo antes de llamarlo pérdida. [corrida: 2026-12-31-jueves]
- Líneas base: hato_eventos 827 · animales 181 / activas 67 · pesajes 1.004 · monitoreos 4.436 · mov_inv 249 · compras 58 · aplicaciones 31 / cierres 28 · movimientos_diarios 239 · registros_trabajo 3.962 · fin_gastos 4.821 · ganado 304. [corrida: 2026-12-31-jueves]

## Corrida 2027-01-01-viernes
- ESCO-212: pre-estado igual. En los 30 recibos «VILLETA LUZ» desde 2023 solo se repiten $171.000 y $231.900. Borrador 224 (#548). [corrida: 2027-01-01-viernes]
- ESCO-214: pre-estado igual (13 eventos, todos `exacta`). Borrador 225 (#549). `hato_eventos` no tiene columna `notas`. [corrida: 2027-01-01-viernes]
