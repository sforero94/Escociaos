// Piezas compartidas por el P&G y el Flujo de Caja. Lógica pura.

import type {
  AdvertenciaReporte,
  DatosCrudosReportes,
  VistaReporte,
} from '../types/reportesFinancieros.ts';
import {
  NEGOCIO_AGUACATE,
  NEGOCIO_GANADO,
  NEGOCIO_HATO,
  VISTAS,
} from '../types/reportesFinancieros.ts';

export interface AlcanceVista {
  /** Negocios cuyos gastos e ingresos entran en el reporte. */
  negocioIds: Set<string>;
  /** ¿Se incluyen las transacciones de `fin_transacciones_ganado`? */
  incluyeGanado: boolean;
  /** ¿Se incluyen los ingresos etiquetados por cosecha de aguacate? */
  incluyeAguacate: boolean;
  nombreVista: string;
  nombrePorNegocio: Map<string, string>;
}

/**
 * Traduce una vista a los negocios que la componen.
 *
 * `global` incluye TODOS los negocios, también los que no tienen vista propia
 * (Oficina Central, Caballos, Agrícola, Finca de Descanso). Decisión del
 * dueño: esos negocios existen solo dentro de Global.
 */
export function resolverAlcance(datos: DatosCrudosReportes, vista: VistaReporte): AlcanceVista {
  const nombrePorNegocio = new Map(datos.negocios.map((n) => [n.id, n.nombre]));
  const idPorNombre = new Map(datos.negocios.map((n) => [n.nombre, n.id]));
  const nombreVista = VISTAS.find((v) => v.key === vista)?.label ?? vista;

  if (vista === 'global') {
    return {
      negocioIds: new Set(datos.negocios.map((n) => n.id)),
      incluyeGanado: true,
      incluyeAguacate: true,
      nombreVista,
      nombrePorNegocio,
    };
  }

  const nombre =
    vista === 'aguacate' ? NEGOCIO_AGUACATE : vista === 'ganado' ? NEGOCIO_GANADO : NEGOCIO_HATO;
  const id = idPorNombre.get(nombre);

  return {
    negocioIds: new Set(id ? [id] : []),
    incluyeGanado: vista === 'ganado',
    incluyeAguacate: vista === 'aguacate',
    nombreVista,
    nombrePorNegocio,
  };
}

export interface DuplicadosGanado {
  ingresosExcluidos: Set<string>;
  gastosExcluidos: Set<string>;
  advertencias: AdvertenciaReporte[];
}

/**
 * Defensa permanente contra el ganado contabilizado dos veces.
 *
 * Hubo tres scripts manuales (`src/sql/cleanup_ganado_duplicates_*.sql`) que
 * borraban de `fin_gastos`/`fin_ingresos` las filas espejo de una transacción
 * de ganado. Hoy la base está limpia (verificado 2026-07-21: 0 coincidencias),
 * pero nada impide que alguien vuelva a registrar una venta de ganado por los
 * dos caminos. Si eso pasa, el reporte lo detecta y lo dice, en vez de duplicar
 * el ingreso en silencio.
 *
 * Criterio de match: misma fecha y diferencia de valor menor a $1.
 */
export function detectarDuplicadosGanado(datos: DatosCrudosReportes): DuplicadosGanado {
  const ingresosExcluidos = new Set<string>();
  const gastosExcluidos = new Set<string>();
  const advertencias: AdvertenciaReporte[] = [];
  let montoDuplicado = 0;

  for (const t of datos.ganado) {
    if (t.tipo === 'venta') {
      for (const i of datos.ingresos) {
        if (i.fecha === t.fecha && Math.abs(i.valor - t.valor_total) < 1 && !ingresosExcluidos.has(i.id)) {
          ingresosExcluidos.add(i.id);
          montoDuplicado += i.valor;
          break;
        }
      }
    } else {
      for (const g of datos.gastos) {
        if (g.fecha === t.fecha && Math.abs(g.valor - t.valor_total) < 1 && !gastosExcluidos.has(g.id)) {
          gastosExcluidos.add(g.id);
          montoDuplicado += g.valor;
          break;
        }
      }
    }
  }

  if (montoDuplicado > 0) {
    advertencias.push({
      codigo: 'ganado_posible_duplicado',
      severidad: 'warning',
      mensaje:
        `Se detectaron ${ingresosExcluidos.size + gastosExcluidos.size} registros en Gastos/Ingresos que coinciden ` +
        `en fecha y valor con transacciones de ganado. Se excluyeron del reporte para no contarlos dos veces.`,
      valor: montoDuplicado,
    });
  }

  return { ingresosExcluidos, gastosExcluidos, advertencias };
}

/** Advertencia por gastos que quedaron fuera del reporte por no estar confirmados. */
export function advertenciaPendientes(total: number, cantidad: number): AdvertenciaReporte | null {
  if (total <= 0) return null;
  return {
    codigo: 'gastos_pendientes',
    severidad: 'info',
    mensaje:
      `${cantidad} ${cantidad === 1 ? 'gasto pendiente' : 'gastos pendientes'} por confirmar no ` +
      `están incluidos en este reporte.`,
    valor: total,
  };
}

// ── Aviso de captura reciente (ESCO-201) ────────────────────────────────────
//
// Informativo y nada más: no toca ninguna cifra. Le dice al lector hasta
// cuándo llega la captura de gastos y qué mes recién cerrado puede faltar.
// Hay una copia a mano en `reportes-financieros.ts` (ambos árboles edge);
// `capturaRecienteReportes.test.ts` exige que produzcan el mismo texto.

/** Días tras el cierre de un mes durante los que se avisa que puede faltar captura. */
export const DIAS_AVISO_MES_CERRADO = 15;

const NOMBRES_MES = [
  'enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
  'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre',
];

/** Días entre dos fechas 'YYYY-MM-DD' (hasta − desde). Aritmética de calendario, sin huso. */
function diasEntreFechas(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000);
}

function dos(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * Día calendario en Bogotá de un `timestamptz`. Colombia es UTC−5 fijo (sin
 * horario de verano desde 1993), así que la conversión es un desfase
 * explícito — nunca el huso del navegador ni el día UTC. No importa
 * `diaBogota()` de `fechas.ts` a propósito: este módulo entra en el bundle de
 * `esco-consultas` y su grafo de imports está cerrado y vigilado.
 */
function diaEnBogota(iso: string): string {
  const d = new Date(Date.parse(iso) - 5 * 60 * 60 * 1000);
  return `${d.getUTCFullYear()}-${dos(d.getUTCMonth() + 1)}-${dos(d.getUTCDate())}`;
}

/**
 * Avisos 'info' de captura reciente:
 *   • «Último gasto registrado: dd/mm (hace N días).» — del `created_at` más
 *     reciente, convertido a día Bogotá (un gasto de las 21:30 del 4-dic
 *     es 02:30Z del 5 y debe leerse 04/12).
 *   • «Los gastos de {mes} pueden estar incompletos…» — si el mes anterior a
 *     `hoy` cerró hace menos de `DIAS_AVISO_MES_CERRADO` días y cae dentro de
 *     algún rango de egresos del reporte.
 *
 * `hoy` es el día local del lector ('YYYY-MM-DD', `obtenerFechaHoy()`); entra
 * como argumento para que la función sea pura.
 */
export function advertenciaCapturaReciente(
  gastos: { created_at?: string | null }[],
  hoy: string,
  rangos: { desde: string; hasta: string }[]
): AdvertenciaReporte[] {
  const avisos: AdvertenciaReporte[] = [];
  const [anioHoy, mesHoy, diaHoy] = hoy.split('-').map(Number);

  // (a) Último gasto registrado.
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
    const dia = diaEnBogota(ultimoIso);
    const [a, m, d] = dia.split('-');
    const fecha = Number(a) === anioHoy ? `${d}/${m}` : `${d}/${m}/${a}`;
    const dias = Math.max(0, diasEntreFechas(dia, hoy));
    const hace = dias === 0 ? 'hoy' : `hace ${dias} ${dias === 1 ? 'día' : 'días'}`;
    avisos.push({
      codigo: 'captura_ultimo_gasto',
      severidad: 'info',
      mensaje: `Último gasto registrado: ${fecha} (${hace}).`,
    });
  }

  // (b) Mes recién cerrado. Ningún mes dura menos de 15 días, así que solo
  // el mes anterior a `hoy` puede haber cerrado hace menos de 15 días, y
  // cerró hace exactamente `diaHoy` días.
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
        severidad: 'info',
        mensaje:
          `Los gastos de ${nombre} pueden estar incompletos: el mes cerró hace ${diaHoy} ` +
          `${diaHoy === 1 ? 'día' : 'días'} y puede faltar captura.`,
      });
    }
  }

  return avisos;
}

/** Suma sin sorpresas de punto flotante acumuladas en las líneas. */
export function redondearPesos(valor: number): number {
  return Math.round(valor);
}
