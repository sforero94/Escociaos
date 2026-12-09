// Genera el cuerpo de esco_sql_privado.catalogo() en la migración de catálogo vigente desde
// src/utils/escoSql/catalogoConsulta.json. Con --check falla si no coinciden (lo usa la prueba
// escoSqlCatalogoSincronia). Una migración aplicada no se regenera: cuando cambie el catálogo,
// escribe una migración nueva con los marcadores y apunta MIGRACION aquí.
import { readFileSync, writeFileSync } from 'node:fs';
export const MIGRACION = '211_esco_sql_catalogo_ultima_ronda_lote.sql';
const catalogo = JSON.parse(readFileSync(new URL('../../src/utils/escoSql/catalogoConsulta.json', import.meta.url), 'utf8'));
const ruta = new URL(`../../src/sql/migrations/${MIGRACION}`, import.meta.url);
const sql = readFileSync(ruta, 'utf8');
const literal = JSON.stringify(catalogo).replaceAll("'", "''");
const generado = sql.replace(/-- CATALOGO_GENERADO_INICIO[\s\S]*?-- CATALOGO_GENERADO_FIN/, `-- CATALOGO_GENERADO_INICIO\nSELECT '${literal}'::jsonb;\n-- CATALOGO_GENERADO_FIN`);
if (process.argv.includes('--check')) {
  if (generado !== sql) { console.error(`El catálogo SQL de ${MIGRACION} no coincide con catalogoConsulta.json`); process.exit(1); }
} else writeFileSync(ruta, generado);
