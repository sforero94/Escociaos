-- 205: bloquear_borrado_aplicaciones_cerradas — ESCRITA, SIN APLICAR.
-- Aplicar solo con el sí explícito de Santiago. Ensayar antes con po_sonda.
--
-- ESCO-188, decisión de Santiago (2026-11-26): "No quiero que se puedan editar
-- aplicaciones cerradas porque abre una puerta complicada. Editar aplicaciones
-- cerradas solo lo puedo hacer yo con ediciones al back end."
-- La 201 bloqueó la edición y dejó el borrado como decisión aparte. Santiago
-- aprobó el 2026-11-30 bloquear también el borrado.
--
-- Hecho: borrar una aplicación cerrada borra su historia. Siete tablas cuelgan
-- de aplicaciones con ON DELETE CASCADE, entre ellas aplicaciones_cierre y
-- movimientos_diarios (el registro GlobalGAP de lo que se aplicó). Y el botón
-- Eliminar (AplicacionesList.handleEliminar) borra ANTES, uno por uno y sin
-- transacción, las salidas de inventario de la aplicación
-- (movimientos_inventario.aplicacion_id), los lotes, los productos, las
-- mezclas, los cálculos y las compras. Por eso no basta un trigger en la raíz:
-- cuando la raíz rechace, las salidas de inventario ya se habrían perdido.
--
-- Qué hace:
--   1. Función de trigger fn_bloquear_borrado_aplicacion_cerrada(),
--      SECURITY INVOKER, search_path pineado, EXECUTE revocado (el trigger
--      dispara igual, precedente 082 b).
--   2. BEFORE DELETE en aplicaciones: rechaza si OLD.estado = 'Cerrada'.
--   3. BEFORE DELETE en las 6 tablas del plan (aplicaciones_mezclas,
--      aplicaciones_productos vía mezcla, aplicaciones_productos_alternativos
--      vía línea → mezcla, aplicaciones_calculos, aplicaciones_lotes,
--      aplicaciones_compras) y en movimientos_inventario (por aplicacion_id):
--      rechaza si la aplicación dueña está 'Cerrada'.
--   4. Igual que la 201, solo bloquea a las sesiones del navegador
--      (current_user 'authenticated' o 'anon'). postgres (migraciones) y
--      service_role pasan: es la vía "ediciones al back end". Un CASCADE corre
--      como el dueño de la tabla hija, así que tampoco lo bloquea; la puerta del
--      navegador queda cerrada en la raíz y en cada tabla que el botón toca.
--
-- Qué NO hace, a propósito:
--   - No bloquea el borrado de 'Calculada' ni de 'En ejecución'.
--   - No toca movimientos_diarios*: la pantalla de movimientos diarios ya sale
--     cuando la aplicación se cierra, y la raíz bloqueada impide el CASCADE.
--   - movimientos_inventario sin aplicacion_id (compras, ajustes, rondas) no se
--     afecta: la búsqueda da vacío y el trigger deja pasar.
--   - No cambia RLS, grants de tabla ni ninguna fila. Filas de dominio: cero.
--
-- Límite conocido (igual que la 201): la búsqueda de la aplicación dueña corre
-- con la RLS del llamante. Si un rol no puede leer aplicaciones, la búsqueda da
-- vacío y el trigger deja pasar; ese rol ya no puede borrar en estas tablas
-- por la RLS de la 110/133.

SET LOCAL lock_timeout = '2s';

-- ---------------------------------------------------------------------------
-- 0. Precondiciones
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_tabla text;
BEGIN
  IF to_regprocedure('public.fn_bloquear_edicion_aplicacion_cerrada()') IS NULL THEN
    RAISE EXCEPTION '205: falta la 201 (fn_bloquear_edicion_aplicacion_cerrada)';
  END IF;

  IF to_regprocedure('public.fn_bloquear_borrado_aplicacion_cerrada()') IS NOT NULL THEN
    RAISE EXCEPTION '205: la función ya existe; no reejecutar';
  END IF;

  FOREACH v_tabla IN ARRAY ARRAY[
    'aplicaciones', 'aplicaciones_mezclas', 'aplicaciones_productos',
    'aplicaciones_productos_alternativos', 'aplicaciones_calculos',
    'aplicaciones_lotes', 'aplicaciones_compras', 'movimientos_inventario'
  ] LOOP
    IF to_regclass('public.' || v_tabla) IS NULL THEN
      RAISE EXCEPTION '205: falta la tabla %', v_tabla;
    END IF;
    IF EXISTS (
      SELECT 1 FROM pg_trigger
      WHERE tgrelid = ('public.' || v_tabla)::regclass
        AND tgname = 'trg_bloquear_borrado_aplicacion_cerrada'
    ) THEN
      RAISE EXCEPTION '205: el trigger ya existe en %', v_tabla;
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public'
        AND ((table_name IN ('aplicaciones_mezclas', 'aplicaciones_calculos',
                             'aplicaciones_lotes', 'aplicaciones_compras',
                             'movimientos_inventario')
              AND column_name = 'aplicacion_id')
          OR (table_name = 'aplicaciones_productos' AND column_name = 'mezcla_id')
          OR (table_name = 'aplicaciones_productos_alternativos'
              AND column_name = 'aplicacion_producto_id')
          OR (table_name = 'aplicaciones' AND column_name = 'estado'))) <> 8 THEN
    RAISE EXCEPTION '205: faltan columnas que la función necesita';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Función
-- ---------------------------------------------------------------------------
CREATE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_id uuid;
BEGIN
  -- Solo las sesiones del navegador. postgres y service_role pasan.
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME = 'aplicaciones' THEN
    IF OLD.estado = 'Cerrada' THEN
      RAISE EXCEPTION 'Esta aplicación está cerrada y no se puede borrar. Si hay un error, pídele a Santiago que lo corrija.'
        USING ERRCODE = '42501';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_TABLE_NAME IN ('aplicaciones_mezclas', 'aplicaciones_calculos',
                       'aplicaciones_lotes', 'aplicaciones_compras',
                       'movimientos_inventario') THEN
    v_id := OLD.aplicacion_id;
  ELSIF TG_TABLE_NAME = 'aplicaciones_productos' THEN
    SELECT m.aplicacion_id INTO v_id
    FROM public.aplicaciones_mezclas m
    WHERE m.id = OLD.mezcla_id;
  ELSIF TG_TABLE_NAME = 'aplicaciones_productos_alternativos' THEN
    SELECT m.aplicacion_id INTO v_id
    FROM public.aplicaciones_productos p
    JOIN public.aplicaciones_mezclas m ON m.id = p.mezcla_id
    WHERE p.id = OLD.aplicacion_producto_id;
  ELSE
    RAISE EXCEPTION '205: tabla no prevista %', TG_TABLE_NAME;
  END IF;

  IF v_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.aplicaciones a
    WHERE a.id = v_id AND a.estado = 'Cerrada'
  ) THEN
    RAISE EXCEPTION 'Esta aplicación está cerrada y no se puede borrar. Si hay un error, pídele a Santiago que lo corrija.'
      USING ERRCODE = '42501';
  END IF;

  RETURN OLD;
END;
$$;

COMMENT ON FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada() IS
  'ESCO-188 (migración 205): rechaza que una sesión del navegador borre una aplicación Cerrada, su plan o sus salidas de inventario. postgres y service_role pasan.';

REVOKE EXECUTE ON FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. Triggers
-- ---------------------------------------------------------------------------
CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones_mezclas
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones_productos
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones_productos_alternativos
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones_calculos
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones_lotes
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.aplicaciones_compras
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

CREATE TRIGGER trg_bloquear_borrado_aplicacion_cerrada
  BEFORE DELETE ON public.movimientos_inventario
  FOR EACH ROW EXECUTE FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

-- ---------------------------------------------------------------------------
-- 3. Postcondiciones
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM pg_trigger
      WHERE tgname = 'trg_bloquear_borrado_aplicacion_cerrada'
        AND tgenabled = 'O') <> 8 THEN
    RAISE EXCEPTION '205: no quedaron los 8 triggers activos';
  END IF;

  IF (SELECT prosecdef FROM pg_proc
      WHERE oid = 'public.fn_bloquear_borrado_aplicacion_cerrada()'::regprocedure) THEN
    RAISE EXCEPTION '205: la función quedó SECURITY DEFINER';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = 'public.fn_bloquear_borrado_aplicacion_cerrada()'::regprocedure
      AND 'search_path=public, pg_temp' = ANY (proconfig)
  ) THEN
    RAISE EXCEPTION '205: search_path no quedó pineado';
  END IF;

  IF has_function_privilege('anon', 'public.fn_bloquear_borrado_aplicacion_cerrada()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.fn_bloquear_borrado_aplicacion_cerrada()', 'EXECUTE') THEN
    RAISE EXCEPTION '205: EXECUTE no quedó revocado';
  END IF;

  -- Los 7 triggers de la 201 siguen en su lugar.
  IF (SELECT count(*) FROM pg_trigger
      WHERE tgname = 'trg_bloquear_edicion_aplicacion_cerrada'
        AND tgenabled = 'O') <> 7 THEN
    RAISE EXCEPTION '205: los triggers de la 201 cambiaron';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Ensayo con po_sonda (todo se deshace):
--   preparación: el cuerpo de este archivo; luego
--     SELECT set_config('request.jwt.claims', '{"sub":"<uuid Administrador>","role":"authenticated"}', true);
--     SET LOCAL ROLE authenticated;
--   consulta: DELETE FROM movimientos_inventario
--             WHERE aplicacion_id = '<una aplicación Cerrada>' RETURNING id;   -- 42501
--   y el DELETE de aplicaciones sobre una 'Calculada' debe pasar.
--
-- ROLLBACK (ejecutable):
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_mezclas;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_productos;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_productos_alternativos;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_calculos;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_lotes;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_compras;
--   DROP TRIGGER IF EXISTS trg_bloquear_borrado_aplicacion_cerrada ON public.movimientos_inventario;
--   DROP FUNCTION IF EXISTS public.fn_bloquear_borrado_aplicacion_cerrada();
