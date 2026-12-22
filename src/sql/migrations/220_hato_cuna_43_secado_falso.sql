-- 220: hato — borra el secado_real falso de CUÑA #43 (2026-10-28). Clase: datos.
-- Aplicar en sesión con Santiago presente (ESCO-207). Estado real: ledger vivo, no este encabezado.
--
-- Por qué: el evento c04d5799 nació de un «sí» remoto a la alerta de secado 44a09cf2. Santiago
-- confirmó el 2026-12-22: «Cuña no se secó en octubre pues está para parto próximo». Los seis
-- pesajes posteriores (2026-11-04 .. 2026-12-09, 9–14 L) dicen lo mismo.
--
-- Qué hace:
--   1. Respalda la fila completa en respaldos.backup_220_hato_eventos (patrón 081).
--   2. DELETE de esa única fila de hato_eventos. trg_hato_correccion (084) no deja traza fuera del
--      navegador (auth.uid() IS NULL → RETURN): el respaldo es el registro.
--
-- Qué NO toca: la alerta 44a09cf2 queda 'confirmada'. Su regla_clave
-- (secado:{animal}:2026-03-26) sigue ocupada, así que el tick no vuelve a emitir la alerta de
-- secado de esta preñez. La pantalla sí puede mostrar a CUÑA como pendiente de secar hasta el parto.
--
-- Pre-estado (2026-12-22): 1 fila secado_real del 2026-10-28 para #43; ningún parto posterior.
-- Post-estado esperado: 0 secado_real de #43 desde 2026-10-28; respaldo con 1 fila;
--   v_hato_estado_actual.ultimo_secado_real_fecha ya no es 2026-10-28.
-- Rollback (las columnas del respaldo son las de hato_eventos, en el mismo orden):
--   INSERT INTO public.hato_eventos SELECT * FROM respaldos.backup_220_hato_eventos;
-- Sin deploy.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('respaldos.backup_220_hato_eventos') IS NOT NULL THEN
    RAISE EXCEPTION '220: el respaldo ya existe; la migración ya corrió';
  END IF;
  IF (SELECT count(*) FROM public.hato_eventos e JOIN public.hato_animales a ON a.id = e.animal_id
       WHERE e.id = 'c04d5799-1a35-47dc-aad6-4406f75887a4'
         AND a.numero = 43 AND a.nombre = 'CUÑA' AND a.estado = 'activa'
         AND e.tipo = 'secado_real' AND e.fecha = DATE '2026-10-28' AND e.fuente = 'alerta') <> 1 THEN
    RAISE EXCEPTION '220: el secado de CUÑA #43 no está como se revisó; revisar antes de aplicar';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_eventos e JOIN public.hato_animales a ON a.id = e.animal_id
              WHERE a.numero = 43 AND e.fecha >= DATE '2026-10-28'
                AND e.id <> 'c04d5799-1a35-47dc-aad6-4406f75887a4') THEN
    RAISE EXCEPTION '220: CUÑA #43 tiene eventos nuevos después del secado; revisar antes de aplicar';
  END IF;
END
$pre$;

CREATE TABLE respaldos.backup_220_hato_eventos AS
SELECT e.* FROM public.hato_eventos e WHERE e.id = 'c04d5799-1a35-47dc-aad6-4406f75887a4';

ALTER TABLE respaldos.backup_220_hato_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_220_hato_eventos FROM PUBLIC, anon, authenticated;

DELETE FROM public.hato_eventos e
 USING respaldos.backup_220_hato_eventos b
 WHERE e.id = b.id;

DO $post$
BEGIN
  IF (SELECT count(*) FROM respaldos.backup_220_hato_eventos) <> 1 THEN
    RAISE EXCEPTION '220: el respaldo no tiene exactamente 1 fila';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_eventos WHERE id = 'c04d5799-1a35-47dc-aad6-4406f75887a4') THEN
    RAISE EXCEPTION '220: el evento sigue en hato_eventos';
  END IF;
  IF (SELECT v.ultimo_secado_real_fecha FROM public.v_hato_estado_actual v WHERE v.numero = 43)
       IS NOT DISTINCT FROM DATE '2026-10-28' THEN
    RAISE EXCEPTION '220: la vista todavía muestra el secado del 2026-10-28';
  END IF;
END
$post$;

COMMIT;
