-- 218: hato — PAZ #184 pasa de etapa 'novilla' a 'vaca' tras su parto del 2026-12-16. Clase: datos.
-- BORRADOR, SIN APLICAR (ESCO-204, opción A). Se aplica solo si Santiago responde «ESCO-204 A» y
-- luego «ESCO-204 aplicar» en la sesión del sábado, con él presente. Ninguna rutina la aplica.
--
-- Por qué: un parto capturado por Telegram no actualiza hato_animales.etapa. PAZ #184 tiene un
-- evento parto (fuente telegram, fecha 2026-12-16) y su etapa guardada sigue en 'novilla'. Las
-- listas de pesaje y de chequeo por foto filtran por etapa = 'vaca' (importHato/ocrPesaje.ts y
-- ocrChequeo.ts), así que la dejan por fuera; la pantalla la muestra como vaca porque calcula la
-- etapa. Lectura 2026-12-18: es la única activa con un parto y etapa <> 'vaca'.
--
-- Esta migración arregla solo la fila. El arreglo de código (promover la etapa al guardar un parto)
-- es otro PR, después de la decisión.
--
-- Qué hace:
--   1. Respalda id + etapa de la fila en respaldos.backup_218_hato_animales_etapa (patrón 081).
--   2. UPDATE de 1 fila: etapa = 'vaca' donde numero = 184, etapa = 'novilla', estado = 'activa',
--      y existe un evento parto. trg_hato_correccion (084) no deja traza: solo traza sesiones del
--      navegador (auth.uid() IS NULL → RETURN). El respaldo es el registro.
--
-- Pre-estado (lectura):
--   select a.numero, a.etapa, a.estado, count(e.*) filter (where e.tipo = 'parto') partos
--     from hato_animales a left join hato_eventos e on e.animal_id = a.id
--    where a.numero = 184 group by 1, 2, 3;
--   → 184 | novilla | activa | 1   (2026-12-18)
-- Post-estado esperado: 184 | vaca | activa | 1; respaldo con 1 fila.
-- Rollback:
--   UPDATE public.hato_animales a SET etapa = b.etapa
--     FROM respaldos.backup_218_hato_animales_etapa b WHERE a.id = b.id;
--
-- Ensayo en po_sonda 2026-12-18 (deshecho): post-estado 184 | vaca | activa, respaldo 1 fila.
-- Sin deploy. No depende del PR de código.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('respaldos.backup_218_hato_animales_etapa') IS NOT NULL THEN
    RAISE EXCEPTION '218: el respaldo ya existe; la migración ya corrió';
  END IF;
  IF (SELECT count(*) FROM public.hato_animales a
       WHERE a.numero = 184 AND a.etapa = 'novilla' AND a.estado = 'activa'
         AND EXISTS (SELECT 1 FROM public.hato_eventos e WHERE e.animal_id = a.id AND e.tipo = 'parto')) <> 1 THEN
    RAISE EXCEPTION '218: PAZ #184 ya no está como novilla activa con un parto; revisar antes de aplicar';
  END IF;
END
$pre$;

CREATE TABLE respaldos.backup_218_hato_animales_etapa AS
SELECT a.id, a.numero, a.etapa, now() AS respaldado_en
  FROM public.hato_animales a
 WHERE a.numero = 184 AND a.etapa = 'novilla' AND a.estado = 'activa';

ALTER TABLE respaldos.backup_218_hato_animales_etapa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_218_hato_animales_etapa FROM PUBLIC, anon, authenticated;

UPDATE public.hato_animales a
   SET etapa = 'vaca'
  FROM respaldos.backup_218_hato_animales_etapa b
 WHERE a.id = b.id;

DO $post$
BEGIN
  IF (SELECT count(*) FROM respaldos.backup_218_hato_animales_etapa) <> 1 THEN
    RAISE EXCEPTION '218: el respaldo no tiene exactamente 1 fila';
  END IF;
  IF (SELECT a.etapa FROM public.hato_animales a
        JOIN respaldos.backup_218_hato_animales_etapa b USING (id)) IS DISTINCT FROM 'vaca' THEN
    RAISE EXCEPTION '218: PAZ #184 no quedó como vaca';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_animales a
              WHERE a.estado = 'activa' AND a.etapa <> 'vaca'
                AND EXISTS (SELECT 1 FROM public.hato_eventos e WHERE e.animal_id = a.id AND e.tipo = 'parto')
                AND a.id NOT IN (SELECT id FROM respaldos.backup_218_hato_animales_etapa)) THEN
    RAISE NOTICE '218: hay otra activa con parto y etapa <> vaca que esta migración no toca';
  END IF;
END
$post$;

COMMIT;
