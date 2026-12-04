// Formato de cifras de la vista Unidades. Formato colombiano (CLAUDE.md):
// sin decimales en dinero, puntos de miles, millones abreviados en montos
// grandes, sin «COP». Una cifra sin dato es «—» (o «No disponible» para un
// porcentaje), nunca 0.

import { formatCurrency, formatMillonesCOP, formatNumber } from '@/utils/format';
import { formatearFecha } from '@/utils/fechas';

/** Desde este valor el dinero se abrevia a millones. */
const UMBRAL_MILLONES = 10_000_000;

export function formatearDinero(valor: number): string {
  const abs = Math.abs(valor);
  const texto = abs >= UMBRAL_MILLONES ? formatMillonesCOP(abs) : formatCurrency(Math.round(abs));
  return valor < 0 ? `-${texto}` : texto;
}

export function formatearPorcentaje(valor: number): string {
  return `${formatNumber(valor, 1)}%`;
}

export function formatearCifraUnidad(
  formato: 'moneda' | 'cantidad' | 'porcentaje',
  valor: number | null,
  sufijo?: string
): string {
  if (valor == null) return formato === 'porcentaje' ? 'No disponible' : '—';
  if (formato === 'moneda') return formatearDinero(valor);
  if (formato === 'porcentaje') return formatearPorcentaje(valor);
  return sufijo ? `${formatNumber(valor)} ${sufijo}` : formatNumber(valor);
}

/** «Datos al corte: dd/mm/aaaa». Una vez por tabla (decisión del 1-dic-2026). */
export function etiquetaDatosAlCorte(fecha: string | undefined): string {
  return fecha ? `Datos al corte: ${formatearFecha(fecha)}` : 'Datos al corte: —';
}
