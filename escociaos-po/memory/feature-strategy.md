# Memoria — Feature Strategy

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida. **Solo corre el primer lunes de cada mes.**

## Estados aceptados
- **Epica H / S10 (Ajustes del Hato) NUNCA se construyo.** grep de
  `hato_alertas_config` en `src/` (excluyendo `supabase/functions`) devuelve cero
  referencias de frontend; `hatoSchemaContract.test.ts:653` lo dice explicitamente
  ("antes de que exista la UI de Ajustes"). Consecuencia: la unica forma de configurar
  destinatarios o apagar un tipo de alerta es SQL manual en produccion. Es el objeto
  de la propuesta #1 de esta corrida. [corrida: 2026-08-03-lunes]
- **El motor de alertas no tiene fecha de corte.** `hatoAlertas.ts:262,278` estampan
  `fecha_programada: fechaReferencia` para `rechequeo_due` y `servicio_sin_confirmacion`,
  asi que el estado derivado de un backfill genera alertas fechadas el dia del tick.
  `hato-alertas-tick.ts:279` despacha con un `for` plano, un mensaje por alerta — la
  agregacion "por franja" que exige Epica C nunca se implemento.
  [corrida: 2026-08-03-lunes]
- **La raza no se persiste desde el chequeo.** `calculosHato.ts:343-348` extrae raza
  (solo gyr/holstein) pero ni `hato-chequeo-commit.ts` ni la RPC 065 la escriben.
  **No proponer "persistir la raza del parser"**: cubre 2 de 4 razas y la decision del
  dueno (Notion V1 Hato Lechero, Tabla C#11) es que la dicta Martha.
  [corrida: 2026-08-03-lunes]
- **Ventana externa fija: visita a la finca 6-21 de agosto de 2026** (plan §8). Es el
  checkpoint que desbloquea la calibracion presencial de `servicio_sin_confirmacion` y
  `parto_proximo`, y la captura de razas con Martha. Cualquier propuesta del hato debe
  medirse contra esa ventana; la siguiente cadencia de chequeo es bimestral.
  [corrida: 2026-08-03-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|

## Navegacion
- Estado real de sesiones del hato: `docs/plan_hato_lechero_module.md` §8 (cierres por
  sesion) y §9 (registro de riesgos — **predijo la fatiga del bot y el quemado de
  confianza de Fernando como Alta/Critico**).
- Decisiones abiertas del dueno: Notion "V1 Hato Lechero"
  (`39867755-ed68-80e1-89b9-e8fb78371f62`), Tablas A-D. **Tabla D#2 (espera voluntaria
  60d) sigue sin confirmar** pese a decir "confirmar antes de que las alertas le
  escriban a Fernando".
- **Patron de referencia para captura masiva**: `src/components/produccion/CapturaCosechaGrid.tsx`
  + `useCapturaCosecha.ts` (reemplazo a `RegistrarProduccionDialog`). Es el precedente
  a citar en cualquier propuesta de grilla. Steppers de a uno que quedan:
  `src/components/inventory/ConteoFisico.tsx:64,207`. [corrida: 2026-08-03-lunes]
- **NO proponer prediccion de plagas / ML**: `docs/POC_PREDICCION_PLAGAS.md` es un
  NO-GO registrado con metodologia, y las condiciones empeoraron (cobertura por ronda
  cayendo porque Clara quedo sola desde mayo). Menos datos que cuando se rechazo.
  [corrida: 2026-08-03-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Alertas hato | 46 enviadas (2026-08-01 05:45), 1 respondida = **2%**. **43 de 46 son backlog del backfill** (18 rechequeo_due + 25 servicio_sin_confirmacion con fecha_programada 2026-07-23/24). Solo 3 secado_due tienen fechas reales | 2026-08-03-lunes |
| telegram_usuarios | 2 filas: Santiago (gerencia), David Garcia (campo). **Sin Fernando, sin Martha** | 2026-08-03-lunes |
| Completitud del hato | 80 activas · 80 sin raza · 19 sin fecha_nacimiento · 28 sin madre · 8 provisionales · **0 fichas completas** | 2026-08-03-lunes |
| Conteo fisico | 1 verificacion en toda la historia (4a595f8c, 2026-07-30): 223 lineas, **0 contadas**, "En proceso" | 2026-08-03-lunes |
| Superficie construida y vacia | hato_protocolos=0, hato_tratamientos=0 (sin ruta) · hato_pajillas=0 (**CON ruta viva en el sidebar**) | 2026-08-03-lunes |

## Archivo
(vacio)

## Corrida 2026-09-07-lunes
- **Recomendacion del mes: TERMINAR, NO EMPEZAR.** 19 hallazgos abiertos al inicio, seis de ellos defectos de la ronda de inventario en su primera semana de vida. Dos modulos a medio desplegar. Solo **1** propuesta paso la barra de evidencia (registro de desenlace de la captura por foto del hato).
- **REFUTADO — no hay backlog reproductivo en el hato.** Verificado 2026-09-07: **27 de 27 vacas en ordeno tienen parto registrado**; de 14 activas servidas hace >280 d, **0** carecen de parto posterior. El hueco de 73 dias desde el ultimo parto (2026-06-26) es variabilidad normal (2025-04, 2025-07 y 2026-02 tambien tuvieron cero). **No proponer una superficie de captura reproductiva masiva ni un «fix del backlog de partos».**
- **`sin_ciclo_reproductivo = 45` NO es hambre de datos**: son la mitad no productiva del hato (30 de 65 activas jamas tuvieron evento). El motor las omite **correctamente**. Refina el #68 sin reemplazarlo.
- **`hato_chequeo_vacas.estado` normalizado en 5 de 39 filas NO es defecto del parser**: `estado_raw` es NULL en 107 de 120 filas desde febrero — el veterinario deja la columna en blanco salvo problema. **No re-investigar.**
- **Ya ledgereado, no volver**: persistir `raza` desde el parser (#56) — el parser cubre 2 de 4 razas y el dueno decidio que Martha la dicta. Prediccion de plagas / ML: NO-GO registrado.
- **Columnas que costaron round-trips**: `hato_chequeo_vacas` no tiene `ultimo_servicio` (es `tipo_servicio`); `rondas_inventario` no tiene `alcance_total` (es `alcance_nota`).

## Corrida 2026-10-05-lunes

- Recomendación del mes: TERMINAR #299 (merge → deploy → 172 → 173 → 174) y medir respuesta a alertas 2 semanas antes de cualquier superficie nueva del hato. 1 sola propuesta: ESCO-139 (estado de lotes 8/9/10). [corrida: 2026-10-05-lunes]
- `lotes.activo` es carga útil en dos pantallas: useCostoKg.ts:81-84 (overhead por total_arboles) y usePriorizacionMonitoreo.ts:178 (universo de cobertura). Irlanda+Acueducto = 4.390 de 10.744 árboles activos (40,9 %). [corrida: 2026-10-05-lunes]
- Baseline monitoreo: rondas 27-31 = sólo Clara, 12 sublotes, 44-55 filas, cadencia ~5 semanas (rondas 22-26: 16-21 sublotes, 96-153 filas). [corrida: 2026-10-05-lunes]
- REFUTADO: «compras en cero = captura perdida». Gastos Aguacate de insumos desde 08-06 = 1 fila (MELAZA $110.000). No proponer gasto→compra. [corrida: 2026-10-05-lunes]
- Esco: facelift completo y aun así el uso cae 171 (mar) → 82 (ago) → 21 (sep) → 0 en 2 semanas. No proponer más inversión en Esco sin que el uso vuelva. [corrida: 2026-10-05-lunes]
- Columnas: compras no tiene `fecha` (fecha_compra/created_at); produccion usa `ano`. [corrida: 2026-10-05-lunes]

## Corrida 2026-10-29-jueves (primer jueves con el rol nuevo)
- 1 propuesta filada: ESCO-165, aviso de stock vivo en aplicaciones En ejecución (Movimientos + Cierre). El único chequeo de stock es al iniciar (IniciarEjecucionModal.tsx:112-140); el cierre depende del RAISE del RPC 106. Ácaro octubre: Acondicionador 0,76 / Acidurez 1,00 / Potenzol 2,00 contra 3,13 planeado c/u. Respuesta de Santiago: pendiente (sábado 10-31). [corrida: 2026-10-29-jueves]
- DESCARTADO (no proponer): «servicio_sin_confirmacion no se responde por Telegram». Martha y Santiago YA tienen `recibe=false` en esa clave (apagado desde la pantalla después de la 172). `secado_due` volvió a `recibe=true` para ellos (la 152 lo había apagado): la matriz se gestiona desde `/hato-lechero/alertas`. Mirar `telegram_alertas_suscripciones` antes de proponer algo de alertas. [corrida: 2026-10-29-jueves]
- DESCARTADO: «pesaje atrasado 17 días». El pesaje es semanal y se sube en PARES cada ~2 semanas; lag de carga 2-9 días por diseño. [corrida: 2026-10-29-jueves]
- DESCARTADO: lag de captura de labores (0,9-3,4 días por sesión en octubre). Sano. [corrida: 2026-10-29-jueves]
- No propuesto a propósito: Esco (18 mensajes/sem, 1 usuario), Novedades (revisión keep/retire es decisión de Santiago, ESCO-162). [corrida: 2026-10-29-jueves]
- Columnas: `aplicaciones_productos` no tiene aplicacion_id (va por `aplicaciones_mezclas.aplicacion_id`, `mezcla_id`); `movimientos_diarios_productos.movimiento_diario_id`; `telegram_alertas_suscripciones.alerta_clave` + `telegram_usuario_id`. [corrida: 2026-10-29-jueves]
- **REFUTACIÓN (Santiago, en vivo 2026-10-29)** · `feature-strategy/aplicaciones/faltante-planeado-por-producto` · «la fumigación de ácaro tiene 3 productos por debajo de lo planeado» · murió porque Acidurez, Acondicionador sys y Potenzol ph-D son correctores de pH intercambiables: el plan necesita 3,13 EN TOTAL y David usa los tres juntos (3,76 en bodega). El plan repite 3,13 bajo cada producto. **Nunca comparar planeado contra saldo por producto como señal de faltante**; solo registrado > saldo es señal real (ESCO-129). ESCO-165 se estrechó a eso. [corrida: 2026-10-29-jueves]
- **Decisiones de Santiago para ESCO-165 (en vivo, 2026-10-29), textuales para un futuro `preaprobado`:** «1. b · 2. b · 3. b · 4. no, se mantiene por lote. en el peor de los casos se divide por dias, pero nunca en la misma caneca · 5. David decide, pero no esta demas que reciba una sugerencia · 6. a, b aviso, C bloqueo. No se puede cerrar una aplicacion sin cuadre de inventario · 7. solo registro nada de comparar · 8. no mas, mantengamos un scope cerrado». Las preguntas están en el PRD de la ficha (sección 3). Uso de residuales con productos distintos por lote es **frecuente**, no un caso raro: no proponer avisos de faltante por producto suelto. [corrida: 2026-10-29-jueves]

## Corrida 2026-11-05-jueves
- 1 propuesta: ESCO-172 (una visita partida en R33/R34/R35). Causas de captura, no la regla de priorización: cerrarRonda (DashboardMonitoreoV3.tsx:941) cerró la R33 antes de cargar Salto S1, y GAP_DIAS_NUEVA_RONDA=5 (calculosMonitoreoV2.ts:52; Telegram GAP_DIAS=5) partió una visita de 6 días. R25 es el precedente. Opción A recomendada (adjuntar por ventana de fechas); C (cambiar la regla de priorización) no recomendada. [corrida: 2026-11-05-jueves]
- inventario_operaciones = 0 NO es fricción: fn_inventario_guardar solo está cableado a compra/movimiento/eliminar_compra, y desde 10-28 solo hubo 3 salidas del cierre. No proponer. [corrida: 2026-11-05-jueves]
- La captura de monitoreo usa la cuenta compartida aescociahass@gmail.com (monitor 'Clara' / 'Clara, David'); user_id no identifica a la persona. [corrida: 2026-11-05-jueves]
- Columnas: aplicaciones no tiene `nombre`; movimientos_inventario.tipo_movimiento es enum (::text antes de UNION). [corrida: 2026-11-05-jueves]

## Corrida 2026-11-12-jueves
- 1 propuesta (ESCO-180, P1 tras refutación CONFIRMADA): Esco SQL calcula "PyG" como ingresos − gastos y omite el costo de venta de ganado. Evidencia: chat_messages conv e1eaf257 (2026-11-10 02:55) "Tienes razón: el PyG es ingresos menos gastos"; prompt.ts sin regla de PyG/compra de ganado; regresión de la guarda de chat.tsx:420 (get_pyg_flujo_caja). Propuesto: tool consultar_pyg sobre construirPyG/costearVentasGanado (esco-consultas ya importa src/utils). [corrida: 2026-11-12-jueves]
- El uso de Esco VOLVIÓ con Esco SQL (19 turnos, 1 usuario, 11-10): la regla "no invertir en Esco sin uso" queda matizada — correcciones de exactitud sí; superficie nueva no. [corrida: 2026-11-12-jueves]
- DESCARTADO: "chequeo vencido 65 días". Intervalos históricos 61–105 días (mediana ~70). rechequeo_due es UNA fila de rebaño, no 32. No proponer enrutarlo salvo que Santiago lo pida. [corrida: 2026-11-12-jueves]
- Baseline ganado ceba 2026: compras 131 cab / $454,4M; ventas 169 cab / $868,0M; gastos Ganado (v_esco_gastos) $108,5M. [corrida: 2026-11-12-jueves]
- Columnas: hato_alertas no tiene `mensaje`; chat_messages = (conversation_id, role, content, metadata, created_at); los turnos de Esco SQL viven en chat_messages. [corrida: 2026-11-12-jueves]

## Corrida 2026-11-19-jueves
- 1 propuesta (ESCO-184): estado actual de monitoreo POR LOTE (rondaActualPorLote + edad máxima N, sugerido 21 d). R33 lotes 1-2 (10-28), R34 lotes 3-4 (11-03, fecha_fin NULL), R35 lotes 1-2 (11-13), 6 sublotes cada una vs 12 en R31/R32. rondaActualId farm-wide en 4 consumidores: usePriorizacionMonitoreo.ts:189, priorizacion-scouting.ts:224/538, chat.tsx:3735, v_esco_monitoreo.es_ultima_ronda (195:224). [corrida: 2026-11-19-jueves]
- DESCARTADO: subir GAP_DIAS a ~12 para unir mitades: encadena 10-28→11-03→11-13 en una ronda y duplica lecturas de lotes 1-2. No proponer. [corrida: 2026-11-19-jueves]
- Baseline: 5 lotes activos / 13 sublotes (Santa Rosa 1 sublote, sin monitoreo desde al menos R31). [corrida: 2026-11-19-jueves]
- No propuesto: Esco SQL (0 turnos Telegram desde 11-17, web 5 días sin uso), alertas gerencia (ESCO-150), pesaje en pares (by design). [corrida: 2026-11-19-jueves]

## Corrida 2026-11-26-jueves
- 1 propuesta: ESCO-190, chequeo por foto multipágina, «Agregar al chequeo existente» (fusión por animal) contra el reemplazo único de la RPC 065:119-122 y reemplazoChequeo.ts. Ficha de datos hermana ESCO-189. [corrida: 2026-11-26-jueves]
- Columnas: hato_capturas_foto usa creado_en/actualizado_en (no created_at), fotos_recibidas, storage_rutas; hato_chequeos no tiene updated_at. [corrida: 2026-11-26-jueves]
- Workaround sin código: subir TODAS las páginas en una sola tanda y confirmar el reemplazo recupera el chequeo completo (septiembre: 2 fotos → 34 filas). [corrida: 2026-11-26-jueves]
- Descartado con datos: Esco (0 turnos humanos desde 11-14), monitoreo por mitades (ESCO-184 abierta), aplicaciones cerradas (ESCO-188 abierta), pesaje en cero (en cadencia). [corrida: 2026-11-26-jueves]

## Corrida 2026-12-03-jueves
- 1 propuesta: ESCO-194, aviso semanal por Telegram de lotes de monitoreo con más de 14 días (regla de ESCO-184). Baseline 12-03: los 4 lotes vencidos (1-2 con 20 d, 3-4 con 30 d); cumplimiento 09-01..12-03: 71 % y 53 %. alertas_catalogo sin claves de aguacate. [corrida: 2026-12-03-jueves]
- Vocabulario de tareas en Esco SQL: el orquestador lo filó como ESCO-193 (FDS propuesta, falla V1: verificar un prompt exige una evaluación pagada). [corrida: 2026-12-03-jueves]
- No re-proponer chequeo multipágina hasta medir el primer chequeo con la ruta «agregar» (~enero). Instrumentar Unidades/conciliación: descartado por ahora (1 día de vida). [corrida: 2026-12-03-jueves]
- Columnas: telegram_usuarios.modulos_permitidos (text[]), rol_bot, nombre_display. monitoreos.user_id = cuenta compartida aescociahass@gmail.com. [corrida: 2026-12-03-jueves]

## Corrida 2026-12-10-jueves
- 1 propuesta: ESCO-201, aviso de captura tardía de gastos en P&G/Flujo (advertencia info desde created_at, paridad Deno, requiere_deploy). Baseline % del valor de gastos capturado a 5/15 días del cierre: jun 76/81, jul 94/94, ago 87/94, sep 100/100, oct 84/84, nov 56/100. [corrida: 2026-12-10-jueves]
- «Datos al corte» (formatoUnidades.ts:34) = hora de lectura (leido_en), NO completitud de captura. El canal para avisos de cifra incompleta es `advertencias` de construirPyG (AdvertenciasReporte.tsx). [corrida: 2026-12-10-jueves]
- Ingresos también entran en lotes, con poco volumen: no proponer aparte. Notion no tiene decisión previa sobre cierre de mes. No proponer: Esco mientras ESCO-198 siga abierta; «Aplicacion Enmienda» Calculada desde 07-24 (decisión de Santiago); tablas muertas sin demanda. [corrida: 2026-12-10-jueves]

## Corrida 2026-12-17-jueves
- 1 propuesta: ESCO-205, aviso al registrar parto por Telegram sin servicio en ventana de gestación 240–310 d (criaAutomatica.ts:41-42). Diciembre: 3 de 4 partos fuera de lo normal (PAZ 106 d, FLACA 214 d, FUERZA 244 d); sep–nov 7/7 entre 264 y 286 d. [corrida: 2026-12-17-jueves]
- Captura de partos: 11/11 desde 2026-09-01 por Telegram. No proponer superficies web de parto. [corrida: 2026-12-17-jueves]
- Ningún camino (Telegram ni web) promueve etapa novilla→vaca en un parto: es defecto, filado como ESCO-204 (decisión), no propuesta. [corrida: 2026-12-17-jueves]
- Columnas: hato_animales no tiene num_partos (vive en v_hato_estado_actual); hato_animales.import_meta->>'origen'/'fuente' marca la cría automática. [corrida: 2026-12-17-jueves]
- ESCO-193 (nombres de labores en Esco SQL) cerrada por Santiago como cubierta por #502. Re-filar solo con un caso nuevo. [corrida: 2026-12-22-respuesta]

## Corrida 2026-12-24-jueves
- 1 propuesta: ESCO-208, devolver el stock al eliminar una aplicación (`AplicacionesList.tsx:225-331` borra las salidas sin tocar `productos`). 2 de 2 Cerradas borradas dejaron stock descontado: efb7d569 (11-23, 6 movimientos a mano, 1 de 6 exacto) y dca063d6 (12-21, faltan 0,04 L de Acetogan y Roundup). [corrida: 2026-12-24-jueves]
- La cita de Santiago del 12-07 cubre solo conservar el botón de eliminar Cerradas. No hay cita suya sobre el stock: la frase «sin devolver stock, decidido el 12-07» del reporte 12-10 no se sostiene. [corrida: 2026-12-24-jueves]
- Los 15 días de `DIAS_AVISO_MES_CERRADO` salieron de la spec de ESCO-201, no de Santiago. `reportesFinancierosComun.ts`, `calculosPyG.ts` y `calculosFlujoCaja.ts` están en las rutas vigiladas de esco-consultas: tocarlos pide redeploy de las dos funciones. [corrida: 2026-12-24-jueves]
- DESCARTADO: proveedor obligatorio en gastos (sin necesidad declarada); modo «registrar aplicación ya hecha» (7 de 8 desde el 10-01 se crean después de iniciar, sin daño probado). [corrida: 2026-12-24-jueves]

## Corrida 2026-12-31-jueves
- 1 propuesta: ESCO-216, copiar el presupuesto del año anterior (`fin_presupuestos` 2027 = 0 filas; 2026 = 36 filas, $789,6M, cargadas 04-02..04-07). Opción A: copia sin ajuste, solo si el año está vacío. ESCO-215 (gastos de diciembre en enero): recomendada A, aviso con botón; cambiar el período por defecto descuadra la lista con el tablero. [corrida: 2026-12-31-jueves]
- Baseline presupuesto Aguacate 2026: $730,0M ejecutados, $229,8M (31 %) en conceptos sin presupuesto; T4 76 %. Mayor: Gastos de Supervisión, $156,1M. [corrida: 2026-12-31-jueves]
- DESCARTADO: aviso «pesajes antes del parto». 8 de 16 partos desde 09-01 tienen pesajes en los 45 días previos; solo en primerizas sería 1 de 5 (GALLETA). Reabrir con un segundo caso. [corrida: 2026-12-31-jueves]
- `usePresupuestoData.fetchPresupuesto` ignora `budgetsRes.error`: una lectura fallida se ve como «sin presupuesto». [corrida: 2026-12-31-jueves]
