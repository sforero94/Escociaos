import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import { toast } from 'sonner';
import { DateInput } from '@/components/ui/date-input';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { getSupabase } from '@/utils/supabase/client';
import { obtenerFechaHoy } from '@/utils/fechas';
import { formatCurrency, formatNumber } from '@/utils/format';
import { inventarioSemovientesAlCorte } from '@/utils/calculosUnidades';
import {
  FECHA_ANCLA_CONTEO_GANADO,
  cierresDeMes,
  conciliacionPorFinca,
  fisicoPorFincaAFecha,
  pendientesDeConciliar,
  type PendienteConciliacion,
} from '@/utils/conciliacionGanado';
import type { DatosCrudosReportes, MovimientoInventarioGanadoCrudo } from '@/types/reportesFinancieros';
import { etiquetaDatosAlCorte, formatearDinero } from './formatoUnidades';
import { useInventarioFisicoGanado } from './useInventarioFisicoGanado';

interface Props {
  datos: DatosCrudosReportes;
  /** Fecha de corte por defecto: último día de la última columna, sin pasar de hoy. */
  fechaInicial: string;
  /** Vuelve a leer los datos del reporte después de registrar un ajuste. */
  onRegistrado: () => void;
}

type TipoRegistro = MovimientoInventarioGanadoCrudo['tipo'];

const ETIQUETA_TIPO: Record<string, string> = {
  muerte: 'Muerte',
  faltante: 'Faltante de conteo',
  sobrante: 'Sobrante de conteo',
  traslado: 'Traslado entre fincas',
  revisado: 'No registrar (revisado)',
};

function fechaLarga(iso: string): string {
  const [a, m, d] = iso.split('-');
  return `${d}/${m}/${a}`;
}

/**
 * Inventario de semovientes al corte con su conciliación mensual (decisiones
 * de Santiago, 2026-12-02): Finanzas por finca (PEPS) contra el conteo físico
 * del módulo Ganado, y la lista de movimientos de Ganado sin dinero que
 * Finanzas todavía no registró.
 */
export function InventarioAlCorteCard({ datos, fechaInicial, onRegistrado }: Props) {
  const [fecha, setFecha] = useState(fechaInicial);
  const inv = useMemo(() => inventarioSemovientesAlCorte(datos, fecha), [datos, fecha]);
  const { datos: fisico, error: errorFisico } = useInventarioFisicoGanado();
  const cierres = useMemo(() => cierresDeMes(obtenerFechaHoy()), []);

  const filas = useMemo(() => {
    if (!fisico) return null;
    return conciliacionPorFinca(inv.porFinca, fisicoPorFincaAFecha(fisico.movimientos, fisico.potreros, fisico.fincas, fecha));
  }, [inv, fisico, fecha]);

  const pendientes = useMemo(() => {
    if (!fisico) return [];
    return pendientesDeConciliar(fisico.movimientos, fisico.potreros, fisico.fincas, datos.inventario_ganado ?? []);
  }, [fisico, datos]);

  const antesDelAncla = fecha < FECHA_ANCLA_CONTEO_GANADO;
  const totalFisico = filas?.reduce((s, f) => s + (f.fisico ?? 0), 0) ?? null;

  const tile = (titulo: string, valor: string, sub: string, estimacion: boolean) => (
    <div className="flex-1 min-w-[12rem] rounded-xl border border-gray-200 bg-background p-4">
      <p className="text-sm text-brand-brown/70">{titulo}</p>
      <p className="text-2xl font-semibold text-foreground mt-1 tabular-nums">{valor}</p>
      {estimacion && (
        <span className="inline-block mt-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-900">
          ≈ sobre estimación
        </span>
      )}
      <p className="text-xs text-gray-500 mt-1">{sub}</p>
    </div>
  );

  return (
    <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
      <div className="flex flex-col lg:flex-row lg:items-end gap-3 p-4 border-b border-gray-200">
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-foreground">Inventario de semovientes al corte</h3>
            <span className="text-[11px] font-medium rounded-full bg-muted text-primary-dark border border-primary/25 px-2 py-0.5">
              {etiquetaDatosAlCorte(fecha)}
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-0.5">
            Mismo cálculo que el P&amp;G: PEPS por finca (primeras en entrar, primeras en salir).
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="w-full sm:w-44">
            <label className="block text-sm text-brand-brown/70 mb-1">Cierre de mes</label>
            <select
              className="w-full h-10 rounded-lg border border-input bg-input-background px-3 text-sm"
              value={cierres.includes(fecha) ? fecha : ''}
              onChange={(e) => e.target.value && setFecha(e.target.value)}
            >
              <option value="">Otra fecha</option>
              {cierres.map((c) => (
                <option key={c} value={c}>
                  {fechaLarga(c)}
                </option>
              ))}
            </select>
          </div>
          <div className="w-full sm:w-48">
            <label className="block text-sm text-brand-brown/70 mb-1">Fecha de corte</label>
            <DateInput value={fecha} onChange={(v) => v && setFecha(v)} />
          </div>
        </div>
      </div>

      <div className="p-4 space-y-4">
        <div className="flex flex-wrap gap-3">
          {tile('Cabezas en inventario', formatNumber(inv.cabezas), 'Según Finanzas, al cierre del día de corte', false)}
          {tile('Inventario de semovientes al cierre', formatearDinero(inv.valor), 'PEPS por finca, al costo de compra', inv.estimacion)}
          {tile(
            'Costo promedio por cabeza en inventario',
            inv.costoPromedio == null ? '—' : formatCurrency(inv.costoPromedio),
            'Valor del inventario ÷ cabezas',
            inv.estimacion
          )}
        </div>

        {/* ── Conciliación por finca ─────────────────────────────────────── */}
        <div className="rounded-xl border border-gray-200">
          <div className="px-3 py-2 border-b border-gray-200 bg-gray-50">
            <p className="text-sm font-semibold text-foreground">Conciliación por finca</p>
            <p className="text-xs text-gray-500">
              Finanzas contra el conteo físico del módulo Ganado. El conteo físico es la verdad.
            </p>
          </div>
          {errorFisico ? (
            <p className="p-3 text-sm text-red-700">No se pudo leer el conteo físico: {errorFisico}</p>
          ) : !filas ? (
            <p className="p-3 text-sm text-gray-500">Leyendo el conteo físico…</p>
          ) : (
            <Table className="w-full text-sm">
              <TableHeader>
                <TableRow>
                  <TableHead className="normal-case tracking-normal text-foreground px-2 sm:px-3 py-2 text-left">Finca</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground px-2 sm:px-3 py-2 text-right">Finanzas</TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground px-2 sm:px-3 py-2 text-right"><span className="sm:hidden">Físico</span><span className="hidden sm:inline">Conteo físico</span></TableHead>
                  <TableHead className="normal-case tracking-normal text-foreground px-2 sm:px-3 py-2 text-right"><span className="sm:hidden">Dif.</span><span className="hidden sm:inline">Diferencia</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filas.map((f) => (
                  <TableRow key={f.finca} className="border-t border-gray-200">
                    <TableCell className="px-2 sm:px-3 py-2">{f.finca}</TableCell>
                    <TableCell className="px-2 sm:px-3 py-2 text-right tabular-nums">{formatNumber(f.finanzas)}</TableCell>
                    <TableCell className="px-2 sm:px-3 py-2 text-right tabular-nums">{f.fisico == null ? '—' : formatNumber(f.fisico)}</TableCell>
                    <TableCell
                      className={`px-2 sm:px-3 py-2 text-right tabular-nums font-semibold ${
                        f.diferencia == null ? 'text-gray-500' : f.diferencia === 0 ? 'text-primary' : 'text-red-700'
                      }`}
                    >
                      {f.diferencia == null ? '—' : f.diferencia === 0 ? '0' : `${f.diferencia > 0 ? '+' : ''}${formatNumber(f.diferencia)}`}
                    </TableCell>
                  </TableRow>
                ))}
                <TableRow className="border-t-2 border-primary bg-[#EEF4E4] font-semibold">
                  <TableCell className="px-2 sm:px-3 py-2">Total</TableCell>
                  <TableCell className="px-2 sm:px-3 py-2 text-right tabular-nums">{formatNumber(inv.cabezas)}</TableCell>
                  <TableCell className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {antesDelAncla || totalFisico == null ? '—' : formatNumber(totalFisico)}
                  </TableCell>
                  <TableCell className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {antesDelAncla || totalFisico == null
                      ? '—'
                      : inv.cabezas - totalFisico === 0
                        ? '0'
                        : `${inv.cabezas - totalFisico > 0 ? '+' : ''}${formatNumber(inv.cabezas - totalFisico)}`}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>
          )}
          {antesDelAncla && (
            <p className="px-3 pb-3 text-xs text-gray-500">
              Antes del {fechaLarga(FECHA_ANCLA_CONTEO_GANADO)} no hay conteo físico completo con qué comparar.
            </p>
          )}
        </div>

        {/* ── Pendientes ─────────────────────────────────────────────────── */}
        {fisico && (
          <div className="rounded-xl border border-gray-200">
            <div className="px-3 py-2 border-b border-gray-200 bg-gray-50">
              <p className="text-sm font-semibold text-foreground">
                Movimientos de Ganado sin registrar en Finanzas ({pendientes.length})
              </p>
              <p className="text-xs text-gray-500">
                Muertes, ajustes de conteo y traslados entre fincas, sin dinero, posteriores al{' '}
                {fechaLarga(FECHA_ANCLA_CONTEO_GANADO)}. Una venta o compra con pago se registra en Finanzas como
                transacción; aquí márcala «No registrar».
              </p>
            </div>
            {pendientes.length === 0 ? (
              <p className="flex items-center gap-2 p-3 text-sm text-primary">
                <CheckCircle2 className="w-4 h-4" /> Todo conciliado.
              </p>
            ) : (
              <div className="divide-y divide-gray-200">
                {pendientes.map((p) => (
                  <FilaPendiente key={p.clave} pendiente={p} onRegistrado={onRegistrado} />
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          <Info className="w-4 h-4 mt-0.5 text-blue-600 flex-shrink-0" />
          Foto a una fecha, no promedio del periodo. Las muertes y los faltantes que registres aquí entran al «Costo de
          compra del animal» del P&amp;G, y se ven en el detalle de esa cifra.
        </div>

        {inv.estimacion && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-600 flex-shrink-0" />
            Valor costeado sobre estimación: {formatNumber(inv.cabezasSinRespaldo)} cabezas salieron sin lote que las
            respalde en su finca
            {inv.inventarioInicialCargado
              ? '.'
              : ' ni inventario inicial. Carga el inventario inicial por finca (migración 208).'}
          </div>
        )}

        <p className="text-xs text-gray-500">
          La finca de cada transacción se agrupa por su nombre de hoy (Carrizal y Andalucía → Supatá). No es un balance
          general.
        </p>
      </div>
    </div>
  );
}

function FilaPendiente({ pendiente: p, onRegistrado }: { pendiente: PendienteConciliacion; onRegistrado: () => void }) {
  const opciones: TipoRegistro[] = [...p.tiposPosibles, 'revisado'];
  const [tipo, setTipo] = useState<TipoRegistro>(opciones[0]);
  const [observaciones, setObservaciones] = useState('');
  const [guardando, setGuardando] = useState(false);

  const handleRegistrar = async () => {
    if (tipo === 'revisado' && observaciones.trim() === '') {
      toast.error('Escribe por qué no se registra.');
      return;
    }
    setGuardando(true);
    try {
      const { error } = await (getSupabase().from('fin_inventario_ganado_movimientos' as any) as any).insert({
        fecha: p.fecha,
        tipo,
        finca: p.finca,
        finca_destino: tipo === 'traslado' ? p.fincaDestino : null,
        cabezas: p.cabezas,
        gan_movimiento_id: p.ganMovimientoId,
        gan_grupo_id: p.ganGrupoId,
        observaciones: observaciones.trim() || null,
      });
      if (error) throw new Error(error.message);
      toast.success(tipo === 'revisado' ? 'Marcado como revisado.' : 'Registrado en Finanzas.');
      onRegistrado();
    } catch (e) {
      toast.error(`No se guardó: ${e instanceof Error ? e.message : 'error desconocido'}`);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="flex flex-col lg:flex-row lg:items-center gap-3 p-3">
      <div className="flex-1 min-w-0 text-sm">
        <p className="font-medium text-foreground">
          {fechaLarga(p.fecha)} · {p.clase === 'traslado' ? `${p.finca} → ${p.fincaDestino}` : p.finca} ·{' '}
          {formatNumber(p.cabezas)} {p.cabezas === 1 ? 'cabeza' : 'cabezas'}
        </p>
        <p className="text-xs text-gray-500">
          {p.clase === 'traslado' ? 'Traslado entre fincas' : 'Ajuste de conteo en Ganado'}
          {p.notas ? ` · «${p.notas}»` : ''}
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2 lg:w-[34rem]">
        <select
          className="h-10 rounded-lg border border-input bg-input-background px-3 text-sm sm:w-48"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoRegistro)}
        >
          {opciones.map((o) => (
            <option key={o} value={o}>
              {ETIQUETA_TIPO[o]}
            </option>
          ))}
        </select>
        <Input
          className="flex-1"
          placeholder={tipo === 'revisado' ? 'Por qué no se registra (obligatorio)' : 'Observaciones'}
          value={observaciones}
          onChange={(e) => setObservaciones(e.target.value)}
        />
        <Button onClick={handleRegistrar} disabled={guardando}>
          {guardando ? 'Guardando…' : 'Registrar'}
        </Button>
      </div>
    </div>
  );
}
