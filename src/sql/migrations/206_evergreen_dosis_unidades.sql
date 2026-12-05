-- 206: evergreen_dosis_unidades — ESCRITA, SIN APLICAR.
-- Clase datos. Aplicar solo con el sí explícito de Santiago. Ensayar antes con po_sonda.
--
-- ESCO-188, punto 3 que Santiago aprobó el 2026-11-30 ("apruebo"): corregir con una
-- migración aparte las tres filas del plan que dicen 800 «gramos».
--
-- Hecho: Evergreen pro se inventaría en Unidades. Hasta el PR #491 la calculadora le
-- ponía unidad de dosis «gramos» y dividía la cantidad entre 1000, así que para
-- llegar a ~32 unidades hubo que escribir 800 «gramos» por caneca. Tres líneas de
-- aplicaciones_productos quedaron así, en dos aplicaciones ya Cerradas:
--   140bff2e…  Fumigación floracion          (3c3c353f)  31,83 und
--   1672994e…  Fumigación flor y monalonion  (25bc31ec)  16,12 und
--   ffccdfd5…  Fumigación flor y monalonion  (25bc31ec)  14,07 und
-- La cantidad total es correcta. Lo que miente es la dosis: dice 800 g por caneca
-- de un producto que no se pesa.
--
-- Qué hace: en esas tres filas, unidad_dosis 'gramos' → 'unidades' y
-- dosis_por_caneca 800 → 0,8. Con la regla de unidadDosis.ts (unidades no se
-- dividen entre 1000) la cantidad que se deriva es la misma: canecas × 0,8.
-- cantidad_total_necesaria NO se toca.
--
-- Qué NO toca: la ejecución real (movimientos_diarios_productos, ya corregida por
-- la 198), el inventario, los costos de la aplicación ni ninguna otra fila.
--
-- La 201 bloquea el UPDATE de una aplicación Cerrada solo a sesiones del navegador.
-- Esta migración corre como postgres: es la vía "ediciones al back end" que pidió
-- Santiago.
--
-- aplicaciones_productos no está en globalgap_correcciones (113) para una
-- migración (auth.uid() es NULL), así que el respaldo es el único registro.
-- Filas afectadas: 3.

SET LOCAL lock_timeout = '2s';

-- ---------------------------------------------------------------------------
-- 0. Precondiciones: las tres filas existen, intactas, y su aplicación está Cerrada
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_n int;
BEGIN
  IF to_regclass('respaldos.backup_206_evergreen_dosis') IS NOT NULL THEN
    RAISE EXCEPTION '206: el respaldo ya existe; no reejecutar';
  END IF;

  SELECT count(*) INTO v_n
  FROM public.aplicaciones_productos ap
  WHERE (ap.id, md5(to_jsonb(ap)::text)) IN (
    ('140bff2e-1845-4316-9f7f-5cee876bab7f'::uuid, '9ac9fb16e84dca64d00cfc0e2f144812'),
    ('1672994e-4405-44e0-b727-49ba87b3c143'::uuid, '302abaa262b7ada43ce3c0be950312c3'),
    ('ffccdfd5-954b-41e4-943f-9e5e3cf43b2e'::uuid, 'b11837c3dd381c654080c7867df00cac')
  );
  IF v_n <> 3 THEN
    RAISE EXCEPTION '206: esperaba 3 filas intactas (md5), hay %', v_n;
  END IF;

  SELECT count(*) INTO v_n
  FROM (VALUES
    ('140bff2e-1845-4316-9f7f-5cee876bab7f'::uuid, '3c3c353f-a0d4-4102-ad08-f7bd98af18e3'::uuid),
    ('1672994e-4405-44e0-b727-49ba87b3c143'::uuid, '25bc31ec-e835-44d7-a726-bcaea3d38d94'::uuid),
    ('ffccdfd5-954b-41e4-943f-9e5e3cf43b2e'::uuid, '25bc31ec-e835-44d7-a726-bcaea3d38d94'::uuid)
  ) AS v(linea_id, aplicacion_id)
  JOIN public.aplicaciones_productos ap ON ap.id = v.linea_id
  JOIN public.productos p ON p.id = ap.producto_id
  JOIN public.aplicaciones_mezclas m ON m.id = ap.mezcla_id
  JOIN public.aplicaciones a ON a.id = m.aplicacion_id
  WHERE a.id = v.aplicacion_id
    AND a.estado = 'Cerrada'
    AND p.nombre = 'Evergreen pro'
    AND p.unidad_medida = 'Unidades'
    AND ap.unidad_dosis = 'gramos'
    AND ap.dosis_por_caneca = 800;
  IF v_n <> 3 THEN
    RAISE EXCEPTION '206: esperaba 3 filas Evergreen pro, 800 gramos, aplicación Cerrada; hay %', v_n;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Respaldo (patrón 081: esquema respaldos, RLS sin políticas, sin grants)
-- ---------------------------------------------------------------------------
CREATE TABLE respaldos.backup_206_evergreen_dosis AS
SELECT ap.*
FROM public.aplicaciones_productos ap
WHERE ap.id IN ('140bff2e-1845-4316-9f7f-5cee876bab7f',
                '1672994e-4405-44e0-b727-49ba87b3c143',
                'ffccdfd5-954b-41e4-943f-9e5e3cf43b2e');

ALTER TABLE respaldos.backup_206_evergreen_dosis ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_206_evergreen_dosis FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Corrección
-- ---------------------------------------------------------------------------
UPDATE public.aplicaciones_productos
SET unidad_dosis = 'unidades',
    dosis_por_caneca = 0.8
WHERE id IN ('140bff2e-1845-4316-9f7f-5cee876bab7f',
             '1672994e-4405-44e0-b727-49ba87b3c143',
             'ffccdfd5-954b-41e4-943f-9e5e3cf43b2e')
  AND unidad_dosis = 'gramos'
  AND dosis_por_caneca = 800;

-- ---------------------------------------------------------------------------
-- 3. Postcondiciones
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_n int;
BEGIN
  SELECT count(*) INTO v_n FROM respaldos.backup_206_evergreen_dosis;
  IF v_n <> 3 THEN
    RAISE EXCEPTION '206: el respaldo tiene % filas, esperaba 3', v_n;
  END IF;

  -- Las tres filas quedan en 0,8 unidades y con la misma cantidad total.
  SELECT count(*) INTO v_n
  FROM public.aplicaciones_productos ap
  JOIN respaldos.backup_206_evergreen_dosis b ON b.id = ap.id
  WHERE ap.unidad_dosis = 'unidades'
    AND ap.dosis_por_caneca = 0.8
    AND ap.cantidad_total_necesaria IS NOT DISTINCT FROM b.cantidad_total_necesaria;
  IF v_n <> 3 THEN
    RAISE EXCEPTION '206: esperaba 3 filas corregidas con la misma cantidad, hay %', v_n;
  END IF;

  -- Fuera de unidad_dosis y dosis_por_caneca, nada más cambió en esas filas.
  SELECT count(*) INTO v_n
  FROM public.aplicaciones_productos ap
  JOIN respaldos.backup_206_evergreen_dosis b ON b.id = ap.id
  WHERE (to_jsonb(ap) - 'unidad_dosis' - 'dosis_por_caneca')
      = (to_jsonb(b) - 'unidad_dosis' - 'dosis_por_caneca');
  IF v_n <> 3 THEN
    RAISE EXCEPTION '206: otra columna cambió en % de 3 filas', 3 - v_n;
  END IF;

  IF has_table_privilege('anon', 'respaldos.backup_206_evergreen_dosis', 'SELECT')
     OR has_table_privilege('authenticated', 'respaldos.backup_206_evergreen_dosis', 'SELECT') THEN
    RAISE EXCEPTION '206: el respaldo quedó legible desde el navegador';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- ROLLBACK (no se ejecuta; copiar a mano si hace falta)
-- ---------------------------------------------------------------------------
-- UPDATE public.aplicaciones_productos ap
-- SET unidad_dosis = b.unidad_dosis,
--     dosis_por_caneca = b.dosis_por_caneca
-- FROM respaldos.backup_206_evergreen_dosis b
-- WHERE b.id = ap.id;
-- DROP TABLE respaldos.backup_206_evergreen_dosis;
