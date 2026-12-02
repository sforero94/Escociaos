# Esco SQL — grafo F1: resultado (2026-12-02)

**Veredicto: F1 no mejora. Se detiene aquí; F2 no empieza.** Diseño: `esco-sql-grafo-interpretacion-diseno.md`.
Solo agregados: el replay, sus casos y respuestas viven fuera del repo.

## Qué se construyó (rama apilada sobre #504, sin desplegar)

- `src/utils/escoSql/grafo/`: contratos (un módulo para tipos, validador y esquema), paso 1 (`interpretacion.ts`,
  luna / none), paso 2 (`resolucion.ts`: catálogos vivos por la misma puerta segura, glosario, certeza, valores
  reales y elección opcional por modelo), glosario de métricas (P&G → `consultar_pyg`), línea «Entendí» armada por
  código, chips con valores reales y guardado de la elección (`grafo.ts`).
- `loop.ts` acepta `contextoExtra`: el grafo le pasa la lista y las resoluciones como guía, no como plan.
- **Migración 209** (`209_esco_glosario.sql`), escrita y **no aplicada**. La 208 se reservó primero, pero otra sesión
  aplicó `208_fin_inventario_ganado_movimientos` el mismo día. Ensayada con `po_sonda` (deshecha; las guardas pasan,
  10 métricas de semilla, 5 políticas, `anon` sin acceso) y confirmado después que no quedó nada en producción.
  El glosario se lee con RPC propias: la 209 no toca el catálogo del compilador.
- Pruebas: `escoSqlGrafoF1.test.ts` (18) y `escoSqlMigracion209.test.ts` (5). Suite completa: 9.292 en verde;
  `tsc` y lint limpios.
- El runner del eval acepta `--motor grafo`.

## Replay ampliado (F0)

54 casos: los 16 reales más 38 variantes sintéticas privadas de los patrones A–D y de los controles. `aceptacion`:
39 casos (16 reales + 23 sintéticos). `afinar`: 15 sintéticos. No hubo re-preguntas reales nuevas desde el
2026-12-01.

## Resultado en `aceptacion` (3 repeticiones, mismo juez)

| Motor | Total | Solo reales | Solo sintéticos | A | B | C | D | F | Mediana | p90 | USD / turno |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Línea base (luna / none, prompt de #502) | **58 %** | 54 % | 61 % | 48 % | 58 % | 100 % | 25 % | 67 % | 7,9 s | 15,8 s | 0,0007 |
| F1 | 56 % | 48 % | 61 % | 44 % | 56 % | 92 % | 33 % | 62 % | 12,3 s | 23,7 s | 0,0014 |
| F1 + elección por modelo | 58 % | 48 % | 65 % | 59 % | 58 % | 83 % | 33 % | 57 % | 12,5 s | 23,0 s | 0,0014 |

- La línea base en los 16 casos reales dio 54 %; el 2026-12-01 el mismo código dio 48 %. **La variación entre
  corridas en los casos reales es de ±6 pp**: ninguna diferencia de la tabla la supera de forma clara.
- Paso 1: mediana 1,3 s; JSON válido en 111 de 117 turnos. Paso 2: mediana 3,1 s en el banco, que lee la base por
  Composio (cada DISTINCT es una llamada lenta); en producción sería una RPC de ~0,1–0,3 s.
- `dev` **no se midió**: la regla de parada se cumplió antes y su número no cambia la decisión.

## Por qué no mejora

1. **El P&G ya estaba resuelto.** La línea base usa `consultar_pyg` en todas las corridas de los casos de P&G (regla
   15 del PR #502). La sonda del paso 1 atribuyó 6 fallos al P&G porque juzgó la lista sola, sin el bucle; el bucle
   ya los arreglaba. La mitad de la ganancia esperada de F1 no existía.
2. **Los candidatos por texto empujan el error que F1 quería evitar.** Un ejemplo entre paréntesis recibe un
   candidato por coincidencia parcial de palabras, y el paso 3 filtra por ese candidato: el patrón A empeora en el
   caso real que lo originó. En otro caso, un término corto coincide con una aplicación equivocada de nombre parecido.
3. **La línea «Entendí» expone los huecos del resolvedor.** Un término que el paso 2 no cubre (el tipo de cosecha,
   por ejemplo) sale como «(sin coincidencia)» aunque la respuesta sea correcta. Un control que la línea base pasa
   3 de 3 cae a 0 de 3 solo por esa línea.
4. **Lo que sí funciona es la ruta de valores reales.** Un sinónimo semántico sin coincidencia de texto pasa de 0 de
   3 a 3 de 3: el paso 3 recibe los valores reales y elige bien. La elección por modelo ayuda al patrón A (59 % contra
   48 %), pero está dentro del ruido y se resolvió solo en 6 términos.
5. **Lo que más falla sigue en el paso 3 y en los visuales**: B en ~57 % y D en ~30 % con los tres motores. F1 no
   ataca eso; F2 (verificación) y F3 (visuales en el servidor) sí, pero no se empiezan sin una F1 que sume.

## Costo y latencia

- F1 suma ~4,4 s de mediana en el banco; en producción se estiman ~1,6 s (paso 1 de 1,3 s más RPC de catálogo).
- El costo del modelo de Esco sube de USD 0,0007 a 0,0014 por turno.
- Gasto de esta medición: **USD 1,07** (línea base, F1, F1 + modelo y una prueba corta) del tope de USD 5. La sonda
  y el ensayo de la migración se suman aparte (USD 0,30 y USD 0).

## Advertencia sobre el uso de `aceptacion`

Este diagnóstico leyó las razones del juez en casos de `aceptacion`. Si se ajusta F1 con estas razones, `aceptacion`
deja de medir de forma limpia: un ajuste se mide primero en `afinar` y después en casos de aceptación nuevos.

## Hallazgo aparte (no es de F1)

El catálogo del compilador en producción (`esco_sql_privado.catalogo()`, md5 igual al de la 194) **no tiene**
`v_esco_monitoreo.es_ultima_ronda_lote` (migración 203), y `catalogoConsulta.json` tampoco, pero el prompt le pide al
modelo usar esa columna. En producción el parser la rechaza con `columna_no_admitida` y el modelo tiene que
reformular. El banco no lo ve porque lee la base sin pasar por el compilador.
