// Migración 213 contra Postgres real (PGlite): subconsultas, ventanas, FULL/CROSS JOIN y el ORDER BY
// final de un UNION ALL. Aplica la 194 REAL, el catalogo() de la 212 y la 213 REAL, con RLS por actor.
//
// Paridad: cada SQL pasa por el validador (convertirSqlSeguro) y el ejecutor (esco_sql_consultar_v1), y
// el resultado se compara con el MISMO SQL corrido directo contra las vistas, con el mismo rol y actor.
// Datos 100 % sintéticos.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CATALOGO_HISTORICO as catalogo } from './fixtures/catalogoHistorico.ts';
import { convertirSqlSeguro } from '../utils/escoSql/consultaSegura.ts';
import type { CatalogoConsulta, ConsultaSegura } from '../utils/escoSql/contratoConsulta.ts';

const leer = (f: string) => readFileSync(new URL(`../sql/migrations/${f}`, import.meta.url), 'utf8');
const M194 = leer('194_esco_sql_ejecutor_compartido.sql');
const M212 = leer('212_esco_sql_vistas_cobertura.sql');
const M213 = leer('213_esco_sql_ejecutor_subconsultas_ventanas.sql');
const CATALOGO_212 = M212.match(/CREATE OR REPLACE FUNCTION esco_sql_privado\.catalogo\(\)[\s\S]*?\$catalogo\$;/)?.[0];

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const TIPO_SQL: Record<string, string> = {
  boolean: 'boolean', integer: 'integer', bigint: 'bigint', numeric: 'numeric', text: 'text', date: 'date',
  timestamptz: 'timestamptz', timestamp: 'timestamp', uuid: 'uuid', interval: 'interval',
};
const id = (v: string) => '"' + v.replace(/"/g, '""') + '"';
type Fila = Record<string, unknown>;
let db: PGlite;

async function comoActor<T>(uid: string, fn: (tx: Parameters<Parameters<PGlite['transaction']>[0]>[0]) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: uid, role: 'authenticated' })]);
    await tx.exec('set local role authenticated');
    return fn(tx);
  });
}
async function rpc(ir: ConsultaSegura, uid = A): Promise<Fila[]> {
  return comoActor(uid, async (tx) =>
    (await tx.query<{ r: { filas: Fila[] } }>('select public.esco_sql_consultar_v1($1::jsonb) r', [JSON.stringify(ir)])).rows[0].r.filas);
}
async function directo(sql: string, uid = A): Promise<Fila[]> {
  return comoActor(uid, async (tx) => (await tx.query<Fila>(sql)).rows);
}
// Compara por posición de columna: el nombre automático de una columna sin alias puede diferir, y el
// ejecutor devuelve objetos JSON (claves reordenadas), así que sus filas se leen en el orden de la IR.
const normal = (v: unknown) => (v === null ? null : Number.isNaN(Number(v)) ? v : Number(v));
const valores = (filas: Fila[], orden?: string[]) =>
  filas.map((f) => (orden ?? Object.keys(f)).map((k) => normal(f[k])));
function aliases(ir: ConsultaSegura): string[] {
  let q = ir.query;
  while (q.body.kind === 'union_all') q = q.body.left;
  return q.body.columns.map((c) => c.alias);
}

beforeAll(async () => {
  if (!CATALOGO_212) throw new Error('Fixture no encontró el catalogo() de la 212');
  db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claims',true)::jsonb->>'sub','')::uuid $$;
    grant usage on schema auth to authenticated,service_role; grant execute on function auth.uid() to authenticated,service_role;
    create function public.get_user_role() returns text language sql stable as $$ select 'Gerencia'::text $$;
    grant usage on schema public to anon,authenticated,service_role;
    create function public.esco_sql_lectura(text) returns jsonb language sql as $$select '{}'::jsonb$$;`);
  // La guarda de la 213 cuenta las 23 vistas de la 212: las vistas que agregan migraciones posteriores no van.
  for (const v of (catalogo as CatalogoConsulta).views.filter((v) => CATALOGO_212.includes(`"${v.name}"`))) {
    const t = id('qa_' + v.name);
    await db.exec(`create table ${t}(qa_owner uuid, ${v.columns.map((c) => id(c.name) + ' ' + TIPO_SQL[c.type]).join(',')});
      alter table ${t} enable row level security;
      create policy qa_actor on ${t} for select to authenticated using (qa_owner = auth.uid());
      grant select on ${t} to authenticated;
      create view public.${id(v.name)} with (security_invoker = true) as select ${v.columns.map((c) => id(c.name)).join(',')} from ${t};
      grant select on public.${id(v.name)} to authenticated;`);
  }
  await db.query(`insert into qa_v_esco_jornales(qa_owner,fecha,lote,jornales,costo) values
    ($1,'2026-10-01','Lote A',1,100),($1,'2026-10-02','Lote A',2,250),($1,'2026-10-03','Lote B',0.5,40),
    ($1,'2026-10-04','Lote C',3,300),($2,'2026-10-01','Lote Z',9,9000)`, [A, B]);
  await db.query(`insert into qa_v_esco_presupuesto(qa_owner,anio,negocio,categoria,monto_anual) values
    ($1,2026,'N','Insumos',1000),($1,2026,'N','Mano de obra',2000),($1,2026,'N','Sin gasto',50),($2,2026,'N','Ajeno',7)`, [A, B]);
  await db.query(`insert into qa_v_esco_gastos(qa_owner,fecha,valor,negocio,categoria) values
    ($1,'2026-10-01',300,'N','Insumos'),($1,'2026-10-02',2500,'N','Mano de obra'),($1,'2026-10-03',80,'N','Sin presupuesto'),
    ($2,'2026-10-01',5,'N','Ajeno')`, [A, B]);
  await db.exec(M194);
  await db.exec(CATALOGO_212);
  await db.exec(M213);
}, 60000);
afterAll(async () => { await db?.close(); });

const CASOS: [string, string][] = [
  ['subconsulta escalar', 'SELECT lote, jornales, (SELECT MAX(jornales) FROM v_esco_jornales) AS maximo FROM v_esco_jornales ORDER BY lote, jornales'],
  ['IN (subconsulta) sobre una CTE', 'WITH t AS (SELECT lote FROM v_esco_jornales WHERE jornales > 1) SELECT lote, SUM(costo) AS c FROM v_esco_jornales WHERE lote IN (SELECT lote FROM t) GROUP BY lote ORDER BY lote'],
  ['NOT IN (subconsulta)', "SELECT categoria FROM v_esco_presupuesto WHERE categoria NOT IN (SELECT categoria FROM v_esco_gastos WHERE categoria IS NOT NULL) ORDER BY categoria"],
  ['EXISTS', 'SELECT categoria FROM v_esco_presupuesto WHERE EXISTS (SELECT categoria FROM v_esco_gastos WHERE valor > 2000) ORDER BY categoria'],
  ['ventanas con partición, orden y conteo', 'SELECT lote, jornales, SUM(jornales) OVER (PARTITION BY lote) AS total_lote, ROW_NUMBER() OVER (ORDER BY jornales DESC, lote) AS n, COUNT(*) OVER () AS filas FROM v_esco_jornales ORDER BY lote, jornales'],
  ['participación con SUM(SUM()) OVER ()', 'SELECT lote, SUM(costo) AS c, ROUND(100.0 * SUM(costo) / SUM(SUM(costo)) OVER (), 2) AS pct FROM v_esco_jornales GROUP BY lote ORDER BY lote'],
  ['rank y dense_rank en ORDER BY', 'SELECT lote, SUM(costo) AS c, RANK() OVER (ORDER BY SUM(costo) DESC) AS r, DENSE_RANK() OVER (ORDER BY SUM(costo) DESC) AS d FROM v_esco_jornales GROUP BY lote ORDER BY RANK() OVER (ORDER BY SUM(costo) DESC), lote'],
  ['FULL JOIN presupuesto contra gasto', 'WITH p AS (SELECT categoria, SUM(monto_anual) AS pres FROM v_esco_presupuesto GROUP BY categoria), g AS (SELECT categoria, SUM(valor) AS gasto FROM v_esco_gastos GROUP BY categoria) SELECT COALESCE(p.categoria, g.categoria) AS categoria, p.pres, g.gasto FROM p FULL JOIN g ON p.categoria = g.categoria ORDER BY 1'],
  ['CROSS JOIN de dos totales', 'WITH b AS (SELECT SUM(monto_anual) AS pres FROM v_esco_presupuesto), g AS (SELECT SUM(valor) AS gasto FROM v_esco_gastos) SELECT b.pres, g.gasto, g.gasto - b.pres AS dif FROM b CROSS JOIN g'],
  ['UNION ALL con fila TOTAL y ORDER BY final', "SELECT lote, SUM(jornales) AS j FROM v_esco_jornales GROUP BY lote UNION ALL SELECT 'TOTAL', SUM(jornales) FROM v_esco_jornales ORDER BY j DESC, lote"],
  ['UNION ALL con nombres automáticos repetidos', "WITH b AS (SELECT lote, SUM(jornales) AS j, SUM(costo) AS c FROM v_esco_jornales GROUP BY lote) SELECT lote, j, c FROM b UNION ALL SELECT 'TOTAL', SUM(j), SUM(c) FROM b ORDER BY 2, 1"],
  ['cinco ramas de UNION ALL', "SELECT 'a' AS k, COUNT(*) AS n FROM v_esco_jornales UNION ALL SELECT 'b', COUNT(*) FROM v_esco_gastos UNION ALL SELECT 'c', COUNT(*) FROM v_esco_presupuesto UNION ALL SELECT 'd', COUNT(*) FROM v_esco_jornales WHERE jornales > 1 UNION ALL SELECT 'e', COUNT(*) FROM v_esco_gastos WHERE valor > 100 ORDER BY k"],
  ['LIMIT final de un UNION ALL', "SELECT lote, jornales FROM v_esco_jornales UNION ALL SELECT categoria, monto_anual FROM v_esco_presupuesto ORDER BY jornales DESC, lote LIMIT 3"],
];

describe('213 — el validador y el ejecutor dan lo mismo que el SQL directo', () => {
  it.each(CASOS)('%s', async (_n, sql) => {
    const ir = convertirSqlSeguro(sql);
    const [esperado, obtenido] = [await directo(sql), await rpc(ir)];
    expect(esperado.length).toBeGreaterThan(0);
    expect(valores(obtenido, aliases(ir))).toEqual(valores(esperado));
  });

  it('la RLS del actor aplica también dentro de la subconsulta', async () => {
    const ir = convertirSqlSeguro('SELECT (SELECT SUM(jornales) FROM v_esco_jornales) AS total, (SELECT COUNT(*) FROM v_esco_presupuesto) AS n');
    expect(valores(await rpc(ir, A), aliases(ir))).toEqual([[6.5, 3]]);
    expect(valores(await rpc(ir, B), aliases(ir))).toEqual([[9, 1]]);
  });
});

describe('213 — lo que sigue fuera del contrato', () => {
  it.each([
    ['subconsulta correlacionada', 'SELECT lote, (SELECT MAX(g.valor) FROM v_esco_gastos g WHERE g.categoria = j.lote) AS m FROM v_esco_jornales j'],
    ['ventana en WHERE', 'SELECT lote FROM v_esco_jornales WHERE ROW_NUMBER() OVER () = 1'],
    ['ventana en GROUP BY', 'SELECT lote FROM v_esco_jornales GROUP BY ROW_NUMBER() OVER ()'],
    ['ventana anidada', 'SELECT SUM(COUNT(*) OVER ()) OVER () AS x FROM v_esco_jornales'],
    ['función de ventana no admitida', 'SELECT LAG(jornales) OVER (ORDER BY fecha) AS x FROM v_esco_jornales'],
    ['subconsulta escalar de dos columnas', 'SELECT (SELECT lote, jornales FROM v_esco_jornales) AS x'],
    ['IN de dos columnas', 'SELECT lote FROM v_esco_jornales WHERE lote IN (SELECT lote, costo FROM v_esco_jornales)'],
    ['FULL JOIN con USING', 'SELECT a.lote FROM v_esco_jornales a FULL JOIN v_esco_jornales b USING (lote)'],
  ])('el validador rechaza: %s', (_n, sql) => {
    expect(() => convertirSqlSeguro(sql)).toThrow();
  });

  const base = (columns: unknown[], extra: Record<string, unknown> = {}) => ({
    version: 1, params: [],
    query: { with: [], body: { kind: 'select', distinct: false, columns, from: { kind: 'view', name: 'v_esco_jornales', alias: 'j' }, joins: [], groupBy: [], ...extra }, orderBy: [] },
  });
  const sub = (alias: string, expr: unknown) => ({
    with: [], body: { kind: 'select', distinct: false, columns: [{ alias: 'x', expr }], from: { kind: 'view', name: 'v_esco_gastos', alias }, joins: [], groupBy: [] }, orderBy: [],
  });
  const ventana = { kind: 'window', fn: 'count', args: [], star: true, partitionBy: [], orderBy: [] };
  it.each([
    ['IR correlacionada (la subconsulta nombra el alias de afuera)', base([{ alias: 'm', expr: { kind: 'scalar_subquery', query: sub('g', { kind: 'column', source: 'j', name: 'lote' }) } }])],
    ['IR con ventana en WHERE', base([{ alias: 'l', expr: { kind: 'column', source: 'j', name: 'lote' } }], { where: { kind: 'binary', op: '>', left: ventana, right: { kind: 'null' } } })],
    ['IR con función de ventana fuera de la lista', base([{ alias: 'w', expr: { ...ventana, fn: 'lag' } }])],
    ['IR con row_number con argumentos', base([{ alias: 'w', expr: { ...ventana, fn: 'row_number', star: false, args: [{ kind: 'column', source: 'j', name: 'lote' }] } }])],
    ['IR con marco de ventana (clave desconocida)', base([{ alias: 'w', expr: { ...ventana, frame: 'rows unbounded preceding' } }])],
    ['IR con join cross (tipo no admitido)', base([{ alias: 'l', expr: { kind: 'column', source: 'j', name: 'lote' } }], { joins: [{ type: 'cross', source: { kind: 'view', name: 'v_esco_gastos', alias: 'g' }, on: { kind: 'null' } }] })],
  ])('el ejecutor rechaza: %s', async (_n, ir) => {
    await expect(rpc(ir as unknown as ConsultaSegura)).rejects.toMatchObject({ code: '22023' });
  });
});
