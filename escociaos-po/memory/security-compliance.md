# Memoria — Security Compliance

Escrita solo por el orquestador (ver `README.md`). Inyectada completa en el
prompt del agente en cada corrida.

## Estados aceptados
- `puedeAccederModulo` falla ABIERTO por diseno (profile null o rol '' → true).
  Documentado en el CLAUDE.md raiz. No es un hallazgo.
- El control de modulos (`modulos_acceso`) es visibilidad de navegacion, NO un data
  boundary. Reportar solo si un dato Gerencia-only queda expuesto por otra via.
- Las 4 tablas con `rls_enabled_no_policy` (kv_store_1ccce916, telegram_conversations,
  telegram_mensajes, telegram_sessions) son deny-all por diseno. Lo que SI hay que
  revisar cada corrida: que ninguna tabla NUEVA aparezca en esa lista y que
  `telegram_usuarios` conserve su politica Gerencia-only. [corrida: 2026-08-03-lunes]
- Las 13 tablas `fin_*` estan correctamente cerradas a Gerencia. Excepciones
  verificadas: `fin_proveedores` (mig 037), `fin_transacciones_ganado` (mig 059).
  Sin tablas `fin_*` nuevas. [corrida: 2026-08-03-lunes]
- Los 3 endpoints hato (chequeo preview/commit/foto) SI validan autorizacion:
  `verificarAcceso()` en hato-chequeo-commit.ts:69-98. Patron de referencia del repo.
  [corrida: 2026-08-03-lunes]
- `.env`/`.env.local` en .gitignore y nunca commiteados. Ninguna service role key
  literal en src/ (las 10 coincidencias son `Deno.env.get(...)`). El unico token
  commiteado es el anon key esperado en `src/utils/supabase/info.tsx:4`.
  [corrida: 2026-08-03-lunes]
- **PR #97 + migraciones 073-076: CIERRE VERIFICADO en produccion. No re-investigar.**
  Bundle v197 lleva `verificarAccesoGerencia` invocada antes de toda mutacion en
  crear/editar/eliminar; index.ts:72-82 pasa el Context; `UsuariosConfig.tsx:54-58`
  manda el JWT de sesion. 073 verificado por catalogo: 0 grants de UPDATE sobre
  `usuarios` para anon/authenticated, politica eliminada, las 3 funciones SECURITY
  DEFINER muertas ya no existen, `search_path` fijado en las dos funciones de
  autorizacion. [corrida: 2026-08-03-lunes]
- **Vinculacion Telegram: el binding SI es correcto y no es hallazgo** —
  `bot.ts:190-215` exige `codigo_vinculacion` emitido por admin, con expiracion y
  `telegram_id IS NULL`; el middleware rechaza todo chat id no vinculado salvo
  `/start`. Lo abierto es la falta de validacion del `X-Telegram-Bot-Api-Secret-Token`
  en `handleWebhook` (bot.ts:957) — hallazgo aparte. No re-investigar el binding.
  [corrida: 2026-08-03-lunes]
- **`npm audit` — todas filtradas como ruido para esta app; no re-reportar sin un
  cambio de uso.** ws (via realtime-js) son fallos de servidor, el navegador usa
  WebSocket nativo. lodash (via recharts) son `_.template`/`_.unset`, rutas que
  recharts nunca llama. dompurify (via jspdf) solo aplica en `jspdf.html()` sobre
  markup no confiable. react-router-dom: los highs son de SSR/framework mode, la app
  es SPA sin SSR. jspdf: el LFI es la ruta Node de `addImage`. **`xlsx@0.18.5` es
  directo, high y SIN fix en npm (SheetJS salio de npm)**: el parseo solo aplica a
  archivos que suben Gerencia/Administrador autenticados — nota permanente, no
  hallazgo. [corrida: 2026-08-03-lunes]
- **Brecha LATENTE, no reportable hoy**: `contratistas` tiene las 4 politicas con
  expresion `true` para `authenticated`, asimetrico con `empleados`, que si esta
  scopeado por rol. Expone cedula y telefono de 7 contratistas. NO explotable hoy
  porque el padron es 5 Gerencia + 2 Administrador. **Se convierte en hallazgo el dia
  que exista una cuenta Verificador o Monitor — revisar el padron por rol cada
  corrida antes de descartarlo.** [corrida: 2026-08-03-lunes]
- Los 3 endpoints hato NUEVOS de la v200 (`/hato/produccion/quincena/foto`, `/hato/pesaje/foto`, `/hato/pesaje/commit`) SI validan con el mismo `verificarAcceso()` de referencia: hato-produccion-quincena-foto.ts:91/267, hato-pesaje-foto.ts:91/257, hato-pesaje-commit.ts:59/160. **6 de 6 endpoints hato gateados.** No re-investigar salvo ruta nueva. [corrida: 2026-08-10-lunes]
- Los 7 buckets de Storage son `public=false`. Los 2 nuevos (`hato-liquidaciones-fotos`, `hato-pesajes-fotos`, 2026-08-06) traen las 4 politicas del patron 072. `photos` y `monitoreo-fotos` sin politicas = deny-all para el navegador, y esta bien (`monitoreo-fotos` solo lo escribe el bot con service role). Unica anomalia: `reportes-semanales`, ya filada. [corrida: 2026-08-10-lunes]
- Brecha LATENTE de `contratistas` re-verificada, SIGUE latente: padron 5 Gerencia + 2 Administrador, sin Verificador ni Monitor. **El bucket `reportes-semanales` pertenece a la MISMA clase latente — revisar los dos juntos contra el padron cada corrida.** [corrida: 2026-08-10-lunes]
- `npm audit --omit=dev`: mismo conjunto de 8 (2 criticas, 5 altas, 1 moderada), filtradas como ruido. Re-chequeada la critica de jspdf que parecia nueva (AcroForm -> ejecucion de JS): `grep -rn AcroForm src/` no devuelve nada, la app no construye formularios PDF. No re-reportar sin cambio de uso. [corrida: 2026-08-10-lunes]
- Unico token commiteado ademas del anon key esperado: `src/components/Layout.tsx:515`, una URL firmada de Storage para `photos/ehlogo.png` con exp 2035. Es un bearer de lectura de UN png de logo en un bucket privado — **nota permanente, no hallazgo**. [corrida: 2026-08-10-lunes]

## Refutaciones
| Fingerprint | Afirmacion | Por que murio | Corrida |
|---|---|---|---|
| security/backups/392-filas-globalgap | Las tablas `backup_07*` sin RLS exponen 392 filas de observaciones GlobalGAP y son la unica evidencia de rollback de las 78 borradas | El MECANISMO sobrevivio (y bajo a P2), pero el impacto murio: `backup_075_beneficos_merge` (314 de 392 = 80%) tiene solo 2 columnas de UUID, cero contenido agronomico. Solo 78 filas son observaciones, y un join de tupla completa contra `monitoreos` vivo muestra que 63 de esas 78 tienen gemelo identico vivo. Payload unico real: **15 filas**. Ademas ningun codigo lee esas tablas, asi que filas forjadas serian inertes. Y los grants a anon son el ALTER DEFAULT PRIVILEGES estandar de Supabase heredado por las 91 tablas, NO algo que otorgaran 075/076: lo que faltó fue `ENABLE ROW LEVEL SECURITY`. | 2026-08-03-lunes |
| security-compliance/advisors/rls-policy-always-true-retirado | "Los advisors bajaron de 112 a 13, luego las politicas always-true se arreglaron" | FALSO. El linter de Supabase **dejo de emitir la categoria `rls_policy_always_true`** (57 filas en la baseline del 2026-08-03, 0 hoy) y las 7 politicas siguen vivas. La bajada se debe a 081/082/093 MAS la retirada de la categoria. **Nunca leer una bajada de advisors como prueba de cierre.** Unico detector que queda, correrlo TODAS las corridas: `SELECT tablename, policyname, cmd, roles::text, coalesce(qual,with_check) FROM pg_policies WHERE schemaname='public' AND (roles::text LIKE '%public%' OR roles::text LIKE '%anon%') AND coalesce(qual,with_check) !~* '(auth\.uid\|get_user_role\|es_usuario_gerencia\|auth\.role\|auth\.jwt)'` | 2026-08-10-lunes |

## Navegacion
- `get_advisors('security')` ~111k chars y `('performance')` ~614k revientan el
  limite. Resumir con python (Counter sobre (name, level)).
- **El arbol REALMENTE desplegado es `supabase/functions/make-server-1ccce916/`**
  (confirmado por `entrypoint_path`), NO `src/supabase/functions/server/`. Auditar
  SIEMPRE esa copia. `get_edge_function` descarga el bundle (999k chars en v197):
  guardar a archivo con python y leer por partes. Los numeros de linea del bundle
  coinciden 1:1 con el repo. **OJO: `src/supabase/functions/server/index.ts` NO
  existe** — el arbol espejo no tiene index.ts, las rutas solo estan registradas en
  el arbol desplegado. [corrida: 2026-08-03-lunes]
- `get_advisors('security')` YA NO revienta el limite: 13 lints, se lee entero. `get_advisors('performance')` (~614k) sigue reventando — no llamarlo; reproducir por SQL y declararlo. **Para grants de tabla usar `aclexplode(pg_class.relacl)`, NUNCA `information_schema.role_table_grants`**: como rol `postgres` esa vista devuelve VACIO para tablas con grants a anon/authenticated y hace parecer que no hay permisos. [corrida: 2026-08-10-lunes]
- Para politicas, leer `pg_policy` crudo y no solo `pg_policies`: `polroles = {0}` es el pseudo-rol PUBLIC (incluye `anon`), y `polpermissive` es lo unico que dice si existe una politica RESTRICTIVE que cierre el hueco. Una politica UPDATE con `with_check` NULL **cae de vuelta a USING**. [corrida: 2026-08-10-lunes]

## Baselines
| Metrica | Valor | Corrida |
|---|---|---|
| Advisors | security 112 (57 rls_policy_always_true, 31 function_search_path_mutable, 8+8 security_definer_executable, 4 rls_enabled_no_policy, **3 rls_disabled_in_public ERROR = los backup_07***, 1 leaked_password) | 2026-08-03-lunes |
| RLS y cuentas | **91 tablas en public, 88 con RLS** (las 3 sin RLS son los backup_07*) · **9 funciones SECURITY DEFINER** (eran 10: 073 borro 3, 074 agrego 2) · usuarios: 5 Gerencia + 2 Administrador, todos activos, **sin Verificador ni Monitor** · `fn_hato_commit_chequeo` conserva EXECUTE solo para service_role · logs_auditoria 0 filas · **edge function v197**, verify_jwt=false | 2026-08-03-lunes |
| Advisors security | **112 -> 13**. 7 rls_enabled_no_policy (4 conocidas + respaldos.backup_080/083/090, que son el fin deseado); 4 *_security_definer_executable (es_usuario_gerencia + get_user_role = ACEPTE PERMANENTE, y fn_cleanup_compra_dependencies, que SI valida a su llamante — cuerpo verificado, RAISE 42501); 1 auth_leaked_password_protection. Categorias `rls_policy_always_true` y `function_search_path_mutable` desaparecieron del linter (ver refutacion) | 2026-08-10-lunes |
| RLS y cuentas | **89 tablas en public, 89 con RLS (100%), 267 politicas**. Delta vs 08-03 (91/88): -3 backups movidos a `respaldos`, +1 `hato_correcciones` (mig 084). **10 funciones SECURITY DEFINER** (+fn_hato_registrar_correccion), las 10 con `search_path` fijado; solo 3 alcanzables por roles de navegador. usuarios: 5 Gerencia + 2 Administrador. logs_auditoria 0 filas. hato_correcciones 0 filas, 5 triggers activos. `usuarios` sigue sin grant de UPDATE (073 se sostiene). **Edge function v197 -> v200**, verify_jwt=false. Storage: 7 buckets privados; reportes-semanales 43, facturas 5, hato-liquidaciones-fotos 4, photos 2, monitoreo-fotos 1, chequeos-fotos 0, hato-pesajes-fotos 0 | 2026-08-10-lunes |


## Corrida 2026-08-24-lunes
- Baseline: 97 tablas en public, 97 con RLS (100%), 280 politicas, 11 funciones SECURITY DEFINER (todas con
  search_path fijado). Delta vs 08-10 (89/89/267/10): +8 tablas y +1 secdef. Advisors security 13 -> 21 lints,
  sin categoria nueva — la subida es crecimiento de respaldos, no degradacion.
- **EL DETECTOR DE POLITICAS always-true TENIA UN HUECO Y YA COSTO UN HALLAZGO TARDIO.** Filtraba por
  `roles LIKE '%public%' OR '%anon%'`, asi que NO VE las politicas que apuntan solo a `{authenticated}`.
  Corriendolo tal cual daba 1 fila y parecia que estaban cerradas. En realidad quedan 4 DELETE con qual=true
  sobre aplicaciones_productos/calculos/lotes y movimientos_diarios_productos, mas UPDATE+DELETE sobre
  contratistas. **Consulta correcta: pg_policies en public donde coalesce(qual,with_check) no mencione
  auth.uid/get_user_role/es_usuario_gerencia/auth.role/auth.jwt, SIN condicionar el rol.**
- Esas 4 tablas NO tienen politica de Gerencia/Administrador: tienen exactamente 3 politicas cada una
  (select/insert/delete, todas true). La always-true no es redundante — es el UNICO camino de borrado, y es
  lo que hace funcionar el borrar-y-reinsertar de CalculadoraAplicaciones.tsx:492/501/505. Acotar por
  PROPIETARIO romperia ese flujo; hay que acotar por ROL.
- has_table_privilege('anon', ...,'DELETE') es true en esas 4 (trampa del ALTER DEFAULT PRIVILEGES, mig 081),
  pero anon no figura en ninguna politica. Estan a UNA politica 'TO public' de ser borrables anonimamente.
- **VERIFICADO Y ESCALADO A P0**: los 2 ids de Telegram del repo publico son REALES. Metodo para volver a
  comprobarlo sin exponerlos: extraer los literales de 9-12 digitos, md5 local, cotejar contra
  md5(telegram_id::text) de telegram_usuarios. Uno es Gerencia (con modulo 'consultas' = toolset completo de
  Esco, incluido el P&G), el otro Administrador. El webhook no valida nada en NINGUNO de los dos arboles
  (diff -q identicos) y llama bot.handleUpdate directo en vez de webhookCallback(...,{secretToken}), que es
  el unico sitio donde Grammy validaria. POST anonimo -> 200.
- Vault tiene 2 secretos: acciones_tick_secret y hato_alertas_tick_secret. **clima_sync_secret NO EXISTE** —
  o sea el paso 1 de los 4 de la 105 tampoco se hizo, no solo la migracion.
- La 104 se sostiene: 0 politicas TO public con predicado true en verificaciones_*, anon sin privilegios.
- Las 8 tablas nuevas nacieron bien cerradas (RLS por rol, GRANT por columna, cero anon). El patron
  073/081/101 ya se aplica solo.
- El contrato 'el paquete v1 de acciones no lleva cifras fin_*' SE VERIFICO y se cumple (9 corridas, 0 match
  contra gasto|ingreso|utilidad|margen|pyg|flujo_caja|precio).
- Brecha LATENTE de contratistas re-verificada por 3a corrida. Padron 2026-08-24 = 5 Gerencia + 3 Administrador,
  sigue sin Verificador ni Monitor. **Revisar contratistas, el bucket reportes-semanales y las 4 DELETE de
  aplicaciones JUNTAS cada corrida — son la MISMA clase latente y se activan todas el mismo dia.**

## Corrida 2026-08-24-drenaje-continuacion
- **LA CONSULTA CORRECTA DEL BARRIDO always-true, para no volver a estrenar el hueco.**
  `cmd IN ('DELETE','ALL') AND permissive='PERMISSIVE' AND btrim(qual)='true'` sobre
  `pg_policies` de `public`, **SIN filtro de rol**. El detector historico filtraba
  `roles LIKE '%public%'` y por eso no veia las `TO authenticated`, que son la mayoria.
  Descontar siempre `reportes_semanales`: es `TO service_role` y no es de esta clase.
- **Estado a 2026-08-24: quedan 8** (eran 17). La 110 cerro 7 tablas de la cadena GlobalGAP
  y la 114 cerro `contratistas` y `lotes`. Las 8 restantes son de monitoreo y produccion:
  `apiarios`, `mon_colmenas`, `mon_conductividad`, `monitoreos`,
  `plagas_enfermedades_catalogo`, `produccion`, `rondas_monitoreo`, `sublotes`. **Ya filadas
  como hallazgo propio** — no re-filar, y no volver a contar 17.
- **LA RLS DE LA TABLA HIJA NO SE EVALUA DURANTE UNA CASCADA.** Las acciones de integridad
  referencial de PostgreSQL corren como el dueno de la hija y con `SECURITY_NOFORCE_RLS`.
  Consecuencia operativa: endurecer una hija **no cierra la puerta** si el padre sigue siendo
  borrable por cualquiera. Es lo que obligo a la 114 despues de la 110. **Cada vez que se
  acote el DELETE de una tabla, revisar quien la referencia con `ON DELETE CASCADE`.**
- **Acotar por PROPIETARIO habria roto produccion en la 110, y esto se repite.** Esas tablas
  no tienen ninguna politica de Gerencia/Administrador, asi que la always-true era el UNICO
  camino de borrado — es lo que hace funcionar el borrar-y-reinsertar de
  `CalculadoraAplicaciones.tsx:492/501/505` — y ninguna tiene `created_by`. **Antes de acotar
  una always-true, buscar quien la usa para borrar-y-reinsertar.** Para las 8 que quedan los
  sospechosos son la carga masiva de monitoreo y la captura de cosecha.
- **La 109 SI esta aplicada, por el panel de Storage.** No deja fila en el ledger. Comprobar
  en `pg_policies` sobre `storage.objects`; hoy `Authenticated users can delete reports`
  lleva `u.rol = 'Gerencia'`. No re-abrir como pendiente.

## Archivo
(vacio)

## Corrida 2026-08-24-drenaje-cierre

- **CORRECCION AL PADRON: hoy son 5 Gerencia + 3 Administrador (8 activas, CERO
  inactivas).** La memoria decia 5+2 desde el 2026-08-10. Sigue sin existir
  ninguna cuenta Verificador, asi que las dos brechas latentes gemelas
  (`contratistas` y el bucket `reportes-semanales`) **siguen latentes**. Volver a
  contar el padron cada corrida antes de descartarlas.
- **`Monitor` NO es una etiqueta de `public.rol_usuario`.** Contra `pg_enum` el
  enum tiene exactamente tres: `{Administrador, Verificador, Gerencia}`. El
  `CLAUDE.md` raiz nombra cuatro roles e incluye Monitor; sea lo que sea ese rol
  (el bot de Telegram), **no vive en este enum**. Un hallazgo que diga «el dia que
  exista una cuenta Monitor» esta mal redactado: el disparador real es
  **Verificador**, y es el unico que queda.
- **Politicas de Storage: 7 buckets, solo 5 con politicas.** `monitoreo-fotos`
  (1 objeto) y `photos` (2) **no tienen ninguna** — son deny-all para el
  navegador, que NO es lo mismo que «reservan el borrado». No los cuentes entre
  los que aplican el patron 072.
- **El webhook de Telegram fue una REGRESION, no una omision.** `git show e799142`
  (2026-03-18) elimina cuatro lineas que ya validaban
  `X-Telegram-Bot-Api-Secret-Token` contra `TELEGRAM_WEBHOOK_SECRET` y devolvian
  401. Y `supabase secrets list` muestra que ese secreto se creo el 2026-03-18 a
  las 21:18, **cuatro minutos despues** de `TELEGRAM_BOT_TOKEN` (21:14) — la firma
  de un alta que si registro el webhook con `secret_token`. **Consecuencia
  operativa: es plausible que Telegram lleve desde marzo mandando el encabezado
  correcto, y que baste con desplegar.** No es demostrable sin el bot token
  (`getWebhookInfo` no revela si hay `secret_token`).
- **`supabase secrets list` devuelve nombres, `updated_at` y digests sha256 — nunca
  valores.** No vuelvas a intentar leer un secreto por ahi. Y los digests SI
  sirven: son la unica forma de fechar cuando se creo o roto cada secreto, que es
  como se dato la regresion de arriba.

[corrida: 2026-08-24-drenaje-cierre]

## Drenaje del viernes (corrida 2026-08-28-viernes)
- **Hallazgo #47 CERRADO por la migracion 123, APLICADA a produccion el 2026-08-28** por el carril
  `ddl_aditivo` desatendido (PR #182 sin fusionar). `authenticated_select_contratistas` pasa de
  `qual = true` a `((SELECT get_user_role()) = ANY (ARRAY['Gerencia','Administrador']))`, y `anon`
  pierde el GRANT de SELECT. **Cero filas tocadas** (7 antes y despues).
  [corrida: 2026-08-28-viernes]
- **`contratistas.cedula` y `.telefono` estan en NULL en las 7 filas** (verificado en vivo por el
  autor y re-verificado por el revisor). El dano material de HOY era **cero**; la exposicion era
  estructural, no una fuga en curso. Confirma P2 latente. **No re-reportar como fuga activa.**
  [corrida: 2026-08-28-viernes]
- **Al acotar una tabla por RLS hay que barrer TAMBIEN los caminos de ESCRITURA, no solo los
  `select()`.** La revision adversarial encontro 13 lectores contra los 10 del autor: los 3 extra son
  `Contratistas.tsx:147/158/207` (update/insert/delete), porque **`UPDATE` y `DELETE` reusan la
  politica de SELECT cuando la sentencia referencia una columna**. [corrida: 2026-08-28-viernes]
- **`calcular_costo_jornal()` es un lector de `contratistas` DENTRO de la base y es SECURITY
  INVOKER** (`prosecdef=false`), trigger BEFORE INSERT/UPDATE sobre `registros_trabajo`. Si el SELECT
  no encuentra fila, `costo_jornal` queda **NULL**, no 0. **Barrer siempre `pg_get_functiondef` y
  `pg_rewrite` ademas del repo antes de acotar una tabla.** [corrida: 2026-08-28-viernes]
- **Una vista sin columnas PII NO es salida en este esquema, y el motivo es general**: los tres roles
  de la app (Gerencia/Administrador/Verificador) comparten el MISMO rol de Postgres `authenticated`,
  asi que un `GRANT SELECT (col)` por columna no los distingue, y la RLS es por fila. Solo queda
  politica por rol, o vista + cambio de codigo (que ya no es `ddl_aditivo`).
  [corrida: 2026-08-28-viernes]
- **`Verificador` no tiene NINGUN `RoleGuard allowedRoles` en todo el repo**; su superficie disenada
  son las `verificaciones_*`. Eso justifica dejarlo fuera de los predicados de labores/aplicaciones.
  [corrida: 2026-08-28-viernes]
- **CLASE DE HALLAZGO SIN FILAR (el viernes no fila) — politicas `INSERT`/`UPDATE` con predicado
  `true`.** El barrido historico de always-true solo cubrio `cmd IN ('DELETE','ALL')`, asi que INSERT
  y UPDATE **nunca se barrieron en todo el esquema**. Confirmado en `contratistas` (2 politicas) y en
  `registros_trabajo` (`WITH CHECK (true)`). **Consulta para el lunes: `cmd IN ('INSERT','UPDATE')`
  sobre `pg_policies` de `public`, sin filtro de rol.** [corrida: 2026-08-28-viernes]
- **La migracion 120 sigue FUSIONADA Y SIN APLICAR.** Verificado hoy contra `pg_policies`: las 8
  tablas conservan `DELETE USING (true)`. Fusionada el 2026-08-25 (PR #176), asi que **el umbral de
  7 dias de la constitucion vence el 2026-08-31**. Su PR dice "Awaiting your go" y en esta sesion no
  hubo turno humano, asi que no se aplico. [corrida: 2026-08-28-viernes]

---

## Corrida 2026-08-31-lunes

- **EL DISPARADOR SE ACTIVO. Existe una cuenta Verificador activa desde el 2026-08-28 22:32 UTC**
  (`uriel@escocia.com`, id `8aeb0207-...`, `modulos_acceso='{}'`), **pero `last_sign_in_at IS NULL`: nunca se ha
  autenticado.** Padron 2026-08-31: **6 Gerencia + 3 Administrador + 1 Verificador = 10 activas** (era 5+3 el 08-24).
  Las brechas gemelas que la memoria venia siguiendo como latentes **dejaron de descartarse por padron**. Volver a
  contar el padron cada corrida sigue valiendo, ahora para ver si aparece un SEGUNDO rol no privilegiado —
  **o una segunda cuenta no humana**. [corrida: 2026-08-31-lunes]
- **LA CLASE INSERT/UPDATE always-true EXISTE Y SON 20 TABLAS.** El 08-28 se anoto como «clase sin filar»; hoy se
  midio, se verifico adversarialmente y se filo como P1. Consulta canonica, guardarla al lado de la de DELETE:
  `pg_policies` en `public` con `permissive='PERMISSIVE' AND cmd IN ('INSERT','UPDATE') AND 'authenticated'=ANY(roles)
  AND btrim(coalesce(qual,'true'))='true' AND btrim(coalesce(with_check,'true'))='true'`.
  **Ojo con el `coalesce(...,'true')`**: una politica INSERT tiene `qual` NULL y una UPDATE puede tener `with_check`
  NULL; sin el coalesce se pierden. El verificador re-corrio con semantica POR COMANDO y obtuvo la misma lista de 20.
  **Las dos salidas de escape fallan las dos**: 0 politicas RESTRICTIVE, y `authenticated` tiene el GRANT de INSERT y
  UPDATE en las 20 (o sea que el cierre por GRANT de la 073 no esta puesto aqui). [corrida: 2026-08-31-lunes]
- **Los triggers de correccion son `AFTER UPDATE OR DELETE` — NO trazan INSERT.** Verificado con `pg_get_triggerdef`
  sobre los 6 `trg_globalgap_correccion` (113) y los 5 `trg_hato_correccion` (084). **Simetria que importa: en las 8
  tablas GlobalGAP el UPDATE esta cerrado y el INSERT abierto, y el trigger traza UPDATE pero no INSERT — el camino
  abierto es exactamente el no trazado.** Enunciado preciso, corregido por el verificador: UPDATE sin traza en 12
  tablas (no tienen trigger); INSERT sin traza por cualquier bitacora en las 20, con atribucion (no traza) solo en
  `monitoreos` y `registros_trabajo`. **`trg_hato_correccion` NO aplica a ninguna de las 20** — citarlo fue un error
  del hallador. [corrida: 2026-08-31-lunes]
- **CUENTA NO HUMANA CON MAXIMO PRIVILEGIO: `bot@escocia.com` («Grok Bot»), rol Gerencia, los 4 modulos**, creada
  2026-08-30 23:47Z y con sesion iniciada un minuto despues. Creada a mano desde Configuracion -> Usuarios (el 500 de
  `/usuarios/crear` de esa misma marca de tiempo es el doble clic). Filada como P2 `decision`. **Cumple la condicion
  de reapertura que dejamos escrita al cerrar el #44** («si el padron crece mas alla de la gente conocida») — pero
  **NO se refila el #44**, que sigue cerrado por indisponibilidad de plan. [corrida: 2026-08-31-lunes]
- **El modulo ronda de inventario (125-132) paso su barrido de seguridad SIN UN SOLO HALLAZGO.** 8 tablas con RLS,
  `anon` sin ningun privilegio en las 8 (**la trampa de la 081 no se disparo — segunda corrida consecutiva que el
  patron 073/081/101 se aplica solo**), 12 RPC todos `SECURITY INVOKER` con `search_path` fijado,
  `fn_ronda_emitir_reporte` restringido a `service_role`. **`fn_ronda_validar_actor` NO es puenteable y no hay que
  reinvestigarlo**: exige exactamente uno de usuario/telegram, y con `auth.uid()` presente rechaza el actor de
  Telegram y exige `p_usuario = (SELECT auth.uid())`. [corrida: 2026-08-31-lunes]
- **Migracion 120 APLICADA el 2026-08-28** (ledger `20260828142056`). El barrido always-true de DELETE/ALL devuelve
  hoy **1 sola fila**, `reportes_semanales TO service_role`, que se descuenta siempre. Las 17 historicas estan
  cerradas por 110/114/120/123. **El CLAUDE.md raiz dice lo contrario y esta mal — filado aparte.**
  [corrida: 2026-08-31-lunes]
- **La 109 cerro el DELETE del bucket `reportes-semanales` pero NO el SELECT ni el UPDATE**, que siguen con predicado
  pelado `bucket_id='reportes-semanales'` TO authenticated (49 objetos). **Para un archivo, sobrescribir equivale a
  destruir**, y `reporteSemanalService.ts` sube con `upsert`, que es justo ese camino. **Regla que se gana el sitio:
  al endurecer un bucket de archivo, cerrar UPDATE junto con DELETE — cerrar solo DELETE es media puerta.**
  **NO se filo esta corrida por el cupo de 12**; conserva su limite duro ya ledgereado: `ALTER POLICY` sobre
  `storage.objects` exige ser DUENO y `apply_migration` corre como `postgres`, que no lo es — **la unica via es el
  panel de Supabase -> Storage -> Policies, a mano, y no deja fila en el ledger.** [corrida: 2026-08-31-lunes]
- Baseline 2026-08-31: **advisors security 25 lints** (era 21), sin categoria nueva — la subida es crecimiento de
  `respaldos`. Los 5 gates fail-closed presentes en el arbol desplegado (`INVENTARIO_TICK_SECRET` incluido, 503 sin
  secreto, `ronda-inventario-tick.ts:91-125`). Storage: 5 de 7 buckets con politicas, todos `public=false`.
  Secretos: `.env`/`.env.local` en `.gitignore`, sin historial; cero service-role keys.
- **Los 2 `telegram_id` que quedan en el repo publico viven en `src/sql/migrations/091_...sql`, que la guarda
  `telegramWebhookSecretoGuard.test.ts` EXENTA a proposito.** Fuera de migraciones: cero. **No re-filar como fuga
  nueva.** [corrida: 2026-08-31-lunes]
- **Comentario rancio, NO es hallazgo:** `generar-reporte-semanal-endpoint.ts:25-27` (en los DOS arboles) afirma «no
  hay ninguna cuenta Verificador ni Monitor activa». Falso desde el 08-28. El gate NO depende de esa premisa (es
  lista explicita de roles), asi que no hay agujero. **Leccion general: un comentario que justifica una decision de
  seguridad citando el padron CADUCA cuando el padron cambia. Al barrer, `grep -rn 'no hay ninguna cuenta'` y
  similares — son premisas fechadas.** [corrida: 2026-08-31-lunes]

### Estado ACEPTADO — la cuenta `bot@escocia.com` («Grok Bot»), decision de Santiago 2026-08-31
**NO volver a filar esta cuenta como hallazgo.** Es un bot que Santiago diseno para correr la app en una maquina
virtual y hacer verificaciones visuales desde el celular: reporta fallos y a veces hace modificaciones. **Simula un
usuario, y por eso tiene usuario propio a proposito** — es lo que hace que sus acciones queden atribuidas.

- **El rol Gerencia esta JUSTIFICADO, no es un exceso.** La recomendacion del hallazgo (bajarlo a Administrador sin
  finanzas) **se retiro**: verifica la aplicacion ENTERA, y las 13 tablas `fin_*` cuelgan de `es_usuario_gerencia()`,
  asi que con Administrador las pantallas de Finanzas le saldrian en ceros y **reportaria fallos falsos**.
  *Leccion de metodo: no recomendar bajar un privilegio sin conocer el proposito de la cuenta. La opcion (a) estaba
  bien planteada como condicional y la condicion resulto no cumplirse.*
- **La eleccion de usuario propio compra trazabilidad real** y conviene tenerlo presente al evaluar otros bots: una
  sesion de navegador tiene `auth.uid()`, asi que dispara los triggers de atribucion y queda trazada por
  `globalgap_correcciones`/`hato_correcciones`. El bot de Telegram, con service role, no.
- **Huecos de traza OFRECIDOS Y DECLINADOS** («deja asi»): los triggers de correccion no trazan INSERT;
  `aplicaciones*`/`movimientos_diarios*` no tienen capturador; `logs_auditoria` sigue vacia. O sea que una
  modificacion del bot a `lotes`, `sublotes` o `produccion` **no deja ni atribucion ni traza**. Aceptado.
- Estado al cerrar: **0 escrituras**, una sola sesion (2026-08-30 23:48Z).
- **REABRIR SI**: aparece una SEGUNDA cuenta no humana, el bot empieza a escribir en `fin_*`, o el proyecto sube a
  plan Pro (entonces la proteccion de contrasenas filtradas del #44 se vuelve activable).
[corrida: 2026-08-31-lunes]

## Corrida 2026-09-07-lunes
- **Baseline**: 110 tablas en `public`, 110 con RLS (100%), **311 politicas**, 13 funciones SECURITY DEFINER (todas con `search_path` fijado). Padron SIN CAMBIOS: 6 Gerencia + 3 Administrador + 1 Verificador = 10 activas, 0 inactivas. `uriel@escocia.com` sigue con `last_sign_in_at IS NULL`. **No aparecio una segunda cuenta no humana: la condicion de reapertura del #59 NO se cumple.**
- **LA 133 ESTA APLICADA Y LA CLASE INSERT/UPDATE always-true ESTA EN CERO** (eran 33 sobre 20 tablas). La de DELETE/ALL devuelve 1, `reportes_semanales TO service_role`, que siempre se descuenta. **No re-filar la clase.**
- **HALLAZGO P1 NUEVO — las DOS primitivas de autorizacion no miran lo mismo.** `es_usuario_gerencia()` lleva `AND usuarios.activo = true`; **`get_user_role()` NO**. Medido y re-derivado por un verificador con otra forma de consulta: **125 politicas llaman a `get_user_role()`, y el desglose por `cmd` da ALL 37 / DELETE 21 / INSERT 33 / UPDATE 23 / SELECT 11 = 114 de ESCRITURA sobre 46 tablas**. 51 llaman a `es_usuario_gerencia()`. **0 politicas RESTRICTIVE en toda la base.** Ni `AuthContext` ni `ProtectedRoute` miran `activo`; `usuarios.tsx` nunca manda `ban_duration`.
- **EL HECHO MAS FUERTE, que el hallador no vio**: `usuarios` tambien esta gateada por `get_user_role()`, asi que **una Gerencia desactivada puede reactivarse ella misma**.
- **REGLA GENERAL que se gana el sitio**: cuando un esquema tiene DOS primitivas de autorizacion, comprobar que las dos miren las MISMAS columnas. La que se olvido de una es la que se usa en el 40% de las politicas.
- **La 109 cerro DELETE y dejo UPDATE e INSERT abiertos** en `reportes-semanales` (51 objetos, **32 ya sobrescritos** legitimamente por el `upsert` de `reporteSemanalService.ts`, lo que hace indistinguible una sobrescritura no autorizada). Filado esta corrida. Conserva su limite duro: `ALTER POLICY` sobre `storage.objects` exige ser DUENO, solo por el panel, y no deja fila en el ledger.
- **El patron 073/081/101 se sigue aplicando solo (3a corrida)**: las 3 tablas de la 134 nacieron cerradas. **Falso positivo a evitar**: `pest_seasonal_profile`, `pest_umbral_economico` y `tareas_lotes` SI tienen GRANT de DML para `anon`, pero son de las migraciones 047/048, anteriores a la 081. **Comprobar la migracion de origen antes de llamar «regresion» a un grant de `anon`.**
- **`informes-visita-proponer` (v2, `verify_jwt=false`) SI se gatea sola** (Bearer + Administrador/Gerencia). **No es un ESCO-1 repetido, no re-investigar.**
- **`npm audit --omit=dev`: 9 (2 criticas, 5 altas, 2 moderadas).** La nueva es `fflate`, transitiva, entra por el `.docx` de informes de visita; peor caso una pestana colgada. **Filtrada como ruido; no re-reportar sin cambio de uso.**

## Corrida 2026-09-14-lunes

- **EL PADRÓN CAMBIÓ EN LA DIRECCIÓN CONTRARIA A LA ESPERADA: ya NO existe ninguna cuenta
  Verificador.** `uriel@escocia.com` es hoy **Administrador**. Padrón: 6 Gerencia +
  4 Administrador = 10 activas, 0 inactivas (era 6+3+1 el 09-07). **Filado P1, verificado
  CONFIRMADO.** Regla de método: **contar el padrón POR ROL cada corrida y compararlo
  contra el de la anterior, no solo contra cero** — un rol puede DESAPARECER por promoción,
  y eso reabre por arriba lo que la 133 cerró por abajo.
- **`auth.users.raw_user_meta_data` conserva el rol de aprovisionamiento.** Para
  `uriel@escocia.com` dice `Verificador` y su `updated_at` es idéntico al `created_at`, o
  sea que nunca se tocó. **Es la forma de probar desde la BASE que un rol cambió**, sin
  depender de la memoria de la operación. Las dos fuentes pueden contradecirse y hoy lo hacen.
- **Las 4 políticas de `fin_transacciones_ganado` (`_select/_insert/_update/_delete_admin`)
  leen `usuarios.rol` DIRECTO**, no `get_user_role()`, así que **la 137 NO las acota por
  `activo`**. Excepción real al «la 137 cerró la clase de cuenta desactivada».
- **`empleados` es la asimetría que prueba que el rol importa**: `Verificador read active
  empleados` está acotada a `estado='Activo'`; `Administrador read access on empleados` no
  tiene acotación. Solo **9 de 21** empleados están Activo, así que el ascenso expone 12
  filas más con cédula y salario.
- **Un rol de app NO es capacidad de UI, y acá van en direcciones opuestas.** Un
  Administrador con `modulos_acceso='{}'` igual ve **Tablero General y Configuración**
  (`Layout.tsx:281-282` solo llama a `puedeAccederModulo` cuando la entrada tiene clave de
  módulo), y el fail-open de `rol === ''` en `AuthContext.tsx:146-182` **persiste si el
  fetch FALLA**, no solo durante los 2 s documentados.
- **La clase de escritura always-true sigue en CERO (2ª corrida seguida).** El barrido sin
  filtro de rol da 69 filas y **todas son SELECT** salvo `reportes_semanales ALL TO
  service_role`, que siempre se descuenta. **No re-filar INSERT/UPDATE/DELETE.**
- **`reportes-semanales` ya NO es la brecha gemela completa**: su UPDATE e INSERT quedaron
  acotados por rol el 09-07. **Solo queda su SELECT**, misma forma que
  `Informes visita: leer`. **Los dos son ahora la misma clase latente — revisarlos juntos**,
  y **desde el panel de Storage**, porque `ALTER POLICY` sobre `storage.objects` exige ser
  dueño (lección de la 109).
- **Los dos árboles de edge function están SINCRONIZADOS.** `diff -rq` marca 23 ficheros
  distintos, pero el diff real de cada uno es **una sola línea**: el comentario
  `// ARCHIVO: <ruta>` de la cabecera. **No leer `diff -rq` como desincronización sin mirar
  el cuerpo del diff.**
- Barrido de secretos limpio. `npm audit --omit=dev`: 9 (2 críticas, 5 altas), **conjunto
  idéntico al del 09-07** — ruido, no re-reportar sin cambio de uso.
- Advisors security: 4 categorías, **ninguna nueva**. `rls_enabled_no_policy` subió a 29 por
  crecimiento de `respaldos`.

## Corrida 2026-09-21-lunes

### Estados aceptados (nuevos)
- **Las tres tablas nuevas nacieron CERRADAS** (`novedades_uso` mig 155, `hato_capturas_foto` mig 146, `informes_visita`/`_fotos`/`_snippets` mig 134-136): `anon` con cero privilegios en las cinco, escrituras acotadas por rol, `hato_capturas_foto` con `authenticated` en **SELECT solamente**. Es la **5ª corrida seguida** en que el patrón 073/081/101 se aplica solo. No re-barrer salvo tabla nueva.
- **`hato_alertas_envios` es una 5ª tabla `rls_enabled_no_policy` y es correcta** — deny-all por diseño (mig 096). La lista aceptada pasa de 4 tablas a **5**.
- **`fn_novedades_autores` (mig 155) valida a su propio llamante**: `RAISE 42501` si `get_user_role()` es NULL, tope de 100 ids, devuelve sólo `id`+nombre. Aparece en el advisor `authenticated_security_definer_function_executable` y **es aceptable**; no re-investigar.
- **Falso positivo permanente del barrido de secretos**: `escociaos-po/CLAUDE.md:467` contiene el literal `github_pat_` como **marcador de redacción** dentro de la propia regla. No es una fuga.
- **`uriel@escocia.com` sigue Administrador con `last_sign_in_at` NULL a los 24 días.** Padrón sin cambios: 6 Gerencia + 4 Administrador = 10 activas, 0 inactivas, sin Verificador ni Monitor.

### Refutaciones / correcciones
- **El hallazgo del hueco de `activo` se filó P2, NO P1** (ESCO-119). El verificador confirmó la estructura y **corrigió los conteos**: son **45 políticas en `public` sobre 31 tablas + 23 en `storage.objects`** = 68, no «50/26 + 18». El total coincidía por casualidad.
- **La exposición es una VENTANA, no una puerta.** `usuarios.tsx:188-192` — el único camino de desactivación de la app — **también banea la cuenta de auth** (`banDuration = '876000h'`), y `authenticated` no tiene UPDATE sobre `usuarios`. Un baneado no puede iniciar sesión ni refrescar; su token vivo dura hasta `exp` (TTL 1 h). **El agujero indefinido sólo aparece si alguien desactiva por SQL directo, sin baneo** — y ése es el caso que justifica el arreglo.
- **Refutación intentada y fallida, vale guardarla**: ¿la RLS de `usuarios` ya esconde las filas inactivas? **No.** Su policy SELECT es `id = (SELECT auth.uid()) OR (SELECT get_user_role()) = 'Gerencia'`, y la rama `id = auth.uid()` **no filtra `activo`**, así que una cuenta desactivada sigue viendo su propia fila y el `EXISTS` la encuentra. La RLS aplica **a favor** del desactivado.

### Navegación (nueva)
- **La consulta que mide el hueco de `activo` va sobre `pg_policy`, NO `pg_policies`** — esta última filtrada a `schemaname='public'` **no ve las 23 de `storage.objects`**, y ése es el error que dejó la nota del 09-14 en 4 políticas cuando eran 68.
- **Regla general que se gana el sitio**: cuando una migración arregla una primitiva de autorización (la 137 sobre `get_user_role()`), hay que barrer las políticas que **NO la llaman** y hacen el mismo trabajo a mano. El arreglo de la primitiva no las alcanza, y son las que menos se miran porque no aparecen en ningún listado de llamantes.
- **Escocia OS tiene DOS sistemas de autorización y sólo uno se ve desde el padrón** (ESCO-117): `usuarios.rol`+`modulos_acceso` gobierna el navegador y lo evalúa la RLS; **`telegram_usuarios.modulos_permitidos` gobierna el bot y no tiene FK, CHECK ni trigger que lo ate al primero**. El bot escribe con `SUPABASE_SERVICE_ROLE_KEY`, o sea `rolbypassrls`: **la RLS nunca se evalúa en el camino de Telegram**. Consecuencia de método: **contar el padrón por `usuarios.rol` NO basta para cerrar una brecha latente.**
- **Mapa de módulos de Telegram a tablas** (`telegram/bot.ts:414-500`): `gastos`→`/gasto`, que escribe `fin_gastos` (estado `Pendiente`, contenido) **Y `fin_transacciones_ganado` (sin estado, entra directo al Flujo de Caja y al COGS path-dependent)**. **Un mismo módulo puede abrir dos caminos de riesgo muy distinto.**
- **ESCO-96 cubre UNA cosa**: el ascenso de `uriel@escocia.com` a Administrador. **NO cubre `modulos_permitidos`.** No confundir los dos objetos.
- `src/components/Layout.tsx` tiene ahora **DOS** URLs firmadas de Storage (líneas **471 y 539**), no una.

### Baselines 2026-09-21
**112 tablas en `public`, 112 con RLS (100%), 314 políticas**, **14 funciones SECURITY DEFINER** todas con `search_path` fijado. Advisors security **45 lints, 4 categorías, ninguna nueva**.
**Clase always-true — escritura (INSERT/UPDATE/DELETE/ALL): CERO, 3ª corrida seguida** (sólo `reportes_semanales ALL TO service_role`). **Lectura: 67 políticas SELECT `qual=true` TO authenticated sobre 44 tablas**, con `productos` duplicada — filado P3 (ESCO-... SELECT half). Ningún `fin_*`, ni `empleados`/`contratistas`/`usuarios`/`novedades_uso` está en las 67.
**Ninguna política alcanza `anon` con predicado satisfacible**: 100 apuntan a PUBLIC y todas resuelven por `get_user_role()`/`es_usuario_gerencia()`/`auth.uid()`, NULL para `anon`. La trampa de GRANT de la 081 sigue armada en ~55 tablas legacy pero inalcanzable.
`npm audit --omit=dev`: 9 vulnerabilidades (2 críticas, 5 altas, 2 moderadas), **conjunto byte-idéntico al 09-07 y al 09-14**. Ruido aceptado.

## Corrida 2026-09-28-lunes
- Baseline: 113 tablas public / 113 con RLS / 314 politicas / 14 SECURITY DEFINER (0 sin search_path). Delta vs 09-21: +1 tabla (clima_candado_backfill, mig 169). Advisors security 55 lints, 4 categorias, ninguna nueva.
- Estados aceptados nuevos: clima_candado_backfill = tabla public rls_enabled_no_policy, deny-all correcto (ACL solo postgres+service_role). po_sonda (170) y fn_clima_candado_tomar/soltar (169): INVOKER, search_path fijado, EXECUTE solo postgres+service_role. No re-barrer salvo cambio.
- po_sonda: la denylist es un filtro TEXTUAL sobre SQL que corre por EXECUTE dinamico -> no es frontera de seguridad. La frontera real es el ACL + la forma exacta del hook + callers de confianza. Nota, no hallazgo. No desarrollar tecnicas de evasion para "probarlo" (un clasificador corto esa linea y fue correcto). Sugerencia pendiente: statement_timeout en la proxima revision.
- Always-true escritura: 0 (4a corrida seguida). Padron 6G+4A, sin cambio; auth.users 10, ultimo alta 2026-08-30.
- ESCO-117 verificado cerrado: 0 telegram_usuarios con 'gastos', /gasto fuera de los dos arboles.
- /clima/actualizar (nuevo) gateado con verificarAccesoClima antes del candado.
- npm audit identico (9) por 4a corrida. Secretos: 45 commits, 0 coincidencias.

## Corrida 2026-10-05-lunes

- sin_hallazgos. Baseline: 113 tablas / 113 con RLS / 315 políticas (+1 = `hato_capturas_foto_delete_gerencia`, migración 171, correcta) / 14 SECURITY DEFINER (0 sin search_path). Advisors security 55, 4 categorías, ninguna nueva. [corrida: 2026-10-05-lunes]
- Always-true de escritura: 0 por 5.ª corrida seguida. Padrón 6 Gerencia + 4 Administrador, sin cambio; auth.users 10, última cuenta 2026-08-30. npm audit runtime: los mismos 9 por 5.ª corrida (ruido aceptado). [corrida: 2026-10-05-lunes]
- Estado aceptado: `hato_capturas_foto` admite DELETE de Gerencia (decisión #297). «Descartar» borra la foto y la fila de captura sin traza; sólo el DELETE de `hato_pesajes_leche` queda en hato_correcciones (084). No filar. [corrida: 2026-10-05-lunes]
- PR #299 revisado, limpio. Regla de destinatarios `rol_bot='gerencia'` = hoy las cuentas Gerencia de la app; re-verificar esa equivalencia después de aplicar 172 (rol_bot no está atado a usuarios.rol). [corrida: 2026-10-05-lunes]
- Nota no hallazgo: `hato_ev_undo` no verifica creador ni módulo; cualquier usuario vinculado con el botón puede deshacer un evento `fuente='telegram'`. Telegram valida callback_data contra el botón real. [corrida: 2026-10-05-lunes]
- Storage: 8 buckets (no 7; `informes-visita` es el 8.º), 28 políticas en storage.objects. [corrida: 2026-10-05-lunes]

## Corrida 2026-10-12-lunes
- Baseline: 113 tablas / 113 con RLS / 315 políticas / 16 SECURITY DEFINER (+2 = fn_alertas_horario_listar/_cambiar, mig 175), 0 sin search_path. Advisors security: 4 categorías, ninguna nueva; rls_enabled_no_policy 55 (+3 respaldos 176/178). [corrida: 2026-10-12-lunes]
- Estado aceptado: fn_alertas_horario_listar/_cambiar (175) SECURITY DEFINER con gate es_usuario_gerencia() → 42501, whitelist de 2 jobs, hora por regex, schedule con enteros; EXECUTE authenticated+service_role, anon revocado. Aparecen en authenticated_security_definer_function_executable y son ACEPTABLES. fn_hato_confirmar_paso_tratamiento (177): INVOKER, EXECUTE solo service_role. [corrida: 2026-10-12-lunes]
- Always-true de escritura: 0 por 6.ª corrida. Padrón 6G+4A sin cambio; auth.users 10, última alta 2026-08-30. npm audit runtime: los mismos 9 por 6.ª corrida. rol_bot='gerencia' = Gerencia de la app (Martha, Santiago). [corrida: 2026-10-12-lunes]
- #311 Esco: las 22 herramientas nuevas tocan fin_*/hato_* pero NO usuarios/empleados/contratistas/telegram_usuarios. Audiencia = Gerencia (web: authenticateUser chat.tsx:248; Telegram: módulo consultas, hoy solo Martha y Santiago). Gap latente = ESCO-117; no re-filar. [corrida: 2026-10-12-lunes]
- Filado ESCO-153 (P3 codigo): handleChatMessage (chat.tsx:4058-4150) usa body.conversation_id con service role sin verificar dueño; la RLS sí lo exige. Telegram no afectado. [corrida: 2026-10-12-lunes]
- Nota: authenticateUser del chat no mira usuarios.activo (misma ventana que ESCO-119, mitigada por el baneo de auth). No hallazgo. [corrida: 2026-10-12-lunes]

## Corrida 2026-10-19-lunes
- sin_hallazgos. Baseline: 114 tablas public / 114 con RLS / 315 politicas / 16 SECURITY DEFINER (0 sin search_path). Delta vs 10-12: +1 tabla (clima_avisos, mig 180). Advisors security: 4 categorias, ninguna nueva; rls_enabled_no_policy 56. [corrida: 2026-10-19-lunes]
- Estado aceptado: clima_avisos = tabla public rls_enabled_no_policy, deny-all correcto (anon sin SELECT/INSERT). No re-barrer. [corrida: 2026-10-19-lunes]
- Always-true de escritura: 0 por 7.a corrida. Padron 6G+4A sin cambio; auth.users 10, ultima alta 2026-08-30. npm audit runtime: los mismos 9 por 7.a corrida. [corrida: 2026-10-19-lunes]
- ESCO-153 verificado en vivo (v275) y CERRADO (Arreglado): metodo reutilizable = get_edge_function del slug, guardar a fichero, parsear con python y comparar cada files[].content contra supabase/functions/make-server-1ccce916/ del worktree. Probe de CONTENIDO, nunca de escritura. 78 ficheros desplegados, 0 diferencias. [corrida: 2026-10-19-lunes]
- PR #335 (Hato Produccion v2/Cargas) no trae migracion ni edge: ruta cargas bajo ModuleGuard hato_lechero; ventas tras RoleGuard Gerencia; signed URL de hato-liquidaciones-fotos acotada por la politica Admin+Gerencia del bucket. No re-barrer salvo cambio. [corrida: 2026-10-19-lunes]
- Los 3 JWT del arbol: info.tsx (role anon) y Layout.tsx:473/:541 (URL firmada de photos/ehlogo.png). Estado conocido. [corrida: 2026-10-19-lunes]
- Trampa SQL: en pg_policy, polcmd es tipo "char"; concatenarlo con || da 42725. Castear polcmd::text. [corrida: 2026-10-19-lunes]
- sin_hallazgos. Base 114/114 RLS, 315 políticas, 16 SECURITY DEFINER (0 sin search_path), 0 always-true de escritura (8ª corrida). Advisors: 4 categorías, rls_enabled_no_policy 57 (+respaldos.backup_182, estado correcto). [corrida: 2026-10-26-lunes]
- Estado aceptado: set_cosecha_aguacate (184) es DEFINER con search_path pineado y EXECUTE sólo postgres+service_role; sin entrada del llamante. No re-barrer salvo cambio del md5 85810b6d…. fn_cosecha_aguacate() (OBSOLETA) conserva EXECUTE anon: INVOKER, aritmética de fechas pura, inofensiva. [corrida: 2026-10-26-lunes]
- npm audit: mismos 9 paquetes; dompurify subió de moderate a high upstream sin cambio de dependencias (2 critical, 6 high, 1 moderate). Ruido: la app no llama DOMPurify ni jspdf.html(). Comparar el conjunto de paquetes, no el reparto de severidad. [corrida: 2026-10-26-lunes]
- Método: el TRUNCATE de anon en tablas legadas es inalcanzable (PostgREST no emite TRUNCATE; ninguna función anon ejecuta SQL dinámico). Revisar sólo si aparece una así. [corrida: 2026-10-26-lunes]

## Corrida 2026-11-02-lunes
- sin_hallazgos. Baseline: 117 tablas public / 117 con RLS / 319 políticas / 16 SECURITY DEFINER (0 sin search_path). Delta vs 10-26: +3 tablas (inventario_operaciones 185, hato_alertas_respuesta_trazas 186, fin_gastos_lotes 187). Advisors security: 4 categorías, ninguna nueva; rls_enabled_no_policy 57. Storage 8 buckets / 0 públicos / 28 políticas. [corrida: 2026-11-02-lunes]
- Estado aceptado: las 3 tablas de 185–187 nacieron cerradas (anon sin privilegios). fin_gastos_lotes es la 14.ª tabla fin_*: Gerencia-only por `get_user_role()='Gerencia'` + dueño. RPC fn_inventario_guardar y fn_fin_gastos_guardar_lote: INVOKER, search_path pineado, EXECUTE sólo authenticated/service_role, validan al llamante; la 187 rechaza p_usuario_id distinto de auth.uid(). No re-barrer salvo cambio. [corrida: 2026-11-02-lunes]
- Nota permanente: validar_orden_fechas_aplicacion() (188) es la única función de trigger con EXECUTE para anon y search_path sin pg_temp. Higiene 082, no hallazgo (no invocable directo, INVOKER, sin CREATE en public). [corrida: 2026-11-02-lunes]
- Estado aceptado: recibo de cohortes de Esco en kv_store (#386–#390) usa clave `esco:application-date-cohort:v1:<userId autenticado>` y coteja usuario/conversación/canal; callback hato_alerta (#355) detrás del middleware de vinculación. [corrida: 2026-11-02-lunes]
- Always-true de escritura: 0 por 9.ª corrida. Padrón 6G+4A sin cambio; auth.users 10. npm audit: los mismos 9 paquetes (2C/6H/1M). [corrida: 2026-11-02-lunes]
- Navegación: el worktree es clon superficial (historia desde 2026-10-26); `git rev-list --before` devuelve vacío. query_logs: para edge_logs el filtro 'make-server' por path no devuelve filas; descubrir claves antes. [corrida: 2026-11-02-lunes]

## Corrida 2026-11-09-lunes
- Baseline: 118 tablas public / 118 con RLS / 323 políticas / 16 SECURITY DEFINER (0 sin search_path). Advisors security: 4 categorías, ninguna nueva; rls_enabled_no_policy 59 (+respaldos.backup_191_*). Padrón 6G+4A sin cambio; auth.users 10. Always-true escritura: 0 por 10.a corrida. npm audit: mismos 9 paquetes. [corrida: 2026-11-09-lunes]
- Estado aceptado: esco_sql_lectura (192) bloquea anon y no-Gerencia (42501); la transacción de solo lectura no se revierte desde dentro (25001); pg_net bloqueado por solo lectura (INSERT a cola unlogged, razonado por prosrc). Las 10 v_esco_* son security_invoker. esco-consultas gatea Gerencia activa en servidor; /esco-sql y el FAB gatean en cliente. No re-barrer salvo cambio del md5 fac6afb9…. [corrida: 2026-11-09-lunes]
- Filado ESCO-175 (P3, FDS/datos): set_config('request.jwt.claims',…) dentro de esco_sql_lectura cambia auth.uid() → Gerencia lee chats/memorias ajenas (306 conversaciones / 5 usuarios). REGLA GENERAL: toda RPC que ejecuta SQL arbitrario con el JWT del llamante hereda la identidad de un GUC escribible por el usuario; el gate de rol al inicio no basta. [corrida: 2026-11-09-lunes]
- Navegación: po_sonda rechaza http_get/http_post; razonar pg_net por prosrc. REVOKE … FROM PUBLIC, anon + GRANT SELECT no quita los grants por defecto de authenticated (arwdDxtm): verificar relacl de toda vista nueva. No castear prolang a regclass. [corrida: 2026-11-09-lunes]

## Corrida 2026-11-16-lunes
- ESCO-175 closed Obsoleto: `esco_sql_lectura(text)` ACL postgres only (anon/authenticated/service_role false), 0 app callers, md5 fac6afb9 unchanged. [corrida: 2026-11-16-lunes]
- Accepted state: `esco_sql_consultar_v1` INVOKER, EXECUTE authenticated only, Gerencia gate, read-only, IR compiler with closed whitelist (security_invoker views from catalogo(), quote_ident, closed operator/function lists, no set_config). `esco_sql_consultar_actor_v1` sets claims but is service_role only, 42501 otherwise, restores role/claims on every path. Re-sweep only if md5 changes (consultar_v1 037fc5c0…, actor a0abc675…). [corrida: 2026-11-16-lunes]
- 196 is live with correct RLS (4 policies, anon none); docs gap filed as ESCO-181 by orchestrator (not a security finding). [corrida: 2026-11-16-lunes]
- Baselines: 119 tables / 119 RLS / 327 policies / 16 SECURITY DEFINER (0 unpinned). Advisors security 69 lints; rls_enabled_no_policy 60 (7 public + 53 respaldos, +backup_197). Users 6G+4A, 0 inactive. Write always-true 0 (11th run). npm audit same 9 packages. 0 secrets in 41 commits since 11-09. [corrida: 2026-11-16-lunes]
- Navigation: SUPABASE_GET_SECURITY_ADVISORS spills large output to the sandbox; reproduce categories by SQL (workbench forbidden). [corrida: 2026-11-16-lunes]

## Corrida 2026-11-23-lunes
- sin_hallazgos. Baselines unchanged: 119/119 RLS, 327 policies, 16 DEFINER (0 unpinned), 69 security lints in 4 categories, rls_enabled_no_policy 60, roster 6G+4A (0 inactive), auth.users 10, write always-true 0 (12th run), npm audit 9 packages, 0 secrets in 50 commits. [corrida: 2026-11-23-lunes]
- Accepted state, P6 (e247b70): Telegram SQL path runs only on the free-text fallback after the consultas check; autorizarPerfilEscoSql re-reads link + Gerencia + activo on every turn and callback; context key esco-sql-context:v1:<usuarioId>:<telegramId>:<chatId> with identity check and exigirDueno; puertaServicio.ts constant-time compare, fails closed. Re-sweep only if escoSqlAcceso.ts, escoSqlContexto.ts or puertaServicio.ts change. [corrida: 2026-11-23-lunes]
- Navigation: edge_logs has no function paths; use source='function_edge_logs' and regexp_extract(log_attributes['request.url'],'functions/v1/([a-z0-9-]+/?[a-z_/-]*)'). get_advisors('security') via Supabase_Escritura is readable whole (69 lints). [corrida: 2026-11-23-lunes]
- Privacy trap: split_part(key,':',1) on telegram_sessions returns raw chat ids — group by prefix without printing keys. [corrida: 2026-11-23-lunes]
- Note: 0 SQL chat turns since 2026-11-14; the P6 surface has had no live traffic. [corrida: 2026-11-23-lunes]

## Corrida 2026-11-30-lunes

- sin_hallazgos. Baselines: 119/119 RLS, 327 policies, 17 SECURITY DEFINER (+`fn_hato_commit_chequeo_agregar`), 0 unpinned. Security advisors 75 lints / 4 categories; `rls_enabled_no_policy` 66 (+backup_198 ×4, +backup_199 ×2). Roster 6G+4A, 0 inactive; auth.users 10. Always-true write sweep 0 (13th run). npm audit same 9 packages. 0 secrets in 34 commits. [corrida: 2026-11-30-lunes]
- Accepted: `fn_hato_commit_chequeo_agregar` (202) SECURITY DEFINER, `search_path=public, pg_temp`, ACL {postgres, service_role}; only caller `/hato/chequeo/agregar` via `procesarCommitChequeo` → `verificarAcceso()` (hato-chequeo-commit.ts:220-230). `fn_hato_commit_chequeo` md5 da542ea9 unchanged. Re-sweep only if md5 changes. [corrida: 2026-11-30-lunes]
- Accepted: `v_esco_monitoreo` (203) security_invoker=true, anon no grants, authenticated default grants inert (view not auto-updatable). `set_gan_movimiento_created_by` (197) INVOKER, pinned, EXECUTE postgres+service_role. [corrida: 2026-11-30-lunes]
- Migrations 200 and 201 on main but NOT applied; the 201 DB guard for closed aplicaciones does not exist yet (ESCO-188). Re-check each run. [corrida: 2026-11-30-lunes]
- Navigation: the timestamp of `globalgap_correcciones`/`hato_correcciones` is NOT `creado_en` (42703) — look up the column first. [corrida: 2026-11-30-lunes]
- Accepted: `respaldos.backup_20260908_martha_dup` and `backup_20260909_cuca_cuna_fechas` have RLS off but 0 browser grants in an unexposed schema. Not a finding. [corrida: 2026-11-30-lunes]

## Corrida 2026-12-07-lunes
- sin_hallazgos. Baselines: 120/120 RLS, 331 policies, 17 SECURITY DEFINER (0 unpinned). Security advisors 78 lints / 4 categories; rls_enabled_no_policy 69 (+backup_200×2, +backup_206). Roster 6G+4A, 0 inactive; auth.users 10, last created 2026-08-30. Write always-true 0 (14th run). npm audit same 9 packages. 0 secrets in 16 commits since 11-30. Storage 8 buckets / 0 public / 28 policies. [corrida: 2026-12-07-lunes]
- Accepted: fin_inventario_ganado_movimientos (208) = 15th fin_* table, 4 policies (SELECT es_usuario_gerencia()), anon none. Accepted: fn_bloquear_edicion/borrado_aplicacion_cerrada (201/206) INVOKER, pinned, EXECUTE postgres+service_role (md5 011b6622 / bf29a0b2). Re-sweep only if md5 changes. [corrida: 2026-12-07-lunes]
- Navigation: usuarios has no updated_at (42703); usuarios.rol is enum rol_usuario (cast rol::text before UNION); auth.users updated_at moves on sign-in, does not prove a role change. [corrida: 2026-12-07-lunes]
- 9 respaldos tables have RLS off (063, 090×2, 065, esco110, drench_jornales_20260914, 20260908_martha_dup, 20260909_cuca_cuna_fechas, …): 0 browser grants, anon/authenticated without USAGE on schema respaldos. Accepted, not a finding. [corrida: 2026-12-07-lunes]

## Corrida 2026-12-14-lunes
- sin_hallazgos. Baselines: 120/120 RLS, 331 políticas, 17 SECURITY DEFINER (0 sin search_path). Advisors security 79 lints / 4 categorías; rls_enabled_no_policy 70 (+respaldos.backup_215). Padrón 6G+4A, 0 inactivas; auth.users 10. Always-true de escritura 0 (15.ª corrida). npm audit: mismos 9 paquetes. 0 secretos en 35 commits desde 12-07. [corrida: 2026-12-14-lunes]
- Estado aceptado: 211–216 no cambian superficie de seguridad. Vistas nuevas (212, 216 v_esco_gastos_pendientes) son security_invoker y anon sin grant. Compilador 213 INVOKER; fuente() exige la vista en catalogo(); sin EXECUTE ni set_config; profundidad ≤16. esco_sql_privado: 10 funciones INVOKER, USAGE solo authenticated+service_role. No re-barrer salvo que cambie el md5 de consultar_v1 (037fc5c0) o de fuente() (a2cf7ed4). [corrida: 2026-12-14-lunes]
- 210 retiró fn_bloquear_borrado_aplicacion_cerrada; el guard de edición 011b6622 sigue en 7 tablas. Decisión del dueño, no hallazgo. [corrida: 2026-12-14-lunes]
- Nota: v_esco_inventario es auto-actualizable y authenticated tiene arwd; inerte porque security_invoker aplica la RLS de productos al invocador. No hallazgo. [corrida: 2026-12-14-lunes]
- Navegación: el diff del bundle (get_edge_function → files[].content contra el worktree; rutas con prefijo supabase/functions/) sirve para esco-consultas. v33 = main, 79/79. [corrida: 2026-12-14-lunes]
- Nota pendiente, no hallazgo: statement_timeout en esco_sql_consultar_v1; 213 permite FULL JOIN y subconsultas (riesgo de costo, no de datos; solo Gerencia). [corrida: 2026-12-14-lunes]

## Corrida 2026-12-21-lunes
- sin_hallazgos. Baselines: 120/120 RLS, 331 políticas, 17 SECURITY DEFINER (0 sin search_path; md5 sin cambio). Advisors security 80 lints / 4 categorías; rls_enabled_no_policy 71 (+respaldos.backup_217_hato_animales_raza). Padrón 6G+4A, 0 inactivas; auth.users 10 (última alta 2026-08-30); telegram_usuarios 5. Always-true de escritura 0 (16.ª corrida). npm audit: mismos 9 paquetes. 0 secretos en 7 commits desde 12-14. Storage 8 buckets / 0 públicos / 28 políticas. 0 vistas public sin security_invoker. [corrida: 2026-12-21-lunes]
- Estado aceptado: 217 no cambia superficie (sin grants, DEFINER, vistas ni políticas); backup_217 = patrón 081 (RLS sin políticas, relacl solo postgres). #527 en edge = cálculo puro, sin rutas nuevas. hato_config: escrituras por es_usuario_gerencia(), SELECT true TO authenticated (config no sensible). No re-barrer salvo cambio. [corrida: 2026-12-21-lunes]
- Edge: make-server v314 (2026-12-14 17:57Z, redeploy post-#527) verify_jwt=false; esco-consultas v34 (2026-12-15 13:58Z) verify_jwt=true. [corrida: 2026-12-21-lunes]

## Corrida 2026-12-28-lunes
- Líneas base: 121/121 tablas con RLS, 331 políticas, 17 SECURITY DEFINER (0 sin search_path), escritura always-true 0 (17.ª corrida), advisors 84 lints / 4 categorías, rls_enabled_no_policy 75, padrón 6G+4A (0 inactivas), 0 secretos en 26 commits. [corrida: 2026-12-28-lunes]
- Estado aceptado: `fn_eliminar_aplicacion` (222) es INVOKER con search_path fijo, sin EXECUTE a PUBLIC/anon; 42501 para anon, Verificador e inactivo. Re-barrer solo si cambia el md5 c3486dcd. [corrida: 2026-12-28-lunes]
- Estado aceptado: las 37 `v_esco_*` (221) son security_invoker y sin grant a anon. `alertas_semanales_avisos` (219) solo la lee service_role; `/alertas/semanales/tick` falla cerrado. [corrida: 2026-12-28-lunes]
- npm audit: 10 paquetes (entra papaparse, sin cambio de lockfile). Ruido: solo la usa Personal.tsx con el archivo del propio usuario. 5.7.1 lo arregla dentro del rango actual. [corrida: 2026-12-28-lunes]
- Dónde guardar notas de seguridad sin resolver: ESCO-213, decisión de Santiago. Mientras responde, no agregar aquí ninguna: van a la ficha en Notion. [corrida: 2026-12-28-lunes]
- Navegación: en `po_sonda`, corre la función como paso y luego `reset role`; contar dentro del mismo SELECT muestra la foto vieja. [corrida: 2026-12-28-lunes]
