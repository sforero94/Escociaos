-- 222: aplicaciones — borrar una aplicación devuelve al inventario lo que descontó. Clase: ddl.
-- BORRADOR, SIN APLICAR (ESCO-208). Santiago aprobó construirla el 2026-12-24. Se aplica solo si
-- responde «ESCO-208 aplicar» en la sesión del sábado, con él presente. Ninguna rutina la aplica.
--
-- Por qué: al cerrar una aplicación, fn_cerrar_aplicacion resta de productos.cantidad_actual y deja
-- un movimiento «Salida por Aplicación». La pantalla borra ese movimiento junto con la aplicación,
-- pero no devuelve la cantidad. Borrar y volver a crear la misma aplicación descuenta dos veces.
--
-- Qué hace:
--   1. Agrega 'eliminar_aplicacion' a las operaciones que admite inventario_operaciones (185).
--   2. Crea fn_eliminar_aplicacion(p_solicitud_id, p_aplicacion_id): en UNA transacción devuelve
--      cada salida y borra lo mismo que borra hoy AplicacionesList.handleEliminar.
-- No cambia ninguna fila. No bloquea el borrado (210) ni permite editar una Cerrada (201).
--
-- Regla del ajuste: si el producto tiene un «Ajuste» registrado DESPUÉS de la salida, el saldo ya
-- salió de un conteo físico. Esa salida no se devuelve; el producto vuelve en `revisar_a_mano`.
--
-- Los movimientos borrados no quedan en ninguna tabla de correcciones. El detalle de lo devuelto
-- queda en inventario_operaciones.resultado.
--
-- Pre-estado (lectura):
--   select pg_get_constraintdef(oid) from pg_constraint
--    where conname = 'inventario_operaciones_operacion_check';
--   → CHECK (operacion = ANY (ARRAY['movimiento','compra','eliminar_compra']))
--   select to_regprocedure('public.fn_eliminar_aplicacion(uuid,uuid)');  → NULL
-- Post-estado: el CHECK admite también 'eliminar_aplicacion'; la función existe, es INVOKER,
--   authenticated la ejecuta y anon no.
-- Orden: esta migración ANTES de fusionar la pantalla que la usa (ESCO-210). Sola no cambia nada
--   para nadie: ninguna pantalla la llama todavía. Sin deploy de edge functions.
-- Rollback (primero la pantalla vuelve al borrado directo):
--   DROP FUNCTION public.fn_eliminar_aplicacion(uuid, uuid);
--   El CHECK ampliado se puede dejar. Para volver al anterior no debe haber recibos
--   'eliminar_aplicacion':
--   ALTER TABLE public.inventario_operaciones
--     DROP CONSTRAINT inventario_operaciones_operacion_check,
--     ADD CONSTRAINT inventario_operaciones_operacion_check
--       CHECK (operacion IN ('movimiento', 'compra', 'eliminar_compra'));

BEGIN;

DO $pre$
BEGIN
  IF to_regprocedure('public.fn_eliminar_aplicacion(uuid,uuid)') IS NOT NULL THEN
    RAISE EXCEPTION '222: la función ya existe; la migración ya corrió';
  END IF;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint
       WHERE conrelid = 'public.inventario_operaciones'::regclass
         AND conname = 'inventario_operaciones_operacion_check')
     IS DISTINCT FROM
     'CHECK ((operacion = ANY (ARRAY[''movimiento''::text, ''compra''::text, ''eliminar_compra''::text])))' THEN
    RAISE EXCEPTION '222: el CHECK de inventario_operaciones no es el de la 185; revisar antes de aplicar';
  END IF;
  -- Las salidas guardan la cantidad en positivo. Si eso cambia, la devolución iría al revés.
  IF EXISTS (SELECT 1 FROM public.movimientos_inventario
              WHERE tipo_movimiento = 'Salida por Aplicación' AND cantidad < 0) THEN
    RAISE EXCEPTION '222: hay salidas por aplicación con cantidad negativa';
  END IF;
END
$pre$;

ALTER TABLE public.inventario_operaciones
  DROP CONSTRAINT inventario_operaciones_operacion_check,
  ADD CONSTRAINT inventario_operaciones_operacion_check
    CHECK (operacion IN ('movimiento', 'compra', 'eliminar_compra', 'eliminar_aplicacion'));

CREATE FUNCTION public.fn_eliminar_aplicacion(p_solicitud_id uuid, p_aplicacion_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_usuario   uuid := auth.uid();
  v_datos     jsonb := jsonb_build_object('aplicacion_id', p_aplicacion_id);
  v_recibo    public.inventario_operaciones%ROWTYPE;
  v_salida    record;
  v_nuevo     numeric;
  v_devueltos jsonb := '[]'::jsonb;
  v_revisar   jsonb := '[]'::jsonb;
  v_resultado jsonb;
BEGIN
  IF v_usuario IS NULL OR
     COALESCE(public.get_user_role()::text, '') NOT IN ('Gerencia', 'Administrador') THEN
    RAISE EXCEPTION 'Solo Gerencia o Administrador pueden eliminar aplicaciones.' USING ERRCODE = '42501';
  END IF;
  IF p_solicitud_id IS NULL OR p_aplicacion_id IS NULL THEN
    RAISE EXCEPTION 'Solicitud de eliminación inválida.' USING ERRCODE = '22023';
  END IF;

  -- Recibo de la 185: un reintento con la misma solicitud devuelve el primer resultado.
  INSERT INTO public.inventario_operaciones (solicitud_id, usuario_id, operacion, datos)
  VALUES (p_solicitud_id, v_usuario, 'eliminar_aplicacion', v_datos)
  ON CONFLICT (solicitud_id) DO NOTHING;
  SELECT * INTO v_recibo FROM public.inventario_operaciones
   WHERE solicitud_id = p_solicitud_id FOR UPDATE;
  IF NOT FOUND OR v_recibo.usuario_id <> v_usuario THEN
    RAISE EXCEPTION 'Solicitud de eliminación no disponible.' USING ERRCODE = '42501';
  END IF;
  IF v_recibo.operacion <> 'eliminar_aplicacion' OR v_recibo.datos IS DISTINCT FROM v_datos THEN
    RAISE EXCEPTION 'No se puede reutilizar una solicitud para otros datos.' USING ERRCODE = '22023';
  END IF;
  IF v_recibo.resultado IS NOT NULL THEN
    RETURN v_recibo.resultado;
  END IF;

  -- Mismo orden de bloqueo que fn_cerrar_aplicacion: primero la aplicación, luego los productos.
  PERFORM 1 FROM public.aplicaciones WHERE id = p_aplicacion_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'La aplicación ya no existe. Recarga la lista.' USING ERRCODE = 'P0002';
  END IF;

  IF EXISTS (SELECT 1 FROM public.movimientos_inventario
              WHERE aplicacion_id = p_aplicacion_id
                AND tipo_movimiento <> 'Salida por Aplicación') THEN
    RAISE EXCEPTION 'La aplicación tiene movimientos de inventario que no son salidas. No se eliminó nada.';
  END IF;

  PERFORM 1 FROM public.productos
   WHERE id IN (SELECT producto_id FROM public.movimientos_inventario
                 WHERE aplicacion_id = p_aplicacion_id)
   ORDER BY id FOR UPDATE;

  FOR v_salida IN
    SELECT m.id, m.producto_id, m.cantidad, p.nombre, p.unidad_medida,
           EXISTS (SELECT 1 FROM public.movimientos_inventario j
                    WHERE j.producto_id = m.producto_id
                      AND j.tipo_movimiento = 'Ajuste'
                      AND j.created_at > m.created_at) AS ajustado_despues
      FROM public.movimientos_inventario m
      JOIN public.productos p ON p.id = m.producto_id
     WHERE m.aplicacion_id = p_aplicacion_id
     ORDER BY m.producto_id, m.created_at, m.id
  LOOP
    IF v_salida.ajustado_despues THEN
      v_revisar := v_revisar || jsonb_build_object(
        'producto_id', v_salida.producto_id, 'nombre', v_salida.nombre,
        'cantidad', v_salida.cantidad, 'unidad', v_salida.unidad_medida);
      CONTINUE;
    END IF;

    UPDATE public.productos
       SET cantidad_actual = COALESCE(cantidad_actual, 0) + v_salida.cantidad,
           activo = CASE WHEN COALESCE(cantidad_actual, 0) + v_salida.cantidad > 0
                         THEN true ELSE activo END
     WHERE id = v_salida.producto_id
    RETURNING cantidad_actual INTO v_nuevo;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'No se pudo devolver el inventario de «%».', v_salida.nombre USING ERRCODE = '42501';
    END IF;
    v_devueltos := v_devueltos || jsonb_build_object(
      'producto_id', v_salida.producto_id, 'nombre', v_salida.nombre,
      'cantidad', v_salida.cantidad, 'unidad', v_salida.unidad_medida, 'saldo_nuevo', v_nuevo);
  END LOOP;

  -- El mismo borrado, en el mismo orden, que hace hoy la pantalla.
  DELETE FROM public.movimientos_inventario WHERE aplicacion_id = p_aplicacion_id;
  DELETE FROM public.aplicaciones_lotes WHERE aplicacion_id = p_aplicacion_id;
  DELETE FROM public.aplicaciones_productos
   WHERE mezcla_id IN (SELECT id FROM public.aplicaciones_mezclas WHERE aplicacion_id = p_aplicacion_id);
  DELETE FROM public.aplicaciones_mezclas WHERE aplicacion_id = p_aplicacion_id;
  DELETE FROM public.aplicaciones_calculos WHERE aplicacion_id = p_aplicacion_id;
  DELETE FROM public.aplicaciones_compras WHERE aplicacion_id = p_aplicacion_id;
  DELETE FROM public.aplicaciones WHERE id = p_aplicacion_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se pudo eliminar la aplicación.' USING ERRCODE = '42501';
  END IF;

  v_resultado := jsonb_build_object(
    'aplicacion_id', p_aplicacion_id, 'devueltos', v_devueltos, 'revisar_a_mano', v_revisar);
  UPDATE public.inventario_operaciones SET resultado = v_resultado WHERE solicitud_id = p_solicitud_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se pudo confirmar la solicitud.' USING ERRCODE = '42501';
  END IF;
  RETURN v_resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.fn_eliminar_aplicacion(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_eliminar_aplicacion(uuid, uuid) TO authenticated;

DO $post$
DECLARE
  v_rpc oid := 'public.fn_eliminar_aplicacion(uuid,uuid)'::regprocedure;
BEGIN
  IF (SELECT prosecdef FROM pg_proc WHERE oid = v_rpc) OR
     has_function_privilege('anon', v_rpc, 'EXECUTE') OR
     NOT has_function_privilege('authenticated', v_rpc, 'EXECUTE') THEN
    RAISE EXCEPTION '222: permisos de la función distintos de los esperados';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.inventario_operaciones'::regclass
                    AND conname = 'inventario_operaciones_operacion_check'
                    AND pg_get_constraintdef(oid) LIKE '%eliminar_aplicacion%') THEN
    RAISE EXCEPTION '222: el CHECK no admite eliminar_aplicacion';
  END IF;
END
$post$;

COMMIT;
