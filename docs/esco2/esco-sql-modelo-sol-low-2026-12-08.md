# Esco SQL — cambio de modelo a sol/low (2026-12-08)

Decisión de Santiago (2026-12-08): `CONFIG_SQL` pasa de `openai/gpt-6-luna` / `none` a
`openai/gpt-6-sol` / `low` (`src/utils/escoSql/loop.ts`).

## Medición

Replay de 22 casos reales tomados de chats de producción (14 re-preguntas: A2 B6 C3 D3, más 8
controles F), 3 corridas por caso y por modelo, sobre `main` e5786372. Juez `openai/gpt-6-sol`
low. El banco y las respuestas son privados y viven fuera del repo.

| Patrón | luna/none | sol/low |
|---|---|---|
| Total | 41 % | 67 % |
| A–D | 31 % | 55 % |
| A — ejemplo tomado como filtro literal | 17 % | 83 % |
| B — parte o desglose omitido | 0 % | 28 % |
| C — oferta en vez de acción | 78 % | 89 % |
| D — límite de herramienta | 56 % | 56 % |
| F — controles | 58 % | 88 % |

- Por caso: 10 mejoran, 1 empeora, 11 iguales. Chequeo estructural 12/18 → 17/18. Fuga de JSON 0 % en los dos.
- Latencia (banco con Composio, más lento que producción): mediana 8,4 → 12,7 s, p90 16,3 → 21,9 s.
- Costo por turno: USD 0,0009 → 0,0220.
- B tiene techo bajo porque el P&G da trimestres, no meses. D es límite de herramienta, no de modelo.

## Límites

- No se midió el split `dev`.
- No es comparable con las cifras anteriores (48 % / 58 %).
- Ruido observado ±10 pp; la diferencia es 26 pp.
