import { describe, it, expect } from 'vitest';
import {
  parseFechasServicio,
  parseSX,
  parseFechaChequeo,
  parseValorNumerico,
  parseEstado,
  parseUltimaCria,
  calcularPartoProbable,
  calcularFechaSecar,
  calcularMesesPrenez,
  descomponerSX,
  derivarSexoCria,
  derivarEstadoReproductivo,
  diasVentanaVaciaParaRaza,
  fechaAperturaEstadoReproductivo,
  mesesEnEstadoReproductivo,
  textoEstadoReproductivoConMeses,
  calcularProductividad,
  detectarColisionesChapeta,
  calcularFechaUltimoDiaPesaje,
  fechasPesajeMensuales,
  resolverQuincena,
  rangoQuincena,
  quincenaAnterior,
  agruparPartosPorProximidad,
  esTipoSxDeParto,
  DIAS_MINIMOS_ENTRE_PARTOS,
  type HatoConfig,
  type EstadoActualHatoRow,
  type LecturaUltimaCria,
} from '@/utils/calculosHato';
import { clasificarCategoriaHato } from '@/utils/hatoCategorias';

/**
 * Fixtures crudas verbatim de las 8 planillas reales del hato (2019-2026),
 * extraídas con openpyxl antes de escribir el motor -- ver el análisis de
 * hallazgos que sustenta S2. Se usan tal cual, sin limpiar, porque ese es
 * precisamente el punto: el motor debe sobrevivir estos valores, no una
 * versión idealizada de ellos.
 */

const CONFIG_BASE: HatoConfig = {
  razas: ['jersey', 'holstein', 'normanda'],
  meses_secado_por_raza: { jersey: 2, holstein: 2, normanda: 3, _default: 2 },
  meses_gestacion_default: 9,
  umbral_partos_reemplazo: 9,
  ventana_proxima_secar_dias: 30,
  ventana_proximo_parir_dias: 30,
  dias_parto_proximo_alerta: 14,
  dias_servicio_sin_confirmacion: 45,
  dias_espera_voluntaria_post_parto: 60,
  dias_rechequeo_due: 60,
};

describe('parseFechasServicio', () => {
  it('celda vacía o null no produce fechas ni issues', () => {
    expect(parseFechasServicio('')).toEqual({ fechas: [], issues: [] });
    expect(parseFechasServicio(null)).toEqual({ fechas: [], issues: [] });
    expect(parseFechasServicio(undefined)).toEqual({ fechas: [], issues: [] });
  });

  it('nunca lanza para ningún valor crudo real de F Servicio (doc S2 §4)', () => {
    const valores = [
      '20/04/2026/3/06/26',
      '15/05/2025//7/06/2025',
      '30/05/202520/07/2025',
      '18/04/2024/ 8 /05/24 21/06/240',
      '14/03/2024-18/04/24/1/6/24',
      '24/02/2024/2/7/2024',
      '23/04/2024/23/06/24',
      '8/05/2024/29/05/24',
      '14/05/240 11/07/2024',
      '24/02/2021/22/09/21',
      '20/06/2021/5/01/2022',
      '21/06/2021/5/1/2022 ?',
      ' 21/06/24',
      '7/09/230',
      '13/05/019',
      '22/08/20220',
      '14/05/240',
      '21/06/240',
      '15/015/2025',
      'ok',
      'OK',
      '0k',
      'RECH',
      'no serv',
      'vacia',
      'o+',
      'A169',
      'PREÑADA 70%. CRIA 16%. RETRASO 14%',
    ];
    for (const v of valores) {
      expect(() => parseFechasServicio(v)).not.toThrow();
    }
  });

  it('separadores /, //, espacio: extrae 2 fechas limpias', () => {
    expect(parseFechasServicio('20/04/2026/3/06/26').fechas).toEqual(['2026-04-20', '2026-06-03']);
    expect(parseFechasServicio('15/05/2025//7/06/2025').fechas).toEqual(['2025-05-15', '2025-06-07']);
  });

  it('fechas concatenadas sin separador recupera 2 fechas via año+día pegados', () => {
    const r = parseFechasServicio('30/05/202520/07/2025');
    expect(r.fechas).toEqual(['2025-05-30', '2025-07-20']);
  });

  it('hasta 3 servicios en una celda con separadores mixtos (espacio + guion)', () => {
    expect(parseFechasServicio('18/04/2024/ 8 /05/24 21/06/240').fechas).toEqual([
      '2024-04-18',
      '2024-05-08',
      '2024-06-21',
    ]);
    expect(parseFechasServicio('14/03/2024-18/04/24/1/6/24').fechas).toEqual([
      '2024-03-14',
      '2024-04-18',
      '2024-06-01',
    ]);
  });

  it('año de 2 dígitos se interpreta como 20xx', () => {
    expect(parseFechasServicio(' 21/06/24').fechas).toEqual(['2024-06-21']);
    expect(parseFechasServicio('24/02/2021/22/09/21').fechas).toEqual(['2021-02-24', '2021-09-22']);
  });

  it('año de 3 dígitos con cero de más al final se recupera con issue de revisión', () => {
    const r1 = parseFechasServicio('7/09/230');
    expect(r1.fechas).toEqual(['2023-09-07']);
    expect(r1.issues.length).toBeGreaterThan(0);

    const r2 = parseFechasServicio('14/05/240 11/07/2024');
    expect(r2.fechas).toEqual(['2024-05-14', '2024-07-11']);
    expect(r2.issues.some((i) => /240/.test(i.motivo))).toBe(true);

    const r3 = parseFechasServicio('21/06/240');
    expect(r3.fechas).toEqual(['2024-06-21']);
  });

  it("año de 3 dígitos con '2' inicial perdido se recupera con issue de revisión", () => {
    const r = parseFechasServicio('13/05/019');
    expect(r.fechas).toEqual(['2019-05-13']);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('año de 5 dígitos (cero de más) recupera la fecha completa y deja resto como issue', () => {
    const r = parseFechasServicio('22/08/20220');
    expect(r.fechas).toEqual(['2022-08-22']);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('mes inválido (3 dígitos) no produce fecha, queda como issue', () => {
    const r = parseFechasServicio('15/015/2025');
    expect(r.fechas).toEqual([]);
    expect(r.issues.some((i) => /mes/i.test(i.motivo))).toBe(true);
  });

  it('marcador de incertidumbre "?" se conserva como issue sin bloquear las fechas', () => {
    const r = parseFechasServicio('21/06/2021/5/1/2022 ?');
    expect(r.fechas).toEqual(['2021-06-21', '2022-01-05']);
    expect(r.issues.some((i) => i.motivo.includes('?'))).toBe(true);
  });

  it('texto libre sin fecha (ok/RECH/vacia/o+) no produce fecha, sí issue con el crudo intacto', () => {
    for (const v of ['ok', 'OK', 'RECH', 'vacia', 'o+']) {
      const r = parseFechasServicio(v);
      expect(r.fechas).toEqual([]);
      expect(r.issues).toHaveLength(1);
      expect(r.issues[0].crudo).toBe(v);
    }
  });

  it("'no serv' es una afirmación EXPLÍCITA de ausencia -- no genera issue (evidencia QA: NONA, dos hojas distintas)", () => {
    for (const v of ['no serv', 'NO SERV', 'no servicio']) {
      expect(parseFechasServicio(v)).toEqual({ fechas: [], issues: [] });
    }
  });

  it("'A169' y '0k' no forman fecha (dígitos insuficientes/sin triada), quedan como issue", () => {
    expect(parseFechasServicio('A169').fechas).toEqual([]);
    expect(parseFechasServicio('0k').fechas).toEqual([]);
  });

  it("texto con porcentajes ('PREÑADA 70%. CRIA 16%. RETRASO 14%') no produce una fecha inválida", () => {
    const r = parseFechasServicio('PREÑADA 70%. CRIA 16%. RETRASO 14%');
    expect(r.fechas).toEqual([]);
    expect(r.issues.length).toBeGreaterThan(0);
  });
});

describe('parseSX', () => {
  it('celda vacía => tipo vacio, sin issues (ausencia de dato, nunca "0")', () => {
    expect(parseSX('')).toEqual({ crudo: '', tipo: 'vacio', incierto: false, issues: [] });
    expect(parseSX(null).tipo).toBe('vacio');
  });

  it('familia OV (macho vendido) con variantes de mayúscula/espacio', () => {
    for (const v of ['OV', 'ov', 'o v', 'Ov']) {
      expect(parseSX(v).tipo).toBe('ov');
    }
  });

  it('familia AV (hembra vendida)', () => {
    for (const v of ['AV', 'av', 'Av']) {
      expect(parseSX(v).tipo).toBe('av');
    }
  });

  it('familia A{n} (retenida) extrae el número de cría', () => {
    expect(parseSX('A210').numeroCria).toBe(210);
    expect(parseSX('A 209').numeroCria).toBe(209);
    expect(parseSX('a178').numeroCria).toBe(178);
    expect(parseSX('a 177').numeroCria).toBe(177);
    for (const v of ['A210', 'A 209', 'a178', 'a 177']) {
      expect(parseSX(v).issues).toEqual([]);
    }
  });

  it("caso raro 'A148**151' (dos números): usa el primero, flag del segundo", () => {
    const r = parseSX('A148**151');
    expect(r.tipo).toBe('a_n');
    expect(r.numeroCria).toBe(148);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it("'A148**151?' -- mismo caso con marcador de incertidumbre: no elige arbitrariamente, deja ambos candidatos en issues", () => {
    // Evidencia QA: VICTORINA, tres hojas distintas -- no es un caso único.
    const r = parseSX('A148**151?');
    expect(r.tipo).toBe('a_n');
    expect(r.numeroCria).toBe(148);
    expect(r.incierto).toBe(true);
    expect(r.issues.some((i) => /151/.test(i.motivo))).toBe(true);
  });

  it("'A' bare (sin número) es retenida con issue de número faltante", () => {
    const r = parseSX('A');
    expect(r.tipo).toBe('a_n');
    expect(r.numeroCria).toBeUndefined();
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('familia A+/O+ (cría muerta)', () => {
    expect(parseSX('A+').tipo).toBe('a_mas');
    expect(parseSX('a+').tipo).toBe('a_mas');
    expect(parseSX('O+').tipo).toBe('o_mas');
    expect(parseSX('o+').tipo).toBe('o_mas');
  });

  it('aborto explícito: abort, ABORT, aborto, ABORTO, AB', () => {
    for (const v of ['abort', 'ABORT', 'aborto', 'ABORTO', 'AB']) {
      expect(parseSX(v).tipo).toBe('aborto');
    }
  });

  it("'abort 27/09' es aborto con el texto sobrante preservado en un issue", () => {
    const r = parseSX('abort 27/09');
    expect(r.tipo).toBe('aborto');
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('sufijo de raza pegado al código: gir (Gyr) y hol/hlt (Holstein)', () => {
    expect(parseSX('AV guir')).toMatchObject({ tipo: 'av', raza: 'gyr' });
    expect(parseSX('avgir')).toMatchObject({ tipo: 'av', raza: 'gyr' });
    expect(parseSX('a gir')).toMatchObject({ tipo: 'a_n', raza: 'gyr' });
    expect(parseSX('A V GIR')).toMatchObject({ tipo: 'av', raza: 'gyr' });
    expect(parseSX('AGIR')).toMatchObject({ tipo: 'a_n', raza: 'gyr' });
    expect(parseSX('ov gir')).toMatchObject({ tipo: 'ov', raza: 'gyr' });
    expect(parseSX('OV GIR')).toMatchObject({ tipo: 'ov', raza: 'gyr' });
    expect(parseSX('oc gir')).toMatchObject({ tipo: 'ov', raza: 'gyr' });
    expect(parseSX('ov hlt')).toMatchObject({ tipo: 'ov', raza: 'holstein' });
    expect(parseSX('ov hol')).toMatchObject({ tipo: 'ov', raza: 'holstein' });
    expect(parseSX('OV HOL')).toMatchObject({ tipo: 'ov', raza: 'holstein' });
  });

  it("'gir' solo (sin código de evento) es desconocido con la raza detectada", () => {
    const r = parseSX('gir');
    expect(r.tipo).toBe('desconocido');
    expect(r.raza).toBe('gyr');
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it("marcadores de incertidumbre '?': A?, A ?, AV ?, ao?", () => {
    expect(parseSX('A?')).toMatchObject({ tipo: 'a_n', incierto: true });
    expect(parseSX('A ?')).toMatchObject({ tipo: 'a_n', incierto: true });
    expect(parseSX('AV ?')).toMatchObject({ tipo: 'av', incierto: true });
    const ao = parseSX('ao?');
    expect(ao.incierto).toBe(true);
    expect(ao.tipo).toBe('desconocido');
  });

  it("'Mv' es la marca personal de Martha: reconocida e ignorada, sin issue (dueño, 2026-07-22)", () => {
    const mv = parseSX('Mv');
    expect(mv.tipo).toBe('mv');
    expect(mv.crudo).toBe('Mv');
    // Ya no es pregunta abierta -- reconocerla sin issue es el punto.
    expect(mv.issues).toEqual([]);
  });

  it("'gem+' es parto GEMELAR (dueño, 2026-07-22)", () => {
    const gem = parseSX('gem+');
    expect(gem.tipo).toBe('gemelar');
    expect(gem.crudo).toBe('gem+');
    expect(gem.issues).toEqual([]);
  });

  it('gemelar genera UN evento de parto con datos.gemelar, y un issue sobre el destino de las crías', () => {
    const r = descomponerSX({ chequeoFecha: '2022-09-06', sx: parseSX('gem+'), fechasServicio: [] });
    expect(r.eventos).toHaveLength(1);
    expect(r.eventos[0].tipo).toBe('parto');
    expect(r.eventos[0].datos).toEqual({ gemelar: true });
    // El destino de las crías no está en la planilla: se documenta, no se inventa.
    expect(r.eventos[0].cria_destino).toBeUndefined();
    expect(r.issues.some((i) => /GEMELAR/i.test(i.motivo))).toBe(true);
  });

  it('nombres de vaca mal digitados en la columna SX quedan como desconocido, crudo intacto', () => {
    for (const v of ['RICARENA', 'BRISA', 'VIKINGA', 'MAGNIFICA', ', verita']) {
      const r = parseSX(v);
      expect(r.tipo).toBe('desconocido');
      expect(r.crudo).toBe(v);
    }
  });

  it("estado, no evento: 'vacia', 'vendida', '0'", () => {
    expect(parseSX('vacia').tipo).toBe('vacia');
    expect(parseSX('vendida').tipo).toBe('vendida');
    const cero = parseSX('0');
    expect(cero.tipo).toBe('cero');
    expect(cero.issues.length).toBeGreaterThan(0);
  });

  it('nunca lanza para ningún valor crudo real de SX (doc S2 §5)', () => {
    const valores = [
      'OV', 'ov', 'AV', 'av', 'O+', 'o+', 'o v', 'A', 'Mv', 'A136', 'a+', 'A+', 'abort',
      'A210', 'A 209', 'a178', 'a 177', 'A148**151', 'AV guir', 'avgir', 'a gir', 'A V GIR',
      'AGIR', 'ov gir', 'OV GIR', 'oc gir', 'gir', 'ov hlt', 'ov hol', 'OV HOL', '?', 'A?',
      'A ?', 'AV ?', 'ao?', 'vacia', 'vendida', '0', 'RICARENA', 'BRISA', 'VIKINGA',
      'MAGNIFICA', ', verita', 'gem+', 'abort 27/09', 'ABORT', 'ABORTO', 'AB',
    ];
    for (const v of valores) {
      expect(() => parseSX(v)).not.toThrow();
    }
  });
});

describe('parseFechaChequeo', () => {
  it("título completo autosuficiente: 'CHEQUEO SEPTIEMBRE 23 de 2025' / hoja 'CHEQUEO ASEPT 2025'", () => {
    const r = parseFechaChequeo('CHEQUEO SEPTIEMBRE 23 de 2025', 'CHEQUEO ASEPT 2025');
    expect(r.fecha).toBe('2025-09-23');
    expect(r.confianza).toBe('alta');
  });

  it("nombre de hoja no coincide con el título: 'Cheq jun 15-21' / título agosto", () => {
    const r = parseFechaChequeo('CHEQUEO:AGOSTO 11 DE 2021', 'Cheq jun 15-21');
    expect(r.fecha).toBe('2021-08-11');
    expect(r.confianza).toBe('baja');
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it("hoja copiada con título duplicado de otro chequeo: 'diciembre 20224' / título marzo", () => {
    const r = parseFechaChequeo('CHEQUEO Marzo 31 de 2025', 'diciembre 20224 ');
    expect(r.fecha).toBe('2025-03-31');
    expect(r.confianza).toBe('baja');
  });

  it("título garabateado sin separadores: 'CHEQUEO VETE ENERO 1702024' -> ene 17 2024", () => {
    const r = parseFechaChequeo('CHEQUEO VETE ENERO 1702024', 'ENERO 2024');
    expect(r.fecha).toBe('2024-01-17');
    expect(r.confianza).toBe('media');
  });

  it("dos fechas en el título: 'CHEQUEO:FEBRERO 9 DE 2021 20 DE 2020'", () => {
    const r = parseFechaChequeo('CHEQUEO:FEBRERO 9 DE 2021 20 DE 2020', 'Chequeo feb 2021');
    expect(r.fecha).toBe('2021-02-09');
    expect(r.issues.some((i) => /adicional/.test(i.motivo))).toBe(true);
  });

  it("sin día en el título: 'CHEQUEO VETE MAYO   2024' cae al día del nombre de hoja", () => {
    const r = parseFechaChequeo('CHEQUEO VETE MAYO   2024', 'CHEQUEO MAYO 20 2024');
    expect(r.fecha).toBe('2024-05-20');
    expect(r.confianza).toBe('media');
  });

  it('nunca lanza y siempre devuelve confianza baja cuando no hay mes reconocible', () => {
    const r = parseFechaChequeo('sin mes aquí', 'tampoco aquí');
    expect(() => r).not.toThrow();
    expect(r.fecha).toBeNull();
    expect(r.confianza).toBe('baja');
  });
});

describe('parseValorNumerico', () => {
  it('número plano', () => {
    expect(parseValorNumerico('12.5')).toEqual({ valor: 12.5, issues: [] });
    expect(parseValorNumerico(12.5)).toEqual({ valor: 12.5, issues: [] });
  });

  it('coma decimal se normaliza a punto', () => {
    expect(parseValorNumerico('12,5').valor).toBe(12.5);
  });

  it('#VALUE! no propaga error, produce null + issue', () => {
    const r = parseValorNumerico('#VALUE!');
    expect(r.valor).toBeNull();
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('texto no numérico produce null + issue, nunca NaN', () => {
    const r = parseValorNumerico('rech');
    expect(r.valor).toBeNull();
    expect(Number.isNaN(r.valor)).toBe(false);
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('celda vacía/null no es un issue -- ausencia de dato', () => {
    expect(parseValorNumerico('')).toEqual({ valor: null, issues: [] });
    expect(parseValorNumerico(null)).toEqual({ valor: null, issues: [] });
    expect(parseValorNumerico(undefined)).toEqual({ valor: null, issues: [] });
  });
});

// La llave `fracciones` la activan SOLO las celdas de litros (pesaje). Sin
// ella, "6 1/2" se descartaba entero -- ni siquiera conservaba el 6 -- y la
// celda desaparecía como si la vaca no se hubiera pesado (bug real reportado
// por el dueño, 2026-08-11).
describe('parseValorNumerico -- fracciones manuscritas (opt-in)', () => {
  describe('con { fracciones: true }', () => {
    const conFracciones = (raw: unknown) => parseValorNumerico(raw, { fracciones: true });

    it('fracción mixta con espacio o guión', () => {
      expect(conFracciones('6 1/2')).toEqual({ valor: 6.5, issues: [] });
      expect(conFracciones('6-1/2').valor).toBe(6.5);
      expect(conFracciones('12 3/4').valor).toBe(12.75);
      expect(conFracciones('8 1/4').valor).toBe(8.25);
    });

    it('fracción sola, sin parte entera', () => {
      expect(conFracciones('1/2').valor).toBe(0.5);
      expect(conFracciones('3/4').valor).toBe(0.75);
    });

    it('símbolo tipográfico, pegado o separado', () => {
      expect(conFracciones('6½').valor).toBe(6.5);
      expect(conFracciones('6 ½').valor).toBe(6.5);
      expect(conFracciones('½').valor).toBe(0.5);
      expect(conFracciones('7¾').valor).toBe(7.75);
    });

    it('decimal sin parte entera, con punto o coma', () => {
      expect(conFracciones('.5').valor).toBe(0.5);
      expect(conFracciones(',5').valor).toBe(0.5);
    });

    it('el camino estricto de siempre sigue intacto', () => {
      expect(conFracciones('7').valor).toBe(7);
      expect(conFracciones('7,5').valor).toBe(7.5);
      expect(conFracciones('#VALUE!').valor).toBeNull();
      expect(conFracciones('').valor).toBeNull();
    });

    it('denominador que no es medio ni cuarto NO se interpreta -- "6/2" no son 3 litros', () => {
      const r = conFracciones('6/2');
      expect(r.valor).toBeNull();
      expect(r.issues.length).toBeGreaterThan(0);
    });

    it('numerador >= denominador tampoco -- no es una fracción de ordeño', () => {
      expect(conFracciones('5/4').valor).toBeNull();
      expect(conFracciones('2/2').valor).toBeNull();
    });
  });

  describe('sin la llave (chequeo: numero, #P2, PL)', () => {
    it('una fracción sigue siendo un error con issue, nunca 0,5 en silencio', () => {
      const r = parseValorNumerico('1/2');
      expect(r.valor).toBeNull();
      expect(r.issues.length).toBeGreaterThan(0);
      expect(parseValorNumerico('6 1/2').valor).toBeNull();
      expect(parseValorNumerico('6½').valor).toBeNull();
      expect(parseValorNumerico('.5').valor).toBeNull();
    });
  });
});

describe('parseEstado', () => {
  it('celda vacía => tipo vacio, sin issues', () => {
    expect(parseEstado('')).toEqual({ crudo: '', tipo: 'vacio', incierto: false, issues: [] });
    expect(parseEstado(null).tipo).toBe('vacio');
  });

  it("V14 (confirmado por el dueño): 'ok'/'0k'/'OK' es VACÍA NORMAL, no un problema", () => {
    for (const v of ['ok', 'OK', '0k', 'Ok']) {
      const r = parseEstado(v);
      expect(r.tipo).toBe('vacia_apta');
      expect(r.issues).toEqual([]);
    }
  });

  it("'rech'/'rechq'/'rec'/'r' es VACÍA PROBLEMA -- requiere rechequeo", () => {
    for (const v of ['rech', 'RECH', 'rechq', 'rec', 'r']) {
      expect(parseEstado(v).tipo).toBe('vacia_problema');
    }
  });

  it("'r?' es problema con incertidumbre marcada", () => {
    const r = parseEstado('r?');
    expect(r.tipo).toBe('vacia_problema');
    expect(r.incierto).toBe(true);
  });

  it("'ok rech' (2 casos reales, ambas señales en una celda) resuelve a PROBLEMA -- prevalece la señal cautelosa", () => {
    expect(parseEstado('ok rech').tipo).toBe('vacia_problema');
  });

  it('una fecha en ESTADO/OBS (residuo de SEC REAL/parto real de Gen 1) se preserva como fecha_heredada, no como código', () => {
    const casos: Array<[string, string]> = [
      ['2021-10-08', '2021-10-08'],
      ['2019-09-09', '2019-09-09'],
      ['2025-09-23', '2025-09-23'],
      ['**9/09/2019', '2019-09-09'],
      ['30/06//19', '2019-06-30'],
      ['5/10/19 sec', '2019-10-05'],
    ];
    for (const [crudo, esperada] of casos) {
      const r = parseEstado(crudo);
      expect(r.tipo, `crudo: ${crudo}`).toBe('fecha_heredada');
      expect(r.fecha, `crudo: ${crudo}`).toBe(esperada);
      expect(r.issues.length).toBeGreaterThan(0);
    }
  });

  it("códigos no reconocidos ('momia', '3m') quedan como desconocido, nunca se inventa semántica", () => {
    for (const v of ['momia', '3m']) {
      const r = parseEstado(v);
      expect(r.tipo).toBe('desconocido');
      expect(r.issues.length).toBeGreaterThan(0);
    }
  });

  it('nunca lanza para ningún valor crudo real de ESTADO/OBS (doc S2 §7)', () => {
    const valores = [
      'ok', 'OK', '0k', 'rech', 'RECH', '0k', 'r', 'rec', '3m', 'momia', 'rechq', 'ok rech', 'r?',
      '2021-10-08', '2019-09-09', '2025-09-23', '**9/09/2019', '30/06//19', '5/10/19 sec',
      '', null, undefined,
    ];
    for (const v of valores) {
      expect(() => parseEstado(v)).not.toThrow();
    }
  });
});

describe('parseUltimaCria', () => {
  it('celda vacía o null no produce fecha ni issues', () => {
    expect(parseUltimaCria('')).toEqual({ fecha: null, issues: [] });
    expect(parseUltimaCria(null)).toEqual({ fecha: null, issues: [] });
    expect(parseUltimaCria(undefined)).toEqual({ fecha: null, issues: [] });
  });

  it('fecha limpia día/mes/año con separador "/"', () => {
    expect(parseUltimaCria('28/1/2024').fecha).toBe('2024-01-28');
    expect(parseUltimaCria('9/09/2019').fecha).toBe('2019-09-09');
  });

  it('año de 2 dígitos se interpreta como 20xx', () => {
    expect(parseUltimaCria('15/03/24').fecha).toBe('2024-03-15');
  });

  it("año de 3 dígitos con '2' inicial perdido se recupera con issue de revisión", () => {
    const r = parseUltimaCria('13/05/019');
    expect(r.fecha).toBe('2019-05-13');
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('dígitos sobrantes tras la fecha quedan como issue, nunca se inventa una segunda fecha', () => {
    const r = parseUltimaCria('28/1/2024 5');
    expect(r.fecha).toBe('2024-01-28');
    expect(r.issues.some((i) => /adicionales/.test(i.motivo))).toBe(true);
  });

  it('texto sin ningún dígito no produce fecha, sí issue con el crudo intacto', () => {
    const r = parseUltimaCria('ok');
    expect(r.fecha).toBeNull();
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].crudo).toBe('ok');
  });

  it('menos de un triplete completo de dígitos no produce fecha, sí issue', () => {
    const r = parseUltimaCria('1/2024');
    expect(r.fecha).toBeNull();
    expect(r.issues.length).toBeGreaterThan(0);
  });

  it('mes fuera de rango no produce fecha, sí issue', () => {
    const r = parseUltimaCria('15/015/2025');
    expect(r.fecha).toBeNull();
    expect(r.issues.some((i) => /mes/i.test(i.motivo))).toBe(true);
  });

  it('nunca lanza para ningún valor crudo real de Última Cría', () => {
    const valores = ['28/1/2024', '9/09/2019', '13/05/019', 'ok', '', null, undefined, '1/2024', '15/015/2025', '28/1/2024 ?'];
    for (const v of valores) {
      expect(() => parseUltimaCria(v)).not.toThrow();
    }
  });
});

describe('motor de fechas (calcularPartoProbable / calcularFechaSecar / calcularMesesPrenez)', () => {
  it('PP = servicio + meses_gestacion_default', () => {
    expect(calcularPartoProbable('2024-05-14', CONFIG_BASE)).toBe('2025-02-14');
  });

  it('SECAR se deriva DIRECTO de F Servicio (+7 meses jersey/holstein, +6 normanda), no encadenado sobre PP', () => {
    const fechaServicio = '2024-05-14';
    expect(calcularFechaSecar(fechaServicio, 'jersey', CONFIG_BASE)).toBe('2024-12-14');
    expect(calcularFechaSecar(fechaServicio, 'holstein', CONFIG_BASE)).toBe('2024-12-14');
    expect(calcularFechaSecar(fechaServicio, 'normanda', CONFIG_BASE)).toBe('2024-11-14');
    // normanda debe dar un resultado DISTINTO a jersey/holstein.
    expect(calcularFechaSecar(fechaServicio, 'normanda', CONFIG_BASE)).not.toBe(
      calcularFechaSecar(fechaServicio, 'jersey', CONFIG_BASE),
    );
  });

  it('raza desconocida/nula cae al _default de meses_secado_por_raza', () => {
    const fechaServicio = '2024-05-14';
    expect(calcularFechaSecar(fechaServicio, null, CONFIG_BASE)).toBe('2024-12-14');
    expect(calcularFechaSecar(fechaServicio, 'brahman', CONFIG_BASE)).toBe('2024-12-14');
    expect(calcularFechaSecar(fechaServicio, undefined, CONFIG_BASE)).toBe('2024-12-14');
  });

  it('raza es tolerante a mayúsculas y espacios', () => {
    const fechaServicio = '2024-05-14';
    expect(calcularFechaSecar(fechaServicio, ' Normanda ', CONFIG_BASE)).toBe('2024-11-14');
    expect(calcularFechaSecar(fechaServicio, 'JERSEY', CONFIG_BASE)).toBe('2024-12-14');
  });

  it('meses_secado_por_raza es 100% parametrizado -- cambiar config cambia el resultado', () => {
    const fechaServicio = '2024-05-14';
    const configAlterna: HatoConfig = {
      ...CONFIG_BASE,
      meses_secado_por_raza: { jersey: 3, holstein: 3, normanda: 4, _default: 3 },
    };
    expect(calcularFechaSecar(fechaServicio, 'jersey', CONFIG_BASE)).not.toBe(
      calcularFechaSecar(fechaServicio, 'jersey', configAlterna),
    );
  });

  it('PP y SECAR CLAMPAN al último día del mes destino cuando F Servicio cae en día 29-31 (nunca ruedan al mes siguiente)', () => {
    // Evidencia real (QA, verificado sobre 1.156 filas): CAPELA, F Servicio =
    // 2020-05-30. PP real en la planilla = 2021-02-28 (feb no tiene día 30 --
    // clampa, NO rueda a 2021-03-02). SECAR real = 2020-12-30 (dic sí tiene
    // día 30, deriva EXACTO desde F Servicio+7, no desde "PP-2" ya clampado --
    // esa cadena daría 2020-12-28, dos días antes del valor real).
    expect(calcularPartoProbable('2020-05-30', CONFIG_BASE)).toBe('2021-02-28');
    expect(calcularFechaSecar('2020-05-30', 'jersey', CONFIG_BASE)).toBe('2020-12-30');
  });

  it('calcularMesesPrenez cuenta meses calendario completos, no lee la columna TP', () => {
    // Evidencia real: ALINA servicio 2026-04-23, chequeo 2026-07-09 -- 2 meses
    // completos transcurridos (el día 9 aún no llega al 23 del mes de julio).
    expect(calcularMesesPrenez('2026-04-23', '2026-07-09')).toBe(2);
    // Mismo día del mes: exactamente N meses completos.
    expect(calcularMesesPrenez('2024-01-15', '2024-04-15')).toBe(3);
    // Antes de cumplir el primer mes: 0, nunca negativo.
    expect(calcularMesesPrenez('2024-06-20', '2024-06-25')).toBe(0);
  });
});

describe('descomponerSX', () => {
  it('OV: parto con cría macho vendido', () => {
    const r = descomponerSX({
      chequeoFecha: '2024-08-09',
      sx: parseSX('OV'),
      fechasServicio: [],
    });
    expect(r.eventos).toEqual([
      expect.objectContaining({ tipo: 'parto', cria_destino: 'macho_vendido', fecha: '2024-08-09' }),
    ]);
  });

  it('AV: parto con cría hembra vendida', () => {
    const r = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('AV'), fechasServicio: [] });
    expect(r.eventos[0]).toMatchObject({ tipo: 'parto', cria_destino: 'hembra_vendida' });
  });

  it('A{n}: parto con cría retenida y número de cría en datos', () => {
    const r = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('A210'), fechasServicio: [] });
    expect(r.eventos[0]).toMatchObject({ tipo: 'parto', cria_destino: 'retenida', datos: { numero_cria: 210 } });
  });

  it('A+/O+: parto con cría muerta por defecto, con issue de ambigüedad cuando no se especifica', () => {
    const rAMas = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('A+'), fechasServicio: [] });
    expect(rAMas.eventos[0]).toMatchObject({ tipo: 'parto', cria_destino: 'muerta' });

    const rOMas = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('O+'), fechasServicio: [] });
    expect(rOMas.eventos[0]).toMatchObject({ tipo: 'parto', cria_destino: 'muerta' });
    expect(rOMas.issues.some((i) => /ambiguo/.test(i.motivo))).toBe(true);
  });

  it("O+ con huboPartoConfirmado=false se registra como aborto, sin la advertencia de ambigüedad", () => {
    const r = descomponerSX({
      chequeoFecha: '2024-08-09',
      sx: parseSX('O+'),
      fechasServicio: [],
      huboPartoConfirmado: false,
    });
    expect(r.eventos[0]).toMatchObject({ tipo: 'aborto' });
    expect(r.issues.some((i) => /ambiguo/.test(i.motivo))).toBe(false);
  });

  it('V7: varios servicios en una celda generan varios eventos servicio encadenados, en orden', () => {
    const r = descomponerSX({
      chequeoFecha: '2024-08-09',
      sx: parseSX('vacia'),
      fechasServicio: ['2024-03-14', '2024-04-18', '2024-06-01'],
      tipoServicio: 'monta',
      toroNombre: 'Toro X',
    });
    const servicios = r.eventos.filter((e) => e.tipo === 'servicio');
    expect(servicios.map((e) => e.fecha)).toEqual(['2024-03-14', '2024-04-18', '2024-06-01']);
    expect(servicios.every((e) => e.tipo_servicio === 'monta' && e.toro_nombre === 'Toro X')).toBe(true);
  });

  it("vacia/cero/desconocido/vacio no generan ningún evento reproductivo", () => {
    for (const raw of ['vacia', '0', 'Mv', '']) {
      const r = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX(raw), fechasServicio: [] });
      expect(r.eventos).toEqual([]);
    }
  });

  it("vendida no genera evento (se registra por el flujo de finanzas), pero deja issue de verificación", () => {
    const r = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('vendida'), fechasServicio: [] });
    expect(r.eventos).toEqual([]);
    expect(r.issues.some((i) => /vendida/.test(i.motivo))).toBe(true);
  });

  it('nunca lanza para ninguna combinación de tipo SX', () => {
    for (const raw of ['OV', 'AV', 'A210', 'A+', 'O+', 'abort', 'vacia', 'vendida', '0', 'Mv', '']) {
      expect(() =>
        descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX(raw), fechasServicio: [] }),
      ).not.toThrow();
    }
  });

  // ==========================================================================
  // Deduplicación de parto vía Última Cría -- fix del bug real de producción
  // (ALINA #157: 3 chequeos consecutivos con la misma Última Cría generaban 3
  // eventos `parto`, cada uno fechado al chequeo en vez del nacimiento real).
  // ==========================================================================
  describe('deduplicación de parto contra Última Cría (ultimaCria/ultimaCriaAnterior)', () => {
    it('misma Última Cría que el chequeo anterior -- NO emite un segundo evento parto', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-05-20',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: '2024-01-28',
      });
      expect(r.eventos).toEqual([]);
    });

    it('Última Cría distinta -- SÍ emite, con fecha=ultimaCria y confianza exacta', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-05-20',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-04-02',
        ultimaCriaAnterior: '2024-01-28',
      });
      expect(r.eventos).toEqual([
        expect.objectContaining({
          tipo: 'parto',
          cria_destino: 'macho_vendido',
          fecha: '2024-04-02',
          fecha_confianza: 'exacta',
        }),
      ]);
    });

    it('primer chequeo del animal (ultimaCriaAnterior ausente) con ultimaCria presente -- emite UNA vez', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-03-18',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: undefined,
      });
      expect(r.eventos).toEqual([
        expect.objectContaining({ tipo: 'parto', fecha: '2024-01-28', fecha_confianza: 'exacta' }),
      ]);
    });

    it('ultimaCria ausente (celda vacía/no interpretable) -- conserva el comportamiento previo (fecha del chequeo, aproximada) y deja un issue de verificación', () => {
      const r = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('OV'), fechasServicio: [] });
      expect(r.eventos).toEqual([
        expect.objectContaining({ tipo: 'parto', fecha: '2024-08-09', fecha_confianza: 'aproximada' }),
      ]);
      expect(r.issues.some((i) => /Última Cría/.test(i.motivo))).toBe(true);
    });

    it('fechaPartoReal explícita sigue ganando sobre chequeoFecha cuando no hay ultimaCria', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-08-09',
        fechaPartoReal: '2024-08-01',
        sx: parseSX('OV'),
        fechasServicio: [],
      });
      expect(r.eventos[0]).toMatchObject({ fecha: '2024-08-01', fecha_confianza: 'exacta' });
    });

    it('aborto explícito (huboPartoConfirmado=false en O+) NUNCA se deduplica -- se emite igual con la misma ultimaCria repetida', () => {
      const params = {
        chequeoFecha: '2024-08-09',
        sx: parseSX('O+'),
        fechasServicio: [],
        huboPartoConfirmado: false,
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: '2024-01-28',
      };
      const r1 = descomponerSX(params);
      const r2 = descomponerSX(params);
      expect(r1.eventos).toEqual([expect.objectContaining({ tipo: 'aborto' })]);
      expect(r2.eventos).toEqual([expect.objectContaining({ tipo: 'aborto' })]);
    });

    it('tipo aborto (SX="aborto") tampoco se deduplica -- cada reporte de aborto es un evento propio', () => {
      const params = {
        chequeoFecha: '2024-08-09',
        sx: parseSX('aborto'),
        fechasServicio: [],
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: '2024-01-28',
      };
      expect(descomponerSX(params).eventos).toEqual([expect.objectContaining({ tipo: 'aborto' })]);
      expect(descomponerSX(params).eventos).toEqual([expect.objectContaining({ tipo: 'aborto' })]);
    });

    it('gem+ (gemelar) se deduplica igual que el resto de las ramas de parto, y el issue de destino de crías se conserva siempre', () => {
      const dup = descomponerSX({
        chequeoFecha: '2024-05-20',
        sx: parseSX('gem+'),
        fechasServicio: [],
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: '2024-01-28',
      });
      expect(dup.eventos).toEqual([]);
      expect(dup.issues.some((i) => /GEMELAR/i.test(i.motivo))).toBe(true);

      const nuevo = descomponerSX({
        chequeoFecha: '2024-05-20',
        sx: parseSX('gem+'),
        fechasServicio: [],
        ultimaCria: '2024-04-02',
        ultimaCriaAnterior: '2024-01-28',
      });
      expect(nuevo.eventos).toEqual([
        expect.objectContaining({ tipo: 'parto', datos: { gemelar: true }, fecha: '2024-04-02', fecha_confianza: 'exacta' }),
      ]);
    });

    it('A{n} (retenida) -- la ausencia de número de cría sigue generando su propio issue aunque el evento se suprima por duplicado', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-05-20',
        sx: parseSX('A'), // sin número -- parseSX ya deja su propio issue
        fechasServicio: [],
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: '2024-01-28',
      });
      expect(r.eventos).toEqual([]);
      expect(r.issues.some((i) => /sin número de cría/.test(i.motivo))).toBe(true);
    });

    it('caso real ALINA #157: misma Última Cría (28/1/2024) en 3 chequeos consecutivos -- 1 evento parto, no 3', () => {
      const chequeos = ['2024-03-18', '2024-05-20', '2024-08-09'];
      let ultimaCriaAnterior: string | undefined;
      const todosLosEventos: ReturnType<typeof descomponerSX>['eventos'] = [];

      for (const chequeoFecha of chequeos) {
        const { eventos } = descomponerSX({
          chequeoFecha,
          sx: parseSX('OV'),
          fechasServicio: [],
          ultimaCria: '2024-01-28',
          ultimaCriaAnterior,
        });
        todosLosEventos.push(...eventos);
        ultimaCriaAnterior = '2024-01-28';
      }

      expect(todosLosEventos).toHaveLength(1);
      expect(todosLosEventos[0]).toMatchObject({ tipo: 'parto', fecha: '2024-01-28', fecha_confianza: 'exacta' });
    });

    it('omitir ultimaCria/ultimaCriaAnterior (como en todos los fixtures existentes) preserva el comportamiento previo sin cambios', () => {
      // Ningún test preexistente de este archivo pasa estos campos -- este
      // caso documenta explícitamente la compatibilidad hacia atrás que el
      // resto de la suite ya ejercita implícitamente.
      const r = descomponerSX({ chequeoFecha: '2024-08-09', sx: parseSX('OV'), fechasServicio: [] });
      expect(r.eventos).toEqual([
        expect.objectContaining({ tipo: 'parto', cria_destino: 'macho_vendido', fecha: '2024-08-09', fecha_confianza: 'aproximada' }),
      ]);
    });
  });

  // ==========================================================================
  // Colapso de partos CERCANOS vía `decidirEventoParto` (single-row wiring,
  // usado por el commit path B0/V10 -- ver `derivarEventosDeChequeo`). El
  // fix del bug real: GALLEGA #148, "2/12/2025" (2025-11-25) y "1/11/2025"
  // (2026-02-25), 31 días de diferencia entre lecturas.
  // ==========================================================================
  describe('colapso de partos cercanos (decidirEventoParto vía ultimaCria/ultimaCriaAnterior)', () => {
    it('caso real GALLEGA #148: lecturas a 31 días -- NO emite un segundo evento, y deja un issue de revisión (a diferencia del exact-repeat)', () => {
      const anterior = parseUltimaCria('2/12/2025').fecha; // 2025-12-02, chequeo 2025-11-25
      const nueva = parseUltimaCria('1/11/2025').fecha; // 2025-11-01, chequeo 2026-02-25
      expect(anterior).toBe('2025-12-02');
      expect(nueva).toBe('2025-11-01');

      const r = descomponerSX({
        chequeoFecha: '2026-02-25',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: nueva,
        ultimaCriaAnterior: anterior,
      });
      expect(r.eventos).toEqual([]);
      expect(
        r.issues.some((i) => /31 día/.test(i.motivo) && /Última Cría/.test(i.motivo)),
      ).toBe(true);
    });

    it('lecturas distintas pero a <= 60 días -- se suprime y se deja un issue de revisión (nunca en silencio)', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-06-29',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-06-29',
        ultimaCriaAnterior: '2024-05-01', // 59 días de diferencia
      });
      expect(r.eventos).toEqual([]);
      expect(r.issues.some((i) => /Última Cría/.test(i.motivo))).toBe(true);
    });

    it('lecturas idénticas (exact-repeat) -- se suprime SIN issue, comportamiento del fix anterior a esta sesión sin cambios', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-05-20',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-01-28',
        ultimaCriaAnterior: '2024-01-28',
      });
      expect(r.eventos).toEqual([]);
      expect(r.issues).toEqual([]);
    });

    it('lecturas a > 60 días -- SÍ emite un segundo evento (nacimiento genuinamente distinto), sin issue de colapso', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-07-01',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-07-01',
        ultimaCriaAnterior: '2024-05-01', // 61 días de diferencia
      });
      expect(r.eventos).toEqual([
        expect.objectContaining({ tipo: 'parto', fecha: '2024-07-01', fecha_confianza: 'exacta' }),
      ]);
      expect(r.issues).toEqual([]);
    });

    it('frontera exacta de 60 días -- se colapsa (inequívoco: <=umbral)', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-06-30',
        sx: parseSX('OV'),
        fechasServicio: [],
        ultimaCria: '2024-06-30',
        ultimaCriaAnterior: '2024-05-01', // exactamente 60 días
      });
      expect(r.eventos).toEqual([]);
    });
  });

  // ==========================================================================
  // Deduplicación de `servicio` contra `fechasServicioConocidas` -- mismo
  // root que el bug de arriba, pero en F Servicio en vez de Última Cría.
  // Caso real de producción: CAMILA (#154), 4 chequeos DISTINTOS con la
  // MISMA F Servicio '2022-08-26' y el mismo toro generaban 4 eventos
  // `servicio` en la base para un solo servicio real.
  // ==========================================================================
  describe('deduplicación de servicio contra fechas ya conocidas (fechasServicioConocidas)', () => {
    it('caso real CAMILA #154: la misma F Servicio en 2 chequeos consecutivos -- el segundo NO emite un evento duplicado', () => {
      const primerChequeo = descomponerSX({
        chequeoFecha: '2022-08-26',
        sx: parseSX('vacia'),
        fechasServicio: ['2022-08-26'],
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      expect(primerChequeo.eventos).toEqual([
        expect.objectContaining({ tipo: 'servicio', fecha: '2022-08-26' }),
      ]);

      const segundoChequeo = descomponerSX({
        chequeoFecha: '2022-10-20',
        sx: parseSX('vacia'),
        fechasServicio: ['2022-08-26'], // la fuente re-copia la misma F Servicio, sin confirmar todavía
        fechasServicioConocidas: ['2022-08-26'],
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      expect(segundoChequeo.eventos).toEqual([]);
    });

    it('una fecha de servicio genuinamente NUEVA (re-servicio) SÍ se emite aunque haya fechas conocidas de un chequeo anterior', () => {
      const r = descomponerSX({
        chequeoFecha: '2022-10-20',
        sx: parseSX('vacia'),
        fechasServicio: ['2022-10-20'],
        fechasServicioConocidas: ['2022-08-26'],
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      expect(r.eventos).toEqual([
        expect.objectContaining({ tipo: 'servicio', fecha: '2022-10-20' }),
      ]);
    });

    it('V7 (varias fechas en la MISMA celda) nunca se deduplica entre sí, solo contra fechasServicioConocidas', () => {
      const r = descomponerSX({
        chequeoFecha: '2024-08-09',
        sx: parseSX('vacia'),
        fechasServicio: ['2024-03-14', '2024-04-18', '2024-06-01'],
        fechasServicioConocidas: ['2024-03-14'], // ya conocida de un chequeo anterior
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      const servicios = r.eventos.filter((e) => e.tipo === 'servicio');
      // '2024-03-14' se filtra (ya conocida); las otras dos, DISTINTAS entre
      // sí dentro de la misma celda, se emiten ambas -- V7 nunca se toca.
      expect(servicios.map((e) => e.fecha)).toEqual(['2024-04-18', '2024-06-01']);
    });

    it('omitir fechasServicioConocidas (como en todos los fixtures existentes) preserva el comportamiento previo sin cambios', () => {
      const r = descomponerSX({
        chequeoFecha: '2022-08-26',
        sx: parseSX('vacia'),
        fechasServicio: ['2022-08-26'],
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      expect(r.eventos).toEqual([
        expect.objectContaining({ tipo: 'servicio', fecha: '2022-08-26' }),
      ]);
    });
  });

  // ==========================================================================
  // #259 -- una supresión contra `fechasServicioConocidas` que además vino
  // de un evento MANUAL (Telegram/ficha) deja un issue de revisión; una
  // supresión contra un chequeo anterior (CAMILA #154) sigue silenciosa.
  // ==========================================================================
  describe('fechasServicioRegistradasAMano -- issue de revisión cuando la supresión es contra un evento manual (#259)', () => {
    it('omitir fechasServicioRegistradasAMano (como en todos los fixtures existentes) preserva el comportamiento previo sin cambios -- ningún issue nuevo', () => {
      const r = descomponerSX({
        chequeoFecha: '2022-10-20',
        sx: parseSX('vacia'),
        fechasServicio: ['2022-08-26'],
        fechasServicioConocidas: ['2022-08-26'],
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      expect(r.eventos).toEqual([]);
      expect(r.issues).toEqual([]);
    });

    it('la fecha suprimida viene de un evento MANUAL -- deja un issue nombrando la fecha, el toro y el tipo de servicio de la planilla (caso real MAGNIFICA #103)', () => {
      const r = descomponerSX({
        chequeoFecha: '2026-09-08',
        sx: parseSX('vacia'),
        fechasServicio: ['2026-09-08'],
        fechasServicioConocidas: ['2026-09-08'],
        fechasServicioRegistradasAMano: ['2026-09-08'],
        tipoServicio: 'inseminacion',
        toroNombre: 'Jericó',
      });
      expect(r.eventos).toEqual([]);
      expect(r.issues).toEqual([
        expect.objectContaining({
          crudo: '2026-09-08',
          motivo: expect.stringContaining('2026-09-08'),
        }),
      ]);
      expect(r.issues[0].motivo).toContain('Jericó');
      expect(r.issues[0].motivo).toContain('inseminacion');
    });

    it('la fecha suprimida viene de un chequeo ANTERIOR, no de un evento manual -- NO deja issue (caso CAMILA #154, sigue silencioso)', () => {
      const r = descomponerSX({
        chequeoFecha: '2022-10-20',
        sx: parseSX('vacia'),
        fechasServicio: ['2022-08-26'],
        fechasServicioConocidas: ['2022-08-26'],
        fechasServicioRegistradasAMano: [], // la fecha conocida NO es de un evento manual
        tipoServicio: 'monta',
        toroNombre: 'Toro X',
      });
      expect(r.eventos).toEqual([]);
      expect(r.issues).toEqual([]);
    });

    it('una fecha en fechasServicioRegistradasAMano que NO está en fechasServicioConocidas no dispara nada -- solo decora una supresión que ya iba a ocurrir', () => {
      const r = descomponerSX({
        chequeoFecha: '2026-09-08',
        sx: parseSX('vacia'),
        fechasServicio: ['2026-09-08'],
        fechasServicioConocidas: [], // esta fecha NO se suprime
        fechasServicioRegistradasAMano: ['2026-09-08'],
        tipoServicio: 'inseminacion',
        toroNombre: 'Jericó',
      });
      expect(r.eventos).toEqual([expect.objectContaining({ tipo: 'servicio', fecha: '2026-09-08' })]);
      expect(r.issues).toEqual([]);
    });

    it('sin toroNombre/tipoServicio (sin dato en la planilla) el issue lo dice explícitamente, nunca inventa un valor', () => {
      const r = descomponerSX({
        chequeoFecha: '2026-09-08',
        sx: parseSX('vacia'),
        fechasServicio: ['2026-09-08'],
        fechasServicioConocidas: ['2026-09-08'],
        fechasServicioRegistradasAMano: ['2026-09-08'],
      });
      expect(r.issues[0].motivo).toContain('sin dato');
    });
  });
});

// ==============================================================================
// agruparPartosPorProximidad -- motor de clustering puro, BLOQUE 3. Colapso
// de partos cercanos (decisión del dueño, 2026-07-23): dos o más lecturas de
// Última Cría del MISMO animal a <= `DIAS_MINIMOS_ENTRE_PARTOS` días entre sí
// son el MISMO nacimiento real, nunca dos distintos (intervalo real mínimo
// entre partos ~270+ días).
// ==============================================================================
describe('agruparPartosPorProximidad', () => {
  it('una sola lectura -- un cluster de un solo miembro, sin colapso', () => {
    const lecturas: LecturaUltimaCria[] = [{ chequeoFecha: '2024-03-18', ultimaCria: '2024-01-28' }];
    const clusters = agruparPartosPorProximidad(lecturas);
    expect(clusters).toEqual([
      { lecturas, fechaEvento: '2024-01-28', fechaConfianza: 'exacta' },
    ]);
  });

  it('caso real GALLEGA #148: dos lecturas a 31 días -- UN cluster, fechaEvento = la lectura del chequeo MÁS RECIENTE (2025-11-01), aunque como fecha calendario sea "anterior" a la primera lectura del cluster', () => {
    const lecturas: LecturaUltimaCria[] = [
      { chequeoFecha: '2025-11-25', ultimaCria: '2025-12-02' },
      { chequeoFecha: '2026-02-25', ultimaCria: '2025-11-01' },
    ];
    const clusters = agruparPartosPorProximidad(lecturas);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].lecturas).toHaveLength(2);
    expect(clusters[0].fechaEvento).toBe('2025-11-01');
    expect(clusters[0].fechaConfianza).toBe('exacta');
  });

  it('oscilación real A -> B -> A: las tres lecturas caen en UN solo cluster, fechaEvento = la fecha del ÚLTIMO chequeo procesado (no se reabre un cluster nuevo solo porque la 3ra "coincide" con la 1ra)', () => {
    // A=2024-01-01, B=2024-02-15 (45 días de A), A2=2024-01-01 (45 días de B).
    // A y A2 son idénticas mientras que B es distinta -- si el algoritmo
    // comparara contra el PRIMER miembro en vez del último del cluster
    // abierto, A2 seguiría perteneciendo al mismo cluster igual (distancia 0
    // contra A), así que este test por sí solo no distingue "compara con el
    // primero" de "compara con el último"; lo que sí lo distingue es el
    // siguiente test (fechaEvento final).
    const lecturas: LecturaUltimaCria[] = [
      { chequeoFecha: '2024-01-05', ultimaCria: '2024-01-01' },
      { chequeoFecha: '2024-03-01', ultimaCria: '2024-02-15' },
      { chequeoFecha: '2024-05-01', ultimaCria: '2024-01-01' },
    ];
    const clusters = agruparPartosPorProximidad(lecturas);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].lecturas).toHaveLength(3);
    expect(clusters[0].fechaEvento).toBe('2024-01-01'); // la Última Cría del chequeo procesado al final (2024-05-01)
  });

  it('oscilación con la 3ra lectura a > 60 días de la 1ra pero <= 60 de la 2da: SIGUE agrupando con la 2da (encadena contra el ÚLTIMO miembro, no el primero) -- distingue la regla de encadenamiento', () => {
    // A=2024-01-01. B=2024-02-20 (50 días de A). C=2024-04-05 (45 días de B,
    // pero 95 días de A -- si el motor comparara contra el PRIMER miembro
    // del cluster, C abriría un cluster nuevo; comparando contra el ÚLTIMO
    // (B), C se agrupa correctamente).
    const lecturas: LecturaUltimaCria[] = [
      { chequeoFecha: '2024-01-05', ultimaCria: '2024-01-01' },
      { chequeoFecha: '2024-03-01', ultimaCria: '2024-02-20' },
      { chequeoFecha: '2024-05-01', ultimaCria: '2024-04-05' },
    ];
    expect(Math.abs(new Date('2024-04-05').getTime() - new Date('2024-01-01').getTime()) / 86400000).toBeGreaterThan(60);
    const clusters = agruparPartosPorProximidad(lecturas);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].lecturas).toHaveLength(3);
    expect(clusters[0].fechaEvento).toBe('2024-04-05');
  });

  it('dos clusters genuinamente distintos: brecha > 60 días entre el final del primero y el inicio del segundo -- NUNCA se sobre-fusiona', () => {
    const lecturas: LecturaUltimaCria[] = [
      { chequeoFecha: '2024-01-05', ultimaCria: '2024-01-01' },
      { chequeoFecha: '2024-06-01', ultimaCria: '2024-05-15' }, // > 60 días de 2024-01-01
    ];
    const clusters = agruparPartosPorProximidad(lecturas);
    expect(clusters).toHaveLength(2);
    expect(clusters[0].fechaEvento).toBe('2024-01-01');
    expect(clusters[1].fechaEvento).toBe('2024-05-15');
  });

  describe('frontera del umbral (59 / 60 / 61 días)', () => {
    it('59 días -- se agrupa (dentro del umbral)', () => {
      const clusters = agruparPartosPorProximidad([
        { chequeoFecha: '2023-05-02', ultimaCria: '2023-05-01' },
        { chequeoFecha: '2023-07-01', ultimaCria: '2023-06-29' },
      ]);
      expect(clusters).toHaveLength(1);
    });

    it('60 días exactos -- se agrupa (el umbral es inclusivo: <=, no <)', () => {
      const clusters = agruparPartosPorProximidad([
        { chequeoFecha: '2023-05-02', ultimaCria: '2023-05-01' },
        { chequeoFecha: '2023-07-01', ultimaCria: '2023-06-30' },
      ]);
      expect(clusters).toHaveLength(1);
    });

    it('61 días -- NO se agrupa (fuera del umbral, dos nacimientos distintos)', () => {
      const clusters = agruparPartosPorProximidad([
        { chequeoFecha: '2023-05-02', ultimaCria: '2023-05-01' },
        { chequeoFecha: '2023-07-02', ultimaCria: '2023-07-01' },
      ]);
      expect(clusters).toHaveLength(2);
    });
  });

  it('respeta un umbralDias custom (no hardcodea DIAS_MINIMOS_ENTRE_PARTOS)', () => {
    const lecturas: LecturaUltimaCria[] = [
      { chequeoFecha: '2024-01-05', ultimaCria: '2024-01-01' },
      { chequeoFecha: '2024-01-15', ultimaCria: '2024-01-10' }, // 9 días
    ];
    expect(agruparPartosPorProximidad(lecturas, 10)).toHaveLength(1);
    expect(agruparPartosPorProximidad(lecturas, 5)).toHaveLength(2);
  });

  it('DIAS_MINIMOS_ENTRE_PARTOS es 60 (constante técnica del motor, no un valor de hato_config)', () => {
    expect(DIAS_MINIMOS_ENTRE_PARTOS).toBe(60);
  });
});

describe('esTipoSxDeParto', () => {
  it('ov/av/a_n/a_mas/o_mas/gemelar son tipos de parto', () => {
    for (const tipo of ['ov', 'av', 'a_n', 'a_mas', 'o_mas', 'gemelar'] as const) {
      expect(esTipoSxDeParto(tipo)).toBe(true);
    }
  });

  it('aborto/vendida/vacia/cero/mv/desconocido/vacio NO son tipos de parto', () => {
    for (const tipo of ['aborto', 'vendida', 'vacia', 'cero', 'mv', 'desconocido', 'vacio'] as const) {
      expect(esTipoSxDeParto(tipo)).toBe(false);
    }
  });
});

describe('derivarSexoCria (Fase 1 de docs/plan_chequeo_captura_foto.md)', () => {
  it('lee la LETRA del código SX: O = macho, A = hembra, en toda la familia (regla del dueño 2026-07-29)', () => {
    expect(derivarSexoCria({ sxRaw: 'OV' })).toBe('macho'); // macho vendido
    expect(derivarSexoCria({ sxRaw: 'O+' })).toBe('macho'); // macho muerto
    expect(derivarSexoCria({ sxRaw: 'AV' })).toBe('hembra'); // hembra vendida
    expect(derivarSexoCria({ sxRaw: 'A 206' })).toBe('hembra'); // hembra retenida, 206 = chapeta de la cría
    expect(derivarSexoCria({ sxRaw: 'A+' })).toBe('hembra'); // hembra muerta
  });

  it('reutiliza parseSX, así que hereda sus variantes reales (minúsculas, typo oc, sufijo de raza)', () => {
    expect(derivarSexoCria({ sxRaw: 'ov' })).toBe('macho');
    expect(derivarSexoCria({ sxRaw: 'oc' })).toBe('macho');
    expect(derivarSexoCria({ sxRaw: 'ov gir' })).toBe('macho');
    expect(derivarSexoCria({ sxRaw: 'a190hol' })).toBe('hembra');
  });

  it('un SX que no es un parto con cría identificable NO determina sexo -- null, nunca un valor por defecto', () => {
    // gemelar: dos crías y la planilla no dice sus sexos (misma razón por la
    // que `descomponerSX` tampoco inventa `cria_destino` ahí).
    for (const crudo of ['gem+', 'aborto', 'vacia', 'vendida', '0', 'Mv', 'CARLA', '']) {
      expect(derivarSexoCria({ sxRaw: crudo })).toBeNull();
    }
  });

  it('cae a cria_destino cuando sx_raw falta o no determina nada', () => {
    expect(derivarSexoCria({ sxRaw: null, criaDestino: 'macho_vendido' })).toBe('macho');
    expect(derivarSexoCria({ criaDestino: 'hembra_vendida' })).toBe('hembra');
    // TERNERAS solo registra hembras: una cría retenida es hembra por definición.
    expect(derivarSexoCria({ sxRaw: '   ', criaDestino: 'retenida' })).toBe('hembra');
    expect(derivarSexoCria({ sxRaw: 'gem+', criaDestino: 'retenida' })).toBe('hembra');
  });

  it("cria_destino 'muerta' NO determina sexo: A+ y O+ colapsan en el mismo valor y la letra ya se perdió", () => {
    expect(derivarSexoCria({ sxRaw: null, criaDestino: 'muerta' })).toBeNull();
    // …pero si el crudo sobrevive, la letra manda y sí hay sexo.
    expect(derivarSexoCria({ sxRaw: 'A+', criaDestino: 'muerta' })).toBe('hembra');
    expect(derivarSexoCria({ sxRaw: 'O+', criaDestino: 'muerta' })).toBe('macho');
  });

  it("cria_destino 'aborto' no tiene cría, así que no hay sexo que derivar", () => {
    expect(derivarSexoCria({ sxRaw: null, criaDestino: 'aborto' })).toBeNull();
  });

  it('sin sx_raw y sin cria_destino no es determinable -- null (regla "sin dato, nunca inventado")', () => {
    expect(derivarSexoCria({})).toBeNull();
    expect(derivarSexoCria({ sxRaw: null, criaDestino: null })).toBeNull();
    expect(derivarSexoCria({ sxRaw: undefined, criaDestino: undefined })).toBeNull();
  });

  it('el sx_raw manda sobre cria_destino cuando ambos están presentes (conserva la letra)', () => {
    // Caso patológico defensivo: destino desalineado con el crudo. El crudo es
    // la fuente autoritativa porque es lo que Martha escribió.
    expect(derivarSexoCria({ sxRaw: 'OV', criaDestino: 'hembra_vendida' })).toBe('macho');
  });
});

describe('derivarEstadoReproductivo', () => {
  const filaBase: EstadoActualHatoRow = {
    etapa: 'vaca',
    raza: 'jersey',
    estado: 'activa',
    num_partos: 2,
    ultimo_chequeo_fecha: '2024-08-09',
    ultimo_servicio_fecha: null,
    ultimo_parto_fecha: null,
    ultimo_secado_real_fecha: null,
    ultima_confirmacion_prenez_fecha: null,
    ultimo_evento_fecha: null,
    ultima_confirmacion_prenez_metodo: null,
    ultimo_aborto_fecha: null,
    ultimo_estado_chequeo: null,
  };

  it('novilla sin servicio nunca registrado', () => {
    const r = derivarEstadoReproductivo({ ...filaBase, etapa: 'novilla' }, CONFIG_BASE, '2024-08-09');
    expect(r.estado).toBe('novilla');
    expect(r.alertas.secado_due).toBe(false);
    expect(r.alertas.parto_proximo).toBe(false);
    // Una novilla nunca entró al ciclo reproductivo -- la pregunta "¿normal
    // o problema?" (V14) no aplica todavía.
    expect(r.vacia_es_problema).toBeNull();
  });

  it('vaca servida recientemente, lejos de secar: estado servida', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-08-01' };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
    expect(r.estado).toBe('servida');
    expect(r.fecha_probable_parto).toBe('2025-05-01');
    expect(r.fecha_secar).toBe('2025-03-01'); // jersey: PP - 2 meses
    // Preñez activa no es un estado "vacía" -- V14 no aplica aquí.
    expect(r.vacia_es_problema).toBeNull();
  });

  it('dentro de la ventana de secado (config): estado proxima_a_secar y alerta secado_due', () => {
    // Servicio 2024-05-14 -> PP 2025-02-14 -> Secar (jersey) 2024-12-14.
    // Con referencia dentro de la ventana de 30 días antes de esa fecha.
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-05-14' };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-12-01');
    expect(r.estado).toBe('proxima_a_secar');

    const rDespuesDeSecar = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-12-20');
    expect(rDespuesDeSecar.estado).toBe('proxima_a_secar');
    expect(rDespuesDeSecar.alertas.secado_due).toBe(true);
  });

  it('secado_real registrado: estado seca, sin alerta de secado pendiente', () => {
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_servicio_fecha: '2024-05-14',
      ultimo_secado_real_fecha: '2024-12-10',
    };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-12-20');
    expect(r.estado).toBe('seca');
    expect(r.alertas.secado_due).toBe(false);
  });

  it('parto reciente sin nuevo servicio: estado parida_reciente, días abiertos cuenta desde el parto', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: '2024-07-01' };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-10');
    expect(r.estado).toBe('parida_reciente');
    expect(r.dias_abiertos).toBe(40);
  });

  it('V14: dias_abiertos en preñez activa = días entre el último parto y el servicio que la concibió, nunca null solo por estar preñada', () => {
    // Parió 2024-01-10, se sirvió de nuevo 2024-03-05 (55 días abiertos) --
    // antes esta rama devolvía null incondicionalmente.
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_parto_fecha: '2024-01-10',
      ultimo_servicio_fecha: '2024-03-05',
    };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-04-01');
    expect(r.estado).toBe('servida');
    expect(r.dias_abiertos).toBe(55);
  });

  it('dias_abiertos es null (nunca 0) cuando no hay parto previo conocido, incluso con servicio activo', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-03-05' };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-04-01');
    expect(r.dias_abiertos).toBeNull();
  });

  it('dias_abiertos es null cuando el único servicio conocido es ANTERIOR al parto conocido (no se puede anclar con estos datos)', () => {
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_servicio_fecha: '2023-01-01',
      ultimo_parto_fecha: '2023-10-01',
      ultimo_secado_real_fecha: '2024-07-01', // fuerza masReciente != 'parto'
    };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-01');
    expect(r.dias_abiertos).toBeNull();
  });

  describe('E3 -- duraciones dinámicas por estado (tiempo de preñez / secada / vacía)', () => {
    it('preñada: tiempo_prenez_dias cuenta desde el último servicio; tiempo_secada_dias null', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: '2024-03-01',
        ultima_confirmacion_prenez_fecha: '2024-03-15',
        // D-D: solo la PALPACIÓN deja el estado en `preñada` -- una
        // confirmación por presunción devolvería `servida`.
        ultima_confirmacion_prenez_metodo: 'palpacion',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-03-31');
      expect(r.estado).toBe('preñada');
      expect(r.tiempo_prenez_dias).toBe(30); // 2024-03-01 -> 2024-03-31
      expect(r.tiempo_secada_dias).toBeNull();
    });

    it('proxima_a_secar sigue siendo preñez: tiempo_prenez_dias no-null, tiempo_secada_dias null', () => {
      const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-05-14' };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-12-01');
      expect(r.estado).toBe('proxima_a_secar');
      expect(r.tiempo_prenez_dias).toBe(201); // 2024-05-14 -> 2024-12-01
      expect(r.tiempo_secada_dias).toBeNull();
    });

    it('seca: tiempo_secada_dias cuenta desde el secado real; tiempo_prenez_dias null', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: '2024-01-01',
        ultimo_secado_real_fecha: '2024-03-01',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-03-31');
      expect(r.estado).toBe('seca');
      expect(r.tiempo_secada_dias).toBe(30); // 2024-03-01 -> 2024-03-31
      expect(r.tiempo_prenez_dias).toBeNull();
    });

    it('servida (sin confirmación de preñez) no cuenta como preñez: ambas duraciones null', () => {
      const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-08-01' };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe('servida');
      expect(r.tiempo_prenez_dias).toBeNull();
      expect(r.tiempo_secada_dias).toBeNull();
    });

    it('parida_reciente (vacía): preñez/secada null; el "tiempo vacía" es dias_abiertos', () => {
      const fila: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: '2024-07-01' };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-10');
      expect(r.estado).toBe('parida_reciente');
      expect(r.tiempo_prenez_dias).toBeNull();
      expect(r.tiempo_secada_dias).toBeNull();
      expect(r.dias_abiertos).toBe(40); // "tiempo vacía"
    });

    it('animal no activo (vendida): ambas duraciones null', () => {
      const fila: EstadoActualHatoRow = { ...filaBase, estado: 'vendida' };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe('vendida');
      expect(r.tiempo_prenez_dias).toBeNull();
      expect(r.tiempo_secada_dias).toBeNull();
    });
  });

  describe('V14 -- vacia_es_problema (confirmado por el dueño: ok=normal, rech=problema)', () => {
    it("ESTADO='vacia_apta' (ok/0k) sobre una vaca sin servicio activo => vacia_es_problema=false", () => {
      const fila: EstadoActualHatoRow = { ...filaBase, ultimo_estado_chequeo: 'vacia_apta' };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe('vacia_por_servir');
      expect(r.vacia_es_problema).toBe(false);
    });

    it("ESTADO='vacia_problema' (rech) sobre una vaca sin servicio activo => vacia_es_problema=true", () => {
      const fila: EstadoActualHatoRow = { ...filaBase, ultimo_estado_chequeo: 'vacia_problema' };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe('vacia_por_servir');
      expect(r.vacia_es_problema).toBe(true);
    });

    it('sin señal de ESTADO y sin parto que ancle el tiempo, vacia_es_problema es null (nunca se adivina)', () => {
      const r = derivarEstadoReproductivo(filaBase, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe('vacia_por_servir');
      expect(r.vacia_es_problema).toBeNull();
    });

    it('parida_reciente: sin señal de ESTADO, usa dias_espera_voluntaria_post_parto como proxy', () => {
      const filaReciente: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: '2024-07-01' };
      // 40 días desde el parto (< 60) -> todavía dentro del período de espera
      // voluntario: vacía NORMAL, no problema.
      const rNormal = derivarEstadoReproductivo(filaReciente, CONFIG_BASE, '2024-08-10');
      expect(rNormal.estado).toBe('parida_reciente');
      expect(rNormal.vacia_es_problema).toBe(false);

      // 60 días exactos (== el umbral) -> ya cuenta como problema.
      const rLimite = derivarEstadoReproductivo(filaReciente, CONFIG_BASE, '2024-08-30');
      expect(rLimite.vacia_es_problema).toBe(true);

      // El umbral viene de su PROPIA clave: cambiar
      // dias_servicio_sin_confirmacion (que cuenta desde el SERVICIO, no
      // desde el parto) no debe mover esta clasificación. Es la regresión que
      // motivó la migración 062.
      const configOtroUmbral: HatoConfig = { ...CONFIG_BASE, dias_servicio_sin_confirmacion: 5 };
      const rIndiferente = derivarEstadoReproductivo(filaReciente, configOtroUmbral, '2024-08-10');
      expect(rIndiferente.vacia_es_problema).toBe(false);
    });

    it('ventana vacía por raza (217) reemplaza el umbral global: normanda 90, el resto y sin raza 60', () => {
      // Dueño 2026-12-14: «Reemplaza los 90 días». El global queda en 90 a
      // propósito para probar que el mapa por raza manda cuando existe.
      const config: HatoConfig = {
        ...CONFIG_BASE,
        dias_espera_voluntaria_post_parto: 90,
        dias_ventana_vacia_por_raza: { normanda: 90, jersey: 60, _default: 60 },
      };
      const parto = '2024-07-01';
      const a70Dias = '2024-09-09';
      const normanda: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: parto, raza: 'Normanda' };
      const jersey: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: parto, raza: 'jersey' };
      const sinRaza: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: parto, raza: null };
      const fueraDelMapa: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: parto, raza: 'gyr' };
      // 70 días: pasada la ventana de 60, dentro de la de 90.
      expect(derivarEstadoReproductivo(normanda, config, a70Dias).vacia_es_problema).toBe(false);
      expect(derivarEstadoReproductivo(jersey, config, a70Dias).vacia_es_problema).toBe(true);
      expect(derivarEstadoReproductivo(sinRaza, config, a70Dias).vacia_es_problema).toBe(true);
      expect(derivarEstadoReproductivo(fueraDelMapa, config, a70Dias).vacia_es_problema).toBe(true);
      // 90 días exactos: la normanda ya cuenta.
      expect(derivarEstadoReproductivo(normanda, config, '2024-09-29').vacia_es_problema).toBe(true);
    });

    it('sin la clave por raza (217 sin aplicar) cae al umbral global', () => {
      expect(diasVentanaVaciaParaRaza('normanda', CONFIG_BASE)).toBe(60);
      expect(
        diasVentanaVaciaParaRaza('Normanda', { ...CONFIG_BASE, dias_ventana_vacia_por_raza: { normanda: 90, _default: 60 } }),
      ).toBe(90);
    });

    it('la señal de ESTADO explícita prevalece sobre el proxy de tiempo, en cualquier dirección', () => {
      const filaReciente: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: '2024-07-01' };
      // 60 días (el proxy de tiempo diría "problema"), pero el chequeo dijo 'ok'.
      const r = derivarEstadoReproductivo(
        { ...filaReciente, ultimo_estado_chequeo: 'vacia_apta' },
        CONFIG_BASE,
        '2024-08-30',
      );
      expect(r.vacia_es_problema).toBe(false);
    });

    it('vacia_es_problema es null para cría, preñez activa, indeterminado y estados terminales', () => {
      expect(
        derivarEstadoReproductivo({ ...filaBase, etapa: 'ternera' }, CONFIG_BASE, '2024-08-09').vacia_es_problema,
      ).toBeNull();
      expect(
        derivarEstadoReproductivo(
          { ...filaBase, ultimo_servicio_fecha: '2026-01-10', ultimo_evento_fecha: '2026-06-30' },
          CONFIG_BASE,
          '2026-07-09',
        ).vacia_es_problema,
      ).toBeNull();
      expect(
        derivarEstadoReproductivo({ ...filaBase, estado: 'vendida' }, CONFIG_BASE, '2024-08-09').vacia_es_problema,
      ).toBeNull();
    });
  });

  // ── D-D (dueño, 2026-08-13): 5 estados ──────────────────────────────
  // "servida = preñada por presunción · confirmada = palpada". El método de
  // la confirmación (migración 094) es lo único que las separa.
  describe('método de la confirmación de preñez (D-D)', () => {
    // Servicio suficientemente reciente para no caer en la ventana de
    // secado: así el estado lo decide el método y nada más.
    const filaConfirmada: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_servicio_fecha: '2024-06-01',
      ultima_confirmacion_prenez_fecha: '2024-07-15',
      ultimo_evento_fecha: '2024-07-15',
    };

    it('palpación deja la vaca preñada (etiqueta "Confirmada")', () => {
      const r = derivarEstadoReproductivo(
        { ...filaConfirmada, ultima_confirmacion_prenez_metodo: 'palpacion' },
        CONFIG_BASE,
        '2024-08-09',
      );
      expect(r.estado).toBe('preñada');
      expect(r.tiempo_prenez_dias).not.toBeNull();
    });

    it('presunción deja la vaca servida, no preñada', () => {
      const r = derivarEstadoReproductivo(
        { ...filaConfirmada, ultima_confirmacion_prenez_metodo: 'presuncion' },
        CONFIG_BASE,
        '2024-08-09',
      );
      expect(r.estado).toBe('servida');
      // `servida` no es preñez confirmada: no se reporta tiempo de preñez.
      expect(r.tiempo_prenez_dias).toBeNull();
    });

    it('método null se lee como PRESUNCIÓN, nunca como palpación', () => {
      // La asimetría es deliberada: dar por palpada una vaca que nadie palpó
      // lleva a secarla con datos que nadie verificó; el error contrario solo
      // hace que se la vuelva a revisar.
      const r = derivarEstadoReproductivo(filaConfirmada, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe('servida');
    });

    it('la misma regla aplica cuando no hay servicio que ancle la confirmación', () => {
      const sinAncla: EstadoActualHatoRow = {
        ...filaBase,
        ultima_confirmacion_prenez_fecha: '2024-07-15',
        ultimo_evento_fecha: '2024-07-15',
      };
      expect(derivarEstadoReproductivo(sinAncla, CONFIG_BASE, '2024-08-09').estado).toBe('servida');
      expect(
        derivarEstadoReproductivo(
          { ...sinAncla, ultima_confirmacion_prenez_metodo: 'palpacion' },
          CONFIG_BASE,
          '2024-08-09',
        ).estado,
      ).toBe('preñada');
    });
  });

  describe('señal de revisión: aborto vs. evento posterior sin tipificar (D-D)', () => {
    const conServicio: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2026-01-10' };

    it('un aborto posterior deja la vaca VACÍA y explica el porqué en la señal', () => {
      const r = derivarEstadoReproductivo(
        { ...conServicio, ultimo_evento_fecha: '2026-06-30', ultimo_aborto_fecha: '2026-06-30' },
        CONFIG_BASE,
        '2026-07-09',
      );
      expect(r.estado).toBe('vacia_por_servir');
      expect(r.senal_revision).toEqual({ tipo: 'aborto', fecha: '2026-06-30' });
      // Nunca se proyecta un ciclo con datos que el aborto invalidó.
      expect(r.fecha_probable_parto).toBeNull();
      expect(r.fecha_secar).toBeNull();
      // Un aborto no es un parto: no ancla el contador de días abiertos.
      expect(r.dias_abiertos).toBeNull();
    });

    it('un evento posterior que NO es aborto sigue siendo indeterminado', () => {
      const r = derivarEstadoReproductivo(
        { ...conServicio, ultimo_evento_fecha: '2026-06-30' },
        CONFIG_BASE,
        '2026-07-09',
      );
      expect(r.estado).toBe('indeterminado');
      expect(r.senal_revision).toEqual({ tipo: 'evento_posterior', fecha: '2026-06-30' });
    });

    it('un aborto VIEJO (anterior al último servicio) no produce señal alguna', () => {
      // La vaca abortó, la volvieron a servir: el ciclo nuevo manda.
      const r = derivarEstadoReproductivo(
        { ...conServicio, ultimo_aborto_fecha: '2025-08-01', ultimo_evento_fecha: '2026-01-10' },
        CONFIG_BASE,
        '2026-02-09',
      );
      expect(r.estado).toBe('servida');
      expect(r.senal_revision).toBeNull();
    });
  });

  it('servicio_sin_confirmacion se activa solo al pasar el umbral de config (45 días default)', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-05-14' };
    const antes = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-06-01'); // 18 días
    expect(antes.alertas.servicio_sin_confirmacion).toBe(false);
    const despues = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-07-15'); // 62 días
    expect(despues.alertas.servicio_sin_confirmacion).toBe(true);

    const configMasEstricta: HatoConfig = { ...CONFIG_BASE, dias_servicio_sin_confirmacion: 10 };
    const conConfigDistinta = derivarEstadoReproductivo(fila, configMasEstricta, '2024-06-01');
    expect(conConfigDistinta.alertas.servicio_sin_confirmacion).toBe(true);
  });

  it('rechequeo_due se activa según dias_rechequeo_due de config, no un valor fijo', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_chequeo_fecha: '2024-06-01' };
    const r59dias = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-07-30');
    expect(r59dias.alertas.rechequeo_due).toBe(false);
    const r61dias = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-01');
    expect(r61dias.alertas.rechequeo_due).toBe(true);
  });

  it('parto_proximo se activa dentro de dias_parto_proximo_alerta de config (14 días default)', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2024-05-14' }; // PP 2025-02-14
    const lejos = derivarEstadoReproductivo(fila, CONFIG_BASE, '2025-01-01');
    expect(lejos.alertas.parto_proximo).toBe(false);
    const cerca = derivarEstadoReproductivo(fila, CONFIG_BASE, '2025-02-05');
    expect(cerca.alertas.parto_proximo).toBe(true);
  });

  it('proxima_a_reemplazo usa umbral_partos_reemplazo de config (default 9), no un valor fijo', () => {
    const fila8Partos: EstadoActualHatoRow = { ...filaBase, num_partos: 8 };
    expect(derivarEstadoReproductivo(fila8Partos, CONFIG_BASE, '2024-08-09').proxima_a_reemplazo).toBe(false);

    const fila9Partos: EstadoActualHatoRow = { ...filaBase, num_partos: 9 };
    expect(derivarEstadoReproductivo(fila9Partos, CONFIG_BASE, '2024-08-09').proxima_a_reemplazo).toBe(true);

    const configLaxa: HatoConfig = { ...CONFIG_BASE, umbral_partos_reemplazo: 12 };
    expect(derivarEstadoReproductivo(fila9Partos, configLaxa, '2024-08-09').proxima_a_reemplazo).toBe(false);
  });

  it('estados terminales (vendida/muerta/descartada) no generan alertas ni proxima_a_reemplazo', () => {
    for (const estado of ['vendida', 'muerta', 'descartada'] as const) {
      const fila: EstadoActualHatoRow = { ...filaBase, estado, num_partos: 12 };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
      expect(r.estado).toBe(estado);
      expect(r.proxima_a_reemplazo).toBe(false);
      expect(r.alertas).toEqual({
        secado_due: false,
        rechequeo_due: false,
        servicio_sin_confirmacion: false,
        parto_proximo: false,
      });
    }
  });

  it('etapa ternera: estado cria, no aplica ciclo reproductivo', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, etapa: 'ternera', ultimo_servicio_fecha: null };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
    expect(r.estado).toBe('cria');
  });

  it('un evento posterior no clasificado (ej. aborto) vuelve el estado indeterminado, nunca sigue proyectando preñez', () => {
    // Evidencia real QA: MONA, SX='aborto', F Servicio=2023-05-16 -- SECAR/PP
    // seguían "vigentes" en la fila cruda de la planilla pese al aborto.
    // `v_hato_estado_actual` no expone una columna dedicada de "último
    // aborto"; la salvaguarda usa `ultimo_evento_fecha` (MAX genérico).
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_servicio_fecha: '2023-05-16',
      ultimo_evento_fecha: '2024-01-10', // el aborto (u otro evento) es más reciente que el servicio
    };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09');
    expect(r.estado).toBe('indeterminado');
    expect(r.fecha_secar).toBeNull();
    expect(r.fecha_probable_parto).toBeNull();
    expect(r.alertas.secado_due).toBe(false);
    expect(r.alertas.parto_proximo).toBe(false);
  });

  it('ultimo_evento_fecha igual o anterior al servicio no dispara indeterminado (el servicio sigue siendo lo más reciente)', () => {
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_servicio_fecha: '2024-05-14',
      ultimo_evento_fecha: '2024-05-14',
    };
    const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-06-01');
    expect(r.estado).not.toBe('indeterminado');
  });

  it('nunca lanza para ninguna combinación razonable de hechos', () => {
    const combinaciones: EstadoActualHatoRow[] = [
      filaBase,
      { ...filaBase, etapa: 'novilla' },
      { ...filaBase, etapa: 'ternera' },
      { ...filaBase, ultimo_servicio_fecha: '2024-01-01' },
      { ...filaBase, ultimo_parto_fecha: '2024-01-01' },
      { ...filaBase, estado: 'vendida' },
      { ...filaBase, ultimo_chequeo_fecha: null },
      { ...filaBase, raza: null },
      { ...filaBase, ultimo_servicio_fecha: '2024-01-01', ultimo_evento_fecha: '2024-06-01' },
    ];
    for (const fila of combinaciones) {
      expect(() => derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-08-09')).not.toThrow();
    }
  });

  describe('S3 §2.1 -- desempate determinista por avance de ciclo cuando dos eventos comparten fecha', () => {
    // docs/plan_hato_ciclo_manual_override.md §2.1: en empate de fecha gana
    // el evento MÁS avanzado (parto > secado_real > confirmacion > servicio),
    // nunca "el insertado primero" (que era el comportamiento viejo, por
    // `Array.prototype.sort` estable) ni `created_at`. Las cuatro
    // combinaciones de empate adyacentes en la escala de prioridad, probadas
    // una por una.

    it('empate servicio/confirmacion en la misma fecha: gana confirmacion, no servicio (antes ganaba servicio)', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: '2026-08-10',
        ultima_confirmacion_prenez_fecha: '2026-08-10',
        ultima_confirmacion_prenez_metodo: 'palpacion',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-10');
      expect(r.estado).toBe('preñada');
      expect(r.estado).not.toBe('servida');
    });

    it('empate servicio/secado_real en la misma fecha: gana secado_real -> estado seca (antes daba servida)', () => {
      // Caso literal del criterio de aceptación #1 del diseño de S3: Martha
      // marca "seca" hoy y el mismo día un chequeo deriva un `servicio` con
      // esa fecha -- la vaca no puede seguir apareciendo en ordeño.
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: '2026-08-10',
        ultimo_secado_real_fecha: '2026-08-10',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-10');
      expect(r.estado).toBe('seca');
    });

    it('empate confirmacion/secado_real en la misma fecha: gana secado_real', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: '2024-05-14', // ancla anterior, no participa del empate
        ultima_confirmacion_prenez_fecha: '2024-12-10',
        ultimo_secado_real_fecha: '2024-12-10',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2024-12-20');
      expect(r.estado).toBe('seca');
    });

    it('empate secado_real/parto en la misma fecha: gana parto -> estado parida_reciente', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_secado_real_fecha: '2026-06-15',
        ultimo_parto_fecha: '2026-06-15',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-06-15');
      expect(r.estado).toBe('parida_reciente');
      expect(r.dias_abiertos).toBe(0);
    });
  });

  describe('S3 §2.2 -- confirmacion/secado_real sin servicio ancla ya no cae en indeterminado', () => {
    // docs/plan_hato_ciclo_manual_override.md §2.2: antes, si el evento más
    // reciente era confirmacion_prenez o secado_real y el animal no tenía
    // NINGÚN servicio registrado, la función devolvía 'indeterminado', que
    // `clasificarCategoriaHato` cuenta como `hato` (en ordeño) -- así que
    // marcar `seca` no cerraba el lazo para esas vacas. Ahora se devuelve el
    // estado real con las proyecciones (fecha_secar/fecha_probable_parto) en
    // `null`, nunca una fecha inventada.

    it('secado_real sin ancla de servicio: estado seca, proyecciones null, tiempo_secada_dias sí calculado, sin alertas basura (criterio 2)', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_parto_fecha: '2026-01-15',
        ultimo_servicio_fecha: null,
        ultimo_secado_real_fecha: '2026-08-06',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-06');
      expect(r.estado).toBe('seca');
      expect(r.fecha_secar).toBeNull();
      expect(r.fecha_probable_parto).toBeNull();
      expect(r.tiempo_secada_dias).toBe(0);
      expect(r.tiempo_prenez_dias).toBeNull();
      expect(r.dias_abiertos).toBeNull();
      expect(r.alertas.secado_due).toBe(false);
      expect(r.alertas.parto_proximo).toBe(false);
      expect(r.alertas.servicio_sin_confirmacion).toBe(false);
      expect(r.vacia_es_problema).toBeNull();
    });

    it('confirmacion_prenez sin ancla de servicio: estado preñada, ambas fechas null, tiempo_prenez_dias null (criterio 3)', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: null,
        ultima_confirmacion_prenez_fecha: '2026-08-01',
        ultima_confirmacion_prenez_metodo: 'palpacion',
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-06');
      expect(r.estado).toBe('preñada');
      expect(r.fecha_secar).toBeNull();
      expect(r.fecha_probable_parto).toBeNull();
      expect(r.tiempo_prenez_dias).toBeNull();
      expect(r.tiempo_secada_dias).toBeNull();
      expect(r.alertas.secado_due).toBe(false);
      expect(r.alertas.parto_proximo).toBe(false);
    });

    it('un evento posterior sin tipificar sigue ganando aunque no haya servicio ancla (el indeterminado legítimo no se pierde, criterio 4)', () => {
      const fila: EstadoActualHatoRow = {
        ...filaBase,
        ultimo_servicio_fecha: null,
        ultimo_secado_real_fecha: '2026-06-01',
        ultimo_evento_fecha: '2026-06-15', // aborto/venta/muerte posterior, sin tipificar
      };
      const r = derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-06');
      expect(r.estado).toBe('indeterminado');
    });
  });

  describe('S3 criterio 5 -- "cierra el lazo, medido": inyectar secado_real baja el conteo de categoria=hato exactamente en N', () => {
    // docs/plan_hato_ciclo_manual_override.md §7, criterio 5. `hatoCategorias.ts`
    // (UI) y `hato-aggregation.ts::categorizarAnimal` (Esco) NUNCA
    // reimplementan este cálculo -- ambos clasifican 'horro' únicamente por
    // `estadoReproductivo === 'seca'`, que sale de ESTA función. Como
    // `hato-aggregation.ts` importa `derivarEstadoReproductivo` de la copia
    // regenerada de `calculos-hato.ts` (byte-idéntica, ver
    // calculosHatoParidad.test.ts), el fix de §2.2 propaga a Esco SIN tocar
    // ese archivo -- por eso este test ejercita solo el motor + la
    // clasificación de producto, no una copia paralela de la lógica.
    it('N vacas sin servicio ancla, antes indeterminado (categoria=hato) -> tras marcar secado_real, categoria=horro en las N', () => {
      const totalVacas = 5;
      const marcadasSeca = new Set([1, 3]); // N=2 de las 5 reciben la marca manual
      const vacas: EstadoActualHatoRow[] = Array.from({ length: totalVacas }, (_, i) => ({
        ...filaBase,
        // Sin ultimo_servicio_fecha (el caso real: producción tiene 1 de 35
        // vacas activas en esta situación) y sin ningún candidato del ciclo
        // -> hoy 'vacia_por_servir', ya categoría 'hato' antes de la marca.
      }));

      const categoriaAntes = vacas.map(
        (fila) => clasificarCategoriaHato('vaca', derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-06').estado),
      );
      expect(categoriaAntes.filter((c) => c === 'hato').length).toBe(totalVacas);
      expect(categoriaAntes.filter((c) => c === 'horro').length).toBe(0);

      const vacasConMarca = vacas.map((fila, i) =>
        marcadasSeca.has(i) ? { ...fila, ultimo_secado_real_fecha: '2026-08-06' } : fila,
      );
      const categoriaDespues = vacasConMarca.map(
        (fila) => clasificarCategoriaHato('vaca', derivarEstadoReproductivo(fila, CONFIG_BASE, '2026-08-06').estado),
      );

      expect(categoriaDespues.filter((c) => c === 'hato').length).toBe(totalVacas - marcadasSeca.size);
      expect(categoriaDespues.filter((c) => c === 'horro').length).toBe(marcadasSeca.size);
    });
  });
});

describe('calcularProductividad', () => {
  it('litros / vacas en ordeño', () => {
    expect(calcularProductividad(1200, 40)).toBe(30);
  });

  it('devuelve null (nunca 0/NaN) cuando falta un dato o no hay vacas', () => {
    expect(calcularProductividad(null, 40)).toBeNull();
    expect(calcularProductividad(undefined, 40)).toBeNull();
    expect(calcularProductividad(1200, null)).toBeNull();
    expect(calcularProductividad(1200, 0)).toBeNull();
    expect(calcularProductividad(1200, -1)).toBeNull();
  });
});

describe('detectarColisionesChapeta', () => {
  it('detecta #162 (ESMERALDA/VITROLA) y #175 (MONA/MARGARITA) en el chequeo más reciente (evidencia real QA)', () => {
    const colisiones = detectarColisionesChapeta([
      { numero: 162, nombre: 'ESMERALDA' },
      { numero: 175, nombre: 'MARGARITA' },
      { numero: 175, nombre: 'MONA' },
      { numero: 162, nombre: 'VITROLA' },
      { numero: 30, nombre: 'CAPELA' },
    ]);
    expect(colisiones).toEqual([
      { numero: 162, nombres: ['ESMERALDA', 'VITROLA'] },
      { numero: 175, nombres: ['MARGARITA', 'MONA'] },
    ]);
  });

  it('el mismo nombre repetido para el mismo número no es una colisión', () => {
    const colisiones = detectarColisionesChapeta([
      { numero: 43, nombre: 'CUÑA' },
      { numero: 43, nombre: 'CUÑA' },
    ]);
    expect(colisiones).toEqual([]);
  });

  it('nunca decide cuál nombre es el correcto -- solo reporta, nunca desempata', () => {
    const colisiones = detectarColisionesChapeta([
      { numero: 43, nombre: 'CUÑA' },
      { numero: 43, nombre: 'MONTAÑA' },
    ]);
    expect(colisiones).toHaveLength(1);
    expect(colisiones[0].nombres).toEqual(['CUÑA', 'MONTAÑA']);
  });

  it('sin animales o sin colisiones, devuelve un arreglo vacío', () => {
    expect(detectarColisionesChapeta([])).toEqual([]);
    expect(detectarColisionesChapeta([{ numero: 1, nombre: 'A' }])).toEqual([]);
  });
});

describe('calcularFechaUltimoDiaPesaje (S5 -- V2/D1, día de pesaje leído de hato_config.dia_pesaje_semanal)', () => {
  it('devuelve la misma fecha cuando fechaReferencia YA es el día de pesaje configurado', () => {
    // 2026-07-22 es miércoles (iso=3)
    expect(calcularFechaUltimoDiaPesaje('2026-07-22', 3)).toBe('2026-07-22');
  });

  it('retrocede al miércoles anterior cuando fechaReferencia es jueves', () => {
    expect(calcularFechaUltimoDiaPesaje('2026-07-23', 3)).toBe('2026-07-22');
  });

  it('retrocede al miércoles anterior cuando fechaReferencia es martes (casi una semana completa)', () => {
    // martes 2026-07-21 -> miércoles anterior es 2026-07-15
    expect(calcularFechaUltimoDiaPesaje('2026-07-21', 3)).toBe('2026-07-15');
  });

  it('nunca retrocede más de 6 días', () => {
    for (let iso = 1; iso <= 7; iso++) {
      const resultado = calcularFechaUltimoDiaPesaje('2026-07-22', iso);
      const dias = Math.round(
        (new Date('2026-07-22').getTime() - new Date(resultado).getTime()) / 86400000,
      );
      expect(dias).toBeGreaterThanOrEqual(0);
      expect(dias).toBeLessThanOrEqual(6);
    }
  });

  it('funciona con cualquier día configurado, no solo miércoles (nunca hardcodea el día)', () => {
    // 2026-07-22 es miércoles; si el día configurado fuera lunes (iso=1),
    // el último lunes es 2026-07-20.
    expect(calcularFechaUltimoDiaPesaje('2026-07-22', 1)).toBe('2026-07-20');
    // si fuera domingo (iso=7), el último domingo es 2026-07-19.
    expect(calcularFechaUltimoDiaPesaje('2026-07-22', 7)).toBe('2026-07-19');
  });

  it('cruza el límite de mes correctamente', () => {
    // 2026-08-01 es sábado; el miércoles anterior es 2026-07-29.
    expect(calcularFechaUltimoDiaPesaje('2026-08-01', 3)).toBe('2026-07-29');
  });
});

describe('fechasPesajeMensuales (S5 ronda agosto 2026, D-9 -- planilla mensual de pesaje)', () => {
  it('devuelve las 5 fechas de un mes con 5 miércoles (julio 2026)', () => {
    expect(fechasPesajeMensuales(2026, 7, 3)).toEqual([
      '2026-07-01',
      '2026-07-08',
      '2026-07-15',
      '2026-07-22',
      '2026-07-29',
    ]);
  });

  it('devuelve solo 4 fechas en un mes con 4 miércoles (agosto 2026) -- nunca inventa una 5ª', () => {
    expect(fechasPesajeMensuales(2026, 8, 3)).toEqual([
      '2026-08-05',
      '2026-08-12',
      '2026-08-19',
      '2026-08-26',
    ]);
  });

  it('funciona con cualquier día configurado, no solo miércoles (nunca hardcodea el día)', () => {
    // Enero 2026: el primer lunes es el día 5.
    expect(fechasPesajeMensuales(2026, 1, 1)).toEqual([
      '2026-01-05',
      '2026-01-12',
      '2026-01-19',
      '2026-01-26',
    ]);
  });

  it('respeta maxSemanas cuando se pide un tope menor a las ocurrencias reales', () => {
    expect(fechasPesajeMensuales(2026, 7, 3, 4)).toEqual([
      '2026-07-01',
      '2026-07-08',
      '2026-07-15',
      '2026-07-22',
    ]);
  });

  it('nunca cruza al mes siguiente, aunque maxSemanas pida más de las que existen', () => {
    expect(fechasPesajeMensuales(2026, 8, 3, 10)).toHaveLength(4);
  });
});

describe('resolverQuincena (S5 -- V3/D2)', () => {
  it('día 1-15 -> quincena 1', () => {
    expect(resolverQuincena('2026-07-01')).toEqual({ anio: 2026, mes: 7, quincena: 1 });
    expect(resolverQuincena('2026-07-15')).toEqual({ anio: 2026, mes: 7, quincena: 1 });
  });

  it('día 16-fin de mes -> quincena 2', () => {
    expect(resolverQuincena('2026-07-16')).toEqual({ anio: 2026, mes: 7, quincena: 2 });
    expect(resolverQuincena('2026-07-31')).toEqual({ anio: 2026, mes: 7, quincena: 2 });
  });

  it('funciona en meses cortos (febrero)', () => {
    expect(resolverQuincena('2026-02-28')).toEqual({ anio: 2026, mes: 2, quincena: 2 });
  });
});

describe('rangoQuincena (S5)', () => {
  it('quincena 1 siempre es 01-15', () => {
    expect(rangoQuincena(2026, 7, 1)).toEqual({ fechaInicio: '2026-07-01', fechaFin: '2026-07-15' });
  });

  it('quincena 2 termina en el último día real del mes (31)', () => {
    expect(rangoQuincena(2026, 7, 2)).toEqual({ fechaInicio: '2026-07-16', fechaFin: '2026-07-31' });
  });

  it('quincena 2 respeta meses de 30 días', () => {
    expect(rangoQuincena(2026, 4, 2)).toEqual({ fechaInicio: '2026-04-16', fechaFin: '2026-04-30' });
  });

  it('quincena 2 respeta febrero (no bisiesto en 2026)', () => {
    expect(rangoQuincena(2026, 2, 2)).toEqual({ fechaInicio: '2026-02-16', fechaFin: '2026-02-28' });
  });

  it('quincena 2 respeta febrero bisiesto', () => {
    expect(rangoQuincena(2028, 2, 2)).toEqual({ fechaInicio: '2028-02-16', fechaFin: '2028-02-29' });
  });

  it('resolverQuincena + rangoQuincena son coherentes: la fecha original cae dentro del rango devuelto', () => {
    for (const fecha of ['2026-01-05', '2026-01-20', '2026-12-31', '2027-06-16']) {
      const { anio, mes, quincena } = resolverQuincena(fecha);
      const { fechaInicio, fechaFin } = rangoQuincena(anio, mes, quincena);
      expect(fecha >= fechaInicio && fecha <= fechaFin).toBe(true);
    }
  });
});

describe('quincenaAnterior (S5 -- atajo "quincena anterior" de /produccion en Telegram)', () => {
  it('de la 2ª quincena retrocede a la 1ª del mismo mes', () => {
    expect(quincenaAnterior({ anio: 2026, mes: 7, quincena: 2 })).toEqual({ anio: 2026, mes: 7, quincena: 1 });
  });

  it('de la 1ª quincena retrocede a la 2ª del mes anterior', () => {
    expect(quincenaAnterior({ anio: 2026, mes: 7, quincena: 1 })).toEqual({ anio: 2026, mes: 6, quincena: 2 });
  });

  it('cruza el año al retroceder desde enero', () => {
    expect(quincenaAnterior({ anio: 2026, mes: 1, quincena: 1 })).toEqual({ anio: 2025, mes: 12, quincena: 2 });
  });
});

describe('textoEstadoReproductivoConMeses (issue #192 -- Estado (N) en planilla de chequeo)', () => {
  const filaBase: EstadoActualHatoRow = {
    etapa: 'vaca',
    raza: 'jersey',
    estado: 'activa',
    num_partos: 2,
    ultimo_chequeo_fecha: '2026-09-09',
    ultimo_servicio_fecha: null,
    ultimo_parto_fecha: null,
    ultimo_secado_real_fecha: null,
    ultima_confirmacion_prenez_fecha: null,
    ultimo_evento_fecha: null,
    ultima_confirmacion_prenez_metodo: null,
    ultimo_aborto_fecha: null,
    ultimo_estado_chequeo: null,
  };

  it('Servida cuenta meses calendario cumplidos desde el servicio (piso)', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_servicio_fecha: '2026-05-09' };
    expect(fechaAperturaEstadoReproductivo('servida', fila)).toBe('2026-05-09');
    expect(textoEstadoReproductivoConMeses('servida', '2026-05-09', '2026-09-09')).toBe('Servida (4)');
    // El día 8 todavía no cumple el 5º mes.
    expect(textoEstadoReproductivoConMeses('servida', '2026-05-09', '2026-09-08')).toBe('Servida (3)');
  });

  it('Vacía post-parto cuenta desde el parto', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_parto_fecha: '2026-07-09' };
    expect(fechaAperturaEstadoReproductivo('parida_reciente', fila)).toBe('2026-07-09');
    expect(textoEstadoReproductivoConMeses('parida_reciente', '2026-07-09', '2026-09-09')).toBe('Vacía (2)');
  });

  it('Vacía abierta por aborto usa la fecha del aborto, no un parto más viejo', () => {
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_parto_fecha: '2025-01-01',
      ultimo_aborto_fecha: '2026-06-09',
    };
    expect(fechaAperturaEstadoReproductivo('vacia_por_servir', fila)).toBe('2026-06-09');
    expect(textoEstadoReproductivoConMeses('vacia_por_servir', '2026-06-09', '2026-09-09')).toBe('Vacía (3)');
  });

  it('Seca cuenta desde el secado real', () => {
    const fila: EstadoActualHatoRow = { ...filaBase, ultimo_secado_real_fecha: '2026-08-09' };
    expect(fechaAperturaEstadoReproductivo('seca', fila)).toBe('2026-08-09');
    expect(textoEstadoReproductivoConMeses('seca', '2026-08-09', '2026-09-09')).toBe('Seca (1)');
  });

  it('Confirmada se ancla a la palpación; Por secar sigue anclada al servicio', () => {
    const fila: EstadoActualHatoRow = {
      ...filaBase,
      ultimo_servicio_fecha: '2026-01-09',
      ultima_confirmacion_prenez_fecha: '2026-04-09',
      ultima_confirmacion_prenez_metodo: 'palpacion',
    };
    expect(fechaAperturaEstadoReproductivo('preñada', fila)).toBe('2026-04-09');
    expect(textoEstadoReproductivoConMeses('preñada', '2026-04-09', '2026-09-09')).toBe('Confirmada (5)');
    expect(fechaAperturaEstadoReproductivo('proxima_a_secar', fila)).toBe('2026-01-09');
    expect(textoEstadoReproductivoConMeses('proxima_a_secar', '2026-01-09', '2026-09-09')).toBe('Por secar (8)');
  });

  it('sin fecha de apertura: etiqueta pelada, nunca un (N) inventado', () => {
    expect(fechaAperturaEstadoReproductivo('novilla', filaBase)).toBeNull();
    expect(textoEstadoReproductivoConMeses('novilla', null, '2026-09-09')).toBe('Vacía');
    expect(textoEstadoReproductivoConMeses('servida', null, '2026-09-09')).toBe('Servida');
    expect(mesesEnEstadoReproductivo(null, '2026-09-09')).toBeNull();
  });

  it('un evento posterior a la fecha de referencia no inventa 0 -- se omite (N)', () => {
    expect(mesesEnEstadoReproductivo('2026-10-01', '2026-09-09')).toBeNull();
    expect(textoEstadoReproductivoConMeses('servida', '2026-10-01', '2026-09-09')).toBe('Servida');
  });

  it('0 meses cumplidos sí se imprime: el evento existe, el mes aún no cerró', () => {
    expect(textoEstadoReproductivoConMeses('servida', '2026-09-01', '2026-09-09')).toBe('Servida (0)');
  });

  it('indeterminado nunca lleva (N): la etiqueta es un guion, no un estado de ciclo', () => {
    expect(textoEstadoReproductivoConMeses('indeterminado', '2026-01-01', '2026-09-09')).toBe('—');
  });
});
