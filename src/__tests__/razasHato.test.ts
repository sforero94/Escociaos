import { describe, it, expect } from 'vitest';
import {
  SIN_RAZA,
  opcionesRaza,
  valorSelectRaza,
  razaDesdeValorSelect,
  etiquetaRaza,
} from '@/utils/hato/razasHato';

const CONFIG = ['jersey', 'holstein', 'normanda', 'gyr', 'jerhol'];

describe('opcionesRaza', () => {
  it('sigue el orden de la configuración con etiqueta legible', () => {
    expect(opcionesRaza(CONFIG).map((o) => [o.value, o.label])).toEqual([
      ['jersey', 'Jersey'],
      ['holstein', 'Holstein'],
      ['normanda', 'Normanda'],
      ['gyr', 'Gyr'],
      ['jerhol', 'Jerhol'],
    ]);
  });

  it('una raza guardada con otra capitalización cae en su opción, sin duplicar', () => {
    const opciones = opcionesRaza(CONFIG, 'Holstein');
    expect(opciones).toHaveLength(5);
    expect(opciones.some((o) => o.fueraDeConfiguracion)).toBe(false);
    expect(valorSelectRaza('Holstein')).toBe('holstein');
    expect(valorSelectRaza(' Jersey ')).toBe('jersey');
  });

  it('una raza que no está en la configuración se conserva como opción marcada', () => {
    const opciones = opcionesRaza(CONFIG, 'Simental');
    expect(opciones[0]).toEqual({
      value: 'simental',
      label: 'Simental (no está en la configuración)',
      fueraDeConfiguracion: true,
    });
    expect(opciones).toHaveLength(6);
  });

  it('ignora vacíos, repetidos y el centinela dentro de la configuración', () => {
    expect(opcionesRaza(['jersey', ' Jersey', '', SIN_RAZA]).map((o) => o.value)).toEqual(['jersey']);
  });

  it('configuración vacía: solo la raza actual, si hay', () => {
    expect(opcionesRaza([], null)).toEqual([]);
    expect(opcionesRaza([], 'jersey').map((o) => o.value)).toEqual(['jersey']);
  });
});

describe('ida y vuelta del Select', () => {
  it('sin raza ↔ centinela ↔ null', () => {
    expect(valorSelectRaza(null)).toBe(SIN_RAZA);
    expect(valorSelectRaza('  ')).toBe(SIN_RAZA);
    expect(razaDesdeValorSelect(SIN_RAZA)).toBeNull();
    expect(razaDesdeValorSelect('')).toBeNull();
  });

  it('guarda la clave en minúsculas', () => {
    expect(razaDesdeValorSelect('holstein')).toBe('holstein');
    expect(razaDesdeValorSelect('Holstein')).toBe('holstein');
  });

  it('etiquetaRaza', () => {
    expect(etiquetaRaza('jerhol')).toBe('Jerhol');
    expect(etiquetaRaza('')).toBe('');
  });
});
