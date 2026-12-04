-- =============================================================================
-- 207 · santimp_compra_papa_2026_04_06
-- ESTADO: ESCRITA, SIN APLICAR. Clase datos.
-- =============================================================================
--
-- Qué hace
-- --------
-- Registra en Finanzas la única transacción de 2026 de la finca santimp que
-- falta: la compra a Papá del 6-abr-2026 (12 novillos, 4.662 kg, $9.600/kg,
-- $44.755.200, sin destare). Fuente: la hoja de compras y ventas de santimp
-- que Santiago compartió el 2026-12-02.
--
-- Decisiones de Santiago (2026-12-02):
--   * Una transacción entre Papá (Escocia) y los hijos (santimp) con pago es
--     una transacción REAL. Va con sus DOS lados: compra en santimp y venta en
--     Escocia. Hoy Finanzas no tiene ninguno de los dos.
--   * Solo se limpia 2026. Las diferencias de 2022–2025 entre la hoja y
--     Finanzas quedan como están, a propósito.
--   * La venta de santimp del 15-sep-2026 (1 cabeza, $800.000, sin cliente)
--     se deja igual: fue un novillo enfermo.
--
-- Cotejo 2026 de la hoja contra Finanzas (2026-12-02): las 3 ventas de
-- santimp (31-mar, 7-sep, 6-oct) y 2 de las 3 compras (5-ene, 17-oct) ya
-- existen con el mismo valor. Solo falta la del 6-abr.
--
-- Movimientos pendientes en Ganado
-- --------------------------------
-- Cada INSERT en fin_transacciones_ganado dispara
-- fn_crear_movimiento_pendiente_ganado (044/059/141) y crea un movimiento
-- 'pendiente' en gan_movimientos. Estos 12 novillos ya están en el conteo
-- físico del 17-ago-2026, que es posterior a la transacción, así que
-- confirmar esos pendientes los contaría dos veces. La migración los pasa a
-- 'descartado' — el camino documentado para un pendiente que ya está
-- registrado — y no los borra, para que quede la traza.
--
-- Filas afectadas: 2 INSERT en fin_transacciones_ganado, 2 UPDATE en
-- gan_movimientos (los pendientes que esta misma migración crea).
-- gan_inventario no cambia (un pendiente descartado nunca toca el inventario).
--
-- Efecto visible: Ganado 2026 suma una venta de $44.755.200 (Escocia) y una
-- compra del mismo valor (santimp). En el inventario por finca, Escocia tiene
-- 12 cabezas menos y santimp 12 más en Finanzas, igual que en el físico.
-- =============================================================================

DO $$
DECLARE
  v_santiago uuid := '52665e55-a0e2-4605-bee1-c9f294cb2b76';
  v_existentes int;
  v_inv_antes numeric;
  v_inv_despues numeric;
  v_ids uuid[];
  v_pend int;
BEGIN
  -- ---------------------------------------------------------------- pre ----
  IF NOT EXISTS (SELECT 1 FROM usuarios WHERE id = v_santiago AND rol = 'Gerencia' AND activo) THEN
    RAISE EXCEPTION '207: la cuenta de atribución no existe o no es Gerencia activa';
  END IF;

  SELECT count(*) INTO v_existentes
  FROM fin_transacciones_ganado
  WHERE es_hato = false
    AND fecha BETWEEN '2026-03-30' AND '2026-04-13'
    AND cantidad_cabezas = 12
    AND valor_total = 44755200;
  IF v_existentes <> 0 THEN
    RAISE EXCEPTION '207: ya existe una transacción de 12 cabezas por $44.755.200 cerca del 6-abr-2026 (%). No se duplica.', v_existentes;
  END IF;

  SELECT coalesce(sum(novillos + toros), 0) INTO v_inv_antes FROM gan_inventario;

  -- ------------------------------------------------------------ inserts ----
  WITH nuevas AS (
    INSERT INTO fin_transacciones_ganado
      (fecha, tipo, finca, cliente_proveedor, cantidad_cabezas, kilos_pagados,
       precio_kilo, valor_total, peso_total_kg, destare_kg_cabeza, es_hato,
       created_by, observaciones)
    VALUES
      ('2026-04-06', 'compra', 'santimp', 'Papá', 12, 4662, 9600, 44755200, 4662, 0, false,
       v_santiago, 'Compra a Papá (Escocia). Registrada por la migración 207 desde la hoja de santimp, 2026-12-02.'),
      ('2026-04-06', 'venta', 'Escocia', 'SantiMp', 12, 4662, 9600, 44755200, 4662, 0, false,
       v_santiago, 'Venta a los hijos (santimp). Registrada por la migración 207 desde la hoja de santimp, 2026-12-02.')
    RETURNING id
  )
  SELECT array_agg(id) INTO v_ids FROM nuevas;

  -- ------------------------------------------- pendientes -> descartado ----
  UPDATE gan_movimientos
     SET estado = 'descartado',
         notas = coalesce(notas, '') || ' · Descartado por la migración 207: transacción histórica, ya incluida en el conteo físico del 17-ago-2026.'
   WHERE transaccion_ganado_id = ANY (v_ids)
     AND estado = 'pendiente';
  GET DIAGNOSTICS v_pend = ROW_COUNT;

  -- --------------------------------------------------------------- post ----
  IF coalesce(array_length(v_ids, 1), 0) <> 2 THEN
    RAISE EXCEPTION '207: se esperaban 2 filas insertadas';
  END IF;
  IF v_pend <> 2 THEN
    RAISE EXCEPTION '207: se esperaban 2 pendientes descartados, hubo %', v_pend;
  END IF;
  IF EXISTS (SELECT 1 FROM gan_movimientos WHERE transaccion_ganado_id = ANY (v_ids) AND estado <> 'descartado') THEN
    RAISE EXCEPTION '207: quedó un movimiento no descartado ligado a las filas nuevas';
  END IF;
  SELECT coalesce(sum(novillos + toros), 0) INTO v_inv_despues FROM gan_inventario;
  IF v_inv_despues <> v_inv_antes THEN
    RAISE EXCEPTION '207: gan_inventario cambió (% -> %)', v_inv_antes, v_inv_despues;
  END IF;
  IF (SELECT count(*) FROM fin_transacciones_ganado WHERE id = ANY (v_ids) AND created_by = v_santiago) <> 2 THEN
    RAISE EXCEPTION '207: atribución incorrecta';
  END IF;

  RAISE NOTICE '207: OK. Filas nuevas %, pendientes descartados %, inventario %', v_ids, v_pend, v_inv_despues;
END $$;

-- ROLLBACK (no se aplica automáticamente):
--   DELETE FROM gan_movimientos WHERE transaccion_ganado_id IN (
--     SELECT id FROM fin_transacciones_ganado
--     WHERE observaciones LIKE '%migración 207%');
--   DELETE FROM fin_transacciones_ganado WHERE observaciones LIKE '%migración 207%';
