-- ============================================================================
-- 219_alertas_semanales_monitoreo_reporte -- ESCO-194 y ESCO-206
-- ============================================================================
-- ESCRITA, SIN APLICAR (el ledger vivo decide, no esta linea).
--
-- Decision de Santiago, 2026-12-22: dos avisos por Telegram a David y a el,
-- configurables desde Configuracion -> Alertas.
--   - Lunes: solo si algun lote lleva mas de 14 dias sin monitoreo.
--   - Martes: solo si no se genero el reporte de la semana anterior.
--
-- QUE HACE (aditiva, cero filas de dominio tocadas):
--   1. `alertas_semanales_avisos`: idempotencia, un aviso por tipo y semana.
--      RLS activa sin politicas y sin grants de navegador (patron 180).
--   2. `alertas_catalogo` += `aguacate.monitoreo_vencido` y
--      `reportes.semanal_faltante`: la matriz «Quien recibe cada alerta» las
--      muestra sola (patron 096).
--   3. Suscripciones: David Garcia y Santiago Forero, las dos alertas.
--   4. Dos crons semanales, `monitoreo-vencido-tick` (lunes 07:15 Bogota) y
--      `reporte-semanal-tick` (martes 10:00 Bogota). El martes va a las 10:00
--      porque en las semanas con lunes festivo el reporte se genera el martes
--      entre 7:10 y 8:30 (4 de los ultimos 20 reportes).
--   5. `fn_alertas_horario_listar` / `_cambiar` (175) aprenden los dos jobs y
--      el formato semanal. El dia queda fijo; la hora se edita. Una hora desde
--      las 19:00 de Bogota cae en el dia UTC siguiente: el dia del cron se
--      corre con ella.
--
-- El cron reutiliza el secreto de Vault `inventario_tick_secret`: no hay que
-- crear ningun secreto.
--
-- ORDEN: migracion primero, deploy de make-server-1ccce916 despues. Antes del
-- deploy los crons reciben 404 y no pasa nada mas. El frontend funciona en
-- cualquier orden.
--
-- NO trae BEGIN;/COMMIT; -- apply_migration ya envuelve en una transaccion.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 0. Pre-condiciones
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_n int;
BEGIN
  IF to_regclass('public.alertas_semanales_avisos') IS NOT NULL THEN
    RAISE EXCEPTION '219 ABORTADA: public.alertas_semanales_avisos ya existe -- ya se aplico?';
  END IF;
  IF EXISTS (SELECT 1 FROM public.alertas_catalogo
              WHERE clave IN ('aguacate.monitoreo_vencido', 'reportes.semanal_faltante')) THEN
    RAISE EXCEPTION '219 ABORTADA: el catalogo ya tiene alguna de las dos claves.';
  END IF;
  SELECT count(*) INTO v_n FROM public.telegram_usuarios
   WHERE activo AND telegram_id IS NOT NULL AND nombre_display ILIKE 'david garc%';
  IF v_n <> 1 THEN
    RAISE EXCEPTION '219 ABORTADA: se esperaba 1 usuario de Telegram activo y vinculado «David Garcia», hay %.', v_n;
  END IF;
  SELECT count(*) INTO v_n FROM public.telegram_usuarios
   WHERE activo AND telegram_id IS NOT NULL AND rol_bot = 'gerencia' AND nombre_display ILIKE '%santiago%';
  IF v_n <> 1 THEN
    RAISE EXCEPTION '219 ABORTADA: se esperaba 1 usuario de Telegram gerencia, activo y vinculado, «Santiago», hay %.', v_n;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'inventario_tick_secret') THEN
    RAISE EXCEPTION '219 ABORTADA: falta el secreto inventario_tick_secret en Vault.';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname IN ('monitoreo-vencido-tick', 'reporte-semanal-tick')) THEN
    RAISE EXCEPTION '219 ABORTADA: ya existe uno de los dos crons.';
  END IF;
  -- Cuerpos vivos de la 175, leidos el 2026-12-22: si cambiaron, no pisarlos.
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.fn_alertas_horario_listar()'))
       IS DISTINCT FROM '31a512202fbc3b52fe8698c7a8ce02ce'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.fn_alertas_horario_cambiar(text,text)'))
       IS DISTINCT FROM 'ccd3fdbf53db6809264626d5d0dcd5b1' THEN
    RAISE EXCEPTION '219 ABORTADA: las funciones de horario ya no son las de la 175.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 1. Registro de idempotencia
-- ---------------------------------------------------------------------------
CREATE TABLE public.alertas_semanales_avisos (
  clave       text PRIMARY KEY,
  detalle     jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.alertas_semanales_avisos IS
  'Migracion 219. Una fila por aviso semanal enviado por Telegram. '
  'Clave <alerta_clave>:<lunes de la semana>. Solo escribe la edge function '
  '(service_role); sin acceso de navegador.';

ALTER TABLE public.alertas_semanales_avisos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.alertas_semanales_avisos FROM anon, authenticated, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.alertas_semanales_avisos TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Catalogo
-- ---------------------------------------------------------------------------
INSERT INTO public.alertas_catalogo (clave, modulo, nombre, descripcion, orden, activo)
VALUES
  ('aguacate.monitoreo_vencido', 'aguacate', 'Lotes sin monitoreo',
   'Los lunes, solo si algún lote activo lleva más de 14 días sin monitoreo.', 1, TRUE),
  ('reportes.semanal_faltante', 'reportes', 'Reporte semanal faltante',
   'Los martes, solo si no se generó el reporte de la semana anterior.', 1, TRUE);

-- ---------------------------------------------------------------------------
-- 3. Suscripciones: David y Santiago
-- ---------------------------------------------------------------------------
INSERT INTO public.telegram_alertas_suscripciones
       (telegram_usuario_id, alerta_clave, recibe, escalamiento, updated_at)
SELECT tu.id, a.clave, true, false, now()
  FROM public.telegram_usuarios tu
 CROSS JOIN (VALUES ('aguacate.monitoreo_vencido'), ('reportes.semanal_faltante')) AS a(clave)
 WHERE tu.activo AND tu.telegram_id IS NOT NULL
   AND (tu.nombre_display ILIKE 'david garc%'
        OR (tu.rol_bot = 'gerencia' AND tu.nombre_display ILIKE '%santiago%'));

-- ---------------------------------------------------------------------------
-- 4. Crons semanales (UTC; Bogota = UTC-5)
-- ---------------------------------------------------------------------------
SELECT cron.schedule(
  'monitoreo-vencido-tick',
  '15 12 * * 1',
  $cron$
  SELECT net.http_post(
    url := 'https://ywhtjwawnkeqlwxbvgup.supabase.co/functions/v1/make-server-1ccce916/alertas/semanales/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-inventario-tick-secret',
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'inventario_tick_secret')
    ),
    body := '{"trabajo":"monitoreo"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $cron$
);

SELECT cron.schedule(
  'reporte-semanal-tick',
  '0 15 * * 2',
  $cron$
  SELECT net.http_post(
    url := 'https://ywhtjwawnkeqlwxbvgup.supabase.co/functions/v1/make-server-1ccce916/alertas/semanales/tick',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-inventario-tick-secret',
        (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'inventario_tick_secret')
    ),
    body := '{"trabajo":"reporte"}'::jsonb,
    timeout_milliseconds := 30000
  );
  $cron$
);

-- ---------------------------------------------------------------------------
-- 5. Horario editable: misma firma y mismo control de acceso que la 175.
--    CREATE OR REPLACE conserva los grants.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_alertas_horario_listar()
RETURNS TABLE (jobname TEXT, hora_bogota TEXT, activo BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
BEGIN
  IF NOT COALESCE(public.es_usuario_gerencia(), false) THEN
    RAISE EXCEPTION 'Solo Gerencia consulta el horario de las alertas' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    j.jobname::TEXT,
    CASE
      WHEN j.schedule ~ '^[0-9]{1,2} [0-9]{1,2} \* \* [*0-6]$' THEN
        lpad((((split_part(j.schedule, ' ', 2)::INT - 5) % 24 + 24) % 24)::TEXT, 2, '0')
        || ':' ||
        lpad(split_part(j.schedule, ' ', 1), 2, '0')
      ELSE NULL  -- ni diario ni semanal: no se traduce a una hora
    END,
    j.active
  FROM cron.job j
  WHERE j.jobname IN ('hato-alertas-tick', 'ronda-inventario-tick',
                      'monitoreo-vencido-tick', 'reporte-semanal-tick')
  ORDER BY j.jobname;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.fn_alertas_horario_cambiar(p_jobname TEXT, p_hora TEXT)
RETURNS TABLE (jobname TEXT, hora_bogota TEXT, activo BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
  v_jobid    BIGINT;
  v_hora     INT;
  v_minuto   INT;
  v_dia      INT;   -- dia de Bogota (1 = lunes); NULL = todos los dias
  v_dia_cron TEXT;
  v_prefijo  TEXT;
  v_choque   TEXT;
BEGIN
  IF NOT COALESCE(public.es_usuario_gerencia(), false) THEN
    RAISE EXCEPTION 'Solo Gerencia cambia el horario de las alertas' USING ERRCODE = '42501';
  END IF;

  IF p_jobname IS NULL OR p_jobname NOT IN ('hato-alertas-tick', 'ronda-inventario-tick',
                                            'monitoreo-vencido-tick', 'reporte-semanal-tick') THEN
    RAISE EXCEPTION 'Ese proceso no manda alertas y no se puede reprogramar desde aquí: %', p_jobname
      USING ERRCODE = '22023';
  END IF;

  IF p_hora IS NULL OR p_hora !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Hora inválida: %. Usa HH:MM entre 00:00 y 23:59.', p_hora
      USING ERRCODE = '22023';
  END IF;

  v_hora   := split_part(p_hora, ':', 1)::INT;
  v_minuto := split_part(p_hora, ':', 2)::INT;
  v_dia    := CASE p_jobname WHEN 'monitoreo-vencido-tick' THEN 1
                             WHEN 'reporte-semanal-tick'   THEN 2 END;
  -- Bogotá (UTC-5, sin horario de verano) -> UTC. Desde las 19:00 el día UTC
  -- es el siguiente, y el día de la semana se corre con él.
  v_prefijo  := v_minuto::TEXT || ' ' || ((v_hora + 5) % 24)::TEXT || ' * * ';
  v_dia_cron := COALESCE(((v_dia + (v_hora + 5) / 24) % 7)::TEXT, '*');

  -- Mismo minuto y algún día en común = choque.
  SELECT j.jobname INTO v_choque
  FROM cron.job j
  WHERE j.jobname <> p_jobname
    AND (j.schedule IN (v_prefijo || '*', v_prefijo || v_dia_cron)
         OR (v_dia_cron = '*' AND j.schedule LIKE v_prefijo || '_'))
  LIMIT 1;
  IF v_choque IS NOT NULL THEN
    RAISE EXCEPTION 'A las % ya corre otro proceso (%). Elige otro minuto.', p_hora, v_choque
      USING ERRCODE = '22023';
  END IF;

  SELECT j.jobid INTO v_jobid FROM cron.job j WHERE j.jobname = p_jobname;
  IF v_jobid IS NULL THEN
    RAISE EXCEPTION 'No existe el proceso programado %', p_jobname USING ERRCODE = 'P0002';
  END IF;

  PERFORM cron.alter_job(v_jobid, schedule := v_prefijo || v_dia_cron);

  RETURN QUERY SELECT * FROM public.fn_alertas_horario_listar() l WHERE l.jobname = p_jobname;
END;
$fn$;

-- ---------------------------------------------------------------------------
-- 6. Post-condiciones
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM public.telegram_alertas_suscripciones
       WHERE alerta_clave IN ('aguacate.monitoreo_vencido', 'reportes.semanal_faltante') AND recibe) <> 4 THEN
    RAISE EXCEPTION '219 ABORTADA: no quedaron exactamente 4 suscripciones.';
  END IF;
  IF (SELECT count(*) FROM cron.job WHERE active AND (jobname, schedule) IN
       (('monitoreo-vencido-tick', '15 12 * * 1'), ('reporte-semanal-tick', '0 15 * * 2'))) <> 2 THEN
    RAISE EXCEPTION '219 ABORTADA: los dos crons no quedaron programados.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.alertas_semanales_avisos'::regclass)
     OR has_table_privilege('anon', 'public.alertas_semanales_avisos', 'SELECT')
     OR has_table_privilege('authenticated', 'public.alertas_semanales_avisos', 'SELECT')
     OR has_table_privilege('authenticated', 'public.alertas_semanales_avisos', 'INSERT') THEN
    RAISE EXCEPTION '219 ABORTADA: alertas_semanales_avisos quedo expuesta al navegador.';
  END IF;
  IF has_function_privilege('anon', 'public.fn_alertas_horario_listar()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.fn_alertas_horario_cambiar(text,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.fn_alertas_horario_cambiar(text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION '219 ABORTADA: cambiaron los permisos de las funciones de horario.';
  END IF;
END $$;

-- ============================================================================
-- ROLLBACK (no ejecutar salvo decision explicita):
--   SELECT cron.unschedule('monitoreo-vencido-tick');
--   SELECT cron.unschedule('reporte-semanal-tick');
--   DELETE FROM public.alertas_catalogo
--    WHERE clave IN ('aguacate.monitoreo_vencido', 'reportes.semanal_faltante');
--   DROP TABLE public.alertas_semanales_avisos;
--   Y volver a correr los dos CREATE OR REPLACE FUNCTION de la 175.
-- (El borrado del catalogo cascadea a las suscripciones.)
-- ============================================================================
