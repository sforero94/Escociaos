-- 216: Esco SQL — factura en v_esco_gastos, vista nueva v_esco_gastos_pendientes y factura, lote y
-- vencimiento en v_esco_compras.
-- ESCRITA, SIN APLICAR. Aplicar solo con el sí de Santiago.
--
-- Por qué: «¿qué gastos no tienen factura?» y «¿hay gastos pendientes?» no tenían respuesta. v_esco_gastos
-- no traía fin_gastos.url_factura y solo muestra estado = 'Confirmado', así que Esco contestaba sin dato o
-- inventaba. Medido en el set dev de Esco SQL del 2026-12-10. Hoy (2026-12-10) fin_gastos tiene 4.729
-- filas, todas Confirmado, y solo 1 con url_factura: la respuesta honesta es «casi ninguno tiene factura
-- adjunta en el sistema» y «no hay pendientes».
--
-- Qué cambia:
--   * CREATE OR REPLACE de public.v_esco_gastos con el MISMO cuerpo de la 192 y una columna nueva al final:
--     tiene_factura (url_factura no vacía). Sigue filtrando estado = 'Confirmado': los totales de gasto no
--     cambian. CREATE OR REPLACE conserva security_invoker y los GRANT.
--   * CREATE VIEW public.v_esco_gastos_pendientes (security_invoker): las mismas columnas más estado, con
--     estado <> 'Confirmado'. Vista aparte a propósito: si los pendientes entraran a v_esco_gastos, toda
--     suma que olvide el filtro mezclaría gasto no confirmado con el real.
--   * CREATE OR REPLACE de public.v_esco_compras con el MISMO cuerpo de la 212 y tres columnas al final:
--     tiene_factura (url_factura o link_factura no vacía), lote_producto (numero_lote_producto) y
--     fecha_vencimiento. Medido 2026-12-10: 54 compras, 0 con factura adjunta, 48 con lote, 47 con vencimiento.
--   * CREATE OR REPLACE de esco_sql_privado.catalogo() con las dos cosas (24 vistas), generado desde
--     src/utils/escoSql/catalogoConsulta.json (scripts/esco-sql/generar-catalogo.mjs).
--
-- Pre-guardas: md5 de la vista viva = el de la 192 (medido 2026-12-10), md5(prosrc) de catalogo() = el de la
-- 214, la vista nueva no existe. Post-guardas: columnas y tipos, security_invoker, ACL (anon sin SELECT,
-- authenticated con SELECT), cada columna del catálogo existe en su vista, 24 vistas en el catálogo, ACL de
-- catalogo() intacto, y el total de v_esco_gastos no cambió. Filas de dominio: cero.
-- Orden: migración primero, `functions deploy esco-consultas` después (sin la migración la base rechaza las
-- consultas que usan lo nuevo: falla cerrado).

BEGIN;

CREATE TEMP TABLE t216_antes ON COMMIT DROP AS
SELECT count(*) AS n, coalesce(sum(valor), 0) AS total FROM public.v_esco_gastos;

DO $pre$
DECLARE v text;
BEGIN
  SELECT md5(pg_get_viewdef('public.v_esco_gastos'::regclass)) INTO v;
  IF v IS DISTINCT FROM '99dac3b7ab448d89ad8212aa7658b843' THEN
    RAISE EXCEPTION '216: v_esco_gastos viva no es la de la 192 (md5 %)', v;
  END IF;
  SELECT md5(p.prosrc) INTO v FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'esco_sql_privado' AND p.proname = 'catalogo';
  IF v IS DISTINCT FROM 'ee38baa42ed778cee7b5b9e61edf833d' THEN
    RAISE EXCEPTION '216: catalogo() vivo no es el de la 214 (md5 %)', v;
  END IF;
  SELECT md5(pg_get_viewdef('public.v_esco_compras'::regclass)) INTO v;
  IF v IS DISTINCT FROM '37bfa504a33e34869f60073399e1edab' THEN
    RAISE EXCEPTION '216: v_esco_compras viva no es la de la 212 (md5 %)', v;
  END IF;
  IF to_regclass('public.v_esco_gastos_pendientes') IS NOT NULL THEN
    RAISE EXCEPTION '216: v_esco_gastos_pendientes ya existe';
  END IF;
END $pre$;

CREATE OR REPLACE VIEW public.v_esco_gastos WITH (security_invoker = true) AS
SELECT g.id,
       g.fecha,
       g.valor,
       g.nombre,
       n.nombre AS negocio,
       rg.nombre AS region,
       cg.nombre AS categoria,
       co.nombre AS concepto,
       p.nombre AS proveedor,
       (nullif(btrim(g.url_factura), '') IS NOT NULL) AS tiene_factura
FROM public.fin_gastos g
LEFT JOIN public.fin_negocios n ON n.id = g.negocio_id
LEFT JOIN public.fin_regiones rg ON rg.id = g.region_id
LEFT JOIN public.fin_categorias_gastos cg ON cg.id = g.categoria_id
LEFT JOIN public.fin_conceptos_gastos co ON co.id = g.concepto_id
LEFT JOIN public.fin_proveedores p ON p.id = g.proveedor_id
WHERE g.estado = 'Confirmado';

CREATE VIEW public.v_esco_gastos_pendientes WITH (security_invoker = true) AS
SELECT g.id,
       g.fecha,
       g.valor,
       g.nombre,
       n.nombre AS negocio,
       rg.nombre AS region,
       cg.nombre AS categoria,
       co.nombre AS concepto,
       p.nombre AS proveedor,
       (nullif(btrim(g.url_factura), '') IS NOT NULL) AS tiene_factura,
       g.estado
FROM public.fin_gastos g
LEFT JOIN public.fin_negocios n ON n.id = g.negocio_id
LEFT JOIN public.fin_regiones rg ON rg.id = g.region_id
LEFT JOIN public.fin_categorias_gastos cg ON cg.id = g.categoria_id
LEFT JOIN public.fin_conceptos_gastos co ON co.id = g.concepto_id
LEFT JOIN public.fin_proveedores p ON p.id = g.proveedor_id
WHERE g.estado IS DISTINCT FROM 'Confirmado';

CREATE OR REPLACE VIEW public.v_esco_compras WITH (security_invoker = true) AS
SELECT c.id AS compra_id,
       c.fecha_compra AS fecha,
       c.producto_id,
       pr.nombre AS producto,
       pr.categoria::text AS categoria,
       c.cantidad,
       c.unidad::text AS unidad,
       c.costo_unitario,
       c.costo_total,
       c.proveedor,
       c.numero_factura,
       (nullif(btrim(coalesce(nullif(btrim(c.url_factura), ''), c.link_factura)), '') IS NOT NULL) AS tiene_factura,
       c.numero_lote_producto AS lote_producto,
       c.fecha_vencimiento
FROM public.compras c
LEFT JOIN public.productos pr ON pr.id = c.producto_id;

REVOKE ALL ON public.v_esco_gastos_pendientes FROM PUBLIC, anon;
GRANT SELECT ON public.v_esco_gastos_pendientes TO authenticated, service_role;

CREATE OR REPLACE FUNCTION esco_sql_privado.catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $catalogo$
-- CATALOGO_GENERADO_INICIO
SELECT '{"version":1,"views":[{"name":"v_esco_aplicaciones","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_aplicacion","type":"text","sql_type":"text"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"},{"name":"fecha_inicio_planeada","type":"date","sql_type":"date"},{"name":"fecha_fin_planeada","type":"date","sql_type":"date"},{"name":"fecha_inicio_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_fin_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_cierre","type":"date","sql_type":"date"},{"name":"lotes_planeados","type":"text","sql_type":"text"},{"name":"lotes_ejecutados","type":"text","sql_type":"text"},{"name":"costo_total_insumos","type":"numeric","sql_type":"numeric"},{"name":"costo_total_mano_obra","type":"numeric","sql_type":"numeric"},{"name":"costo_total","type":"numeric","sql_type":"numeric"},{"name":"jornales_utilizados","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_diario","columns":[{"name":"movimiento_diario_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria_producto","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_lotes","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"total_arboles","type":"integer","sql_type":"integer"},{"name":"calibracion_litros_arbol","type":"numeric","sql_type":"numeric(10,4)"},{"name":"tamano_caneca","type":"integer","sql_type":"integer"},{"name":"canecas_planeadas","type":"numeric","sql_type":"numeric"},{"name":"kilos_planeados","type":"numeric","sql_type":"numeric"},{"name":"litros_mezcla_planeados","type":"numeric","sql_type":"numeric"},{"name":"canecas_aplicadas","type":"numeric","sql_type":"numeric"},{"name":"bultos_aplicados","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"},{"name":"costo_insumos","type":"numeric","sql_type":"numeric"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo_mano_obra","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_productos","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_planeada","type":"numeric","sql_type":"numeric"},{"name":"cantidad_real","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"}]},{"name":"v_esco_clima_diario","columns":[{"name":"fecha","type":"date","sql_type":"date"},{"name":"station_id","type":"text","sql_type":"text"},{"name":"temp_c_min","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_max","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"humedad_pct_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"lluvia_mm","type":"numeric","sql_type":"numeric"},{"name":"lluvia_estado","type":"text","sql_type":"text"},{"name":"viento_kmh_avg","type":"numeric","sql_type":"numeric(6,2)"},{"name":"rafaga_kmh_max","type":"numeric","sql_type":"numeric(6,2)"},{"name":"radiacion_wm2_avg","type":"numeric","sql_type":"numeric(8,2)"},{"name":"horas_sol_duracion","type":"numeric","sql_type":"numeric(5,2)"},{"name":"tiene_fila","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_compras","columns":[{"name":"compra_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"costo_total","type":"numeric","sql_type":"numeric(12,2)"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"numero_factura","type":"text","sql_type":"text"},{"name":"tiene_factura","type":"boolean","sql_type":"boolean"},{"name":"lote_producto","type":"text","sql_type":"text"},{"name":"fecha_vencimiento","type":"date","sql_type":"date"}]},{"name":"v_esco_ganado_inventario","columns":[{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"potrero_activo","type":"boolean","sql_type":"boolean"},{"name":"novillos","type":"integer","sql_type":"integer"},{"name":"toros","type":"integer","sql_type":"integer"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"ultimo_peso_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"ultimo_peso_fecha","type":"date","sql_type":"date"}]},{"name":"v_esco_ganado_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"es_cambio_real","type":"boolean","sql_type":"boolean"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"novillos_delta","type":"integer","sql_type":"integer"},{"name":"toros_delta","type":"integer","sql_type":"integer"},{"name":"cabezas_delta","type":"integer","sql_type":"integer"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"grupo_id","type":"uuid","sql_type":"uuid"},{"name":"transaccion_ganado_id","type":"uuid","sql_type":"uuid"}]},{"name":"v_esco_ganado_pesos","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"}]},{"name":"v_esco_gastos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"tiene_factura","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_gastos_pendientes","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"tiene_factura","type":"boolean","sql_type":"boolean"},{"name":"estado","type":"text","sql_type":"text"}]},{"name":"v_esco_hato","columns":[{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"raza","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"fecha_nacimiento","type":"date","sql_type":"date"},{"name":"num_partos","type":"bigint","sql_type":"bigint"},{"name":"ultimo_parto_fecha","type":"date","sql_type":"date"},{"name":"ultimo_servicio_fecha","type":"date","sql_type":"date"},{"name":"ultimo_tipo_servicio","type":"text","sql_type":"text"},{"name":"ultima_confirmacion_prenez_fecha","type":"date","sql_type":"date"},{"name":"ultima_confirmacion_prenez_metodo","type":"text","sql_type":"text"},{"name":"ultimo_aborto_fecha","type":"date","sql_type":"date"},{"name":"fecha_probable_parto","type":"date","sql_type":"date"},{"name":"fecha_secar","type":"date","sql_type":"date"},{"name":"ultimo_secado_real_fecha","type":"date","sql_type":"date"},{"name":"ultimo_estado_chequeo","type":"text","sql_type":"text"},{"name":"ultimo_chequeo_fecha","type":"date","sql_type":"date"},{"name":"pl","type":"numeric","sql_type":"numeric"},{"name":"estado_reproductivo","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_eventos","columns":[{"name":"evento_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"fecha_confianza","type":"text","sql_type":"text"},{"name":"tipo_servicio","type":"text","sql_type":"text"},{"name":"toro","type":"text","sql_type":"text"},{"name":"fuente","type":"text","sql_type":"text"},{"name":"cria_destino","type":"text","sql_type":"text"},{"name":"cria_chapeta","type":"integer","sql_type":"integer"},{"name":"cria_estado","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_pesajes","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"fuente","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_produccion_quincenal","columns":[{"name":"anio","type":"integer","sql_type":"integer"},{"name":"mes","type":"integer","sql_type":"integer"},{"name":"quincena","type":"integer","sql_type":"integer"},{"name":"fecha_inicio","type":"date","sql_type":"date"},{"name":"fecha_fin","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"num_vacas_ordeno","type":"integer","sql_type":"integer"},{"name":"origen_dato","type":"text","sql_type":"text"}]},{"name":"v_esco_ingresos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(15,2)"},{"name":"cosecha","type":"text","sql_type":"text"},{"name":"cliente","type":"text","sql_type":"text"},{"name":"finca","type":"text","sql_type":"text"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"es_venta","type":"boolean","sql_type":"boolean"},{"name":"origen","type":"text","sql_type":"text"}]},{"name":"v_esco_insumos_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"tipo_movimiento","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"saldo_anterior","type":"numeric","sql_type":"numeric(12,2)"},{"name":"saldo_nuevo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"valor_movimiento","type":"numeric","sql_type":"numeric(12,2)"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"aplicacion","type":"text","sql_type":"text"},{"name":"factura","type":"text","sql_type":"text"},{"name":"provisional","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_inventario","columns":[{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_actual","type":"numeric","sql_type":"numeric(12,2)"},{"name":"stock_minimo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"estado","type":"text","sql_type":"text"},{"name":"activo","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_jornales","columns":[{"name":"registro_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"tarea","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"tipo_persona","type":"text","sql_type":"text"},{"name":"persona","type":"text","sql_type":"text"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_monitoreo","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"sublote_id","type":"uuid","sql_type":"uuid"},{"name":"sublote","type":"text","sql_type":"text"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"fecha_primera","type":"date","sql_type":"date"},{"name":"fecha_ultima","type":"date","sql_type":"date"},{"name":"arboles_afectados","type":"bigint","sql_type":"bigint"},{"name":"arboles_monitoreados","type":"bigint","sql_type":"bigint"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_observaciones","type":"bigint","sql_type":"bigint"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"es_ultima_ronda_lote","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_monitoreo_ronda_plaga","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"arboles_afectados","type":"numeric","sql_type":"numeric"},{"name":"arboles_monitoreados","type":"numeric","sql_type":"numeric"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_lotes","type":"bigint","sql_type":"bigint"},{"name":"n_observaciones","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_presupuesto","columns":[{"name":"presupuesto_id","type":"uuid","sql_type":"uuid"},{"name":"anio","type":"integer","sql_type":"integer"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"monto_anual","type":"numeric","sql_type":"numeric(15,2)"}]},{"name":"v_esco_produccion","columns":[{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"ano","type":"integer","sql_type":"integer"},{"name":"cosecha_tipo","type":"text","sql_type":"text"},{"name":"kg_totales","type":"numeric","sql_type":"numeric"},{"name":"arboles_registrados","type":"bigint","sql_type":"bigint"},{"name":"kg_por_arbol","type":"numeric","sql_type":"numeric"},{"name":"kg_exportacion","type":"numeric","sql_type":"numeric"},{"name":"kg_nacional","type":"numeric","sql_type":"numeric"},{"name":"nivel","type":"text","sql_type":"text"},{"name":"area_hectareas","type":"numeric","sql_type":"numeric(10,2)"}]},{"name":"v_esco_tareas","columns":[{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_tarea","type":"text","sql_type":"text"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"prioridad","type":"text","sql_type":"text"},{"name":"fecha_estimada_inicio","type":"date","sql_type":"date"},{"name":"fecha_estimada_fin","type":"date","sql_type":"date"},{"name":"fecha_inicio_real","type":"date","sql_type":"date"},{"name":"fecha_fin_real","type":"date","sql_type":"date"},{"name":"jornales_estimados","type":"numeric","sql_type":"numeric"},{"name":"lotes","type":"text","sql_type":"text"},{"name":"jornales_registrados","type":"numeric","sql_type":"numeric"}]}]}'::jsonb;
-- CATALOGO_GENERADO_FIN
$catalogo$;

DO $post$
DECLARE v_mal text; v_falta int;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                  AND table_name = 'v_esco_gastos' AND column_name = 'tiene_factura' AND data_type = 'boolean') THEN
    RAISE EXCEPTION '216: v_esco_gastos no trae tiene_factura boolean';
  END IF;
  IF (SELECT (n, total) FROM t216_antes) IS DISTINCT FROM
     (SELECT (count(*), coalesce(sum(valor), 0)) FROM public.v_esco_gastos) THEN
    RAISE EXCEPTION '216: el conteo o el total de v_esco_gastos cambió';
  END IF;
  SELECT string_agg(c.relname, ', ') INTO v_mal
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname IN ('v_esco_gastos', 'v_esco_gastos_pendientes', 'v_esco_compras')
    AND (NOT (coalesce(c.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true'])
         OR has_table_privilege('anon', c.oid, 'SELECT')
         OR NOT has_table_privilege('authenticated', c.oid, 'SELECT'));
  IF v_mal IS NOT NULL THEN RAISE EXCEPTION '216: security_invoker o ACL incorrectos en: %', v_mal; END IF;
  SELECT count(*) INTO v_falta
    FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views') v,
         jsonb_array_elements(v->'columns') c
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic
                      WHERE ic.table_schema = 'public' AND ic.table_name = v->>'name' AND ic.column_name = c->>'name');
  IF v_falta <> 0 THEN RAISE EXCEPTION '216: % columnas del catálogo no existen en su vista', v_falta; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views')) <> 24 THEN
    RAISE EXCEPTION '216: el catálogo no tiene las 24 vistas';
  END IF;
  IF NOT has_function_privilege('authenticated', 'esco_sql_privado.catalogo()', 'EXECUTE')
     OR has_function_privilege('anon', 'esco_sql_privado.catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION '216: el ACL de catalogo() cambió';
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción, con aprobación): DROP VIEW public.v_esco_gastos_pendientes; CREATE OR REPLACE
-- VIEW no puede quitar columnas: DROP VIEW public.v_esco_gastos y recrearla con el cuerpo de la 192 (REVOKE
-- de PUBLIC y anon; GRANT SELECT a authenticated y service_role); lo mismo con v_esco_compras y el cuerpo de la
-- 212; reaplicar catalogo() con el cuerpo de la 214.
