// Repite las últimas N preguntas reales del chat con el motor de ESTE checkout y deja, por pregunta, la
// respuesta que Esco dio ese día y la nueva. No califica: quien lo corre contrasta las dos con las tablas.
//
//   node --experimental-transform-types scripts/esco-sql-eval/repetir-chat.mts --dir <carpeta FUERA del repo>
//        [--n 15] [--max-usd 1.5] [--tag despues]
//
// Fiel a producción: mismo modelo, revisión encendida, aviso de cobertura, P&G, historial real de la
// conversación, «hoy» = el día en que se hizo la pregunta, y el mismo validador (convertirSqlSeguro). Dos
// diferencias: la consulta validada corre como SQL de solo lectura y no por la RPC, y los datos son los de ahora.
//
// Privacidad: el repo es público. Preguntas y respuestas solo se escriben en --dir.
import { execFile } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { crearClienteOpenRouter } from '../../src/utils/esco2/llm.ts';
import { convertirSqlSeguro } from '../../src/utils/escoSql/consultaSegura.ts';
import { construirHistorialSql } from '../../src/utils/escoSql/historial.ts';
import { ErrorSql, responderPregunta } from '../../src/utils/escoSql/loop.ts';
import { ejecutorPygSupabase, type ClienteTablas } from '../../supabase/functions/esco-consultas/manejadorSql.ts';

type Fila = Record<string, unknown>;
const REPO = resolve(import.meta.dirname, '..', '..');
const sh = promisify(execFile);
const arg = (nombre: string, defecto?: string) => {
  const i = process.argv.indexOf(`--${nombre}`);
  return i >= 0 ? process.argv[i + 1] : defecto;
};
const DIR = resolve(arg('dir') ?? '');
if (!arg('dir') || DIR === REPO || DIR.startsWith(REPO + sep)) throw new Error('--dir es obligatorio y va fuera del repo: es público');
const N = Number(arg('n', '15'));
const MAX_USD = Number(arg('max-usd', '1.5'));

const env = [join(REPO, '.env.local'), '/Users/santiagoforero/Codigo/Escociaos/.env.local'].find(existsSync);
const llave = env && /^OPENROUTER_API_KEY=(.*)$/m.exec(readFileSync(env, 'utf8'))?.[1]?.trim().replace(/^["']|["']$/g, '');
if (!llave) throw new Error('falta OPENROUTER_API_KEY');
const llm = crearClienteOpenRouter(llave, fetch, 'Esco SQL eval');

/** Solo lectura: el rol de esta herramienta no puede escribir. */
async function leer(query: string): Promise<Fila[]> {
  const { stdout } = await sh('composio', ['execute', 'SUPABASE_RUN_READ_ONLY_QUERY', '--account', 'escocia-os', '-d', JSON.stringify({ ref: 'ywhtjwawnkeqlwxbvgup', query })], { maxBuffer: 64 * 1024 * 1024, cwd: '/tmp' })
    .catch((e: { stdout?: string }) => ({ stdout: e.stdout ?? '' }));
  let d: { successful?: boolean; error?: unknown; storedInFile?: boolean; outputFilePath?: string; data?: { result?: Fila[]; message?: string } };
  try { d = JSON.parse(stdout); } catch { throw new ErrorSql(`respuesta no JSON de la base: ${stdout.slice(0, 200)}`); }
  // Un resultado grande no viene en la respuesta: Composio lo deja en un archivo.
  if (d.storedInFile && d.outputFilePath) d = JSON.parse(readFileSync(d.outputFilePath, 'utf8'));
  if (!d.successful) throw new ErrorSql(String(d.error ?? d.data?.message ?? 'error').replace(/^Bad request: Failed to run sql query: /, '').split('\nLINE')[0].slice(0, 600));
  return d.data?.result ?? [];
}

let rechazos = 0;
async function ejecutarSql(sql: string) {
  try { convertirSqlSeguro(sql); } catch (e) { rechazos++; throw new ErrorSql((e as { codigo?: string }).codigo ?? 'sql_invalido', '22023'); }
  const filas = await leer(`select * from (${sql.trim().replace(/[\s;]+$/, '')}\n) q limit 501`);
  return { filas: filas.slice(0, 500), n_filas: Math.min(filas.length, 500), truncado: filas.length > 500 };
}

const lit = (v: unknown) => (typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
/** Lo mínimo de PostgREST que usa el ejecutor del P&G, sobre la misma lectura. */
const tablas = {
  from: (tabla: string) => ({
    select(columnas: string) {
      const donde: string[] = [];
      let limite = '';
      const q = {
        eq: (c: string, v: unknown) => (donde.push(`${c} = ${lit(v)}`), q),
        gte: (c: string, v: unknown) => (donde.push(`${c} >= ${lit(v)}`), q),
        lte: (c: string, v: unknown) => (donde.push(`${c} <= ${lit(v)}`), q),
        order: () => q,
        range: (a: number, b: number) => ((limite = `limit ${b - a + 1} offset ${a}`), q),
        then: (ok: (v: unknown) => unknown, mal?: (e: unknown) => unknown) =>
          leer(`select ${columnas} from public.${tabla} ${donde.length ? `where ${donde.join(' and ')}` : ''} order by id ${limite}`).then((data) => ({ data, error: null })).then(ok, mal),
      };
      return q;
    },
  }),
} as unknown as ClienteTablas;

const preguntas = await leer(`select id, conversation_id, content, to_char(created_at at time zone 'America/Bogota', 'YYYY-MM-DD') as hoy, created_at::text as cuando
  from chat_messages where role = 'user' and metadata->>'motor' = 'sql' order by created_at desc limit ${N}`);
preguntas.reverse();
const convs = [...new Set(preguntas.map((p) => lit(p.conversation_id)))].join(', ');
const mensajes = await leer(`select id, conversation_id, role, content, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_at,
  jsonb_build_object('motor', metadata->'motor', 'consultas', metadata->'consultas') as metadata
  from chat_messages where conversation_id in (${convs}) and metadata->>'motor' = 'sql' order by created_at, id`);

mkdirSync(DIR, { recursive: true });
const salida = join(DIR, `resultados-${arg('tag', 'despues')}.jsonl`);
writeFileSync(salida, '');
let gasto = 0;
for (const [i, p] of preguntas.entries()) {
  if (gasto > MAX_USD) { console.log(`tope de gasto en la ${i + 1}`); break; }
  const deConv = mensajes.filter((m) => m.conversation_id === p.conversation_id);
  const pos = deConv.findIndex((m) => m.id === p.id);
  const antes = deConv.slice(pos + 1).find((m) => m.role === 'assistant');
  const inicio = Date.now();
  const rechazosAntes = rechazos;
  const base = { n: i + 1, hoy: p.hoy, pregunta: p.content, antes: { respuesta: antes?.content ?? null, consultas: (antes?.metadata as { consultas?: { sql?: string }[] } | undefined)?.consultas?.map((c) => c.sql) ?? [] } };
  try {
    const r = await responderPregunta({
      pregunta: String(p.content), historial: construirHistorialSql(deConv.slice(0, pos)), llm, ejecutarSql,
      ejecutarPyg: ejecutorPygSupabase(tablas), hoy: String(p.hoy), revision: true, cobertura: true,
    });
    gasto += r.uso.costoUsd ?? 0;
    appendFileSync(salida, JSON.stringify({ ...base, despues: { respuesta: r.respuesta, bloques: r.bloques, consultas: r.consultas.map((c) => ({ sql: c.sql, n_filas: c.n_filas, error: c.error })) }, rechazos: rechazos - rechazosAntes, uso: r.uso, ms: Date.now() - inicio }) + '\n');
    console.log(`${i + 1}/${preguntas.length} · ${r.consultas.length} consultas · USD ${gasto.toFixed(3)}`);
  } catch (e) {
    appendFileSync(salida, JSON.stringify({ ...base, error_runner: String((e as Error)?.message ?? e).slice(0, 300) }) + '\n');
    console.log(`${i + 1}/${preguntas.length} · ERROR ${String((e as Error)?.message ?? e).slice(0, 120)}`);
  }
}
console.log(`listo: ${salida} · USD ${gasto.toFixed(3)} · rechazos del validador ${rechazos}`);
