-- 213: Esco SQL — el ejecutor admite subconsultas, ventanas y FULL JOIN (palanca L11).
-- ESCRITA, SIN APLICAR. Aplicar solo con el sí de Santiago.
--
-- Diagnóstico (dev 57×3 del 2026-12-10, con la regla 5 de completitud): el validador rechazó 13 % de
-- las consultas de Esco y tocó 42 de 171 turnos. Las causas, en orden:
--   * subconsulta dentro de una expresión — `(SELECT max(fecha) FROM …)` o `x IN (SELECT …)` — 17 casos;
--   * funciones de ventana — `count(*) OVER ()`, `sum(x) OVER (PARTITION BY …)` — 8 casos;
--   * FULL JOIN entre presupuesto y gasto — 3 casos;
--   * límites de tamaño (uniones largas) — 3 casos.
-- CROSS JOIN, los nombres de columna repetidos y el ORDER BY final de un UNION ALL se resuelven solo
-- en el validador (src/utils/escoSql/consultaSegura.ts), sin cambio aquí.
--
-- Qué cambia en esco_sql_privado (ningún otro esquema, ninguna tabla, ninguna vista):
--   * expresion(): firma nueva con `ctes jsonb` al final (DROP + CREATE: CREATE OR REPLACE no puede
--     cambiar argumentos) y cuatro nodos nuevos:
--       - scalar_subquery, in_subquery, exists: compilan la subconsulta con el MISMO compilador
--         (consulta()), con su propio ámbito. NO son correlacionadas: ven las CTE de la consulta, nunca
--         las columnas de afuera. Escalar e IN exigen exactamente una columna.
--       - window: count/sum/avg/min/max/row_number/rank/dense_rank con PARTITION BY y ORDER BY, sin
--         marco (ROWS/RANGE). Solo donde ya se admiten agregados (proyección, HAVING, ORDER BY).
--   * consulta(): pasa sus CTE a expresion() y admite el join 'full'.
--   * estructura() y las cuatro funciones: profundidad 12→16, nodos 256→512, CTE 4→6, relaciones 8→12.
-- No cambian: catalogo(), claves(), identificador(), tipo(), parametros(), compilar_consulta(),
-- esco_sql_consultar_v1/actor_v1 (la puerta: Gerencia activa, transacción de solo lectura, ≤ 500 filas),
-- ni la RLS de las vistas (security_invoker). Todo lo que la subconsulta lee pasa por las mismas vistas.
--
-- Pre-guardas: md5(prosrc) vivo de estructura/expresion/fuente/consulta = el de la 194 (medido
-- 2026-12-10) y 23 vistas v_esco_* (la 212 aplicada). Post-guardas: firma vieja de expresion() borrada,
-- ACL de la nueva (authenticated y service_role sí, anon no) y un documento de prueba que compila
-- los cuatro nodos y el FULL JOIN. Filas de dominio tocadas: cero.
-- Orden: migración primero, `functions deploy` de esco-consultas después. Si se despliega antes, el
-- validador emite nodos que la base rechaza (nodo_no_admitido): falla cerrado, no abierto.
BEGIN;

DO $pre$
DECLARE v jsonb;
BEGIN
  SELECT jsonb_object_agg(p.proname, md5(p.prosrc)) INTO v FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'esco_sql_privado' AND p.proname IN ('estructura', 'expresion', 'fuente', 'consulta');
  IF v IS DISTINCT FROM '{"consulta": "e729d7cd6511d65e0a25d35f0517a304", "estructura": "b71cec516efa578c09696799d575c770", "expresion": "24c2aedbae3fd846a2d233517023b0e9", "fuente": "ba13eef248a7a124f3cd0ed2002a73b0"}'::jsonb THEN
    RAISE EXCEPTION '213: el ejecutor vivo no es el de la 194 (%)', v;
  END IF;
  IF (SELECT count(*) FROM pg_views WHERE schemaname = 'public' AND viewname LIKE 'v\_esco\_%') <> 23 THEN
    RAISE EXCEPTION '213: se esperaban 23 vistas v_esco_* (la 212 aplicada).';
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION esco_sql_privado.estructura(p jsonb, profundidad integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog, esco_sql_privado, pg_temp AS $fn$
DECLARE n integer:=0; c integer:=0; r integer:=0; v jsonb; s jsonb;
BEGIN
  IF profundidad>16 THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p)='object' THEN
    n:=1;
    IF jsonb_typeof(p->'with')='array' THEN c:=jsonb_array_length(p->'with'); END IF;
    IF p->>'kind' IN ('view','cte','subquery') THEN r:=1; END IF;
    FOR v IN SELECT value FROM jsonb_each(p) LOOP
      s:=esco_sql_privado.estructura(v,profundidad+1); n:=n+(s->>'n')::integer; c:=c+(s->>'c')::integer; r:=r+(s->>'r')::integer;
    END LOOP;
  ELSIF jsonb_typeof(p)='array' THEN
    FOR v IN SELECT value FROM jsonb_array_elements(p) LOOP
      s:=esco_sql_privado.estructura(v,profundidad); n:=n+(s->>'n')::integer; c:=c+(s->>'c')::integer; r:=r+(s->>'r')::integer;
    END LOOP;
  END IF;
  IF n>512 OR c>6 OR r>12 THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('n',n,'c',c,'r',r);
END $fn$;

DROP FUNCTION esco_sql_privado.expresion(jsonb, jsonb, jsonb, jsonb, boolean, boolean, integer);
CREATE FUNCTION esco_sql_privado.expresion(p jsonb, ambito jsonb, parametros jsonb, salidas jsonb, permite_salida boolean, permite_agregado boolean, profundidad integer DEFAULT 0, ctes jsonb DEFAULT '{}'::jsonb) RETURNS text
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, esco_sql_privado, pg_temp AS $fn$
DECLARE k text; op text; fn text; a text; b text; s text; argumentos text[]:=ARRAY[]::text[]; ordenes text[]:=ARRAY[]::text[]; e jsonb; i integer; j jsonb; alias text;
BEGIN
  IF profundidad>16 THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
  k:=p->>'kind';
  CASE k
  WHEN 'column' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','source','name'],ARRAY['kind','source','name']);
    IF jsonb_typeof(p->'source') IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    IF NOT (ambito ? (p->>'source')) OR NOT (ambito->(p->>'source') ? (p->>'name')) THEN RAISE EXCEPTION 'columna_no_admitida' USING ERRCODE='22023'; END IF;
    RETURN esco_sql_privado.identificador(p->>'source')||'.'||esco_sql_privado.identificador(p->>'name');
  WHEN 'output' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','name'],ARRAY['kind','name']);
    IF NOT permite_salida OR NOT (salidas ? (p->>'name')) THEN RAISE EXCEPTION 'columna_no_admitida' USING ERRCODE='22023'; END IF;
    RETURN esco_sql_privado.identificador(p->>'name');
  WHEN 'null' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind'],ARRAY['kind']); RETURN 'NULL';
  WHEN 'param' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','index'],ARRAY['kind','index']);
    IF jsonb_typeof(p->'index') IS DISTINCT FROM 'number' OR (p->>'index')::numeric<>trunc((p->>'index')::numeric) OR (p->>'index')::numeric<0 OR (p->>'index')::numeric>=jsonb_array_length(parametros) THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    i:=(p->>'index')::integer; j:=parametros->i;
    IF j->>'type'='interval' THEN RETURN format('((($1::pg_catalog.jsonb -> %s -> ''value'' ->> ''quantity'')::pg_catalog.numeric) OPERATOR(pg_catalog.*) INTERVAL %L)',i,'1 '||(j->'value'->>'unit')); END IF;
    RETURN format('(($1::pg_catalog.jsonb -> %s ->> ''value'')::%s)',i,esco_sql_privado.tipo(j->>'type'));
  WHEN 'binary' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','op','left','right'],ARRAY['kind','op','left','right']);
    op:=p->>'op';
    IF op NOT IN ('=','<>','<','<=','>','>=','+','-','*','/','%','and','or','like','not like','ilike','not ilike') OR op IS NULL THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    a:=esco_sql_privado.expresion(p->'left',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes);
    b:=esco_sql_privado.expresion(p->'right',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes);
    IF op IN ('and','or') THEN RETURN '('||a||' '||upper(op)||' '||b||')'; END IF;
    op:=CASE op WHEN 'like' THEN '~~' WHEN 'not like' THEN '!~~' WHEN 'ilike' THEN '~~*' WHEN 'not ilike' THEN '!~~*' ELSE op END;
    RETURN '('||a||' OPERATOR(pg_catalog.'||op||') '||b||')';
  WHEN 'unary' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','op','arg'],ARRAY['kind','op','arg']); op:=p->>'op';
    IF op NOT IN ('not','+','-') OR op IS NULL THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    a:=esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes);
    IF op='not' THEN RETURN '(NOT '||a||')'; END IF;
    RETURN '( OPERATOR(pg_catalog.'||op||') '||a||')';
  WHEN 'is_null' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','arg','not'],ARRAY['kind','arg','not']);
    IF jsonb_typeof(p->'not') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    RETURN '('||esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)||CASE WHEN (p->>'not')::boolean THEN ' IS NOT NULL)' ELSE ' IS NULL)' END;
  WHEN 'in' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','arg','values','not'],ARRAY['kind','arg','values','not']);
    IF jsonb_typeof(p->'not') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p->'values') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'values')<1 OR jsonb_array_length(p->'values')>200 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    a:=esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes);
    FOR e IN SELECT value FROM jsonb_array_elements(p->'values') LOOP argumentos:=array_append(argumentos,esco_sql_privado.expresion(e,ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)); END LOOP;
    RETURN '('||a||CASE WHEN (p->>'not')::boolean THEN ' NOT IN (' ELSE ' IN (' END||array_to_string(argumentos,',')||'))';
  WHEN 'case' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','branches','else'],ARRAY['kind','branches','else']);
    IF jsonb_typeof(p->'branches') IS DISTINCT FROM 'array' OR jsonb_array_length(p->'branches')<1 OR jsonb_array_length(p->'branches')>32 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    s:='CASE';
    FOR e IN SELECT value FROM jsonb_array_elements(p->'branches') LOOP
      PERFORM esco_sql_privado.claves(e,ARRAY['when','then'],ARRAY['when','then']);
      s:=s||' WHEN '||esco_sql_privado.expresion(e->'when',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)||' THEN '||esco_sql_privado.expresion(e->'then',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes);
    END LOOP;
    RETURN '('||s||' ELSE '||esco_sql_privado.expresion(p->'else',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)||' END)';
  WHEN 'call' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','fn','args'],ARRAY['kind','fn','args']); fn:=p->>'fn';
    IF fn NOT IN ('abs','round','lower','upper','btrim','coalesce','nullif') OR fn IS NULL OR jsonb_typeof(p->'args') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    i:=jsonb_array_length(p->'args');
    IF (fn IN ('abs','lower','upper') AND i<>1) OR (fn IN ('round','btrim') AND i NOT IN (1,2)) OR (fn='nullif' AND i<>2) OR (fn='coalesce' AND (i<2 OR i>32)) THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    FOR e IN SELECT value FROM jsonb_array_elements(p->'args') LOOP argumentos:=array_append(argumentos,esco_sql_privado.expresion(e,ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)); END LOOP;
    RETURN CASE WHEN fn IN ('coalesce','nullif') THEN upper(fn) ELSE 'pg_catalog.'||fn END||'('||array_to_string(argumentos,',')||')';
  WHEN 'aggregate' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','fn','args','star','distinct','filter'],ARRAY['kind','fn','args','star','distinct']); fn:=p->>'fn';
    IF NOT permite_agregado OR fn NOT IN ('count','sum','avg','min','max') OR fn IS NULL OR jsonb_typeof(p->'args') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'star') IS DISTINCT FROM 'boolean' OR jsonb_typeof(p->'distinct') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    IF (p->>'star')::boolean THEN
      IF fn<>'count' OR (p->>'distinct')::boolean OR jsonb_array_length(p->'args')<>0 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      s:='pg_catalog.count(*)';
    ELSE
      IF jsonb_array_length(p->'args')<>1 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      s:='pg_catalog.'||fn||'('||CASE WHEN (p->>'distinct')::boolean THEN 'DISTINCT ' ELSE '' END||esco_sql_privado.expresion(p->'args'->0,ambito,parametros,salidas,false,false,profundidad+1,ctes)||')';
    END IF;
    IF p ? 'filter' THEN s:=s||' FILTER (WHERE '||esco_sql_privado.expresion(p->'filter',ambito,parametros,salidas,false,false,profundidad+1,ctes)||')'; END IF;
    RETURN s;
  WHEN 'cast' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','arg','to'],ARRAY['kind','arg','to']);
    IF p->>'to'='interval' THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    RETURN 'CAST('||esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)||' AS '||esco_sql_privado.tipo(p->>'to')||')';
  WHEN 'date_trunc' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','unit','arg'],ARRAY['kind','unit','arg']);
    IF p->>'unit' NOT IN ('year','quarter','month','week','day','hour','minute','second') OR p->>'unit' IS NULL THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    RETURN format('pg_catalog.date_trunc(%L,%s)',p->>'unit',esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes));
  WHEN 'extract' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','field','arg'],ARRAY['kind','field','arg']);
    IF p->>'field' NOT IN ('year','quarter','month','week','day','dow','doy','hour','minute','second','epoch') OR p->>'field' IS NULL THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    RETURN 'EXTRACT('||upper(p->>'field')||' FROM '||esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes)||')';
  WHEN 'scalar_subquery' THEN
    -- Subconsulta escalar NO correlacionada: compila con su propio ámbito (ve las CTE, no las columnas de afuera).
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','query'],ARRAY['kind','query']);
    j:=esco_sql_privado.consulta(p->'query',ctes,parametros,profundidad+1);
    IF jsonb_array_length(j->'columns')<>1 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    RETURN '('||(j->>'sql')||')';
  WHEN 'in_subquery' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','arg','query','not'],ARRAY['kind','arg','query','not']);
    IF jsonb_typeof(p->'not') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'tipo_no_admitido' USING ERRCODE='22023'; END IF;
    a:=esco_sql_privado.expresion(p->'arg',ambito,parametros,salidas,permite_salida,permite_agregado,profundidad+1,ctes);
    j:=esco_sql_privado.consulta(p->'query',ctes,parametros,profundidad+1);
    IF jsonb_array_length(j->'columns')<>1 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    RETURN '('||a||CASE WHEN (p->>'not')::boolean THEN ' NOT IN (' ELSE ' IN (' END||(j->>'sql')||'))';
  WHEN 'exists' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','query'],ARRAY['kind','query']);
    j:=esco_sql_privado.consulta(p->'query',ctes,parametros,profundidad+1);
    RETURN '(EXISTS ('||(j->>'sql')||'))';
  WHEN 'window' THEN
    -- Función de ventana sin marco: solo donde se admiten agregados (proyección, HAVING, ORDER BY).
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','fn','args','star','partitionBy','orderBy'],ARRAY['kind','fn','args','star','partitionBy','orderBy']); fn:=p->>'fn';
    IF NOT permite_agregado OR fn NOT IN ('count','sum','avg','min','max','row_number','rank','dense_rank') OR fn IS NULL
       OR jsonb_typeof(p->'args') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'star') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(p->'partitionBy') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'orderBy') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p->'partitionBy')>32 OR jsonb_array_length(p->'orderBy')>32 THEN
      RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023';
    END IF;
    i:=jsonb_array_length(p->'args');
    IF fn IN ('row_number','rank','dense_rank') THEN
      IF i<>0 OR (p->>'star')::boolean THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      s:='pg_catalog.'||fn||'()';
    ELSIF (p->>'star')::boolean THEN
      IF fn<>'count' OR i<>0 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      s:='pg_catalog.count(*)';
    ELSE
      IF i<>1 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      s:='pg_catalog.'||fn||'('||esco_sql_privado.expresion(p->'args'->0,ambito,parametros,salidas,false,true,profundidad+1,ctes)||')';
    END IF;
    FOR e IN SELECT value FROM jsonb_array_elements(p->'partitionBy') LOOP argumentos:=array_append(argumentos,esco_sql_privado.expresion(e,ambito,parametros,salidas,false,true,profundidad+1,ctes)); END LOOP;
    FOR e IN SELECT value FROM jsonb_array_elements(p->'orderBy') LOOP
      PERFORM esco_sql_privado.claves(e,ARRAY['expr','direction','nulls'],ARRAY['expr','direction','nulls']);
      IF e->>'direction' NOT IN ('asc','desc') OR e->>'direction' IS NULL OR e->>'nulls' NOT IN ('first','last') OR e->>'nulls' IS NULL THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      ordenes:=array_append(ordenes,esco_sql_privado.expresion(e->'expr',ambito,parametros,salidas,false,true,profundidad+1,ctes)||' '||upper(e->>'direction')||' NULLS '||upper(e->>'nulls'));
    END LOOP;
    RETURN s||' OVER ('||CASE WHEN cardinality(argumentos)>0 THEN 'PARTITION BY '||array_to_string(argumentos,',') ELSE '' END
      ||CASE WHEN cardinality(ordenes)>0 THEN ' ORDER BY '||array_to_string(ordenes,',') ELSE '' END||')';
  ELSE RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023';
  END CASE;
END $fn$;

CREATE OR REPLACE FUNCTION esco_sql_privado.fuente(p jsonb, ctes jsonb, parametros jsonb, profundidad integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, esco_sql_privado, pg_temp AS $fn$
DECLARE k text; n text; a text; vista jsonb; c jsonb; columnas jsonb:='[]'::jsonb; proyecciones text[]:=ARRAY[]::text[]; q jsonb; s text;
BEGIN
  IF profundidad>16 THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
  k:=p->>'kind'; a:=esco_sql_privado.identificador(p->>'alias');
  IF k='view' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','name','alias'],ARRAY['kind','name','alias']); n:=p->>'name';
    SELECT value INTO vista FROM jsonb_array_elements(esco_sql_privado.catalogo()->'views') WHERE value->>'name'=n;
    IF vista IS NULL THEN RAISE EXCEPTION 'relacion_no_admitida' USING ERRCODE='22023'; END IF;
    FOR c IN SELECT value FROM jsonb_array_elements(vista->'columns') LOOP
      IF NOT EXISTS (SELECT FROM pg_attribute att JOIN pg_class rel ON rel.oid=att.attrelid JOIN pg_namespace ns ON ns.oid=rel.relnamespace WHERE ns.nspname='public' AND rel.relname=n AND rel.relkind='v' AND rel.reloptions @> ARRAY['security_invoker=true'] AND att.atttypid=to_regtype(esco_sql_privado.tipo(c->>'type')) AND att.attname=c->>'name' AND att.attnum>0 AND NOT att.attisdropped) THEN RAISE EXCEPTION 'columna_no_admitida' USING ERRCODE='22023'; END IF;
      columnas:=columnas||jsonb_build_array(c->>'name');
      proyecciones:=array_append(proyecciones,format('CAST(%I AS %s) AS %I',c->>'name',esco_sql_privado.tipo(c->>'type'),c->>'name'));
    END LOOP;
    s:='(SELECT '||array_to_string(proyecciones,',')||' FROM public.'||quote_ident(n)||') AS '||a;
  ELSIF k='cte' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','name','alias'],ARRAY['kind','name','alias']); n:=p->>'name';
    IF NOT ctes ? n THEN RAISE EXCEPTION 'relacion_no_admitida' USING ERRCODE='22023'; END IF;
    columnas:=ctes->n; s:=esco_sql_privado.identificador(n)||' AS '||a;
  ELSIF k='subquery' THEN
    PERFORM esco_sql_privado.claves(p,ARRAY['kind','query','alias'],ARRAY['kind','query','alias']);
    q:=esco_sql_privado.consulta(p->'query',ctes,parametros,profundidad+1); columnas:=q->'columns'; s:='('||(q->>'sql')||') AS '||a;
  ELSE RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
  RETURN jsonb_build_object('sql',s,'columns',columnas,'alias',p->>'alias');
END $fn$;

CREATE OR REPLACE FUNCTION esco_sql_privado.consulta(p jsonb, ctes_externas jsonb, parametros jsonb, profundidad integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path = pg_catalog, esco_sql_privado, pg_temp AS $fn$
DECLARE ctes jsonb:=ctes_externas; ambito jsonb:='{}'::jsonb; salidas jsonb:='[]'::jsonb; body jsonb; e jsonb; q jsonb; f jsonb; izq jsonb; der jsonb; con text[]:=ARRAY[]::text[]; proyecciones text[]:=ARRAY[]::text[]; grupos text[]:=ARRAY[]::text[]; ordenes text[]:=ARRAY[]::text[]; s text; nombre text; direccion text; nulos text; n numeric;
BEGIN
  IF profundidad>16 THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
  PERFORM esco_sql_privado.claves(p,ARRAY['with','body','orderBy','limit','offset'],ARRAY['with','body','orderBy']);
  IF jsonb_typeof(p->'with') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'orderBy') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(p->'with') LOOP
    PERFORM esco_sql_privado.claves(e,ARRAY['name','query'],ARRAY['name','query']); nombre:=e->>'name'; PERFORM esco_sql_privado.identificador(nombre);
    IF ctes ? nombre THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    q:=esco_sql_privado.consulta(e->'query',ctes,parametros,profundidad+1);
    ctes:=ctes||jsonb_build_object(nombre,q->'columns'); con:=array_append(con,quote_ident(nombre)||' AS ('||(q->>'sql')||')');
  END LOOP;
  body:=p->'body';
  IF body->>'kind'='select' THEN
    PERFORM esco_sql_privado.claves(body,ARRAY['kind','distinct','columns','from','joins','where','groupBy','having'],ARRAY['kind','distinct','columns','joins','groupBy']);
    IF jsonb_typeof(body->'distinct') IS DISTINCT FROM 'boolean' OR jsonb_typeof(body->'columns') IS DISTINCT FROM 'array' OR jsonb_array_length(body->'columns')<1 OR jsonb_array_length(body->'columns')>32 OR jsonb_typeof(body->'joins') IS DISTINCT FROM 'array' OR jsonb_typeof(body->'groupBy') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    s:='';
    IF body ? 'from' THEN
      f:=esco_sql_privado.fuente(body->'from',ctes,parametros,profundidad+1); ambito:=jsonb_build_object(f->>'alias',f->'columns'); s:=' FROM '||(f->>'sql');
    ELSIF jsonb_array_length(body->'joins')>0 THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    FOR e IN SELECT value FROM jsonb_array_elements(body->'joins') LOOP
      PERFORM esco_sql_privado.claves(e,ARRAY['type','source','on'],ARRAY['type','source','on']);
      IF e->>'type' NOT IN ('inner','left','full') OR e->>'type' IS NULL THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      f:=esco_sql_privado.fuente(e->'source',ctes,parametros,profundidad+1);
      IF ambito ? (f->>'alias') THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      ambito:=ambito||jsonb_build_object(f->>'alias',f->'columns');
      s:=s||' '||upper(e->>'type')||' JOIN '||(f->>'sql')||' ON '||esco_sql_privado.expresion(e->'on',ambito,parametros,'[]',false,false,profundidad+1,ctes);
    END LOOP;
    FOR e IN SELECT value FROM jsonb_array_elements(body->'columns') LOOP
      PERFORM esco_sql_privado.claves(e,ARRAY['expr','alias'],ARRAY['expr','alias']); nombre:=e->>'alias'; PERFORM esco_sql_privado.identificador(nombre);
      IF salidas ? nombre THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
      salidas:=salidas||jsonb_build_array(nombre);
      proyecciones:=array_append(proyecciones,esco_sql_privado.expresion(e->'expr',ambito,parametros,'[]',false,true,profundidad+1,ctes)||' AS '||quote_ident(nombre));
    END LOOP;
    s:='SELECT '||CASE WHEN (body->>'distinct')::boolean THEN 'DISTINCT ' ELSE '' END||array_to_string(proyecciones,',')||s;
    IF body ? 'where' THEN s:=s||' WHERE '||esco_sql_privado.expresion(body->'where',ambito,parametros,'[]',false,false,profundidad+1,ctes); END IF;
    FOR e IN SELECT value FROM jsonb_array_elements(body->'groupBy') LOOP grupos:=array_append(grupos,esco_sql_privado.expresion(e,ambito,parametros,salidas,true,false,profundidad+1,ctes)); END LOOP;
    IF cardinality(grupos)>0 THEN s:=s||' GROUP BY '||array_to_string(grupos,','); END IF;
    IF body ? 'having' THEN s:=s||' HAVING '||esco_sql_privado.expresion(body->'having',ambito,parametros,'[]',false,true,profundidad+1,ctes); END IF;
  ELSIF body->>'kind'='union_all' THEN
    PERFORM esco_sql_privado.claves(body,ARRAY['kind','left','right'],ARRAY['kind','left','right']);
    izq:=esco_sql_privado.consulta(body->'left',ctes,parametros,profundidad+1); der:=esco_sql_privado.consulta(body->'right',ctes,parametros,profundidad+1);
    IF jsonb_array_length(izq->'columns')<>jsonb_array_length(der->'columns') THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    salidas:=izq->'columns'; s:='SELECT * FROM (('||(izq->>'sql')||') UNION ALL ('||(der->>'sql')||')) AS "__esco_union"';
  ELSE RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
  FOR e IN SELECT value FROM jsonb_array_elements(p->'orderBy') LOOP
    PERFORM esco_sql_privado.claves(e,ARRAY['expr','direction','nulls'],ARRAY['expr','direction','nulls']); direccion:=e->>'direction'; nulos:=e->>'nulls';
    IF direccion NOT IN ('asc','desc') OR direccion IS NULL OR nulos NOT IN ('first','last') OR nulos IS NULL THEN RAISE EXCEPTION 'nodo_no_admitido' USING ERRCODE='22023'; END IF;
    ordenes:=array_append(ordenes,esco_sql_privado.expresion(e->'expr',ambito,parametros,salidas,true,true,profundidad+1,ctes)||' '||upper(direccion)||' NULLS '||upper(nulos));
  END LOOP;
  IF cardinality(ordenes)>0 THEN s:=s||' ORDER BY '||array_to_string(ordenes,','); END IF;
  IF p ? 'limit' THEN
    n:=(p->>'limit')::numeric;
    IF jsonb_typeof(p->'limit') IS DISTINCT FROM 'number' OR n<0 OR n>501 OR n<>trunc(n) THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
    s:=s||' LIMIT '||n::integer;
  END IF;
  IF p ? 'offset' THEN
    n:=(p->>'offset')::numeric;
    IF jsonb_typeof(p->'offset') IS DISTINCT FROM 'number' OR n<0 OR n>100000 OR n<>trunc(n) THEN RAISE EXCEPTION 'limite_excedido' USING ERRCODE='22023'; END IF;
    s:=s||' OFFSET '||n::integer;
  END IF;
  IF cardinality(con)>0 THEN s:='WITH '||array_to_string(con,',')||' '||s; END IF;
  RETURN jsonb_build_object('sql',s,'columns',salidas);
END $fn$;

REVOKE ALL ON FUNCTION esco_sql_privado.expresion(jsonb, jsonb, jsonb, jsonb, boolean, boolean, integer, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION esco_sql_privado.expresion(jsonb, jsonb, jsonb, jsonb, boolean, boolean, integer, jsonb) TO authenticated, service_role;

DO $post$
DECLARE s text;
BEGIN
  IF to_regprocedure('esco_sql_privado.expresion(jsonb,jsonb,jsonb,jsonb,boolean,boolean,integer)') IS NOT NULL THEN
    RAISE EXCEPTION '213: la firma vieja de expresion() sigue viva';
  END IF;
  IF NOT has_function_privilege('authenticated', 'esco_sql_privado.expresion(jsonb,jsonb,jsonb,jsonb,boolean,boolean,integer,jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'esco_sql_privado.expresion(jsonb,jsonb,jsonb,jsonb,boolean,boolean,integer,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'esco_sql_privado.expresion(jsonb,jsonb,jsonb,jsonb,boolean,boolean,integer,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION '213: ACL incorrecta en expresion()';
  END IF;
  -- Compila (no ejecuta) un documento con los cuatro nodos nuevos y un FULL JOIN.
  s := esco_sql_privado.compilar_consulta('{"version":1,"params":[],"query":{"with":[{"name":"t","query":{"with":[],"body":{"kind":"select","distinct":false,"columns":[{"alias":"lote","expr":{"kind":"column","source":"j","name":"lote"}}],"from":{"kind":"view","name":"v_esco_jornales","alias":"j"},"joins":[],"groupBy":[]},"orderBy":[]}}],"body":{"kind":"select","distinct":false,"columns":[{"alias":"m","expr":{"kind":"scalar_subquery","query":{"with":[],"body":{"kind":"select","distinct":false,"columns":[{"alias":"x","expr":{"kind":"aggregate","fn":"max","args":[{"kind":"column","source":"t2","name":"lote"}],"star":false,"distinct":false}}],"from":{"kind":"cte","name":"t","alias":"t2"},"joins":[],"groupBy":[]},"orderBy":[]}}},{"alias":"n","expr":{"kind":"window","fn":"count","args":[],"star":true,"partitionBy":[{"kind":"column","source":"a","name":"lote"}],"orderBy":[{"expr":{"kind":"column","source":"a","name":"lote"},"direction":"desc","nulls":"first"}]}}],"from":{"kind":"view","name":"v_esco_jornales","alias":"a"},"joins":[{"type":"full","source":{"kind":"cte","name":"t","alias":"b"},"on":{"kind":"binary","op":"=","left":{"kind":"column","source":"a","name":"lote"},"right":{"kind":"column","source":"b","name":"lote"}}}],"where":{"kind":"binary","op":"or","left":{"kind":"in_subquery","arg":{"kind":"column","source":"a","name":"lote"},"query":{"with":[],"body":{"kind":"select","distinct":false,"columns":[{"alias":"lote","expr":{"kind":"column","source":"t3","name":"lote"}}],"from":{"kind":"cte","name":"t","alias":"t3"},"joins":[],"groupBy":[]},"orderBy":[]},"not":false},"right":{"kind":"exists","query":{"with":[],"body":{"kind":"select","distinct":false,"columns":[{"alias":"lote","expr":{"kind":"column","source":"t4","name":"lote"}}],"from":{"kind":"cte","name":"t","alias":"t4"},"joins":[],"groupBy":[]},"orderBy":[]}}},"groupBy":[]},"orderBy":[]}}'::jsonb);
  IF s NOT LIKE '% OVER (PARTITION BY %' OR s NOT LIKE '%FULL JOIN%' OR s NOT LIKE '%(EXISTS (%' OR s NOT LIKE '% IN (WITH %' AND s NOT LIKE '% IN (SELECT %' THEN
    RAISE EXCEPTION '213: el documento de prueba no compiló los nodos nuevos: %', s;
  END IF;
END $post$;

COMMIT;

-- ROLLBACK (en una transacción, con aprobación): DROP FUNCTION esco_sql_privado.expresion(jsonb, jsonb,
-- jsonb, jsonb, boolean, boolean, integer, jsonb); recrear expresion() con el cuerpo y la firma de la 194
-- y sus GRANT; CREATE OR REPLACE de estructura(), fuente() y consulta() con los cuerpos de la 194.
-- Desplegar antes el esco-consultas anterior: su validador no emite los nodos nuevos.
