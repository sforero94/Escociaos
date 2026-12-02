import { useMemo, useState } from 'react';
import { AlertTriangle, Info } from 'lucide-react';
import { DateInput } from '@/components/ui/date-input';
import { formatCurrency, formatNumber } from '@/utils/format';
import { inventarioSemovientesAlCorte } from '@/utils/calculosUnidades';
import type { DatosCrudosReportes } from '@/types/reportesFinancieros';
import { etiquetaDatosAlCorte, formatearDinero } from './formatoUnidades';

interface Props {
  datos: DatosCrudosReportes;
  /** Fecha de corte por defecto: último día de la última columna, sin pasar de hoy. */
  fechaInicial: string;
}

/**
 * Inventario de semovientes al corte (§5.2 y §8 del PRD). Es una foto a una
 * fecha, no un promedio del período, y usa el mismo cálculo que el P&G.
 */
export function InventarioAlCorteCard({ datos, fechaInicial }: Props) {
  const [fecha, setFecha] = useState(fechaInicial);
  const inv = useMemo(() => inventarioSemovientesAlCorte(datos, fecha), [datos, fecha]);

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
      <div className="flex flex-col sm:flex-row sm:items-end gap-3 p-4 border-b border-gray-200">
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-foreground">Inventario de semovientes al corte</h3>
            <span className="text-[11px] font-medium rounded-full bg-muted text-primary-dark border border-primary/25 px-2 py-0.5">
              {etiquetaDatosAlCorte(fecha)}
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-0.5">Mismo cálculo que el P&amp;G: promedio ponderado móvil por cabeza.</p>
        </div>
        <div className="w-full sm:w-56">
          <label className="block text-sm text-brand-brown/70 mb-1">Fecha de corte</label>
          <DateInput value={fecha} onChange={(v) => v && setFecha(v)} />
        </div>
      </div>

      <div className="p-4 space-y-3">
        <div className="flex flex-wrap gap-3">
          {tile('Cabezas en inventario', formatNumber(inv.cabezas), 'Al cierre del día de corte', false)}
          {tile('Inventario de semovientes al cierre', formatearDinero(inv.valor), 'Promedio ponderado móvil por cabeza', inv.estimacion)}
          {tile(
            'Costo promedio por cabeza en inventario',
            inv.costoPromedio == null ? '—' : formatCurrency(inv.costoPromedio),
            'Valor del inventario ÷ cabezas',
            inv.estimacion
          )}
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          <Info className="w-4 h-4 mt-0.5 text-blue-600 flex-shrink-0" />
          Foto a una fecha, no promedio del periodo.
        </div>

        {inv.estimacion && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle className="w-4 h-4 mt-0.5 text-amber-600 flex-shrink-0" />
            Valor costeado sobre estimación: {formatNumber(inv.cabezasSinRespaldo)} cabezas vendidas sin compra
            {inv.inventarioInicialCargado ? ' que las respalde.' : ' ni inventario inicial que las respalde. Carga el inventario inicial y su costo por cabeza en Finanzas → Configuración → Reportes.'}
          </div>
        )}

        <p className="text-xs text-gray-500">
          No se reparte por finca: la finca en las transacciones de ganado es texto libre. No es un balance general.
        </p>
      </div>
    </div>
  );
}
