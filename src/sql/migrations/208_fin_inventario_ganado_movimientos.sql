-- =============================================================================
-- 208 · fin_inventario_ganado_movimientos
-- ESTADO: ESCRITA, SIN APLICAR. Esquema + datos (4 filas de apertura).
-- =============================================================================
--
-- Qué hace
-- --------
-- Crea la tabla donde Finanzas registra lo que mueve el inventario de ganado
-- de ceba SIN dinero de por medio, y siembra el inventario inicial por finca.
--
--   apertura  · cabezas que ya existían antes de la primera transacción
--               registrada (2023-01). Una fila por finca. Con costo por cabeza.
--   traslado  · cabezas que pasan de una finca propia a otra SIN pago
--               (ej. Carrizal ↔ Escocia). Con pago es una venta + una compra
--               reales en fin_transacciones_ganado (decisión de Santiago,
--               2026-12-02), no un traslado.
--   muerte    · cabezas que mueren. Su costo entra al «Costo de compra del
--   faltante    animal» del P&G y se ve en el detalle de esa cifra, sin fila
--               propia (decisión de Santiago, 2026-12-02).
--   sobrante  · cabezas que aparecen en un conteo y no estaban en Finanzas.
--               Entran al costo que se indique; su valor resta del costo de
--               compra del animal.
--   revisado  · un movimiento de Ganado que la conciliación revisó y decidió
--               NO registrar (ej. un ajuste que se cancela con otro, o una
--               venta que se registra como transacción real). No mueve el
--               inventario de Finanzas; solo lo saca de la lista de pendientes
--               y deja la razón en `observaciones`.
--
-- Método de costeo (decisión de Santiago, 2026-12-02): PEPS por finca. Cada
-- venta, muerte o faltante consume los lotes más viejos de su finca; un
-- traslado pasa esos lotes, con su costo original, a la finca de destino.
-- La lógica vive en src/utils/costoVentaGanado.ts y en su copia Deno
-- (reportes-financieros.ts), con prueba de paridad.
--
-- Inventario inicial (aperturas)
-- ------------------------------
-- Cabezas por finca = conteo físico del 17-ago-2026 (ancla, decisión de
-- Santiago) − neto de compras y ventas de Finanzas hasta esa fecha, con la
-- finca de cada transacción agrupada así:
--   Carrizal, «Carrizal y Andalucia», Supatá  → Supatá
--   Escocia, «aumento emilio»                 → Escocia
--   santimp                                   → santimp
--   Macondo (cerrada en 2024, 0 cabezas)      → Macondo
-- Resultado verificado 2026-12-02 (con la 207 aplicada):
--   Escocia 307 · santimp 38 · Supatá 119 · Macondo 65 = 529 cabezas.
-- Ninguna finca queda en negativo en ningún momento con estas aperturas, y el
-- inventario de Finanzas resultante cuadra con el físico de hoy (Escocia 196,
-- santimp 53, Supatá 56 contra 55 físicas — la cabeza de los ajustes de
-- octubre, que se concilia con un registro de esta misma tabla).
-- Costo por cabeza: $2.693.242, el promedio de las compras de 2023 — el dato
-- más cercano a los animales comprados antes de 2023 (decisión de Santiago).
--
-- Una guarda recalcula las cuatro aperturas contra los datos vivos y aborta si
-- no dan exactamente esos números: si alguien registró o cambió una
-- transacción de ganado antes de aplicar, la siembra no corre con un número
-- viejo.
--
-- RLS: patrón fin_* — Gerencia-only (es_usuario_gerencia(), envuelto, 093).
-- anon sin ningún privilegio (081).
--
-- Filas de dominio afectadas: 4 INSERT en la tabla nueva. Ninguna otra.
-- gan_inventario (el inventario real) no se toca.
-- =============================================================================

DO $$
DECLARE
  v_santiago uuid := '52665e55-a0e2-4605-bee1-c9f294cb2b76';
  r record;
  v_esperado jsonb := '{"Escocia":307,"santimp":38,"Supatá":119,"Macondo":65}'::jsonb;
  v_n int := 0;
BEGIN
  -- ---------------------------------------------------------------- pre ----
  IF to_regclass('public.fin_inventario_ganado_movimientos') IS NOT NULL THEN
    RAISE EXCEPTION '208: la tabla ya existe';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM usuarios WHERE id = v_santiago AND rol = 'Gerencia' AND activo) THEN
    RAISE EXCEPTION '208: la cuenta de atribución no existe o no es Gerencia activa';
  END IF;

  -- Recalcula las aperturas con los datos vivos.
  FOR r IN
    WITH t AS (
      SELECT CASE WHEN finca IN ('Carrizal','Carrizal y Andalucia','Supatá') THEN 'Supatá'
                  WHEN finca IN ('aumento emilio','Escocia') THEN 'Escocia'
                  ELSE finca END AS g,
             fecha,
             CASE WHEN tipo = 'compra' THEN cantidad_cabezas ELSE -cantidad_cabezas END AS d
      FROM fin_transacciones_ganado WHERE es_hato = false
    ),
    m AS (
      SELECT CASE WHEN novillos_delta + toros_delta >= 0
                  THEN coalesce(potrero_destino_id, potrero_origen_id)
                  ELSE coalesce(potrero_origen_id, potrero_destino_id) END AS pid,
             novillos_delta + toros_delta AS d, fecha
      FROM gan_movimientos WHERE estado = 'confirmado'
    ),
    fis AS (
      SELECT f.nombre AS g, sum(m.d) FILTER (WHERE m.fecha <= '2026-08-17') AS ancla
      FROM m JOIN gan_potreros p ON p.id = m.pid JOIN gan_fincas f ON f.id = p.finca_id
      GROUP BY f.nombre
    )
    SELECT t.g, coalesce(fis.ancla, 0) - sum(t.d) FILTER (WHERE t.fecha <= '2026-08-17') AS apertura
    FROM t LEFT JOIN fis ON fis.g = t.g
    GROUP BY t.g, fis.ancla
  LOOP
    IF NOT v_esperado ? r.g THEN
      RAISE EXCEPTION '208: finca inesperada en fin_transacciones_ganado: %', r.g;
    END IF;
    IF r.apertura <> (v_esperado ->> r.g)::int THEN
      RAISE EXCEPTION '208: la apertura de % cambió: % (se esperaba %)', r.g, r.apertura, v_esperado ->> r.g;
    END IF;
    v_n := v_n + 1;
  END LOOP;
  IF v_n <> 4 THEN
    RAISE EXCEPTION '208: se esperaban 4 fincas, hubo %', v_n;
  END IF;
END $$;

-- ------------------------------------------------------------------ tabla ----
CREATE TABLE public.fin_inventario_ganado_movimientos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fecha            date NOT NULL,
  tipo             text NOT NULL
                   CHECK (tipo IN ('apertura', 'traslado', 'muerte', 'faltante', 'sobrante', 'revisado')),
  finca            text NOT NULL CHECK (btrim(finca) <> ''),
  finca_destino    text,
  cabezas          integer NOT NULL CHECK (cabezas > 0),
  costo_cabeza     numeric(15,2) CHECK (costo_cabeza IS NULL OR costo_cabeza >= 0),
  gan_movimiento_id uuid REFERENCES public.gan_movimientos(id) ON DELETE SET NULL,
  gan_grupo_id     uuid,
  observaciones    text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid DEFAULT auth.uid(),
  CONSTRAINT fin_inv_ganado_destino CHECK (
    (tipo = 'traslado') = (finca_destino IS NOT NULL)
    AND (finca_destino IS NULL OR lower(btrim(finca_destino)) <> lower(btrim(finca)))
  ),
  CONSTRAINT fin_inv_ganado_apertura_costo CHECK (
    tipo <> 'apertura' OR costo_cabeza IS NOT NULL
  ),
  CONSTRAINT fin_inv_ganado_costo_solo_entradas CHECK (
    costo_cabeza IS NULL OR tipo IN ('apertura', 'sobrante')
  )
);

-- Una apertura por finca.
CREATE UNIQUE INDEX fin_inv_ganado_apertura_unica
  ON public.fin_inventario_ganado_movimientos (lower(btrim(finca)))
  WHERE tipo = 'apertura';
-- Un movimiento de Ganado se concilia una sola vez.
CREATE UNIQUE INDEX fin_inv_ganado_gan_movimiento_unico
  ON public.fin_inventario_ganado_movimientos (gan_movimiento_id)
  WHERE gan_movimiento_id IS NOT NULL;
CREATE UNIQUE INDEX fin_inv_ganado_gan_grupo_unico
  ON public.fin_inventario_ganado_movimientos (gan_grupo_id, lower(btrim(finca)), lower(btrim(finca_destino)))
  WHERE gan_grupo_id IS NOT NULL;
CREATE INDEX fin_inv_ganado_fecha ON public.fin_inventario_ganado_movimientos (fecha);

COMMENT ON TABLE public.fin_inventario_ganado_movimientos IS
  'Movimientos del inventario de ganado de ceba sin dinero (apertura, traslado entre fincas propias, muerte, faltante, sobrante). Alimenta el costeo PEPS por finca. Migración 208.';

-- -------------------------------------------------------------------- RLS ----
ALTER TABLE public.fin_inventario_ganado_movimientos ENABLE ROW LEVEL SECURITY;

CREATE POLICY fin_inv_ganado_select ON public.fin_inventario_ganado_movimientos
  FOR SELECT TO authenticated USING ((SELECT public.es_usuario_gerencia()));
CREATE POLICY fin_inv_ganado_insert ON public.fin_inventario_ganado_movimientos
  FOR INSERT TO authenticated WITH CHECK ((SELECT public.es_usuario_gerencia()));
CREATE POLICY fin_inv_ganado_update ON public.fin_inventario_ganado_movimientos
  FOR UPDATE TO authenticated USING ((SELECT public.es_usuario_gerencia()))
  WITH CHECK ((SELECT public.es_usuario_gerencia()));
CREATE POLICY fin_inv_ganado_delete ON public.fin_inventario_ganado_movimientos
  FOR DELETE TO authenticated USING ((SELECT public.es_usuario_gerencia()));

REVOKE ALL ON public.fin_inventario_ganado_movimientos FROM anon;

-- ---------------------------------------------------------------- aperturas --
INSERT INTO public.fin_inventario_ganado_movimientos
  (fecha, tipo, finca, cabezas, costo_cabeza, created_by, observaciones)
VALUES
  ('2023-01-01', 'apertura', 'Escocia', 307, 2693242, '52665e55-a0e2-4605-bee1-c9f294cb2b76',
   'Apertura estimada (migración 208): conteo físico 17-ago-2026 menos neto de Finanzas a esa fecha. Costo = promedio de compras 2023.'),
  ('2023-01-01', 'apertura', 'santimp', 38, 2693242, '52665e55-a0e2-4605-bee1-c9f294cb2b76',
   'Apertura estimada (migración 208): conteo físico 17-ago-2026 menos neto de Finanzas a esa fecha. Costo = promedio de compras 2023.'),
  ('2023-01-01', 'apertura', 'Supatá', 119, 2693242, '52665e55-a0e2-4605-bee1-c9f294cb2b76',
   'Apertura estimada (migración 208): conteo físico 17-ago-2026 menos neto de Finanzas a esa fecha. Costo = promedio de compras 2023. Agrupa Carrizal y Andalucía.'),
  ('2023-01-01', 'apertura', 'Macondo', 65, 2693242, '52665e55-a0e2-4605-bee1-c9f294cb2b76',
   'Apertura estimada (migración 208): Macondo cerró en 2024 con 0 cabezas; su apertura es lo que vendió de más sobre lo que compró.');

-- --------------------------------------------------------------- post ----
DO $$
BEGIN
  IF (SELECT count(*) FROM public.fin_inventario_ganado_movimientos WHERE tipo = 'apertura') <> 4
     OR (SELECT sum(cabezas) FROM public.fin_inventario_ganado_movimientos WHERE tipo = 'apertura') <> 529 THEN
    RAISE EXCEPTION '208: aperturas incorrectas';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.fin_inventario_ganado_movimientos'::regclass) THEN
    RAISE EXCEPTION '208: RLS no quedó activa';
  END IF;
  IF (SELECT count(*) FROM pg_policies WHERE tablename = 'fin_inventario_ganado_movimientos') <> 4 THEN
    RAISE EXCEPTION '208: se esperaban 4 políticas';
  END IF;
  IF has_table_privilege('anon', 'public.fin_inventario_ganado_movimientos', 'SELECT')
     OR has_table_privilege('anon', 'public.fin_inventario_ganado_movimientos', 'INSERT') THEN
    RAISE EXCEPTION '208: anon conserva privilegios';
  END IF;
END $$;

-- ROLLBACK (no se aplica automáticamente):
--   DROP TABLE public.fin_inventario_ganado_movimientos;
