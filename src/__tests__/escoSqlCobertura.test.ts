// Esco SQL ve todas las columnas de la app, o hay una razón escrita para que no vea alguna.
//
// Por qué: hasta diciembre de 2026 cada columna nueva se le enseñaba a Esco después de que una pregunta
// fallaba (la factura del gasto, el área del lote, quién registró). Esta prueba invierte el orden: monta el
// esquema de producción en PGlite, crea las vistas v_esco_* desde sus migraciones y le pregunta a
// Postgres qué columnas lee cada una. La que no lee nadie tiene que estar en columnasExcluidas.json.
//
// También corre aquí el cuerpo real de la migración 221 y comprueba los casos que la motivaron.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import catalogo from '../utils/escoSql/catalogoConsulta.json';
import excluidas from '../utils/escoSql/columnasExcluidas.json';
import { construirPrompt } from '../utils/escoSql/prompt.ts';
import esquema from './fixtures/esquemaPublico.json';

const DIR = new URL('../sql/migrations/', import.meta.url);
const VISTA = /CREATE (?:OR REPLACE )?VIEW public\.(v_esco_\w+) WITH \(security_invoker = true\) AS\n([\s\S]*?);[ \t]*\n/g;

/** Las vistas en el orden de sus migraciones: es lo mismo que correrlas, sin guardas ni permisos. */
function sentenciasDeVistas(): string[] {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .flatMap((f) => [...readFileSync(new URL(f, DIR), 'utf8').matchAll(VISTA)].map((m) => `CREATE OR REPLACE VIEW public.${m[1]} AS\n${m[2]}`));
}

const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
let db: PGlite;
const filas = async (sql: string) => (await db.query<Record<string, unknown>>(sql)).rows;

beforeAll(async () => {
  db = new PGlite();
  const ddl: string[] = [];
  for (const [tipo, valores] of Object.entries(esquema.enums)) ddl.push(`create type ${tipo} as enum (${valores.map((v) => `'${v.replace(/'/g, "''")}'`).join(', ')})`);
  for (const [tabla, columnas] of [...Object.entries(esquema.vistas), ...Object.entries(esquema.tablas)] as [string, Record<string, string>][]) {
    const llave = tabla in esquema.tablas && 'id' in columnas ? ', primary key (id)' : '';
    ddl.push(`create table public."${tabla}" (${Object.entries(columnas).map(([c, t]) => `"${c}" ${t}`).join(', ')}${llave})`);
  }
  await db.exec(ddl.join(';\n'));
  for (const s of sentenciasDeVistas()) await db.exec(s);
  await db.exec(`
    insert into usuarios (id, email, nombre_completo) values ('${u(1)}', 'persona@ejemplo.test', 'Persona Uno');
    insert into fin_negocios (id, nombre) values ('${u(2)}', 'Aguacate Hass');
    insert into fin_categorias_gastos (id, nombre) values ('${u(3)}', 'Insumos');
    insert into fin_conceptos_gastos (id, nombre, categoria_id) values ('${u(4)}', 'Abono', '${u(3)}'), ('${u(5)}', 'Transporte', '${u(3)}');
    insert into fin_presupuestos (id, anio, negocio_id, categoria_id, concepto_id, monto_anual) values ('${u(6)}', 2026, '${u(2)}', '${u(3)}', '${u(4)}', 1000);
    insert into fin_gastos (id, fecha, valor, nombre, negocio_id, categoria_id, concepto_id, estado, created_by, created_at) values
      ('${u(10)}', '2026-02-01', 600, 'Abono', '${u(2)}', '${u(3)}', '${u(4)}', 'Confirmado', '${u(1)}', '2026-02-02 02:00+00'),
      ('${u(11)}', '2026-08-01', 200, 'Flete', '${u(2)}', '${u(3)}', '${u(5)}', 'Confirmado', null, '2026-08-01 12:00+00'),
      ('${u(12)}', '2026-08-01', 999, 'Abono', '${u(2)}', '${u(3)}', '${u(4)}', 'Pendiente', null, '2026-08-01 12:00+00'),
      ('${u(13)}', '2025-08-01', 777, 'Abono', '${u(2)}', '${u(3)}', '${u(4)}', 'Confirmado', null, '2025-08-01 12:00+00');
    insert into fin_compradores (id, nombre) values ('${u(14)}', 'Comprador A');
    insert into fin_ingresos (id, fecha, valor, negocio_id, comprador_id, cliente) values ('${u(15)}', '2026-03-01', 50, '${u(2)}', '${u(14)}', '');
    insert into productos (id, nombre, categoria, unidad_medida, cantidad_actual, precio_unitario) values
      ('${u(20)}', 'Enmienda', 'Enmienda', 'Kilos', 100, 10), ('${u(21)}', 'Suficiente', 'Enmienda', 'Kilos', 500, 10);
    insert into aplicaciones (id, nombre_aplicacion, estado) values ('${u(22)}', 'Abierta', 'En ejecución'), ('${u(23)}', 'Vieja', 'Cerrada');
    insert into aplicaciones_mezclas (id, aplicacion_id, numero_mezcla) values ('${u(24)}', '${u(22)}', 1), ('${u(25)}', '${u(22)}', 2), ('${u(26)}', '${u(23)}', 1);
    insert into aplicaciones_productos (id, mezcla_id, producto_id, cantidad_total_necesaria, dosis_por_caneca, unidad_dosis) values
      ('${u(27)}', '${u(24)}', '${u(20)}', 300, 5, 'gramos'), ('${u(28)}', '${u(25)}', '${u(20)}', 200, 8, 'gramos'),
      ('${u(29)}', '${u(24)}', '${u(21)}', 50, 1, 'gramos'), ('${u(30)}', '${u(26)}', '${u(20)}', 9000, 1, 'gramos');
    insert into movimientos_diarios (id, aplicacion_id, fecha_movimiento) values ('${u(31)}', '${u(22)}', '2026-12-01');
    insert into movimientos_diarios_productos (id, movimiento_diario_id, producto_id, cantidad_utilizada) values ('${u(32)}', '${u(31)}', '${u(20)}', 150);
    insert into fin_transacciones_ganado (id, fecha, tipo, cantidad_cabezas, valor_total, es_hato, created_by) values
      ('${u(40)}', '2026-02-01', 'compra', 60, 600, false, '${u(1)}'), ('${u(41)}', '2026-05-01', 'compra', 20, 200, false, null), ('${u(42)}', '2026-05-01', 'venta', 3, 9, true, null);
    insert into gan_movimientos (id, tipo, estado, fecha, transaccion_ganado_id, novillos_delta, toros_delta) values ('${u(43)}', 'compra', 'confirmado', '2026-05-01', '${u(41)}', 20, 0);
    insert into lotes (id, nombre, activo) values ('${u(50)}', 'Lote A', true);
    insert into monitoreos (id, fecha_monitoreo, lote_id, sublote_id, arboles_monitoreados, arboles_afectados, floracion_cuaje, floracion_brotes) values
      ('${u(51)}', '2026-07-01', '${u(50)}', '${u(60)}', 20, 1, 5, 10), ('${u(52)}', '2026-07-01', '${u(50)}', '${u(60)}', 20, 2, 5, 10);
    insert into hato_animales (id, numero, sexo) values ('${u(70)}', 7, 'hembra');
    insert into hato_eventos (id, animal_id, tipo, fecha, sx_raw, cria_destino) values
      ('${u(71)}', '${u(70)}', 'parto', '2026-01-01', 'O+', 'muerta'), ('${u(72)}', '${u(70)}', 'parto', '2025-01-01', 'AV', null),
      ('${u(73)}', '${u(70)}', 'parto', '2024-01-01', 'AV', 'macho_vendido'), ('${u(74)}', '${u(70)}', 'servicio', '2025-04-01', 'O', null);
    insert into clima_lecturas (id, "timestamp", temp_c, lluvia_diaria_mm, lluvia_diaria_actualizada_en) values (1, now(), 18, 0, now() - interval '3 days');
  `);
}, 60_000);

afterAll(async () => { await db?.close(); });

describe('toda columna de la app es visible para Esco o tiene una razón escrita', () => {
  it('no hay columnas nuevas sin decidir', async () => {
    const leidas = new Set((await filas(`
      select distinct b.relname || '.' || a.attname as c
        from pg_rewrite r join pg_class v on v.oid = r.ev_class
        join pg_depend d on d.objid = r.oid and d.classid = 'pg_rewrite'::regclass and d.refobjsubid > 0
        join pg_class b on b.oid = d.refobjid
        join pg_attribute a on a.attrelid = b.oid and a.attnum = d.refobjsubid
       where v.relname like 'v_esco_%'`)).map((f) => String(f.c)));
    const sinDecidir = Object.entries(esquema.tablas as Record<string, Record<string, string>>)
      .filter(([tabla]) => !(tabla in excluidas.tablas))
      .flatMap(([tabla, columnas]) => Object.keys(columnas).map((c) => [`${tabla}.${c}`, c] as const))
      .filter(([ruta, c]) => !leidas.has(ruta) && !(ruta in excluidas.columnas) && !(c in excluidas.nombres))
      .map(([ruta]) => ruta);
    expect(sinDecidir, 'Agrega la columna a una vista v_esco_* o a columnasExcluidas.json con su razón').toEqual([]);
  });

  it('cada exclusión existe en el esquema y trae su razón', () => {
    const tablas = esquema.tablas as Record<string, Record<string, string>>;
    for (const [t, razon] of Object.entries(excluidas.tablas)) { expect(tablas[t], t).toBeDefined(); expect(razon.length, t).toBeGreaterThan(10); }
    for (const [ruta, razon] of Object.entries(excluidas.columnas)) {
      const [t, c] = ruta.split('.');
      expect(tablas[t]?.[c], ruta).toBeDefined();
      expect(razon.length, ruta).toBeGreaterThan(10);
    }
  });

  it('cada columna del catálogo existe en su vista con ese tipo', async () => {
    const vivas = new Map((await filas(`select c.relname || '.' || a.attname as c, format_type(a.atttypid, a.atttypmod) as t from pg_class c join pg_attribute a on a.attrelid = c.oid where c.relname like 'v_esco_%' and a.attnum > 0`)).map((f) => [f.c, f.t]));
    for (const v of catalogo.views) for (const c of v.columns) expect(vivas.get(`${v.name}.${c.name}`), `${v.name}.${c.name}`).toBe(c.sql_type);
  });

  it('ninguna vista expone correos, cédulas, salarios ni cuentas', () => {
    const nombres = catalogo.views.flatMap((v) => v.columns.map((c) => c.name));
    expect(nombres.filter((n) => /email|correo|cedula|salario|cuenta|telefono|nit$|usuario_id/.test(n))).toEqual([]);
  });

  it('las instrucciones no pasan de 30.000 caracteres (tope aprobado por Santiago, 2026-12-22)', () => {
    expect(construirPrompt('2026-12-23', { pyg: true }).length).toBeLessThanOrEqual(30_000);
  });
});

describe('221 · los casos que la motivaron', () => {
  it('dice quién registró un gasto, con el día de Bogotá, y no inventa autor', async () => {
    expect(await filas(`select nombre, registrado_por, registrado_en::text as dia from v_esco_gastos where fecha >= '2026-01-01' order by fecha`)).toEqual([
      { nombre: 'Abono', registrado_por: 'Persona Uno', dia: '2026-02-01' },
      { nombre: 'Flete', registrado_por: null, dia: '2026-08-01' },
    ]);
  });

  it('el comprador sale de fin_compradores cuando cliente está vacío', async () => {
    expect(await filas(`select cliente from v_esco_ingresos where origen = 'fin_ingresos'`)).toEqual([{ cliente: 'Comprador A' }]);
  });

  it('las compras de ganado cuentan aunque no tengan movimiento de potrero, y sin el hato', async () => {
    expect(await filas(`select cabezas, movimiento_registrado as m from v_esco_ganado_transacciones order by fecha`)).toEqual([{ cabezas: 60, m: false }, { cabezas: 20, m: true }]);
  });

  it('ejecución del presupuesto: incluye el rubro sin presupuesto, excluye pendientes y años sin presupuesto', async () => {
    expect(await filas(`select anio, concepto, monto_anual::float8 m, ejecutado::float8 e, ejecucion_pct::float8 p, ejecutado_t1::float8 t1, ejecutado_t3::float8 t3, tiene_presupuesto t from v_esco_presupuesto_ejecucion order by concepto`)).toEqual([
      { anio: 2026, concepto: 'Abono', m: 1000, e: 600, p: 60, t1: 600, t3: 0, t: true },
      { anio: 2026, concepto: 'Transporte', m: null, e: 200, p: null, t1: 0, t3: 200, t: false },
    ]);
  });

  it('faltante: suma las mezclas, descuenta lo usado e ignora las aplicaciones cerradas', async () => {
    expect(await filas(`select producto, cantidad_planeada::float8 p, cantidad_pendiente::float8 q, faltante::float8 f, costo_estimado::float8 c from v_esco_insumos_faltantes order by producto`)).toEqual([
      { producto: 'Enmienda', p: 500, q: 350, f: 250, c: 2500 },
      { producto: 'Suficiente', p: 50, q: 50, f: 0, c: 0 },
    ]);
  });

  it('la floración no se multiplica por las filas de plaga', async () => {
    expect(await filas(`select arboles_monitoreados a, arboles_con_cuaje c, cuaje_pct::float8 p from v_esco_floracion`)).toEqual([{ a: 20, c: 5, p: 25 }]);
  });

  it('el sexo de la cría sale del parto; el destino registrado manda sobre la planilla', async () => {
    expect((await filas(`select cria_sexo from v_esco_hato_eventos order by fecha desc`)).map((f) => f.cria_sexo)).toEqual(['macho', null, 'hembra', 'macho']);
  });

  it('clima de hoy: un contador congelado es sin dato, no 0 mm', async () => {
    expect(await filas(`select lluvia_mm_hoy l, temp_c_actual::float8 t from v_esco_clima_hoy`)).toEqual([{ l: null, t: 18 }]);
  });
});
