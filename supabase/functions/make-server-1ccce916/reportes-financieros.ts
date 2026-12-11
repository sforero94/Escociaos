// reportes-financieros.ts — port del motor de P&G y Flujo de Caja para Esco.
//
// ¿Por qué una copia y no un import? `chat.tsx` corre en Deno y no puede
// importar a través de la frontera del árbol de despliegue: `src/utils/` no
// existe dentro del bundle de la edge function. Mismo motivo y mismo patrón
// que `priorizacion-scouting.ts`.
//
// CONTRA-DERIVA: `src/__tests__/reportesFinancierosParidad.test.ts` alimenta
// ESTE módulo y el del frontend (`src/utils/calculosPyG.ts`,
// `calculosFlujoCaja.ts`) con los mismos datos y exige que los totales
// coincidan. Si tocas la lógica de un lado sin el otro, ese test falla.
//
// Se porta solo lo que Esco necesita — los NÚMEROS. El array plano de líneas,
// el contrato del PDF y el expandir/colapsar se quedan en el frontend.
//
// Reglas contables (aprobadas por el dueño, ver docs/plan_reportes_finanzas.md):
//   • Solo gastos con estado 'Confirmado'.
//   • Comprar ganado NO es gasto: es inventario. Solo el costo de las cabezas
//     vendidas entra al P&G, a promedio ponderado móvil POR CABEZA.
//   • Cosecha: Traviesa N ← egresos ene–jun de N; Principal N ← jul–dic de N−1.
//   • Sin prorrateo entre negocios.

export type VistaReporte = 'global' | 'aguacate' | 'ganado' | 'hato';
export type ModoReporte = 'trimestres' | 'cosecha';
export type TipoCosto = 'directo' | 'indirecto';

export const NEGOCIO_AGUACATE = 'Aguacate Hass';
export const NEGOCIO_GANADO = 'Ganado';
export const NEGOCIO_HATO = 'Hato Lechero';

/** Ver `DESFASE_ANIO_PRINCIPAL` en src/utils/periodosReporte.ts. */
export const DESFASE_ANIO_PRINCIPAL = -1;

export const MESES_LABEL = [
  'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
  'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
];

// ── Entrada ─────────────────────────────────────────────────────────────────

export interface NegocioRow {
  id: string;
  nombre: string;
}

export interface IngresoRow {
  id: string;
  fecha: string;
  negocio_id: string;
  valor: number;
  categoria_id: string | null;
  categoria_nombre: string | null;
  cosecha: string | null;
  cantidad: number | null;
}

export interface GastoRow {
  id: string;
  fecha: string;
  negocio_id: string;
  valor: number;
  estado: string | null;
  categoria_id: string | null;
  categoria_nombre: string | null;
  categoria_tipo_costo: TipoCosto | null;
  concepto_tipo_costo: TipoCosto | null;
  /** `fin_gastos.created_at`. Solo para el aviso de captura reciente (ESCO-201). */
  created_at?: string | null;
}

export interface GanadoRow {
  id: string;
  fecha: string;
  tipo: 'compra' | 'venta';
  cantidad_cabezas: number;
  kilos_pagados: number | null;
  valor_total: number;
  /** Texto libre; el costeo PEPS lo agrupa con `fincaCanonica()`. */
  finca?: string | null;
}

/** Movimiento de inventario de ganado sin dinero (migración 208). */
export interface MovimientoInventarioGanadoRow {
  id: string;
  fecha: string;
  tipo: 'apertura' | 'traslado' | 'muerte' | 'faltante' | 'sobrante' | 'revisado';
  finca: string;
  finca_destino: string | null;
  cabezas: number;
  costo_cabeza: number | null;
}

export interface DatosReportes {
  anio: number;
  negocios: NegocioRow[];
  ingresos: IngresoRow[];
  gastos: GastoRow[];
  /**
   * Histórico COMPLETO: el costeo PEPS es path-dependent.
   *
   * Este módulo es lógica pura (sin acceso a Supabase) -- la exclusión de
   * `es_hato = true` (migración 059, SOW 0 de
   * `docs/plan_hato_produccion_rework.md`) se aplica en el fetch que
   * construye este arreglo, NO aquí. Ver `execPygFlujoCaja` en `chat.tsx`
   * (ambos árboles). Sin ese filtro, una venta del Hato Lechero se costea
   * al promedio ponderado de compra de la ceba -- una vaca del hato nunca
   * se compró.
   */
  ganado: GanadoRow[];
  parametros: { clave: string; anio: number | null; valor: number }[];
  /** Movimientos de inventario de ganado sin dinero (migración 208). */
  inventario_ganado?: MovimientoInventarioGanadoRow[];
  /**
   * Día de hoy en Bogotá ('YYYY-MM-DD'). Solo activa el aviso de captura
   * reciente; sin él no se emite. El servidor corre en UTC: quien llama debe
   * convertirlo explícitamente (`hoyBogota()` en chat.tsx).
   */
  hoy?: string;
}

export interface PeriodoDef {
  key: string;
  label: string;
  egresos: { desde: string; hasta: string };
  ingresos: { modo: 'fecha' | 'cosecha'; desde?: string; hasta?: string; etiqueta?: string };
  descripcion: string;
}

// ── Fechas (corte de string, nunca new Date()) ──────────────────────────────

export function mesDeFecha(fecha: string): number {
  return parseInt(fecha.substring(5, 7), 10);
}

export function anioDeFecha(fecha: string): number {
  return parseInt(fecha.substring(0, 4), 10);
}

export function fechaEnRango(fecha: string, desde: string, hasta: string): boolean {
  return fecha >= desde && fecha <= hasta;
}

function ultimoDia(anio: number, mes: number): string {
  return String(new Date(anio, mes, 0).getDate()).padStart(2, '0');
}

export function periodosTrimestrales(anio: number): PeriodoDef[] {
  const defs = [
    { key: 'Q1', label: 'Q1', mesFinal: 3 },
    { key: 'Q1-Q2', label: 'Q1-Q2', mesFinal: 6 },
    { key: 'Q1-Q3', label: 'Q1-Q3', mesFinal: 9 },
    { key: 'ANIO', label: `Año ${anio}`, mesFinal: 12 },
  ];
  return defs.map(({ key, label, mesFinal }) => {
    const rango = {
      desde: `${anio}-01-01`,
      hasta: `${anio}-${String(mesFinal).padStart(2, '0')}-${ultimoDia(anio, mesFinal)}`,
    };
    return {
      key,
      label,
      egresos: rango,
      ingresos: { modo: 'fecha' as const, desde: rango.desde, hasta: rango.hasta },
      descripcion: `Acumulado enero–${MESES_LABEL[mesFinal - 1].toLowerCase()} ${anio}`,
    };
  });
}

export function periodosCosecha(anio: number): PeriodoDef[] {
  const anioPrincipal = anio + DESFASE_ANIO_PRINCIPAL;
  return [
    {
      key: `Principal ${anio}`,
      label: `Principal ${anio}`,
      egresos: { desde: `${anioPrincipal}-07-01`, hasta: `${anioPrincipal}-12-31` },
      ingresos: { modo: 'cosecha', etiqueta: `Principal ${anio}` },
      descripcion: `Ventas «Principal ${anio}» · egresos jul–dic ${anioPrincipal}`,
    },
    {
      key: `Traviesa ${anio}`,
      label: `Traviesa ${anio}`,
      egresos: { desde: `${anio}-01-01`, hasta: `${anio}-06-30` },
      ingresos: { modo: 'cosecha', etiqueta: `Traviesa ${anio}` },
      descripcion: `Ventas «Traviesa ${anio}» · egresos ene–jun ${anio}`,
    },
  ];
}

export function construirPeriodos(anio: number, modo: ModoReporte): PeriodoDef[] {
  return modo === 'cosecha' ? periodosCosecha(anio) : periodosTrimestrales(anio);
}

// ── Clasificación de costos ─────────────────────────────────────────────────

export function resolverTipoCosto(g: Pick<GastoRow, 'categoria_tipo_costo' | 'concepto_tipo_costo'>): TipoCosto {
  return g.concepto_tipo_costo ?? g.categoria_tipo_costo ?? 'indirecto';
}

export function esConfirmado(g: Pick<GastoRow, 'estado'>): boolean {
  return g.estado === 'Confirmado';
}

// ── Costo de compra del animal (PEPS por finca) ─────────────────────────────
// Copia de src/utils/costoVentaGanado.ts. Cambiar la regla en un lado sin el
// otro rompe reportesFinancierosParidad.test.ts.

export interface InventarioInicialGanado {
  cabezas: number;
  costoPorCabeza: number;
}

interface SnapshotInventario {
  fecha: string;
  cabezas: number;
  valorInventario: number;
  porFinca: Record<string, { cabezas: number; valor: number }>;
}

export interface ResultadoCosteoGanado {
  modo: 'finca' | 'global';
  ventas: { fecha: string; cabezas: number; cogs: number; finca: string }[];
  ajustes: { fecha: string; tipo: 'muerte' | 'faltante' | 'sobrante'; finca: string; cabezas: number; costo: number }[];
  inicial: SnapshotInventario;
  historial: SnapshotInventario[];
  cabezasFinales: number;
  valorInventarioFinal: number;
  cabezasSinRespaldo: number;
  promedioCompras: number;
  advertencias: string[];
}

export const FINCA_GLOBAL = 'Todas';
export const FINCA_SIN_NOMBRE = 'Sin finca';

function normalizarFinca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const ALIAS_FINCA: Record<string, string> = {
  escocia: 'Escocia',
  maryland: 'Escocia',
  mochuelos: 'Escocia',
  'aumento emilio': 'Escocia',
  santimp: 'santimp',
  supata: 'Supatá',
  carrizal: 'Supatá',
  andalucia: 'Supatá',
  'carrizal y andalucia': 'Supatá',
  macondo: 'Macondo',
};

export function fincaCanonica(texto: string | null | undefined): string {
  if (texto == null || texto.trim() === '') return FINCA_SIN_NOMBRE;
  return ALIAS_FINCA[normalizarFinca(texto)] ?? texto.trim().replace(/\s+/g, ' ');
}

export function promedioPonderadoCompras(transacciones: GanadoRow[]): number {
  let cabezas = 0;
  let valor = 0;
  for (const t of transacciones) {
    if (t.tipo !== 'compra') continue;
    cabezas += t.cantidad_cabezas;
    valor += t.valor_total;
  }
  return cabezas > 0 ? valor / cabezas : 0;
}

export function leerInventarioInicial(
  parametros: { clave: string; valor: number }[]
): InventarioInicialGanado | null {
  const cabezas = parametros.find((p) => p.clave === 'cabezas_inventario_inicial')?.valor;
  const costo = parametros.find((p) => p.clave === 'costo_cabeza_inventario_inicial')?.valor;
  if (cabezas == null || costo == null || cabezas <= 0) return null;
  return { cabezas, costoPorCabeza: costo };
}

/**
 * PostgREST responde 404 (PGRST205) cuando la tabla no existe; la consulta de
 * chat.tsx lo lanza como `source_error:404`. Mismo contrato que
 * `esTablaInexistente` de useReportesFinancierosData.ts (PGRST205 / 42P01).
 */
export function esErrorTablaInexistente(err: unknown): boolean {
  if (err == null || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'PGRST205' || code === '42P01') return true;
  const message = (err as { message?: unknown }).message;
  return typeof message === 'string' && /^source_error:404$/.test(message);
}

/**
 * Lee los movimientos de inventario de ganado (migración 208). Solo una tabla
 * inexistente cae al costeo sin aperturas; cualquier otro fallo (5xx, red) se
 * propaga, para que Esco nunca publique un costo de compra del animal distinto
 * al de /finanzas/reportes con una advertencia falsa de inventario inicial.
 */
export async function leerMovimientosInventarioGanado(
  consulta: () => Promise<unknown[]>
): Promise<unknown[]> {
  try {
    return await consulta();
  } catch (err) {
    if (esErrorTablaInexistente(err)) return [];
    throw err;
  }
}

interface LoteGanado {
  fecha: string;
  cabezas: number;
  costoUnitario: number;
}

type EventoGanado =
  | { clase: 'transaccion'; fecha: string; id: string; prioridad: number; t: GanadoRow }
  | { clase: 'movimiento'; fecha: string; id: string; prioridad: number; m: MovimientoInventarioGanadoRow };

export function costearVentasGanado(
  transacciones: GanadoRow[],
  inventarioInicial: InventarioInicialGanado | null,
  movimientos: MovimientoInventarioGanadoRow[] = []
): ResultadoCosteoGanado {
  const promedioCompras = promedioPonderadoCompras(transacciones);
  const advertencias: string[] = [];

  const aperturas = movimientos.filter((m) => m.tipo === 'apertura');
  const modo: 'finca' | 'global' = aperturas.length === 0 && inventarioInicial ? 'global' : 'finca';
  const clave = (texto: string | null | undefined) => (modo === 'global' ? FINCA_GLOBAL : fincaCanonica(texto));

  const inventario = new Map<string, LoteGanado[]>();
  const lotes = (finca: string) => {
    let cola = inventario.get(finca);
    if (!cola) {
      cola = [];
      inventario.set(finca, cola);
    }
    return cola;
  };
  const entrar = (finca: string, lote: LoteGanado) => {
    if (lote.cabezas <= 0) return;
    const cola = lotes(finca);
    let i = cola.length;
    while (i > 0 && cola[i - 1].fecha > lote.fecha) i--;
    cola.splice(i, 0, { ...lote });
  };
  const salir = (finca: string, cabezas: number): { sacados: LoteGanado[]; faltante: number } => {
    const cola = lotes(finca);
    const sacados: LoteGanado[] = [];
    let pendiente = cabezas;
    while (pendiente > 0 && cola.length > 0) {
      const lote = cola[0];
      const n = Math.min(pendiente, lote.cabezas);
      sacados.push({ fecha: lote.fecha, cabezas: n, costoUnitario: lote.costoUnitario });
      lote.cabezas -= n;
      pendiente -= n;
      if (lote.cabezas <= 0) cola.shift();
    }
    return { sacados, faltante: pendiente };
  };
  const costoDe = (sacados: LoteGanado[]) => sacados.reduce((s, l) => s + l.cabezas * l.costoUnitario, 0);

  const foto = (fecha: string): SnapshotInventario => {
    let cabezas = 0;
    let valor = 0;
    const porFinca: SnapshotInventario['porFinca'] = {};
    for (const [finca, cola] of inventario) {
      const c = cola.reduce((s, l) => s + l.cabezas, 0);
      const v = cola.reduce((s, l) => s + l.cabezas * l.costoUnitario, 0);
      porFinca[finca] = { cabezas: c, valor: v };
      cabezas += c;
      valor += v;
    }
    return { fecha, cabezas, valorInventario: valor, porFinca };
  };

  if (modo === 'global' && inventarioInicial) {
    entrar(FINCA_GLOBAL, { fecha: '0000-00-00', cabezas: inventarioInicial.cabezas, costoUnitario: inventarioInicial.costoPorCabeza });
  } else {
    for (const a of aperturas) {
      entrar(clave(a.finca), { fecha: '0000-00-00', cabezas: a.cabezas, costoUnitario: a.costo_cabeza ?? promedioCompras });
    }
  }
  const inicial = foto('0000-00-00');

  const eventos: EventoGanado[] = [
    ...transacciones.map(
      (t): EventoGanado => ({ clase: 'transaccion', fecha: t.fecha, id: t.id, prioridad: t.tipo === 'compra' ? 0 : 2, t })
    ),
    ...movimientos
      .filter((m) => m.tipo !== 'apertura' && m.tipo !== 'revisado' && !(modo === 'global' && m.tipo === 'traslado'))
      .map(
        (m): EventoGanado => ({
          clase: 'movimiento',
          fecha: m.fecha,
          id: m.id,
          prioridad: m.tipo === 'sobrante' ? 0 : m.tipo === 'traslado' ? 1 : 2,
          m,
        })
      ),
  ].sort((a, b) => {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
    if (a.prioridad !== b.prioridad) return a.prioridad - b.prioridad;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  const ventas: ResultadoCosteoGanado['ventas'] = [];
  const ajustes: ResultadoCosteoGanado['ajustes'] = [];
  const historial: SnapshotInventario[] = [];
  let cabezasSinRespaldo = 0;

  for (const ev of eventos) {
    if (ev.clase === 'transaccion') {
      const t = ev.t;
      const finca = clave(t.finca);
      if (t.tipo === 'compra') {
        entrar(finca, {
          fecha: t.fecha,
          cabezas: t.cantidad_cabezas,
          costoUnitario: t.cantidad_cabezas > 0 ? t.valor_total / t.cantidad_cabezas : 0,
        });
      } else {
        const { sacados, faltante } = salir(finca, t.cantidad_cabezas);
        cabezasSinRespaldo += faltante;
        ventas.push({ fecha: t.fecha, cabezas: t.cantidad_cabezas, cogs: costoDe(sacados) + faltante * promedioCompras, finca });
      }
    } else {
      const m = ev.m;
      const finca = clave(m.finca);
      if (m.tipo === 'traslado') {
        const { sacados, faltante } = salir(finca, m.cabezas);
        cabezasSinRespaldo += faltante;
        const destino = clave(m.finca_destino);
        for (const l of sacados) entrar(destino, l);
        if (faltante > 0) entrar(destino, { fecha: m.fecha, cabezas: faltante, costoUnitario: promedioCompras });
      } else if (m.tipo === 'sobrante') {
        const cola = lotes(finca);
        const cabezasFinca = cola.reduce((s, l) => s + l.cabezas, 0);
        const promedioFinca = cabezasFinca > 0 ? costoDe(cola) / cabezasFinca : promedioCompras;
        const costoUnitario = m.costo_cabeza ?? promedioFinca;
        entrar(finca, { fecha: m.fecha, cabezas: m.cabezas, costoUnitario });
        ajustes.push({ fecha: m.fecha, tipo: 'sobrante', finca, cabezas: m.cabezas, costo: -m.cabezas * costoUnitario });
      } else if (m.tipo === 'muerte' || m.tipo === 'faltante') {
        const { sacados, faltante } = salir(finca, m.cabezas);
        cabezasSinRespaldo += faltante;
        ajustes.push({ fecha: m.fecha, tipo: m.tipo, finca, cabezas: m.cabezas, costo: costoDe(sacados) + faltante * promedioCompras });
      }
    }
    historial.push(foto(ev.fecha));
  }

  if (cabezasSinRespaldo > 0) {
    const hayApertura = modo === 'global' || aperturas.length > 0;
    advertencias.push(
      hayApertura
        ? `Salieron ${cabezasSinRespaldo} cabezas mas de las que el inventario de su finca respalda; se costearon al promedio de compras.`
        : `No hay inventario inicial de ganado cargado: ${cabezasSinRespaldo} cabezas vendidas se costearon al promedio de las compras registradas (${Math.round(promedioCompras)} por cabeza). El costo de venta es aproximado.`
    );
  }

  const final = historial.length > 0 ? historial[historial.length - 1] : inicial;
  return {
    modo,
    ventas,
    ajustes,
    inicial,
    historial,
    cabezasFinales: final.cabezas,
    valorInventarioFinal: final.valorInventario,
    cabezasSinRespaldo,
    promedioCompras,
    advertencias,
  };
}

export function valorInventarioAFecha(
  resultado: ResultadoCosteoGanado,
  hasta: string,
  _inventarioInicial?: InventarioInicialGanado | null
): { cabezas: number; valor: number } {
  let ultimo = resultado.inicial;
  for (const s of resultado.historial) {
    if (s.fecha > hasta) break;
    ultimo = s;
  }
  return { cabezas: ultimo.cabezas, valor: ultimo.valorInventario };
}

/** Costo que el período carga al «Costo de compra del animal»: ventas + ajustes. */
export function costoCompraAnimalEnRango(resultado: ResultadoCosteoGanado, desde: string, hasta: string): number {
  let total = 0;
  for (const v of resultado.ventas) if (v.fecha >= desde && v.fecha <= hasta) total += v.cogs;
  for (const a of resultado.ajustes) if (a.fecha >= desde && a.fecha <= hasta) total += a.costo;
  return total;
}

// ── Alcance ─────────────────────────────────────────────────────────────────

export interface Alcance {
  negocioIds: Set<string>;
  incluyeGanado: boolean;
  nombreVista: string;
  nombrePorNegocio: Map<string, string>;
}

export function resolverAlcance(datos: DatosReportes, vista: VistaReporte): Alcance {
  const nombrePorNegocio = new Map(datos.negocios.map((n) => [n.id, n.nombre]));
  const idPorNombre = new Map(datos.negocios.map((n) => [n.nombre, n.id]));

  if (vista === 'global') {
    return {
      negocioIds: new Set(datos.negocios.map((n) => n.id)),
      incluyeGanado: true,
      nombreVista: 'Global (todos los negocios)',
      nombrePorNegocio,
    };
  }

  const nombre =
    vista === 'aguacate' ? NEGOCIO_AGUACATE : vista === 'ganado' ? NEGOCIO_GANADO : NEGOCIO_HATO;
  const id = idPorNombre.get(nombre);

  return {
    negocioIds: new Set(id ? [id] : []),
    incluyeGanado: vista === 'ganado',
    nombreVista: nombre,
    nombrePorNegocio,
  };
}

/**
 * Defensa contra el ganado contabilizado dos veces (una en
 * `fin_transacciones_ganado` y otra como fila espejo en fin_ingresos/fin_gastos).
 */
function detectarDuplicadosGanado(datos: DatosReportes): {
  ingresosExcluidos: Set<string>;
  gastosExcluidos: Set<string>;
} {
  const ingresosExcluidos = new Set<string>();
  const gastosExcluidos = new Set<string>();

  for (const t of datos.ganado) {
    if (t.tipo === 'venta') {
      for (const i of datos.ingresos) {
        if (i.fecha === t.fecha && Math.abs(i.valor - t.valor_total) < 1 && !ingresosExcluidos.has(i.id)) {
          ingresosExcluidos.add(i.id);
          break;
        }
      }
    } else {
      for (const g of datos.gastos) {
        if (g.fecha === t.fecha && Math.abs(g.valor - t.valor_total) < 1 && !gastosExcluidos.has(g.id)) {
          gastosExcluidos.add(g.id);
          break;
        }
      }
    }
  }
  return { ingresosExcluidos, gastosExcluidos };
}

// ── P&G ─────────────────────────────────────────────────────────────────────

export interface LineaResumen {
  etiqueta: string;
  valores: number[];
}

export interface ResumenPyG {
  vista: VistaReporte;
  vista_nombre: string;
  anio: number;
  modo: ModoReporte;
  periodos: { key: string; label: string; descripcion: string }[];
  totales: {
    ingresos: number[];
    costos_directos: number[];
    margen_contribucion: number[];
    gastos_indirectos: number[];
    utilidad_operativa: number[];
    margen_contribucion_pct: (number | null)[];
    utilidad_operativa_pct: (number | null)[];
  };
  ingresos_por_linea: LineaResumen[];
  costos_directos_por_categoria: LineaResumen[];
  gastos_indirectos_por_categoria: LineaResumen[];
  indicadores: LineaResumen[];
  advertencias: string[];
}

function ordenarPorTotal(mapa: Map<string, number[]>): LineaResumen[] {
  return [...mapa.entries()]
    .map(([etiqueta, valores]) => ({ etiqueta, valores }))
    .sort((a, b) => b.valores.reduce((s, v) => s + v, 0) - a.valores.reduce((s, v) => s + v, 0));
}

function acumular(mapa: Map<string, number[]>, clave: string, idx: number, n: number, valor: number): void {
  let arr = mapa.get(clave);
  if (!arr) {
    arr = new Array(n).fill(0);
    mapa.set(clave, arr);
  }
  arr[idx] += valor;
}

// ── Aviso de captura reciente (ESCO-201) ────────────────────────────────────
// Port de `advertenciaCapturaReciente` (src/utils/reportesFinancierosComun.ts).
// Mismo texto exacto; lo exige `capturaRecienteReportes.test.ts`.

const DIAS_AVISO_MES_CERRADO = 15;

const NOMBRES_MES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** Día en Bogotá de un timestamptz: UTC−5 fijo (Colombia no tiene horario de verano). */
function diaBogotaDe(iso: string): string {
  const d = new Date(Date.parse(iso) - 5 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
}

function diasEntreFechas(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

function dos(n: number): string {
  return String(n).padStart(2, '0');
}

export function advertenciaCapturaReciente(
  gastos: { created_at?: string | null }[],
  hoy: string,
  rangos: { desde: string; hasta: string }[]
): { codigo: 'captura_ultimo_gasto' | 'captura_mes_reciente'; mensaje: string }[] {
  const avisos: { codigo: 'captura_ultimo_gasto' | 'captura_mes_reciente'; mensaje: string }[] = [];
  const [anioHoy, mesHoy, diaHoy] = hoy.split('-').map(Number);

  let ultimoMs = -Infinity;
  let ultimoIso: string | null = null;
  for (const g of gastos) {
    if (!g.created_at) continue;
    const ms = Date.parse(g.created_at);
    if (Number.isFinite(ms) && ms > ultimoMs) {
      ultimoMs = ms;
      ultimoIso = g.created_at;
    }
  }
  if (ultimoIso) {
    const dia = diaBogotaDe(ultimoIso);
    const [a, m, d] = dia.split('-');
    const fecha = Number(a) === anioHoy ? `${d}/${m}` : `${d}/${m}/${a}`;
    const dias = Math.max(0, diasEntreFechas(dia, hoy));
    const hace = dias === 0 ? 'hoy' : `hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
    avisos.push({ codigo: 'captura_ultimo_gasto', mensaje: `Último gasto registrado: ${fecha} (${hace}).` });
  }

  if (diaHoy < DIAS_AVISO_MES_CERRADO) {
    const anioMes = mesHoy === 1 ? anioHoy - 1 : anioHoy;
    const mes = mesHoy === 1 ? 12 : mesHoy - 1;
    const desdeMes = `${anioMes}-${dos(mes)}-01`;
    const hastaMes = `${anioMes}-${dos(mes)}-${dos(new Date(Date.UTC(anioMes, mes, 0)).getUTCDate())}`;
    const enPeriodo = rangos.some((r) => r.desde <= hastaMes && r.hasta >= desdeMes);
    if (enPeriodo) {
      const nombre = anioMes === anioHoy ? NOMBRES_MES[mes - 1] : `${NOMBRES_MES[mes - 1]} de ${anioMes}`;
      avisos.push({
        codigo: 'captura_mes_reciente',
        mensaje:
          `Los gastos de ${nombre} pueden estar incompletos: el mes cerró hace ${diaHoy} ` +
          `${diaHoy === 1 ? 'día' : 'días'} y puede faltar captura.`,
      });
    }
  }

  return avisos;
}

export function construirResumenPyG(
  datos: DatosReportes,
  periodos: PeriodoDef[],
  vista: VistaReporte,
  modo: ModoReporte
): ResumenPyG {
  const n = periodos.length;
  const alcance = resolverAlcance(datos, vista);
  const advertencias: string[] = [];
  const dup = detectarDuplicadosGanado(datos);

  const ingresosVista = datos.ingresos.filter(
    (i) => alcance.negocioIds.has(i.negocio_id) && !dup.ingresosExcluidos.has(i.id)
  );
  const gastosVista = datos.gastos.filter(
    (g) => alcance.negocioIds.has(g.negocio_id) && !dup.gastosExcluidos.has(g.id)
  );
  const gastosConfirmados = gastosVista.filter(esConfirmado);

  const inventarioInicial = leerInventarioInicial(datos.parametros);
  const costeo = alcance.incluyeGanado
    ? costearVentasGanado(datos.ganado, inventarioInicial, datos.inventario_ganado ?? [])
    : null;
  if (costeo) advertencias.push(...costeo.advertencias);

  const totales = {
    ingresos: new Array(n).fill(0),
    costos_directos: new Array(n).fill(0),
    margen_contribucion: new Array(n).fill(0),
    gastos_indirectos: new Array(n).fill(0),
    utilidad_operativa: new Array(n).fill(0),
    margen_contribucion_pct: new Array(n).fill(null) as (number | null)[],
    utilidad_operativa_pct: new Array(n).fill(null) as (number | null)[],
  };

  const mapaIngresos = new Map<string, number[]>();
  const mapaDirectos = new Map<string, number[]>();
  const mapaIndirectos = new Map<string, number[]>();
  const unidades = new Array(n).fill(0);
  const kilosGanado = new Array(n).fill(0);
  const cabezasVendidas = new Array(n).fill(0);

  periodos.forEach((periodo, idx) => {
    // INGRESOS
    const ingresosPeriodo =
      periodo.ingresos.modo === 'cosecha'
        ? ingresosVista.filter((i) => i.cosecha === periodo.ingresos.etiqueta)
        : ingresosVista.filter((i) =>
            fechaEnRango(i.fecha, periodo.ingresos.desde ?? '', periodo.ingresos.hasta ?? '')
          );

    for (const ing of ingresosPeriodo) {
      const etiqueta =
        vista === 'global'
          ? alcance.nombrePorNegocio.get(ing.negocio_id) ?? 'Sin negocio'
          : ing.categoria_nombre ?? 'Sin categoria';
      acumular(mapaIngresos, etiqueta, idx, n, ing.valor);
      totales.ingresos[idx] += ing.valor;

      if (vista === 'aguacate') unidades[idx] += ing.cantidad ?? 0;
      if (vista === 'hato' && /leche/i.test(ing.categoria_nombre ?? '')) {
        unidades[idx] += ing.cantidad ?? 0;
      }
    }

    // Venta de ganado: fuente propia, nunca fin_ingresos
    if (alcance.incluyeGanado) {
      let ventaGanado = 0;
      for (const t of datos.ganado) {
        if (t.tipo !== 'venta') continue;
        if (!fechaEnRango(t.fecha, periodo.egresos.desde, periodo.egresos.hasta)) continue;
        ventaGanado += t.valor_total;
        cabezasVendidas[idx] += t.cantidad_cabezas;
        kilosGanado[idx] += t.kilos_pagados ?? 0;
      }
      if (ventaGanado > 0) {
        acumular(
          mapaIngresos,
          vista === 'global' ? 'Ganado - venta de animales' : 'Venta de ganado',
          idx,
          n,
          ventaGanado
        );
        totales.ingresos[idx] += ventaGanado;
      }
      if (vista === 'ganado') unidades[idx] += cabezasVendidas[idx];
    }

    // GASTOS
    for (const g of gastosConfirmados) {
      if (!fechaEnRango(g.fecha, periodo.egresos.desde, periodo.egresos.hasta)) continue;
      const etiqueta = g.categoria_nombre ?? 'Sin categoria';
      if (resolverTipoCosto(g) === 'directo') {
        acumular(mapaDirectos, etiqueta, idx, n, g.valor);
        totales.costos_directos[idx] += g.valor;
      } else {
        acumular(mapaIndirectos, etiqueta, idx, n, g.valor);
        totales.gastos_indirectos[idx] += g.valor;
      }
    }

    // Costo de venta del ganado
    if (costeo) {
      // Ventas + muertes/faltantes − sobrantes (migración 208), sin fila propia.
      const cogs = costoCompraAnimalEnRango(costeo, periodo.egresos.desde, periodo.egresos.hasta);
      if (cogs !== 0) {
        acumular(mapaDirectos, 'Costo de compra del animal', idx, n, cogs);
        totales.costos_directos[idx] += cogs;
      }
    }

    totales.margen_contribucion[idx] = totales.ingresos[idx] - totales.costos_directos[idx];
    totales.utilidad_operativa[idx] = totales.margen_contribucion[idx] - totales.gastos_indirectos[idx];

    if (totales.ingresos[idx] > 0) {
      totales.margen_contribucion_pct[idx] = (totales.margen_contribucion[idx] / totales.ingresos[idx]) * 100;
      totales.utilidad_operativa_pct[idx] = (totales.utilidad_operativa[idx] / totales.ingresos[idx]) * 100;
    }
  });

  // Advertencias de datos
  const pendientes = gastosVista.filter((g) => !esConfirmado(g));
  if (pendientes.length > 0) {
    const total = pendientes.reduce((s, g) => s + g.valor, 0);
    advertencias.push(
      `${pendientes.length} gastos pendientes por confirmar (${Math.round(total)}) NO estan incluidos.`
    );
  }
  if (modo === 'cosecha' && vista === 'aguacate') {
    const huerfanos = ingresosVista.filter((i) => !i.cosecha || !/^(Principal|Traviesa) \d{4}$/.test(i.cosecha));
    if (huerfanos.length > 0) {
      const total = huerfanos.reduce((s, i) => s + i.valor, 0);
      advertencias.push(
        `${huerfanos.length} ingresos de aguacate sin etiqueta de cosecha valida (${Math.round(total)}) quedan fuera de esta vista.`
      );
    }
  }

  // Aviso informativo de captura (ESCO-201): todos los gastos cargados.
  if (datos.hoy) {
    advertencias.push(
      ...advertenciaCapturaReciente(datos.gastos, datos.hoy, periodos.map((p) => p.egresos)).map((a) => a.mensaje)
    );
  }

  // Indicadores unitarios
  const indicadores: LineaResumen[] = [];
  const seguro = (num: number, den: number) => (den > 0 ? Math.round(num / den) : 0);

  if (vista === 'aguacate' || vista === 'hato') {
    const unidad = vista === 'aguacate' ? 'Kilos vendidos' : 'Litros vendidos';
    const precio = vista === 'aguacate' ? 'Precio promedio por kilo' : 'Precio promedio por litro';
    const costo = vista === 'aguacate' ? 'Costo por kilo vendido' : 'Costo por litro';
    indicadores.push({ etiqueta: unidad, valores: unidades.map((u) => Math.round(u)) });
    indicadores.push({ etiqueta: precio, valores: periodos.map((_, i) => seguro(totales.ingresos[i], unidades[i])) });
    indicadores.push({
      etiqueta: costo,
      valores: periodos.map((_, i) => seguro(totales.costos_directos[i] + totales.gastos_indirectos[i], unidades[i])),
    });
  } else if (vista === 'ganado') {
    indicadores.push({ etiqueta: 'Cabezas vendidas', valores: cabezasVendidas.map((c) => Math.round(c)) });
    indicadores.push({
      etiqueta: 'Precio promedio por kilo vendido',
      valores: periodos.map((_, i) => seguro(totales.ingresos[i], kilosGanado[i])),
    });
    indicadores.push({
      // Decisión del dueño (1-dic-2026): ingreso − costo total, por cabeza.
      etiqueta: 'Margen por cabeza vendida',
      valores: periodos.map((_, i) => seguro(totales.utilidad_operativa[i], cabezasVendidas[i])),
    });
    if (costeo) {
      indicadores.push({
        etiqueta: 'Inventario de semovientes al cierre',
        valores: periodos.map((p) =>
          Math.round(valorInventarioAFecha(costeo, p.egresos.hasta, inventarioInicial).valor)
        ),
      });
    }
  }

  return {
    vista,
    vista_nombre: alcance.nombreVista,
    anio: datos.anio,
    modo,
    periodos: periodos.map((p) => ({ key: p.key, label: p.label, descripcion: p.descripcion })),
    totales,
    ingresos_por_linea: ordenarPorTotal(mapaIngresos),
    costos_directos_por_categoria: ordenarPorTotal(mapaDirectos),
    gastos_indirectos_por_categoria: ordenarPorTotal(mapaIndirectos),
    indicadores,
    advertencias,
  };
}

// ── Flujo de caja ───────────────────────────────────────────────────────────

export interface ResumenFlujoCaja {
  vista: VistaReporte;
  vista_nombre: string;
  anio: number;
  meses: string[];
  entradas: number[];
  salidas: number[];
  flujo_neto: number[];
  flujo_acumulado: number[];
  saldo_inicial: number;
  saldo_inicial_es_supuesto: boolean;
  entradas_por_linea: LineaResumen[];
  salidas_por_linea: LineaResumen[];
  advertencias: string[];
}

export function construirResumenFlujoCaja(
  datos: DatosReportes,
  vista: VistaReporte
): ResumenFlujoCaja {
  const anio = datos.anio;
  const alcance = resolverAlcance(datos, vista);
  const dup = detectarDuplicadosGanado(datos);
  const advertencias: string[] = [];

  const entradas = new Array(12).fill(0);
  const salidas = new Array(12).fill(0);
  const mapaEntradas = new Map<string, number[]>();
  const mapaSalidas = new Map<string, number[]>();

  const enElAnio = (f: string) => anioDeFecha(f) === anio;

  for (const ing of datos.ingresos) {
    if (!enElAnio(ing.fecha)) continue;
    if (!alcance.negocioIds.has(ing.negocio_id)) continue;
    if (dup.ingresosExcluidos.has(ing.id)) continue;
    const mes = mesDeFecha(ing.fecha) - 1;
    const etiqueta =
      vista === 'global'
        ? alcance.nombrePorNegocio.get(ing.negocio_id) ?? 'Sin negocio'
        : ing.categoria_nombre ?? 'Sin categoria';
    acumular(mapaEntradas, etiqueta, mes, 12, ing.valor);
    entradas[mes] += ing.valor;
  }

  const gastosVista = datos.gastos.filter(
    (g) => alcance.negocioIds.has(g.negocio_id) && !dup.gastosExcluidos.has(g.id)
  );

  for (const g of gastosVista) {
    if (!enElAnio(g.fecha) || !esConfirmado(g)) continue;
    const mes = mesDeFecha(g.fecha) - 1;
    acumular(mapaSalidas, g.categoria_nombre ?? 'Sin categoria', mes, 12, g.valor);
    salidas[mes] += g.valor;
  }

  if (alcance.incluyeGanado) {
    for (const t of datos.ganado) {
      if (!enElAnio(t.fecha)) continue;
      const mes = mesDeFecha(t.fecha) - 1;
      if (t.tipo === 'venta') {
        acumular(mapaEntradas, 'Venta de ganado', mes, 12, t.valor_total);
        entradas[mes] += t.valor_total;
      } else {
        acumular(mapaSalidas, 'Compra de ganado (inversion en inventario)', mes, 12, t.valor_total);
        salidas[mes] += t.valor_total;
      }
    }
  }

  const param =
    datos.parametros.find((p) => p.clave === 'saldo_inicial_caja' && p.anio === anio) ??
    datos.parametros.find((p) => p.clave === 'saldo_inicial_caja' && p.anio == null);
  const saldoInicial = param ? param.valor : 0;

  const flujoNeto = entradas.map((e, i) => e - salidas[i]);
  const flujoAcumulado: number[] = [];
  let corrido = saldoInicial;
  for (const neto of flujoNeto) {
    corrido += neto;
    flujoAcumulado.push(corrido);
  }

  const pendientes = gastosVista.filter((g) => enElAnio(g.fecha) && !esConfirmado(g));
  if (pendientes.length > 0) {
    const total = pendientes.reduce((s, g) => s + g.valor, 0);
    advertencias.push(`${pendientes.length} gastos pendientes (${Math.round(total)}) NO estan incluidos.`);
  }
  advertencias.push(
    'Movimientos por fecha de registro; el sistema no almacena fecha de pago. No es una conciliacion bancaria.'
  );
  if (alcance.incluyeGanado) {
    advertencias.push(
      'La compra de ganado aparece como salida de caja pero NO es gasto en el P&G: es inversion en inventario.'
    );
  }

  if (datos.hoy) {
    advertencias.push(
      ...advertenciaCapturaReciente(datos.gastos, datos.hoy, [
        { desde: `${anio}-01-01`, hasta: `${anio}-12-31` },
      ]).map((a) => a.mensaje)
    );
  }

  return {
    vista,
    vista_nombre: alcance.nombreVista,
    anio,
    meses: MESES_LABEL,
    entradas,
    salidas,
    flujo_neto: flujoNeto,
    flujo_acumulado: flujoAcumulado,
    saldo_inicial: saldoInicial,
    saldo_inicial_es_supuesto: !param,
    entradas_por_linea: ordenarPorTotal(mapaEntradas),
    salidas_por_linea: ordenarPorTotal(mapaSalidas),
    advertencias,
  };
}
