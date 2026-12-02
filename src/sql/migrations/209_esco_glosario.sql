-- 209: Esco SQL — glosario de sinónimos y turnos marcados (grafo, fase F1).
-- ESCRITA, SIN APLICAR. Aplicarla necesita la aprobación explícita de Santiago.
-- Diseño: docs/esco2/esco-sql-grafo-interpretacion-diseno.md §7.
-- Preflight 2026-12-02: la 208 la tomó 208_fin_inventario_ganado_movimientos (aplicada, ledger 20261202175423).
-- Nuevo barrido: ramas remotas, ledger vivo y esquema respaldos sin 209.
--
-- Qué crea:
--   1. public.esco_glosario: cómo nombra Gerencia un valor real del catálogo ("termino") y qué
--      métricas exigen una fuente oficial ("metrica" → consultar_pyg). Se siembran solo las métricas.
--   2. public.esco_turnos_marcados: el botón «No era esto» de la web (chat_messages no tiene UPDATE).
--   3. Lectura del glosario: esco_glosario_leer_v1() (web, JWT) y esco_glosario_leer_actor_v1(uuid)
--      (Telegram, service_role) con el mismo patrón de suplantación del actor que la 194.
--   4. Guardado desde chips: esco_glosario_guardar_v1(jsonb) y esco_glosario_guardar_actor_v1(uuid, jsonb).
--      Validan que el valor exista hoy en la vista/columna permitida antes de escribir.
--
-- Qué NO hace: no toca esco_sql_privado.catalogo() (el modelo nunca consulta el glosario; lo lee el
-- paso 2 por estas RPC), ni vistas v_esco_*, ni datos de dominio. Filas de dominio afectadas: cero.
--
-- La lista de vistas/columnas permitidas es la misma que FUENTES en src/utils/escoSql/grafo/resolucion.ts;
-- src/__tests__/escoSqlMigracion209.test.ts exige que coincidan.
BEGIN;

DO $pre$
BEGIN
  IF to_regclass('public.esco_glosario') IS NOT NULL OR to_regclass('public.esco_turnos_marcados') IS NOT NULL THEN
    RAISE EXCEPTION '209 ABORTADA (pre): las tablas ya existen.';
  END IF;
  IF to_regprocedure('public.es_usuario_gerencia()') IS NULL OR to_regprocedure('public.get_user_role()') IS NULL THEN
    RAISE EXCEPTION '209 ABORTADA (pre): faltan los helpers de rol.';
  END IF;
  IF NOT has_function_privilege('authenticated', 'public.es_usuario_gerencia()', 'EXECUTE') THEN
    RAISE EXCEPTION '209 ABORTADA (pre): authenticated sin EXECUTE sobre es_usuario_gerencia() (lección 082).';
  END IF;
END $pre$;

-- 1. Glosario ---------------------------------------------------------------------------------------
CREATE TABLE public.esco_glosario (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo               text NOT NULL CHECK (tipo IN ('termino', 'metrica')),
  dimension          text NOT NULL CHECK (dimension ~ '^[a-z_]{2,30}$'),
  termino            text NOT NULL CHECK (length(btrim(termino)) BETWEEN 1 AND 80),
  termino_norm       text NOT NULL CHECK (termino_norm ~ '^[a-z0-9& ]{1,80}$'),
  vista              text,
  columna            text,
  valor              text CHECK (valor IS NULL OR length(valor) <= 200),
  fuente_obligatoria text CHECK (fuente_obligatoria IN ('consultar_pyg')),
  origen             text NOT NULL CHECK (origen IN ('semilla', 'chip', 'pantalla')),
  activo             boolean NOT NULL DEFAULT true,
  created_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT esco_glosario_forma CHECK (
    (tipo = 'termino' AND vista IS NOT NULL AND columna IS NOT NULL AND valor IS NOT NULL AND fuente_obligatoria IS NULL)
    OR (tipo = 'metrica' AND fuente_obligatoria IS NOT NULL AND vista IS NULL AND columna IS NULL AND valor IS NULL)
  )
);
COMMENT ON TABLE public.esco_glosario IS
  'Glosario de Esco SQL (209). termino: nombre del usuario → valor real de una vista/columna permitida; metrica: fuente obligatoria. Sin DELETE: se desactiva con activo=false.';
CREATE UNIQUE INDEX esco_glosario_unico ON public.esco_glosario (tipo, dimension, termino_norm) WHERE activo;

ALTER TABLE public.esco_glosario ENABLE ROW LEVEL SECURITY;
CREATE POLICY esco_glosario_select_gerencia ON public.esco_glosario FOR SELECT TO authenticated
  USING ((SELECT public.es_usuario_gerencia()));
CREATE POLICY esco_glosario_insert_gerencia ON public.esco_glosario FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.es_usuario_gerencia()));
CREATE POLICY esco_glosario_update_gerencia ON public.esco_glosario FOR UPDATE TO authenticated
  USING ((SELECT public.es_usuario_gerencia())) WITH CHECK ((SELECT public.es_usuario_gerencia()));
REVOKE ALL ON public.esco_glosario FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.esco_glosario TO authenticated;

INSERT INTO public.esco_glosario (tipo, dimension, termino, termino_norm, fuente_obligatoria, origen) VALUES
  ('metrica', 'metrica', 'utilidad', 'utilidad', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'utilidades', 'utilidades', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'pyg', 'pyg', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'p&g', 'p&g', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'p y g', 'p y g', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'p g', 'p g', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'margen', 'margen', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'estado de resultados', 'estado de resultados', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'perdidas y ganancias', 'perdidas y ganancias', 'consultar_pyg', 'semilla'),
  ('metrica', 'metrica', 'ganancias y perdidas', 'ganancias y perdidas', 'consultar_pyg', 'semilla');

-- 2. Turnos marcados («No era esto», web) -----------------------------------------------------------
CREATE TABLE public.esco_turnos_marcados (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id  uuid NOT NULL,
  mensaje_id  uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  motivo      text CHECK (motivo IS NULL OR length(motivo) <= 300),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, mensaje_id)
);
COMMENT ON TABLE public.esco_turnos_marcados IS
  'Turnos de Esco SQL que el usuario marcó con «No era esto» (209). Alimenta el replay privado. Append-only.';
ALTER TABLE public.esco_turnos_marcados ENABLE ROW LEVEL SECURITY;
CREATE POLICY esco_turnos_marcados_insert_propio ON public.esco_turnos_marcados FOR INSERT TO authenticated
  WITH CHECK (
    usuario_id = (SELECT auth.uid())
    AND EXISTS (SELECT 1 FROM public.chat_messages m JOIN public.chat_conversations c ON c.id = m.conversation_id
                WHERE m.id = mensaje_id AND c.user_id = (SELECT auth.uid()))
  );
CREATE POLICY esco_turnos_marcados_select_gerencia ON public.esco_turnos_marcados FOR SELECT TO authenticated
  USING ((SELECT public.es_usuario_gerencia()));
REVOKE ALL ON public.esco_turnos_marcados FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.esco_turnos_marcados TO authenticated;

-- 3. Lectura ----------------------------------------------------------------------------------------
CREATE FUNCTION public.esco_glosario_leer_v1() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $fn$
BEGIN
  IF (SELECT public.get_user_role()) IS DISTINCT FROM 'Gerencia' THEN RAISE EXCEPTION 'solo_gerencia_activa' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('tipo', tipo, 'dimension', dimension, 'termino', termino, 'vista', vista,
                                        'columna', columna, 'valor', valor, 'fuente_obligatoria', fuente_obligatoria) ORDER BY tipo, dimension, termino_norm)
    FROM public.esco_glosario WHERE activo
  ), '[]'::jsonb);
END $fn$;

-- 4. Guardado desde chips ---------------------------------------------------------------------------
-- Pares vista/columna permitidos (= FUENTES de resolucion.ts). Nada fuera de esta lista se escribe.
CREATE FUNCTION public.esco_glosario_guardar_v1(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $fn$
DECLARE
  permitidos constant text[] := ARRAY[
    'v_esco_jornales.tipo_tarea', 'v_esco_jornales.tarea', 'v_esco_jornales.lote', 'v_esco_jornales.persona',
    'v_esco_monitoreo.sublote', 'v_esco_monitoreo.plaga',
    'v_esco_inventario.nombre', 'v_esco_aplicaciones_productos.producto',
    'v_esco_gastos.negocio', 'v_esco_ingresos.negocio',
    'v_esco_gastos.categoria', 'v_esco_gastos.concepto', 'v_esco_ingresos.categoria',
    'v_esco_hato.nombre', 'v_esco_aplicaciones.nombre_aplicacion'
  ];
  v_dimension text := p->>'dimension';
  v_termino text := btrim(p->>'termino');
  v_norm text := p->>'termino_norm';
  v_vista text := p->>'vista';
  v_columna text := p->>'columna';
  v_valor text := p->>'valor';
  v_actor uuid := nullif(p->>'created_by', '')::uuid;
  v_existe boolean;
  v_id uuid;
BEGIN
  IF (SELECT public.get_user_role()) IS DISTINCT FROM 'Gerencia' THEN RAISE EXCEPTION 'solo_gerencia_activa' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(p) <> 'object' OR v_termino IS NULL OR v_norm IS NULL OR v_valor IS NULL OR v_dimension IS NULL THEN
    RAISE EXCEPTION 'glosario_payload_incompleto' USING ERRCODE = '22023';
  END IF;
  IF NOT ((v_vista || '.' || v_columna) = ANY (permitidos)) THEN
    RAISE EXCEPTION 'glosario_columna_no_permitida' USING ERRCODE = '22023';
  END IF;
  -- El valor tiene que existir HOY en la vista (con la RLS de quien guarda). Un chip no guarda valores inventados.
  EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I WHERE %I = $1)', v_vista, v_columna) INTO v_existe USING v_valor;
  IF NOT v_existe THEN RAISE EXCEPTION 'glosario_valor_inexistente' USING ERRCODE = '22023'; END IF;

  UPDATE public.esco_glosario
     SET vista = v_vista, columna = v_columna, valor = v_valor, termino = v_termino, origen = 'chip', updated_at = now()
   WHERE tipo = 'termino' AND dimension = v_dimension AND termino_norm = v_norm AND activo
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    INSERT INTO public.esco_glosario (tipo, dimension, termino, termino_norm, vista, columna, valor, origen, created_by)
    VALUES ('termino', v_dimension, v_termino, v_norm, v_vista, v_columna, v_valor, 'chip', coalesce(v_actor, (SELECT auth.uid())))
    RETURNING id INTO v_id;
  END IF;
  RETURN jsonb_build_object('id', v_id);
END $fn$;

-- 5. Variantes de actor (Telegram): mismo patrón que esco_sql_consultar_actor_v1 (194) --------------
CREATE FUNCTION public.esco_glosario_leer_actor_v1(p_usuario uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $fn$
DECLARE rol_anterior text := current_user; claims_anteriores text := current_setting('request.jwt.claims', true); sub_anterior text := current_setting('request.jwt.claim.sub', true); resultado jsonb;
BEGIN
  IF current_user <> 'service_role' OR p_usuario IS NULL THEN RAISE EXCEPTION 'solo_servicio' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_usuario, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_usuario::text, true);
  SET LOCAL ROLE authenticated;
  resultado := public.esco_glosario_leer_v1();
  PERFORM set_config('role', rol_anterior, true);
  PERFORM set_config('request.jwt.claims', coalesce(claims_anteriores, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub_anterior, ''), true);
  RETURN resultado;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', rol_anterior, true);
  PERFORM set_config('request.jwt.claims', coalesce(claims_anteriores, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub_anterior, ''), true);
  RAISE;
END $fn$;

CREATE FUNCTION public.esco_glosario_guardar_actor_v1(p_usuario uuid, p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public, pg_temp AS $fn$
DECLARE rol_anterior text := current_user; claims_anteriores text := current_setting('request.jwt.claims', true); sub_anterior text := current_setting('request.jwt.claim.sub', true); resultado jsonb;
BEGIN
  IF current_user <> 'service_role' OR p_usuario IS NULL THEN RAISE EXCEPTION 'solo_servicio' USING ERRCODE = '42501'; END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_usuario, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_usuario::text, true);
  SET LOCAL ROLE authenticated;
  -- El autor viaja explícito (contrato D-T4): el actor de Telegram no tiene auth.uid() propio.
  resultado := public.esco_glosario_guardar_v1(p || jsonb_build_object('created_by', p_usuario));
  PERFORM set_config('role', rol_anterior, true);
  PERFORM set_config('request.jwt.claims', coalesce(claims_anteriores, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub_anterior, ''), true);
  RETURN resultado;
EXCEPTION WHEN OTHERS THEN
  PERFORM set_config('role', rol_anterior, true);
  PERFORM set_config('request.jwt.claims', coalesce(claims_anteriores, ''), true);
  PERFORM set_config('request.jwt.claim.sub', coalesce(sub_anterior, ''), true);
  RAISE;
END $fn$;

REVOKE ALL ON FUNCTION public.esco_glosario_leer_v1() FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.esco_glosario_guardar_v1(jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.esco_glosario_leer_v1() TO authenticated;
GRANT EXECUTE ON FUNCTION public.esco_glosario_guardar_v1(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.esco_glosario_leer_actor_v1(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.esco_glosario_guardar_actor_v1(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.esco_glosario_leer_actor_v1(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.esco_glosario_guardar_actor_v1(uuid, jsonb) TO service_role;

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.esco_glosario WHERE tipo = 'metrica' AND origen = 'semilla') <> 10 THEN
    RAISE EXCEPTION '209 ABORTADA (post): la semilla no tiene 10 métricas.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.esco_glosario'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.esco_turnos_marcados'::regclass) THEN
    RAISE EXCEPTION '209 ABORTADA (post): RLS desactivada.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('esco_glosario', 'esco_turnos_marcados') AND cmd IN ('DELETE', 'ALL')) THEN
    RAISE EXCEPTION '209 ABORTADA (post): hay una política DELETE o ALL.';
  END IF;
  IF has_table_privilege('anon', 'public.esco_glosario', 'SELECT') OR has_table_privilege('anon', 'public.esco_turnos_marcados', 'SELECT')
     OR has_table_privilege('authenticated', 'public.esco_glosario', 'DELETE') THEN
    RAISE EXCEPTION '209 ABORTADA (post): grants de más.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname LIKE 'esco_glosario_%' AND prosecdef) THEN
    RAISE EXCEPTION '209 ABORTADA (post): una RPC del glosario quedó SECURITY DEFINER.';
  END IF;
  IF has_function_privilege('anon', 'public.esco_glosario_leer_v1()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.esco_glosario_guardar_actor_v1(uuid,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION '209 ABORTADA (post): ACL de RPC incorrecta.';
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (con aprobación; no toca datos de dominio):
-- BEGIN;
-- DROP FUNCTION public.esco_glosario_guardar_actor_v1(uuid, jsonb);
-- DROP FUNCTION public.esco_glosario_leer_actor_v1(uuid);
-- DROP FUNCTION public.esco_glosario_guardar_v1(jsonb);
-- DROP FUNCTION public.esco_glosario_leer_v1();
-- DROP TABLE public.esco_turnos_marcados;
-- DROP TABLE public.esco_glosario;
-- COMMIT;
