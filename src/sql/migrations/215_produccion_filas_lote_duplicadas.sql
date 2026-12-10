-- 215: produccion — una sola fila de nivel lote por (lote, año, cosecha). Clase: datos.
-- ESCRITA, SIN APLICAR. Aplicarla pide el sí explícito de Santiago.
--
-- Por qué: produccion tiene 56 grupos (lote, ano, cosecha_tipo) con más de una fila de nivel lote
-- (sublote_id IS NULL): la misma carga entró el 2026-01-20 y otra vez el 2026-03-18. 55 grupos son
-- copias idénticas (kg_totales, arboles_registrados, kg_exportacion, kg_nacional iguales). El grupo
-- 6. La Unión, Traviesa 2025 tiene 4 filas: dos de 2.357 kg / 599 árboles y dos de 268 kg / 199 árboles.
-- La UNIQUE (lote_id, sublote_id, ano, cosecha_tipo) no lo impide porque NULL ≠ NULL. La vista
-- v_esco_produccion elige la más reciente (empate de fecha en La Unión: decide el id) y la pantalla de
-- Producción (consolidarRegistrosProduccion) toma la primera que llega de la base, sin orden garantizado.
--
-- Decisión de Santiago (2026-12-10, hilo del proyecto): «union 2357 en traviesa 25».
--
-- Qué hace:
--   1. Respalda las 58 filas a borrar en respaldos.backup_215_produccion_duplicados (patrón 081: RLS sin
--      políticas, sin grants de navegador).
--   2. Borra por id literal las 58 filas: la copia sobrante de cada grupo idéntico (se conserva la más
--      antigua, la del 2026-01-20) y, en La Unión Traviesa 2025, las dos de 268 kg y la copia de 2.357 kg.
--   No toca filas de sublote ni ninguna otra tabla. Ninguna FK referencia produccion.
--
-- Borrado por cosecha: 2023 Principal 8 · 2023 Traviesa 8 · 2024 Principal 8 · 2024 Traviesa 8 ·
-- 2025 Principal 8 · 2025 Traviesa 10 · 2026 Principal 8 = 58.
--
-- Guardas: antes — 217 filas, 116 de nivel lote, los 58 ids a borrar y los 56 a conservar existen y son de
-- nivel lote, cada grupo a limpiar es idéntico salvo La Unión, y el respaldo no existe. Después — 159 filas,
-- 58 en el respaldo, ningún grupo con más de una fila de nivel lote, los 56 conservados siguen, La Unión
-- Traviesa 2025 = 2.357 kg / 599 árboles, y la vista v_esco_produccion da los mismos kg y árboles por fila
-- que antes (La Unión ya mostraba 2.357). Filas de dominio: −58 en produccion.

BEGIN;

CREATE TEMP TABLE t215_borrar (id uuid PRIMARY KEY) ON COMMIT DROP;
INSERT INTO t215_borrar VALUES
('207adb01-7c10-4cbe-abf2-baec53bedd0b'),('29e98ac5-b729-4194-925f-bde4645f4e5c'),('fef2f8ed-c4ea-422c-8c0f-6b73a46c22d8'),
('f2ba887d-e1e9-4274-a762-dea7289b6602'),('c3612258-e9d5-4030-a418-e0f2d365f23c'),('e6bc0f80-6819-4914-ad5a-d4672d093115'),
('1903f555-66dd-4f76-b596-e9fa895281d6'),('39fcde31-137c-4ac6-84ba-593f96d337a0'),('075e6ca9-f9ca-47f3-97ae-0974365b08ac'),
('52db311e-65f2-4032-818f-0b8ffd303639'),('4eb5263d-4364-4571-ab7a-6e655deac6e9'),('bb44fff6-1f98-413e-915b-69f3eb7a6009'),
('00867eed-8eca-4ce6-97c2-b7d78673bd68'),('6b822a2a-d96b-43a3-9322-eef1cb38184d'),('f5952ad4-c3d0-498e-8798-6d7e8c2f1ef2'),
('a2d162b0-5e17-44a3-aa13-46d965f8893b'),('0f0e79ca-02ab-4ba1-9a35-a72e8e195f42'),('4bd24f36-2c3f-41e6-b3ea-34a73a858b78'),
('84b9bff6-4504-4763-8e43-586087e6a810'),('dbf89eb3-4f02-411d-b5b6-04c6ca208cb8'),('a68aa62c-c4c0-48d3-ba14-27f58a3816fb'),
('2fece0af-39e8-471a-8480-ec515747105c'),('436f788f-5656-41be-9cdc-93307074241c'),('1b7bd0db-8457-43e9-992a-33b9d74feabb'),
('e1d0f285-3e31-4ddd-9387-778a81ef14a1'),('e0930e94-509f-4f91-8445-0779c6dda495'),('4c0ed484-7947-409c-b8ca-759d8528bb1f'),
('66ba4e54-4328-4927-a36f-e609bad50ac0'),('456a62b3-758a-4c25-8ded-27b0f3033e24'),('f514d7f7-67b8-4d6c-9c74-a81eaa8e5da7'),
('22982a13-deda-4b2f-9323-72a574fd96c8'),('8689c207-37c8-4313-a11c-ab2df41d411f'),('f54b58de-c33e-4793-a62e-e622cc41056a'),
('c8b73343-35c7-44b3-ad23-3ad7a9d465af'),('e14fdd7c-5e42-4c1c-b04a-fb313aa82733'),('bf4690cc-fca0-4af8-bd51-08643d776dc9'),
('7068e841-be42-4691-b66c-a6d4bef1236d'),('de9b52e1-4b9a-4508-98f6-7d62d0728376'),('eb596fec-ca4f-49cc-95ec-942baba8fa72'),
('16519fb7-3f44-43d5-830d-7c374d66586e'),('97eb38e9-22fb-4a0e-a598-43ce3e06c799'),('2a333728-7a8a-441b-bbf2-fa0491773e03'),
('1d8f9f9c-2e75-4295-ba90-98da33783cd6'),('779e0c86-e20b-4c68-9533-1046ff78468c'),('3496d244-a6dd-45cb-a872-6cbe461880b4'),
('c03f232d-4465-474e-a883-4138198514d0'),('ff05fee5-6564-4e5a-aa86-1c9380a1b55e'),('9c82a93b-7677-42c7-8185-8a9e5ecdb06f'),
('c86c4044-23ab-47a5-9074-697a3379015d'),('ce18d6b1-ceb6-4bc9-a9a6-7dc05ccfadda'),('c73ee062-d513-4158-be97-512d6d9c96b1'),
('48c458da-d315-494d-87d4-65f9d73796a5'),('8a9a09df-cb15-4443-8c64-7a1013688416'),('c877e58b-eb04-4bc0-af5f-09451b59a3f4'),
('5d07275b-993a-436e-bccd-298403e2099d'),('5d3be144-0652-4c2b-8e30-b90d57f6cc8d'),('4c99cd60-a181-4690-8d1d-e7d78138ac73'),
('1d786147-e807-4365-85a3-13f671c0cf30');

CREATE TEMP TABLE t215_conservar (id uuid PRIMARY KEY) ON COMMIT DROP;
INSERT INTO t215_conservar VALUES
('8390eff9-600f-40e1-8317-159280dd036b'),('e486bc9b-4bc9-4974-93b9-e3f31c533938'),('8b56bf3f-d1c3-4a56-a142-7b0af5a7ce81'),
('4fea7646-3f0d-49f0-bf40-6dd68dc6a091'),('2b707975-835f-4303-90a3-db6316d89d0f'),('178b75de-02b3-4aab-88f1-8fa072df6cf6'),
('16e8fab3-4b60-4862-8c5f-d1d8d62de6f8'),('9be2d830-7e28-41f2-8f69-b4a749efaa3d'),('3fc7fa62-10c2-42c2-b171-d79101753df7'),
('614df35e-596a-47d4-8dc5-0a813e5e780a'),('6206b7dd-39d5-4ba3-8dac-d2119d19114d'),('185e5f73-7a6c-4463-9a65-0f360a411ba9'),
('b50512c7-3ba3-4eaa-bbfd-4f91c4633e32'),('8a8f810c-ac12-41b6-8bae-6d2246729396'),('349e975a-0bf8-4b36-a4e7-2e277d146ff9'),
('2ed02e3c-ce88-48f6-a619-237968864e05'),('3cbc8e24-0520-4722-8203-615937e029a3'),('c152b60b-78b7-4da5-b344-4ae95ec5ef1c'),
('76e7c489-7565-4127-a05e-85affc2762e7'),('73ccf5ec-ddfa-4ee2-a8bd-f25e41716052'),('f02ee5bc-257e-4ac3-95e4-406437b6cf3d'),
('e1b9278c-ae83-4423-8478-71ea564dfec7'),('401c692d-633e-4993-80a6-68a5b1fe12f9'),('1f4ef068-c656-4753-8ac2-49fcaad24cf7'),
('16f3775a-360b-4341-adb5-584ad2907d35'),('33df25fa-0909-40b4-9b13-7126e2e84878'),('d070632f-63b5-46a4-876e-d039e0dca738'),
('75338ad3-85ed-440a-8400-37731e5568a9'),('04580f08-174d-405a-9518-9e5dde995754'),('f0a6b257-0694-4479-9a62-c1ff200a9772'),
('4ff66dee-c0d3-4d91-807b-8f0ccc899835'),('1b8666f3-f1cd-44c2-bda3-5ebeb3c1a338'),('19a67a37-ca96-4677-9772-e01c176ccc9e'),
('19408036-6e01-433e-a50e-c89be77c6782'),('57579a52-7be6-4de6-b1f2-c30f2cc9e8e3'),('ac301960-f3f7-4653-9cb1-3157ff91e447'),
('c6fda99e-5048-491a-bca5-e95cc0b68bcb'),('8051b11d-b363-4117-8620-48445931bf02'),('20f2fe49-1f2c-42be-bf33-37c0fda1e244'),
('5e70a73d-2d1e-437f-848f-345325a9b866'),('b69d7ecb-e6e4-4f97-91a6-588df5c689d5'),('328abc3a-6acf-4b78-b1d2-443c9db23475'),
('25f92e7f-1b44-43f2-9a48-e1d8a1a02b11'),('19bffc0c-ce31-4f39-9eb0-72c060f80ea2'),('7c96e175-6caa-49f6-988b-b648779f1840'),
('ed2ea8e1-c054-4e41-b136-90ecd0e0f646'),('ab96f1b0-2fbb-4361-ad5a-8682d452a079'),('35ddcf8e-7558-4fe0-9c94-de96a643d085'),
('94b2199b-6fde-42a8-8b66-6c2ac801fdc4'),('fad2013f-797f-4825-b0c6-a26e0c8db145'),('0262d7b2-32e6-4f2b-8d2b-18925c87ec82'),
('4cfacf40-5bec-474c-a6c3-0fa40a804750'),('be16c221-fdb2-4c7c-b1e0-e9bfa87bfc31'),('a076b150-b5a3-41b9-a48c-055190e6c564'),
('87a166d0-f4af-4188-a7e5-cafe0a4b668e'),('d53b7638-1af4-44b7-a66a-3f2d52858004');

-- Foto de la vista antes, para comparar fila por fila al final.
CREATE TEMP TABLE t215_vista_antes ON COMMIT DROP AS
SELECT lote_id, ano, cosecha_tipo, kg_totales, arboles_registrados, nivel FROM public.v_esco_produccion;

DO $pre$
BEGIN
  IF (SELECT count(*) FROM public.produccion) <> 217 THEN RAISE EXCEPTION '215: se esperaban 217 filas en produccion'; END IF;
  IF (SELECT count(*) FROM public.produccion WHERE sublote_id IS NULL) <> 116 THEN RAISE EXCEPTION '215: se esperaban 116 filas de nivel lote'; END IF;
  IF (SELECT count(*) FROM t215_borrar) <> 58 OR (SELECT count(*) FROM t215_conservar) <> 56 THEN RAISE EXCEPTION '215: listas de ids incompletas'; END IF;
  IF (SELECT count(*) FROM public.produccion p JOIN t215_borrar b USING (id) WHERE p.sublote_id IS NULL) <> 58 THEN
    RAISE EXCEPTION '215: no están las 58 filas a borrar (o alguna es de sublote)'; END IF;
  IF (SELECT count(*) FROM public.produccion p JOIN t215_conservar c USING (id) WHERE p.sublote_id IS NULL) <> 56 THEN
    RAISE EXCEPTION '215: no están las 56 filas a conservar'; END IF;
  -- Cada fila a borrar tiene su conservada en el mismo grupo, e igual salvo La Unión Traviesa 2025.
  IF EXISTS (SELECT 1 FROM public.produccion b JOIN t215_borrar t USING (id)
              WHERE NOT EXISTS (SELECT 1 FROM public.produccion c JOIN t215_conservar k USING (id)
                                 WHERE c.lote_id = b.lote_id AND c.ano = b.ano AND c.cosecha_tipo = b.cosecha_tipo
                                   AND (b.id IN ('3496d244-a6dd-45cb-a872-6cbe461880b4','c03f232d-4465-474e-a883-4138198514d0','ff05fee5-6564-4e5a-aa86-1c9380a1b55e')
                                        OR (c.kg_totales, c.arboles_registrados, c.kg_exportacion, c.kg_nacional)
                                           IS NOT DISTINCT FROM (b.kg_totales, b.arboles_registrados, b.kg_exportacion, b.kg_nacional)))) THEN
    RAISE EXCEPTION '215: alguna fila a borrar no es copia de su conservada';
  END IF;
  IF (SELECT (kg_totales, arboles_registrados) FROM public.produccion WHERE id = '7c96e175-6caa-49f6-988b-b648779f1840')
     IS DISTINCT FROM (2357.00::numeric, 599) THEN RAISE EXCEPTION '215: la fila de La Unión a conservar no es 2.357 kg / 599'; END IF;
  IF to_regclass('respaldos.backup_215_produccion_duplicados') IS NOT NULL THEN RAISE EXCEPTION '215: el respaldo ya existe'; END IF;
END $pre$;

-- 1. Respaldo (patrón 081: esquema respaldos, RLS sin políticas, sin grants)
CREATE TABLE respaldos.backup_215_produccion_duplicados AS
SELECT p.* FROM public.produccion p JOIN t215_borrar b USING (id);
ALTER TABLE respaldos.backup_215_produccion_duplicados ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON respaldos.backup_215_produccion_duplicados FROM PUBLIC, anon, authenticated;

-- 2. Borrado por id literal
DELETE FROM public.produccion p USING t215_borrar b WHERE p.id = b.id;

DO $post$
BEGIN
  IF (SELECT count(*) FROM public.produccion) <> 159 THEN RAISE EXCEPTION '215: se esperaban 159 filas después'; END IF;
  IF (SELECT count(*) FROM respaldos.backup_215_produccion_duplicados) <> 58 THEN RAISE EXCEPTION '215: el respaldo no tiene 58 filas'; END IF;
  IF EXISTS (SELECT 1 FROM public.produccion WHERE sublote_id IS NULL GROUP BY lote_id, ano, cosecha_tipo HAVING count(*) > 1) THEN
    RAISE EXCEPTION '215: sigue habiendo grupos con más de una fila de nivel lote'; END IF;
  IF (SELECT count(*) FROM public.produccion p JOIN t215_conservar c USING (id)) <> 56 THEN RAISE EXCEPTION '215: falta alguna fila conservada'; END IF;
  IF (SELECT count(*) FROM public.produccion WHERE lote_id = 'ccdd4075-6a24-4d19-b345-e21a47e6a81e' AND ano = 2025
        AND cosecha_tipo = 'Traviesa' AND sublote_id IS NULL AND kg_totales = 2357 AND arboles_registrados = 599) <> 1 THEN
    RAISE EXCEPTION '215: La Unión Traviesa 2025 no quedó en una fila de 2.357 kg'; END IF;
  IF EXISTS ((SELECT lote_id, ano, cosecha_tipo, kg_totales, arboles_registrados, nivel FROM public.v_esco_produccion
              EXCEPT SELECT * FROM t215_vista_antes)
             UNION ALL
             (SELECT * FROM t215_vista_antes
              EXCEPT SELECT lote_id, ano, cosecha_tipo, kg_totales, arboles_registrados, nivel FROM public.v_esco_produccion)) THEN
    RAISE EXCEPTION '215: v_esco_produccion cambió alguna fila';
  END IF;
  IF has_table_privilege('anon', 'respaldos.backup_215_produccion_duplicados', 'SELECT')
     OR has_table_privilege('authenticated', 'respaldos.backup_215_produccion_duplicados', 'SELECT') THEN
    RAISE EXCEPTION '215: el respaldo quedó legible desde el navegador'; END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción, con aprobación):
-- INSERT INTO public.produccion SELECT * FROM respaldos.backup_215_produccion_duplicados;
-- -- verificar 217 filas; luego, si se quiere:
-- DROP TABLE respaldos.backup_215_produccion_duplicados;
