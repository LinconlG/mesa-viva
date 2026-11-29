#!/usr/bin/env bash
# Invoked through SSH by deploy.py; all deployment paths are on the VM.
set -Eeuo pipefail
umask 077
phase='validacao da instalacao'
trap 'printf "ERRO: etapa %s, linha %s, codigo %s.\n" "$phase" "$LINENO" "$?" >&2' ERR
action=$1 target=$2 tag=$3 commit=$4 version=$5 created=$6
case "$target" in '~') target=$HOME ;; '~/'*) target="$HOME/${target:2}" ;; esac
cd -- "$target"
base=$PWD
[[ -f .env.production && ! -L .env.production && -f compose.production.yaml ]] || { echo 'Configuração de produção existente não encontrada.' >&2; exit 1; }
unset COMPOSE_FILE COMPOSE_PROJECT_NAME COMPOSE_PROFILES APP_IMAGE_TAG
dc() { docker compose -p mesa-viva-production --env-file "$base/.env.production" -f "$base/compose.production.yaml" "$@"; }
dc config --quiet
old=$(dc ps -a -q app)
[[ -n "$old" ]] || { echo 'O serviço app existente não foi encontrado.' >&2; exit 1; }
show_version() {
  docker inspect --format 'Imagem: {{.Config.Image}}
ID: {{.Image}}
Estado: {{.State.Status}} / {{if .State.Health}}{{.State.Health.Status}}{{else}}sem healthcheck{{end}}
Versão: {{index .Config.Labels "org.opencontainers.image.version"}}
Commit: {{index .Config.Labels "org.opencontainers.image.revision"}}
Build UTC: {{index .Config.Labels "org.opencontainers.image.created"}}' "$1"
}
if [[ "$action" == status ]]; then
  show_version "$old"
  if [[ -f "$base/.deploy/RECOVERY_REQUIRED" ]]; then
    echo 'ATENÇÃO: há manutenção/recuperação pendente:'
    cat "$base/.deploy/RECOVERY_REQUIRED"
  fi
  exit 0
fi
[[ "$action" == deploy && "$tag" =~ ^[a-zA-Z0-9_.-]+$ && "$commit" =~ ^[a-f0-9]{40,64}$ ]] || exit 1
command -v flock >/dev/null
mkdir -p "$base/.deploy/releases" "$base/.deploy/backups"
chmod 700 "$base/.deploy" "$base/.deploy/backups"
exec 9>"$base/.deploy/lock"
flock -n 9 || { echo 'Outro deploy está em andamento.' >&2; exit 1; }
[[ ! -e "$base/.deploy/RECOVERY_REQUIRED" ]] || { echo 'Há recuperação pendente: consulte .deploy/RECOVERY_REQUIRED antes de outro deploy.' >&2; exit 1; }
proxy=$(dc ps -q proxy)
[[ -n "$proxy" && "$(docker inspect -f '{{.State.Running}}' "$old")" == true && "$(docker inspect -f '{{.State.Health.Status}}' "$old")" == healthy ]] || { echo 'App saudável e proxy em execução são necessários.' >&2; exit 1; }
old_image=$(docker inspect -f '{{.Image}}' "$old")
data_volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/data"}}{{if eq .Type "volume"}}{{.Name}}{{end}}{{end}}{{end}}' "$old")
assets_volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/assets"}}{{if eq .Type "volume"}}{{.Name}}{{end}}{{end}}{{end}}' "$old")
[[ -n "$data_volume" && -n "$assets_volume" ]] || { echo 'São necessários volumes nomeados em /data e /assets.' >&2; exit 1; }
release="$base/.deploy/releases/$tag"
backup="$base/.deploy/backups/$tag"
phase='envio do codigo'
mkdir "$release"
tar -xf - -C "$release"
image="mesa-viva:$tag"
phase='build da nova imagem (app anterior permanece no ar)'
echo "Construindo $image; aplicação anterior continua disponível."
docker build --label "org.opencontainers.image.version=$version" --label "org.opencontainers.image.revision=$commit" --label "org.opencontainers.image.created=$created" --label "mesa-viva.release=$tag" -t "$image" "$release"
phase='preparacao do backup (app anterior permanece no ar)'
mkdir "$backup"
cp -p .env.production compose.production.yaml "$backup/"
cp -p infra/Caddyfile.production "$backup/"
cp -p infra/livekit/production.yaml "$backup/livekit.yaml"
docker image tag "$old_image" "mesa-viva:before-$tag"
printf 'release=%s\ncommit=%s\nprevious_image=%s\ndata_volume=%s\nassets_volume=%s\n' "$tag" "$commit" "$old_image" "$data_volume" "$assets_volume" > "$backup/manifest"

# Temporary helper uses the OLD image; application code is never started here.
helper() {
  docker run --rm --network none --read-only --user 0:0 --cap-drop ALL --cap-add DAC_OVERRIDE --cap-add CHOWN --cap-add FOWNER --security-opt no-new-privileges:true \
    --mount "type=volume,src=$data_volume,dst=/data" \
    --mount "type=volume,src=$assets_volume,dst=/assets" \
    --mount "type=bind,src=$backup,dst=/snapshot" --entrypoint sh "$old_image" -ec "$1"
}
wait_healthy() {
  local container=$1 health state
  for ((attempt=0; attempt<90; attempt++)); do
    state=$(docker inspect -f '{{.State.Status}}' "$container")
    health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$container")
    [[ "$health" != healthy ]] || return 0
    if [[ "$state" != running || "$health" == unhealthy ]]; then
      echo "App indisponível: estado=$state, saúde=$health." >&2
      return 1
    fi
    sleep 2
  done
  echo 'O app não ficou saudável dentro de três minutos.' >&2
  return 1
}
maintenance=0 backed_up=0 switched=0 reopening=0
recover() {
  local result=$?
  trap - EXIT HUP INT TERM
  if ((result != 0 && maintenance)); then
    if ((reopening)); then
      # The new app may already have accepted public writes. Never discard them.
      echo 'Falha ao reabrir o proxy. A nova versão passou o healthcheck; dados preservados. Confira .deploy/RECOVERY_REQUIRED antes de continuar.' >&2
      exit "$result"
    fi
    echo 'Falha durante a manutenção; recuperando a instalação anterior.' >&2
    phase='recuperacao da instalacao anterior'
    set +e
    if ((switched)); then
      # Proxy stays stopped: public writes cannot race with snapshot restoration.
      dc stop app
      recovery_ok=$?
      if ((recovery_ok == 0 && backed_up)); then
        helper 'cd /snapshot; sha256sum -c SHA256SUMS && find /data /assets -mindepth 1 -maxdepth 1 -exec rm -rf -- {} + && tar -xpf data.tar -C /data && tar -xpf assets.tar -C /assets'
        recovery_ok=$?
      else
        recovery_ok=1
      fi
      if ((recovery_ok == 0)); then
        cp -p "$backup/.env.production" "$base/.env.production"
        APP_IMAGE_TAG="before-$tag" dc up -d --no-deps --no-build --pull never app
        recovery_ok=$?
      fi
    else
      dc start app
      recovery_ok=$?
    fi
    if ((recovery_ok == 0)); then
      recovered=$(dc ps -q app)
      [[ -n "$recovered" ]] && wait_healthy "$recovered"
      recovery_ok=$?
    fi
    if ((recovery_ok == 0)); then
      dc start proxy
      recovery_ok=$?
    fi
    if ((recovery_ok)); then
      printf 'Falha ao recuperar. Backup: %s\nImagem anterior: %s\n' "$backup" "$old_image" > "$base/.deploy/RECOVERY_REQUIRED"
      echo 'Recuperação incompleta. Proxy mantido parado. Consulte .deploy/RECOVERY_REQUIRED.' >&2
    else
      rm -f "$base/.deploy/RECOVERY_REQUIRED"
      echo 'Instalação anterior recuperada. O deploy falhou; arquivos da tentativa preservados.' >&2
    fi
  fi
  exit "$result"
}
trap recover EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
maintenance=1
phase='parada para manutencao'
printf 'Deploy em andamento: %s\nBackup: %s\nImagem anterior: %s\n' "$tag" "$backup" "$old_image" > "$base/.deploy/RECOVERY_REQUIRED"
echo 'Pausando proxy e aplicação para copiar dados consistentes.'
dc stop proxy app
phase='copia e verificacao dos dados'
helper 'tar -cpf /snapshot/data.tar -C /data .; tar -cpf /snapshot/assets.tar -C /assets .; tar -df /snapshot/data.tar -C /data; tar -df /snapshot/assets.tar -C /assets; cd /snapshot; sha256sum data.tar assets.tar > SHA256SUMS'
backed_up=1
switched=1
phase='inicializacao da nova versao'
APP_IMAGE_TAG="$tag" dc up -d --no-deps --no-build --pull never app
new=$(dc ps -q app)
phase='healthcheck da nova versao (ate 3 minutos)'
[[ -n "$new" ]] && wait_healthy "$new"
[[ "$(docker inspect -f '{{.Image}}' "$new")" == "$(docker image inspect -f '{{.Id}}' "$image")" ]]
# Update only the image tag; preserve all other private settings.
phase='registro da versao publicada'
temp_env=$(mktemp "$base/.env.production.deploy.XXXXXX")
awk -v tag="$tag" 'BEGIN { found=0 } /^[[:space:]]*(export[[:space:]]+)?APP_IMAGE_TAG[[:space:]]*=/ { if (!found) print "APP_IMAGE_TAG=" tag; found=1; next } { print } END { if (!found) print "APP_IMAGE_TAG=" tag }' .env.production > "$temp_env"
chmod 600 "$temp_env"
mv "$temp_env" .env.production
phase='reabertura do proxy'
reopening=1
dc start proxy
maintenance=0
[[ "$(docker inspect -f '{{.State.Running}}' "$proxy")" == true ]]
rm "$base/.deploy/RECOVERY_REQUIRED"
printf '%s\n' "$tag" > "$base/.deploy/current"
echo "Atualização concluída. Backup: $backup"
show_version "$new"
