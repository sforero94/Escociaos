// Costo de compra del animal (COGS del ganado de ceba). Lógica pura, sin Supabase.
//
// Regla contable aprobada: comprar un animal no es un gasto, es cambiar plata
// por un activo. La compra NUNCA entra al P&G — solo el costo de las cabezas
// efectivamente vendidas (o muertas / faltantes) cruza la línea.
//
// Método (decisión de Santiago, 2026-12-02): PEPS por finca — primeras en
// entrar, primeras en salir. Cada compra entra a su finca como un lote, a su
// precio por cabeza real (valor_total ÷ cabezas). Cada venta, muerte o
// faltante consume los lotes más viejos de SU finca. Un traslado sin pago
// entre fincas propias pasa esos lotes, con su costo original, a la finca de
// destino. Un animal de ceba dura 2–3 años en engorde, así que el desfase
// entre la compra y la venta que asigna PEPS es realista.
//
// Por cabeza y no por kilo: el animal se compra flaco y se vende gordo.
// Costear los kilos vendidos a precio de compra cobraría el engorde dos veces,
// porque la alimentación y el veterinario ya están en `fin_gastos` como costo
// directo del período.
//
// El cálculo es PATH-DEPENDENT: recortar la serie cambia el resultado. Por eso
// el hook trae el histórico completo, nunca solo el año.
//
// La copia Deno vive en src/supabase/functions/server/reportes-financieros.ts
// (y su gemela en supabase/functions/make-server-1ccce916/). Cambiar la regla
// en un lado sin el otro rompe reportesFinancierosParidad.test.ts.

import type {
  AdvertenciaReporte,
  MovimientoInventarioGanadoCrudo,
  TransaccionGanadoCruda,
} from '../types/reportesFinancieros.ts';

export interface InventarioInicialGanado {
  cabezas: number;
  costoPorCabeza: number;
}

export interface EventoVentaCosteada {
  transaccion_id: string;
  fecha: string;
  cabezas: number;
  /** Costo de las cabezas vendidas, en pesos. */
  cogs: number;
  finca: string;
}

/**
 * Muerte, faltante o sobrante. Su costo entra al «Costo de compra del animal»
 * (decisión de Santiago: sin fila propia, visible en el detalle). Positivo
 * para muerte y faltante; NEGATIVO para un sobrante, que devuelve valor.
 */
export interface AjusteCosteado {
  movimiento_id: string;
  fecha: string;
  tipo: 'muerte' | 'faltante' | 'sobrante';
  finca: string;
  cabezas: number;
  costo: number;
}

/** Estado del inventario después de procesar cada evento. */
export interface SnapshotInventario {
  fecha: string;
  cabezas: number;
  valorInventario: number;
  porFinca: Record<string, { cabezas: number; valor: number }>;
}

export interface ResultadoCosteoGanado {
  /** 'finca' cuando hay aperturas por finca (migración 208) o ninguna apertura; 'global' con el inventario inicial de fin_parametros. */
  modo: 'finca' | 'global';
  ventas: EventoVentaCosteada[];
  ajustes: AjusteCosteado[];
  /** Estado antes del primer evento (las aperturas). */
  inicial: SnapshotInventario;
  /** Un snapshot por evento, en orden cronológico. */
  historial: SnapshotInventario[];
  cabezasFinales: number;
  valorInventarioFinal: number;
  costoPromedioFinal: number;
  /** Cabezas que salieron sin lote detrás y se costearon al promedio de compras. */
  cabezasSinRespaldo: number;
  /** Promedio ponderado de todas las compras registradas. Fallback de costeo. */
  promedioCompras: number;
  advertencias: AdvertenciaReporte[];
}

// ── Fincas ───────────────────────────────────────────────────────────────────

/** Clave del único inventario en modo global. */
export const FINCA_GLOBAL = 'Todas';
export const FINCA_SIN_NOMBRE = 'Sin finca';

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Nombres que `fin_transacciones_ganado.finca` (texto libre) usó y la finca a
 * la que pertenecen hoy. Sale de la reorganización de la migración 099
 * (Carrizal y Andalucía → Supatá; Maryland y Mochuelos → Escocia) y de la
 * decisión de Santiago del 2026-12-02 («aumento emilio» → Escocia).
 */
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

/** Finca de hoy para un texto de finca. Un nombre desconocido se conserva tal cual (sin espacios de más). */
export function fincaCanonica(texto: string | null | undefined): string {
  if (texto == null || texto.trim() === '') return FINCA_SIN_NOMBRE;
  return ALIAS_FINCA[normalizar(texto)] ?? texto.trim().replace(/\s+/g, ' ');
}

// ── Utilidades ──────────────────────────────────────────────────────────────

/** Promedio ponderado de todas las compras de la serie. 0 si no hay compras. */
export function promedioPonderadoCompras(transacciones: TransaccionGanadoCruda[]): number {
  let cabezas = 0;
  let valor = 0;
  for (const t of transacciones) {
    if (t.tipo !== 'compra') continue;
    cabezas += t.cantidad_cabezas;
    valor += t.valor_total;
  }
  return cabezas > 0 ? valor / cabezas : 0;
}

interface Lote {
  fecha: string;
  cabezas: number;
  costoUnitario: number;
}

type Evento =
  | { clase: 'transaccion'; fecha: string; id: string; prioridad: number; t: TransaccionGanadoCruda }
  | { clase: 'movimiento'; fecha: string; id: string; prioridad: number; m: MovimientoInventarioGanadoCrudo };

/**
 * Orden determinista: por fecha; a igual fecha, primero lo que ENTRA
 * (compra, sobrante), luego los traslados y al final lo que SALE (venta,
 * muerte, faltante); a igual clase, por id.
 */
function ordenarEventos(eventos: Evento[]): Evento[] {
  return [...eventos].sort((a, b) => {
    if (a.fecha !== b.fecha) return a.fecha < b.fecha ? -1 : 1;
    if (a.prioridad !== b.prioridad) return a.prioridad - b.prioridad;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

// ── Motor ───────────────────────────────────────────────────────────────────

/**
 * Recorre la serie completa aplicando PEPS por finca.
 *
 * Modo:
 * - Hay aperturas en `movimientos` → PEPS por finca, con esas aperturas.
 * - No hay aperturas pero sí inventario inicial global (fin_parametros) →
 *   PEPS sobre un solo inventario ('Todas'); los traslados no aplican.
 * - Ninguno de los dos → PEPS por finca sin apertura.
 *
 * Cuando una salida consume más cabezas de las que tiene su finca, el
 * faltante se costea al promedio ponderado de las compras y se cuenta en
 * `cabezasSinRespaldo`. Costearlo a cero subestimaría el costo e inflaría el
 * margen, que es justo el error que un reporte financiero no puede cometer en
 * silencio.
 */
export function costearVentasGanado(
  transacciones: TransaccionGanadoCruda[],
  inventarioInicial: InventarioInicialGanado | null,
  movimientos: MovimientoInventarioGanadoCrudo[] = []
): ResultadoCosteoGanado {
  const promedioCompras = promedioPonderadoCompras(transacciones);
  const advertencias: AdvertenciaReporte[] = [];

  const aperturas = movimientos.filter((m) => m.tipo === 'apertura');
  const modo: 'finca' | 'global' = aperturas.length === 0 && inventarioInicial ? 'global' : 'finca';
  const clave = (texto: string | null | undefined) => (modo === 'global' ? FINCA_GLOBAL : fincaCanonica(texto));

  const inventario = new Map<string, Lote[]>();
  const lotes = (finca: string) => {
    let cola = inventario.get(finca);
    if (!cola) {
      cola = [];
      inventario.set(finca, cola);
    }
    return cola;
  };
  /** Inserta un lote respetando el orden por fecha de origen (PEPS). */
  const entrar = (finca: string, lote: Lote) => {
    if (lote.cabezas <= 0) return;
    const cola = lotes(finca);
    let i = cola.length;
    while (i > 0 && cola[i - 1].fecha > lote.fecha) i--;
    cola.splice(i, 0, { ...lote });
  };
  /** Saca `cabezas` de los lotes más viejos. Devuelve los lotes sacados y lo que faltó. */
  const salir = (finca: string, cabezas: number): { sacados: Lote[]; faltante: number } => {
    const cola = lotes(finca);
    const sacados: Lote[] = [];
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
  const costoDe = (sacados: Lote[]) => sacados.reduce((s, l) => s + l.cabezas * l.costoUnitario, 0);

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

  // ── Aperturas ───────────────────────────────────────────────────────────
  if (modo === 'global' && inventarioInicial) {
    entrar(FINCA_GLOBAL, { fecha: '0000-00-00', cabezas: inventarioInicial.cabezas, costoUnitario: inventarioInicial.costoPorCabeza });
  } else {
    for (const a of aperturas) {
      entrar(clave(a.finca), { fecha: '0000-00-00', cabezas: a.cabezas, costoUnitario: a.costo_cabeza ?? promedioCompras });
    }
  }
  const inicial = foto('0000-00-00');

  // ── Eventos ─────────────────────────────────────────────────────────────
  const eventos: Evento[] = [
    ...transacciones.map(
      (t): Evento => ({ clase: 'transaccion', fecha: t.fecha, id: t.id, prioridad: t.tipo === 'compra' ? 0 : 2, t })
    ),
    ...movimientos
      .filter((m) => m.tipo !== 'apertura' && m.tipo !== 'revisado' && !(modo === 'global' && m.tipo === 'traslado'))
      .map(
        (m): Evento => ({
          clase: 'movimiento',
          fecha: m.fecha,
          id: m.id,
          prioridad: m.tipo === 'sobrante' ? 0 : m.tipo === 'traslado' ? 1 : 2,
          m,
        })
      ),
  ];

  const ventas: EventoVentaCosteada[] = [];
  const ajustes: AjusteCosteado[] = [];
  const historial: SnapshotInventario[] = [];
  let cabezasSinRespaldo = 0;

  for (const ev of ordenarEventos(eventos)) {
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
        ventas.push({
          transaccion_id: t.id,
          fecha: t.fecha,
          cabezas: t.cantidad_cabezas,
          cogs: costoDe(sacados) + faltante * promedioCompras,
          finca,
        });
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
        ajustes.push({ movimiento_id: m.id, fecha: m.fecha, tipo: 'sobrante', finca, cabezas: m.cabezas, costo: -m.cabezas * costoUnitario });
      } else if (m.tipo === 'muerte' || m.tipo === 'faltante') {
        const { sacados, faltante } = salir(finca, m.cabezas);
        cabezasSinRespaldo += faltante;
        ajustes.push({
          movimiento_id: m.id,
          fecha: m.fecha,
          tipo: m.tipo,
          finca,
          cabezas: m.cabezas,
          costo: costoDe(sacados) + faltante * promedioCompras,
        });
      }
    }
    historial.push(foto(ev.fecha));
  }

  if (cabezasSinRespaldo > 0) {
    const hayApertura = modo === 'global' || aperturas.length > 0;
    advertencias.push(
      hayApertura
        ? {
            codigo: 'ganado_venta_sin_inventario',
            severidad: 'warning',
            mensaje:
              `Salieron ${cabezasSinRespaldo} cabezas más de las que el inventario de su finca respalda. ` +
              `Se costearon al promedio de compras (${Math.round(promedioCompras).toLocaleString('es-CO')} por cabeza).`,
            valor: cabezasSinRespaldo,
            formatoValor: 'unidades',
          }
        : {
            codigo: 'ganado_sin_costo_inicial',
            severidad: 'warning',
            mensaje:
              `No hay inventario inicial de ganado cargado. ${cabezasSinRespaldo} cabezas vendidas se costearon al ` +
              `promedio de las compras registradas (${Math.round(promedioCompras).toLocaleString('es-CO')} por cabeza). ` +
              `Cárgalo en Configuración → Finanzas para que el costo de venta sea exacto.`,
            valor: cabezasSinRespaldo,
            formatoValor: 'unidades',
          }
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
    costoPromedioFinal: final.cabezas > 0 ? final.valorInventario / final.cabezas : 0,
    cabezasSinRespaldo,
    promedioCompras,
    advertencias,
  };
}

/** Último snapshot con fecha ≤ corte; el inicial si no hay ninguno. */
function snapshotAFecha(resultado: ResultadoCosteoGanado, hasta: string): SnapshotInventario {
  let ultimo: SnapshotInventario = resultado.inicial;
  for (const s of resultado.historial) {
    if (s.fecha > hasta) break;
    ultimo = s;
  }
  return ultimo;
}

/**
 * Valor del inventario de semovientes a una fecha de corte. Antes del primer
 * evento devuelve el inventario inicial (las aperturas).
 *
 * El tercer parámetro se conserva por compatibilidad; el inicial ya viaja en
 * `resultado.inicial`.
 */
export function valorInventarioAFecha(
  resultado: ResultadoCosteoGanado,
  hasta: string,
  _inventarioInicial?: InventarioInicialGanado | null
): { cabezas: number; valor: number } {
  const s = snapshotAFecha(resultado, hasta);
  return { cabezas: s.cabezas, valor: s.valorInventario };
}

/** Cabezas y valor por finca a una fecha de corte. Omite fincas en cero. */
export function inventarioPorFincaAFecha(
  resultado: ResultadoCosteoGanado,
  hasta: string
): { finca: string; cabezas: number; valor: number }[] {
  const s = snapshotAFecha(resultado, hasta);
  return Object.entries(s.porFinca)
    .filter(([, v]) => v.cabezas > 0)
    .map(([finca, v]) => ({ finca, cabezas: v.cabezas, valor: v.valor }))
    .sort((a, b) => b.cabezas - a.cabezas || a.finca.localeCompare(b.finca));
}

/** Costo que el período carga al «Costo de compra del animal»: ventas + ajustes. */
export function costoCompraAnimalEnRango(resultado: ResultadoCosteoGanado, desde: string, hasta: string): number {
  let total = 0;
  for (const v of resultado.ventas) if (v.fecha >= desde && v.fecha <= hasta) total += v.cogs;
  for (const a of resultado.ajustes) if (a.fecha >= desde && a.fecha <= hasta) total += a.costo;
  return total;
}

/**
 * Lee el inventario inicial global de los parámetros financieros.
 * Devuelve null si falta cualquiera de los dos valores — un inventario a
 * medio configurar se trata como no configurado, no como cero. Las aperturas
 * por finca (migración 208) tienen prioridad sobre este valor.
 */
export function leerInventarioInicial(
  parametros: { clave: string; valor: number }[]
): InventarioInicialGanado | null {
  const cabezas = parametros.find((p) => p.clave === 'cabezas_inventario_inicial')?.valor;
  const costo = parametros.find((p) => p.clave === 'costo_cabeza_inventario_inicial')?.valor;
  if (cabezas == null || costo == null || cabezas <= 0) return null;
  return { cabezas, costoPorCabeza: costo };
}
