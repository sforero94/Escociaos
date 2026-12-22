// Esco SQL — herramienta consultar_pyg (ESCO-180, opción B de Santiago, 2026-11-14).
//
// Un P&G NO es ingresos − gastos: la compra de ganado es inventario y solo el costo de las
// cabezas vendidas (PEPS por finca desde 2026-12-02, sobre TODA la historia y con las
// aperturas de fin_inventario_ganado_movimientos) entra como costo. Esco SQL respondía «PyG» restando v_esco_gastos de v_esco_ingresos y daba ~4× la
// utilidad real de Ganado.
//
// Esta herramienta corre el MISMO motor de la pantalla /finanzas/reportes: `construirPyG`
// (calculosPyG.ts) con `construirPeriodos` (periodosReporte.ts). No es un port ni una copia:
// es el mismo archivo, importado por ruta relativa para que entre en el bundle de Deno.
//
// Puro: las filas crudas llegan inyectadas (el manejador las lee con el JWT del usuario,
// así que la RLS Gerencia-only de fin_* aplica). Aquí solo se mapean y se calculan.

import { construirPyG } from '../calculosPyG.ts';
import { construirFlujoCaja } from '../calculosFlujoCaja.ts';
import { construirPeriodos, MESES_LABEL } from '../periodosReporte.ts';
import type {
  DatosCrudosReportes,
  GastoCrudo,
  IngresoCrudo,
  ModoReporte,
  MovimientoInventarioGanadoCrudo,
  PeriodoDef,
  ReporteFlujoCaja,
  ReportePyG,
  TransaccionGanadoCruda,
  VistaReporte,
} from '../../types/reportesFinancieros.ts';

export type { ReporteFlujoCaja, ReportePyG };

/**
 * Los dos modos de la pantalla (trimestres acumulados y cosecha) más tres que solo cambian el corte:
 * meses, trimestres sueltos y el Flujo de Caja (mismo motor de la pantalla, otro reporte).
 */
export type ModoEsco = ModoReporte | 'trimestres_sueltos' | 'meses' | 'flujo_caja';
export const MODOS_ESCO: readonly ModoEsco[] = ['trimestres', 'trimestres_sueltos', 'meses', 'cosecha', 'flujo_caja'];

export interface ArgumentosPyG {
  vista: VistaReporte;
  anio: number;
  modo: ModoEsco;
  /** Último mes ya empezado, solo si el año pedido es el año en curso: un mes futuro no es un 0. */
  hastaMes?: number;
}

/** Filas tal como salen de PostgREST, sin mapear. */
export interface FilasCrudasPyG {
  negocios: Record<string, unknown>[];
  categoriasGastos: Record<string, unknown>[];
  conceptos: Record<string, unknown>[];
  categoriasIngresos: Record<string, unknown>[];
  /** fin_gastos de anio−1 y anio (el modo cosecha necesita el 2º semestre del anterior). */
  gastos: Record<string, unknown>[];
  ingresos: Record<string, unknown>[];
  /** fin_transacciones_ganado con es_hato = false, historia COMPLETA. */
  ganado: Record<string, unknown>[];
  parametros: Record<string, unknown>[];
  /**
   * fin_inventario_ganado_movimientos (migración 208): aperturas por finca, traslados, muertes
   * y faltantes. Sin estas filas el costeo PEPS por finca no tiene inventario inicial y el costo
   * de venta del ganado no coincide con /finanzas/reportes. Opcional solo por compatibilidad.
   */
  inventarioGanado?: Record<string, unknown>[];
}

export const VISTAS_PYG: readonly VistaReporte[] = ['global', 'aguacate', 'ganado', 'hato'];

export const HERRAMIENTA_CONSULTAR_PYG = {
  type: 'function',
  function: {
    name: 'consultar_pyg',
    description:
      'P&G y Flujo de Caja oficiales (el mismo cálculo de /finanzas/reportes). P&G: ingresos, costos directos (incluye el costo de venta del ganado), margen de contribución, gastos indirectos y utilidad operativa; úsalo SIEMPRE para utilidad, PyG, P&G, margen, rentabilidad o "cuánto ganó/perdió". Flujo de caja: entradas y salidas de plata por mes (ahí la compra de ganado sí es salida). Cuenta como una consulta.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        vista: { type: 'string', enum: VISTAS_PYG, description: 'global = todos los negocios; aguacate, ganado o hato.' },
        anio: { type: 'integer', minimum: 2020, maximum: 2100 },
        modo: { type: 'string', enum: MODOS_ESCO, description: 'trimestres = P&G acumulado (Q1, Q1–Q2, Q1–Q3, Año), por defecto; trimestres_sueltos = cada trimestre por separado; meses = P&G de cada mes; cosecha = solo aguacate; flujo_caja = Flujo de Caja por mes.' },
      },
      required: ['vista', 'anio'],
    },
  },
} as const;

/** null si los argumentos no sirven. El modo cosecha solo vale en aguacate (como en la pantalla y el clásico). */
export function leerArgumentosPyG(bruto: string, hoy?: string): ArgumentosPyG | null {
  let a: { vista?: unknown; anio?: unknown; modo?: unknown };
  try { a = JSON.parse(bruto) as typeof a; } catch { return null; }
  if (typeof a.vista !== 'string' || !(VISTAS_PYG as readonly string[]).includes(a.vista)) return null;
  const anio = Number(a.anio);
  if (!Number.isInteger(anio) || anio < 2020 || anio > 2100) return null;
  const vista = a.vista as VistaReporte;
  const pedido = (MODOS_ESCO as readonly unknown[]).includes(a.modo) ? (a.modo as ModoEsco) : 'trimestres';
  const modo: ModoEsco = pedido === 'cosecha' && vista !== 'aguacate' ? 'trimestres' : pedido;
  const cortaPorMes = modo === 'meses' || modo === 'trimestres_sueltos' || modo === 'flujo_caja';
  if (cortaPorMes && hoy && Number(hoy.slice(0, 4)) === anio) return { vista, anio, modo, hastaMes: Number(hoy.slice(5, 7)) };
  return { vista, anio, modo };
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : 0;
};
const numONull = (v: unknown): number | null => {
  if (v == null) return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};
const textoONull = (v: unknown): string | null => (v == null ? null : String(v));
const tipoCosto = (v: unknown): 'directo' | 'indirecto' | null =>
  v === 'directo' || v === 'indirecto' ? v : null;

/** Las filas crudas con la forma que espera construirPyG (la misma que arma la pantalla). */
export function armarDatosPyG(anio: number, c: FilasCrudasPyG): DatosCrudosReportes {
  const catGastos = new Map(c.categoriasGastos.map((x) => [String(x.id), x]));
  const conceptos = new Map(c.conceptos.map((x) => [String(x.id), x]));
  const catIngresos = new Map(c.categoriasIngresos.map((x) => [String(x.id), x]));
  return {
    anio,
    negocios: c.negocios.map((n) => ({ id: String(n.id), nombre: String(n.nombre) })),
    gastos: c.gastos.map((g): GastoCrudo => {
      const cat = catGastos.get(String(g.categoria_id));
      const con = conceptos.get(String(g.concepto_id));
      return {
        id: String(g.id),
        fecha: String(g.fecha),
        negocio_id: String(g.negocio_id),
        valor: num(g.valor),
        estado: textoONull(g.estado),
        categoria_id: textoONull(g.categoria_id),
        categoria_nombre: textoONull(cat?.nombre),
        concepto_id: textoONull(g.concepto_id),
        concepto_nombre: textoONull(con?.nombre),
        categoria_tipo_costo: tipoCosto(cat?.tipo_costo),
        concepto_tipo_costo: tipoCosto(con?.tipo_costo),
      };
    }),
    ingresos: c.ingresos.map((i): IngresoCrudo => ({
      id: String(i.id),
      fecha: String(i.fecha),
      negocio_id: String(i.negocio_id),
      valor: num(i.valor),
      categoria_id: textoONull(i.categoria_id),
      categoria_nombre: textoONull(catIngresos.get(String(i.categoria_id))?.nombre),
      cosecha: textoONull(i.cosecha),
      cantidad: numONull(i.cantidad),
    })),
    ganado: c.ganado
      // Defensa en profundidad: el manejador ya filtra es_hato = false, pero una vaca del hato
      // nunca se compró y costearla al promedio de la ceba infla el COGS.
      .filter((t) => t.es_hato !== true && (t.tipo === 'compra' || t.tipo === 'venta'))
      .map((t): TransaccionGanadoCruda => ({
        id: String(t.id),
        fecha: String(t.fecha),
        tipo: t.tipo as 'compra' | 'venta',
        cantidad_cabezas: num(t.cantidad_cabezas),
        kilos_pagados: numONull(t.kilos_pagados),
        valor_total: num(t.valor_total),
        // El costeo PEPS agrupa por finca (fincaCanonica): sin ella todo cae en una sola finca.
        finca: textoONull(t.finca),
      })),
    parametros: c.parametros.map((p) => ({
      clave: String(p.clave),
      anio: p.anio == null ? null : Number(p.anio),
      negocio_id: textoONull(p.negocio_id),
      valor: num(p.valor),
    })),
    inventario_ganado: (c.inventarioGanado ?? []).map((m): MovimientoInventarioGanadoCrudo => ({
      id: String(m.id),
      fecha: String(m.fecha),
      tipo: m.tipo as MovimientoInventarioGanadoCrudo['tipo'],
      finca: String(m.finca),
      finca_destino: textoONull(m.finca_destino),
      cabezas: num(m.cabezas),
      costo_cabeza: numONull(m.costo_cabeza),
      gan_movimiento_id: textoONull(m.gan_movimiento_id),
      gan_grupo_id: textoONull(m.gan_grupo_id),
    })),
    truncado: false,
  };
}

/** Períodos SUELTOS (no acumulados): cada mes o cada trimestre, más el año al final. */
export function periodosSueltos(anio: number, modo: 'meses' | 'trimestres_sueltos', hastaMes?: number): PeriodoDef[] {
  const paso = modo === 'meses' ? 1 : 3;
  const dosDigitos = (n: number) => String(n).padStart(2, '0');
  const periodo = (key: string, label: string, desdeMes: number, hasta: number): PeriodoDef => {
    const ultimoDia = new Date(Date.UTC(anio, hasta, 0)).getUTCDate();
    const rango = { desde: `${anio}-${dosDigitos(desdeMes)}-01`, hasta: `${anio}-${dosDigitos(hasta)}-${ultimoDia}` };
    const enCurso = hastaMes !== undefined && hastaMes >= desdeMes && hastaMes <= hasta ? ' (en curso)' : '';
    return { key, label: `${label}${enCurso}`, egresos: rango, ingresos: { modo: 'fecha', ...rango }, descripcion: `${rango.desde} a ${rango.hasta}` };
  };
  const periodos: PeriodoDef[] = [];
  for (let mes = 1; mes <= (hastaMes ?? 12); mes += paso) {
    periodos.push(paso === 1 ? periodo(MESES_LABEL[mes - 1], `${MESES_LABEL[mes - 1]} ${anio}`, mes, mes) : periodo(`T${(mes + 2) / 3}`, `Trimestre ${(mes + 2) / 3}`, mes, mes + 2));
  }
  return [...periodos, periodo('ANIO', `Año ${anio}`, 1, 12)];
}

export function calcularPyG(args: ArgumentosPyG & { modo: 'flujo_caja' }, crudas: FilasCrudasPyG): ReporteFlujoCaja;
export function calcularPyG(args: ArgumentosPyG & { modo: Exclude<ModoEsco, 'flujo_caja'> }, crudas: FilasCrudasPyG): ReportePyG;
export function calcularPyG(args: ArgumentosPyG, crudas: FilasCrudasPyG): ReportePyG | ReporteFlujoCaja;
export function calcularPyG(args: ArgumentosPyG, crudas: FilasCrudasPyG): ReportePyG | ReporteFlujoCaja {
  const datos = armarDatosPyG(args.anio, crudas);
  if (args.modo === 'flujo_caja') {
    const r = construirFlujoCaja(datos, args.vista);
    // Los meses que no han empezado salen del reporte: un 0 futuro se lee como "no hubo plata".
    return args.hastaMes ? { ...r, meses_label: r.meses_label.slice(0, args.hastaMes) } : r;
  }
  if (args.modo === 'meses' || args.modo === 'trimestres_sueltos') {
    return construirPyG(datos, periodosSueltos(args.anio, args.modo, args.hastaMes), { vista: args.vista, modo: 'trimestres' });
  }
  return construirPyG(datos, construirPeriodos(args.anio, args.modo), { vista: args.vista, modo: args.modo });
}

export const esFlujoCaja = (r: ReportePyG | ReporteFlujoCaja): r is ReporteFlujoCaja => 'meses_label' in r;

/** Una fila por línea del Flujo de Caja y una columna por mes ya empezado, más TOTAL. */
export function filasFlujoCaja(r: ReporteFlujoCaja): Record<string, unknown>[] {
  return r.lineas.map((l) => {
    const f: Record<string, unknown> = { tipo: l.tipo, concepto: l.etiqueta, signo: l.signo };
    r.meses_label.forEach((m, i) => { f[m] = l.meses[i] ?? null; });
    // El acumulado no se suma: su total es el del último mes ya empezado.
    f.TOTAL = l.id === 'flujo_acumulado' ? l.meses[r.meses_label.length - 1] ?? null : l.total;
    return f;
  });
}

export const filasReporte = (r: ReportePyG | ReporteFlujoCaja): Record<string, unknown>[] => (esFlujoCaja(r) ? filasFlujoCaja(r) : filasPyG(r));

/**
 * Filas para mostrar_visual y para el modelo: una por línea del P&G (sin los encabezados de
 * sección) y una columna por período (su `key`). Una celda sin dato calculable va en null,
 * nunca en 0: es la diferencia entre "el margen fue 0%" y "no hubo ventas".
 */
export function filasPyG(r: ReportePyG): Record<string, unknown>[] {
  // Con muchos períodos (meses) el detalle por concepto no cabe en el contexto: queda la categoría.
  const conDetalle = r.periodos.length <= 5;
  return r.lineas
    .filter((l) => l.tipo !== 'seccion' && (conDetalle || l.nivel < 2))
    .map((l) => {
      const f: Record<string, unknown> = { tipo: l.tipo, concepto: l.etiqueta, formato: l.formato, resta: l.esResta };
      r.periodos.forEach((p, i) => { f[p.key] = l.sinDato?.[i] ? null : l.valores[i] ?? null; });
      return f;
    });
}

/** Lo que ve el modelo: periodos, líneas y advertencias del mismo cálculo de la pantalla. */
export function textoResultadoPyG(n: number, r: ReportePyG | ReporteFlujoCaja): string {
  if (esFlujoCaja(r)) {
    const avisos = r.advertencias.length ? ` Advertencias: ${r.advertencias.map((a) => a.mensaje).join(' | ')}.` : '';
    const saldo = r.saldo_inicial_es_supuesto ? ' No hay saldo inicial cargado: el acumulado es el del período, no el saldo del banco.' : '';
    return `Resultado de la consulta ${n} (consultar_pyg, Flujo de Caja oficial de ${r.vista_nombre} ${r.anio}). Un mes por columna y TOTAL. Es plata por fecha de registro, no utilidad: la compra de ganado sí es salida.${saldo} Valores positivos; "signo" dice entrada o salida. Las filas quedan disponibles para mostrar_visual (columnas concepto, ${r.meses_label.join(', ')}, TOTAL).${avisos}\n${JSON.stringify(filasFlujoCaja(r))}`;
  }
  const acumulado = r.periodos.length > 1 && r.periodos.every((p) => p.egresos.desde === r.periodos[0].egresos.desde);
  const periodos = r.periodos.map((p) => `${p.key} = ${p.label} (${p.descripcion})`).join('; ');
  const advertencias = r.advertencias.length ? ` Advertencias: ${r.advertencias.map((a) => a.mensaje).join(' | ')}.` : '';
  return `Resultado de la consulta ${n} (consultar_pyg, P&G oficial de ${r.vista_nombre} ${r.anio}). Columnas: ${periodos}. ${acumulado ? 'Las columnas de trimestre son ACUMULADAS. ' : ''}Los valores son siempre positivos: "resta": true significa que la línea se resta. Los costos directos ya incluyen el costo de venta del ganado; la compra de ganado no es gasto. null = sin dato calculable (nunca lo conviertas en 0). Las filas quedan disponibles para mostrar_visual (columnas tipo, concepto, ${r.periodos.map((p) => p.key).join(', ')}).${advertencias}\n${JSON.stringify({ totales: r.totales, lineas: filasPyG(r) })}`;
}
