// Motor de la vista «Unidades» de /finanzas/reportes. Lógica pura, sin Supabase.
//
// PRD «Costo de producción por unidad y por empresa» (Notion), con las
// decisiones del dueño del 1-dic-2026:
//   • Los totales salen del motor del P&G (`construirPyG`): esta vista CONSUME
//     su salida y solo la divide por unidades. No hay un segundo cálculo de
//     costos que pueda discrepar del P&G.
//   • Ganado se mide por kilo vendido (kilo pagado) y también por cabeza. Su
//     costo total se separa en «costo de compra del animal» (el costo de venta
//     del motor de ganado) y «costo de engorde» (los demás costos directos e
//     indirectos del negocio Ganado).
//   • «Margen por cabeza vendida» = ingreso − costo total, por cabeza. Es la
//     misma cifra que el indicador del P&G.
//   • Cada negocio conserva su vocabulario: Aguacate usa los nombres del §6 del
//     PRD; Ganado, los decididos el 1-dic-2026.
//   • Una cifra sin denominador es «sin dato» (null), nunca 0: un margen sin
//     ingresos no es 0%.
//
// El detalle por cifra (`construirDetalleCifra`) vuelve a seleccionar las
// transacciones con las MISMAS reglas que el P&G y compara su suma contra el
// total del P&G. Si no cuadran, la cifra queda bloqueada con el motivo.

import type {
  AdvertenciaReporte,
  DatosCrudosReportes,
  IngresoCrudo,
  ModoReporte,
  PeriodoDef,
  ReportePyG,
  TipoCosto,
  VistaReporte,
} from '../types/reportesFinancieros.ts';
import { construirPyG, seleccionarGastos, seleccionarIngresos } from './calculosPyG.ts';
import { esConfirmado, resolverTipoCosto } from './clasificacionCostos.ts';
import {
  costearVentasGanado,
  costoCompraAnimalEnRango,
  inventarioPorFincaAFecha,
  leerInventarioInicial,
  valorInventarioAFecha,
} from './costoVentaGanado.ts';
import { fechaEnRango } from './periodosReporte.ts';
import { detectarDuplicadosGanado, resolverAlcance } from './reportesFinancierosComun.ts';

// ── Tipos ───────────────────────────────────────────────────────────────────

/** Qué conjunto de transacciones abre una cifra en el detalle. */
export type NumeradorDetalle =
  | 'ingresos'
  | 'costos_directos'
  | 'costos_totales'
  | 'utilidad'
  | 'compra_animal'
  | 'engorde'
  | 'cantidad'
  | 'kilos_ganado'
  | 'cabezas_ganado';

export interface FilaUnidades {
  id: string;
  etiqueta: string;
  /** Fórmula en palabras, bajo la etiqueta. */
  ayuda?: string;
  formato: 'moneda' | 'cantidad' | 'porcentaje';
  /** 'kg' | 'L' para las cantidades vendidas. */
  sufijo?: string;
  /** Una posición por período. null = sin dato (se pinta «—» o «No disponible»), nunca 0. */
  valores: (number | null)[];
  /** La cifra depende del costo de compra del ganado costeado sobre estimación. */
  estimacion: boolean;
  /** null = la cifra no se abre (p. ej. las fotos de inventario). */
  detalle: NumeradorDetalle | null;
  /** Nombre agregado al glosario por la decisión del 1-dic-2026. */
  nuevoEnGlosario?: boolean;
  resaltada?: boolean;
  sangria?: boolean;
}

export interface SeccionUnidades {
  titulo: string | null;
  filas: FilaUnidades[];
}

export interface ReporteUnidades {
  vista: Exclude<VistaReporte, 'global'>;
  modo: ModoReporte;
  anio: number;
  periodos: PeriodoDef[];
  secciones: SeccionUnidades[];
  advertencias: AdvertenciaReporte[];
  /** true si alguna cifra de Ganado se costeó sobre estimación. */
  estimacion: boolean;
}

// ── Utilidades internas ─────────────────────────────────────────────────────

const ES_LECHE = /leche/i;

function dividir(num: number, den: number): number | null {
  return den > 0 ? num / den : null;
}

function redondear(v: number | null): number | null {
  return v == null ? null : Math.round(v);
}

function pct(num: number, den: number): number | null {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : null;
}

interface UniversoVista {
  ingresos: IngresoCrudo[];
  gastosConfirmados: DatosCrudosReportes['gastos'];
  negocioIds: Set<string>;
  nombrePorNegocio: Map<string, string>;
  incluyeGanado: boolean;
}

/** Mismo universo que usa `construirPyG`: alcance de la vista sin duplicados de ganado. */
function universo(datos: DatosCrudosReportes, vista: VistaReporte): UniversoVista {
  const alcance = resolverAlcance(datos, vista);
  const dup = detectarDuplicadosGanado(datos);
  return {
    ingresos: datos.ingresos.filter(
      (i) => alcance.negocioIds.has(i.negocio_id) && !dup.ingresosExcluidos.has(i.id)
    ),
    gastosConfirmados: datos.gastos.filter(
      (g) => alcance.negocioIds.has(g.negocio_id) && !dup.gastosExcluidos.has(g.id) && esConfirmado(g)
    ),
    negocioIds: alcance.negocioIds,
    nombrePorNegocio: alcance.nombrePorNegocio,
    incluyeGanado: alcance.incluyeGanado,
  };
}

function ventasGanadoEnPeriodo(datos: DatosCrudosReportes, periodo: PeriodoDef) {
  return datos.ganado.filter(
    (t) => t.tipo === 'venta' && fechaEnRango(t.fecha, periodo.egresos.desde, periodo.egresos.hasta)
  );
}

/** Unidades físicas vendidas en el período, con la misma regla que el P&G. */
export function unidadesVendidas(
  datos: DatosCrudosReportes,
  periodo: PeriodoDef,
  vista: Exclude<VistaReporte, 'global'>
): { cantidad: number; kilosGanado: number; cabezasGanado: number } {
  const u = universo(datos, vista);
  let cantidad = 0;
  for (const ing of seleccionarIngresos(u.ingresos, periodo)) {
    if (vista === 'aguacate') cantidad += ing.cantidad ?? 0;
    if (vista === 'hato' && ES_LECHE.test(ing.categoria_nombre ?? '')) cantidad += ing.cantidad ?? 0;
  }
  let kilosGanado = 0;
  let cabezasGanado = 0;
  if (vista === 'ganado') {
    for (const t of ventasGanadoEnPeriodo(datos, periodo)) {
      kilosGanado += t.kilos_pagados ?? 0;
      cabezasGanado += t.cantidad_cabezas;
    }
    cantidad = cabezasGanado;
  }
  return { cantidad, kilosGanado, cabezasGanado };
}

/** Costeo PEPS por finca con los datos del reporte (aperturas y ajustes de la migración 208). */
function costeoGanado(datos: DatosCrudosReportes) {
  return costearVentasGanado(datos.ganado, leerInventarioInicial(datos.parametros), datos.inventario_ganado ?? []);
}

/** Costo de compra del animal (ventas + muertes/faltantes − sobrantes) por período. */
function compraAnimalPorPeriodo(datos: DatosCrudosReportes, periodos: PeriodoDef[]) {
  const costeo = costeoGanado(datos);
  return {
    costeo,
    valores: periodos.map((p) => costoCompraAnimalEnRango(costeo, p.egresos.desde, p.egresos.hasta)),
  };
}

// ── Vista por negocio ───────────────────────────────────────────────────────

export function construirUnidades(
  datos: DatosCrudosReportes,
  periodos: PeriodoDef[],
  opciones: { vista: Exclude<VistaReporte, 'global'>; modo: ModoReporte },
  pygPrevio?: ReportePyG
): ReporteUnidades {
  const { vista, modo } = opciones;
  const pyg = pygPrevio ?? construirPyG(datos, periodos, { vista, modo });
  const t = pyg.totales;
  const n = periodos.length;
  const idx = [...Array(n).keys()];
  const costoTotal = idx.map((i) => t.costos_directos[i] + t.gastos_indirectos[i]);

  if (vista !== 'ganado') {
    const u = periodos.map((p) => unidadesVendidas(datos, p, vista).cantidad);
    const esAguacate = vista === 'aguacate';
    const filas: FilaUnidades[] = [
      {
        id: 'unidades',
        etiqueta: esAguacate ? 'Kilos vendidos' : 'Litros vendidos',
        ayuda: esAguacate ? 'Kilos de las ventas de aguacate del periodo' : 'Litros del ingreso unido a la quincena',
        formato: 'cantidad',
        sufijo: esAguacate ? 'kg' : 'L',
        valores: u.map((x) => Math.round(x)),
        estimacion: false,
        detalle: 'cantidad',
      },
      {
        id: 'precio',
        etiqueta: esAguacate ? 'Precio promedio por kilo' : 'Precio promedio por litro',
        ayuda: esAguacate ? 'Ingresos ÷ kilos vendidos' : 'Ingresos ÷ litros vendidos',
        formato: 'moneda',
        valores: idx.map((i) => redondear(dividir(t.ingresos[i], u[i]))),
        estimacion: false,
        detalle: 'ingresos',
      },
      {
        id: 'costo_directo',
        etiqueta: esAguacate ? 'Costo directo por kilo vendido' : 'Costo directo por litro',
        ayuda: esAguacate ? 'Costos directos confirmados ÷ kilos vendidos' : 'Costos directos confirmados ÷ litros vendidos',
        formato: 'moneda',
        valores: idx.map((i) => redondear(dividir(t.costos_directos[i], u[i]))),
        estimacion: false,
        detalle: 'costos_directos',
        nuevoEnGlosario: true,
      },
      {
        id: 'costo_total',
        etiqueta: esAguacate ? 'Costo por kilo vendido' : 'Costo por litro',
        ayuda: esAguacate
          ? '(Directos + indirectos del negocio) ÷ kilos vendidos'
          : '(Directos + indirectos del Hato Lechero) ÷ litros vendidos',
        formato: 'moneda',
        valores: idx.map((i) => redondear(dividir(costoTotal[i], u[i]))),
        estimacion: false,
        detalle: 'costos_totales',
        resaltada: true,
      },
      {
        id: 'margen',
        etiqueta: esAguacate ? 'Margen por kilo vendido' : 'Margen por litro',
        ayuda: esAguacate ? 'Precio promedio por kilo − costo por kilo vendido' : 'Precio promedio por litro − costo por litro',
        formato: 'moneda',
        valores: idx.map((i) => redondear(dividir(t.utilidad_operativa[i], u[i]))),
        estimacion: false,
        detalle: 'utilidad',
        nuevoEnGlosario: true,
      },
      {
        id: 'margen_pct',
        etiqueta: 'Margen % sobre ingresos',
        ayuda: 'Utilidad operativa ÷ ingresos del negocio',
        formato: 'porcentaje',
        valores: idx.map((i) => pct(t.utilidad_operativa[i], t.ingresos[i])),
        estimacion: false,
        detalle: 'utilidad',
        nuevoEnGlosario: true,
      },
    ];
    return {
      vista,
      modo,
      anio: datos.anio,
      periodos,
      secciones: [{ titulo: null, filas }],
      advertencias: pyg.advertencias,
      estimacion: false,
    };
  }

  // ── Ganado ────────────────────────────────────────────────────────────────
  const uv = periodos.map((p) => unidadesVendidas(datos, p, 'ganado'));
  const kilos = uv.map((x) => x.kilosGanado);
  const cabezas = uv.map((x) => x.cabezasGanado);
  const { costeo, valores: compra } = compraAnimalPorPeriodo(datos, periodos);
  const engorde = idx.map((i) => costoTotal[i] - compra[i]);
  const estimacion = costeo.cabezasSinRespaldo > 0;
  const inventario = periodos.map((p) => valorInventarioAFecha(costeo, p.egresos.hasta));

  const porKilo: FilaUnidades[] = [
    {
      id: 'kilos',
      etiqueta: 'Kilos vendidos',
      ayuda: 'Kilo pagado: peso total − destare por cabeza × cabezas',
      formato: 'cantidad',
      sufijo: 'kg',
      valores: kilos.map((x) => Math.round(x)),
      estimacion: false,
      detalle: 'kilos_ganado',
    },
    {
      id: 'precio_kilo',
      etiqueta: 'Precio promedio por kilo vendido',
      ayuda: 'Ingresos de ventas de ganado ÷ kilos vendidos',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(t.ingresos[i], kilos[i]))),
      estimacion: false,
      detalle: 'ingresos',
      nuevoEnGlosario: true,
    },
    {
      id: 'compra_kilo',
      etiqueta: 'Costo de compra del animal por kilo',
      ayuda: 'Costo de compra de los animales vendidos ÷ kilos vendidos',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(compra[i], kilos[i]))),
      estimacion,
      detalle: 'compra_animal',
      nuevoEnGlosario: true,
      sangria: true,
    },
    {
      id: 'engorde_kilo',
      etiqueta: 'Costo de engorde por kilo',
      ayuda: 'Costos directos e indirectos de Ganado distintos de la compra ÷ kilos vendidos',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(engorde[i], kilos[i]))),
      estimacion: false,
      detalle: 'engorde',
      nuevoEnGlosario: true,
      sangria: true,
    },
    {
      id: 'produccion_kilo',
      etiqueta: 'Costo de producción por kilo',
      ayuda: 'Compra del animal + engorde, por kilo vendido',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(costoTotal[i], kilos[i]))),
      estimacion,
      detalle: 'costos_totales',
      nuevoEnGlosario: true,
      resaltada: true,
    },
    {
      id: 'margen_kilo',
      etiqueta: 'Margen por kilo vendido',
      ayuda: 'Precio promedio por kilo vendido − costo de producción por kilo',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(t.utilidad_operativa[i], kilos[i]))),
      estimacion,
      detalle: 'utilidad',
      nuevoEnGlosario: true,
    },
    {
      id: 'margen_pct',
      etiqueta: 'Margen % sobre ingresos',
      ayuda: 'Utilidad operativa ÷ ingresos del negocio',
      formato: 'porcentaje',
      valores: idx.map((i) => pct(t.utilidad_operativa[i], t.ingresos[i])),
      estimacion,
      detalle: 'utilidad',
      nuevoEnGlosario: true,
    },
  ];

  const porCabeza: FilaUnidades[] = [
    {
      id: 'cabezas',
      etiqueta: 'Cabezas vendidas',
      formato: 'cantidad',
      valores: cabezas.map((x) => Math.round(x)),
      estimacion: false,
      detalle: 'cabezas_ganado',
    },
    {
      id: 'ingreso_cabeza',
      etiqueta: 'Ingreso por cabeza vendida',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(t.ingresos[i], cabezas[i]))),
      estimacion: false,
      detalle: 'ingresos',
      nuevoEnGlosario: true,
    },
    {
      id: 'compra_cabeza',
      etiqueta: 'Costo de compra del animal por cabeza',
      ayuda: 'PEPS por finca: cada venta consume los lotes más viejos de su finca',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(compra[i], cabezas[i]))),
      estimacion,
      detalle: 'compra_animal',
      nuevoEnGlosario: true,
      sangria: true,
    },
    {
      id: 'engorde_cabeza',
      etiqueta: 'Costo de engorde por cabeza',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(engorde[i], cabezas[i]))),
      estimacion: false,
      detalle: 'engorde',
      nuevoEnGlosario: true,
      sangria: true,
    },
    {
      id: 'total_cabeza',
      etiqueta: 'Costo total por cabeza vendida',
      ayuda: 'Compra del animal + engorde',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(costoTotal[i], cabezas[i]))),
      estimacion,
      detalle: 'costos_totales',
      nuevoEnGlosario: true,
    },
    {
      id: 'margen_cabeza',
      etiqueta: 'Margen por cabeza vendida',
      ayuda: 'Ingreso por cabeza vendida − costo total por cabeza vendida',
      formato: 'moneda',
      valores: idx.map((i) => redondear(dividir(t.utilidad_operativa[i], cabezas[i]))),
      estimacion,
      detalle: 'utilidad',
      resaltada: true,
    },
  ];

  const alCierre: FilaUnidades[] = [
    {
      id: 'inv_cabezas',
      etiqueta: 'Cabezas en inventario al cierre',
      ayuda: 'Foto al último día de la columna',
      formato: 'cantidad',
      valores: inventario.map((x) => Math.round(x.cabezas)),
      estimacion: false,
      detalle: null,
      nuevoEnGlosario: true,
    },
    {
      id: 'inv_valor',
      etiqueta: 'Inventario de semovientes al cierre',
      ayuda: 'Mismo número que la fila del P&G',
      formato: 'moneda',
      valores: inventario.map((x) => Math.round(x.valor)),
      estimacion,
      detalle: null,
    },
    {
      id: 'inv_promedio',
      etiqueta: 'Costo promedio por cabeza en inventario',
      formato: 'moneda',
      valores: inventario.map((x) => redondear(dividir(x.valor, x.cabezas))),
      estimacion,
      detalle: null,
    },
  ];

  return {
    vista,
    modo,
    anio: datos.anio,
    periodos,
    secciones: [
      { titulo: 'Por kilo vendido', filas: porKilo },
      { titulo: 'Por cabeza vendida', filas: porCabeza },
      { titulo: 'Inventario al cierre del periodo', filas: alCierre },
    ],
    advertencias: pyg.advertencias,
    estimacion,
  };
}

// ── Detalle por cifra ───────────────────────────────────────────────────────

export type OrigenDetalle = 'ingreso' | 'venta_ganado' | 'gasto' | 'calculo';

export interface FilaDetalle {
  id: string;
  fecha: string;
  negocioId: string | null;
  negocio: string;
  categoria: string;
  concepto: string;
  contraparte: string;
  /** Con signo: + ingreso, − costo. */
  valor: number;
  /** Cantidad física cuando el numerador es una cantidad (kg, L, cabezas). */
  cantidad?: number;
  origen: OrigenDetalle;
  /** Grupo visible en el panel: «Ventas», «Costo de compra del animal», «Costo de engorde»… */
  grupo: string;
  tipoCosto?: TipoCosto;
  /** Una fila de un negocio fuera del alcance de la cifra: defecto bloqueante (RF-06). */
  fueraDeAlcance?: boolean;
}

export interface DetalleCifra {
  numerador: NumeradorDetalle;
  /** 'valor' compara pesos; 'cantidad' compara kg, L o cabezas. */
  modoSuma: 'valor' | 'cantidad';
  filas: FilaDetalle[];
  /** Compras de ganado del período: línea propia, NO entran a la suma (son inventario). */
  comprasGanado: FilaDetalle[];
  /** Suma del detalle (positiva para costos; con signo para utilidad). */
  suma: number;
  /** Cifra del agregado, tomada del P&G. */
  agregado: number;
  diferencia: number;
  cuadra: boolean;
  motivos: string[];
}

const GRUPO = {
  ingresos: 'Ingresos',
  ventas: 'Ventas de ganado',
  compra: 'Costo de compra del animal',
  engorde: 'Costo de engorde',
  directos: 'Costos directos',
  indirectos: 'Gastos indirectos',
};

/** Tolerancia del control: medio peso (o media unidad) por redondeo. */
const TOLERANCIA = 1;

const miles = (v: number) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(v);

export function construirDetalleCifra(
  datos: DatosCrudosReportes,
  periodos: PeriodoDef[],
  opciones: { vista: Exclude<VistaReporte, 'global'>; modo: ModoReporte },
  numerador: NumeradorDetalle,
  indicePeriodo: number,
  pygPrevio?: ReportePyG
): DetalleCifra {
  const { vista, modo } = opciones;
  const periodo = periodos[indicePeriodo];
  const pyg = pygPrevio ?? construirPyG(datos, periodos, { vista, modo });
  const t = pyg.totales;
  const i = indicePeriodo;
  const u = universo(datos, vista);
  const nombreNegocio = (id: string) => u.nombrePorNegocio.get(id) ?? 'Sin negocio';
  const nombreGanado = 'Ganado';

  const filasIngresos = (): FilaDetalle[] =>
    seleccionarIngresos(u.ingresos, periodo).map((ing) => ({
      id: ing.id,
      fecha: ing.fecha,
      negocioId: ing.negocio_id,
      negocio: nombreNegocio(ing.negocio_id),
      categoria: ing.categoria_nombre ?? 'Sin categoría',
      concepto: ing.nombre ?? '—',
      contraparte: ing.contraparte ?? '—',
      valor: ing.valor,
      cantidad: ing.cantidad ?? undefined,
      origen: 'ingreso',
      grupo: GRUPO.ingresos,
      fueraDeAlcance: !u.negocioIds.has(ing.negocio_id),
    }));

  const filasVentasGanado = (): FilaDetalle[] =>
    u.incluyeGanado
      ? ventasGanadoEnPeriodo(datos, periodo).map((v) => ({
          id: v.id,
          fecha: v.fecha,
          negocioId: null,
          negocio: nombreGanado,
          categoria: 'Venta',
          concepto: `Venta de ${v.cantidad_cabezas} cabezas${v.kilos_pagados ? ` · ${miles(v.kilos_pagados)} kg pagados` : ''}`,
          contraparte: v.contraparte ?? '—',
          valor: v.valor_total,
          cantidad: v.cantidad_cabezas,
          origen: 'venta_ganado',
          grupo: GRUPO.ventas,
        }))
      : [];

  const filasGastos = (filtro: (tipo: TipoCosto) => boolean, grupoPorTipo?: (tipo: TipoCosto) => string): FilaDetalle[] =>
    seleccionarGastos(u.gastosConfirmados, periodo)
      .map((g) => ({ g, tipo: resolverTipoCosto(g) }))
      .filter(({ tipo }) => filtro(tipo))
      .map(({ g, tipo }) => ({
        id: g.id,
        fecha: g.fecha,
        negocioId: g.negocio_id,
        negocio: nombreNegocio(g.negocio_id),
        categoria: g.categoria_nombre ?? 'Sin categoría',
        concepto: g.concepto_nombre ?? g.nombre ?? 'Sin concepto',
        contraparte: g.contraparte ?? '—',
        valor: -g.valor,
        origen: 'gasto' as const,
        grupo: grupoPorTipo ? grupoPorTipo(tipo) : tipo === 'directo' ? GRUPO.directos : GRUPO.indirectos,
        tipoCosto: tipo,
        fueraDeAlcance: !u.negocioIds.has(g.negocio_id),
      }));

  const filasCompraAnimal = (): FilaDetalle[] => {
    if (!u.incluyeGanado) return [];
    const costeo = costeoGanado(datos);
    const porId = new Map(datos.ganado.map((x) => [x.id, x]));
    const enPeriodo = (f: string) => fechaEnRango(f, periodo.egresos.desde, periodo.egresos.hasta);
    const ventas: FilaDetalle[] = costeo.ventas
      .filter((v) => enPeriodo(v.fecha))
      .map((v) => ({
        id: `cogs_${v.transaccion_id}`,
        fecha: v.fecha,
        negocioId: null,
        negocio: nombreGanado,
        categoria: 'Compra del animal',
        concepto: `${v.cabezas} cabezas de ${v.finca} × $${miles(v.cogs / Math.max(v.cabezas, 1))} promedio`,
        contraparte: porId.get(v.transaccion_id)?.contraparte ?? '—',
        valor: -v.cogs,
        cantidad: v.cabezas,
        origen: 'calculo' as const,
        grupo: GRUPO.compra,
      }));
    // Muertes, faltantes y sobrantes (migración 208): sin fila propia en el
    // P&G, visibles aquí (decisión de Santiago, 2026-12-02).
    const ajustes: FilaDetalle[] = costeo.ajustes
      .filter((a) => enPeriodo(a.fecha))
      .map((a) => ({
        id: `ajuste_${a.movimiento_id}`,
        fecha: a.fecha,
        negocioId: null,
        negocio: nombreGanado,
        categoria: `Ajuste de inventario: ${a.tipo}`,
        concepto: `${a.cabezas} cabezas de ${a.finca}`,
        contraparte: '—',
        valor: -a.costo,
        cantidad: a.cabezas,
        origen: 'calculo' as const,
        grupo: GRUPO.compra,
      }));
    return [...ventas, ...ajustes];
  };

  const engorde = () => filasGastos(() => true, () => GRUPO.engorde);
  const todos = () => filasGastos(() => true);
  const esGanado = vista === 'ganado';

  let filas: FilaDetalle[] = [];
  let modoSuma: 'valor' | 'cantidad' = 'valor';
  let agregado = 0;
  let signoSuma = 1;
  const lineaCompra = pyg.lineas.find((l) => l.id === 'dir_cogs_ganado')?.valores[i] ?? 0;

  switch (numerador) {
    case 'ingresos':
      filas = [...filasIngresos(), ...filasVentasGanado()];
      agregado = t.ingresos[i];
      break;
    case 'costos_directos':
      filas = [...filasGastos((tp) => tp === 'directo'), ...filasCompraAnimal()];
      agregado = t.costos_directos[i];
      signoSuma = -1;
      break;
    case 'costos_totales':
      filas = esGanado ? [...filasCompraAnimal(), ...engorde()] : todos();
      agregado = t.costos_directos[i] + t.gastos_indirectos[i];
      signoSuma = -1;
      break;
    case 'utilidad':
      filas = esGanado
        ? [...filasIngresos(), ...filasVentasGanado(), ...filasCompraAnimal(), ...engorde()]
        : [...filasIngresos(), ...todos()];
      agregado = t.utilidad_operativa[i];
      break;
    case 'compra_animal':
      filas = filasCompraAnimal();
      agregado = lineaCompra;
      signoSuma = -1;
      break;
    case 'engorde':
      filas = engorde();
      agregado = t.costos_directos[i] + t.gastos_indirectos[i] - lineaCompra;
      signoSuma = -1;
      break;
    case 'cantidad': {
      modoSuma = 'cantidad';
      filas = filasIngresos().filter(
        (f) => vista === 'aguacate' || ES_LECHE.test(f.categoria)
      );
      agregado = pyg.lineas.find((l) => l.id === 'ind_unidades')?.valores[i] ?? 0;
      break;
    }
    case 'cabezas_ganado':
      modoSuma = 'cantidad';
      filas = filasVentasGanado();
      agregado = pyg.lineas.find((l) => l.id === 'ind_unidades')?.valores[i] ?? 0;
      break;
    case 'kilos_ganado': {
      modoSuma = 'cantidad';
      const ventas = ventasGanadoEnPeriodo(datos, periodo);
      filas = filasVentasGanado().map((f) => ({
        ...f,
        cantidad: ventas.find((v) => v.id === f.id)?.kilos_pagados ?? 0,
      }));
      agregado = ventas.reduce((s, v) => s + (v.kilos_pagados ?? 0), 0);
      break;
    }
  }

  // Orden: grupos en el orden en que se armaron, y dentro de cada grupo por fecha.
  const ordenGrupo = new Map<string, number>();
  for (const f of filas) if (!ordenGrupo.has(f.grupo)) ordenGrupo.set(f.grupo, ordenGrupo.size);
  filas.sort(
    (a, b) =>
      ordenGrupo.get(a.grupo)! - ordenGrupo.get(b.grupo)! ||
      (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0)
  );

  const suma =
    modoSuma === 'cantidad'
      ? filas.reduce((s, f) => s + (f.cantidad ?? 0), 0)
      : signoSuma * filas.reduce((s, f) => s + f.valor, 0);

  const motivos: string[] = [];
  const ajenas = filas.filter((f) => f.fueraDeAlcance);
  if (ajenas.length > 0) {
    motivos.push(
      `El detalle incluye ${ajenas.length} ${ajenas.length === 1 ? 'transacción' : 'transacciones'} de otro negocio.`
    );
  }
  const diferencia = suma - agregado;
  if (Math.abs(diferencia) >= TOLERANCIA) {
    motivos.push('La suma del detalle no es igual a la cifra del agregado del P&G.');
  }

  const comprasGanado: FilaDetalle[] =
    esGanado && numerador !== 'cantidad'
      ? datos.ganado
          .filter((x) => x.tipo === 'compra' && fechaEnRango(x.fecha, periodo.egresos.desde, periodo.egresos.hasta))
          .map((x) => ({
            id: x.id,
            fecha: x.fecha,
            negocioId: null,
            negocio: nombreGanado,
            categoria: 'Compra',
            concepto: `Compra de ${x.cantidad_cabezas} cabezas`,
            contraparte: x.contraparte ?? '—',
            valor: -x.valor_total,
            cantidad: x.cantidad_cabezas,
            origen: 'venta_ganado' as const,
            grupo: 'Compras de ganado',
          }))
      : [];

  return {
    numerador,
    modoSuma,
    filas,
    comprasGanado,
    suma,
    agregado,
    diferencia,
    cuadra: motivos.length === 0,
    motivos,
  };
}

// ── Vista Global ────────────────────────────────────────────────────────────

export interface FilaUnidadesGlobal {
  negocioId: string | null;
  negocio: string;
  /** Unidad del negocio, o null cuando no tiene unidad definida en este alcance. */
  unidad: string | null;
  sufijo?: string;
  vista: Exclude<VistaReporte, 'global'> | null;
  soloGlobal: boolean;
  unidadesVendidas: number | null;
  ingresos: number;
  costoTotalUnidad: number | null;
  margenUnidad: number | null;
  margenPct: number | null;
  utilidad: number;
  estimacion: boolean;
}

export interface ReporteUnidadesGlobal {
  periodo: PeriodoDef;
  filas: FilaUnidadesGlobal[];
  total: { ingresos: number; utilidad: number; margenPct: number | null };
}

const ES_OFICINA_CENTRAL = /oficina\s+central/i;

/**
 * Una fila por negocio para un período. Los tres negocios con vista propia
 * usan su P&G; los demás (Caballos, Agrícola, Oficina Central…) solo traen
 * ingresos y utilidad: no tienen unidad definida en este alcance. Sin
 * prorrateo: Oficina Central es gasto compartido y solo existe aquí.
 */
export function construirUnidadesGlobal(
  datos: DatosCrudosReportes,
  periodo: PeriodoDef
): ReporteUnidadesGlobal {
  const filas: FilaUnidadesGlobal[] = [];
  const propios = new Set<string>();

  const vistas: { vista: Exclude<VistaReporte, 'global'>; unidad: string; sufijo: string }[] = [
    { vista: 'aguacate', unidad: 'Kilo vendido', sufijo: 'kg' },
    { vista: 'ganado', unidad: 'Kilo vendido (kilo pagado)', sufijo: 'kg' },
    { vista: 'hato', unidad: 'Litro vendido', sufijo: 'L' },
  ];

  for (const v of vistas) {
    const alcance = resolverAlcance(datos, v.vista);
    const negocioId = [...alcance.negocioIds][0] ?? null;
    if (!negocioId) continue;
    propios.add(negocioId);
    const pyg = construirPyG(datos, [periodo], { vista: v.vista, modo: 'trimestres' });
    const tt = pyg.totales;
    const uv = unidadesVendidas(datos, periodo, v.vista);
    const unidades = v.vista === 'ganado' ? uv.kilosGanado : uv.cantidad;
    const costo = tt.costos_directos[0] + tt.gastos_indirectos[0];
    const costeo = v.vista === 'ganado' ? costeoGanado(datos) : null;
    filas.push({
      negocioId,
      negocio: alcance.nombreVista,
      unidad: v.unidad,
      sufijo: v.sufijo,
      vista: v.vista,
      soloGlobal: false,
      unidadesVendidas: Math.round(unidades),
      ingresos: tt.ingresos[0],
      costoTotalUnidad: redondear(dividir(costo, unidades)),
      margenUnidad: redondear(dividir(tt.utilidad_operativa[0], unidades)),
      margenPct: pct(tt.utilidad_operativa[0], tt.ingresos[0]),
      utilidad: tt.utilidad_operativa[0],
      estimacion: (costeo?.cabezasSinRespaldo ?? 0) > 0,
    });
  }

  // Negocios sin vista propia: mismos filtros que el P&G global.
  const u = universo(datos, 'global');
  const ingresosPeriodo = seleccionarIngresos(u.ingresos, periodo);
  const gastosPeriodo = seleccionarGastos(u.gastosConfirmados, periodo);
  const otros = datos.negocios
    .filter((ng) => !propios.has(ng.id))
    .map((ng) => {
      const ingresos = ingresosPeriodo.filter((x) => x.negocio_id === ng.id).reduce((s, x) => s + x.valor, 0);
      const gastos = gastosPeriodo.filter((x) => x.negocio_id === ng.id).reduce((s, x) => s + x.valor, 0);
      return { ng, ingresos, gastos };
    })
    .filter((x) => x.ingresos !== 0 || x.gastos !== 0)
    .sort((a, b) => Number(ES_OFICINA_CENTRAL.test(a.ng.nombre)) - Number(ES_OFICINA_CENTRAL.test(b.ng.nombre)) || b.ingresos - a.ingresos);

  for (const { ng, ingresos, gastos } of otros) {
    filas.push({
      negocioId: ng.id,
      negocio: ng.nombre,
      unidad: null,
      vista: null,
      soloGlobal: ES_OFICINA_CENTRAL.test(ng.nombre),
      unidadesVendidas: null,
      ingresos,
      costoTotalUnidad: null,
      margenUnidad: null,
      margenPct: pct(ingresos - gastos, ingresos),
      utilidad: ingresos - gastos,
      estimacion: false,
    });
  }

  const global = construirPyG(datos, [periodo], { vista: 'global', modo: 'trimestres' }).totales;
  return {
    periodo,
    filas,
    total: {
      ingresos: global.ingresos[0],
      utilidad: global.utilidad_operativa[0],
      margenPct: pct(global.utilidad_operativa[0], global.ingresos[0]),
    },
  };
}

// ── Inventario de semovientes al corte ──────────────────────────────────────

export interface InventarioAlCorte {
  fecha: string;
  cabezas: number;
  valor: number;
  /** null sin cabezas: no hay promedio que reportar. */
  costoPromedio: number | null;
  estimacion: boolean;
  cabezasSinRespaldo: number;
  inventarioInicialCargado: boolean;
  /** Cabezas y valor por finca según Finanzas (PEPS). Vacío en modo global. */
  porFinca: { finca: string; cabezas: number; valor: number }[];
  modo: 'finca' | 'global';
}

/** Foto del inventario a una fecha. No es un promedio del período. */
export function inventarioSemovientesAlCorte(datos: DatosCrudosReportes, fecha: string): InventarioAlCorte {
  const costeo = costeoGanado(datos);
  const foto = valorInventarioAFecha(costeo, fecha);
  const aperturas = (datos.inventario_ganado ?? []).some((m) => m.tipo === 'apertura');
  return {
    fecha,
    cabezas: Math.round(foto.cabezas),
    valor: Math.round(foto.valor),
    costoPromedio: redondear(dividir(foto.valor, foto.cabezas)),
    estimacion: costeo.cabezasSinRespaldo > 0,
    cabezasSinRespaldo: costeo.cabezasSinRespaldo,
    inventarioInicialCargado: aperturas || leerInventarioInicial(datos.parametros) != null,
    porFinca:
      costeo.modo === 'finca'
        ? inventarioPorFincaAFecha(costeo, fecha).map((f) => ({ ...f, valor: Math.round(f.valor) }))
        : [],
    modo: costeo.modo,
  };
}
