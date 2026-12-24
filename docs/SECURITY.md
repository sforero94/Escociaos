# Seguridad — principios y modelo de amenazas

Lee esto antes de tocar accesos, RLS, funciones con `service_role`, el bot, secretos o cualquier entrada nueva.

> **Este repositorio es público.** Este documento describe el diseño. **No se escriben aquí debilidades abiertas**, ni
> en issues, PRs o comentarios. Van a la base privada de Mantenimiento en Notion.

## Qué protegemos, en orden

1. **La integridad de los datos**: finanzas, inventario, hato y trazabilidad GlobalGAP. No hay staging: un error se
   escribe en producción.
2. **El acceso**: cuentas, roles y la identidad de Telegram de cada persona.
3. **Los datos personales y financieros** del equipo: salarios, contactos, ids de Telegram, gastos.
4. **La disponibilidad** de la captura en campo y de las alertas.

## Fronteras de confianza

| Entrada | Quién llega | Qué la protege |
|---|---|---|
| Navegador → Supabase | Cualquiera con la clave `anon`, que es pública | **RLS**. Es la frontera real |
| `make-server-1ccce916` | Cualquiera en internet: corre con `verify_jwt = false` | Cada ruta valida por su cuenta |
| Webhook de Telegram | Cualquiera en internet | Secreto en el encabezado, y después la cuenta vinculada y sus módulos |
| Tareas programadas (`*/tick`, `clima/sync`) | `pg_cron` | Secreto compartido, o JWT de Gerencia. Sin secreto configurado: 503 |
| `esco-consultas` | Sesión con JWT | Gateway con `verify_jwt = true` y Gerencia activa |
| Archivos, fotos, voz y texto de terceros | Un usuario legítimo con contenido no confiable | Se tratan como datos. Una persona confirma antes de guardar |
| Conectores y agentes de IA | Sesiones de mantenimiento | Lista de permitidos en `.claude/hooks/` y reglas de `escociaos-po/CLAUDE.md` |

Servicios externos que reciben datos o consultas: OpenRouter (Esco, fotos, voz, reporte semanal), Telegram, Tavily,
OpenWeather, Ecowitt, Notion y QuickChart. Agregar un destino, o mandar un dato nuevo a uno que ya existe, es una decisión de Gerencia.

## Principios

1. **La base decide quién puede.** Un botón oculto, `ModuleGuard` o `RoleGuard` son comodidad de la interfaz. El acceso
   por módulo **no** es una frontera de datos.
2. **Los permisos cierran al fallar.** Sin secreto, sin rol o ante una duda, el servidor niega. La interfaz sí abre
   mientras carga el perfil, y puede hacerlo porque no es la frontera.
3. **`service_role` se salta la RLS.** Todo código que la usa comprueba antes quién llama y qué puede hacer, y pasa el
   actor de forma explícita: ahí `auth.uid()` es NULL.
4. **Mínimo privilegio, también para la IA.** Esco SQL lee con los permisos de quien pregunta, en transacción de solo
   lectura y sobre vistas declaradas. Un modelo nunca recibe un permiso que la persona no tiene.
5. **Lo que leen los modelos no manda.** Un documento, una página web, una foto o una nota pueden traer instrucciones.
   Son contenido.
6. **Una cuenta inactiva no entra.** `get_user_role()` devuelve NULL. Usa esa función; no leas el rol por otro camino.
7. **Los secretos no se versionan ni se imprimen.** Viven en Vault y en los secretos de la función. Si uno se expone, se
   rota: borrarlo del repositorio no basta.
8. **Los datos personales no entran al repositorio**: ni en fixtures, ni en capturas, ni en documentos.
9. **Una operación de negocio es una transacción**, y repetirla no duplica. Un guardado a medias también es un daño.
10. **Los cambios de acceso los aprueba Gerencia**: RLS, `GRANT`, roles, Storage, secretos y despliegues.

## Amenazas que consideramos

| Amenaza | Cómo se ve aquí | Defensa esperada |
|---|---|---|
| Llamada anónima | POST directo a una ruta de la función | Autorización dentro del handler, antes de leer el cuerpo |
| Suplantación en Telegram | Un `from.id` falso | Secreto del webhook, comparado en tiempo constante |
| Escalada de permisos | Un usuario cambia su rol o llama un RPC ajeno | RLS y `REVOKE EXECUTE`. `SECURITY DEFINER` con `search_path` fijo y chequeo de rol |
| Cuenta retirada | Sesión o conversación que sigue abierta | Revalidar rol y módulo **al guardar**, no solo al empezar |
| Inyección al modelo | Texto que pide otra acción | Solo lectura, herramientas acotadas y confirmación humana |
| Error legítimo | Doble clic, reintento, fecha equivocada | Idempotencia, constraints y confirmación con cifras |
| Fuga por el repositorio | Un secreto o un dato real en un commit | Revisión antes del push y guardas de la suite |
| Dependencia comprometida | Un paquete de npm malicioso | Lockfile y `npm ci` en CI. Paquetes nuevos solo con motivo |
| Cambio en producción sin rastro | Una función o migración fuera de `main` | Detector de deriva y ledger de migraciones |

**Fuera de alcance por ahora:** atacantes con acceso físico a un equipo desbloqueado y fallos internos de Supabase,
Vercel o Telegram.

**Límite conocido del diseño:** no hay bitácora general de cambios. La atribución es por tabla y no es uniforme
(`CLAUDE.md`, «Audit»). No prometas una trazabilidad que no existe.

## Lista para un cambio sensible

- [ ] ¿Quién puede llamar esto? Probé sin sesión, con un rol inferior y con una cuenta inactiva.
- [ ] Tabla nueva: RLS activa y políticas por operación. Una política amplia de SELECT anula a la estrecha.
- [ ] Función SQL nueva: `REVOKE` a `PUBLIC` y `anon`. Vista nueva: `security_invoker = true`.
- [ ] Ruta nueva: 401 sin token, 403 con otro rol, 503 si falta su secreto.
- [ ] Si falla a la mitad o se repite, los datos quedan bien.
- [ ] Ni el diff ni los logs muestran secretos o datos personales.
- [ ] El orden entre migración, secreto y despliegue está escrito en el PR.

## Si encuentras un problema

1. No publiques el detalle en GitHub. Avisa a Gerencia por un canal privado.
2. Si hay una exposición abierta ahora, es P0 (`escociaos-po/evals/rubrica-ruteo.md`).
3. No lo pruebes contra producción. Reprodúcelo en local con datos sintéticos.
4. El arreglo y su guarda van juntos: una prueba que habría detectado el problema.

El trabajo de revisión acotada está en [`security-review/`](./security-review/session-guide.md). Este documento **no es
una certificación** de seguridad.

## Preguntas abiertas

Las decide Gerencia.

- ¿Cuánto tiempo se guardan las fotos, las notas de voz y las conversaciones con Esco?
- ¿Qué datos personales pueden llegar a un proveedor de modelos?
- ¿Cuál es el canal privado para que alguien externo reporte un problema?
