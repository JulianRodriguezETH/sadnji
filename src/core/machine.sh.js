// What sadnji asks the machine to do, as scripts that travel over the connection. Nothing from the page is ever pasted
// into them: what changes comes as arguments that were checked before.

/** Projects: list, make, start, stop, remove. Each one is a pod with its own Linux and its own folder, /work. */
export const PODS = String.raw`
main() {
op=$1; name=$2; distro=$3; image=$4; home=$HOME/.local/share/sadnji; mkdir -p "$home"
# what Podman leaves running must not hold on to this connection, or it would never end: hence 2>&1 in all that starts something
say() { echo "@@ $1"; }; fail() { echo "$1" >&2; exit 3; }
command -v podman >/dev/null || fail "This machine has no Podman."
case $op in
list)
  mem=$(free -m | awk 'NR==2{printf "[%d,%d]",$3,$2}'); pods=$(podman pod ps --filter label=sadnji.project --format json 2>/dev/null); stats=
  podman ps -q --filter label=sadnji.project 2>/dev/null | grep -q . && stats=$(podman stats --no-stream --format json 2>/dev/null)
  printf '{"mem":%s,"pods":%s,"stats":%s}\n' "\${mem:-null}" "\${pods:-[]}" "\${stats:-[]}" ;;
make)
  podman pod exists "$name" && fail "There is already a pod called $name."
  command -v ansible-playbook >/dev/null || fail "This machine has no Ansible. In it, run: sudo dnf install ansible-core ansible-collection-containers-podman"
  loginctl enable-linger >/dev/null 2>&1 || true
  undo() { podman pod rm -f -t 0 "$name" >/dev/null 2>&1; podman volume rm "$name-work" >/dev/null 2>&1; }
  say "Getting $distro"; podman image exists "$image" || podman pull -q "$image" >/dev/null 2>&1 || fail "$distro could not be downloaded."
  say "Making the pod"; podman pod create --name "$name" --label "sadnji.project=$name" --label "sadnji.distro=$distro" >/dev/null 2>&1 || fail "The pod could not be made."
  podman run -d --init --pod "$name" --name "$name-dev" --label "sadnji.project=$name" -v "$name-work:/work" -w /work "$image" sleep infinity >/dev/null 2>&1 || { undo; fail "The pod could not start."; }
  say "Preparing it with Ansible"; cat > "$home/prepare.yml" <<'PLAY'
PLAYBOOK
PLAY
  ANSIBLE_NOCOLOR=1 ANSIBLE_RETRY_FILES_ENABLED=0 ansible-playbook -i "$name-dev," -c containers.podman.podman -e "distro=$distro" -e "bin=$(dirname "$(command -v alcance || echo /usr/bin/alcance)")" "$home/prepare.yml" > "$home/$name.log" 2>&1 || { why=$(grep -oE '"msg": "[^"]{1,200}' "$home/$name.log" | tail -1 | cut -c9-); undo; fail "Ansible could not prepare it. \${why:-Look at $home/$name.log}"; }
  say "Ready" ;;
start) podman pod start "$name" >/dev/null 2>&1 || fail "It could not start." ;;
stop) podman pod stop -t 5 "$name" >/dev/null 2>&1; [ "$(podman pod inspect -f '{{.State}}' "$name" 2>/dev/null)" != Running ] || fail "It could not stop." ;;
remove) podman pod rm -f -t 0 "$name" >/dev/null 2>&1 || fail "It could not be removed."; podman volume rm "$name-work" >/dev/null 2>&1 || true ;;
*) fail "Unknown" ;;
esac
}
main "$@" </dev/null
`.replaceAll('\\$', '$').replace('PLAYBOOK', String.raw`- hosts: all
  gather_facts: false
  tasks:
    - name: Python, which Ansible needs
      ansible.builtin.raw: >-
        if command -v dnf5 >/dev/null; then rpm -q python3-libdnf5 >/dev/null 2>&1 || { dnf5 -y -q install python3 python3-libdnf5 >/dev/null 2>&1 && echo installed; };
        elif command -v dnf >/dev/null; then command -v python3 >/dev/null || { dnf -y -q install python3 python3-dnf >/dev/null 2>&1 && echo installed; };
        else command -v python3 >/dev/null || { apt-get -qq update >/dev/null && DEBIAN_FRONTEND=noninteractive apt-get -qq -y install python3 python3-apt >/dev/null 2>&1 && echo installed; }; fi
      args: {executable: /bin/sh}
      register: python
      changed_when: "'installed' in python.stdout"
    - name: What it is
      ansible.builtin.setup: {gather_subset: min}
    - name: The usual tools
      ansible.builtin.package: {name: [git, ca-certificates, less], state: present}
    - name: tmux, so a terminal can be left and found again
      ansible.builtin.package: {name: tmux, state: present}
      ignore_errors: true
    - name: The tools of Warlock
      when: distro == 'warlock'
      block:
        - ansible.builtin.package: {name: [nmap, lynis], state: present}
        - ansible.builtin.file: {path: /usr/share/warlock, state: directory, mode: "0755"}
        - ansible.builtin.copy: {src: "{{ bin }}/{{ item }}", dest: "/usr/local/bin/{{ item }}", mode: "0755"}
          loop: [alcance, bitacora]
        - ansible.builtin.copy: {src: "/usr/share/warlock/{{ item }}", dest: /usr/share/warlock/, mode: preserve}
          loop: [lib, po]
        - ansible.builtin.file: {src: "{{ item.0 }}", dest: "/usr/local/bin/{{ item.1 }}", state: link}
          loop: [[alcance, scope], [bitacora, logbook]]`);

/** The desktop. It turns itself off ten minutes after nobody looks at it, so a window left open there is not lost at once. */
export const DESKTOP = String.raw`
scale=$1; D=$XDG_RUNTIME_DIR/sadnji; [ -n "$XDG_RUNTIME_DIR" ] || D=/tmp/sadnji-$(id -u); mkdir -p -m 700 "$D"
command -v Xvnc >/dev/null || { echo "This machine cannot show its desktop yet. In it, run: sudo dnf install tigervnc-server" >&2; exit 3; }
# Letters and window borders twice as big on a Retina screen. Borders do not grow, they come in sizes, and Warlock puts its own when it starts, so this waits for it.
# Warlock opens its roadmap once for each person, and the desktop you see in UTM may have it already: then this one opens its own.
# The brackets keep this text from finding itself, and Warlock from taking it for its roadmap
DRESS='set() { xfconf-query -c "$1" -p "$2" -n -t "$3" -s "$4" 2>/dev/null; }; set xsettings /Gdk/WindowScalingFactor int "$1"; set xfwm4 /general/use_compositing bool false
  [ "$1" = 2 ] && [ -d /usr/share/themes/Default-xhdpi/xfwm4 ] && { for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 2; [ "$(xfconf-query -c xfwm4 -p /general/theme 2>/dev/null)" = Default-xhdpi ] || set xfwm4 /general/theme string Default-xhdpi; done & }
  here() { for p in $(pgrep -u "$(id -u)" -f "$1"); do grep -qszx "DISPLAY=$DISPLAY" "/proc/$p/environ" && return 0; done; return 1; }
  pgrep -u "$(id -u)" -f "bin/warlock-hoj[a]" >/dev/null && command -v warlock-hoja >/dev/null && { for i in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 1; here "^xfdesktop" && break; done; here "bin/warlock-hoj[a]" || exec warlock-hoja >/dev/null 2>&1; } &
  exec xfce4-session'
alive() { [ -S "$D/s" ] && [ -s "$D/pid" ] && kill -0 "$(cat "$D/pid")" 2>/dev/null; }
if ! alive || [ "$(cat "$D/scale" 2>/dev/null)" != "$scale" ]; then
  [ -s "$D/pid" ] && kill "$(cat "$D/pid")" 2>/dev/null && sleep 1; rm -f "$D/s" "$D/pid"; echo "$scale" > "$D/scale"
  # its own settings, so the desktop you see in UTM keeps the ones it has: they start as a copy of those, and what belongs to Warlock is shared
  C=$HOME/.config/sadnji-desktop; mkdir -p "$C" "$HOME/.config/warlock" "$HOME/.config/xfce4"; [ -e "$C/warlock" ] || ln -s "$HOME/.config/warlock" "$C/warlock"; [ -e "$C/xfce4" ] || { cp -r "$HOME/.config/xfce4" "$C/xfce4"; P=$C/xfce4/xfconf/xfce-perchannel-xml/xfce4-panel.xml
    # Warlock dresses its bar once and leaves a mark. A copy without that bar needs it done again
    if [ ! -e "$P" ] || grep -q 'name="panel-2"' "$P"; then rm -f "$HOME/.config/warlock/barra-configurada"; fi; }
  # systemd starts the notices for the screen of the machine, not for this one. Here the first notice starts them
  N=$C/autostart/xfce4-notifyd.desktop; [ -e "$N" ] || { mkdir -p "$C/autostart"; printf '[Desktop Entry]\nType=Application\nName=Notices\nHidden=true\n' > "$N"; }
  setsid Xvnc :9 -rfbunixpath "$D/s" -rfbport -1 -SecurityTypes None -nolisten tcp -geometry 1280x740 -depth 24 -AcceptSetDesktopSize=1 -MaxDisconnectionTime=600 -desktop sadnji >"$D/x.log" 2>&1 </dev/null & echo $! > "$D/pid"
  for i in $(seq 80); do [ -S "$D/s" ] && break; sleep .1; done; [ -S "$D/s" ] || { tail -3 "$D/x.log" >&2; exit 3; }
  # this desktop has a bus of its own, and the systemd that starts the pods is on the one of the person: podman is sent there
  Q=$(command -v podman) && { mkdir -p "$C/bin"; printf '#!/bin/sh\n[ -S "$XDG_RUNTIME_DIR/bus" ] && export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"\nexec "%s" "$@"\n' "$Q" > "$C/bin/podman"; chmod 755 "$C/bin/podman"; export PATH=$C/bin:$PATH; }
  [ -r /etc/locale.conf ] && . /etc/locale.conf # the language of the machine, not the one of whoever connects
  export DISPLAY=:9 XDG_CONFIG_HOME=$C LANG=\${LANG:-en_US.UTF-8}; unset WAYLAND_DISPLAY SESSION_MANAGER LC_ALL LC_MESSAGES LANGUAGE
  setsid dbus-run-session -- bash -c "$DRESS" sadnji "$scale" >"$D/xfce.log" 2>&1 </dev/null &
fi
exec nc -U "$D/s"
`.replaceAll('\\$', '$');
