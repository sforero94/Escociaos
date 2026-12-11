// Carga de datos para /finanzas/reportes. SOLO fetching y normalización:
// toda la lógica de cálculo vive en los motores puros de `src/utils/`.
//
// Una sola carga por año alimenta las 4 vistas y los 2 reportes. Filtrar por
// negocio en memoria es más barato que 8 consultas distintas, y garantiza que
// el P&G y el Flujo de Caja nunca discrepen por haber leído la base en
// momentos distintos.

import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '@/utils/supabase/client';
import { fetchAll } from '@/utils/supabase/fetchAll';
import { obtenerFechaHoy } from '@/utils/fechas';
import type {
  DatosCrudosReportes,
  GastoCrudo,
  IngresoCrudo,
  MovimientoInventarioGanadoCrudo,
  ParametroFinanciero,
  TipoCosto,
  TransaccionGanadoCruda,
} from '@/types/reportesFinancieros';

interface FilaCatalogo {
  id: string;
  nombre: string;
  tipo_costo?: string | null;
}

interface FilaGasto {
  id: string;
  fecha: string;
  negocio_id: string;
  valor: number | string;
  estado: string | null;
  categoria_id: string | null;
  concepto_id: string | null;
  nombre: string | null;
  proveedor_id: string | null;
  created_at: string | null;
}

interface FilaIngreso {
  id: string;
  fecha: string;
  negocio_id: string;
  valor: number | string;
  categoria_id: string | null;
  cosecha: string | null;
  cantidad: number | string | null;
  nombre: string | null;
  comprador_id: string | null;
  cliente: string | null;
}

interface FilaGanado {
  id: string;
  fecha: string;
  tipo: string;
  cantidad_cabezas: number | string;
  kilos_pagados: number | string | null;
  valor_total: number | string;
  cliente_proveedor: string | null;
  finca: string | null;
}

interface FilaInventarioGanado {
  id: string;
  fecha: string;
  tipo: MovimientoInventarioGanadoCrudo['tipo'];
  finca: string;
  finca_destino: string | null;
  cabezas: number | string;
  costo_cabeza: number | string | null;
  observaciones: string | null;
  gan_movimiento_id: string | null;
  gan_grupo_id: string | null;
}

/** PostgREST responde PGRST205 (o 42P01) cuando la tabla no existe en el esquema. */
function esTablaInexistente(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST205' || error?.code === '42P01';
}

interface FilaParametro {
  clave: string;
  anio: number | null;
  negocio_id: string | null;
  valor: number | string;
}

/** PostgREST devuelve NUMERIC como string para no perder precisión. */
function num(valor: number | string | null | undefined): number {
  if (valor == null) return 0;
  const n = typeof valor === 'number' ? valor : parseFloat(valor);
  return Number.isFinite(n) ? n : 0;
}

function numONull(valor: number | string | null | undefined): number | null {
  if (valor == null) return null;
  const n = typeof valor === 'number' ? valor : parseFloat(valor);
  return Number.isFinite(n) ? n : null;
}

function comoTipoCosto(valor: string | null | undefined): TipoCosto | null {
  return valor === 'directo' || valor === 'indirecto' ? valor : null;
}

export interface EstadoReportesData {
  datos: DatosCrudosReportes | null;
  loading: boolean;
  error: string | null;
  recargar: () => void;
}

export function useReportesFinancierosData(anio: number): EstadoReportesData {
  const [datos, setDatos] = useState<DatosCrudosReportes | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  // Clave de string, no identidad de objeto: evita el refetch en cada render
  // del padre que sufría el P&G anterior.
  const ultimaClave = useRef<string>('');

  const recargar = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    const clave = `${anio}|${nonce}`;
    if (ultimaClave.current === clave) return;
    ultimaClave.current = clave;

    let cancelado = false;

    async function cargar() {
      setLoading(true);
      setError(null);

      try {
        const supabase = getSupabase();

        // El modo cosecha necesita el 2º semestre del año anterior, así que la
        // ventana de gastos siempre cubre dos años.
        const desdeGastos = `${anio - 1}-01-01`;
        const hastaGastos = `${anio}-12-31`;

        const [
          negociosRes,
          categoriasGastoRes,
          conceptosRes,
          categoriasIngresoRes,
          gastosRes,
          ingresosRes,
          ganadoRes,
          parametrosRes,
          proveedoresRes,
          compradoresRes,
          inventarioGanadoRes,
        ] = await Promise.all([
          supabase.from('fin_negocios').select('id, nombre').order('nombre'),
          // `tipo_costo` viene de la migración 051 y no está en database.ts.
          (supabase.from('fin_categorias_gastos') as any).select('id, nombre, tipo_costo'),
          (supabase.from('fin_conceptos_gastos') as any).select('id, nombre, tipo_costo'),
          supabase.from('fin_categorias_ingresos').select('id, nombre'),
          fetchAll<FilaGasto>((desde, hasta) =>
            supabase
              .from('fin_gastos')
              .select('id, fecha, negocio_id, valor, estado, categoria_id, concepto_id, nombre, proveedor_id, created_at')
              .gte('fecha', desdeGastos)
              .lte('fecha', hastaGastos)
              .order('id')
              .range(desde, hasta)
          ),
          // Solo 219 filas en total; traerlas completas evita tener que razonar
          // sobre qué ventana necesita cada modo del reporte.
          fetchAll<FilaIngreso>((desde, hasta) =>
            supabase
              .from('fin_ingresos')
              .select('id, fecha, negocio_id, valor, categoria_id, cosecha, cantidad, nombre, comprador_id, cliente')
              .order('id')
              .range(desde, hasta)
          ),
          // Histórico COMPLETO: el costeo PEPS del ganado es
          // path-dependent y recortar la serie cambiaría el costo de venta.
          // `es_hato=false` excluye las transacciones del Hato Lechero
          // (migración 059): una vaca del hato nunca se compró, así que
          // costearla al promedio ponderado de compra de la ceba infla el
          // COGS. Ver CLAUDE.md raíz, SOW 0 de `docs/plan_hato_produccion_rework.md`.
          fetchAll<FilaGanado>((desde, hasta) =>
            (supabase.from('fin_transacciones_ganado') as any)
              .select('id, fecha, tipo, cantidad_cabezas, kilos_pagados, valor_total, cliente_proveedor, finca')
              .eq('es_hato', false)
              .order('id')
              .range(desde, hasta)
          ),
          (supabase.from('fin_parametros' as any) as any).select('clave, anio, negocio_id, valor'),
          // Solo para nombrar la contraparte en el detalle por cifra de Unidades.
          supabase.from('fin_proveedores').select('id, nombre'),
          supabase.from('fin_compradores').select('id, nombre'),
          // Aperturas por finca, traslados y ajustes del inventario de ganado
          // (migración 208). Alimentan el costeo PEPS por finca.
          (supabase.from('fin_inventario_ganado_movimientos' as any) as any)
            .select('id, fecha, tipo, finca, finca_destino, cabezas, costo_cabeza, observaciones, gan_movimiento_id, gan_grupo_id')
            .order('fecha'),
        ]);

        if (cancelado) return;

        const errores = [
          negociosRes.error,
          categoriasGastoRes.error,
          conceptosRes.error,
          categoriasIngresoRes.error,
          parametrosRes.error,
          proveedoresRes.error,
          compradoresRes.error,
          // Migración 208 (aplicada 2026-12-02). Solo si la tabla no existe el
          // costeo cae al modo anterior; cualquier otro error rompe el reporte.
          esTablaInexistente(inventarioGanadoRes.error) ? null : inventarioGanadoRes.error,
        ].filter(Boolean);
        if (errores.length > 0) throw new Error(errores[0]!.message);

        const catGastos = new Map<string, FilaCatalogo>(
          ((categoriasGastoRes.data ?? []) as FilaCatalogo[]).map((c) => [c.id, c])
        );
        const conceptos = new Map<string, FilaCatalogo>(
          ((conceptosRes.data ?? []) as FilaCatalogo[]).map((c) => [c.id, c])
        );
        const catIngresos = new Map<string, FilaCatalogo>(
          ((categoriasIngresoRes.data ?? []) as FilaCatalogo[]).map((c) => [c.id, c])
        );

        const proveedores = new Map<string, string>(
          ((proveedoresRes.data ?? []) as FilaCatalogo[]).map((c) => [c.id, c.nombre])
        );
        const compradores = new Map<string, string>(
          ((compradoresRes.data ?? []) as FilaCatalogo[]).map((c) => [c.id, c.nombre])
        );

        const gastos: GastoCrudo[] = gastosRes.filas.map((g) => {
          const cat = g.categoria_id ? catGastos.get(g.categoria_id) : undefined;
          const con = g.concepto_id ? conceptos.get(g.concepto_id) : undefined;
          return {
            id: g.id,
            fecha: g.fecha,
            negocio_id: g.negocio_id,
            valor: num(g.valor),
            estado: g.estado,
            categoria_id: g.categoria_id,
            categoria_nombre: cat?.nombre ?? null,
            categoria_tipo_costo: comoTipoCosto(cat?.tipo_costo),
            concepto_id: g.concepto_id,
            concepto_nombre: con?.nombre ?? null,
            concepto_tipo_costo: comoTipoCosto(con?.tipo_costo),
            nombre: g.nombre,
            contraparte: g.proveedor_id ? proveedores.get(g.proveedor_id) ?? null : null,
            created_at: g.created_at,
          };
        });

        const ingresos: IngresoCrudo[] = ingresosRes.filas.map((i) => ({
          id: i.id,
          fecha: i.fecha,
          negocio_id: i.negocio_id,
          valor: num(i.valor),
          categoria_id: i.categoria_id,
          categoria_nombre: i.categoria_id ? catIngresos.get(i.categoria_id)?.nombre ?? null : null,
          cosecha: i.cosecha,
          cantidad: numONull(i.cantidad),
          nombre: i.nombre,
          contraparte: (i.comprador_id ? compradores.get(i.comprador_id) : null) ?? i.cliente ?? null,
        }));

        const ganado: TransaccionGanadoCruda[] = ganadoRes.filas
          .filter((t) => t.tipo === 'compra' || t.tipo === 'venta')
          .map((t) => ({
            id: t.id,
            fecha: t.fecha,
            tipo: t.tipo as 'compra' | 'venta',
            cantidad_cabezas: num(t.cantidad_cabezas),
            kilos_pagados: numONull(t.kilos_pagados),
            valor_total: num(t.valor_total),
            contraparte: t.cliente_proveedor,
            finca: t.finca,
          }));

        const parametros: ParametroFinanciero[] = ((parametrosRes.data ?? []) as FilaParametro[]).map(
          (p) => ({
            clave: p.clave,
            anio: p.anio,
            negocio_id: p.negocio_id,
            valor: num(p.valor),
          })
        );

        const inventario_ganado: MovimientoInventarioGanadoCrudo[] = (
          (esTablaInexistente(inventarioGanadoRes.error) ? [] : inventarioGanadoRes.data ?? []) as FilaInventarioGanado[]
        ).map((m) => ({
          id: m.id,
          fecha: m.fecha,
          tipo: m.tipo,
          finca: m.finca,
          finca_destino: m.finca_destino,
          cabezas: num(m.cabezas),
          costo_cabeza: numONull(m.costo_cabeza),
          observaciones: m.observaciones,
          gan_movimiento_id: m.gan_movimiento_id,
          gan_grupo_id: m.gan_grupo_id,
        }));

        setDatos({
          anio,
          negocios: (negociosRes.data ?? []) as { id: string; nombre: string }[],
          ingresos,
          gastos,
          ganado,
          parametros,
          inventario_ganado,
          truncado: gastosRes.truncado || ingresosRes.truncado || ganadoRes.truncado,
          leido_en: obtenerFechaHoy(),
        });
      } catch (e) {
        if (!cancelado) {
          setError(e instanceof Error ? e.message : 'No se pudieron cargar los datos del reporte.');
          setDatos(null);
        }
      } finally {
        if (!cancelado) setLoading(false);
      }
    }

    cargar();
    return () => {
      cancelado = true;
    };
  }, [anio, nonce]);

  return { datos, loading, error, recargar };
}
