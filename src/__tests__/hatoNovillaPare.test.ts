import { describe, expect, it } from 'vitest';
import { debeVolverANovilla, partoPromueveAVaca } from '@/utils/hato/criaAutomatica';

describe('novilla que pare (ESCO-204)', () => {
  it('solo la novilla pasa a vaca', () => {
    expect(partoPromueveAVaca('novilla')).toBe(true);
    for (const e of ['vaca', 'ternera', 'toro', null, undefined]) expect(partoPromueveAVaca(e)).toBe(false);
  });

  it('vuelve a novilla solo con la marca y sin otros partos', () => {
    const marca = { etapa_previa: 'novilla' };
    expect(debeVolverANovilla(marca, 0)).toBe(true);
    expect(debeVolverANovilla(marca, 1)).toBe(false);
    expect(debeVolverANovilla(marca, null)).toBe(false);
    expect(debeVolverANovilla({}, 0)).toBe(false);
    expect(debeVolverANovilla(null, 0)).toBe(false);
  });
});
