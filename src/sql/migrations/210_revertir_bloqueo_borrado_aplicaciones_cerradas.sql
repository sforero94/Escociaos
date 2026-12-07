-- 210: revertir_bloqueo_borrado_aplicaciones_cerradas — ESCRITA, SIN APLICAR.
-- Aplicar solo con el sí explícito de Santiago. Ensayar antes con po_sonda.
--
-- Decisión de Santiago (2026-12-07): "No quiero quitar el botón ni la
-- funcionalidad de eliminar las aplicaciones cerradas." Revierte la 205
-- (aplicada 2026-11-30, ledger 20261130173552), que rechazaba con 42501 todo
-- DELETE de una aplicación Cerrada, de su plan y de sus salidas de inventario
-- desde una sesión de navegador. Con la 205 viva, el botón Eliminar de la
-- lista falla siempre en una aplicación Cerrada (el primer paso de
-- AplicacionesList.handleEliminar borra movimientos_inventario y el trigger
-- lo rechaza).
--
-- Qué hace:
--   1. DROP de los 8 triggers trg_bloquear_borrado_aplicacion_cerrada.
--   2. DROP de la función fn_bloquear_borrado_aplicacion_cerrada().
--   Es literalmente el ROLLBACK que la 205 trae al pie, con guardas.
--
-- Qué NO hace, a propósito:
--   - No toca la 201 (fn_bloquear_edicion_aplicacion_cerrada y sus 7 triggers
--     BEFORE UPDATE): EDITAR una aplicación Cerrada sigue bloqueado. Solo
--     vuelve el BORRADO. Borrar no dispara la 201: los ON DELETE CASCADE
--     corren como el dueño de la tabla hija, no como 'authenticated'.
--   - No cambia RLS, grants ni ninguna fila. Filas de dominio: cero.
--
-- Lo que vuelve a ser posible (y que la 205 impedía), para que quede escrito:
--   - Borrar una aplicación Cerrada borra en cascada aplicaciones_cierre y
--     movimientos_diarios* (el registro GlobalGAP de lo aplicado), sin traza:
--     globalgap_correcciones (113) es AFTER UPDATE OR DELETE pero solo para
--     sesiones humanas, y un CASCADE corre como el dueño.
--   - handleEliminar borra las 'Salida por Aplicación' de
--     movimientos_inventario SIN devolver productos.cantidad_actual: el libro
--     de inventario pierde la salida y el saldo queda descontado. Defecto
--     previo a la 205; no se corrige aquí.

SET LOCAL lock_timeout = '2s';

-- ---------------------------------------------------------------------------
-- 0. Precondiciones: el estado vivo es exactamente el que dejó la 205.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regprocedure('public.fn_bloquear_borrado_aplicacion_cerrada()') IS NULL THEN
    RAISE EXCEPTION '210: la función de la 205 no existe; nada que revertir';
  END IF;

  IF (SELECT md5(prosrc) FROM pg_proc
      WHERE oid = 'public.fn_bloquear_borrado_aplicacion_cerrada()'::regprocedure)
     <> 'bf29a0b2696665ce838fed13a402fa75' THEN
    RAISE EXCEPTION '210: el cuerpo vivo de la función no es el de la 205 (md5 distinto)';
  END IF;

  IF (SELECT count(*) FROM pg_trigger
      WHERE tgname = 'trg_bloquear_borrado_aplicacion_cerrada') <> 8 THEN
    RAISE EXCEPTION '210: se esperaban 8 triggers de la 205';
  END IF;

  IF (SELECT count(*) FROM pg_trigger t
      WHERE t.tgfoid = 'public.fn_bloquear_borrado_aplicacion_cerrada()'::regprocedure
        AND t.tgname <> 'trg_bloquear_borrado_aplicacion_cerrada') > 0 THEN
    RAISE EXCEPTION '210: otro trigger usa la función; revisar antes de borrarla';
  END IF;

  IF (SELECT count(*) FROM pg_trigger
      WHERE tgname = 'trg_bloquear_edicion_aplicacion_cerrada'
        AND tgenabled = 'O') <> 7 THEN
    RAISE EXCEPTION '210: los 7 triggers de la 201 no están como se esperaba';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Triggers
-- ---------------------------------------------------------------------------
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_mezclas;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_productos;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_productos_alternativos;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_calculos;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_lotes;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.aplicaciones_compras;
DROP TRIGGER trg_bloquear_borrado_aplicacion_cerrada ON public.movimientos_inventario;

-- ---------------------------------------------------------------------------
-- 2. Función (sin CASCADE: si algo más dependiera, aborta)
-- ---------------------------------------------------------------------------
DROP FUNCTION public.fn_bloquear_borrado_aplicacion_cerrada();

-- ---------------------------------------------------------------------------
-- 3. Postcondiciones
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_trigger
             WHERE tgname = 'trg_bloquear_borrado_aplicacion_cerrada') THEN
    RAISE EXCEPTION '210: quedó algún trigger de la 205';
  END IF;

  IF to_regprocedure('public.fn_bloquear_borrado_aplicacion_cerrada()') IS NOT NULL THEN
    RAISE EXCEPTION '210: la función de la 205 sigue existiendo';
  END IF;

  -- La 201 queda intacta: editar una aplicación Cerrada sigue bloqueado.
  IF (SELECT count(*) FROM pg_trigger
      WHERE tgname = 'trg_bloquear_edicion_aplicacion_cerrada'
        AND tgenabled = 'O') <> 7 THEN
    RAISE EXCEPTION '210: los triggers de la 201 cambiaron';
  END IF;

  IF (SELECT md5(prosrc) FROM pg_proc
      WHERE oid = 'public.fn_bloquear_edicion_aplicacion_cerrada()'::regprocedure)
     <> '011b66220c24bb72b91c946b2174c37a' THEN
    RAISE EXCEPTION '210: la función de la 201 cambió';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- Ensayo con po_sonda (todo se deshace):
--   preparación: el cuerpo de este archivo; luego
--     SELECT set_config('request.jwt.claims', '{"sub":"<uuid Gerencia>","role":"authenticated"}', true);
--     SET LOCAL ROLE authenticated;
--   consulta: DELETE FROM aplicaciones_lotes
--             WHERE aplicacion_id = '<una aplicación Cerrada>' RETURNING id;  -- pasa
--   y un UPDATE de esa aplicación sigue dando 42501 (la 201).
--
-- ROLLBACK (ejecutable): volver a correr las secciones 1 y 2 de la 205
-- (CREATE FUNCTION + REVOKE + los 8 CREATE TRIGGER), literal.
