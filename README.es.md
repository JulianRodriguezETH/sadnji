<p align="center"><img src="docs/banner.gif" width="100%" alt="sadnji: una figura encapuchada dibujada con letras, con una capa verde y otra amarilla al viento"></p>

<h3 align="center">Claude Code y Codex construyen lo mismo por separado.<br>sadnji busca la mezcla de los dos que pase todas las pruebas.</h3>

<p align="center"><a href="https://github.com/JulianRodriguezETH/sadnji/releases/latest"><b>Descargar</b></a> &nbsp;·&nbsp; <a href="#usarlo">Usarlo</a> &nbsp;·&nbsp; <a href="#la-mezcladora">La mezcladora</a> &nbsp;·&nbsp; <a href="#warlock">Warlock</a> &nbsp;·&nbsp; <a href="README.md">English</a></p>

![La mezcladora con la única mezcla que pasa todas las pruebas](docs/mix.jpg)

## Una terminal para los dos

![El plan de Claude con tres tareas: una lista, otra devuelta con su razón y otra en espera, mientras Codex trabaja](docs/lead.jpg)

Es lo primero que ves. Dices qué quieres y **Claude dirige**: lee el proyecto, toma las decisiones y reparte el trabajo en tareas. Codex las hace una por una. Después de cada una corren tus pruebas y Claude revisa el cambio. Si algo está mal, lo devuelve con la razón, hasta dos veces, y después lo termina él. También puede cambiar las tareas que faltan si aprende algo por el camino. Si solo preguntas algo, Claude responde y ya.

El que dirige no puede editar archivos mientras decide y revisa. Él piensa y lee, y el otro escribe, así que un modelo fuerte al mando y uno rápido trabajando hacen buena pareja.

El botón junto al mensaje cambia quién dirige: Claude, Codex o **Side by side**, donde Claude va primero y Codex ve su respuesta y su cambio, corrige lo que esté mal y sigue. Empieza con `@claude` o `@codex` para hablar solo con uno. Para usar siempre solo a Claude o a Codex, cierra la terminal compartida con su ×; **Both** la trae de vuelta.

La carpeta de arriba a la derecha sigue el trabajo. Si Claude o Codex, en su propia ventana, se van a otro proyecto, la app va con ellos y con lo que enlazaste. Una shell hace lo mismo cuando entras con `cd` a otro proyecto, y si abres Claude o Codex dentro, su ventana toma el nombre de la cuenta que usa. Cada ventana dice qué cuenta es: `claude`, o `claude-b` para la que está en `~/.claude-b`. Si borras la carpeta, sale de la pantalla. Y si eliges una carpeta tú, tus ventanas van contigo: Claude se muda con su conversación.

Una conversación no se sale de la app: la flecha izquierda de Claude Code, que la manda a segundo plano, aquí está apagada. Si ya tienes una afuera, **Bring back** la trae con todo lo que se habló.

Mueve una ventana por su encabezado y cámbiale el tamaño desde la esquina. Se queda donde la pongas; **Tidy** las vuelve a ordenar todas.

Arrastra o pega una imagen o un archivo y lo ves ahí mismo, en miniatura; haz clic para verlo grande. Los dos reciben una copia, así que tu original no cambia. En una terminal de Claude sola, al pasar el mouse por `[Image #3]` se ve la imagen.

- **Tu carpeta es donde se construye.** Trabajan en el proyecto mismo, por turnos, así que ves cada cambio en el momento. Lo que tenías a medias recibe antes su propio commit, y cada turno después es otro commit.
- **Undo** deshace todo lo que hizo el último mensaje, y nunca lo que tú cambiaste después.
- Los secretos como `.env` y los archivos de claves quedan fuera de todos los commits, salvo que ya estuvieran en el historial del proyecto.
- **Cualquier cuenta.** Pulsa **Claude** o **Codex** para elegir con qué usuario trabaja. La app encuentra las de este equipo (`~/.claude`, `~/.claude-trabajo`, `~/.codex-b`…), y puedes añadir otra e iniciar sesión. Lee el nombre de la cuenta, nunca las claves.
- **Cualquier modelo.** El mismo menú elige el modelo: Fable, Opus, Sonnet o Haiku para Claude, siempre el más nuevo de cada uno, y para Codex la lista que él da para tu cuenta. También puedes escribir otro nombre. Vale para la terminal, la mezcladora y los proyectos enteros, y la app lo recuerda.
- **Nada se envía dos veces.** Cada uno recibe solo lo que no ha visto. Un mensaje a los dos gasta tokens en las dos cuentas.

## La mezcladora

Un modelo no es buen juez de su propio trabajo. Por eso los dos escriben el cambio **y** sus pruebas sin verse. Cada archivo cambiado queda como una pista:

- **Mueves el fader** de todo Claude a todo Codex. Los archivos cruzan uno por uno, y el verde y el amarillo muestran quién escribió cada línea.
- **Cada mezcla se prueba dos veces**: con las pruebas de Claude y con las de Codex.
- **Best mix** prueba hasta 32 combinaciones y deja la más pequeña que pasa todo.
- **Clash** muestra dónde chocan: las pruebas de uno que la versión del otro no pasa.
- **Blind pick** te enseña las dos versiones sin decir de quién es cada una. Eliges, y al final descubres a quién preferiste. La cuenta se guarda en tu equipo.
- **Save to my folder** une la mezcla a tu rama actual.

Mezclar es git y tu comando de pruebas, así que no gasta tokens. Hay una excepción, y es la sección que sigue.

## Cuando se contradicen

A veces ninguna mezcla puede pasar, porque uno prueba que `$15` es un precio válido y el otro prueba que no. La app lo resuelve sola:

1. Claude y Codex deciden cada punto en disputa, solo con permiso de lectura y sin saber quién escribió cada prueba. Lo que dice tu tarea pesa más que lo que ya hace el proyecto, y eso pesa más que el sentido común. Si empatan, la prueba se queda cuando la mezcla más cercana ya la pasa.
2. Las pruebas que perdieron se quitan. Si la mezcla más cercana aún falla las demás, un agente la corrige, en tres intentos como máximo.
3. Tu comando de pruebas real decide si funcionó. Si un agente borra o cambia una prueba que cuenta, su arreglo se rechaza.

**Clash** muestra entonces cada decisión con su razón, y puedes voltear cualquiera. Al guardar, la app recuerda las decisiones de ese proyecto y se las da a los dos la próxima vez. **Forget them** borra la lista.

Gasta dos llamadas cortas, más una por cada arreglo, y solo cuando ninguna mezcla pasa.

## Un proyecto entero

Déjales un proyecto entero. Arrastra su `CLAUDE.md` o `AGENTS.md` a la terminal compartida y pregunta una sola cosa: ¿es un **proyecto nuevo** o algo para **añadir** al que está abierto? Si es para añadir, es un mensaje más: trabajan sobre lo que hay y lo puedes deshacer. Si es nuevo, una barra de lava muestra cuánto va hecho, hasta llegar a 100%.

![La barra de lava en 62% en la terminal compartida, con las partes de un proyecto](docs/queue.jpg)

1. **Leen el archivo.** Si dice muy poco para construir algo bien estructurado, no se construye nada todavía: te dice qué falta y te pregunta, con respuestas sugeridas. Lo que respondas va junto con el archivo.
2. **Se divide en partes,** en orden y con su tamaño. Lo que tu proyecto ya tiene cuenta como hecho, así que la barra empieza donde va el proyecto.
3. **Claude manda y Codex construye.** Claude escribe qué tiene que ser cada parte, Codex la construye con sus pruebas encima de la anterior, y Claude lee lo que cambió y devuelve lo que esté mal. Si las pruebas no pasan y Codex no puede arreglarlas, lo hace Claude. Si tampoco, te espera. Pulsa **Claude leads** en la terminal para que mande Codex.
4. **Antes de decir 100, se lee el archivo otra vez** contra lo construido. Lo que falte se vuelve otra parte.

En tu carpeta no se mueve nada. Todo crece en una rama hasta que pulsas **Save to my folder**, que también sirve a mitad de camino. **Discard** borra la rama.

- **El porcentaje son las partes terminadas,** según su tamaño, y se mueve dentro de cada parte mientras trabajan. Solo un proyecto terminado y revisado llega a 100.
- **Cómo se prueba y se instala sale del archivo.** Si el proyecto no tiene pruebas, la primera parte las monta.
- **Si una cuenta se queda sin uso,** el otro agente termina lo que había empezado. Si ninguna tiene, la app espera a que vuelva una.
- Puedes parar en cualquier momento o cerrar la app: las partes terminadas quedan, y **Continue** sigue desde ahí.
- **Gasta lo menos posible.** El que manda solo planea y lee, y las partes pequeñas quedan en manos de sus pruebas. Las partes pequeñas y medianas usan menos razonamiento en Codex, y Sonnet cuando Claude trabaja en ellas, salvo que hayas elegido un modelo. Tus conectores no se cargan. Aun así, un proyecto entero puede usar buena parte de tu plan.
- El equipo no se duerme mientras construye, pero si cierras la tapa de un portátil sí.

## Warlock

![Warlock corriendo dentro de sadnji, con su escritorio a la izquierda y los pods a la derecha](docs/warlock.jpg)

Un Linux entero, con su escritorio, dentro de la app. Warlock es una distribución de seguridad basada en Fedora, y **Machine** es su pestaña. Crea una tuya desde cero y muestra su pantalla en vivo, igual de nítida que el resto y del tamaño de su espacio. Funcionan el ratón, el teclado, y copiar y pegar con tu Mac.

**Crear la tuya** pide un nombre, un usuario y una contraseña. sadnji baja la imagen oficial de Fedora y [vfkit](https://github.com/crc-org/vfkit), el programa pequeño que usan Podman y OpenShift Local, comprueba sus huellas, y corre adentro el instalador de Warlock. No hay que instalar nada más ni seguir pasos a mano: entre 8 y 15 minutos, según tu conexión, y 5 GB de disco para empezar. Puedes seguir trabajando, y si cierras la app a la mitad, sigue donde iba. Necesita un Mac con chip de Apple.

Hay **una sola Warlock**, no una máquina por proyecto, así que la memoria se gasta una vez. Los proyectos son sus **pods**, junto al escritorio: Linux pequeños, uno por proyecto, para que lo que se rompa en uno se quede ahí. Le pones nombre, eliges Warlock, Fedora, Red Hat, Ubuntu, Debian o AlmaLinux, y Ansible lo prepara. **Open** te da una terminal dentro, al lado de Claude y Codex, y lo que corre ahí sigue cuando cierras la ventana. Un pod quieto ocupa unos 20 MB de memoria.

- **Gratis, y tuyo.** Usa vfkit, Podman y Ansible en tu propio computador. No hay cuentas y nada sale de ahí.
- **Sin puertas abiertas.** La app entra con una llave hecha solo para esto. Ni siquiera usa la red: hay un canal entre el Mac y la máquina, y su puerto SSH queda cerrado. Tu contraseña va directo a la máquina y no se guarda.
- El escritorio se apaga solo diez minutos después de salir de la pestaña y devuelve su memoria. Los pods siguen trabajando. No tiene sonido.
- Borrar un pod, o apagar la máquina, siempre pregunta antes.

Si ya tienes una Warlock en [UTM](https://mac.getutm.app), también aparece; otras máquinas no. **Bring it into sadnji** copia su disco y la corre sin UTM, que no se vuelve a abrir; la de UTM queda como estaba. Mientras tanto, a esa sadnji llega por la red local de tu Mac, y escribes su contraseña una vez, en una terminal. Necesita unos paquetes: `sudo dnf install tigervnc-server podman ansible-core ansible-collection-containers-podman`.

## El tablero

![La lista con un proyecto abierto al lado](docs/dashboard.jpg)

Una sola lista, los mejor valorados primero: 28 proyectos de código abierto para pentest, defensa, agentes y aprendizaje, ordenados por estrellas de GitHub. Mientras está abierta se actualiza cada diez minutos. Las filas se mueven cuando cambia el orden, y los proyectos populares de los temas `pentesting` y `claude-code` entran solos. Arriba está tu semana (tokens, sesiones, hallazgos de seguridad).

- **Elige uno** y lees qué es, en palabras sencillas.
- **Link to both** lo instala si hace falta ([Homebrew](https://brew.sh) para programas, el instalador de [skills](https://github.com/vercel-labs/skills) para skills) y les explica a Claude y a Codex qué es y cómo usarlo. Desde tu siguiente mensaje los dos lo conocen, y también cualquier ventana que abras con Claude o Codex solo. La × de su nombre lo desenlaza.
- **Run it** abre una terminal con el comando escrito. Los ataques nunca arrancan solos, y los agentes tienen la instrucción de no lanzarlos: tú pulsas Enter.
- **Search GitHub** encuentra cualquier otro proyecto público, y también lo puedes enlazar.

El instalador de skills consulta las auditorías públicas de skills.sh y envía allí el nombre del skill. Estar en la lista no significa que alguien lo revisó: lee cada proyecto antes de correrlo, y prueba solo apps tuyas o con permiso.

## La seguridad es el tercer juez

Security está con candado hasta que enlaces a tu proyecto una herramienta de pentest o defensa del tablero. Si la pulsas antes, te muestra cuáles. Al enlazarla, Claude y Codex la conocen y la pueden usar.

La vista Security corre escáneres de código abierto que ya tengas instalados (Semgrep, Gitleaks, OSV-Scanner y Trivy) sobre una copia limpia de tu último commit.

- **Fix** convierte un hallazgo en un encargo: un agente lo arregla y el otro lo revisa.
- **En la mezcladora**, una mezcla que pasa sus pruebas también se escanea, y solo te avisa de lo que agrega.
- **Las llaves no entran.** La app lee dónde está una llave, nunca la llave.

**Pentest my app** abre [Shannon](https://github.com/KeygraphHQ/shannon) en una terminal. Ataca de verdad una app en ejecución, así que desde aquí solo apunta a tu propio equipo y después de que confirmes que la app es tuya y no es producción. Necesita Docker, su propia configuración y crédito de API.

## Las cuatro formas

| Forma | Qué pasa |
|---|---|
| **Mix** | Los dos construyen aparte. Se busca la mejor mezcla y tú la ajustas. |
| **Relay** | Uno construye. El otro revisa y lo devuelve hasta que pasa, o hasta que se acaban las rondas. |
| **Fuse** | Los dos construyen aparte. Uno de ellos une las dos versiones. |
| **Handoff** | Uno empieza y el otro termina sobre los mismos archivos. |

- **Cada modo en su sitio.** En la terminal compartida trabajan en tu carpeta. En la mezcladora, y mientras construyen un proyecto entero, cada agente tiene su propio worktree de git y tu carpeta no se toca. La app nunca borra un proyecto: solo las copias que hizo, y lo comprueba antes.
- **Gasta menos tokens.** El revisor solo ve lo que cambió desde la ronda anterior, los lockfiles y binarios no se envían y los registros de pruebas se recortan a los errores. Relay y Handoff son los más baratos; Mix y Fuse construyen todo dos veces, pero Mix une las versiones sin llamar a un modelo, salvo que sus pruebas se contradigan.
- **Una carpeta sin git también sirve.** Con un botón se crea el primer commit y solo se añade `.git`. Los secretos como `.env` y los archivos de más de 50 MB quedan fuera.
- **Nadie deja todo esperando.** Si un agente se queda pegado antes de empezar, se vuelve a lanzar una vez. Si se pega después, se detiene y la app te avisa.
- **Todo es local.** Usa los CLIs que ya tienes con tu sesión. No ve tus llaves ni tiene servidor.

Ten en cuenta que las pruebas corren en tu equipo con tus permisos, sobre código escrito por un agente, que los agentes parten de tu último commit y que una mezcla vale lo que valgan sus pruebas.

## Usarlo

[**Descarga la última versión**](https://github.com/JulianRodriguezETH/sadnji/releases/latest) y elige el archivo de tu equipo:

| Equipo | Archivo | La primera vez |
|---|---|---|
| Mac con Apple silicon | `mac-arm64.dmg` | Arrástrala a Aplicaciones y ábrela. Está firmada por Aeis LLC y notarizada por Apple. |
| Mac con Intel | `mac-x64.dmg` | Igual. |

sadnji es solo para Mac. Los archivos se construyen con el código de este repositorio en el Mac del autor, para firmarlos. `SHA256SUMS.txt` sirve para comprobarlos. También necesitas [git](https://git-scm.com), y [Claude Code](https://code.claude.com/docs/en/setup) y [Codex](https://github.com/openai/codex) instalados y con la sesión iniciada. La app puede instalar los dos si tienes [Node](https://nodejs.org).

Se hizo y se usa en un Mac con Apple silicon, y cada versión se abre y se revisa ahí antes de salir. La de Intel todavía no se ha probado en uno real: si algo falla, abre un issue.

### Desde el código

```sh
git clone https://github.com/JulianRodriguezETH/sadnji.git
cd sadnji
npm install
npm start
```

En Mac puedes hacer doble clic en `install.command`: arma la app en tu propio equipo, la pone en Aplicaciones y la abre.

Licencia MIT. Proyecto independiente, sin relación con Anthropic ni OpenAI. El escritorio de **Machine** lo dibuja [noVNC](https://github.com/novnc/noVNC), con licencia MPL 2.0, y la máquina corre con [vfkit](https://github.com/crc-org/vfkit), con licencia Apache 2.0. Warlock también es Apache 2.0; viene dentro de las descargas, no en este repositorio.
