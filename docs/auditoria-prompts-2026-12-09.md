# Auditoría de prompts — 2026-12-09

Alcance: `CLAUDE.md` raíz, los cinco `CLAUDE.md` anidados, `escociaos-po/CLAUDE.md` y los ocho
subagentes de `.claude/agents/`. Modelo de referencia: Claude Opus 5.5. Cada dato se verificó contra
el código de `origin/main` (`3d08c9a`) y contra producción en modo solo lectura, no contra otros docs.

## Conclusión

- **Lenguaje de presión: casi nada.** 3 palabras en mayúsculas de presión en el `CLAUDE.md` raíz, 1 en
  `inventory/CLAUDE.md`, 0 en el resto. No hay texto escrito para modelos viejos que haya que quitar.
- **El problema real son datos falsos y reglas que se contradicen.** Un modelo actual sigue una regla
  escrita al pie de la letra; si la regla está vieja o choca con otra, actúa mal con total seguridad.
- **El coste de contexto es alto.** El `CLAUDE.md` raíz pesa ~320 KB y el ledger de migraciones
  (líneas 198–551) es ~234 KB, el 73 %. Cada sesión lo carga entero. `hato/CLAUDE.md` pesa ~145 KB.

## Hallazgos y cambio aplicado (uno por hallazgo)

| # | Archivo | Dato falso o contradicción | Evidencia | Cambio |
|---|---|---|---|---|
| 1 | `CLAUDE.md` | Dos reglas de idioma: comentarios en español (Code Conventions) y en inglés (Language) | Comentarios reales en español (`calculosPyG.ts`) | Language dice español |
| 2 | `CLAUDE.md` | "Always redeploy" y el paso 4 del cierre de sesión ordenan desplegar; la regla del 2026-11-14 solo permite desplegar en sesión de mantenimiento o con orden explícita | `escociaos-po/CLAUDE.md` §6 | Despliegue solo bajo esa regla, con `--project-ref` |
| 3 | `CLAUDE.md` | Reporte semanal "usa DeepSeek `deepseek-v3.2`"; `OPENROUTER_API_KEY` "para DeepSeek y Gemini 2.5" | `generar-reporte-semanal.tsx:656` = `google/gemini-3.1-flash-lite-preview` | Modelo real |
| 4 | `CLAUDE.md` | Esco tiene "34 tools" y "33 nombres técnicos"; otra línea dice 56 | 56 `case` en `executeTool` | 56, sin número fijo en la traducción |
| 5 | `CLAUDE.md` | `ACCIONES_MODELO` listado como secreto vivo | Motor retirado (156); nadie lo lee | Marcado muerto |
| 6 | `CLAUDE.md` | "32+ tablas … y audit logging" | 120 tablas en `public`; `logs_auditoria` = 0 filas | Cifra real, sin bitácora |
| 7 | `CLAUDE.md` | Tests "~25" | 458 `*.test.ts` | ~460 |
| 8 | `CLAUDE.md` | Known Issues: "varios críticos (PDF, RLS)" | `BUG_REPORT.md`: solo 3b abierto | Remite al archivo |
| 9 | `CLAUDE.md` | "Todo `fin_*` es Gerencia-only" | `pg_policies`: Administrador en `fin_proveedores` (037) y `fin_transacciones_ganado` (059) | Excepciones nombradas |
| 10 | `CLAUDE.md` | "Three module contracts" y cierre de sesión solo nombra hato/finanzas | Hay 5 anidados | 5 |
| 11 | 3 agentes | `code-quality`, `usage-analytics`, `feature-strategy`: "Use on the Monday sweep" | Cadencia 2026-10-26: jueves / viernes | Descripción alineada |
| 12 | `bug-triage`, PO §6 | Solo nombran los anidados de hato y finanzas | 5 anidados | Lista completa |
| 13 | `bug-triage` | "seis issues abiertos" en `BUG_REPORT.md` | Solo 3b abierto | Remite al archivo |
| 14 | `data-integrity`, `security-compliance` | Revisar el trigger compra→gasto `crear_gasto_pendiente_de_compra` | No existe (079); `pg_proc` = 0 | Dice que no existe |
| 15 | `data-integrity`, `security-compliance` | "Determina si `logs_auditoria` está vacío por RLS" | Vacío por hecho (111); se re-filaría cada corrida | Hecho conocido + trazas reales (084/113) |
| 16 | `data-integrity` | Conciliar `hato_pesajes_leche` contra `hato_produccion_quincenal` | Pesaje es muestra semanal; nunca suma (nota v11) | Otras comprobaciones |
| 17 | `data-integrity`, `infra-perf` | Huecos de 90 días en `clima_lecturas`; umbral 48 h | La tabla guarda 24 h; alerta de silencio a 3 h (180) | Leer `clima_resumen_diario`; 3 h |
| 18 | `data-integrity`, `usage-analytics` | `verificaciones_inventario` como módulo vivo; "migraciones son la verdad" | Congelada (124); el catálogo vivo manda | `rondas_inventario*`; catálogo vivo |
| 19 | `usage-analytics`, `infra-perf`, otros | Listas de tablas vacías, conteos y "cinco usuarios" viejos | `hato_tratamientos` 34, `plagas` 32, `fin_negocios` 7…; 10 cuentas | Lista y cifras del 2026-12-09 |
| 20 | `escociaos-po/CLAUDE.md` | `SUPABASE_BETA_RUN_SQL_QUERY` "nunca, por ninguna razón" vs `po_sonda` lo usa; "Supabase_Escritura retirado" vs se usa para logs y el viernes; "170 sin aplicar"; "nunca se aplica directo" vs el apply del viernes; ids de rutinas | 170 aplicada 2026-09-27; rutinas movidas al proyecto 2026-12-08 | Reglas reconciliadas, §12 al día |

## Pendiente — decisión de Santiago

**Sacar el ledger de migraciones del `CLAUDE.md` raíz** a `docs/migraciones/ledger.md`, con un puntero
y las reglas generales (verificar contra el catálogo vivo, barrer ramas antes de numerar, no editar una
migración aplicada). Baja el archivo de ~320 KB a ~90 KB. No va en este PR: el PR #512 del hilo de Esco
edita el ledger, y moverlo ahora choca. Recomendación: un PR aparte después de mergear #512.

## Fuera de alcance, a propósito

- `src/utils/escoSql/prompt.ts` y todo lo de eval de Esco: lo trabaja otro hilo.
- El ledger 001–211 y la sección "Esco 2.0 update" del `CLAUDE.md` raíz.
- `hato/CLAUDE.md` (145 KB): solo se midió el tamaño; no se verificó dato por dato.
