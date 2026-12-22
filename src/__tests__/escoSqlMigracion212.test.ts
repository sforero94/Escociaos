// Migración 212 contra Postgres real (PGlite): las 9 vistas nuevas de Esco SQL y la cría en v_esco_hato_eventos.
// El SQL de las vistas se EXTRAE del archivo de la migración. Datos 100 % sintéticos.
//
// Lo que importa:
//   * v_esco_aplicaciones_lotes no multiplica totales (varias filas de cálculo y varios movimientos por lote).
//   * Cada columna del catálogo del compilador existe en su vista, con el mismo nombre (paridad catálogo ↔ SQL).
//   * v_esco_hato_eventos conserva las 10 columnas de la 195 en el mismo orden (CREATE OR REPLACE lo exige).
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import catalogo from '../utils/escoSql/catalogoConsulta.json';

const M212 = readFileSync(new URL('../sql/migrations/212_esco_sql_vistas_cobertura.sql', import.meta.url), 'utf8');
const M195 = readFileSync(new URL('../sql/migrations/195_esco_sql_hato_monitoreo_vistas.sql', import.meta.url), 'utf8');

const NUEVAS = [
  'v_esco_aplicaciones_diario', 'v_esco_aplicaciones_lotes', 'v_esco_compras', 'v_esco_ganado_inventario',
  'v_esco_ganado_movimientos', 'v_esco_ganado_pesos', 'v_esco_insumos_movimientos', 'v_esco_presupuesto', 'v_esco_tareas',
];

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

const ESQUEMA = `
create table fin_negocios (id uuid primary key, nombre text);
create table fin_categorias_gastos (id uuid primary key, nombre text);
create table fin_conceptos_gastos (id uuid primary key, nombre text, categoria_id uuid);
create table fin_presupuestos (id uuid primary key, anio int, negocio_id uuid, categoria_id uuid, concepto_id uuid, monto_anual numeric(15,2));
create table productos (id uuid primary key, nombre text, categoria text, precio_unitario numeric);
create table compras (id uuid primary key, fecha_compra date, producto_id uuid, cantidad numeric(12,2), unidad text,
  costo_unitario numeric(12,2), costo_total numeric(12,2), proveedor text, numero_factura text);
create table aplicaciones (id uuid primary key, nombre_aplicacion text, tipo_aplicacion text, estado text, tarea_id uuid);
create table movimientos_inventario (id uuid primary key, fecha_movimiento date, producto_id uuid, tipo_movimiento text,
  cantidad numeric(12,2), unidad text, saldo_anterior numeric(12,2), saldo_nuevo numeric(12,2), valor_movimiento numeric(12,2),
  aplicacion_id uuid, factura text, provisional boolean);
create table lotes (id uuid primary key, nombre text);
create table aplicaciones_lotes (id uuid primary key, aplicacion_id uuid, lote_id uuid, total_arboles int,
  calibracion_litros_arbol numeric(10,4), tamano_caneca int, created_at timestamptz);
create table aplicaciones_calculos (id uuid primary key, aplicacion_id uuid, lote_id uuid, numero_canecas numeric,
  kilos_totales numeric, litros_mezcla numeric);
create table movimientos_diarios (id uuid primary key, aplicacion_id uuid, lote_id uuid, lote_nombre text,
  fecha_movimiento date, numero_canecas numeric, numero_bultos numeric);
create table movimientos_diarios_productos (id uuid primary key, movimiento_diario_id uuid, producto_id uuid,
  producto_nombre text, cantidad_utilizada numeric, unidad text);
create table registros_trabajo (id uuid primary key, tarea_id uuid, lote_id uuid, fraccion_jornal numeric, costo_jornal numeric);
create table tipos_tareas (id uuid primary key, nombre text);
create table tareas (id uuid primary key, codigo_tarea text, nombre text, tipo_tarea_id uuid, estado text, prioridad text,
  fecha_estimada_inicio date, fecha_estimada_fin date, fecha_inicio_real date, fecha_fin_real date,
  jornales_estimados numeric, lote_id uuid, lote_ids uuid[]);
create table gan_fincas (id uuid primary key, nombre text);
create table gan_lotes (id uuid primary key, nombre text);
create table gan_potreros (id uuid primary key, nombre text, finca_id uuid, lote_id uuid, etapa text, activo boolean);
create table gan_inventario (potrero_id uuid primary key, novillos int, toros int);
create table gan_pesos_historico (id uuid primary key, potrero_id uuid, fecha date, peso_promedio_kg numeric(7,1), created_at timestamptz);
create table gan_movimientos (id uuid primary key, fecha date, tipo text, estado text, potrero_origen_id uuid,
  potrero_destino_id uuid, novillos_delta int, toros_delta int, peso_promedio_kg numeric(7,1), grupo_id uuid,
  transaccion_ganado_id uuid);
create table hato_animales (id uuid primary key, numero int, nombre text, estado text);
create table hato_toros (id uuid primary key, nombre text);
create table hato_eventos (id uuid primary key, animal_id uuid, tipo text, fecha date, fecha_confianza text,
  tipo_servicio text, toro_id uuid, fuente text, cria_destino text, cria_id uuid);
`;

/** Las sentencias de vistas de la 212 (secciones 1 a 6), sin REVOKE/GRANT: PGlite no tiene anon ni authenticated. */
function cuerpoVistas(): string {
  const ini = M212.indexOf('-- 1. Presupuesto');
  const fin = M212.indexOf('-- Mismos permisos');
  if (ini < 0 || fin < 0) throw new Error('no encontré las secciones de vistas de la 212');
  return M212.slice(ini, fin);
}

const DATOS = `
insert into fin_negocios values ('${u(1)}', 'Aguacate Hass');
insert into fin_categorias_gastos values ('${u(2)}', 'Impuestos'), ('${u(3)}', 'Control de Plagas');
insert into fin_conceptos_gastos values ('${u(4)}', 'Predial', '${u(2)}');
insert into fin_presupuestos values
  ('${u(5)}', 2026, '${u(1)}', null, '${u(4)}', 1200000),
  ('${u(6)}', 2026, '${u(1)}', '${u(3)}', null, 500000);
insert into productos values ('${u(10)}', 'Fungicida A', 'Fungicida', 1000), ('${u(11)}', 'Abono B', 'Fertilizante', 200);
insert into lotes values ('${u(20)}', '1. Lote Uno'), ('${u(21)}', '2. Lote Dos');
insert into aplicaciones values ('${u(30)}', 'Fumigación prueba', 'Fumigación', 'En ejecución', '${u(40)}');
-- Dos filas de cálculo para el lote 1 (dos mezclas) y una para el lote 2.
insert into aplicaciones_calculos values
  ('${u(31)}', '${u(30)}', '${u(20)}', 4, 0, 800), ('${u(32)}', '${u(30)}', '${u(20)}', 2, 0, 400),
  ('${u(33)}', '${u(30)}', '${u(21)}', 3, 0, 600);
insert into aplicaciones_lotes values
  ('${u(34)}', '${u(30)}', '${u(20)}', 100, 2, 200, '2026-01-01'), ('${u(35)}', '${u(30)}', '${u(20)}', 120, 2, 200, '2026-02-01');
-- Dos días en el lote 1, uno en el lote 2; cada día con dos productos.
insert into movimientos_diarios values
  ('${u(50)}', '${u(30)}', '${u(20)}', null, '2026-03-02', 3, null),
  ('${u(51)}', '${u(30)}', '${u(20)}', null, '2026-03-03', 2, null),
  ('${u(52)}', '${u(30)}', '${u(21)}', 'Lote Dos (texto)', '2026-03-04', 3, null);
insert into movimientos_diarios_productos values
  ('${u(60)}', '${u(50)}', '${u(10)}', 'Fungicida A', 2, 'Litros'), ('${u(61)}', '${u(50)}', '${u(11)}', 'Abono B', 10, 'Kilos'),
  ('${u(62)}', '${u(51)}', '${u(10)}', 'Fungicida A', 1, 'Litros'), ('${u(63)}', '${u(51)}', '${u(11)}', 'Abono B', 5, 'Kilos'),
  ('${u(64)}', '${u(52)}', '${u(10)}', 'Fungicida A', 3, 'Litros'), ('${u(65)}', '${u(52)}', null, 'Sin catálogo', 1, 'Litros');
insert into tipos_tareas values ('${u(41)}', 'Fumigación foliar');
insert into tareas values ('${u(40)}', 'T-1', 'Fumigar', '${u(41)}', 'En Proceso', 'Alta', '2026-03-01', '2026-03-07', '2026-03-02',
  null, 5, '${u(20)}', array['${u(20)}'::uuid, '${u(21)}'::uuid]);
insert into registros_trabajo values
  ('${u(70)}', '${u(40)}', '${u(20)}', 1, 60000), ('${u(71)}', '${u(40)}', '${u(20)}', 0.5, 30000),
  ('${u(72)}', '${u(40)}', '${u(21)}', 1, 60000);
insert into movimientos_inventario values
  ('${u(80)}', '2026-03-02', '${u(10)}', 'Salida por Aplicación', 2, 'Litros', 10, 8, 2000, '${u(30)}', null, false);
insert into compras values ('${u(81)}', '2026-02-01', '${u(10)}', 10, 'Litros', 1000, 10000, 'Proveedor', 'F-1');
insert into gan_fincas values ('${u(90)}', 'Escocia');
insert into gan_lotes values ('${u(91)}', 'Lote ceba');
insert into gan_potreros values ('${u(92)}', 'Potrero 1', '${u(90)}', '${u(91)}', 'ceba', true),
  ('${u(93)}', 'Potrero 2', '${u(90)}', '${u(91)}', null, true);
insert into gan_inventario values ('${u(92)}', 10, 2), ('${u(93)}', 5, 0);
insert into gan_pesos_historico values ('${u(94)}', '${u(92)}', '2026-01-01', 300, '2026-01-01'),
  ('${u(95)}', '${u(92)}', '2026-03-01', 350, '2026-03-01');
insert into gan_movimientos values
  ('${u(96)}', '2026-03-01', 'compra', 'confirmado', null, '${u(92)}', 10, 2, 350, null, null),
  ('${u(97)}', '2026-03-05', 'traslado_salida', 'confirmado', '${u(92)}', null, -3, 0, null, '${u(99)}', null),
  ('${u(98)}', '2026-03-05', 'traslado_entrada', 'confirmado', null, '${u(93)}', 3, 0, null, '${u(99)}', null);
insert into hato_animales values ('${u(100)}', 15, 'Venus', 'activa'), ('${u(101)}', 801, null, 'activa');
insert into hato_eventos values
  ('${u(102)}', '${u(100)}', 'parto', '2026-02-01', 'exacta', null, null, 'chequeo', 'retenida', '${u(101)}'),
  ('${u(103)}', '${u(100)}', 'servicio', '2025-05-01', 'exacta', 'monta', null, 'chequeo', null, null);
`;

let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(ESQUEMA);
  await db.exec(cuerpoVistas());
  await db.exec(DATOS);
}, 30_000);

afterAll(async () => {
  await db?.close();
});

describe('212 · contrato del archivo', () => {
  it('está marcada ESCRITA, SIN APLICAR y crea las 9 vistas nuevas con security_invoker', () => {
    expect(M212).toMatch(/^-- ESCRITA, SIN APLICAR\./m);
    const creadas = [...M212.matchAll(/CREATE VIEW public\.(v_esco_\w+) WITH \(security_invoker = true\)/g)].map((m) => m[1]).sort();
    expect(creadas).toEqual(NUEVAS);
    expect(M212).toMatch(/CREATE OR REPLACE VIEW public\.v_esco_hato_eventos WITH \(security_invoker = true\)/);
    const codigo = M212.split('\n').filter((l) => !l.trimStart().startsWith('--')).join('\n');
    expect(codigo).not.toMatch(/DROP VIEW/i);
  });

  it('quita el acceso de anon y da SELECT a authenticated en las 10 vistas que toca', () => {
    const revoke = /REVOKE ALL ON ([\s\S]*?)\s+FROM PUBLIC, anon;/.exec(M212)?.[1] ?? '';
    const grant = /GRANT SELECT ON ([\s\S]*?)\s+TO authenticated, service_role;/.exec(M212)?.[1] ?? '';
    for (const v of [...NUEVAS, 'v_esco_hato_eventos']) {
      expect(revoke).toContain(`public.${v}`);
      expect(grant).toContain(`public.${v}`);
    }
  });

  it('las guardas exigen 14 vistas antes, 23 después y el catálogo de la 211', () => {
    expect(M212).toMatch(/LIKE 'v\\_esco\\_%'\) <> 14/);
    expect(M212).toMatch(/LIKE 'v\\_esco\\_%'\) <> 23/);
    expect(M212).toContain("'d4b9e47f8ec0e686ddc69252fb4e691d'");
  });

  it('el catálogo del compilador conserva las vistas de la 212 (37 en total desde la 221)', () => {
    expect(catalogo.views).toHaveLength(37);
    for (const v of NUEVAS) expect(catalogo.views.map((x) => x.name)).toContain(v);
  });
});

describe('212 · vistas contra Postgres', () => {
  it('cada columna del catálogo existe en su vista, en el mismo orden', async () => {
    for (const v of [...NUEVAS, 'v_esco_hato_eventos']) {
      const r = await db.query<{ column_name: string }>(
        `select column_name from information_schema.columns where table_name = $1 order by ordinal_position`, [v]);
      const cat = catalogo.views.find((x) => x.name === v);
      expect(cat, v).toBeDefined();
      // La 216 y la 221 agregan columnas AL FINAL; aquí solo corre el cuerpo de la 212.
      expect(r.rows.length, v).toBeGreaterThan(0);
      expect(cat!.columns.map((c) => c.name).slice(0, r.rows.length)).toEqual(r.rows.map((x) => x.column_name));
    }
  });

  it('v_esco_hato_eventos conserva las 10 columnas de la 195 en el mismo orden y agrega la cría', async () => {
    const cuerpo195 = /CREATE VIEW public\.v_esco_hato_eventos WITH[\s\S]*?FROM/.exec(M195)![0];
    const de195 = [...cuerpo195.matchAll(/(?:AS\s+(\w+)|[a-z]\.(\w+))\s*(?:,|\n\s*FROM)/g)].map((m) => m[1] ?? m[2]);
    expect(de195).toHaveLength(10);
    const r = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns where table_name = 'v_esco_hato_eventos' order by ordinal_position`);
    const cols = r.rows.map((x) => x.column_name);
    expect(cols.slice(0, 10)).toEqual(de195);
    expect(cols.slice(10)).toEqual(['cria_destino', 'cria_chapeta', 'cria_estado']);
    const parto = await db.query<{ cria_destino: string; cria_chapeta: number }>(
      `select cria_destino, cria_chapeta from v_esco_hato_eventos where tipo = 'parto'`);
    expect(parto.rows).toEqual([{ cria_destino: 'retenida', cria_chapeta: 801 }]);
  });

  it('aplicaciones por lote: no multiplica canecas, costos ni jornales', async () => {
    const r = await db.query<Record<string, unknown>>(
      `select lote, total_arboles, canecas_planeadas::float8 cp, litros_mezcla_planeados::float8 lp,
              canecas_aplicadas::float8 ca, costo_insumos::float8 ci, jornales::float8 j, costo_mano_obra::float8 mo,
              primera_fecha_real::text pf, ultima_fecha_real::text uf
         from v_esco_aplicaciones_lotes order by lote`);
    expect(r.rows).toEqual([
      // lote 1: plan 4+2 canecas; real 3+2; insumos (2·1000+10·200)+(1·1000+5·200) = 6000; 1,5 jornales.
      { lote: '1. Lote Uno', total_arboles: 120, cp: 6, lp: 1200, ca: 5, ci: 6000, j: 1.5, mo: 90000, pf: '2026-03-02', uf: '2026-03-03' },
      // lote 2: el producto sin catálogo no tiene precio y no suma; 1 jornal.
      { lote: '2. Lote Dos', total_arboles: null, cp: 3, lp: 600, ca: 3, ci: 3000, j: 1, mo: 60000, pf: '2026-03-04', uf: '2026-03-04' },
    ]);
  });

  it('aplicaciones diario: una fila por día y producto, con el nombre de respaldo', async () => {
    const r = await db.query<{ n: number; costo: number; sin_precio: number }>(
      `select count(*)::int n, sum(costo)::float8 costo, count(*) filter (where costo is null)::int sin_precio from v_esco_aplicaciones_diario`);
    expect(r.rows[0]).toEqual({ n: 6, costo: 9000, sin_precio: 1 });
    const t = await db.query<{ lote: string; producto: string }>(
      `select lote, producto from v_esco_aplicaciones_diario where producto_id is null`);
    expect(t.rows).toEqual([{ lote: '2. Lote Dos', producto: 'Sin catálogo' }]);
  });

  it('presupuesto: la categoría cae a la del concepto cuando la fila no la trae', async () => {
    const r = await db.query<{ categoria: string; concepto: string | null }>(
      `select categoria, concepto from v_esco_presupuesto order by categoria`);
    expect(r.rows).toEqual([
      { categoria: 'Control de Plagas', concepto: null },
      { categoria: 'Impuestos', concepto: 'Predial' },
    ]);
  });

  it('tareas: lotes sin repetir y jornales registrados de la tarea', async () => {
    const r = await db.query<{ lotes: string; j: number }>(`select lotes, jornales_registrados::float8 j from v_esco_tareas`);
    expect(r.rows).toEqual([{ lotes: '1. Lote Uno, 2. Lote Dos', j: 2.5 }]);
  });

  it('ganado: inventario con último peso; el traslado no es cambio real', async () => {
    const inv = await db.query<{ potrero: string; cabezas: number; ultimo_peso_kg: string | null; etapa: string | null }>(
      `select potrero, cabezas, ultimo_peso_kg::text, etapa from v_esco_ganado_inventario order by potrero`);
    expect(inv.rows).toEqual([
      { potrero: 'Potrero 1', cabezas: 12, ultimo_peso_kg: '350.0', etapa: 'ceba' },
      { potrero: 'Potrero 2', cabezas: 5, ultimo_peso_kg: null, etapa: null },
    ]);
    const mov = await db.query<{ tipo: string; es_cambio_real: boolean; potrero: string; cabezas_delta: number }>(
      `select tipo, es_cambio_real, potrero, cabezas_delta from v_esco_ganado_movimientos order by fecha, tipo`);
    expect(mov.rows).toEqual([
      { tipo: 'compra', es_cambio_real: true, potrero: 'Potrero 1', cabezas_delta: 12 },
      { tipo: 'traslado_entrada', es_cambio_real: false, potrero: 'Potrero 2', cabezas_delta: 3 },
      { tipo: 'traslado_salida', es_cambio_real: false, potrero: 'Potrero 1', cabezas_delta: -3 },
    ]);
  });
});
