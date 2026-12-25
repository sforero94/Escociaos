-- 223: hato — corrige 9 filas mal leídas del chequeo 2026-11-24 y registra el aborto de BRIGIDA.
-- Clase: datos. Aprobada por Santiago el 2026-12-25 en la tarjeta «¿Corrijo las 9 vacas del
-- chequeo y registro el aborto de BRIGIDA?». Estado real: ledger vivo, no este encabezado.
--
-- Por qué: el OCR de la planilla (fotos del bucket chequeos-fotos, 2026-11-24 y 2026-11-27) dejó
-- celdas a mano sin guardar y corrió dos a la vaca vecina. Fuente: lectura directa de las fotos,
-- cotejada con los tratamientos que Martha registró en la web ese mismo día.
--
-- Qué hace:
--   1. Respalda las 9 filas en respaldos.backup_223_hato_chequeo_vacas (patrón 081).
--   2. Corrige ttto_raw de 8 vacas y estado_raw/estado de ENIGMA. Aquí el crudo guardaba un error
--      de lectura, no lo que dice el papel. Cada fila lleva su issue CORRECCIÓN MANUAL.
--      ENIGMA queda «desconocido»: es lo que parseEstado devuelve para «lista (servir)».
--   3. Inserta el aborto de BRIGIDA con fecha 2026-11-24 aproximada: el papel dice que abortó,
--      no cuándo. chequeo_vaca_id va NULL (y se anota en datos) porque un nuevo commit del chequeo
--      borra los eventos ligados a sus filas (065/202).
--
-- Qué NO toca: servicio, secar y parto probable de BRIGIDA en el chequeo (es lo impreso en el
-- papel; el aborto posterior cierra el ciclo), ni los tratamientos ni las alertas.
-- Traza: auth.uid() es NULL en una migración, hato_correcciones (084) no la registra.
--
-- Rollback:
--   UPDATE public.hato_chequeo_vacas v SET ttto_raw = b.ttto_raw, estado_raw = b.estado_raw,
--     estado = b.estado, normalizacion_issues = b.normalizacion_issues
--     FROM respaldos.backup_223_hato_chequeo_vacas b WHERE v.id = b.id;
--   DELETE FROM public.hato_eventos WHERE datos->>'origen' = 'migracion_223';
-- Sin deploy.

BEGIN;

DO $pre$
BEGIN
  IF to_regclass('respaldos.backup_223_hato_chequeo_vacas') IS NOT NULL THEN
    RAISE EXCEPTION '223: el respaldo ya existe; la migración ya corrió';
  END IF;
  IF (SELECT count(*)
        FROM public.hato_chequeo_vacas v
        JOIN public.hato_chequeos c ON c.id = v.chequeo_id AND c.fecha = DATE '2026-11-24'
        JOIN public.hato_animales a ON a.id = v.animal_id
        JOIN (VALUES
          ('888ecd44-8f61-47ac-8aa0-d81e87ed8d81'::uuid, 108, 'rech', 'ABORTO Fetal y servicio'),
          ('4ae84ac1-13b0-4194-9604-ce008a6d7d10'::uuid, 117, NULL, NULL),
          ('4bc1281d-eaeb-4cde-aa68-60ca82568755'::uuid, 119, NULL, NULL),
          ('a06d9b79-aa34-49ef-a99e-a9f73211ee5d'::uuid, 121, NULL, NULL),
          ('5600fe97-64d4-40ae-87ce-d2f977306fe4'::uuid, 123, NULL, 'PROSTAL Y SERVIR'),
          ('907f7201-7d38-425f-86ea-60b437cd86aa'::uuid, 124, NULL, 'OK'),
          ('3ca9c986-3d0e-4f71-ae4c-3dc0867a854b'::uuid, 151, NULL, NULL),
          ('2fc82558-1f35-4b22-b6ab-e560bec29248'::uuid, 166, NULL, NULL),
          ('f9a5bbcc-616c-48a9-8bf4-aafc9d4d9cf5'::uuid, 180, NULL, NULL)
        ) AS p(id, numero, estado_raw, ttto_raw)
          ON p.id = v.id AND p.numero = a.numero
         AND p.estado_raw IS NOT DISTINCT FROM v.estado_raw
         AND p.ttto_raw IS NOT DISTINCT FROM v.ttto_raw) <> 9 THEN
    RAISE EXCEPTION '223: las 9 filas no están como se revisaron; revisar antes de aplicar';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hato_eventos
              WHERE animal_id = '9a4bcc27-3a9b-40f8-bca5-f89470170c67'
                AND fecha > DATE '2026-06-03') THEN
    RAISE EXCEPTION '223: BRIGIDA #108 tiene eventos nuevos; revisar antes de aplicar';
  END IF;
END
$pre$;

CREATE TABLE respaldos.backup_223_hato_chequeo_vacas AS
SELECT v.* FROM public.hato_chequeo_vacas v
 WHERE v.id IN ('888ecd44-8f61-47ac-8aa0-d81e87ed8d81', '4ae84ac1-13b0-4194-9604-ce008a6d7d10',
                '4bc1281d-eaeb-4cde-aa68-60ca82568755', 'a06d9b79-aa34-49ef-a99e-a9f73211ee5d',
                '5600fe97-64d4-40ae-87ce-d2f977306fe4', '907f7201-7d38-425f-86ea-60b437cd86aa',
                '3ca9c986-3d0e-4f71-ae4c-3dc0867a854b', '2fc82558-1f35-4b22-b6ab-e560bec29248',
                'f9a5bbcc-616c-48a9-8bf4-aafc9d4d9cf5');

ALTER TABLE respaldos.backup_223_hato_chequeo_vacas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_223_hato_chequeo_vacas FROM PUBLIC, anon, authenticated;

UPDATE public.hato_chequeo_vacas v
   SET ttto_raw = n.ttto,
       normalizacion_issues = COALESCE(v.normalizacion_issues, '[]'::jsonb) || jsonb_build_array(
         jsonb_build_object(
           'crudo', COALESCE(v.ttto_raw, ''),
           'motivo', format('CORRECCIÓN MANUAL [tratamiento] Tratamiento: «%s» → «%s». Migración 223: releído de la foto de la planilla.%s',
                            COALESCE(v.ttto_raw, 'sin dato'), COALESCE(n.ttto, 'sin dato'), n.nota)))
  FROM (VALUES
    ('888ecd44-8f61-47ac-8aa0-d81e87ed8d81'::uuid, 'ABORTÓ. PROSTAL Y SERVIR TORO', ''),
    ('4ae84ac1-13b0-4194-9604-ce008a6d7d10'::uuid,
     'ÚTERO DESCENDIDO. PROSTAL, REPETIR 11 DÍAS, EN DÍA 14 Y A 24 HS LAVADO CON CEFALEXINA 50 ML', ''),
    ('a06d9b79-aa34-49ef-a99e-a9f73211ee5d'::uuid, 'PROSTAL Y SERV', ''),
    ('5600fe97-64d4-40ae-87ce-d2f977306fe4'::uuid, NULL, ' El texto era de la fila de VEGA #121.'),
    ('907f7201-7d38-425f-86ea-60b437cd86aa'::uuid, NULL, ' El texto era de la fila de COPITA #166.'),
    ('3ca9c986-3d0e-4f71-ae4c-3dc0867a854b'::uuid, 'GESTAR QUISTE', ''),
    ('2fc82558-1f35-4b22-b6ab-e560bec29248'::uuid, 'OK', ''),
    ('f9a5bbcc-616c-48a9-8bf4-aafc9d4d9cf5'::uuid, 'PROSTAL Y SERVIR',
     ' Queda una palabra sin transcribir por ilegible.')
  ) AS n(id, ttto, nota)
 WHERE v.id = n.id;

UPDATE public.hato_chequeo_vacas v
   SET estado_raw = 'lista (servir)',
       estado = 'desconocido',
       normalizacion_issues = COALESCE(v.normalizacion_issues, '[]'::jsonb) || jsonb_build_array(
         jsonb_build_object('crudo', '', 'motivo',
           'CORRECCIÓN MANUAL [estado] Estado: «sin dato» → «lista (servir)». Migración 223: releído de la foto de la planilla.'),
         jsonb_build_object('crudo', 'lista (servir)', 'motivo',
           'código de ESTADO/OBS no reconocido: ''lista (servir)'' -- no se inventa semántica, queda para revisión'))
 WHERE v.id = '4bc1281d-eaeb-4cde-aa68-60ca82568755';

INSERT INTO public.hato_eventos (animal_id, tipo, fecha, fecha_confianza, fuente, datos)
VALUES ('9a4bcc27-3a9b-40f8-bca5-f89470170c67', 'aborto', DATE '2026-11-24', 'aproximada', 'chequeo',
        jsonb_build_object(
          'origen', 'migracion_223',
          'chequeo_vaca_id', '888ecd44-8f61-47ac-8aa0-d81e87ed8d81',
          'nota', 'La planilla del chequeo dice «ABORTÓ» sin fecha; se usa la del chequeo.'));

DO $post$
BEGIN
  IF (SELECT count(*) FROM respaldos.backup_223_hato_chequeo_vacas) <> 9 THEN
    RAISE EXCEPTION '223: el respaldo no tiene 9 filas';
  END IF;
  IF (SELECT count(*) FROM public.hato_chequeo_vacas v
        JOIN respaldos.backup_223_hato_chequeo_vacas b ON b.id = v.id
       WHERE (v.ttto_raw, v.estado_raw) IS DISTINCT FROM (b.ttto_raw, b.estado_raw)
         AND to_jsonb(v) - '{ttto_raw,estado_raw,estado,normalizacion_issues}'::text[]
           = to_jsonb(b) - '{ttto_raw,estado_raw,estado,normalizacion_issues}'::text[]) <> 9 THEN
    RAISE EXCEPTION '223: no cambiaron exactamente las 9 filas previstas';
  END IF;
  IF (SELECT v.ultimo_aborto_fecha FROM public.v_hato_estado_actual v
       WHERE v.animal_id = '9a4bcc27-3a9b-40f8-bca5-f89470170c67') IS DISTINCT FROM DATE '2026-11-24' THEN
    RAISE EXCEPTION '223: la vista no muestra el aborto de BRIGIDA';
  END IF;
END
$post$;

COMMIT;
