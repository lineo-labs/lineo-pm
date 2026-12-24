#!/usr/bin/env bash
# ─────────────────────────────────────────────────────────────────────────────
# claude_box.sh — Claude Code dentro un container, sul progetto montato
#
# PERCHÉ IL CONTAINER. Claude Code vuole Node >= 22 e questa macchina ne ha 18;
# gli script del progetto vogliono Python con Pillow. Nel container ci sono
# entrambi alla versione giusta, e quello che combina resta dentro la cartella
# del progetto e nient'altro.
#
# IL PROGETTO SI MONTA NELLO STESSO IDENTICO PERCORSO che ha fuori. Non è un
# vezzo: Claude chiava la memoria di progetto e la cronologia sul percorso
# assoluto della cartella — `~/.claude/projects/-home-...-Projects-collect/`.
# Montandolo su /workspace la memoria di questo progetto sparirebbe, e ogni
# sessione ripartirebbe senza sapere niente.
#
# I FILE RESTANO TUOI. Si gira con il tuo UID/GID invece che da root, quindi
# niente file di root da riprendersi con chown dopo — il problema che questo
# progetto ha già avuto con le build Flutter.
#
# LA HOME DELL'HOST NON SI TOCCA. Claude dentro il container non vede
# `~/.claude` e non ci scrive: la sua configurazione, le credenziali e la
# cronologia vivono in un VOLUME DOCKER a parte (`collect-claude-home`), che
# sopravvive alle sessioni ma non ha niente a che fare con la home di fuori. Le
# uniche cose dell'host che il container vede sono i file di questo progetto.
#
# Al primo avvio serve un accesso, perché il volume nasce vuoto — da lì in poi
# resta ricordato. Se c'è `ANTHROPIC_API_KEY` nell'ambiente viene passata e
# l'accesso non serve affatto.
#
# Usage:
#   ./claude_box.sh                    # sessione interattiva nel progetto
#   ./claude_box.sh -p "domanda"       # una domanda sola e esce
#   ./claude_box.sh --shell            # bash dentro il container, senza Claude
#   ./claude_box.sh --build            # ricostruisci l'immagine
#   ./claude_box.sh --update           # aggiorna Claude Code all'ultima versione
#   ./claude_box.sh --no-net           # nessuna rete (lettura del codice e basta)
#   ./claude_box.sh --no-clip          # niente accesso agli appunti dell'host
#
# Nessuna porta è pubblicata: i server di sviluppo si lanciano fuori dal
# container, come sempre. Dentro c'è solo la rete in uscita.
#   ./claude_box.sh --reset            # svuota il volume: Claude riparte da zero
#
# Qualunque altra opzione viene passata a `claude` così com'è.
# ─────────────────────────────────────────────────────────────────────────────
set -euo pipefail

IMAGE="collect-claude:node22"
VOLUME="collect-claude-home"
PROJECT_DIR="$(cd "$(dirname "$0")" && pwd)"
UID_H="$(id -u)"
GID_H="$(id -g)"
USER_H="$(id -un)"

# ── Dockerfile inline: un file solo da tenere in giro ────────────────────────
# Gli argomenti in più vanno a `docker build` (li usa --update).
build_image() {
  echo "▸ costruisco $IMAGE …"
  docker build "$@" -t "$IMAGE" -f - "$PROJECT_DIR" <<'DOCKERFILE'
FROM node:22-bookworm-slim

# git e ripgrep servono a Claude (cronologia e ricerca); python3-pil agli
# script delle card social; jq e curl sono per gli script del progetto.
RUN apt-get update && apt-get install -y --no-install-recommends \
      git ripgrep python3 python3-pip python3-pil \
      curl ca-certificates jq less procps unzip \
      wl-clipboard xclip \
 && rm -rf /var/lib/apt/lists/*

# CLAUDE_BUST cambia a ogni --update: senza, docker riuserebbe lo strato in
# cache e `npm install` non verrebbe rieseguito, lasciando la versione vecchia.
ARG CLAUDE_BUST=0
RUN echo "bust=$CLAUDE_BUST" >/dev/null \
 && npm install -g @anthropic-ai/claude-code@latest && npm cache clean --force

# La HOME è aperta in scrittura perché il container gira con l'UID di chi lo
# lancia, che non esiste dentro l'immagine: senza questo, npm e git non
# avrebbero dove scrivere.
RUN mkdir -p /home/dev && chmod 777 /home/dev
ENV HOME=/home/dev \
    npm_config_update_notifier=false \
    IS_SANDBOX=1

CMD ["claude"]
DOCKERFILE
  echo "▸ fatta."
}

case "${1:-}" in
  --reset)
    docker volume rm -f "$VOLUME" >/dev/null 2>&1 || true
    echo "▸ volume $VOLUME svuotato: la prossima sessione riparte da zero."
    exit 0 ;;
  --build)  build_image; exit 0 ;;
  --update)
    # --pull riprende anche node:22 aggiornata; il bust rifà npm install.
    build_image --pull --build-arg CLAUDE_BUST="$(date +%s)"
    echo "▸ Claude Code aggiornato nell'immagine."
    exit 0 ;;
esac

docker image inspect "$IMAGE" >/dev/null 2>&1 || build_image

# ── L'utente deve esistere anche dentro ──────────────────────────────────────
# Girando con --user <uid>:<gid> l'utente non è in /etc/passwd, e qualunque
# programma che chieda «chi sono» (git fra questi) fallisce. Si genera una riga
# di passwd al volo e la si monta sopra quella dell'immagine.
PASSWD_TMP="$(mktemp)"
trap 'rm -f "$PASSWD_TMP"' EXIT
getent passwd > "$PASSWD_TMP" 2>/dev/null || cp /etc/passwd "$PASSWD_TMP"
grep -q "^${USER_H}:" "$PASSWD_TMP" || \
  echo "${USER_H}:x:${UID_H}:${GID_H}:${USER_H}:/home/dev:/bin/bash" >> "$PASSWD_TMP"
sed -i "s|^${USER_H}:x:${UID_H}:${GID_H}:[^:]*:[^:]*:|${USER_H}:x:${UID_H}:${GID_H}::/home/dev:|" "$PASSWD_TMP"

# Il volume si crea da sé al primo `docker run`, ma va reso scrivibile dal tuo
# UID: Docker lo inizializza con i permessi di /home/dev nell'immagine (777),
# quindi basta che esista prima.
docker volume inspect "$VOLUME" >/dev/null 2>&1 || {
  docker volume create "$VOLUME" >/dev/null
  echo "▸ creato il volume $VOLUME (la configurazione di Claude vivrà qui dentro)"
}

ARGS=()

# RETE A PONTE, e NESSUNA PORTA PUBBLICATA.
#
# C'era `--network host`, ereditato da build_apk_fast.sh dove serviva per il
# DNS. Qui non serve: sulla rete predefinita di Docker i nomi si risolvono e
# HTTPS passa. E `host` vorrebbe dire dare al container lo stack di rete della
# macchina, cioè affacciarlo su ogni servizio in ascolto su localhost.
#
# Le porte 5173/5174/8000 erano pubblicate perché un server avviato dentro si
# aprisse nel browser di fuori. Ma i server di sviluppo girano FUORI, e una
# porta pubblicata è occupata: con Vite già in esecuzione sulla 5174, il
# container non partiva affatto — «failed to bind host port: address already in
# use». Serve solo la rete in uscita, per Wikipedia e per l'API.
#
# UNICA ECCEZIONE: `host.docker.internal`, perché Claude raggiunga l'MCP di `me`
# (me/, sull'host). Il nome punta all'IP di docker0, e lì ascolta solo `me`, se
# lo avvii: il localhost dell'host resta invisibile come prima.
NET=(--add-host=host.docker.internal:host-gateway)
# DNS PUBBLICI, SOLO PER QUESTO CONTAINER.
#
# Sul bridge Docker i nomi vengono risolti copiando il resolv.conf dell'host
# alla creazione del container. Se l'host è sulla VPN aziendale, quel file
# punta ai DNS interni (`100.102.0.1/2`): appena la VPN cade il container
# resta con DNS irraggiungibili e «non ha internet», pur avendo il routing in
# uscita. Fissando qui i resolver pubblici il container esce comunque, senza
# toccare la configurazione DNS globale di Docker.
DNS_ARGS=(--dns 1.1.1.1 --dns 8.8.8.8)
CLIP=1
# `-t` solo se c'è davvero un terminale: senza, docker rifiuta di partire
INTERACTIVE=(-i)
[ -t 0 ] && INTERACTIVE=(-it)

for a in "$@"; do
  case "$a" in
    --no-net) NET=(--network none) DNS_ARGS=() ;;   # niente rete e niente porte
    --no-clip) CLIP=0 ;;
    --shell)  ;;                      # gestito sotto
    *) ARGS+=("$a") ;;
  esac
done

# ── Appunti ──────────────────────────────────────────────────────────────────
# Il Ctrl+V di Claude Code (immagini comprese) non passa dal terminale: legge
# gli appunti con wl-paste o xclip. Nel container non c'è un display, quindi si
# monta il SOLO socket Wayland (non tutta /run/user) e, come ripiego, quello
# X11 di XWayland con il suo cookie. È un buco nell'isolamento — chi vede il
# display legge gli appunti — per questo c'è --no-clip.
DISPLAY_ARGS=()
if [ "$CLIP" = 1 ]; then
  if [ -n "${WAYLAND_DISPLAY:-}" ] && [ -S "${XDG_RUNTIME_DIR:-}/$WAYLAND_DISPLAY" ]; then
    DISPLAY_ARGS+=(-e XDG_RUNTIME_DIR=/tmp/xdg -e WAYLAND_DISPLAY="$WAYLAND_DISPLAY"
      -v "$XDG_RUNTIME_DIR/$WAYLAND_DISPLAY:/tmp/xdg/$WAYLAND_DISPLAY")
  fi
  if [ -n "${DISPLAY:-}" ] && [ -d /tmp/.X11-unix ]; then
    DISPLAY_ARGS+=(-e DISPLAY="$DISPLAY" -v /tmp/.X11-unix:/tmp/.X11-unix:ro)
    if [ -n "${XAUTHORITY:-}" ] && [ -f "$XAUTHORITY" ]; then
      DISPLAY_ARGS+=(-e XAUTHORITY=/tmp/.Xauthority -v "$XAUTHORITY:/tmp/.Xauthority:ro")
    fi
  fi
fi

CMD=(claude "${ARGS[@]+"${ARGS[@]}"}")
# Con --shell si entra in bash, e tutto quello che viene dopo va a bash: senza
# questo, `--shell -c '…'` scartava il comando ed entrava in una shell vuota.
[[ " $* " == *" --shell "* ]] && CMD=(bash "${ARGS[@]+"${ARGS[@]}"}")
# Con -p la sessione non è interattiva: -it romperebbe il redirect dell'output.
[[ " $* " == *" -p "* || " $* " == *" --print "* ]] && INTERACTIVE=()

exec docker run --rm "${INTERACTIVE[@]}" \
  ${NET[@]+"${NET[@]}"} \
  ${DNS_ARGS[@]+"${DNS_ARGS[@]}"} \
  ${DISPLAY_ARGS[@]+"${DISPLAY_ARGS[@]}"} \
  --user "${UID_H}:${GID_H}" \
  -e HOME=/home/dev \
  -e TERM="${TERM:-xterm-256color}" \
  ${ANTHROPIC_API_KEY:+-e ANTHROPIC_API_KEY} \
  ${GIT_NAME:+-e GIT_AUTHOR_NAME="$GIT_NAME" -e GIT_COMMITTER_NAME="$GIT_NAME"} \
  ${GIT_EMAIL:+-e GIT_AUTHOR_EMAIL="$GIT_EMAIL" -e GIT_COMMITTER_EMAIL="$GIT_EMAIL"} \
  -v "$PASSWD_TMP:/etc/passwd:ro" \
  -v "$PROJECT_DIR:$PROJECT_DIR" \
  -v "$VOLUME:/home/dev" \
  -w "$PROJECT_DIR" \
  "$IMAGE" \
  "${CMD[@]}"
