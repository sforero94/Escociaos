// shared.ts
// Shared types used across multiple modules (aplicaciones, labores, finanzas, etc.)

// ============================================================================
// EMPLOYEE TYPES
// ============================================================================

export interface Empleado {
  id?: string;
  nombre: string;
  cargo?: string;
  estado: 'Activo' | 'Inactivo';
  // Identity & contact
  cedula?: string;
  telefono?: string;
  email?: string;
  // Contract details
  tipo_contrato?: string;
  fecha_inicio_contrato?: string;
  fecha_fin_contrato?: string;
  periodicidad_pago?: string;
  // Compensation
  salario?: number;
  prestaciones_sociales?: number;
  auxilios_no_salariales?: number;
  horas_semanales?: number;
  // Payment info
  medio_pago?: string;
  banco?: string;
  numero_cuenta?: string;
  created_at?: string;
  updated_at?: string;
}

// ============================================================================
// CONTRACTOR TYPES
// ============================================================================

export interface Contratista {
  id?: string;
  nombre: string;
  tipo_contrato: 'Jornal' | 'Contrato';
  tarifa_jornal: number;           // Daily rate
  cedula?: string;
  telefono?: string;
  estado: 'Activo' | 'Inactivo';
  fecha_inicio?: string;
  fecha_fin?: string;
  observaciones?: string;
  created_at?: string;
  updated_at?: string;
}

// ============================================================================
// DISCRIMINATED UNION FOR TYPE-SAFE WORKER HANDLING
// ============================================================================

// Trabajador = Employee OR Contractor
// Use type-safe pattern matching with this discriminated union
export type Trabajador =
  | { type: 'empleado'; data: Empleado }
  | { type: 'contratista'; data: Contratista };

// ============================================================================
// LOTE TYPES
// ============================================================================

export interface Lote {
  id: string;
  nombre: string;
  area_hectareas?: number | null;
  // Agronomic fields (used by configuracion/LotesConfig)
  numero_orden?: number | null;
  arboles_grandes?: number | null;
  arboles_medianos?: number | null;
  arboles_pequenos?: number | null;
  arboles_clonales?: number | null;
  total_arboles?: number | null;
  activo?: boolean | null;
  sublotes?: Sublote[];
  created_at?: string;
  updated_at?: string;
}

export interface Sublote {
  id: string;
  lote_id: string;
  nombre: string;
  area_hectareas?: number;
  // Agronomic fields (used by configuracion/SublotesConfig)
  numero_sublote?: number | null;
  arboles_grandes?: number | null;
  arboles_medianos?: number | null;
  arboles_pequenos?: number | null;
  arboles_clonales?: number | null;
  total_arboles?: number | null;
  created_at?: string;
}

// ============================================================================
// WORK REGISTRATION MATRIX TYPES
// ============================================================================

// Matrix structure: trabajadorId -> loteId -> fraccion (as string)
export type WorkMatrix = Record<string, Record<string, string>>;

// Matrix structure: trabajadorId -> loteId -> observaciones (as string)
export type ObservacionesMatrix = Record<string, Record<string, string>>;

// Fractions of a standard workday (8 hours)
export type FraccionJornal = '0.0' | '0.25' | '0.5' | '0.75' | '1.0';
