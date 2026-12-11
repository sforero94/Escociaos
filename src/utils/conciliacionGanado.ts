// Conciliación mensual del inventario de ganado de ceba: Finanzas contra el
// conteo físico del módulo Ganado. Lógica pura, sin Supabase.
//
// Decisiones de Santiago (2026-12-02):
//   * El conteo físico es la verdad. Finanzas se ajusta a él, nunca al revés.
//   * El ancla es el conteo completo del 17-ago-2026: antes de esa fecha no
//     hay conteo físico completo con el que comparar.
//   * Un movimiento de Ganado sin dinero (muerte, ajuste de conteo, traslado
//     entre fincas propias) se registra en Finanzas en la tabla de la
//     migración 208. Lo que tiene dinero (compra, venta) va por
//     fin_transacciones_ganado y su movimiento se confirma desde allí.
//
// La finca se compara por su nombre de hoy (`fincaCanonica`), igual que el
// costeo PEPS.

import { fincaCanonica } from './costoVentaGanado.ts';
import type { MovimientoInventarioGanadoCrudo } from '../types/reportesFinancieros.ts';

/** Conteo físico completo que ancla la conciliación (decisión de Santiago). */
export const FECHA_ANCLA_CONTEO_GANADO = '2026-08-17';

export interface GanMovimientoConciliable {
  id: string;
  tipo: string;
  estado: string;
  fecha: string;
  novillos_delta: number;
  toros_delta: number;
  potrero_origen_id: string | null;
  potrero_destino_id: string | null;
  grupo_id: string | null;
  transaccion_ganado_id: string | null;
  notas: string | null;
}

export interface PotreroFinca {
  id: string;
  finca_id: string;
}

export interface FincaNombre {
  id: string;
  nombre: string;
}

/** Potrero que afecta un movimiento: destino si entran cabezas, origen si salen. */
function potreroAfectado(m: GanMovimientoConciliable): string | null {
  const delta = m.novillos_delta + m.toros_delta;
  return delta >= 0 ? m.potrero_destino_id ?? m.potrero_origen_id : m.potrero_origen_id ?? m.potrero_destino_id;
}

function resolverFinca(potreros: PotreroFinca[], fincas: FincaNombre[]) {
  const fincaDePotrero = new Map(potreros.map((p) => [p.id, p.finca_id]));
  const nombreDeFinca = new Map(fincas.map((f) => [f.id, f.nombre]));
  return (potreroId: string | null): string | null => {
    if (!potreroId) return null;
    const fincaId = fincaDePotrero.get(potreroId);
    const nombre = fincaId ? nombreDeFinca.get(fincaId) : undefined;
    return nombre ? fincaCanonica(nombre) : null;
  };
}

/**
 * Cabezas físicas por finca al cierre de `fecha`, desde los movimientos
 * confirmados. null antes del ancla: no hay conteo completo con qué comparar.
 */
export function fisicoPorFincaAFecha(
  movimientos: GanMovimientoConciliable[],
  potreros: PotreroFinca[],
  fincas: FincaNombre[],
  fecha: string
): Map<string, number> | null {
  if (fecha < FECHA_ANCLA_CONTEO_GANADO) return null;
  const finca = resolverFinca(potreros, fincas);
  const total = new Map<string, number>();
  for (const m of movimientos) {
    if (m.estado !== 'confirmado' || m.fecha > fecha) continue;
    const f = finca(potreroAfectado(m));
    if (!f) continue;
    total.set(f, (total.get(f) ?? 0) + m.novillos_delta + m.toros_delta);
  }
  return total;
}

export interface FilaConciliacion {
  finca: string;
  finanzas: number;
  /** null antes del ancla. */
  fisico: number | null;
  /** finanzas − físico. null sin físico. */
  diferencia: number | null;
}

/** Une Finanzas y físico por finca. Omite las fincas en cero en los dos lados. */
export function conciliacionPorFinca(
  finanzas: { finca: string; cabezas: number }[],
  fisico: Map<string, number> | null
): FilaConciliacion[] {
  const fincas = new Set<string>([...finanzas.map((f) => f.finca), ...(fisico ? [...fisico.keys()] : [])]);
  const filas: FilaConciliacion[] = [];
  for (const finca of fincas) {
    const fin = finanzas.find((f) => f.finca === finca)?.cabezas ?? 0;
    const fis = fisico ? fisico.get(finca) ?? 0 : null;
    if (fin === 0 && (fis ?? 0) === 0) continue;
    filas.push({ finca, finanzas: fin, fisico: fis, diferencia: fis == null ? null : fin - fis });
  }
  return filas.sort((a, b) => b.finanzas - a.finanzas || a.finca.localeCompare(b.finca));
}

export interface PendienteConciliacion {
  /** Clave estable para la lista. */
  clave: string;
  fecha: string;
  clase: 'ajuste' | 'traslado';
  /** Finca afectada (en un traslado, la de origen). */
  finca: string;
  fincaDestino: string | null;
  cabezas: number;
  /** Tipos que tiene sentido registrar en Finanzas para este movimiento. */
  tiposPosibles: ('muerte' | 'faltante' | 'sobrante' | 'traslado')[];
  ganMovimientoId: string | null;
  ganGrupoId: string | null;
  notas: string | null;
}

/**
 * Movimientos de Ganado posteriores al ancla, sin dinero, que Finanzas todavía
 * no registró ni marcó como revisados: muertes, ajustes de conteo y traslados
 * entre fincas distintas. Un traslado dentro de la misma finca no cambia el
 * inventario de ninguna finca y no aparece.
 */
export function pendientesDeConciliar(
  movimientos: GanMovimientoConciliable[],
  potreros: PotreroFinca[],
  fincas: FincaNombre[],
  registrados: MovimientoInventarioGanadoCrudo[]
): PendienteConciliacion[] {
  const finca = resolverFinca(potreros, fincas);
  const movimientosRegistrados = new Set(registrados.map((r) => r.gan_movimiento_id).filter(Boolean));
  // Un registro sin finca destino («revisado») cierra el grupo entero; un traslado
  // registrado cierra solo su par origen → destino, con la misma clave del índice
  // único de la 208: (gan_grupo_id, lower(btrim(finca)), lower(btrim(finca_destino))).
  const normFinca = (f: string) => f.replace(/^ +| +$/g, '').toLowerCase();
  const clavePar = (grupo: string, origen: string, destino: string) =>
    `${grupo}|${normFinca(origen)}|${normFinca(destino)}`;
  const gruposRegistrados = new Set(
    registrados.filter((r) => r.gan_grupo_id && r.finca_destino == null).map((r) => r.gan_grupo_id)
  );
  const paresRegistrados = new Set(
    registrados
      .filter((r) => r.gan_grupo_id && r.finca_destino != null)
      .map((r) => clavePar(r.gan_grupo_id as string, r.finca, r.finca_destino as string))
  );
  const despues = movimientos.filter((m) => m.estado === 'confirmado' && m.fecha > FECHA_ANCLA_CONTEO_GANADO);
  const pendientes: PendienteConciliacion[] = [];

  for (const m of despues) {
    if (m.tipo !== 'muerte' && m.tipo !== 'ajuste') continue;
    if (movimientosRegistrados.has(m.id)) continue;
    const delta = m.novillos_delta + m.toros_delta;
    if (delta === 0) continue;
    pendientes.push({
      clave: `mov_${m.id}`,
      fecha: m.fecha,
      clase: 'ajuste',
      finca: finca(potreroAfectado(m)) ?? 'Sin finca',
      fincaDestino: null,
      cabezas: Math.abs(delta),
      tiposPosibles: delta > 0 ? ['sobrante'] : m.tipo === 'muerte' ? ['muerte'] : ['faltante', 'muerte'],
      ganMovimientoId: m.id,
      ganGrupoId: null,
      notas: m.notas,
    });
  }

  // Traslados: el neto por finca dentro de cada grupo dice qué cruzó de finca.
  const grupos = new Map<string, GanMovimientoConciliable[]>();
  for (const m of despues) {
    if (m.tipo !== 'traslado_entrada' && m.tipo !== 'traslado_salida') continue;
    if (!m.grupo_id || gruposRegistrados.has(m.grupo_id)) continue;
    const g = grupos.get(m.grupo_id) ?? [];
    g.push(m);
    grupos.set(m.grupo_id, g);
  }
  for (const [grupoId, filas] of grupos) {
    const neto = new Map<string, number>();
    for (const m of filas) {
      const f = finca(potreroAfectado(m)) ?? 'Sin finca';
      neto.set(f, (neto.get(f) ?? 0) + m.novillos_delta + m.toros_delta);
    }
    const salen = [...neto].filter(([, n]) => n < 0).map(([f, n]) => ({ finca: f, cabezas: -n }));
    const entran = [...neto].filter(([, n]) => n > 0).map(([f, n]) => ({ finca: f, cabezas: n }));
    // Reparto voraz origen → destino. Un grupo sin cruce de finca no produce nada.
    let i = 0;
    let j = 0;
    while (i < salen.length && j < entran.length) {
      const n = Math.min(salen[i].cabezas, entran[j].cabezas);
      if (!paresRegistrados.has(clavePar(grupoId, salen[i].finca, entran[j].finca))) pendientes.push({
        clave: `grupo_${grupoId}_${salen[i].finca}_${entran[j].finca}`,
        fecha: filas[0].fecha,
        clase: 'traslado',
        finca: salen[i].finca,
        fincaDestino: entran[j].finca,
        cabezas: n,
        tiposPosibles: ['traslado'],
        ganMovimientoId: null,
        ganGrupoId: grupoId,
        notas: filas.find((x) => x.notas)?.notas ?? null,
      });
      salen[i].cabezas -= n;
      entran[j].cabezas -= n;
      if (salen[i].cabezas === 0) i++;
      if (entran[j].cabezas === 0) j++;
    }
  }

  return pendientes.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.clave.localeCompare(b.clave)));
}

/** Últimos días de mes desde el mes del ancla hasta el mes de `hoy` (incluido), del más reciente al más viejo. */
export function cierresDeMes(hoy: string): string[] {
  const [anioAncla, mesAncla] = FECHA_ANCLA_CONTEO_GANADO.split('-').map(Number);
  const [anioHoy, mesHoy] = hoy.split('-').map(Number);
  const cierres: string[] = [];
  let anio = anioAncla;
  let mes = mesAncla;
  while (anio < anioHoy || (anio === anioHoy && mes <= mesHoy)) {
    const ultimo = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(ultimo).padStart(2, '0')}`;
    cierres.push(fecha > hoy ? hoy : fecha);
    mes += 1;
    if (mes > 12) {
      mes = 1;
      anio += 1;
    }
  }
  return cierres.reverse();
}
