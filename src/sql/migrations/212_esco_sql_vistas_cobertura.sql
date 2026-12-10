-- 212: Esco SQL — vistas nuevas para los datos que Esco no podía leer (palanca L10).
-- ESCRITA, SIN APLICAR.
--
-- Diagnóstico (línea base dev del 2026-12-09, juez calibrado con Santiago, kappa 0,70): en 19 de
-- 40 casos fallidos Esco contestó «no tengo ese dato» cuando el dato existe. Las 14 vistas v_esco_*
-- no cubren presupuesto, inventario/movimientos/pesos del ganado de ceba, compras y movimientos de
-- insumos, el detalle de aplicaciones por lote, las labores planeadas ni el destino de la cría.
-- Esta migración agrega 9 vistas, amplía v_esco_hato_eventos con la cría y regenera el catálogo
-- del compilador.
--
-- Cada vista es security_invoker (la RLS de quien pregunta se aplica a las tablas base, igual que
-- las 14 de la 192/193/195) y SELECT solo para authenticated y service_role (anon nada).
-- Reglas de negocio que codifican:
--   * v_esco_presupuesto: fin_presupuestos es ANUAL (monto_anual); no hay trimestres guardados.
--   * v_esco_ganado_*: ganado de CEBA (gan_*), nunca el hato lechero. es_cambio_real = compra,
--     venta o muerte (TIPOS_CAMBIO_REAL de calculosGanado.ts); traslado y ajuste no cambian el hato.
--     ultimo_peso_kg es el peso del último evento registrado en el potrero, no un pesaje de animales.
--   * v_esco_aplicaciones_lotes: costo de insumos = cantidad real × precio ACTUAL del producto, la
--     misma regla que v_esco_aplicaciones (193) y el reporte, pero por lote. Mano de obra por lote =
--     registros de la tarea de la aplicación en ese lote.
--   * v_esco_aplicaciones_diario: una fila por día, lote y producto aplicado, para cortar por fecha
--     real (consumo por mes, costo de un rango).
--   * v_esco_insumos_movimientos: el kardex de insumos (entradas, salidas por aplicación, ajustes)
--     con su saldo. v_esco_compras: compras de insumos con cantidad y costo.
--
-- v_esco_hato_eventos se reemplaza con CREATE OR REPLACE: conserva sus 10 columnas en el mismo
-- orden y agrega cria_destino, cria_chapeta y cria_estado al final.
--
-- Catálogo: CREATE OR REPLACE de esco_sql_privado.catalogo() (nunca se edita la 211). El cuerpo se
-- genera desde src/utils/escoSql/catalogoConsulta.json con scripts/esco-sql/generar-catalogo.mjs.
-- Pre-guardas: 14 vistas v_esco_*, ninguna de las 9 nuevas existe, md5(prosrc) de catalogo() = el
-- de la 211 (d4b9e47f8ec0e686ddc69252fb4e691d, medido 2026-12-10).
-- Post-guardas: 23 vistas, todas security_invoker, ACL correcta, cada columna del catálogo existe
-- en su vista, 23 vistas en el catálogo y el ACL de catalogo() no cambió. Filas de dominio: cero.
-- Orden: migración primero, `functions deploy` de esco-consultas después (el prompt nombra las vistas
-- nuevas; sin la migración la base rechaza esas consultas).
BEGIN;

DO $pre$
DECLARE v_md5 text;
BEGIN
  IF (SELECT count(*) FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v\_esco\_%') <> 14 THEN
    RAISE EXCEPTION '212: se esperaban 14 vistas v_esco_* antes de aplicar.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname IN (
      'v_esco_presupuesto', 'v_esco_compras', 'v_esco_insumos_movimientos', 'v_esco_aplicaciones_lotes',
      'v_esco_aplicaciones_diario', 'v_esco_ganado_inventario', 'v_esco_ganado_movimientos',
      'v_esco_ganado_pesos', 'v_esco_tareas')) THEN
    RAISE EXCEPTION '212: alguna vista nueva ya existe.';
  END IF;
  SELECT md5(p.prosrc) INTO v_md5 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'esco_sql_privado' AND p.proname = 'catalogo';
  IF v_md5 IS DISTINCT FROM 'd4b9e47f8ec0e686ddc69252fb4e691d' THEN
    RAISE EXCEPTION '212: catalogo() vivo no es el de la 211 (md5 %)', v_md5;
  END IF;
END $pre$;

-- 1. Presupuesto --------------------------------------------------------------------------------
CREATE VIEW public.v_esco_presupuesto WITH (security_invoker = true) AS
SELECT
  p.id            AS presupuesto_id,
  p.anio,
  n.nombre        AS negocio,
  cg.nombre       AS categoria,
  co.nombre       AS concepto,
  p.monto_anual
FROM public.fin_presupuestos p
LEFT JOIN public.fin_negocios          n  ON n.id = p.negocio_id
LEFT JOIN public.fin_conceptos_gastos  co ON co.id = p.concepto_id
LEFT JOIN public.fin_categorias_gastos cg ON cg.id = COALESCE(p.categoria_id, co.categoria_id);

-- 2. Insumos: compras y kardex ------------------------------------------------------------------
CREATE VIEW public.v_esco_compras WITH (security_invoker = true) AS
SELECT
  c.id                 AS compra_id,
  c.fecha_compra       AS fecha,
  c.producto_id,
  pr.nombre            AS producto,
  pr.categoria::text   AS categoria,
  c.cantidad,
  c.unidad::text       AS unidad,
  c.costo_unitario,
  c.costo_total,
  c.proveedor,
  c.numero_factura
FROM public.compras c
LEFT JOIN public.productos pr ON pr.id = c.producto_id;

CREATE VIEW public.v_esco_insumos_movimientos WITH (security_invoker = true) AS
SELECT
  mi.id                    AS movimiento_id,
  mi.fecha_movimiento      AS fecha,
  mi.producto_id,
  pr.nombre                AS producto,
  pr.categoria::text       AS categoria,
  mi.tipo_movimiento::text AS tipo_movimiento,
  mi.cantidad,
  mi.unidad::text          AS unidad,
  mi.saldo_anterior,
  mi.saldo_nuevo,
  mi.valor_movimiento,
  mi.aplicacion_id,
  a.nombre_aplicacion      AS aplicacion,
  mi.factura,
  mi.provisional
FROM public.movimientos_inventario mi
LEFT JOIN public.productos    pr ON pr.id = mi.producto_id
LEFT JOIN public.aplicaciones a  ON a.id = mi.aplicacion_id;

-- 3. Aplicaciones por lote y por día ------------------------------------------------------------
CREATE VIEW public.v_esco_aplicaciones_lotes WITH (security_invoker = true) AS
WITH pares AS (
  SELECT aplicacion_id, lote_id FROM public.aplicaciones_lotes WHERE lote_id IS NOT NULL
  UNION
  SELECT aplicacion_id, lote_id FROM public.aplicaciones_calculos WHERE lote_id IS NOT NULL
  UNION
  SELECT aplicacion_id, lote_id FROM public.movimientos_diarios WHERE lote_id IS NOT NULL
)
SELECT
  a.id                       AS aplicacion_id,
  a.nombre_aplicacion,
  a.tipo_aplicacion::text    AS tipo,
  a.estado::text             AS estado,
  p.lote_id,
  l.nombre                   AS lote,
  al.total_arboles,
  al.calibracion_litros_arbol,
  al.tamano_caneca,
  pc.canecas_planeadas,
  pc.kilos_planeados,
  pc.litros_mezcla_planeados,
  md.canecas_aplicadas,
  md.bultos_aplicados,
  md.primera_fecha_real,
  md.ultima_fecha_real,
  ins.costo_insumos,
  mo.jornales,
  mo.costo_mano_obra
FROM pares p
JOIN public.aplicaciones a ON a.id = p.aplicacion_id
LEFT JOIN public.lotes l ON l.id = p.lote_id
LEFT JOIN LATERAL (
  SELECT x.total_arboles, x.calibracion_litros_arbol, x.tamano_caneca
  FROM public.aplicaciones_lotes x
  WHERE x.aplicacion_id = p.aplicacion_id AND x.lote_id = p.lote_id
  ORDER BY x.created_at DESC NULLS LAST
  LIMIT 1
) al ON true
LEFT JOIN LATERAL (
  SELECT sum(c.numero_canecas) AS canecas_planeadas,
         sum(c.kilos_totales)  AS kilos_planeados,
         sum(c.litros_mezcla)  AS litros_mezcla_planeados
  FROM public.aplicaciones_calculos c
  WHERE c.aplicacion_id = p.aplicacion_id AND c.lote_id = p.lote_id
) pc ON true
LEFT JOIN LATERAL (
  SELECT sum(d.numero_canecas)    AS canecas_aplicadas,
         sum(d.numero_bultos)     AS bultos_aplicados,
         min(d.fecha_movimiento)  AS primera_fecha_real,
         max(d.fecha_movimiento)  AS ultima_fecha_real
  FROM public.movimientos_diarios d
  WHERE d.aplicacion_id = p.aplicacion_id AND d.lote_id = p.lote_id
) md ON true
LEFT JOIN LATERAL (
  SELECT sum(COALESCE(mp.cantidad_utilizada, 0) * COALESCE(pr.precio_unitario, 0)) AS costo_insumos
  FROM public.movimientos_diarios d
  JOIN public.movimientos_diarios_productos mp ON mp.movimiento_diario_id = d.id
  LEFT JOIN public.productos pr ON pr.id = mp.producto_id
  WHERE d.aplicacion_id = p.aplicacion_id AND d.lote_id = p.lote_id
) ins ON true
LEFT JOIN LATERAL (
  SELECT NULLIF(sum(r.fraccion_jornal::text::numeric), 0) AS jornales,
         sum(r.costo_jornal)                              AS costo_mano_obra
  FROM public.registros_trabajo r
  WHERE a.tarea_id IS NOT NULL AND r.tarea_id = a.tarea_id AND r.lote_id = p.lote_id
) mo ON true;

CREATE VIEW public.v_esco_aplicaciones_diario WITH (security_invoker = true) AS
SELECT
  d.id                                    AS movimiento_diario_id,
  d.fecha_movimiento                      AS fecha,
  d.aplicacion_id,
  a.nombre_aplicacion,
  a.tipo_aplicacion::text                 AS tipo,
  d.lote_id,
  COALESCE(l.nombre, d.lote_nombre)       AS lote,
  mp.producto_id,
  COALESCE(pr.nombre, mp.producto_nombre) AS producto,
  pr.categoria::text                      AS categoria_producto,
  mp.cantidad_utilizada                   AS cantidad,
  mp.unidad::text                         AS unidad,
  mp.cantidad_utilizada * pr.precio_unitario AS costo
FROM public.movimientos_diarios d
JOIN public.aplicaciones a ON a.id = d.aplicacion_id
JOIN public.movimientos_diarios_productos mp ON mp.movimiento_diario_id = d.id
LEFT JOIN public.productos pr ON pr.id = mp.producto_id
LEFT JOIN public.lotes l ON l.id = d.lote_id;

-- 4. Labores planeadas --------------------------------------------------------------------------
CREATE VIEW public.v_esco_tareas WITH (security_invoker = true) AS
SELECT
  t.id                     AS tarea_id,
  t.codigo_tarea,
  t.nombre,
  tt.nombre                AS tipo_tarea,
  t.estado::text           AS estado,
  t.prioridad::text        AS prioridad,
  t.fecha_estimada_inicio,
  t.fecha_estimada_fin,
  t.fecha_inicio_real,
  t.fecha_fin_real,
  t.jornales_estimados,
  (SELECT string_agg(DISTINCT l.nombre, ', ' ORDER BY l.nombre)
     FROM public.lotes l
    WHERE l.id = t.lote_id OR l.id = ANY (COALESCE(t.lote_ids, '{}'::uuid[]))) AS lotes,
  (SELECT sum(r.fraccion_jornal::text::numeric)
     FROM public.registros_trabajo r WHERE r.tarea_id = t.id) AS jornales_registrados
FROM public.tareas t
LEFT JOIN public.tipos_tareas tt ON tt.id = t.tipo_tarea_id;

-- 5. Ganado de ceba ------------------------------------------------------------------------------
CREATE VIEW public.v_esco_ganado_inventario WITH (security_invoker = true) AS
SELECT
  i.potrero_id,
  f.nombre                       AS finca,
  gl.nombre                      AS lote,
  p.nombre                       AS potrero,
  p.etapa,
  p.activo                       AS potrero_activo,
  i.novillos,
  i.toros,
  i.novillos + i.toros           AS cabezas,
  ph.peso_promedio_kg            AS ultimo_peso_kg,
  ph.fecha                       AS ultimo_peso_fecha
FROM public.gan_inventario i
JOIN public.gan_potreros p ON p.id = i.potrero_id
LEFT JOIN public.gan_fincas f  ON f.id = p.finca_id
LEFT JOIN public.gan_lotes  gl ON gl.id = p.lote_id
LEFT JOIN LATERAL (
  SELECT h.fecha, h.peso_promedio_kg
  FROM public.gan_pesos_historico h
  WHERE h.potrero_id = i.potrero_id
  ORDER BY h.fecha DESC, h.created_at DESC
  LIMIT 1
) ph ON true;

CREATE VIEW public.v_esco_ganado_movimientos WITH (security_invoker = true) AS
SELECT
  m.id                                         AS movimiento_id,
  m.fecha,
  m.tipo,
  m.estado,
  (m.tipo IN ('compra', 'venta', 'muerte'))    AS es_cambio_real,
  f.nombre                                     AS finca,
  gl.nombre                                    AS lote,
  p.nombre                                     AS potrero,
  p.etapa,
  m.novillos_delta,
  m.toros_delta,
  m.novillos_delta + m.toros_delta             AS cabezas_delta,
  m.peso_promedio_kg,
  m.grupo_id,
  m.transaccion_ganado_id
FROM public.gan_movimientos m
LEFT JOIN public.gan_potreros p ON p.id = COALESCE(m.potrero_destino_id, m.potrero_origen_id)
LEFT JOIN public.gan_fincas   f ON f.id = p.finca_id
LEFT JOIN public.gan_lotes   gl ON gl.id = p.lote_id;

CREATE VIEW public.v_esco_ganado_pesos WITH (security_invoker = true) AS
SELECT
  h.id               AS pesaje_id,
  h.fecha,
  h.potrero_id,
  f.nombre           AS finca,
  gl.nombre          AS lote,
  p.nombre           AS potrero,
  h.peso_promedio_kg
FROM public.gan_pesos_historico h
LEFT JOIN public.gan_potreros p ON p.id = h.potrero_id
LEFT JOIN public.gan_fincas   f ON f.id = p.finca_id
LEFT JOIN public.gan_lotes   gl ON gl.id = p.lote_id;

-- 6. Hato: destino de la cría (columnas nuevas al final) ------------------------------------------
CREATE OR REPLACE VIEW public.v_esco_hato_eventos WITH (security_invoker = true) AS
SELECT
  e.id              AS evento_id,
  e.animal_id,
  a.numero          AS chapeta,
  a.nombre,
  e.tipo,
  e.fecha,
  e.fecha_confianza,
  e.tipo_servicio,
  t.nombre          AS toro,
  e.fuente,
  e.cria_destino,
  cr.numero         AS cria_chapeta,
  cr.estado         AS cria_estado
FROM public.hato_eventos e
LEFT JOIN public.hato_animales a  ON a.id = e.animal_id
LEFT JOIN public.hato_toros    t  ON t.id = e.toro_id
LEFT JOIN public.hato_animales cr ON cr.id = e.cria_id;

-- Mismos permisos que la 192/195.
REVOKE ALL ON public.v_esco_presupuesto, public.v_esco_compras, public.v_esco_insumos_movimientos,
  public.v_esco_aplicaciones_lotes, public.v_esco_aplicaciones_diario, public.v_esco_tareas,
  public.v_esco_ganado_inventario, public.v_esco_ganado_movimientos, public.v_esco_ganado_pesos,
  public.v_esco_hato_eventos
  FROM PUBLIC, anon;
GRANT SELECT ON public.v_esco_presupuesto, public.v_esco_compras, public.v_esco_insumos_movimientos,
  public.v_esco_aplicaciones_lotes, public.v_esco_aplicaciones_diario, public.v_esco_tareas,
  public.v_esco_ganado_inventario, public.v_esco_ganado_movimientos, public.v_esco_ganado_pesos,
  public.v_esco_hato_eventos
  TO authenticated, service_role;

-- 7. Catálogo del compilador --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION esco_sql_privado.catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $catalogo$
-- CATALOGO_GENERADO_INICIO
SELECT '{"version":1,"views":[{"name":"v_esco_aplicaciones","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_aplicacion","type":"text","sql_type":"text"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"},{"name":"fecha_inicio_planeada","type":"date","sql_type":"date"},{"name":"fecha_fin_planeada","type":"date","sql_type":"date"},{"name":"fecha_inicio_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_fin_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_cierre","type":"date","sql_type":"date"},{"name":"lotes_planeados","type":"text","sql_type":"text"},{"name":"lotes_ejecutados","type":"text","sql_type":"text"},{"name":"costo_total_insumos","type":"numeric","sql_type":"numeric"},{"name":"costo_total_mano_obra","type":"numeric","sql_type":"numeric"},{"name":"costo_total","type":"numeric","sql_type":"numeric"},{"name":"jornales_utilizados","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_diario","columns":[{"name":"movimiento_diario_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria_producto","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_lotes","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"total_arboles","type":"integer","sql_type":"integer"},{"name":"calibracion_litros_arbol","type":"numeric","sql_type":"numeric(10,4)"},{"name":"tamano_caneca","type":"integer","sql_type":"integer"},{"name":"canecas_planeadas","type":"numeric","sql_type":"numeric"},{"name":"kilos_planeados","type":"numeric","sql_type":"numeric"},{"name":"litros_mezcla_planeados","type":"numeric","sql_type":"numeric"},{"name":"canecas_aplicadas","type":"numeric","sql_type":"numeric"},{"name":"bultos_aplicados","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"},{"name":"costo_insumos","type":"numeric","sql_type":"numeric"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo_mano_obra","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_productos","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_planeada","type":"numeric","sql_type":"numeric"},{"name":"cantidad_real","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"}]},{"name":"v_esco_clima_diario","columns":[{"name":"fecha","type":"date","sql_type":"date"},{"name":"station_id","type":"text","sql_type":"text"},{"name":"temp_c_min","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_max","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"humedad_pct_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"lluvia_mm","type":"numeric","sql_type":"numeric"},{"name":"lluvia_estado","type":"text","sql_type":"text"},{"name":"viento_kmh_avg","type":"numeric","sql_type":"numeric(6,2)"},{"name":"rafaga_kmh_max","type":"numeric","sql_type":"numeric(6,2)"},{"name":"radiacion_wm2_avg","type":"numeric","sql_type":"numeric(8,2)"},{"name":"horas_sol_duracion","type":"numeric","sql_type":"numeric(5,2)"},{"name":"tiene_fila","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_compras","columns":[{"name":"compra_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"costo_total","type":"numeric","sql_type":"numeric(12,2)"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"numero_factura","type":"text","sql_type":"text"}]},{"name":"v_esco_ganado_inventario","columns":[{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"potrero_activo","type":"boolean","sql_type":"boolean"},{"name":"novillos","type":"integer","sql_type":"integer"},{"name":"toros","type":"integer","sql_type":"integer"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"ultimo_peso_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"ultimo_peso_fecha","type":"date","sql_type":"date"}]},{"name":"v_esco_ganado_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"es_cambio_real","type":"boolean","sql_type":"boolean"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"novillos_delta","type":"integer","sql_type":"integer"},{"name":"toros_delta","type":"integer","sql_type":"integer"},{"name":"cabezas_delta","type":"integer","sql_type":"integer"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"grupo_id","type":"uuid","sql_type":"uuid"},{"name":"transaccion_ganado_id","type":"uuid","sql_type":"uuid"}]},{"name":"v_esco_ganado_pesos","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"}]},{"name":"v_esco_gastos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"proveedor","type":"text","sql_type":"text"}]},{"name":"v_esco_hato","columns":[{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"raza","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"fecha_nacimiento","type":"date","sql_type":"date"},{"name":"num_partos","type":"bigint","sql_type":"bigint"},{"name":"ultimo_parto_fecha","type":"date","sql_type":"date"},{"name":"ultimo_servicio_fecha","type":"date","sql_type":"date"},{"name":"ultimo_tipo_servicio","type":"text","sql_type":"text"},{"name":"ultima_confirmacion_prenez_fecha","type":"date","sql_type":"date"},{"name":"ultima_confirmacion_prenez_metodo","type":"text","sql_type":"text"},{"name":"ultimo_aborto_fecha","type":"date","sql_type":"date"},{"name":"fecha_probable_parto","type":"date","sql_type":"date"},{"name":"fecha_secar","type":"date","sql_type":"date"},{"name":"ultimo_secado_real_fecha","type":"date","sql_type":"date"},{"name":"ultimo_estado_chequeo","type":"text","sql_type":"text"},{"name":"ultimo_chequeo_fecha","type":"date","sql_type":"date"},{"name":"pl","type":"numeric","sql_type":"numeric"},{"name":"estado_reproductivo","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_eventos","columns":[{"name":"evento_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"fecha_confianza","type":"text","sql_type":"text"},{"name":"tipo_servicio","type":"text","sql_type":"text"},{"name":"toro","type":"text","sql_type":"text"},{"name":"fuente","type":"text","sql_type":"text"},{"name":"cria_destino","type":"text","sql_type":"text"},{"name":"cria_chapeta","type":"integer","sql_type":"integer"},{"name":"cria_estado","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_pesajes","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"fuente","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_produccion_quincenal","columns":[{"name":"anio","type":"integer","sql_type":"integer"},{"name":"mes","type":"integer","sql_type":"integer"},{"name":"quincena","type":"integer","sql_type":"integer"},{"name":"fecha_inicio","type":"date","sql_type":"date"},{"name":"fecha_fin","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"num_vacas_ordeno","type":"integer","sql_type":"integer"},{"name":"origen_dato","type":"text","sql_type":"text"}]},{"name":"v_esco_ingresos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(15,2)"},{"name":"cosecha","type":"text","sql_type":"text"},{"name":"cliente","type":"text","sql_type":"text"},{"name":"finca","type":"text","sql_type":"text"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"es_venta","type":"boolean","sql_type":"boolean"},{"name":"origen","type":"text","sql_type":"text"}]},{"name":"v_esco_insumos_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"tipo_movimiento","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"saldo_anterior","type":"numeric","sql_type":"numeric(12,2)"},{"name":"saldo_nuevo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"valor_movimiento","type":"numeric","sql_type":"numeric(12,2)"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"aplicacion","type":"text","sql_type":"text"},{"name":"factura","type":"text","sql_type":"text"},{"name":"provisional","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_inventario","columns":[{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_actual","type":"numeric","sql_type":"numeric(12,2)"},{"name":"stock_minimo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"estado","type":"text","sql_type":"text"},{"name":"activo","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_jornales","columns":[{"name":"registro_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"tarea","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"tipo_persona","type":"text","sql_type":"text"},{"name":"persona","type":"text","sql_type":"text"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_monitoreo","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"sublote_id","type":"uuid","sql_type":"uuid"},{"name":"sublote","type":"text","sql_type":"text"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"fecha_primera","type":"date","sql_type":"date"},{"name":"fecha_ultima","type":"date","sql_type":"date"},{"name":"arboles_afectados","type":"bigint","sql_type":"bigint"},{"name":"arboles_monitoreados","type":"bigint","sql_type":"bigint"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_observaciones","type":"bigint","sql_type":"bigint"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"es_ultima_ronda_lote","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_monitoreo_ronda_plaga","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"arboles_afectados","type":"numeric","sql_type":"numeric"},{"name":"arboles_monitoreados","type":"numeric","sql_type":"numeric"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_lotes","type":"bigint","sql_type":"bigint"},{"name":"n_observaciones","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_presupuesto","columns":[{"name":"presupuesto_id","type":"uuid","sql_type":"uuid"},{"name":"anio","type":"integer","sql_type":"integer"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"monto_anual","type":"numeric","sql_type":"numeric(15,2)"}]},{"name":"v_esco_produccion","columns":[{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"ano","type":"integer","sql_type":"integer"},{"name":"cosecha_tipo","type":"text","sql_type":"text"},{"name":"kg_totales","type":"numeric","sql_type":"numeric"},{"name":"arboles_registrados","type":"bigint","sql_type":"bigint"},{"name":"kg_por_arbol","type":"numeric","sql_type":"numeric"},{"name":"kg_exportacion","type":"numeric","sql_type":"numeric"},{"name":"kg_nacional","type":"numeric","sql_type":"numeric"},{"name":"nivel","type":"text","sql_type":"text"}]},{"name":"v_esco_tareas","columns":[{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_tarea","type":"text","sql_type":"text"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"prioridad","type":"text","sql_type":"text"},{"name":"fecha_estimada_inicio","type":"date","sql_type":"date"},{"name":"fecha_estimada_fin","type":"date","sql_type":"date"},{"name":"fecha_inicio_real","type":"date","sql_type":"date"},{"name":"fecha_fin_real","type":"date","sql_type":"date"},{"name":"jornales_estimados","type":"numeric","sql_type":"numeric"},{"name":"lotes","type":"text","sql_type":"text"},{"name":"jornales_registrados","type":"numeric","sql_type":"numeric"}]}]}'::jsonb;
-- CATALOGO_GENERADO_FIN
$catalogo$;

DO $post$
DECLARE v_mal text; v_falta int;
BEGIN
  IF (SELECT count(*) FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v\_esco\_%') <> 23 THEN
    RAISE EXCEPTION '212: se esperaban 23 vistas v_esco_*.';
  END IF;
  SELECT string_agg(c.relname, ', ') INTO v_mal
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname LIKE 'v\_esco\_%' AND c.relkind = 'v'
    AND NOT (coalesce(c.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true']);
  IF v_mal IS NOT NULL THEN RAISE EXCEPTION '212: vistas sin security_invoker: %', v_mal; END IF;
  SELECT string_agg(c.relname, ', ') INTO v_mal
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relname LIKE 'v\_esco\_%' AND c.relkind = 'v'
    AND (has_table_privilege('anon', c.oid, 'SELECT') OR NOT has_table_privilege('authenticated', c.oid, 'SELECT'));
  IF v_mal IS NOT NULL THEN RAISE EXCEPTION '212: ACL incorrecta en: %', v_mal; END IF;
  SELECT count(*) INTO v_falta
    FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views') v,
         jsonb_array_elements(v->'columns') c
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic
                      WHERE ic.table_schema = 'public' AND ic.table_name = v->>'name' AND ic.column_name = c->>'name');
  IF v_falta <> 0 THEN RAISE EXCEPTION '212: % columnas del catálogo no existen en su vista', v_falta; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views')) <> 23 THEN
    RAISE EXCEPTION '212: el catálogo no tiene las 23 vistas';
  END IF;
  IF NOT has_function_privilege('authenticated', 'esco_sql_privado.catalogo()', 'EXECUTE')
     OR has_function_privilege('anon', 'esco_sql_privado.catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION '212: el ACL de catalogo() cambió';
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción): DROP VIEW de las 9 vistas nuevas; CREATE OR REPLACE no puede quitar
-- columnas de v_esco_hato_eventos: DROP VIEW public.v_esco_hato_eventos y recrearla con el cuerpo de
-- la 195 y sus GRANT; reaplicar el CREATE OR REPLACE de catalogo() con el cuerpo de la 211.
