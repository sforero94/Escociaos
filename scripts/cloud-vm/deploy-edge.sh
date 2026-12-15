#!/usr/bin/env bash
# Despliega una edge function desde la VM de Claude Code (cloud) igual que desde la Mac:
# bundle local en Docker (sin --use-api, que da 413 con make-server) y subida del eszip.
#
# Uso:
#   scripts/cloud-vm/deploy-edge.sh <funcion> [--dry-run] [args extra de la CLI]
#   scripts/cloud-vm/deploy-edge.sh make-server-1ccce916 --dry-run   # bundle real, NO sube
#   scripts/cloud-vm/deploy-edge.sh make-server-1ccce916             # despliegue real
#
# La regla de CLAUDE.md sigue igual: desplegar solo en sesión de mantenimiento o cuando
# Santiago escribe una línea que nombra la función. Este script no cambia esa regla.
#
# Qué resuelve, en orden:
#   1. Arranca dockerd si no corre (la VM trae Docker instalado pero apagado).
#   2. Trae la imagen edge-runtime de GHCR y la re-etiqueta con el nombre que usa la CLI
#      (public.ecr.aws y Docker Hub responden «Data limit exceeded» / 429 desde la VM).
#   3. Antepone scripts/cloud-vm/shim al PATH: el shim de `docker` le da al bundler red host,
#      el proxy de la VM y su CA. Sin eso el bundler no puede bajar npm:/jsr:.
#   4. Token: el proxy de la VM inyecta la credencial de api.supabase.com; la CLI solo
#      necesita un valor con formato válido para arrancar.
set -euo pipefail

FUNCION="${1:-}"
[[ -z "$FUNCION" ]] && { echo "Uso: $0 <funcion> [--dry-run] [args extra]" >&2; exit 2; }
shift
DRY_RUN=0
EXTRA=()
for a in "$@"; do
  if [[ "$a" == "--dry-run" ]]; then DRY_RUN=1; else EXTRA+=("$a"); fi
done
# Con --use-api la CLI no llama a docker: el shim no puede abortar y el "dry run" subiría de verdad.
if [[ $DRY_RUN == 1 ]] && printf '%s\n' "${EXTRA[@]}" | grep -qx -- '--use-api'; then
  echo "--dry-run no funciona con --use-api (la CLI sube sin pasar por docker). No hago nada." >&2
  exit 2
fi

PROJECT_REF="${PROJECT_REF:-ywhtjwawnkeqlwxbvgup}"
CLI_VERSION="${SUPABASE_CLI_VERSION:-2.117.0}"
EDGE_RUNTIME_TAG="${EDGE_RUNTIME_TAG:-v1.74.3}"   # la que fija la CLI 2.117.0
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
SHIM="$RAIZ/scripts/cloud-vm/shim"
LOG_DIR="${TMPDIR:-/tmp}"

# 1. dockerd
if ! docker info >/dev/null 2>&1; then
  # Una VM nueva puede heredar /var/run de una VM anterior: el pid file apunta a un
  # proceso que ya no existe y dockerd se niega a arrancar. Solo se borran si están huérfanos.
  if [[ -f /var/run/docker.pid ]] && ! kill -0 "$(cat /var/run/docker.pid)" 2>/dev/null; then
    echo "→ Borro docker.pid y docker.sock huérfanos de una VM anterior"
    rm -f /var/run/docker.pid /var/run/docker.sock
  fi
  echo "→ Arranco dockerd"
  nohup dockerd >"$LOG_DIR/dockerd.log" 2>&1 &
  for _ in $(seq 1 30); do docker info >/dev/null 2>&1 && break; sleep 1; done
  docker info >/dev/null 2>&1 || { echo "dockerd no arrancó; ver $LOG_DIR/dockerd.log" >&2; exit 1; }
fi

# 2. imagen del bundler
DESTINO="public.ecr.aws/supabase/edge-runtime:$EDGE_RUNTIME_TAG"
if ! docker image inspect "$DESTINO" >/dev/null 2>&1; then
  echo "→ Traigo edge-runtime $EDGE_RUNTIME_TAG desde GHCR"
  docker pull "ghcr.io/supabase/edge-runtime:$EDGE_RUNTIME_TAG"
  docker tag "ghcr.io/supabase/edge-runtime:$EDGE_RUNTIME_TAG" "$DESTINO"
fi

# 3 y 4
export PATH="$SHIM:$PATH"
# Valor ficticio con el formato sbp_ + 40 hex; se arma aquí para no dejar un literal con forma de token.
export SUPABASE_ACCESS_TOKEN="${SUPABASE_ACCESS_TOKEN:-sbp_$(printf "0%.0s" {1..40})}"
MARCA="$LOG_DIR/deploy-vm-bundle-rc.$$"
rm -f "$MARCA"
[[ $DRY_RUN == 1 ]] && export DEPLOY_VM_DRY_RUN=1 DEPLOY_VM_MARCA="$MARCA"

cd "$RAIZ"
echo "→ supabase@$CLI_VERSION functions deploy $FUNCION --project-ref $PROJECT_REF ${EXTRA[*]:-}"
set +e
npx -y "supabase@$CLI_VERSION" functions deploy "$FUNCION" --project-ref "$PROJECT_REF" "${EXTRA[@]}"
rc=$?
set -e

if [[ $DRY_RUN == 1 ]]; then
  bundle_rc="$(cat "$MARCA" 2>/dev/null || echo "sin-bundle")"
  rm -f "$MARCA"
  echo "→ DRY RUN: no se subió nada (la CLI falla a propósito después del bundle)."
  if [[ "$bundle_rc" != "0" ]]; then
    echo "→ El bundle NO salió bien (código: $bundle_rc). No despliegues; revisa la salida." >&2
    exit 1
  fi
  echo "→ Bundle OK."
  exit 0
fi
[[ $rc -ne 0 ]] && exit $rc

echo "→ Estado en producción:"
npx -y "supabase@$CLI_VERSION" functions list --project-ref "$PROJECT_REF" --output-format json 2>/dev/null \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const f=JSON.parse(s).functions.find(x=>x.slug===process.argv[1]);console.log(f?`${f.slug} v${f.version} ${f.status} verify_jwt=${f.verify_jwt} ezbr=${f.ezbr_sha256.slice(0,8)}…`:"no encontrada")})' "$FUNCION"
