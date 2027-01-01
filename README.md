<p align="center"><img src="docs/banner.gif" width="100%" alt="sadnji: a hooded figure drawn in letters, with a green cape and a yellow one moving in the wind"></p>

<h3 align="center">Claude Code and Codex build the same thing apart.<br>sadnji looks for the mix of both that passes every test.</h3>

<p align="center"><a href="https://github.com/JulianRodriguezETH/sadnji/releases/latest"><b>Download</b></a> &nbsp;·&nbsp; <a href="#get-it">Get it</a> &nbsp;·&nbsp; <a href="#the-mixer">The mixer</a> &nbsp;·&nbsp; <a href="#one-terminal-for-both">One terminal</a> &nbsp;·&nbsp; <a href="#warlock">Warlock</a> &nbsp;·&nbsp; <a href="#security-is-the-third-judge">Security</a> &nbsp;·&nbsp; <a href="README.es.md">Español</a></p>

![The mixer after finding the one blend that passes every test](docs/mix.jpg)

## One terminal for both

![Claude's plan with three tasks: one done, one sent back with the reason, one waiting, and Codex working](docs/lead.jpg)

It is the first thing you see. Say what you want, and **Claude leads**: it reads the project, makes the decisions and splits the work into tasks. Codex does them one at a time. After each one your tests run and Claude checks the change. If something is wrong it goes back with the reason, up to twice, and then Claude finishes it itself. It may also change the tasks that are left when it learns something on the way. If you only ask a question, Claude just answers.

The one in charge cannot edit files while it decides and checks. It thinks and reads, and the other one writes, so a strong model in charge and a fast one at work is a good pair.

The button next to the message changes who leads: Claude, Codex, or **Side by side**, where Claude goes first and Codex sees the answer and the change, fixes what is wrong and carries on. Start a message with `@claude` or `@codex` to talk to only one. To use Claude or Codex alone all the time, close the shared terminal with its ×; **Both** brings it back.

The folder at the top right follows the work. If Claude or Codex, in a window of their own, go to another project, the app goes there with what you linked. A shell does the same when you `cd` into another project, and if you start Claude or Codex inside it, its window takes the name of the account it uses. Every window says which account it is: `claude`, or `claude-b` for the one in `~/.claude-b`. If you delete the folder, it leaves the screen. And if you choose a folder yourself, your windows come too: Claude moves there with its conversation.

A conversation stays inside the app: the left arrow of Claude Code, which sends it to the background, is off here. If you already have one outside, **Bring back** brings it in with everything that was said.

Move a window by its header and make it bigger from its corner. It stays where you put it; **Tidy** puts them all back in order.

Drop or paste a picture or a file and you see it right there; click to see it big. Both get a copy, so your original stays as it was. In a terminal with Claude alone, point at `[Image #3]` and the picture comes up.

- **Your folder is where things get built.** They work in the project itself, taking turns, so you see every change as it happens. What you had half done gets a commit of its own first, and every turn after that is a commit too.
- **Undo** takes back everything the last message did, and never what you changed after it.
- Secrets such as `.env` and key files are left out of every commit, unless they were already in the project's history.
- **Any account.** Click **Claude** or **Codex** to choose which login it uses. The app finds the ones on this computer (`~/.claude`, `~/.claude-work`, `~/.codex-b`…), and you can add another and sign in. It reads the account name, never the keys.
- **Any model.** The same menu chooses the model: Fable, Opus, Sonnet or Haiku for Claude, always the newest of each, and for Codex the list it gives for your account. You can also write another name. The choice is used in the terminal, the mixer and whole projects, and is remembered.
- **Nothing is sent twice.** Each one gets only what it has not seen yet. A message to both costs tokens on both accounts.

## The mixer

A model is a poor judge of its own work. So both agents write the change **and** the tests for it, without seeing each other. The mixer then treats every changed file as a track:

- **Slide the fader** from all Claude to all Codex. Files cross over one at a time, and green and yellow show who wrote each line. If both edited different parts of one file, git can keep both.
- **Every blend is tested twice**, once against Claude's tests and once against Codex's. Two lamps tell you which ones hold.
- **Best mix** tries up to 32 combinations and keeps the smallest one that passes everything. Sometimes neither version passes alone and one blend of the two does.
- **Clash** shows where they disagree: the tests from one that the other's version does not pass.
- **Blind pick** shows both versions without saying who wrote them. You choose, and find out at the end whose work you prefer. The count stays on your computer.
- **Save to my folder** merges the mix into your current branch.

Mixing is git and your own test command, so it costs no tokens. There is one exception, and it is the next section.

## When they contradict each other

Sometimes no blend can pass, because one agent tests that `$15` is a valid price and the other tests that it is not. The app settles that by itself:

1. Claude and Codex each rule on every point in dispute, with read access only and without being told who wrote which test. The wording of your task weighs more than what the project already does, and that weighs more than common sense. On a tie, the test stays if the closest blend already passes it.
2. Tests that lost are taken out. If the closest blend still fails the rest, one agent fixes it, in up to three tries.
3. Your real test command decides whether it worked. An agent that deletes or changes a test that counts is turned down.

**Clash** then lists every ruling with its reason, and you can flip any of them. When you save, the app remembers the rulings for that project and gives them to both agents next time. **Forget them** clears the list.

This takes two short calls, plus one for each fix, and only when no blend passes.

## A whole project

Leave them a whole project. Drop its `CLAUDE.md` or `AGENTS.md` in the shared terminal and it asks one thing: is it a **new project**, or something to **add** to the one that is open? Added, it is one more message: they work on what is there and you can undo it. New, a bar of lava shows how much of it is done, up to 100%.

![The bar of lava at 62% in the shared terminal, with the parts of a project](docs/queue.jpg)

1. **They read the file.** If it says too little to build something well structured, nothing is built yet: it tells you what is missing and asks, with suggested answers. What you answer goes along with the file.
2. **It becomes parts,** in order and with their size. What your project already has counts as done, so the bar starts where the project is.
3. **Claude is in charge and Codex builds.** Claude writes what each part has to be, Codex builds it with its tests on top of the one before, and Claude reads what changed and sends back what is wrong. If the tests do not pass and Codex cannot fix them, Claude does it. If that fails too, it waits for you. Press **Claude leads** in the terminal to put Codex in charge instead.
4. **Before saying 100, the file is read once more** against what was built. What is missing becomes another part.

Nothing in your folder moves. It all grows on one branch until you press **Save to my folder**, which you can also do halfway. **Discard** deletes the branch.

- **The percentage is the parts that are done,** weighed by size, and it moves inside a part as the agents work. Only a project that is finished and checked gets to 100.
- **How it is tested and installed is worked out from the file.** In a project without tests, the first part sets them up.
- **If an account runs out of usage,** the other agent finishes what it had begun. If both are out, the app waits until one is back.
- You can stop at any moment or quit the app: the finished parts stay, and **Continue** goes on from there.
- **It spends as little as it can.** The one in charge only plans and reads, and small parts are left to their tests. Small and medium parts use less reasoning in Codex, and Sonnet when Claude works on them, unless you chose a model. Your connectors are not loaded. A whole project can still use a good part of your plan.
- Your computer stays awake while it builds, but closing the lid of a laptop still puts it to sleep.

## Warlock

![Warlock running inside sadnji, with its desktop on the left and the pods on the right](docs/warlock.jpg)

A whole Linux, with its desktop, inside the app. Warlock is a security distribution based on Fedora, and **Machine** is its tab. It makes one of your own from nothing and shows its screen live, as sharp as the rest and as big as its place. The mouse, the keyboard, and copy and paste with your Mac all work.

**Making your own** takes a name, a user and a password. sadnji downloads Fedora's official image and [vfkit](https://github.com/crc-org/vfkit), the small program Podman and OpenShift Local use, checks their fingerprints, and runs Warlock's installer inside. There is nothing else to install and no steps by hand: between 8 and 15 minutes, depending on your connection, and 5 GB of disk to begin with. You can go on working, and if you close the app halfway it picks up where it was. It needs a Mac with an Apple chip.

There is **one Warlock**, not one machine per project, so memory is spent once. The projects are its **pods**, next to the desktop: small Linux systems, one per project, so what breaks in one stays in it. Give it a name, choose Warlock, Fedora, Red Hat, Ubuntu, Debian or AlmaLinux, and Ansible prepares it. **Open** gives you a terminal in it, next to Claude and Codex, and what runs there keeps running when you close the window. An idle pod takes about 20 MB of memory.

- **Free, and yours.** It uses vfkit, Podman and Ansible on your own computer. There is no account and nothing leaves it.
- **No open doors.** The app comes in with a key made only for this. It does not even use the network: there is a channel between the Mac and the machine, and its SSH port is closed. Your password goes straight into the machine and is not kept.
- The desktop turns itself off ten minutes after you leave the tab, and gives back its memory. Pods keep working. There is no sound.
- Removing a pod, or turning the machine off, always asks first.

If you already have a Warlock in [UTM](https://mac.getutm.app), it shows up too; other machines do not. **Bring it into sadnji** copies its disk and runs it without UTM, which does not open again; the one in UTM stays as it was. Until then, sadnji reaches that one over the local network of your Mac, and you type its password once, in a terminal. It needs a few packages: `sudo dnf install tigervnc-server podman ansible-core ansible-collection-containers-podman`.

## The dashboard

![The ranking with one project open beside it](docs/dashboard.jpg)

One list, best rated first: 28 open source projects for pentest, defense, agents and learning, ranked by GitHub stars. While it is open, the list is refreshed from GitHub every ten minutes. Rows move when the ranking changes, and popular projects on the topics `pentesting` and `claude-code` join on their own. Your week (tokens, sessions, security findings) sits on top.

- **Pick one** to read what it is in plain words.
- **Link to both** installs it if it has to ([Homebrew](https://brew.sh) for programs, the [skills](https://github.com/vercel-labs/skills) installer for skills) and tells Claude and Codex what it is and how to use it. From your next message on, both know it, and so does any window you open with Claude or Codex alone. The × on its name unlinks it.
- **Run it** opens a terminal with the command typed. Attacks never start by themselves, and the agents are told not to start them: you press Enter.
- **Scan** and **Pentest my app** are already part of the app, see below.
- **Search GitHub** finds any other public project, and you can link that too.

The skills installer checks public audits on skills.sh and sends the name of the skill there. Being on this list is not a review. Read a project before you run it, and only test apps you own or have permission to test.

## Security is the third judge

Security stays locked until you link one pentest or defence tool from the dashboard to your project. Press it before that and it shows which ones. Once linked, Claude and Codex know the tool and can use it.

![Security locked: the list shows only the tools that open it](docs/locked.jpg)

Code that works can still open a hole. The Security view runs open source scanners you already have on a clean copy of your last commit:

| Scanner | Looks for |
|---|---|
| [Semgrep](https://github.com/semgrep/semgrep) | Bugs in your code |
| [Gitleaks](https://github.com/gitleaks/gitleaks) | Keys left in files |
| [OSV-Scanner](https://github.com/google/osv-scanner) | Vulnerable packages |
| [Trivy](https://github.com/aquasecurity/trivy) | Packages and setup |

![Four findings, each with a Fix button](docs/security.jpg)

- **Fix** turns a finding into a job: one agent fixes it, the other checks.
- **In the mixer**, a blend that passes its tests is scanned too, and you are told only about what it adds.
- **Secrets stay out.** The app reads where a key is, never the key.

**Pentest my app** opens [Shannon](https://github.com/KeygraphHQ/shannon) in a terminal. It attacks a running app for real, so this app only points it at your own computer (`localhost`, `*.localhost`, `*.test`) and only after you confirm the app is yours and not production. It needs Docker, its own setup and API credit. Shannon is a separate program under AGPL-3.0 and none of it ships here.

## Four ways to work

Drag the cables to change who does what. The sentence at the top always says what will happen.

| Way | What happens |
|---|---|
| **Mix** | Both build apart. The best mix is found, and you can adjust it. |
| **Relay** | One builds. The other reviews and sends it back until it passes, or the rounds run out. |
| **Fuse** | Both build apart. One of them merges both versions. |
| **Handoff** | One starts, the other finishes on the same files. |

![The Mixer while both are building](docs/patch.jpg)

## Your files stay yours

- In the shared terminal they work in your folder. In the mixer, and while they build a whole project, every agent works in its own git worktree, and your folder is not touched.
- The app never deletes a project. It only deletes the copies it made, and it checks which is which before it does.
- Reviewers get read access only. The app never turns off either CLI's own permissions or sandbox.
- A folder without git works too: one press gives it a first commit, and nothing but `.git` is added to it. Secrets such as `.env` and files over 50 MB are left out.
- An agent that goes silent does not hold everything up. If it hangs before doing any work it is started once more, and if it hangs later it is stopped and the app says so.
- It uses the CLIs you already have, signed in the way you already are. It never sees your keys and has no server. It uploads nothing by itself: that is between you and Claude or Codex, or a command in a shell. The one request it makes by itself is to GitHub, for the star counts in the dashboard, at most every ten minutes and only while it is open. Semgrep downloads its rules from its own registry.

Some limits to know about. Tests run on your machine with your permissions, on code an agent wrote. A mix is only as good as its tests: passing means no test failed, not that nothing is wrong. To run tests, the app copies `node_modules`, `.venv` or `vendor` from your folder into a temporary one. And the agents start from your last commit, so uncommitted work is not included.

## Built to spend fewer tokens

Two models cost more than one, so the app is careful about what it sends:

- After the first round, a reviewer sees its open points and what changed since, not the whole diff again.
- Lockfiles, build output and binary files are named, not sent. Very long files are shortened, with a note on where to read the rest.
- Test logs are cut down to the failures and the end.
- Claude reviewers start without MCP servers.
- A run stops as soon as the reviewer approves.

Relay and Handoff are the cheapest. Mix and Fuse build everything twice, but Mix then combines the two without calling a model, unless their tests contradict each other.

## The figure

The hooded figure is drawn in letters by a small shader, and it is also a status light. The wind in its capes is how busy things are, the green cape lights up with Claude, the yellow one with Codex, and it flares when something passes. It is an original character. `art/figure/` has the code that models it.

## Also inside

- **Plain terminals.** Claude, Codex or a shell on their own, next to the shared one.
- **Usage.** Tokens per day from both CLIs, read from logs on your computer, and your recent sessions with a button to continue each one.

## Get it

[**Download the latest version**](https://github.com/JulianRodriguezETH/sadnji/releases/latest) and pick the file for your computer:

| Computer | File | The first time |
|---|---|---|
| Mac with Apple silicon | `mac-arm64.dmg` | Drag it to Applications and open it. It is signed by Aeis LLC and notarized by Apple. |
| Mac with Intel | `mac-x64.dmg` | The same. |

sadnji is for Mac only. The files are built from the code in this repository on the author's Mac, to sign them. `SHA256SUMS.txt` lets you check them. You also need [git](https://git-scm.com), and [Claude Code](https://code.claude.com/docs/en/setup) and [Codex](https://github.com/openai/codex) installed and signed in. The app can install both for you if you have [Node](https://nodejs.org).

It was built and is used on a Mac with Apple silicon, and every version is opened and checked there before it goes out. The Intel version has not been tried on a real one yet, so please open an issue if something fails.

### From the code

You need [Node 22+](https://nodejs.org) and git.

```sh
git clone https://github.com/JulianRodriguezETH/sadnji.git
cd sadnji
npm install
npm start
```

On a Mac you can double-click `install.command` instead. It makes the app on your own computer, puts it in Applications and opens it.

## Work on it

```sh
npm test          # the engine, with fake CLIs and real git
npm run test:app  # drives the real desktop app
npm run measure   # the app with a frame counter in the corner
npm run web       # the demo as one HTML file in web/
npm run dist      # installers in release/
npm run test:packaged -- <program>   # opens a packaged app and checks it
```

`src/core` turns cables into steps and runs them, `src/core/mixer.js` does the mixing and `src/core/court.js` counts the rulings. `src/ui` is the interface. `src/main.js` joins both. `art/` holds the programs that make the background, the figure and the app icon. The mixer's frame, its knob, the round run button and the small red icons were drawn with Kling AI from briefs written for this app, then cut or traced by the scripts there.

## License

MIT. An independent project, not affiliated with Anthropic or OpenAI. Fonts: Turret Road, Tomorrow, Michroma, VT323 and JetBrains Mono, under the SIL Open Font License. The desktop in **Machine** is drawn by [noVNC](https://github.com/novnc/noVNC), under the MPL 2.0, and the machine runs on [vfkit](https://github.com/crc-org/vfkit), under the Apache License 2.0. Warlock is under the Apache License 2.0 too; it comes inside the downloads, not in this repository.
