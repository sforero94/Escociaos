// ARCHIVO: utils/hato/razasHato.ts
// DESCRIPCIÓN: Opciones del desplegable "Raza" de la ficha de un animal del
// hato (EditarAnimalDialog / CrearAnimalDialog). Pura y testeada en
// `__tests__/razasHato.test.ts`.
//
// La fuente de las opciones es `hato_config.razas`, la lista que Gerencia
// edita en Configuración → Hato (`AjustesHato.tsx`, que ya la guarda en
// minúsculas). El valor que se guarda en `hato_animales.raza` es esa misma
// clave en minúsculas, así coincide con `meses_secado_por_raza`
// (`calcularFechaSecar` también compara en minúsculas).
//
// Dos reglas:
// - "Sin raza" es una opción explícita (centinela, porque Radix Select no
//   acepta la cadena vacía como valor) y se guarda como NULL. La mayoría del
//   hato no tiene raza registrada; nunca se inventa una.
// - Si el animal trae una raza que ya no está en la configuración (alguien la
//   quitó, o es un dato viejo), se agrega como opción marcada. Sin eso el
//   Select quedaría en blanco y guardar la borraría sin que nadie lo pidiera
//   -- mismo criterio que la madre faltante en EditarAnimalDialog.

/** Centinela de "sin raza" para el Select. Se traduce a `null` al guardar. */
export const SIN_RAZA = 'sin_raza';

export interface OpcionRaza {
  value: string;
  label: string;
  /** La raza del animal no está en `hato_config.razas`. */
  fueraDeConfiguracion: boolean;
}

export function normalizarRazaHato(valor: string | null | undefined): string {
  return (valor ?? '').trim().toLowerCase();
}

/** Etiqueta legible: primera letra en mayúscula ("jersey" → "Jersey"). */
export function etiquetaRaza(valor: string): string {
  const limpio = valor.trim();
  return limpio ? limpio.charAt(0).toUpperCase() + limpio.slice(1) : limpio;
}

/** Valor del Select a partir de la raza guardada en el animal. */
export function valorSelectRaza(raza: string | null | undefined): string {
  const clave = normalizarRazaHato(raza);
  return clave || SIN_RAZA;
}

/** Valor a guardar en `hato_animales.raza` a partir del Select. */
export function razaDesdeValorSelect(valor: string): string | null {
  const clave = normalizarRazaHato(valor);
  return !clave || clave === SIN_RAZA ? null : clave;
}

/**
 * Opciones del desplegable, en el orden de la configuración, sin repetidos.
 * "Sin raza" no va aquí: el componente la pinta primero.
 */
export function opcionesRaza(catalogo: readonly string[], razaActual?: string | null): OpcionRaza[] {
  const vistas = new Set<string>();
  const opciones: OpcionRaza[] = [];
  for (const raza of catalogo) {
    const clave = normalizarRazaHato(raza);
    if (!clave || clave === SIN_RAZA || vistas.has(clave)) continue;
    vistas.add(clave);
    opciones.push({ value: clave, label: etiquetaRaza(clave), fueraDeConfiguracion: false });
  }
  const actual = normalizarRazaHato(razaActual);
  if (actual && !vistas.has(actual)) {
    opciones.unshift({
      value: actual,
      label: `${etiquetaRaza(actual)} (no está en la configuración)`,
      fueraDeConfiguracion: true,
    });
  }
  return opciones;
}
