-- 214: Esco SQL — v_esco_produccion trae el área del lote (kg por hectárea).
-- ESCRITA, SIN APLICAR. Aplicar solo con el sí de Santiago.
--
-- Por qué: «¿qué lote tuvo mejor productividad por árbol y por hectárea?» no tenía respuesta: ninguna
-- vista v_esco_* trae lotes.area_hectareas, y Esco decía «no puedo calcular kg/ha» aunque el dato existe
-- (9 lotes, todos con área). Medido en el set dev de Esco SQL del 2026-12-10.
--
-- Qué cambia:
--   * CREATE OR REPLACE de public.v_esco_produccion con el MISMO cuerpo de la 192 y una columna nueva
--     al final: area_hectareas (lotes.area_hectareas, numeric). Las 10 columnas de la 192 quedan en su
--     orden; CREATE OR REPLACE VIEW solo permite agregar al final. security_invoker y los GRANT se
--     conservan (CREATE OR REPLACE no los toca).
--   * CREATE OR REPLACE de esco_sql_privado.catalogo() con la columna nueva, generado desde
--     src/utils/escoSql/catalogoConsulta.json (scripts/esco-sql/generar-catalogo.mjs).
-- No cambia la regla de consolidación (un registro a nivel lote gana; con duplicados a nivel lote gana
-- el más reciente; si no hay, suma de sublotes), ni otra vista, ni el ejecutor, ni la RLS.
--
-- Pre-guardas: md5 de pg_get_viewdef de la vista = el de la 192 (medido 2026-12-10) y md5(prosrc) de
-- catalogo() = el de la 212. Post-guardas: la columna existe y es numeric, security_invoker sigue,
-- anon sin SELECT y authenticated con SELECT, cada columna del catálogo existe en su vista, 23 vistas en
-- el catálogo, ACL de catalogo() intacto. Filas de dominio: cero.
-- Orden: migración primero, `functions deploy esco-consultas` después (el prompt nombra la columna; sin
-- la migración la base rechaza esas consultas con columna_no_admitida: falla cerrado).

BEGIN;

DO $pre$
DECLARE v text;
BEGIN
  SELECT md5(pg_get_viewdef('public.v_esco_produccion'::regclass)) INTO v;
  IF v IS DISTINCT FROM 'e2d3abaadac7320af7c7107454bf629f' THEN
    RAISE EXCEPTION '214: v_esco_produccion viva no es la de la 192 (md5 %)', v;
  END IF;
  SELECT md5(p.prosrc) INTO v FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'esco_sql_privado' AND p.proname = 'catalogo';
  IF v IS DISTINCT FROM 'ce0de20500ecaf9858e4e5d693aa8a37' THEN
    RAISE EXCEPTION '214: catalogo() vivo no es el de la 212 (md5 %)', v;
  END IF;
END $pre$;

CREATE OR REPLACE VIEW public.v_esco_produccion WITH (security_invoker = true) AS
WITH nivel_lote AS (
  SELECT DISTINCT ON (lote_id, ano, cosecha_tipo)
         lote_id, ano, cosecha_tipo, kg_totales, arboles_registrados, kg_exportacion, kg_nacional
  FROM public.produccion
  WHERE sublote_id IS NULL
  ORDER BY lote_id, ano, cosecha_tipo, updated_at DESC NULLS LAST, created_at DESC NULLS LAST, id
), solo_sublotes AS (
  SELECT p.lote_id, p.ano, p.cosecha_tipo,
         sum(p.kg_totales)          AS kg_totales,
         sum(p.arboles_registrados) AS arboles_registrados,
         sum(p.kg_exportacion)      AS kg_exportacion,
         sum(p.kg_nacional)         AS kg_nacional
  FROM public.produccion p
  WHERE p.sublote_id IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM public.produccion q
      WHERE q.sublote_id IS NULL AND q.lote_id = p.lote_id AND q.ano = p.ano AND q.cosecha_tipo = p.cosecha_tipo)
  GROUP BY p.lote_id, p.ano, p.cosecha_tipo
), u AS (
  SELECT *, 'lote'::text AS nivel FROM nivel_lote
  UNION ALL
  SELECT *, 'sublotes'::text AS nivel FROM solo_sublotes
)
SELECT
  u.lote_id,
  l.nombre                AS lote,
  u.ano,
  u.cosecha_tipo,
  u.kg_totales,
  u.arboles_registrados,
  round(u.kg_totales / NULLIF(u.arboles_registrados, 0), 2) AS kg_por_arbol,
  u.kg_exportacion,
  u.kg_nacional,
  u.nivel,
  l.area_hectareas
FROM u
LEFT JOIN public.lotes l ON l.id = u.lote_id;

CREATE OR REPLACE FUNCTION esco_sql_privado.catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $catalogo$
-- CATALOGO_GENERADO_INICIO
SELECT '{"version":1,"views":[{"name":"v_esco_aplicaciones","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_aplicacion","type":"text","sql_type":"text"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"},{"name":"fecha_inicio_planeada","type":"date","sql_type":"date"},{"name":"fecha_fin_planeada","type":"date","sql_type":"date"},{"name":"fecha_inicio_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_fin_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_cierre","type":"date","sql_type":"date"},{"name":"lotes_planeados","type":"text","sql_type":"text"},{"name":"lotes_ejecutados","type":"text","sql_type":"text"},{"name":"costo_total_insumos","type":"numeric","sql_type":"numeric"},{"name":"costo_total_mano_obra","type":"numeric","sql_type":"numeric"},{"name":"costo_total","type":"numeric","sql_type":"numeric"},{"name":"jornales_utilizados","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_diario","columns":[{"name":"movimiento_diario_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria_producto","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_lotes","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"total_arboles","type":"integer","sql_type":"integer"},{"name":"calibracion_litros_arbol","type":"numeric","sql_type":"numeric(10,4)"},{"name":"tamano_caneca","type":"integer","sql_type":"integer"},{"name":"canecas_planeadas","type":"numeric","sql_type":"numeric"},{"name":"kilos_planeados","type":"numeric","sql_type":"numeric"},{"name":"litros_mezcla_planeados","type":"numeric","sql_type":"numeric"},{"name":"canecas_aplicadas","type":"numeric","sql_type":"numeric"},{"name":"bultos_aplicados","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"},{"name":"costo_insumos","type":"numeric","sql_type":"numeric"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo_mano_obra","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_productos","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_planeada","type":"numeric","sql_type":"numeric"},{"name":"cantidad_real","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"}]},{"name":"v_esco_clima_diario","columns":[{"name":"fecha","type":"date","sql_type":"date"},{"name":"station_id","type":"text","sql_type":"text"},{"name":"temp_c_min","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_max","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"humedad_pct_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"lluvia_mm","type":"numeric","sql_type":"numeric"},{"name":"lluvia_estado","type":"text","sql_type":"text"},{"name":"viento_kmh_avg","type":"numeric","sql_type":"numeric(6,2)"},{"name":"rafaga_kmh_max","type":"numeric","sql_type":"numeric(6,2)"},{"name":"radiacion_wm2_avg","type":"numeric","sql_type":"numeric(8,2)"},{"name":"horas_sol_duracion","type":"numeric","sql_type":"numeric(5,2)"},{"name":"tiene_fila","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_compras","columns":[{"name":"compra_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"costo_total","type":"numeric","sql_type":"numeric(12,2)"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"numero_factura","type":"text","sql_type":"text"}]},{"name":"v_esco_ganado_inventario","columns":[{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"potrero_activo","type":"boolean","sql_type":"boolean"},{"name":"novillos","type":"integer","sql_type":"integer"},{"name":"toros","type":"integer","sql_type":"integer"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"ultimo_peso_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"ultimo_peso_fecha","type":"date","sql_type":"date"}]},{"name":"v_esco_ganado_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"es_cambio_real","type":"boolean","sql_type":"boolean"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"novillos_delta","type":"integer","sql_type":"integer"},{"name":"toros_delta","type":"integer","sql_type":"integer"},{"name":"cabezas_delta","type":"integer","sql_type":"integer"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"grupo_id","type":"uuid","sql_type":"uuid"},{"name":"transaccion_ganado_id","type":"uuid","sql_type":"uuid"}]},{"name":"v_esco_ganado_pesos","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"}]},{"name":"v_esco_gastos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"proveedor","type":"text","sql_type":"text"}]},{"name":"v_esco_hato","columns":[{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"raza","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"fecha_nacimiento","type":"date","sql_type":"date"},{"name":"num_partos","type":"bigint","sql_type":"bigint"},{"name":"ultimo_parto_fecha","type":"date","sql_type":"date"},{"name":"ultimo_servicio_fecha","type":"date","sql_type":"date"},{"name":"ultimo_tipo_servicio","type":"text","sql_type":"text"},{"name":"ultima_confirmacion_prenez_fecha","type":"date","sql_type":"date"},{"name":"ultima_confirmacion_prenez_metodo","type":"text","sql_type":"text"},{"name":"ultimo_aborto_fecha","type":"date","sql_type":"date"},{"name":"fecha_probable_parto","type":"date","sql_type":"date"},{"name":"fecha_secar","type":"date","sql_type":"date"},{"name":"ultimo_secado_real_fecha","type":"date","sql_type":"date"},{"name":"ultimo_estado_chequeo","type":"text","sql_type":"text"},{"name":"ultimo_chequeo_fecha","type":"date","sql_type":"date"},{"name":"pl","type":"numeric","sql_type":"numeric"},{"name":"estado_reproductivo","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_eventos","columns":[{"name":"evento_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"fecha_confianza","type":"text","sql_type":"text"},{"name":"tipo_servicio","type":"text","sql_type":"text"},{"name":"toro","type":"text","sql_type":"text"},{"name":"fuente","type":"text","sql_type":"text"},{"name":"cria_destino","type":"text","sql_type":"text"},{"name":"cria_chapeta","type":"integer","sql_type":"integer"},{"name":"cria_estado","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_pesajes","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"fuente","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_produccion_quincenal","columns":[{"name":"anio","type":"integer","sql_type":"integer"},{"name":"mes","type":"integer","sql_type":"integer"},{"name":"quincena","type":"integer","sql_type":"integer"},{"name":"fecha_inicio","type":"date","sql_type":"date"},{"name":"fecha_fin","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"num_vacas_ordeno","type":"integer","sql_type":"integer"},{"name":"origen_dato","type":"text","sql_type":"text"}]},{"name":"v_esco_ingresos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(15,2)"},{"name":"cosecha","type":"text","sql_type":"text"},{"name":"cliente","type":"text","sql_type":"text"},{"name":"finca","type":"text","sql_type":"text"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"es_venta","type":"boolean","sql_type":"boolean"},{"name":"origen","type":"text","sql_type":"text"}]},{"name":"v_esco_insumos_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"tipo_movimiento","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"saldo_anterior","type":"numeric","sql_type":"numeric(12,2)"},{"name":"saldo_nuevo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"valor_movimiento","type":"numeric","sql_type":"numeric(12,2)"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"aplicacion","type":"text","sql_type":"text"},{"name":"factura","type":"text","sql_type":"text"},{"name":"provisional","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_inventario","columns":[{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_actual","type":"numeric","sql_type":"numeric(12,2)"},{"name":"stock_minimo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"estado","type":"text","sql_type":"text"},{"name":"activo","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_jornales","columns":[{"name":"registro_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"tarea","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"tipo_persona","type":"text","sql_type":"text"},{"name":"persona","type":"text","sql_type":"text"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_monitoreo","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"sublote_id","type":"uuid","sql_type":"uuid"},{"name":"sublote","type":"text","sql_type":"text"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"fecha_primera","type":"date","sql_type":"date"},{"name":"fecha_ultima","type":"date","sql_type":"date"},{"name":"arboles_afectados","type":"bigint","sql_type":"bigint"},{"name":"arboles_monitoreados","type":"bigint","sql_type":"bigint"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_observaciones","type":"bigint","sql_type":"bigint"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"es_ultima_ronda_lote","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_monitoreo_ronda_plaga","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"arboles_afectados","type":"numeric","sql_type":"numeric"},{"name":"arboles_monitoreados","type":"numeric","sql_type":"numeric"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_lotes","type":"bigint","sql_type":"bigint"},{"name":"n_observaciones","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_presupuesto","columns":[{"name":"presupuesto_id","type":"uuid","sql_type":"uuid"},{"name":"anio","type":"integer","sql_type":"integer"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"monto_anual","type":"numeric","sql_type":"numeric(15,2)"}]},{"name":"v_esco_produccion","columns":[{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"ano","type":"integer","sql_type":"integer"},{"name":"cosecha_tipo","type":"text","sql_type":"text"},{"name":"kg_totales","type":"numeric","sql_type":"numeric"},{"name":"arboles_registrados","type":"bigint","sql_type":"bigint"},{"name":"kg_por_arbol","type":"numeric","sql_type":"numeric"},{"name":"kg_exportacion","type":"numeric","sql_type":"numeric"},{"name":"kg_nacional","type":"numeric","sql_type":"numeric"},{"name":"nivel","type":"text","sql_type":"text"},{"name":"area_hectareas","type":"numeric","sql_type":"numeric(10,2)"}]},{"name":"v_esco_tareas","columns":[{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_tarea","type":"text","sql_type":"text"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"prioridad","type":"text","sql_type":"text"},{"name":"fecha_estimada_inicio","type":"date","sql_type":"date"},{"name":"fecha_estimada_fin","type":"date","sql_type":"date"},{"name":"fecha_inicio_real","type":"date","sql_type":"date"},{"name":"fecha_fin_real","type":"date","sql_type":"date"},{"name":"jornales_estimados","type":"numeric","sql_type":"numeric"},{"name":"lotes","type":"text","sql_type":"text"},{"name":"jornales_registrados","type":"numeric","sql_type":"numeric"}]}]}'::jsonb;
-- CATALOGO_GENERADO_FIN
$catalogo$;

DO $post$
DECLARE v_mal text; v_falta int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                  AND table_name = 'v_esco_produccion' AND column_name = 'area_hectareas' AND data_type = 'numeric') THEN
    RAISE EXCEPTION '214: v_esco_produccion no trae area_hectareas numeric';
  END IF;
  IF NOT (SELECT coalesce(reloptions, '{}'::text[]) @> ARRAY['security_invoker=true'] FROM pg_class
           WHERE oid = 'public.v_esco_produccion'::regclass) THEN
    RAISE EXCEPTION '214: v_esco_produccion perdió security_invoker';
  END IF;
  IF has_table_privilege('anon', 'public.v_esco_produccion', 'SELECT')
     OR NOT has_table_privilege('authenticated', 'public.v_esco_produccion', 'SELECT') THEN
    RAISE EXCEPTION '214: ACL incorrecta en v_esco_produccion';
  END IF;
  SELECT count(*) INTO v_falta
    FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views') v,
         jsonb_array_elements(v->'columns') c
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic
                      WHERE ic.table_schema = 'public' AND ic.table_name = v->>'name' AND ic.column_name = c->>'name');
  IF v_falta <> 0 THEN RAISE EXCEPTION '214: % columnas del catálogo no existen en su vista', v_falta; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views')) <> 23 THEN
    RAISE EXCEPTION '214: el catálogo no tiene las 23 vistas';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views') v,
                       jsonb_array_elements(v->'columns') c
                  WHERE v->>'name' = 'v_esco_produccion' AND c->>'name' = 'area_hectareas') THEN
    RAISE EXCEPTION '214: el catálogo no trae v_esco_produccion.area_hectareas';
  END IF;
  IF NOT has_function_privilege('authenticated', 'esco_sql_privado.catalogo()', 'EXECUTE')
     OR has_function_privilege('anon', 'esco_sql_privado.catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION '214: el ACL de catalogo() cambió';
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción, con aprobación): CREATE OR REPLACE VIEW no puede quitar columnas:
-- DROP VIEW public.v_esco_produccion y recrearla con el cuerpo de la 192 (mismos GRANT: SELECT a
-- authenticated y service_role); reaplicar el CREATE OR REPLACE de catalogo() con el cuerpo de la 212.
