# Esco SQL: motor oficial y cobertura completa (2026-12-22)

## Decisión

Santiago aceptó el motor SQL como motor oficial de Esco el 2026-12-22, después de una evaluación con el uso
real de las semanas anteriores. En la misma decisión aprobó hacer un solo bloque estructural en vez de agregar
una columna por cada fallo. La migración 221 se aplicó el mismo día con su sí. `esco-consultas` salió como **v35** el mismo día, con su sí en la tarjeta, desde `d5b1d7a1` (antes: v34, `beaf6acf`).

## Por qué

Los fallos abiertos eran sobre todo de dato no visible o de fuente incompleta: Esco no podía ver quién registró
un gasto, y contaba el ganado comprado desde los movimientos de potrero, que omiten transacciones.

## Qué cambia

| Pieza | Dónde | Qué hace |
|---|---|---|
| Vistas | migración 221 | 18 vistas ampliadas y 13 nuevas (37 en el catálogo) |
| Aviso de cobertura | `src/utils/escoSql/cobertura.ts` | Junto a cada resultado, el rango real de fechas de la vista y sus huecos conocidos. Una vez por vista y por pregunta |
| P&G por mes y flujo de caja | `src/utils/escoSql/pyg.ts` | `consultar_pyg` acepta `meses`, `trimestres_sueltos` y `flujo_caja`, con los motores de Finanzas |
| P&G en Telegram | `esco-consultas/manejadorSql.ts` | Comprueba que el actor sea Gerencia activa antes de leer |
| Guarda de columnas | `src/__tests__/escoSqlCobertura.test.ts` | Falla si una columna de `public` no está en una vista ni en `columnasExcluidas.json` |

## Reglas que quedan

1. **Una columna nueva se decide en el mismo PR que la crea.** Va a una vista `v_esco_*` o a
   `columnasExcluidas.json` con su razón. Actualiza también `src/__tests__/fixtures/esquemaPublico.json`.
2. **El prompt no pasa de 30.000 caracteres.** Lo determinista va a una vista, al validador o a la herramienta.
3. **Fuera a propósito:** salarios, cédulas, cuentas, teléfonos, correos, roles, Telegram, conversaciones y
   memoria de Esco, y tablas técnicas.
4. **Para contar ganado comprado o vendido se usa `v_esco_ganado_transacciones`**, no los movimientos de potrero.

## Lo que Esco sigue sin poder responder

El pronóstico del clima (es un servicio externo, no la base) y la búsqueda en el texto completo de los informes de
la agrónoma (solo los apuntes).

## Medición: las últimas 15 preguntas reales

Una corrida, 2026-12-22, commit `d6b05105`, contrastada a mano con las tablas base (runner:
`scripts/esco-sql-eval/repetir-chat.mts`). Las preguntas y respuestas son privadas y viven fuera del repo.

| | Versión viva (v34) | Motor nuevo |
|---|---|---|
| Correctas | 12 de 15 | 15 de 15 |
| Costo por pregunta | USD 0,022 | USD 0,029 |

Los tres fallos que se cierran son los que motivaron el bloque: quién registró un gasto, y compras y ventas de
ganado (dos preguntas). Límites: una sola corrida, y son las mismas preguntas que sirvieron para diseñar el
cambio, así que no mide preguntas nuevas. Defecto menor visto: en una respuesta larga Esco mostró dos tablas con
las mismas filas.
