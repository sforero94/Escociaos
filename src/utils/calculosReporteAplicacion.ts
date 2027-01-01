// utils/calculosReporteAplicacion.ts
// Utility functions for closed application reports

// ============================================================================
// DEVIATION & COMPARISON CALCULATIONS
// ============================================================================

/**
 * Calculate percentage deviation between planned and actual values
 * Returns: (real - planeado) / planeado * 100
 */
export function calcularDesviacion(planeado: number, real: number): number {
  if (planeado === 0) return real === 0 ? 0 : 100;
  return ((real - planeado) / planeado) * 100;
}

/**
 * Calculate percentage change between current and previous values
 * Returns: (actual - anterior) / anterior * 100
 */
export function calcularCambio(actual: number, anterior: number | null | undefined): number | undefined {
  if (anterior === null || anterior === undefined || anterior === 0) return undefined;
  return ((actual - anterior) / anterior) * 100;
}

/**
 * Format deviation as string with arrow and percentage
 * @param value - The percentage deviation
 * @param invertSign - If true, negative is good (e.g., for costs)
 */
export function formatearDesviacion(value: number, invertSign: boolean = false): { 
  text: string; 
  isPositive: boolean; 
  arrow: '↑' | '↓' | '→';
} {
  const absValue = Math.abs(value);
  const isUp = value > 0;
  
  // Determine if the change is positive (good) or negative (bad)
  // For costs: going up is bad, going down is good (invert)
  // For efficiency: going up is good, going down is bad (normal)
  const isPositive = invertSign ? !isUp : isUp;
  
  if (absValue < 0.5) {
    return { text: '0%', isPositive: true, arrow: '→' };
  }
  
  const arrow = isUp ? '↑' : '↓';
  const text = `${arrow}${absValue.toFixed(1)}%`;
  
  return { text, isPositive, arrow };
}

// ============================================================================
// VOLUME CONVERSIONS
// ============================================================================

interface CanecasPorTipo {
  canecas20L?: number;
  canecas200L?: number;
  canecas500L?: number;
  canecas1000L?: number;
}

/**
 * Convert canecas of various sizes to total liters
 */
export function convertirCanecasALitros(canecas: CanecasPorTipo): number {
  const litros20 = (canecas.canecas20L || 0) * 20;
  const litros200 = (canecas.canecas200L || 0) * 200;
  const litros500 = (canecas.canecas500L || 0) * 500;
  const litros1000 = (canecas.canecas1000L || 0) * 1000;
  
  return litros20 + litros200 + litros500 + litros1000;
}

/**
 * Convert canecas to 200L equivalent for comparison
 */
export function convertirACanecas200LEquivalente(canecas: CanecasPorTipo): number {
  return convertirCanecasALitros(canecas) / 200;
}

/**
 * Convert bultos (50kg bags) to total kilos
 */
export function convertirBultosAKilos(bultos: number, pesoUnitario: number = 50): number {
  return bultos * pesoUnitario;
}

// ============================================================================
// FORMATTING HELPERS
// ============================================================================

/**
 * Format number as Colombian currency
 */
export function formatearMoneda(valor: number): string {
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(valor);
}

/**
 * Format number with locale-specific separators
 */
export function formatearNumero(valor: number, decimales: number = 2): string {
  return new Intl.NumberFormat('es-CO', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimales,
  }).format(valor);
}
