-- 225: hato — corrige fechas de servicio y parto de ocho novillas. Clase: datos (ESCO-214).
-- BORRADOR, SIN APLICAR. Las fechas reales faltan (ver los TODO). Estado real: ledger vivo.
--
-- Por qué: cinco novillas figuran paridas 106–118 días después de su único servicio, y la gestación
-- dura unos 280. Otras tres tienen servicio del 2026-09-02 con la misma duda. No está probado cuál
-- fecha está mal: ninguna se calcula aquí, todas salen del papel, de Martha o de Fernando.
--
-- Qué hace: respalda los 13 eventos y cambia solo `fecha` y `fecha_confianza` de los que traigan una
-- fecha nueva. Un evento correcto repite su fecha actual en `fecha_nueva`.
-- Qué NO toca: la etapa del animal, los pesajes, los chequeos ni las alertas ya emitidas.
-- Traza: auth.uid() es NULL en una migración, hato_correcciones (084) no la registra; el respaldo sí.
--
-- Pre-estado (2027-01-01): 13 eventos con las fechas de la columna `fecha_actual`.
-- Post-estado esperado: 0 partos a menos de 240 días del servicio de la misma vaca.
-- Rollback:
--   UPDATE public.hato_eventos e SET fecha = b.fecha, fecha_confianza = b.fecha_confianza
--     FROM respaldos.backup_225_hato_eventos b WHERE e.id = b.id;
-- Sin deploy.

BEGIN;

CREATE TEMP TABLE m225 ON COMMIT DROP AS
SELECT * FROM (VALUES
  -- (evento, chapeta, tipo, fecha_actual, fecha_nueva, confianza: 'exacta' | 'aproximada')
  -- TODO(Santiago): fecha_nueva de cada servicio.
  ('2586bacc-227d-48e8-85e1-97f1280bee45'::uuid, 177, 'servicio', DATE '2026-09-03', NULL::date, 'exacta'), -- MOTONETA
  ('29f9719f-8697-480f-a6da-b1e175ca2e20'::uuid, 178, 'servicio', DATE '2026-09-02', NULL::date, 'exacta'), -- COMINA
  ('945449bb-e942-4bb4-a9e4-630fd4e86eef'::uuid, 179, 'servicio', DATE '2026-09-02', NULL::date, 'exacta'), -- ESPERANZA
  ('7333a0d9-db02-4e8d-b25e-ca0f66eef50b'::uuid, 181, 'servicio', DATE '2026-09-02', NULL::date, 'exacta'), -- BRILLANTINA
  ('55acb180-10c9-4f65-88f7-7bbaade449ac'::uuid, 182, 'servicio', DATE '2026-09-01', NULL::date, 'exacta'), -- NORMA
  ('62752808-3578-4063-a50f-2ee129af391c'::uuid, 184, 'servicio', DATE '2026-09-01', NULL::date, 'exacta'), -- PAZ
  ('2b8bc08f-dc86-4279-aabc-cc3d6de6d0da'::uuid, 185, 'servicio', DATE '2026-09-02', NULL::date, 'exacta'), -- MARTHA
  ('f0f55d40-8b53-47d0-b4e6-ee719138677d'::uuid, 192, 'servicio', DATE '2026-09-01', NULL::date, 'exacta'), -- GALLETA
  -- TODO(Santiago): fecha_nueva de cada parto. GALLETA ya daba leche el 2026-12-02.
  ('93ca0e86-6332-4269-98f9-8e8fafd8ea79'::uuid, 177, 'parto', DATE '2026-12-28', NULL::date, 'exacta'), -- MOTONETA
  ('e8b7beed-9d52-4eb4-a81b-a5ff358ce636'::uuid, 178, 'parto', DATE '2026-12-28', NULL::date, 'exacta'), -- COMINA
  ('59578e13-c6d1-4ea5-84c0-77a5cdd54a1e'::uuid, 182, 'parto', DATE '2026-12-28', NULL::date, 'exacta'), -- NORMA
  ('38a1e2f0-a747-44f2-9f02-c220a59610b5'::uuid, 184, 'parto', DATE '2026-12-16', NULL::date, 'exacta'), -- PAZ
  ('be306784-210b-4eb7-917d-45be4cee66c3'::uuid, 192, 'parto', DATE '2026-12-28', NULL::date, 'exacta')  -- GALLETA
) AS t(id, numero, tipo, fecha_actual, fecha_nueva, confianza);

DO $pre$
BEGIN
  IF to_regclass('respaldos.backup_225_hato_eventos') IS NOT NULL THEN
    RAISE EXCEPTION '225: el respaldo ya existe; la migración ya corrió';
  END IF;
  IF EXISTS (SELECT 1 FROM m225 WHERE fecha_nueva IS NULL) THEN
    RAISE EXCEPTION '225: faltan fechas; es un borrador';
  END IF;
  IF EXISTS (SELECT 1 FROM m225 WHERE fecha_nueva > (now() AT TIME ZONE 'America/Bogota')::date) THEN
    RAISE EXCEPTION '225: hay una fecha futura';
  END IF;
  IF EXISTS (
    SELECT 1 FROM m225 m
      LEFT JOIN (public.hato_eventos e JOIN public.hato_animales a ON a.id = e.animal_id AND a.estado = 'activa')
        ON e.id = m.id AND a.numero = m.numero AND e.tipo = m.tipo AND e.fecha = m.fecha_actual
     WHERE e.id IS NULL) THEN
    RAISE EXCEPTION '225: los eventos no están como se revisaron; revisar antes de aplicar';
  END IF;
  IF EXISTS (SELECT 1 FROM m225 s JOIN m225 p ON p.numero = s.numero AND p.tipo = 'parto'
              WHERE s.tipo = 'servicio' AND p.fecha_nueva - s.fecha_nueva NOT BETWEEN 240 AND 310) THEN
    RAISE EXCEPTION '225: un parto sigue a menos de 240 o a más de 310 días de su servicio';
  END IF;
END
$pre$;

CREATE TABLE respaldos.backup_225_hato_eventos AS
SELECT e.* FROM public.hato_eventos e JOIN m225 m ON m.id = e.id;

ALTER TABLE respaldos.backup_225_hato_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_225_hato_eventos FROM PUBLIC, anon, authenticated;

UPDATE public.hato_eventos e
   SET fecha = m.fecha_nueva, fecha_confianza = m.confianza
  FROM m225 m
 WHERE e.id = m.id
   AND (e.fecha, e.fecha_confianza) IS DISTINCT FROM (m.fecha_nueva, m.confianza);

DO $post$
BEGIN
  IF (SELECT count(*) FROM respaldos.backup_225_hato_eventos) <> (SELECT count(*) FROM m225) THEN
    RAISE EXCEPTION '225: el respaldo no tiene una fila por evento';
  END IF;
  IF EXISTS (SELECT 1 FROM m225 m JOIN public.hato_eventos e ON e.id = m.id WHERE e.fecha <> m.fecha_nueva) THEN
    RAISE EXCEPTION '225: un evento no quedó con su fecha nueva';
  END IF;
END
$post$;

COMMIT;
