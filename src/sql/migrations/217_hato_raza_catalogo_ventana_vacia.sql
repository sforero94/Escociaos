-- 217: hato — raza del animal alineada al catálogo + ventana vacía por raza. Clase: datos + configuración.
-- ESCRITA, SIN APLICAR. Aplicarla pide el sí explícito de Santiago.
--
-- Por qué (1): la ficha de la vaca pasa de texto libre a un desplegable con las razas de
-- hato_config.razas (Configuración → Hato). El desplegable guarda la clave del catálogo, en
-- minúsculas (la misma que usan meses_secado_por_raza y calcularFechaSecar). En producción
-- (lectura 2026-12-14) hay 20 animales con raza escrita a mano en mayúscula: 11 «Holstein» y
-- 9 «Jersey», todas activas. Las dos están en el catálogo como «holstein» y «jersey». Las 161
-- filas sin raza quedan sin raza: nunca se inventa una.
--
-- Por qué (2): pedido de Santiago (2026-12-14, hilo del proyecto): «un nuevo umbral por raza:
-- ventana vacía - días máximos que deben pasar entre un parto y el próximo servicio. Para todas,
-- excepto normandas 2 meses. Para normandas 3 meses». Se guarda en días: 2 meses = 60 días,
-- 3 meses = 90 días (convención de 30 días por mes; el umbral se compara contra días desde el
-- parto). Una clave por cada raza del catálogo más «_default», que aplica a un animal sin raza
-- o con una raza fuera del mapa — mismo patrón que meses_secado_por_raza. Santiago decidió el
-- mismo día que esta ventana REEMPLAZA a dias_espera_voluntaria_post_parto (90 días globales) en
-- la clasificación de vacía problema: el motor (calculosHato.diasVentanaVaciaParaRaza) usa el mapa
-- por raza y solo cae a la clave global si este mapa falta. La clave global no se borra.
--
-- Qué hace:
--   1. Respalda id + raza de las filas a cambiar en respaldos.backup_217_hato_animales_raza
--      (patrón 081: RLS sin políticas, sin grants de navegador).
--   2. UPDATE hato_animales SET raza = lower(trim(raza)) solo donde ese valor está en el catálogo
--      y difiere del guardado. trg_hato_correccion (084) no deja fila: solo traza sesiones del
--      navegador (auth.uid() IS NULL → RETURN), por eso el respaldo es el único registro.
--   3. INSERT de la clave dias_ventana_vacia_por_raza en hato_config.
--
-- Guardas: antes — el catálogo existe y es una lista; toda raza no nula, normalizada, está en el
-- catálogo (si aparece otra, la migración se detiene: hay que decidir su mapeo); el respaldo y la
-- clave nueva no existen. Después — ninguna raza no nula queda fuera del catálogo exacto, el número
-- de animales con raza no cambia, el respaldo tiene tantas filas como se cambiaron, la clave nueva
-- trae _default y una entrada por raza del catálogo, normanda = 90 y el resto = 60.
-- Las guardas usan conteos relativos, no absolutos (103/120): entre escribirla y aplicarla
-- alguien puede editar una ficha.
--
-- Orden de despliegue: aplicar esta migración ANTES de mergear la PR, y redesplegar
-- make-server-1ccce916 después del merge (calculos-hato.ts cambia: tick de alertas y Esco). El
-- frontend lee dias_ventana_vacia_por_raza desde Configuración → Hato y desde el motor.

BEGIN;

CREATE TEMP TABLE t217_catalogo ON COMMIT DROP AS
SELECT jsonb_array_elements_text(valor) AS raza FROM public.hato_config WHERE clave = 'razas';

CREATE TEMP TABLE t217_antes ON COMMIT DROP AS
SELECT count(*) FILTER (WHERE raza IS NOT NULL) AS con_raza FROM public.hato_animales;

DO $pre$
BEGIN
  IF (SELECT jsonb_typeof(valor) FROM public.hato_config WHERE clave = 'razas') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION '217: hato_config.razas no existe o no es una lista';
  END IF;
  IF EXISTS (SELECT 1 FROM t217_catalogo WHERE raza <> lower(trim(raza))) THEN
    RAISE EXCEPTION '217: el catálogo trae una raza que no está en minúsculas';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_animales a
              WHERE a.raza IS NOT NULL AND btrim(a.raza) <> ''
                AND lower(btrim(a.raza)) NOT IN (SELECT raza FROM t217_catalogo)) THEN
    RAISE EXCEPTION '217: hay una raza que no está en el catálogo; decidir su mapeo antes de aplicar';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_animales WHERE raza IS NOT NULL AND btrim(raza) = '') THEN
    RAISE EXCEPTION '217: hay razas en blanco (no NULL); revisar antes de aplicar';
  END IF;
  IF to_regclass('respaldos.backup_217_hato_animales_raza') IS NOT NULL THEN
    RAISE EXCEPTION '217: el respaldo ya existe';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_config WHERE clave = 'dias_ventana_vacia_por_raza') THEN
    RAISE EXCEPTION '217: la clave dias_ventana_vacia_por_raza ya existe';
  END IF;
END $pre$;

-- 1. Respaldo (patrón 081)
CREATE TABLE respaldos.backup_217_hato_animales_raza AS
SELECT id, raza FROM public.hato_animales
 WHERE raza IS NOT NULL AND raza <> lower(btrim(raza));
ALTER TABLE respaldos.backup_217_hato_animales_raza ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_217_hato_animales_raza FROM PUBLIC, anon, authenticated;

-- 2. Raza a la clave del catálogo
UPDATE public.hato_animales a
   SET raza = lower(btrim(a.raza))
  FROM respaldos.backup_217_hato_animales_raza b
 WHERE a.id = b.id;

-- 3. Ventana vacía por raza (días). Normanda 90; el resto del catálogo y _default 60.
INSERT INTO public.hato_config (clave, valor, descripcion)
SELECT 'dias_ventana_vacia_por_raza',
       jsonb_build_object('_default', 60) || COALESCE(jsonb_object_agg(raza, CASE WHEN raza = 'normanda' THEN 90 ELSE 60 END), '{}'::jsonb),
       'Ventana vacía: días máximos entre un parto y el siguiente servicio, por raza (pedido del dueño '
       '2026-12-14: normanda 3 meses, el resto 2 meses; 1 mes = 30 días). _default aplica cuando la raza '
       'del animal no se conoce o no está en el mapa. Se edita en Configuración → Hato.'
  FROM t217_catalogo;

DO $post$
DECLARE
  v_cambiadas integer := (SELECT count(*) FROM respaldos.backup_217_hato_animales_raza);
  v_mapa jsonb := (SELECT valor FROM public.hato_config WHERE clave = 'dias_ventana_vacia_por_raza');
BEGIN
  IF EXISTS (SELECT 1 FROM public.hato_animales
              WHERE raza IS NOT NULL AND raza NOT IN (SELECT raza FROM t217_catalogo)) THEN
    RAISE EXCEPTION '217: quedó alguna raza fuera del catálogo exacto';
  END IF;
  IF (SELECT count(*) FROM public.hato_animales WHERE raza IS NOT NULL) <> (SELECT con_raza FROM t217_antes) THEN
    RAISE EXCEPTION '217: cambió el número de animales con raza';
  END IF;
  IF (SELECT count(*) FROM public.hato_animales a JOIN respaldos.backup_217_hato_animales_raza b USING (id)
       WHERE a.raza = lower(btrim(b.raza))) <> v_cambiadas THEN
    RAISE EXCEPTION '217: no todas las filas respaldadas quedaron con su clave';
  END IF;
  IF (v_mapa ->> '_default')::int IS DISTINCT FROM 60 THEN
    RAISE EXCEPTION '217: dias_ventana_vacia_por_raza._default no es 60';
  END IF;
  IF EXISTS (SELECT 1 FROM t217_catalogo c
              WHERE (v_mapa ->> c.raza)::int IS DISTINCT FROM (CASE WHEN c.raza = 'normanda' THEN 90 ELSE 60 END)) THEN
    RAISE EXCEPTION '217: alguna raza del catálogo no tiene su ventana vacía';
  END IF;
  IF has_table_privilege('anon', 'respaldos.backup_217_hato_animales_raza', 'SELECT')
     OR has_table_privilege('authenticated', 'respaldos.backup_217_hato_animales_raza', 'SELECT') THEN
    RAISE EXCEPTION '217: el respaldo quedó legible desde el navegador';
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción, con aprobación):
-- UPDATE public.hato_animales a SET raza = b.raza
--   FROM respaldos.backup_217_hato_animales_raza b WHERE a.id = b.id;
-- DELETE FROM public.hato_config WHERE clave = 'dias_ventana_vacia_por_raza';
-- -- Antes de borrar la clave, revertir el código que la lee.
-- DROP TABLE respaldos.backup_217_hato_animales_raza;
