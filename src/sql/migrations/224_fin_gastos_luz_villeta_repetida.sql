-- 224: finanzas — borra los recibos de luz de Villeta capturados dos veces. Clase: datos (ESCO-212).
-- BORRADOR, SIN APLICAR. Falta que Santiago mire los recibos (ver los TODO). Estado real: ledger vivo.
--
-- Por qué: noviembre 2026 ($231.900) y junio 2026 ($171.000) tienen dos filas Confirmado cada uno,
-- creadas con menos de 2 minutos de diferencia. En los 30 recibos de luz de Villeta desde 2023, estos
-- son los únicos dos valores que se repiten. Las dos filas de noviembre difieren en el medio de pago
-- («Efectivo» y «N/A»). No hay factura adjunta en ninguna.
--
-- Qué hace: respalda y borra UNA fila por par, la que se capturó después.
-- Qué NO toca: las filas 0f62243b (junio) y d2123a74 (noviembre), que quedan.
-- Alternativa sin migración: borrar las dos filas a mano en Finanzas > Gastos.
--
-- Pre-estado (2027-01-01): las 4 filas existen; SUM(valor) = 805800.
-- Post-estado esperado: 2 filas; SUM(valor) = 402900. Gastos de 2026 bajan $402.900.
-- Rollback (el respaldo tiene las columnas de fin_gastos, en el mismo orden):
--   INSERT INTO public.fin_gastos SELECT * FROM respaldos.backup_224_fin_gastos;
-- Sin deploy.

BEGIN;

CREATE TEMP TABLE m224 ON COMMIT DROP AS
SELECT * FROM (VALUES
  -- (borrar, queda, fecha de la que se borra, valor, ¿confirmado con el recibo?)
  -- TODO(Santiago): ¿noviembre es UN recibo de $231.900? Cambia NULL por true.
  ('79680da1-8cc9-4248-98d4-dadb92362206'::uuid, 'd2123a74-c30c-4cde-a54b-51b7390c15c0'::uuid,
   DATE '2026-11-30', 231900::numeric, NULL::boolean),
  -- TODO(Santiago): ¿la segunda de $171.000 es junio repetido? Si es mayo, quita esta fila y corrige su fecha.
  ('1106d71d-7d4f-425b-8093-7624450f3d86'::uuid, '0f62243b-809e-40c8-839a-7a05aec42c87'::uuid,
   DATE '2026-06-30', 171000::numeric, NULL::boolean)
) AS t(borrar, queda, fecha, valor, confirmado);

DO $pre$
BEGIN
  IF to_regclass('respaldos.backup_224_fin_gastos') IS NOT NULL THEN
    RAISE EXCEPTION '224: el respaldo ya existe; la migración ya corrió';
  END IF;
  IF EXISTS (SELECT 1 FROM m224 WHERE confirmado IS NOT TRUE) THEN
    RAISE EXCEPTION '224: falta confirmar con los recibos; es un borrador';
  END IF;
  IF EXISTS (
    SELECT 1 FROM m224 m
      LEFT JOIN public.fin_gastos b ON b.id = m.borrar AND b.fecha = m.fecha AND b.valor = m.valor
                                   AND b.estado = 'Confirmado' AND b.compra_id IS NULL
      LEFT JOIN public.fin_gastos q ON q.id = m.queda AND q.valor = m.valor AND q.estado = 'Confirmado'
     WHERE b.id IS NULL OR q.id IS NULL) THEN
    RAISE EXCEPTION '224: las filas no están como se revisaron; revisar antes de aplicar';
  END IF;
END
$pre$;

CREATE TABLE respaldos.backup_224_fin_gastos AS
SELECT g.* FROM public.fin_gastos g JOIN m224 m ON m.borrar = g.id;

ALTER TABLE respaldos.backup_224_fin_gastos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_224_fin_gastos FROM PUBLIC, anon, authenticated;

DELETE FROM public.fin_gastos g USING m224 m WHERE g.id = m.borrar;

DO $post$
BEGIN
  IF (SELECT count(*) FROM respaldos.backup_224_fin_gastos) <> (SELECT count(*) FROM m224) THEN
    RAISE EXCEPTION '224: el respaldo no tiene una fila por gasto borrado';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fin_gastos g JOIN m224 m ON m.borrar = g.id) THEN
    RAISE EXCEPTION '224: quedó una fila sin borrar';
  END IF;
  IF (SELECT count(*) FROM public.fin_gastos g JOIN m224 m ON m.queda = g.id) <> (SELECT count(*) FROM m224) THEN
    RAISE EXCEPTION '224: se borró una fila que debía quedar';
  END IF;
END
$post$;

COMMIT;
