-- 221: Esco SQL — todas las columnas útiles de una vez, y 13 vistas nuevas.
-- ESCRITA, SIN APLICAR. Aplicar solo con el sí de Santiago.
--
-- Por qué: el 2026-12-22 Santiago aceptó el motor SQL y pidió cerrar de una vez los fallos por dato que Esco
-- no podía ver, en vez de agregar una columna por incidente. Mapa: 24 tipos de fallo abiertos, 16 de dato o
-- fuente. Dos de ellos, en uso real: «¿qué gasto registró X?» (v_esco_gastos no traía created_by) y las
-- compras y ventas de ganado de 2026 (los movimientos de potrero empiezan en abril y omiten transacciones).
--
-- Qué cambia:
--   * CREATE OR REPLACE de 18 vistas con el MISMO cuerpo vivo y columnas nuevas AL FINAL. Nombres iguales en
--     todas: registrado_por (nombre de la persona, nunca su correo ni su id), registrado_en (día en Bogotá),
--     observaciones. Ninguna fila ni total cambia: las post-guardas lo comprueban vista por vista.
--     Un valor sí cambia: v_esco_ingresos.cliente salía siempre NULL (fin_ingresos.cliente está vacía en las 255
--     filas) y ahora trae el comprador de fin_compradores.
--   * 13 vistas nuevas (security_invoker): transacciones de ganado, ejecución del presupuesto, faltante de
--     insumos, producción por sublote, lotes, floración, conductividad, colmenas, informes de la agrónoma,
--     clima de hoy, tratamientos, chequeos y pajillas del hato.
--   * CREATE OR REPLACE de esco_sql_privado.catalogo() con las 37 vistas, generado desde
--     src/utils/escoSql/catalogoConsulta.json (scripts/esco-sql/generar-catalogo.mjs). El catálogo deja de
--     ofrecer kg_exportacion y kg_nacional de v_esco_produccion: están vacías en todas las filas. La vista
--     las conserva.
--
-- Fuera a propósito (src/utils/escoSql/columnasExcluidas.json, con la razón de cada una): salarios, cédulas,
-- cuentas, teléfonos, correos, roles, Telegram, conversaciones y memoria de Esco, y tablas técnicas.
--
-- Pre-guardas: md5 de cada vista viva y de catalogo() = los medidos el 2026-12-22; las 13 nuevas no existen.
-- Post-guardas: conteo de filas de cada vista reemplazada y suma de valor/jornales/costo sin cambio;
-- security_invoker y ACL (anon sin SELECT, authenticated con SELECT) en las 31; cada columna del catálogo
-- existe en su vista; 37 vistas en el catálogo; ACL de catalogo() intacto. Filas de dominio tocadas: cero.
-- Orden: migración primero, `functions deploy esco-consultas` después.

BEGIN;

CREATE FUNCTION pg_temp.huella_221() RETURNS TABLE (vista text, n bigint, suma numeric) LANGUAGE plpgsql AS $h$
DECLARE v text; c text;
BEGIN
  FOREACH v IN ARRAY ARRAY['v_esco_jornales', 'v_esco_gastos', 'v_esco_gastos_pendientes', 'v_esco_ingresos', 'v_esco_aplicaciones', 'v_esco_aplicaciones_productos', 'v_esco_aplicaciones_diario', 'v_esco_inventario', 'v_esco_compras', 'v_esco_insumos_movimientos', 'v_esco_tareas', 'v_esco_ganado_inventario', 'v_esco_ganado_movimientos', 'v_esco_monitoreo', 'v_esco_clima_diario', 'v_esco_hato', 'v_esco_hato_eventos', 'v_esco_hato_pesajes'] LOOP
    c := CASE v WHEN 'v_esco_gastos' THEN 'valor' WHEN 'v_esco_gastos_pendientes' THEN 'valor'
                WHEN 'v_esco_ingresos' THEN 'valor' WHEN 'v_esco_jornales' THEN 'jornales'
                WHEN 'v_esco_aplicaciones' THEN 'costo_total' WHEN 'v_esco_aplicaciones_diario' THEN 'costo'
                WHEN 'v_esco_compras' THEN 'costo_total' WHEN 'v_esco_insumos_movimientos' THEN 'cantidad'
                WHEN 'v_esco_ganado_inventario' THEN 'cabezas' WHEN 'v_esco_hato_pesajes' THEN 'litros'
                WHEN 'v_esco_monitoreo' THEN 'arboles_afectados' ELSE '0' END;
    RETURN QUERY EXECUTE format('SELECT %L::text, count(*), coalesce(sum(%s), 0)::numeric FROM public.%I', v, c, v);
  END LOOP;
END $h$;

CREATE TEMP TABLE t221_antes ON COMMIT DROP AS SELECT * FROM pg_temp.huella_221();

DO $pre$
DECLARE r record; v text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('v_esco_jornales', 'e284f25b0b6610eae32babcc5d27cbc9'),
    ('v_esco_gastos', '979a39c3d8da5fd2210a03615a41bc25'),
    ('v_esco_gastos_pendientes', '09baacec3ac6c0ae4599281bad5f7e9e'),
    ('v_esco_ingresos', 'bc446e182995eb2a5c4c77b1ad4e41e5'),
    ('v_esco_aplicaciones', '58fb3699cd4f33df65fd6d543a412c02'),
    ('v_esco_aplicaciones_productos', 'fba3bbea001939ef0a8f2f880e8476fc'),
    ('v_esco_aplicaciones_diario', 'e7f187f42cecc52edc892b920f3647f2'),
    ('v_esco_inventario', '46ea36192e8264471ac1f8e18378fa44'),
    ('v_esco_compras', 'bb27b3925d645a23b505caa444a81aa0'),
    ('v_esco_insumos_movimientos', 'cf7b98c7567ffe57698552f78e29e569'),
    ('v_esco_tareas', 'c0a80ff0e6ab72d1ed59b8c8e3537555'),
    ('v_esco_ganado_inventario', 'f6dacdadb2c6a6965ccfed043e39c0de'),
    ('v_esco_ganado_movimientos', 'dd37b9b3c2de06f5112175775ca5336a'),
    ('v_esco_monitoreo', 'c87db32e1fe313f56fa0c62c0dc222e8'),
    ('v_esco_clima_diario', 'e1eb85a5dc630ec1baf43cc46379fc8f'),
    ('v_esco_hato', '5d0b2fa2c72a57845c62c12a7c7caf5e'),
    ('v_esco_hato_eventos', 'dbc781ef8d7fd828dddbe1e0121ee757'),
    ('v_esco_hato_pesajes', '1110c7d1f6764209ae2b16ab8f9cd160')) AS e(vista, md5) LOOP
    SELECT md5(pg_get_viewdef(to_regclass('public.' || r.vista))) INTO v;
    IF v IS DISTINCT FROM r.md5 THEN
      RAISE EXCEPTION '221: % viva no es la medida el 2026-12-22 (md5 %)', r.vista, v;
    END IF;
  END LOOP;
  SELECT md5(p.prosrc) INTO v FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'esco_sql_privado' AND p.proname = 'catalogo';
  IF v IS DISTINCT FROM 'f0317534a114ecbab0e720e83032edd0' THEN
    RAISE EXCEPTION '221: catalogo() vivo no es el de la 216 (md5 %)', v;
  END IF;
  SELECT string_agg(x, ', ') INTO v FROM unnest(ARRAY['v_esco_ganado_transacciones', 'v_esco_presupuesto_ejecucion', 'v_esco_insumos_faltantes', 'v_esco_produccion_sublotes', 'v_esco_lotes', 'v_esco_floracion', 'v_esco_conductividad', 'v_esco_colmenas', 'v_esco_informes_visita', 'v_esco_clima_hoy', 'v_esco_hato_tratamientos', 'v_esco_hato_chequeos', 'v_esco_hato_pajillas']) x WHERE to_regclass('public.' || x) IS NOT NULL;
  IF v IS NOT NULL THEN RAISE EXCEPTION '221: ya existen %', v; END IF;
END $pre$;

-- ── A. Columnas nuevas en vistas existentes ────────────────────────────────────

CREATE OR REPLACE VIEW public.v_esco_jornales WITH (security_invoker = true) AS
SELECT
  r.id                                   AS registro_id,
  r.fecha_trabajo                        AS fecha,
  r.lote_id,
  l.nombre                               AS lote,
  r.tarea_id,
  t.nombre                               AS tarea,
  tt.nombre                              AS tipo_tarea,
  CASE WHEN r.empleado_id IS NOT NULL THEN 'empleado'
       WHEN r.contratista_id IS NOT NULL THEN 'contratista' END AS tipo_persona,
  COALESCE(e.nombre, c.nombre)           AS persona,
  r.fraccion_jornal::text::numeric       AS jornales,
  r.costo_jornal                         AS costo,
  tt.categoria::text                     AS categoria_tarea,
  NULLIF(btrim(r.observaciones), '')     AS observaciones,
  ur.nombre_completo                     AS registrado_por,
  (r.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.registros_trabajo r
LEFT JOIN public.lotes        l  ON l.id  = r.lote_id
LEFT JOIN public.tareas       t  ON t.id  = r.tarea_id
LEFT JOIN public.tipos_tareas tt ON tt.id = t.tipo_tarea_id
LEFT JOIN public.empleados    e  ON e.id  = r.empleado_id
LEFT JOIN public.contratistas c  ON c.id  = r.contratista_id
LEFT JOIN public.usuarios     ur ON ur.id = r.registrado_por;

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
       (nullif(btrim(g.url_factura), '') IS NOT NULL) AS tiene_factura,
       mp.nombre AS medio_pago,
       NULLIF(btrim(g.observaciones), '') AS observaciones,
       ur.nombre_completo AS registrado_por,
       (g.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.fin_gastos g
LEFT JOIN public.fin_negocios n ON n.id = g.negocio_id
LEFT JOIN public.fin_regiones rg ON rg.id = g.region_id
LEFT JOIN public.fin_categorias_gastos cg ON cg.id = g.categoria_id
LEFT JOIN public.fin_conceptos_gastos co ON co.id = g.concepto_id
LEFT JOIN public.fin_proveedores p ON p.id = g.proveedor_id
LEFT JOIN public.fin_medios_pago mp ON mp.id = g.medio_pago_id
LEFT JOIN public.usuarios ur ON ur.id = g.created_by
WHERE g.estado = 'Confirmado';

CREATE OR REPLACE VIEW public.v_esco_gastos_pendientes WITH (security_invoker = true) AS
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
       g.estado,
       mp.nombre AS medio_pago,
       NULLIF(btrim(g.observaciones), '') AS observaciones,
       ur.nombre_completo AS registrado_por,
       (g.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.fin_gastos g
LEFT JOIN public.fin_negocios n ON n.id = g.negocio_id
LEFT JOIN public.fin_regiones rg ON rg.id = g.region_id
LEFT JOIN public.fin_categorias_gastos cg ON cg.id = g.categoria_id
LEFT JOIN public.fin_conceptos_gastos co ON co.id = g.concepto_id
LEFT JOIN public.fin_proveedores p ON p.id = g.proveedor_id
LEFT JOIN public.fin_medios_pago mp ON mp.id = g.medio_pago_id
LEFT JOIN public.usuarios ur ON ur.id = g.created_by
WHERE g.estado IS DISTINCT FROM 'Confirmado';

CREATE OR REPLACE VIEW public.v_esco_ingresos WITH (security_invoker = true) AS
SELECT
  i.id,
  i.fecha,
  i.valor,
  i.nombre,
  n.nombre  AS negocio,
  rg.nombre AS region,
  ci.nombre AS categoria,
  i.cantidad,
  i.precio_unitario,
  i.cosecha,
  -- fin_ingresos.cliente está vacía en todas las filas: el comprador vive en fin_compradores.
  COALESCE(NULLIF(btrim(i.cliente), ''), cp.nombre) AS cliente,
  i.finca,
  i.cabezas,
  COALESCE(ci.nombre ILIKE 'venta%' OR ci.nombre IN ('Exportación', 'Nacional', 'Descarte'), false) AS es_venta,
  'fin_ingresos'::text AS origen,
  mp.nombre AS medio_pago,
  NULLIF(btrim(i.observaciones), '') AS observaciones,
  ur.nombre_completo AS registrado_por,
  (i.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.fin_ingresos i
LEFT JOIN public.fin_negocios            n  ON n.id  = i.negocio_id
LEFT JOIN public.fin_regiones            rg ON rg.id = i.region_id
LEFT JOIN public.fin_categorias_ingresos ci ON ci.id = i.categoria_id
LEFT JOIN public.fin_compradores         cp ON cp.id = i.comprador_id
LEFT JOIN public.fin_medios_pago         mp ON mp.id = i.medio_pago_id
LEFT JOIN public.usuarios                ur ON ur.id = i.created_by
UNION ALL
SELECT
  t.id,
  t.fecha,
  t.valor_total,
  'Venta de ganado'::text,
  'Ganado'::text,
  NULL::text,
  'Venta de ganado'::text,
  NULL::numeric,
  NULL::numeric(15,2),
  NULL::text,
  t.cliente_proveedor,
  t.finca,
  t.cantidad_cabezas,
  true,
  'fin_transacciones_ganado'::text,
  NULL::text,
  NULLIF(btrim(t.observaciones), ''),
  ut.nombre_completo,
  (t.created_at AT TIME ZONE 'America/Bogota')::date
FROM public.fin_transacciones_ganado t
LEFT JOIN public.usuarios ut ON ut.id = t.created_by
WHERE t.tipo = 'venta' AND NOT t.es_hato;

CREATE OR REPLACE VIEW public.v_esco_aplicaciones WITH (security_invoker = true) AS
SELECT
  a.id                     AS aplicacion_id,
  a.codigo_aplicacion,
  a.nombre_aplicacion,
  a.tipo_aplicacion::text  AS tipo,
  a.estado::text           AS estado,
  CASE a.estado::text WHEN 'Calculada' THEN 'Planificada' ELSE a.estado::text END AS estado_pantalla,
  a.fecha_inicio_planeada,
  a.fecha_fin_planeada,
  a.fecha_inicio_ejecucion,
  a.fecha_fin_ejecucion,
  COALESCE(ci.fecha_cierre, (a.fecha_cierre AT TIME ZONE 'UTC')::date) AS fecha_cierre,
  (SELECT string_agg(DISTINCT l.nombre, ', ' ORDER BY l.nombre)
     FROM public.aplicaciones_calculos ac
     JOIN public.lotes l ON l.id = ac.lote_id
    WHERE ac.aplicacion_id = a.id)  AS lotes_planeados,
  (SELECT string_agg(DISTINCT l.nombre, ', ' ORDER BY l.nombre)
     FROM public.movimientos_diarios md
     JOIN public.lotes l ON l.id = md.lote_id
    WHERE md.aplicacion_id = a.id)  AS lotes_ejecutados,
  ins.costo                         AS costo_total_insumos,
  mo.costo                          AS costo_total_mano_obra,
  CASE WHEN ins.costo IS NULL AND mo.costo IS NULL THEN NULL
       ELSE COALESCE(ins.costo, 0) + COALESCE(mo.costo, 0) END AS costo_total,
  mo.jornales                       AS jornales_utilizados,
  NULLIF(btrim(a.proposito), '')    AS proposito,
  -- blanco_biologico guarda un arreglo JSON de ids del catálogo de plagas.
  (SELECT string_agg(pe.nombre, ', ' ORDER BY pe.nombre)
     FROM public.plagas_enfermedades_catalogo pe
    WHERE position(pe.id::text IN a.blanco_biologico) > 0) AS blanco_biologico,
  NULLIF(btrim(a.agronomo_responsable), '') AS agronomo_responsable,
  a.fecha_recomendacion,
  round((CASE WHEN ins.costo IS NULL AND mo.costo IS NULL THEN NULL
              ELSE COALESCE(ins.costo, 0) + COALESCE(mo.costo, 0) END)
        / NULLIF((SELECT sum(al.total_arboles) FROM public.aplicaciones_lotes al WHERE al.aplicacion_id = a.id), 0), 2) AS costo_por_arbol,
  NULLIF(btrim(a.observaciones_cierre), '') AS observaciones_cierre
FROM public.aplicaciones a
LEFT JOIN LATERAL (
  SELECT c.fecha_cierre, c.valor_jornal
  FROM public.aplicaciones_cierre c
  WHERE c.aplicacion_id = a.id
  ORDER BY c.created_at DESC NULLS LAST
  LIMIT 1
) ci ON true
LEFT JOIN LATERAL (
  SELECT sum(COALESCE(mp.cantidad_utilizada, 0) * COALESCE(pr.precio_unitario, 0)) AS costo
  FROM public.movimientos_diarios md
  JOIN public.movimientos_diarios_productos mp ON mp.movimiento_diario_id = md.id
  LEFT JOIN public.productos pr ON pr.id = mp.producto_id
  WHERE md.aplicacion_id = a.id AND md.lote_id IS NOT NULL
) ins ON true
LEFT JOIN LATERAL (
  SELECT
    CASE WHEN rt.jornales > 0 THEN rt.jornales
         WHEN COALESCE(a.jornales_utilizados, 0) > 0 THEN a.jornales_utilizados
         ELSE NULL END AS jornales,
    CASE WHEN rt.jornales > 0 THEN rt.costo
         WHEN COALESCE(a.jornales_utilizados, 0) > 0
           THEN a.jornales_utilizados * COALESCE(NULLIF(a.valor_jornal, 0), ci.valor_jornal, 0)
         ELSE NULL END AS costo
  FROM (
    SELECT COALESCE(sum(r.fraccion_jornal::text::numeric), 0) AS jornales,
           COALESCE(sum(COALESCE(r.costo_jornal, 0)), 0)       AS costo
    FROM public.registros_trabajo r
    WHERE r.tarea_id = a.tarea_id AND r.lote_id IS NOT NULL
  ) rt
) mo ON true;

CREATE OR REPLACE VIEW public.v_esco_aplicaciones_productos WITH (security_invoker = true) AS
WITH plan AS (
  SELECT m.aplicacion_id, ap.producto_id, sum(ap.cantidad_total_necesaria) AS cantidad_planeada
  FROM public.aplicaciones_productos ap
  JOIN public.aplicaciones_mezclas m ON m.id = ap.mezcla_id
  GROUP BY m.aplicacion_id, ap.producto_id
), real AS (
  SELECT md.aplicacion_id, mp.producto_id, sum(mp.cantidad_utilizada) AS cantidad_real,
         min(md.fecha_movimiento) AS primera_fecha_real, max(md.fecha_movimiento) AS ultima_fecha_real
  FROM public.movimientos_diarios_productos mp
  JOIN public.movimientos_diarios md ON md.id = mp.movimiento_diario_id
  GROUP BY md.aplicacion_id, mp.producto_id
)
SELECT
  COALESCE(p.aplicacion_id, r.aplicacion_id) AS aplicacion_id,
  a.nombre_aplicacion,
  a.estado::text                              AS estado,
  COALESCE(p.producto_id, r.producto_id)      AS producto_id,
  pr.nombre                                   AS producto,
  pr.unidad_medida::text                      AS unidad,
  p.cantidad_planeada,
  r.cantidad_real,
  r.primera_fecha_real,
  r.ultima_fecha_real,
  dz.mezclas_y_dosis
FROM plan p
FULL JOIN real r ON r.aplicacion_id = p.aplicacion_id AND r.producto_id = p.producto_id
LEFT JOIN public.aplicaciones a ON a.id = COALESCE(p.aplicacion_id, r.aplicacion_id)
LEFT JOIN public.productos   pr ON pr.id = COALESCE(p.producto_id, r.producto_id)
LEFT JOIN LATERAL (
  SELECT string_agg(COALESCE(NULLIF(btrim(m.nombre_mezcla), ''), 'Mezcla ' || m.numero_mezcla) || ': ' ||
           CASE WHEN COALESCE(ap.dosis_por_caneca, 0) > 0
                THEN trim_scale(ap.dosis_por_caneca) || ' ' || COALESCE(ap.unidad_dosis, '') || ' por caneca'
                ELSE concat_ws(', ',
                  CASE WHEN ap.dosis_grandes  > 0 THEN 'grandes '  || trim_scale(ap.dosis_grandes)  || ' g/árbol' END,
                  CASE WHEN ap.dosis_medianos > 0 THEN 'medianos ' || trim_scale(ap.dosis_medianos) || ' g/árbol' END,
                  CASE WHEN ap.dosis_pequenos > 0 THEN 'pequeños ' || trim_scale(ap.dosis_pequenos) || ' g/árbol' END,
                  CASE WHEN ap.dosis_clonales > 0 THEN 'clonales ' || trim_scale(ap.dosis_clonales) || ' g/árbol' END) END,
         '; ' ORDER BY m.numero_mezcla) AS mezclas_y_dosis
  FROM public.aplicaciones_productos ap
  JOIN public.aplicaciones_mezclas m ON m.id = ap.mezcla_id
  WHERE m.aplicacion_id = COALESCE(p.aplicacion_id, r.aplicacion_id)
    AND ap.producto_id = COALESCE(p.producto_id, r.producto_id)
) dz ON true;

CREATE OR REPLACE VIEW public.v_esco_aplicaciones_diario WITH (security_invoker = true) AS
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
  mp.cantidad_utilizada * pr.precio_unitario AS costo,
  NULLIF(btrim(d.responsable), '')        AS responsable,
  NULLIF(btrim(d.equipo_aplicacion), '')  AS equipo,
  to_char(d.hora_inicio, 'HH24:MI')       AS hora_inicio,
  to_char(d.hora_fin, 'HH24:MI')          AS hora_fin,
  d.condiciones_meteorologicas::text      AS condiciones_clima,
  NULLIF(btrim(d.notas), '')              AS observaciones,
  ur.nombre_completo                      AS registrado_por
FROM public.movimientos_diarios d
JOIN public.aplicaciones a ON a.id = d.aplicacion_id
JOIN public.movimientos_diarios_productos mp ON mp.movimiento_diario_id = d.id
LEFT JOIN public.productos pr ON pr.id = mp.producto_id
LEFT JOIN public.lotes l ON l.id = d.lote_id
LEFT JOIN public.usuarios ur ON ur.id = d.created_by;

CREATE OR REPLACE VIEW public.v_esco_inventario WITH (security_invoker = true) AS
SELECT
  p.id AS producto_id,
  p.nombre,
  p.categoria::text      AS categoria,
  p.unidad_medida::text  AS unidad,
  p.cantidad_actual,
  p.stock_minimo,
  p.precio_unitario,
  p.estado::text         AS estado,
  p.activo,
  NULLIF(concat_ws(', ',
    CASE WHEN NULLIF(btrim(p.ingrediente_activo_1), '0') <> '' THEN btrim(p.ingrediente_activo_1) || CASE WHEN p.concentracion_ia_1 > 0 THEN ' ' || trim_scale(p.concentracion_ia_1) || ' %' ELSE '' END END,
    CASE WHEN NULLIF(btrim(p.ingrediente_activo_2), '0') <> '' THEN btrim(p.ingrediente_activo_2) || CASE WHEN p.concentracion_ia_2 > 0 THEN ' ' || trim_scale(p.concentracion_ia_2) || ' %' ELSE '' END END,
    CASE WHEN NULLIF(btrim(p.ingrediente_activo_3), '0') <> '' THEN btrim(p.ingrediente_activo_3) || CASE WHEN p.concentracion_ia_3 > 0 THEN ' ' || trim_scale(p.concentracion_ia_3) || ' %' ELSE '' END END), '') AS ingredientes_activos,
  NULLIF(btrim(p.registro_ica), '')     AS registro_ica,
  CASE WHEN btrim(p.blanco_biologico) NOT IN ('', '0', 'N/A') THEN btrim(p.blanco_biologico) END AS blanco_biologico,
  p.periodo_carencia_dias,
  p.periodo_reingreso_horas,
  NULLIF(concat_ws(', ',
    CASE WHEN p.nitrogeno > 0 THEN 'N ' || trim_scale(p.nitrogeno) || ' %' END,
    CASE WHEN p.fosforo > 0 THEN 'P ' || trim_scale(p.fosforo) || ' %' END,
    CASE WHEN p.potasio > 0 THEN 'K ' || trim_scale(p.potasio) || ' %' END,
    CASE WHEN p.calcio > 0 THEN 'Ca ' || trim_scale(p.calcio) || ' %' END,
    CASE WHEN p.magnesio > 0 THEN 'Mg ' || trim_scale(p.magnesio) || ' %' END,
    CASE WHEN p.azufre > 0 THEN 'S ' || trim_scale(p.azufre) || ' %' END,
    CASE WHEN p.hierro > 0 THEN 'Fe ' || trim_scale(p.hierro) || ' %' END,
    CASE WHEN p.manganeso > 0 THEN 'Mn ' || trim_scale(p.manganeso) || ' %' END,
    CASE WHEN p.zinc > 0 THEN 'Zn ' || trim_scale(p.zinc) || ' %' END,
    CASE WHEN p.cobre > 0 THEN 'Cu ' || trim_scale(p.cobre) || ' %' END,
    CASE WHEN p.boro > 0 THEN 'B ' || trim_scale(p.boro) || ' %' END,
    CASE WHEN p.molibdeno > 0 THEN 'Mo ' || trim_scale(p.molibdeno) || ' %' END,
    CASE WHEN p.silicio > 0 THEN 'Si ' || trim_scale(p.silicio) || ' %' END,
    CASE WHEN p.sodio > 0 THEN 'Na ' || trim_scale(p.sodio) || ' %' END,
    CASE WHEN p.carbono_organico > 0 THEN 'C org ' || trim_scale(p.carbono_organico) || ' %' END), '') AS nutrientes,
  p.presentacion_kg_l,
  p.precio_por_presentacion,
  p.permitido_gerencia
FROM public.productos p;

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
       c.fecha_vencimiento,
       COALESCE(ur.nombre_completo, CASE WHEN c.usuario_registro NOT LIKE '%@%' THEN c.usuario_registro END) AS registrado_por,
       (c.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.compras c
LEFT JOIN public.productos pr ON pr.id = c.producto_id
LEFT JOIN public.usuarios ur ON lower(ur.email) = lower(btrim(c.usuario_registro));

CREATE OR REPLACE VIEW public.v_esco_insumos_movimientos WITH (security_invoker = true) AS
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
  mi.provisional,
  COALESCE(ur.nombre_completo, CASE WHEN mi.responsable NOT LIKE '%@%' THEN mi.responsable END) AS registrado_por,
  NULLIF(concat_ws(' · ', NULLIF(btrim(mi.observaciones), ''), NULLIF(btrim(mi.notas), '')), '') AS observaciones
FROM public.movimientos_inventario mi
LEFT JOIN public.productos    pr ON pr.id = mi.producto_id
LEFT JOIN public.aplicaciones a  ON a.id = mi.aplicacion_id
LEFT JOIN public.usuarios     ur ON lower(ur.email) = lower(btrim(mi.responsable));

CREATE OR REPLACE VIEW public.v_esco_tareas WITH (security_invoker = true) AS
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
     FROM public.registros_trabajo r WHERE r.tarea_id = t.id) AS jornales_registrados,
  tt.categoria::text       AS categoria_tarea,
  NULLIF(btrim(t.descripcion), '')   AS descripcion,
  NULLIF(btrim(t.observaciones), '') AS observaciones,
  er.nombre                AS responsable,
  ur.nombre_completo       AS registrado_por,
  (t.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.tareas t
LEFT JOIN public.tipos_tareas tt ON tt.id = t.tipo_tarea_id
LEFT JOIN public.empleados er ON er.id = t.responsable_id
LEFT JOIN public.usuarios  ur ON ur.id = t.created_by;

CREATE OR REPLACE VIEW public.v_esco_ganado_inventario WITH (security_invoker = true) AS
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
  ph.fecha                       AS ultimo_peso_fecha,
  gu.nombre                      AS ubicacion,
  NULLIF(f.hectareas, 0)         AS hectareas_finca
FROM public.gan_inventario i
JOIN public.gan_potreros p ON p.id = i.potrero_id
LEFT JOIN public.gan_fincas f  ON f.id = p.finca_id
LEFT JOIN public.gan_ubicaciones gu ON gu.id = f.ubicacion_id
LEFT JOIN public.gan_lotes  gl ON gl.id = p.lote_id
LEFT JOIN LATERAL (
  SELECT h.fecha, h.peso_promedio_kg
  FROM public.gan_pesos_historico h
  WHERE h.potrero_id = i.potrero_id
  ORDER BY h.fecha DESC, h.created_at DESC
  LIMIT 1
) ph ON true;

CREATE OR REPLACE VIEW public.v_esco_ganado_movimientos WITH (security_invoker = true) AS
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
  m.transaccion_ganado_id,
  NULLIF(btrim(m.notas), '')                   AS observaciones,
  ur.nombre_completo                           AS registrado_por,
  (m.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.gan_movimientos m
LEFT JOIN public.gan_potreros p ON p.id = COALESCE(m.potrero_destino_id, m.potrero_origen_id)
LEFT JOIN public.gan_fincas   f ON f.id = p.finca_id
LEFT JOIN public.gan_lotes   gl ON gl.id = p.lote_id
LEFT JOIN public.usuarios     ur ON ur.id = m.created_by;

CREATE OR REPLACE VIEW public.v_esco_monitoreo WITH (security_invoker = true) AS
WITH base AS (
  SELECT
    m.ronda_id,
    rm.nombre              AS ronda,
    rm.fecha_inicio        AS ronda_inicio,
    rm.fecha_fin           AS ronda_fin,
    m.lote_id,
    l.nombre               AS lote,
    m.sublote_id,
    s.nombre               AS sublote,
    m.plaga_enfermedad_id,
    pe.nombre              AS plaga,
    pe.tipo                AS tipo_plaga,
    min(m.fecha_monitoreo) AS fecha_primera,
    max(m.fecha_monitoreo) AS fecha_ultima,
    sum(m.arboles_afectados)    AS arboles_afectados,
    sum(m.arboles_monitoreados) AS arboles_monitoreados,
    round(100.0 * sum(m.arboles_afectados) / NULLIF(sum(m.arboles_monitoreados), 0), 2) AS incidencia_pct,
    count(*)               AS n_observaciones,
    sum(m.individuos_encontrados) AS individuos_encontrados,
    (array_agg(m.gravedad_texto::text ORDER BY m.gravedad_numerica DESC NULLS LAST))[1] AS gravedad_max,
    string_agg(DISTINCT NULLIF(btrim(m.monitor), ''), ', ')         AS monitores,
    string_agg(DISTINCT NULLIF(btrim(m.observaciones), ''), ' | ')  AS observaciones,
    CASE WHEN m.ronda_id IS NULL THEN NULL
         ELSE dense_rank() OVER (ORDER BY rm.fecha_inicio DESC NULLS LAST, m.ronda_id) END::int AS ronda_orden,
    (m.ronda_id IS NOT NULL
     AND dense_rank() OVER (ORDER BY rm.fecha_inicio DESC NULLS LAST, m.ronda_id) = 1) AS es_ultima_ronda
  FROM public.monitoreos m
  LEFT JOIN public.rondas_monitoreo rm ON rm.id = m.ronda_id
  LEFT JOIN public.lotes l ON l.id = m.lote_id
  LEFT JOIN public.sublotes s ON s.id = m.sublote_id
  LEFT JOIN public.plagas_enfermedades_catalogo pe ON pe.id = m.plaga_enfermedad_id
  GROUP BY m.ronda_id, rm.nombre, rm.fecha_inicio, rm.fecha_fin, m.lote_id, l.nombre,
           m.sublote_id, s.nombre, m.plaga_enfermedad_id, pe.nombre, pe.tipo
),
-- Última fecha de lectura de cada ronda EN cada lote. Sin ronda o sin lote no entra.
lote_ronda AS (
  SELECT b.lote_id, b.ronda_id, max(b.fecha_ultima) AS fecha_lectura
  FROM base b
  WHERE b.ronda_id IS NOT NULL AND b.lote_id IS NOT NULL
  GROUP BY b.lote_id, b.ronda_id
),
ranked AS (
  SELECT lr.lote_id, lr.ronda_id,
         row_number() OVER (PARTITION BY lr.lote_id
                            ORDER BY lr.fecha_lectura DESC, lr.ronda_id DESC) AS rn
  FROM lote_ronda lr
)
SELECT
  b.ronda_id, b.ronda, b.ronda_inicio, b.ronda_fin, b.lote_id, b.lote, b.sublote_id, b.sublote,
  b.plaga_enfermedad_id, b.plaga, b.tipo_plaga, b.fecha_primera, b.fecha_ultima,
  b.arboles_afectados, b.arboles_monitoreados, b.incidencia_pct, b.n_observaciones,
  b.ronda_orden, b.es_ultima_ronda,
  coalesce(r.rn = 1, false) AS es_ultima_ronda_lote,
  b.individuos_encontrados, b.gravedad_max, b.monitores, b.observaciones
FROM base b
LEFT JOIN ranked r ON r.lote_id = b.lote_id AND r.ronda_id = b.ronda_id;

CREATE OR REPLACE VIEW public.v_esco_clima_diario WITH (security_invoker = true) AS
WITH limites AS (
  SELECT min(c0.fecha) AS desde,
         GREATEST(max(c0.fecha), (now() AT TIME ZONE 'America/Bogota')::date - 1) AS hasta
  FROM public.clima_resumen_diario c0
), calendario AS (
  SELECT (l.desde + g)::date AS fecha
  FROM limites l, generate_series(0, l.hasta - l.desde) AS g
)
SELECT
  cal.fecha,
  c.station_id,
  c.temp_c_min,
  c.temp_c_max,
  c.temp_c_avg,
  c.humedad_pct_avg,
  CASE
    WHEN c.lluvia_confianza = 'contador_congelado' THEN NULL
    WHEN c.lluvia_confianza = 'cobertura_parcial' AND COALESCE(c.lluvia_total_mm, 0) = 0 THEN NULL
    ELSE c.lluvia_total_mm
  END AS lluvia_mm,
  CASE
    WHEN c.lluvia_confianza = 'contador_congelado' THEN 'sin_dato'
    WHEN c.lluvia_confianza = 'cobertura_parcial' AND COALESCE(c.lluvia_total_mm, 0) = 0 THEN 'sin_dato'
    WHEN c.lluvia_total_mm IS NULL THEN 'sin_dato'
    WHEN c.lluvia_confianza = 'cobertura_parcial' THEN 'cota_inferior'
    ELSE 'completo'
  END AS lluvia_estado,
  c.viento_kmh_avg,
  c.rafaga_kmh_max,
  c.radiacion_wm2_avg,
  c.horas_sol_duracion,
  (c.fecha IS NOT NULL) AS tiene_fila,
  c.humedad_pct_min,
  c.humedad_pct_max,
  c.viento_dir_predominante AS viento_dir_grados,
  c.radiacion_wm2_max,
  c.uv_index_max::int AS uv_index_max
FROM calendario cal
LEFT JOIN public.clima_resumen_diario c ON c.fecha = cal.fecha;

CREATE OR REPLACE VIEW public.v_esco_hato WITH (security_invoker = true) AS
WITH cfg AS (
  SELECT
    COALESCE((SELECT (valor #>> '{}')::int FROM public.hato_config WHERE clave = 'meses_gestacion_default'), 9)      AS gestacion,
    COALESCE((SELECT (valor #>> '{}')::int FROM public.hato_config WHERE clave = 'ventana_proxima_secar_dias'), 30) AS ventana_secar,
    COALESCE((SELECT valor FROM public.hato_config WHERE clave = 'meses_secado_por_raza'), '{"_default": 2}'::jsonb) AS secado,
    (now() AT TIME ZONE 'America/Bogota')::date AS hoy
), b AS (
  SELECT h.*, cfg.gestacion, cfg.ventana_secar, cfg.hoy,
         COALESCE((cfg.secado ->> lower(btrim(h.raza)))::int, (cfg.secado ->> '_default')::int, 2) AS meses_secado,
         greatest(h.ultimo_servicio_fecha, h.ultima_confirmacion_prenez_fecha, h.ultimo_secado_real_fecha, h.ultimo_parto_fecha) AS f_max
  FROM public.v_hato_estado_actual h
  CROSS JOIN cfg
), c AS (
  SELECT b.*,
         -- Evento más reciente del ciclo; en empate gana parto > secado_real > confirmación > servicio.
         CASE WHEN f_max IS NULL THEN NULL
              WHEN ultimo_parto_fecha = f_max THEN 'parto'
              WHEN ultimo_secado_real_fecha = f_max THEN 'secado_real'
              WHEN ultima_confirmacion_prenez_fecha = f_max THEN 'confirmacion'
              ELSE 'servicio' END AS mas_reciente,
         -- Ciclo de preñez activo: activa, sin un evento posterior que lo invalide, el más reciente no es un parto
         -- y hay un servicio desde donde proyectar.
         (estado = 'activa' AND etapa <> 'ternera' AND f_max IS NOT NULL
          AND NOT (ultimo_evento_fecha IS NOT NULL AND ultimo_evento_fecha > f_max)
          AND ultimo_parto_fecha IS DISTINCT FROM f_max
          AND ultimo_servicio_fecha IS NOT NULL) AS ciclo_activo
  FROM b
), d AS (
  SELECT c.*,
         CASE WHEN ciclo_activo THEN (ultimo_servicio_fecha + make_interval(months => gestacion))::date END AS pp_derivada,
         CASE WHEN ciclo_activo THEN (ultimo_servicio_fecha + make_interval(months => gestacion - meses_secado))::date END AS secar_derivada
  FROM c
), e AS (
  SELECT d.*,
         CASE
           WHEN estado <> 'activa' THEN estado
           WHEN etapa = 'ternera' THEN 'cria'
           WHEN f_max IS NULL THEN CASE WHEN etapa = 'novilla' THEN 'novilla' ELSE 'vacia_por_servir' END
           WHEN ultimo_evento_fecha IS NOT NULL AND ultimo_evento_fecha > f_max THEN
             CASE WHEN ultimo_aborto_fecha = ultimo_evento_fecha THEN 'vacia_por_servir' ELSE 'indeterminado' END
           WHEN mas_reciente = 'parto' THEN 'parida_reciente'
           WHEN ultimo_servicio_fecha IS NULL THEN
             CASE WHEN mas_reciente = 'secado_real' THEN 'seca'
                  WHEN ultima_confirmacion_prenez_metodo = 'palpacion' THEN 'preñada'
                  ELSE 'servida' END
           WHEN mas_reciente = 'secado_real' THEN 'seca'
           WHEN (secar_derivada - hoy) <= ventana_secar OR hoy >= secar_derivada THEN 'proxima_a_secar'
           WHEN mas_reciente = 'confirmacion' AND ultima_confirmacion_prenez_metodo = 'palpacion' THEN 'preñada'
           ELSE 'servida'
         END AS estado_reproductivo
  FROM d
)
SELECT
  e.animal_id,
  e.numero AS chapeta,
  e.nombre,
  e.etapa,
  e.raza,
  e.estado,
  e.fecha_nacimiento,
  e.num_partos,
  e.ultimo_parto_fecha,
  e.ultimo_servicio_fecha,
  e.ultimo_tipo_servicio,
  e.ultima_confirmacion_prenez_fecha,
  e.ultima_confirmacion_prenez_metodo,
  e.ultimo_aborto_fecha,
  e.pp_derivada     AS fecha_probable_parto,
  e.secar_derivada  AS fecha_secar,
  e.ultimo_secado_real_fecha,
  e.ultimo_estado_chequeo,
  e.ultimo_chequeo_fecha,
  e.pl,
  e.estado_reproductivo,
  CASE e.estado_reproductivo
    WHEN 'preñada' THEN 'Confirmada'
    WHEN 'parida_reciente' THEN 'Vacía'
    WHEN 'servida' THEN 'Servida'
    WHEN 'proxima_a_secar' THEN 'Por secar'
    WHEN 'seca' THEN 'Seca'
    WHEN 'vacia_por_servir' THEN 'Vacía'
    WHEN 'novilla' THEN 'Vacía'
    WHEN 'cria' THEN 'Cría'
    WHEN 'indeterminado' THEN '—'
    WHEN 'vendida' THEN 'Vendida'
    WHEN 'muerta' THEN 'Muerta'
    WHEN 'descartada' THEN 'Descartada'
    ELSE e.estado_reproductivo
  END AS estado_pantalla,
  NULLIF(concat_ws(' ', '#' || ma.numero, ma.nombre), '') AS madre,
  pt.nombre        AS padre,
  ha.origen,
  NULLIF(btrim(ha.notas), '') AS observaciones
FROM e
LEFT JOIN public.hato_animales ha ON ha.id = e.animal_id
LEFT JOIN public.hato_animales ma ON ma.id = ha.madre_id
LEFT JOIN public.hato_toros    pt ON pt.id = ha.padre_toro_id;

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
  cr.estado         AS cria_estado,
  CASE WHEN e.tipo <> 'parto' THEN NULL
       WHEN e.cria_destino = 'macho_vendido' THEN 'macho'
       WHEN e.cria_destino = 'hembra_vendida' THEN 'hembra'
       WHEN upper(btrim(e.sx_raw)) LIKE 'O%' THEN 'macho'
       WHEN upper(btrim(e.sx_raw)) LIKE 'A%' THEN 'hembra'
       ELSE cr.sexo END   AS cria_sexo,
  ur.nombre_completo      AS registrado_por,
  (e.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.hato_eventos e
LEFT JOIN public.hato_animales a  ON a.id = e.animal_id
LEFT JOIN public.hato_toros    t  ON t.id = e.toro_id
LEFT JOIN public.hato_animales cr ON cr.id = e.cria_id
LEFT JOIN public.usuarios      ur ON ur.id = e.created_by;

CREATE OR REPLACE VIEW public.v_esco_hato_pesajes WITH (security_invoker = true) AS
SELECT
  p.id        AS pesaje_id,
  p.animal_id,
  a.numero    AS chapeta,
  a.nombre,
  p.fecha,
  p.litros_total AS litros,
  p.fuente,
  p.litros_am,
  p.litros_pm
FROM public.hato_pesajes_leche p
LEFT JOIN public.hato_animales a ON a.id = p.animal_id;

-- ── B. Vistas nuevas ───────────────────────────────────────────────────────────

-- 1. Compras y ventas de ganado de ceba: la fuente OFICIAL de cuántas cabezas se compraron o vendieron.
CREATE VIEW public.v_esco_ganado_transacciones WITH (security_invoker = true) AS
SELECT
  t.id                                AS transaccion_id,
  t.fecha,
  t.tipo::text                        AS tipo,
  t.finca,
  t.cliente_proveedor                 AS contraparte,
  t.cantidad_cabezas                  AS cabezas,
  t.kilos_pagados,
  t.precio_kilo,
  t.valor_total,
  round(t.valor_total / NULLIF(t.cantidad_cabezas, 0), 0)   AS valor_por_cabeza,
  round(t.kilos_pagados / NULLIF(t.cantidad_cabezas, 0), 1) AS kilos_por_cabeza,
  EXISTS (SELECT 1 FROM public.gan_movimientos m
           WHERE m.transaccion_ganado_id = t.id AND m.estado = 'confirmado') AS movimiento_registrado,
  NULLIF(btrim(t.observaciones), '')  AS observaciones,
  ur.nombre_completo                  AS registrado_por,
  (t.created_at AT TIME ZONE 'America/Bogota')::date AS registrado_en
FROM public.fin_transacciones_ganado t
LEFT JOIN public.usuarios ur ON ur.id = t.created_by
WHERE NOT t.es_hato;

-- 2. Ejecución del presupuesto: un renglón por año, negocio y concepto, con y sin presupuesto.
CREATE VIEW public.v_esco_presupuesto_ejecucion WITH (security_invoker = true) AS
WITH presu AS (
  SELECT anio, negocio_id, concepto_id, sum(monto_anual) AS monto_anual
  FROM public.fin_presupuestos
  GROUP BY anio, negocio_id, concepto_id
), gasto AS (
  SELECT extract(year FROM g.fecha)::int AS anio, g.negocio_id, g.concepto_id,
         sum(g.valor) AS ejecutado,
         sum(g.valor) FILTER (WHERE extract(quarter FROM g.fecha) = 1) AS t1,
         sum(g.valor) FILTER (WHERE extract(quarter FROM g.fecha) = 2) AS t2,
         sum(g.valor) FILTER (WHERE extract(quarter FROM g.fecha) = 3) AS t3,
         sum(g.valor) FILTER (WHERE extract(quarter FROM g.fecha) = 4) AS t4
  FROM public.fin_gastos g
  WHERE g.estado = 'Confirmado'
    -- Solo negocios y años que tienen presupuesto: los demás no se están comparando contra nada.
    AND EXISTS (SELECT 1 FROM public.fin_presupuestos x
                 WHERE x.anio = extract(year FROM g.fecha)::int AND x.negocio_id = g.negocio_id)
  GROUP BY 1, g.negocio_id, g.concepto_id
)
SELECT
  COALESCE(p.anio, g.anio)     AS anio,
  n.nombre                     AS negocio,
  cg.nombre                    AS categoria,
  co.nombre                    AS concepto,
  p.monto_anual,
  COALESCE(g.ejecutado, 0)     AS ejecutado,
  p.monto_anual - COALESCE(g.ejecutado, 0) AS disponible,
  round(100.0 * COALESCE(g.ejecutado, 0) / NULLIF(p.monto_anual, 0), 1) AS ejecucion_pct,
  COALESCE(g.t1, 0)            AS ejecutado_t1,
  COALESCE(g.t2, 0)            AS ejecutado_t2,
  COALESCE(g.t3, 0)            AS ejecutado_t3,
  COALESCE(g.t4, 0)            AS ejecutado_t4,
  (p.monto_anual IS NOT NULL)  AS tiene_presupuesto
FROM presu p
FULL JOIN gasto g ON g.anio = p.anio AND g.negocio_id = p.negocio_id AND g.concepto_id = p.concepto_id
LEFT JOIN public.fin_negocios          n  ON n.id = COALESCE(p.negocio_id, g.negocio_id)
LEFT JOIN public.fin_conceptos_gastos  co ON co.id = COALESCE(p.concepto_id, g.concepto_id)
LEFT JOIN public.fin_categorias_gastos cg ON cg.id = co.categoria_id;

-- 3. Faltante de insumos de HOY para las aplicaciones abiertas (nunca el snapshot de aplicaciones_compras).
CREATE VIEW public.v_esco_insumos_faltantes WITH (security_invoker = true) AS
WITH plan AS (
  SELECT m.aplicacion_id, ap.producto_id, sum(ap.cantidad_total_necesaria) AS planeado
  FROM public.aplicaciones_productos ap
  JOIN public.aplicaciones_mezclas m ON m.id = ap.mezcla_id
  JOIN public.aplicaciones a ON a.id = m.aplicacion_id AND a.estado::text <> 'Cerrada'
  GROUP BY m.aplicacion_id, ap.producto_id
), uso AS (
  SELECT d.aplicacion_id, mp.producto_id, sum(mp.cantidad_utilizada) AS usado
  FROM public.movimientos_diarios d
  JOIN public.movimientos_diarios_productos mp ON mp.movimiento_diario_id = d.id
  GROUP BY d.aplicacion_id, mp.producto_id
), por_producto AS (
  SELECT p.producto_id,
         sum(p.planeado)                                      AS cantidad_planeada,
         sum(COALESCE(u.usado, 0))                            AS cantidad_usada,
         sum(greatest(p.planeado - COALESCE(u.usado, 0), 0))  AS cantidad_pendiente,
         string_agg(DISTINCT a.nombre_aplicacion, ', ')       AS aplicaciones,
         min(a.fecha_inicio_planeada)                         AS primera_fecha_planeada
  FROM plan p
  JOIN public.aplicaciones a ON a.id = p.aplicacion_id
  LEFT JOIN uso u ON u.aplicacion_id = p.aplicacion_id AND u.producto_id = p.producto_id
  GROUP BY p.producto_id
)
SELECT
  x.producto_id,
  pr.nombre                 AS producto,
  pr.categoria::text        AS categoria,
  pr.unidad_medida::text    AS unidad,
  x.aplicaciones,
  x.primera_fecha_planeada,
  x.cantidad_planeada,
  x.cantidad_usada,
  x.cantidad_pendiente,
  pr.cantidad_actual        AS inventario_actual,
  greatest(x.cantidad_pendiente - pr.cantidad_actual, 0) AS faltante,
  round(greatest(x.cantidad_pendiente - pr.cantidad_actual, 0) * pr.precio_unitario, 0) AS costo_estimado
FROM por_producto x
LEFT JOIN public.productos pr ON pr.id = x.producto_id;

-- 4. Producción por sublote (existe desde 2024). El total por lote sigue en v_esco_produccion.
CREATE VIEW public.v_esco_produccion_sublotes WITH (security_invoker = true) AS
SELECT
  p.lote_id,
  l.nombre                 AS lote,
  p.sublote_id,
  s.nombre                 AS sublote,
  p.ano,
  p.cosecha_tipo::text     AS cosecha_tipo,
  p.kg_totales,
  p.arboles_registrados,
  round(p.kg_totales / NULLIF(p.arboles_registrados, 0), 2) AS kg_por_arbol,
  NULLIF(btrim(p.observaciones), '') AS observaciones
FROM public.produccion p
JOIN public.sublotes s ON s.id = p.sublote_id
LEFT JOIN public.lotes l ON l.id = p.lote_id;

-- 5. Lotes de aguacate, una fila por lote, con sus sublotes en texto (nunca mezcla niveles).
CREATE VIEW public.v_esco_lotes WITH (security_invoker = true) AS
SELECT
  l.id                 AS lote_id,
  l.nombre             AS lote,
  l.activo,
  l.area_hectareas,
  l.total_arboles,
  l.arboles_grandes,
  l.arboles_medianos,
  l.arboles_pequenos,
  l.arboles_clonales,
  round(l.total_arboles / NULLIF(l.area_hectareas, 0), 0) AS arboles_por_ha,
  l.fecha_siembra,
  l.fecha_erradicacion,
  s.n_sublotes,
  s.sublotes
FROM public.lotes l
LEFT JOIN LATERAL (
  SELECT count(*)::int AS n_sublotes,
         string_agg(x.nombre || ' (' || COALESCE(x.total_arboles::text, 'sin dato de') || ' árboles)', ', ' ORDER BY x.numero_sublote, x.nombre) AS sublotes
  FROM public.sublotes x WHERE x.lote_id = l.id
) s ON true;

-- 6. Floración: cada visita repite el conteo en todas sus filas de plaga; MAX por visita, como la pantalla.
CREATE VIEW public.v_esco_floracion WITH (security_invoker = true) AS
WITH visita AS (
  SELECT m.fecha_monitoreo, m.lote_id, m.sublote_id, max(m.ronda_id::text)::uuid AS ronda_id,
         max(COALESCE(m.arboles_monitoreados, 35))   AS arboles,
         max(COALESCE(m.floracion_sin_flor, 0))      AS sin_flor,
         max(COALESCE(m.floracion_brotes, 0))        AS brotes,
         max(COALESCE(m.floracion_flor_madura, 0))   AS flor_madura,
         max(COALESCE(m.floracion_cuaje, 0))         AS cuaje
  FROM public.monitoreos m
  GROUP BY m.fecha_monitoreo, m.lote_id, m.sublote_id
)
SELECT
  v.fecha_monitoreo AS fecha,
  rm.nombre         AS ronda,
  v.lote_id,
  l.nombre          AS lote,
  s.nombre          AS sublote,
  v.arboles         AS arboles_monitoreados,
  v.sin_flor        AS arboles_sin_flor,
  v.brotes          AS arboles_con_brotes,
  v.flor_madura     AS arboles_flor_madura,
  v.cuaje           AS arboles_con_cuaje,
  round(100.0 * v.brotes / NULLIF(v.arboles, 0), 1)      AS brotes_pct,
  round(100.0 * v.flor_madura / NULLIF(v.arboles, 0), 1) AS flor_madura_pct,
  round(100.0 * v.cuaje / NULLIF(v.arboles, 0), 1)       AS cuaje_pct
FROM visita v
LEFT JOIN public.rondas_monitoreo rm ON rm.id = v.ronda_id
LEFT JOIN public.lotes l ON l.id = v.lote_id
LEFT JOIN public.sublotes s ON s.id = v.sublote_id
WHERE v.sin_flor + v.brotes + v.flor_madura + v.cuaje > 0;

-- 7. Conductividad eléctrica del suelo.
CREATE VIEW public.v_esco_conductividad WITH (security_invoker = true) AS
SELECT
  c.id               AS lectura_id,
  c.fecha_monitoreo  AS fecha,
  c.lote_id,
  l.nombre           AS lote,
  c.valor_ce,
  c.ph,
  c.num_arboles,
  NULLIF(btrim(c.monitor), '')       AS monitor,
  NULLIF(btrim(c.observaciones), '') AS observaciones,
  (c.fecha_monitoreo = max(c.fecha_monitoreo) OVER (PARTITION BY c.lote_id)) AS es_ultima_lote
FROM public.mon_conductividad c
LEFT JOIN public.lotes l ON l.id = c.lote_id;

-- 8. Colmenas.
CREATE VIEW public.v_esco_colmenas WITH (security_invoker = true) AS
SELECT
  c.id               AS lectura_id,
  c.fecha_monitoreo  AS fecha,
  a.nombre           AS apiario,
  a.ubicacion,
  a.total_colmenas,
  c.colmenas_fuertes,
  c.colmenas_debiles,
  c.colmenas_muertas,
  c.colmenas_con_reina,
  NULLIF(btrim(c.monitor), '')       AS monitor,
  NULLIF(btrim(c.observaciones), '') AS observaciones,
  (c.fecha_monitoreo = max(c.fecha_monitoreo) OVER (PARTITION BY c.apiario_id)) AS es_ultima_apiario
FROM public.mon_colmenas c
LEFT JOIN public.apiarios a ON a.id = c.apiario_id;

-- 9. Informes de la agrónoma: una fila por apunte del informe, con los datos de la visita repetidos.
CREATE VIEW public.v_esco_informes_visita WITH (security_invoker = true) AS
SELECT
  i.id               AS informe_id,
  i.fecha_visita     AS fecha,
  i.agronoma,
  i.finca,
  i.fenologia,
  i.materia_seca,
  i.proyeccion_cosecha,
  i.archivo_nombre,
  s.tipo             AS tipo_apunte,
  s.texto            AS apunte,
  s.insumo,
  s.plaga,
  array_to_string(s.temas, ', ') AS temas,
  (i.fecha_visita = max(i.fecha_visita) OVER ()) AS es_ultimo_informe
FROM public.informes_visita i
LEFT JOIN public.informes_visita_snippets s ON s.informe_id = i.id;

-- 10. Clima de HOY (hora de Bogotá), una sola fila. clima_lecturas guarda ~24 h: la historia es v_esco_clima_diario.
CREATE VIEW public.v_esco_clima_hoy WITH (security_invoker = true) AS
WITH hoy AS (
  SELECT (now() AT TIME ZONE 'America/Bogota')::date AS fecha
), ult AS (
  SELECT c.* FROM public.clima_lecturas c ORDER BY c."timestamp" DESC LIMIT 1
), agg AS (
  SELECT min(c.temp_c) AS tmin, max(c.temp_c) AS tmax, round(avg(c.temp_c), 1) AS tavg,
         max(c.rafaga_kmh) AS rafaga, max(c.uv_index)::int AS uv, count(*)::int AS n
  FROM public.clima_lecturas c, hoy
  WHERE (c."timestamp" AT TIME ZONE 'America/Bogota')::date = hoy.fecha
)
SELECT
  hoy.fecha,
  to_char(ult."timestamp" AT TIME ZONE 'America/Bogota', 'YYYY-MM-DD HH24:MI') AS ultima_lectura,
  round(extract(epoch FROM now() - ult."timestamp") / 60.0, 0) AS minutos_sin_lectura,
  ult.temp_c           AS temp_c_actual,
  agg.tmin             AS temp_c_min,
  agg.tmax             AS temp_c_max,
  agg.tavg             AS temp_c_avg,
  ult.humedad_pct      AS humedad_pct_actual,
  ult.viento_kmh       AS viento_kmh_actual,
  agg.rafaga           AS rafaga_kmh_max,
  -- El contador diario solo vale si Ecowitt lo refrescó hoy; congelado = sin dato, nunca 0 mm.
  CASE WHEN (ult.lluvia_diaria_actualizada_en AT TIME ZONE 'America/Bogota')::date = hoy.fecha
       THEN ult.lluvia_diaria_mm END AS lluvia_mm_hoy,
  ult.radiacion_wm2    AS radiacion_wm2_actual,
  agg.uv               AS uv_index_max,
  agg.n                AS lecturas_hoy
FROM hoy CROSS JOIN agg LEFT JOIN ult ON true;

-- 11. Tratamientos del hato, una fila por paso.
CREATE VIEW public.v_esco_hato_tratamientos WITH (security_invoker = true) AS
SELECT
  t.id                 AS tratamiento_id,
  t.animal_id,
  a.numero             AS chapeta,
  a.nombre,
  t.nombre             AS tratamiento,
  pr.nombre            AS protocolo,
  t.estado,
  t.fecha_inicio,
  p.paso_num,
  p.descripcion        AS paso,
  p.fecha_programada,
  p.fecha_ejecutada,
  CASE WHEN p.id IS NULL THEN NULL
       WHEN p.fecha_ejecutada IS NOT NULL THEN 'ejecutado'
       WHEN p.fecha_programada < (now() AT TIME ZONE 'America/Bogota')::date THEN 'vencido'
       ELSE 'pendiente' END AS estado_paso,
  NULLIF(btrim(t.nota), '') AS observaciones,
  ur.nombre_completo   AS registrado_por
FROM public.hato_tratamientos t
LEFT JOIN public.hato_animales a ON a.id = t.animal_id
LEFT JOIN public.hato_protocolos pr ON pr.id = t.protocolo_id
LEFT JOIN public.hato_tratamiento_pasos p ON p.tratamiento_id = t.id
LEFT JOIN public.usuarios ur ON ur.id = t.created_by;

-- 12. Chequeos veterinarios, una fila por vaca y chequeo.
CREATE VIEW public.v_esco_hato_chequeos WITH (security_invoker = true) AS
SELECT
  cv.chequeo_id,
  c.fecha,
  NULLIF(btrim(c.veterinario), '') AS veterinario,
  cv.animal_id,
  a.numero             AS chapeta,
  a.nombre,
  cv.estado            AS estado_chequeo,
  cv.pl,
  cv.num_partos,
  cv.fecha_servicio,
  NULLIF(btrim(cv.toro), '') AS toro,
  cv.tipo_servicio,
  cv.meses_prenez,
  cv.fecha_secar,
  cv.fecha_probable_parto,
  NULLIF(btrim(cv.estado_raw), '') AS anotacion,
  NULLIF(btrim(cv.ttto_raw), '')   AS tratamiento,
  (c.fecha = max(c.fecha) OVER ())  AS es_ultimo_chequeo
FROM public.hato_chequeo_vacas cv
JOIN public.hato_chequeos c ON c.id = cv.chequeo_id
LEFT JOIN public.hato_animales a ON a.id = cv.animal_id;

-- 13. Pajillas por toro.
CREATE VIEW public.v_esco_hato_pajillas WITH (security_invoker = true) AS
SELECT
  s.pajilla_id,
  t.nombre          AS toro,
  t.raza,
  t.activo          AS toro_activo,
  s.cantidad_inicial,
  s.usos,
  s.cantidad_actual
FROM public.v_hato_pajillas_stock s
LEFT JOIN public.hato_toros t ON t.id = s.toro_id;

-- ── C. Permisos y catálogo ─────────────────────────────────────────────────────

REVOKE ALL ON
  public.v_esco_ganado_transacciones,
  public.v_esco_presupuesto_ejecucion,
  public.v_esco_insumos_faltantes,
  public.v_esco_produccion_sublotes,
  public.v_esco_lotes,
  public.v_esco_floracion,
  public.v_esco_conductividad,
  public.v_esco_colmenas,
  public.v_esco_informes_visita,
  public.v_esco_clima_hoy,
  public.v_esco_hato_tratamientos,
  public.v_esco_hato_chequeos,
  public.v_esco_hato_pajillas
FROM PUBLIC, anon;
GRANT SELECT ON
  public.v_esco_ganado_transacciones,
  public.v_esco_presupuesto_ejecucion,
  public.v_esco_insumos_faltantes,
  public.v_esco_produccion_sublotes,
  public.v_esco_lotes,
  public.v_esco_floracion,
  public.v_esco_conductividad,
  public.v_esco_colmenas,
  public.v_esco_informes_visita,
  public.v_esco_clima_hoy,
  public.v_esco_hato_tratamientos,
  public.v_esco_hato_chequeos,
  public.v_esco_hato_pajillas
TO authenticated, service_role;

CREATE OR REPLACE FUNCTION esco_sql_privado.catalogo() RETURNS jsonb
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $catalogo$
-- CATALOGO_GENERADO_INICIO
SELECT '{"version":1,"views":[{"name":"v_esco_aplicaciones","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_aplicacion","type":"text","sql_type":"text"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"},{"name":"fecha_inicio_planeada","type":"date","sql_type":"date"},{"name":"fecha_fin_planeada","type":"date","sql_type":"date"},{"name":"fecha_inicio_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_fin_ejecucion","type":"date","sql_type":"date"},{"name":"fecha_cierre","type":"date","sql_type":"date"},{"name":"lotes_planeados","type":"text","sql_type":"text"},{"name":"lotes_ejecutados","type":"text","sql_type":"text"},{"name":"costo_total_insumos","type":"numeric","sql_type":"numeric"},{"name":"costo_total_mano_obra","type":"numeric","sql_type":"numeric"},{"name":"costo_total","type":"numeric","sql_type":"numeric"},{"name":"jornales_utilizados","type":"numeric","sql_type":"numeric"},{"name":"proposito","type":"text","sql_type":"text"},{"name":"blanco_biologico","type":"text","sql_type":"text"},{"name":"agronomo_responsable","type":"text","sql_type":"text"},{"name":"fecha_recomendacion","type":"date","sql_type":"date"},{"name":"costo_por_arbol","type":"numeric","sql_type":"numeric"},{"name":"observaciones_cierre","type":"text","sql_type":"text"}]},{"name":"v_esco_aplicaciones_diario","columns":[{"name":"movimiento_diario_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria_producto","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo","type":"numeric","sql_type":"numeric"},{"name":"responsable","type":"text","sql_type":"text"},{"name":"equipo","type":"text","sql_type":"text"},{"name":"hora_inicio","type":"text","sql_type":"text"},{"name":"hora_fin","type":"text","sql_type":"text"},{"name":"condiciones_clima","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"}]},{"name":"v_esco_aplicaciones_lotes","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"total_arboles","type":"integer","sql_type":"integer"},{"name":"calibracion_litros_arbol","type":"numeric","sql_type":"numeric(10,4)"},{"name":"tamano_caneca","type":"integer","sql_type":"integer"},{"name":"canecas_planeadas","type":"numeric","sql_type":"numeric"},{"name":"kilos_planeados","type":"numeric","sql_type":"numeric"},{"name":"litros_mezcla_planeados","type":"numeric","sql_type":"numeric"},{"name":"canecas_aplicadas","type":"numeric","sql_type":"numeric"},{"name":"bultos_aplicados","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"},{"name":"costo_insumos","type":"numeric","sql_type":"numeric"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo_mano_obra","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_aplicaciones_productos","columns":[{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"nombre_aplicacion","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_planeada","type":"numeric","sql_type":"numeric"},{"name":"cantidad_real","type":"numeric","sql_type":"numeric"},{"name":"primera_fecha_real","type":"date","sql_type":"date"},{"name":"ultima_fecha_real","type":"date","sql_type":"date"},{"name":"mezclas_y_dosis","type":"text","sql_type":"text"}]},{"name":"v_esco_clima_diario","columns":[{"name":"fecha","type":"date","sql_type":"date"},{"name":"station_id","type":"text","sql_type":"text"},{"name":"temp_c_min","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_max","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"humedad_pct_avg","type":"numeric","sql_type":"numeric(5,2)"},{"name":"lluvia_mm","type":"numeric","sql_type":"numeric"},{"name":"lluvia_estado","type":"text","sql_type":"text"},{"name":"viento_kmh_avg","type":"numeric","sql_type":"numeric(6,2)"},{"name":"rafaga_kmh_max","type":"numeric","sql_type":"numeric(6,2)"},{"name":"radiacion_wm2_avg","type":"numeric","sql_type":"numeric(8,2)"},{"name":"horas_sol_duracion","type":"numeric","sql_type":"numeric(5,2)"},{"name":"tiene_fila","type":"boolean","sql_type":"boolean"},{"name":"humedad_pct_min","type":"numeric","sql_type":"numeric(5,2)"},{"name":"humedad_pct_max","type":"numeric","sql_type":"numeric(5,2)"},{"name":"viento_dir_grados","type":"numeric","sql_type":"numeric(5,1)"},{"name":"radiacion_wm2_max","type":"numeric","sql_type":"numeric(8,2)"},{"name":"uv_index_max","type":"integer","sql_type":"integer"}]},{"name":"v_esco_clima_hoy","columns":[{"name":"fecha","type":"date","sql_type":"date"},{"name":"ultima_lectura","type":"text","sql_type":"text"},{"name":"minutos_sin_lectura","type":"numeric","sql_type":"numeric"},{"name":"temp_c_actual","type":"numeric","sql_type":"numeric(5,2)"},{"name":"temp_c_min","type":"numeric","sql_type":"numeric"},{"name":"temp_c_max","type":"numeric","sql_type":"numeric"},{"name":"temp_c_avg","type":"numeric","sql_type":"numeric"},{"name":"humedad_pct_actual","type":"numeric","sql_type":"numeric(5,2)"},{"name":"viento_kmh_actual","type":"numeric","sql_type":"numeric(6,2)"},{"name":"rafaga_kmh_max","type":"numeric","sql_type":"numeric"},{"name":"lluvia_mm_hoy","type":"numeric","sql_type":"numeric"},{"name":"radiacion_wm2_actual","type":"numeric","sql_type":"numeric(8,2)"},{"name":"uv_index_max","type":"integer","sql_type":"integer"},{"name":"lecturas_hoy","type":"integer","sql_type":"integer"}]},{"name":"v_esco_colmenas","columns":[{"name":"lectura_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"apiario","type":"text","sql_type":"text"},{"name":"ubicacion","type":"text","sql_type":"text"},{"name":"total_colmenas","type":"integer","sql_type":"integer"},{"name":"colmenas_fuertes","type":"integer","sql_type":"integer"},{"name":"colmenas_debiles","type":"integer","sql_type":"integer"},{"name":"colmenas_muertas","type":"integer","sql_type":"integer"},{"name":"colmenas_con_reina","type":"integer","sql_type":"integer"},{"name":"monitor","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"es_ultima_apiario","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_compras","columns":[{"name":"compra_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"costo_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"costo_total","type":"numeric","sql_type":"numeric(12,2)"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"numero_factura","type":"text","sql_type":"text"},{"name":"tiene_factura","type":"boolean","sql_type":"boolean"},{"name":"lote_producto","type":"text","sql_type":"text"},{"name":"fecha_vencimiento","type":"date","sql_type":"date"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_conductividad","columns":[{"name":"lectura_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"valor_ce","type":"numeric","sql_type":"numeric(6,2)"},{"name":"ph","type":"numeric","sql_type":"numeric(4,2)"},{"name":"num_arboles","type":"integer","sql_type":"integer"},{"name":"monitor","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"es_ultima_lote","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_floracion","columns":[{"name":"fecha","type":"date","sql_type":"date"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"sublote","type":"text","sql_type":"text"},{"name":"arboles_monitoreados","type":"integer","sql_type":"integer"},{"name":"arboles_sin_flor","type":"integer","sql_type":"integer"},{"name":"arboles_con_brotes","type":"integer","sql_type":"integer"},{"name":"arboles_flor_madura","type":"integer","sql_type":"integer"},{"name":"arboles_con_cuaje","type":"integer","sql_type":"integer"},{"name":"brotes_pct","type":"numeric","sql_type":"numeric"},{"name":"flor_madura_pct","type":"numeric","sql_type":"numeric"},{"name":"cuaje_pct","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_ganado_inventario","columns":[{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"potrero_activo","type":"boolean","sql_type":"boolean"},{"name":"novillos","type":"integer","sql_type":"integer"},{"name":"toros","type":"integer","sql_type":"integer"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"ultimo_peso_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"ultimo_peso_fecha","type":"date","sql_type":"date"},{"name":"ubicacion","type":"text","sql_type":"text"},{"name":"hectareas_finca","type":"numeric","sql_type":"numeric(10,2)"}]},{"name":"v_esco_ganado_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"es_cambio_real","type":"boolean","sql_type":"boolean"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"novillos_delta","type":"integer","sql_type":"integer"},{"name":"toros_delta","type":"integer","sql_type":"integer"},{"name":"cabezas_delta","type":"integer","sql_type":"integer"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"},{"name":"grupo_id","type":"uuid","sql_type":"uuid"},{"name":"transaccion_ganado_id","type":"uuid","sql_type":"uuid"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_ganado_pesos","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"potrero_id","type":"uuid","sql_type":"uuid"},{"name":"finca","type":"text","sql_type":"text"},{"name":"lote","type":"text","sql_type":"text"},{"name":"potrero","type":"text","sql_type":"text"},{"name":"peso_promedio_kg","type":"numeric","sql_type":"numeric(7,1)"}]},{"name":"v_esco_ganado_transacciones","columns":[{"name":"transaccion_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"finca","type":"text","sql_type":"text"},{"name":"contraparte","type":"text","sql_type":"text"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"kilos_pagados","type":"numeric","sql_type":"numeric"},{"name":"precio_kilo","type":"numeric","sql_type":"numeric"},{"name":"valor_total","type":"numeric","sql_type":"numeric(15,2)"},{"name":"valor_por_cabeza","type":"numeric","sql_type":"numeric"},{"name":"kilos_por_cabeza","type":"numeric","sql_type":"numeric"},{"name":"movimiento_registrado","type":"boolean","sql_type":"boolean"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_gastos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"tiene_factura","type":"boolean","sql_type":"boolean"},{"name":"medio_pago","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_gastos_pendientes","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"proveedor","type":"text","sql_type":"text"},{"name":"tiene_factura","type":"boolean","sql_type":"boolean"},{"name":"estado","type":"text","sql_type":"text"},{"name":"medio_pago","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_hato","columns":[{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"etapa","type":"text","sql_type":"text"},{"name":"raza","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"fecha_nacimiento","type":"date","sql_type":"date"},{"name":"num_partos","type":"bigint","sql_type":"bigint"},{"name":"ultimo_parto_fecha","type":"date","sql_type":"date"},{"name":"ultimo_servicio_fecha","type":"date","sql_type":"date"},{"name":"ultimo_tipo_servicio","type":"text","sql_type":"text"},{"name":"ultima_confirmacion_prenez_fecha","type":"date","sql_type":"date"},{"name":"ultima_confirmacion_prenez_metodo","type":"text","sql_type":"text"},{"name":"ultimo_aborto_fecha","type":"date","sql_type":"date"},{"name":"fecha_probable_parto","type":"date","sql_type":"date"},{"name":"fecha_secar","type":"date","sql_type":"date"},{"name":"ultimo_secado_real_fecha","type":"date","sql_type":"date"},{"name":"ultimo_estado_chequeo","type":"text","sql_type":"text"},{"name":"ultimo_chequeo_fecha","type":"date","sql_type":"date"},{"name":"pl","type":"numeric","sql_type":"numeric"},{"name":"estado_reproductivo","type":"text","sql_type":"text"},{"name":"estado_pantalla","type":"text","sql_type":"text"},{"name":"madre","type":"text","sql_type":"text"},{"name":"padre","type":"text","sql_type":"text"},{"name":"origen","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_chequeos","columns":[{"name":"chequeo_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"veterinario","type":"text","sql_type":"text"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"estado_chequeo","type":"text","sql_type":"text"},{"name":"pl","type":"numeric","sql_type":"numeric"},{"name":"num_partos","type":"integer","sql_type":"integer"},{"name":"fecha_servicio","type":"date","sql_type":"date"},{"name":"toro","type":"text","sql_type":"text"},{"name":"tipo_servicio","type":"text","sql_type":"text"},{"name":"meses_prenez","type":"numeric","sql_type":"numeric"},{"name":"fecha_secar","type":"date","sql_type":"date"},{"name":"fecha_probable_parto","type":"date","sql_type":"date"},{"name":"anotacion","type":"text","sql_type":"text"},{"name":"tratamiento","type":"text","sql_type":"text"},{"name":"es_ultimo_chequeo","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_hato_eventos","columns":[{"name":"evento_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"fecha_confianza","type":"text","sql_type":"text"},{"name":"tipo_servicio","type":"text","sql_type":"text"},{"name":"toro","type":"text","sql_type":"text"},{"name":"fuente","type":"text","sql_type":"text"},{"name":"cria_destino","type":"text","sql_type":"text"},{"name":"cria_chapeta","type":"integer","sql_type":"integer"},{"name":"cria_estado","type":"text","sql_type":"text"},{"name":"cria_sexo","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_hato_pajillas","columns":[{"name":"pajilla_id","type":"uuid","sql_type":"uuid"},{"name":"toro","type":"text","sql_type":"text"},{"name":"raza","type":"text","sql_type":"text"},{"name":"toro_activo","type":"boolean","sql_type":"boolean"},{"name":"cantidad_inicial","type":"integer","sql_type":"integer"},{"name":"usos","type":"bigint","sql_type":"bigint"},{"name":"cantidad_actual","type":"bigint","sql_type":"bigint"}]},{"name":"v_esco_hato_pesajes","columns":[{"name":"pesaje_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"fuente","type":"text","sql_type":"text"},{"name":"litros_am","type":"numeric","sql_type":"numeric"},{"name":"litros_pm","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_hato_produccion_quincenal","columns":[{"name":"anio","type":"integer","sql_type":"integer"},{"name":"mes","type":"integer","sql_type":"integer"},{"name":"quincena","type":"integer","sql_type":"integer"},{"name":"fecha_inicio","type":"date","sql_type":"date"},{"name":"fecha_fin","type":"date","sql_type":"date"},{"name":"litros","type":"numeric","sql_type":"numeric"},{"name":"num_vacas_ordeno","type":"integer","sql_type":"integer"},{"name":"origen_dato","type":"text","sql_type":"text"}]},{"name":"v_esco_hato_tratamientos","columns":[{"name":"tratamiento_id","type":"uuid","sql_type":"uuid"},{"name":"animal_id","type":"uuid","sql_type":"uuid"},{"name":"chapeta","type":"integer","sql_type":"integer"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tratamiento","type":"text","sql_type":"text"},{"name":"protocolo","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"fecha_inicio","type":"date","sql_type":"date"},{"name":"paso_num","type":"integer","sql_type":"integer"},{"name":"paso","type":"text","sql_type":"text"},{"name":"fecha_programada","type":"date","sql_type":"date"},{"name":"fecha_ejecutada","type":"date","sql_type":"date"},{"name":"estado_paso","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"}]},{"name":"v_esco_informes_visita","columns":[{"name":"informe_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"agronoma","type":"text","sql_type":"text"},{"name":"finca","type":"text","sql_type":"text"},{"name":"fenologia","type":"text","sql_type":"text"},{"name":"materia_seca","type":"text","sql_type":"text"},{"name":"proyeccion_cosecha","type":"text","sql_type":"text"},{"name":"archivo_nombre","type":"text","sql_type":"text"},{"name":"tipo_apunte","type":"text","sql_type":"text"},{"name":"apunte","type":"text","sql_type":"text"},{"name":"insumo","type":"text","sql_type":"text"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"temas","type":"text","sql_type":"text"},{"name":"es_ultimo_informe","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_ingresos","columns":[{"name":"id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"valor","type":"numeric","sql_type":"numeric"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"region","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(15,2)"},{"name":"cosecha","type":"text","sql_type":"text"},{"name":"cliente","type":"text","sql_type":"text"},{"name":"finca","type":"text","sql_type":"text"},{"name":"cabezas","type":"integer","sql_type":"integer"},{"name":"es_venta","type":"boolean","sql_type":"boolean"},{"name":"origen","type":"text","sql_type":"text"},{"name":"medio_pago","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_insumos_faltantes","columns":[{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"aplicaciones","type":"text","sql_type":"text"},{"name":"primera_fecha_planeada","type":"date","sql_type":"date"},{"name":"cantidad_planeada","type":"numeric","sql_type":"numeric"},{"name":"cantidad_usada","type":"numeric","sql_type":"numeric"},{"name":"cantidad_pendiente","type":"numeric","sql_type":"numeric"},{"name":"inventario_actual","type":"numeric","sql_type":"numeric(12,2)"},{"name":"faltante","type":"numeric","sql_type":"numeric"},{"name":"costo_estimado","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_insumos_movimientos","columns":[{"name":"movimiento_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"producto","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"tipo_movimiento","type":"text","sql_type":"text"},{"name":"cantidad","type":"numeric","sql_type":"numeric(12,2)"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"saldo_anterior","type":"numeric","sql_type":"numeric(12,2)"},{"name":"saldo_nuevo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"valor_movimiento","type":"numeric","sql_type":"numeric(12,2)"},{"name":"aplicacion_id","type":"uuid","sql_type":"uuid"},{"name":"aplicacion","type":"text","sql_type":"text"},{"name":"factura","type":"text","sql_type":"text"},{"name":"provisional","type":"boolean","sql_type":"boolean"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"}]},{"name":"v_esco_inventario","columns":[{"name":"producto_id","type":"uuid","sql_type":"uuid"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"unidad","type":"text","sql_type":"text"},{"name":"cantidad_actual","type":"numeric","sql_type":"numeric(12,2)"},{"name":"stock_minimo","type":"numeric","sql_type":"numeric(12,2)"},{"name":"precio_unitario","type":"numeric","sql_type":"numeric(12,2)"},{"name":"estado","type":"text","sql_type":"text"},{"name":"activo","type":"boolean","sql_type":"boolean"},{"name":"ingredientes_activos","type":"text","sql_type":"text"},{"name":"registro_ica","type":"text","sql_type":"text"},{"name":"blanco_biologico","type":"text","sql_type":"text"},{"name":"periodo_carencia_dias","type":"integer","sql_type":"integer"},{"name":"periodo_reingreso_horas","type":"integer","sql_type":"integer"},{"name":"nutrientes","type":"text","sql_type":"text"},{"name":"presentacion_kg_l","type":"numeric","sql_type":"numeric(10,2)"},{"name":"precio_por_presentacion","type":"numeric","sql_type":"numeric(12,2)"},{"name":"permitido_gerencia","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_jornales","columns":[{"name":"registro_id","type":"uuid","sql_type":"uuid"},{"name":"fecha","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"tarea","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"tipo_persona","type":"text","sql_type":"text"},{"name":"persona","type":"text","sql_type":"text"},{"name":"jornales","type":"numeric","sql_type":"numeric"},{"name":"costo","type":"numeric","sql_type":"numeric"},{"name":"categoria_tarea","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]},{"name":"v_esco_lotes","columns":[{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"activo","type":"boolean","sql_type":"boolean"},{"name":"area_hectareas","type":"numeric","sql_type":"numeric(10,2)"},{"name":"total_arboles","type":"integer","sql_type":"integer"},{"name":"arboles_grandes","type":"integer","sql_type":"integer"},{"name":"arboles_medianos","type":"integer","sql_type":"integer"},{"name":"arboles_pequenos","type":"integer","sql_type":"integer"},{"name":"arboles_clonales","type":"integer","sql_type":"integer"},{"name":"arboles_por_ha","type":"numeric","sql_type":"numeric"},{"name":"fecha_siembra","type":"date","sql_type":"date"},{"name":"fecha_erradicacion","type":"date","sql_type":"date"},{"name":"n_sublotes","type":"integer","sql_type":"integer"},{"name":"sublotes","type":"text","sql_type":"text"}]},{"name":"v_esco_monitoreo","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"sublote_id","type":"uuid","sql_type":"uuid"},{"name":"sublote","type":"text","sql_type":"text"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"fecha_primera","type":"date","sql_type":"date"},{"name":"fecha_ultima","type":"date","sql_type":"date"},{"name":"arboles_afectados","type":"bigint","sql_type":"bigint"},{"name":"arboles_monitoreados","type":"bigint","sql_type":"bigint"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_observaciones","type":"bigint","sql_type":"bigint"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"es_ultima_ronda_lote","type":"boolean","sql_type":"boolean"},{"name":"individuos_encontrados","type":"bigint","sql_type":"bigint"},{"name":"gravedad_max","type":"text","sql_type":"text"},{"name":"monitores","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"}]},{"name":"v_esco_monitoreo_ronda_plaga","columns":[{"name":"ronda_id","type":"uuid","sql_type":"uuid"},{"name":"ronda","type":"text","sql_type":"text"},{"name":"ronda_inicio","type":"date","sql_type":"date"},{"name":"ronda_fin","type":"date","sql_type":"date"},{"name":"ronda_orden","type":"integer","sql_type":"integer"},{"name":"es_ultima_ronda","type":"boolean","sql_type":"boolean"},{"name":"plaga_enfermedad_id","type":"uuid","sql_type":"uuid"},{"name":"plaga","type":"text","sql_type":"text"},{"name":"tipo_plaga","type":"text","sql_type":"text"},{"name":"arboles_afectados","type":"numeric","sql_type":"numeric"},{"name":"arboles_monitoreados","type":"numeric","sql_type":"numeric"},{"name":"incidencia_pct","type":"numeric","sql_type":"numeric"},{"name":"n_lotes","type":"bigint","sql_type":"bigint"},{"name":"n_observaciones","type":"numeric","sql_type":"numeric"}]},{"name":"v_esco_presupuesto","columns":[{"name":"presupuesto_id","type":"uuid","sql_type":"uuid"},{"name":"anio","type":"integer","sql_type":"integer"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"monto_anual","type":"numeric","sql_type":"numeric(15,2)"}]},{"name":"v_esco_presupuesto_ejecucion","columns":[{"name":"anio","type":"integer","sql_type":"integer"},{"name":"negocio","type":"text","sql_type":"text"},{"name":"categoria","type":"text","sql_type":"text"},{"name":"concepto","type":"text","sql_type":"text"},{"name":"monto_anual","type":"numeric","sql_type":"numeric"},{"name":"ejecutado","type":"numeric","sql_type":"numeric"},{"name":"disponible","type":"numeric","sql_type":"numeric"},{"name":"ejecucion_pct","type":"numeric","sql_type":"numeric"},{"name":"ejecutado_t1","type":"numeric","sql_type":"numeric"},{"name":"ejecutado_t2","type":"numeric","sql_type":"numeric"},{"name":"ejecutado_t3","type":"numeric","sql_type":"numeric"},{"name":"ejecutado_t4","type":"numeric","sql_type":"numeric"},{"name":"tiene_presupuesto","type":"boolean","sql_type":"boolean"}]},{"name":"v_esco_produccion","columns":[{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"ano","type":"integer","sql_type":"integer"},{"name":"cosecha_tipo","type":"text","sql_type":"text"},{"name":"kg_totales","type":"numeric","sql_type":"numeric"},{"name":"arboles_registrados","type":"bigint","sql_type":"bigint"},{"name":"kg_por_arbol","type":"numeric","sql_type":"numeric"},{"name":"nivel","type":"text","sql_type":"text"},{"name":"area_hectareas","type":"numeric","sql_type":"numeric(10,2)"}]},{"name":"v_esco_produccion_sublotes","columns":[{"name":"lote_id","type":"uuid","sql_type":"uuid"},{"name":"lote","type":"text","sql_type":"text"},{"name":"sublote_id","type":"uuid","sql_type":"uuid"},{"name":"sublote","type":"text","sql_type":"text"},{"name":"ano","type":"integer","sql_type":"integer"},{"name":"cosecha_tipo","type":"text","sql_type":"text"},{"name":"kg_totales","type":"numeric","sql_type":"numeric(12,2)"},{"name":"arboles_registrados","type":"integer","sql_type":"integer"},{"name":"kg_por_arbol","type":"numeric","sql_type":"numeric"},{"name":"observaciones","type":"text","sql_type":"text"}]},{"name":"v_esco_tareas","columns":[{"name":"tarea_id","type":"uuid","sql_type":"uuid"},{"name":"codigo_tarea","type":"text","sql_type":"text"},{"name":"nombre","type":"text","sql_type":"text"},{"name":"tipo_tarea","type":"text","sql_type":"text"},{"name":"estado","type":"text","sql_type":"text"},{"name":"prioridad","type":"text","sql_type":"text"},{"name":"fecha_estimada_inicio","type":"date","sql_type":"date"},{"name":"fecha_estimada_fin","type":"date","sql_type":"date"},{"name":"fecha_inicio_real","type":"date","sql_type":"date"},{"name":"fecha_fin_real","type":"date","sql_type":"date"},{"name":"jornales_estimados","type":"numeric","sql_type":"numeric"},{"name":"lotes","type":"text","sql_type":"text"},{"name":"jornales_registrados","type":"numeric","sql_type":"numeric"},{"name":"categoria_tarea","type":"text","sql_type":"text"},{"name":"descripcion","type":"text","sql_type":"text"},{"name":"observaciones","type":"text","sql_type":"text"},{"name":"responsable","type":"text","sql_type":"text"},{"name":"registrado_por","type":"text","sql_type":"text"},{"name":"registrado_en","type":"date","sql_type":"date"}]}]}'::jsonb;
-- CATALOGO_GENERADO_FIN
$catalogo$;

DO $post$
DECLARE v_mal text; v_falta int;
BEGIN
  SELECT string_agg(a.vista || ' ' || a.n || '→' || d.n, ', ') INTO v_mal
    FROM t221_antes a JOIN pg_temp.huella_221() d USING (vista)
   WHERE (a.n, a.suma) IS DISTINCT FROM (d.n, d.suma);
  IF v_mal IS NOT NULL THEN RAISE EXCEPTION '221: cambió el conteo o la suma de: %', v_mal; END IF;
  SELECT string_agg(c.relname, ', ') INTO v_mal
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname LIKE 'v\_esco\_%'
     AND (NOT (coalesce(c.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true'])
          OR has_table_privilege('anon', c.oid, 'SELECT')
          OR NOT has_table_privilege('authenticated', c.oid, 'SELECT'));
  IF v_mal IS NOT NULL THEN RAISE EXCEPTION '221: security_invoker o ACL incorrectos en: %', v_mal; END IF;
  SELECT count(*) INTO v_falta
    FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views') v,
         jsonb_array_elements(v->'columns') c
   WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns ic
                      WHERE ic.table_schema = 'public' AND ic.table_name = v->>'name' AND ic.column_name = c->>'name');
  IF v_falta <> 0 THEN RAISE EXCEPTION '221: % columnas del catálogo no existen en su vista', v_falta; END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views')) <> 37 THEN
    RAISE EXCEPTION '221: el catálogo no tiene las 37 vistas';
  END IF;
  IF NOT has_function_privilege('authenticated', 'esco_sql_privado.catalogo()', 'EXECUTE')
     OR has_function_privilege('anon', 'esco_sql_privado.catalogo()', 'EXECUTE') THEN
    RAISE EXCEPTION '221: el ACL de catalogo() cambió';
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción, con aprobación): reaplicar catalogo() con el cuerpo de la 216 y DROP VIEW de las
-- 13 vistas nuevas. Las columnas agregadas no estorban (el catálogo de la 216 no las ofrece) y se pueden dejar;
-- para quitarlas hay que hacer DROP VIEW y recrear cada vista con su cuerpo anterior (192, 193, 195, 203, 212,
-- 216), con REVOKE de PUBLIC y anon y GRANT SELECT a authenticated y service_role.
