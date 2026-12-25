#!/bin/bash
# Virtual machines for the host drill: each has a kernel, a disk, a network and
# a Docker of its own. Needs /dev/kvm, qemu, cloud-image-utils and, in $DRILL,
# the Ubuntu cloud image as base.img. The host drill workflow uses it.
#
#   machine.sh start NAME WEB-PORT SSH-PORT [CLOCK]   power on a new machine; CLOCK
#                                                     sets its hardware clock (UTC)
#   machine.sh send NAME DIR...                       copy directories to its /work
#   machine.sh run NAME COMMAND...                    run a command in it as root
#   machine.sh boot-id NAME                           the running kernel's boot id
#   machine.sh destroy NAME                           shut it down and delete its disk
set -euo pipefail
: "${DRILL:?a directory with base.img and room for the disks}"
EVIDENCE=${EVIDENCE:-/work/evidence}
MEMORY=${MEMORY:-10G}
CPUS=${CPUS:-4}
DISK=${DISK:-80G}

connect() {
  local name=$1
  shift
  ssh -i "$DRILL/key" -p "$(cat "$DRILL/$name.ssh")" -o ConnectTimeout=5 -o LogLevel=ERROR \
    -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$DRILL/$name.known" \
    -o ServerAliveInterval=15 -o ServerAliveCountMax=8 ubuntu@127.0.0.1 "$@"
}

start() {
  local name=$1 web=$2 ssh=$3 clock=${4:-utc}
  [ -f "$DRILL/key" ] || ssh-keygen -q -t ed25519 -N '' -C host-drill -f "$DRILL/key"
  echo "$ssh" > "$DRILL/$name.ssh"
  printf '#cloud-config\nhostname: %s\nssh_authorized_keys:\n  - %s\n' "$name" "$(cat "$DRILL/key.pub")" > "$DRILL/user-data"
  printf 'instance-id: %s\nlocal-hostname: %s\n' "$name" "$name" > "$DRILL/meta-data"
  cloud-localds "$DRILL/$name-seed.img" "$DRILL/user-data" "$DRILL/meta-data"
  qemu-img create -q -f qcow2 -b "$DRILL/base.img" -F qcow2 "$DRILL/$name.qcow2" "$DISK"
  qemu-system-x86_64 -name "$name" -machine q35,accel=kvm -cpu host -smp "$CPUS" -m "$MEMORY" \
    -drive "file=$DRILL/$name.qcow2,if=virtio,format=qcow2,discard=unmap" \
    -drive "file=$DRILL/$name-seed.img,if=virtio,format=raw,readonly=on" \
    -nic "user,model=virtio-net-pci,ipv6=off,hostfwd=tcp:127.0.0.1:$ssh-:22,hostfwd=tcp:127.0.0.1:$web-:8080" \
    -rtc "base=$clock,clock=host" -display none -serial "file:$EVIDENCE/$name-console.log" \
    -pidfile "$DRILL/$name.pid" -daemonize
  for _ in $(seq 1 90); do
    if connect "$name" true 2> /dev/null; then
      # 2 means that it finished with a warning
      connect "$name" cloud-init status --wait > /dev/null || [ $? = 2 ]
      # shellcheck disable=SC2016
      connect "$name" 'echo "$(hostname): $(. /etc/os-release; echo "$PRETTY_NAME"), kernel $(uname -r), $(systemd-detect-virt), $(nproc) CPUs, $(free -h | awk "/^Mem/{print \$2}"), clock $(date -u +%FT%TZ)"'
      return
    fi
    sleep 2
  done
  echo "$name did not answer on SSH" >&2
  tail -n 40 "$EVIDENCE/$name-console.log" >&2
  return 1
}

destroy() {
  local name=$1 pid
  pid=$(cat "$DRILL/$name.pid")
  connect "$name" sudo systemctl poweroff || true
  for _ in $(seq 1 90); do
    kill -0 "$pid" 2> /dev/null || break
    sleep 2
  done
  if kill -0 "$pid" 2> /dev/null; then
    echo "$name did not shut down; switching it off" >&2
    kill "$pid"
  fi
  rm -f "${DRILL:?}/${name:?}.qcow2" "${DRILL:?}/${name:?}-seed.img"
  echo "$name is off and its disk is deleted"
}

command=${1:?command}
name=${2:?name of the machine}
shift 2
case $command in
  start) start "$name" "$@" ;;
  send)
    for dir in "$@"; do
      tar -C "$(dirname "$dir")" -cf - "$(basename "$dir")" \
        | connect "$name" 'sudo mkdir -p /work && sudo tar -C /work --no-same-owner -xf -'
    done
    ;;
  run) connect "$name" "sudo $(printf '%q ' "$@")" ;;
  boot-id) connect "$name" cat /proc/sys/kernel/random/boot_id ;;
  destroy) destroy "$name" ;;
  *) echo "unknown command: $command" >&2; exit 64 ;;
esac
