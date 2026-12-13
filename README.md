# Shell Lab

**Practise Linux commands in your browser. Nothing to install, nothing on your computer is changed, and it works offline.**

**[Open Shell Lab](https://ashimmahapatro-dot.github.io/shell-lab/)**

Shell Lab is a practice terminal for people preparing for RHEL Linux interviews or learning the command line. You type real commands into a sandbox: a pretend RHEL machine that lives only in your browser tab. You can create users, change permissions, compress files, write scripts, and break things freely. Reload the page and everything resets.

---

## Who it is for

- **Interview candidates** who want to practise RHEL admin commands and answer mock interview questions.
- **Beginners** who want to try commands without a Linux machine or a virtual machine.
- **Learners** following Linux class notes who want to see what each command actually does.

## Start in one minute

1. Open **[Shell Lab](https://ashimmahapatro-dot.github.io/shell-lab/)**.
2. Read the **Guide** tab. It opens first and explains everything on one page.
3. Click in the black terminal and type a command, for example:

   ```
   ls -l
   grep ERROR app.log | wc -l
   useradd asha
   id asha
   ```

4. Press **Enter** to run it.

You are logged in as `root` in `/root`. A few sample files are ready to use: `app.log`, `users.txt`, `notes.txt` and `check.sh`.

## Use it offline and on your phone

Open Shell Lab once while you're online. Your browser saves the whole app, so after that it opens and works with no internet: the terminal, missions and all interview questions.

To get it as an app on your home screen:

- **Android (Chrome):** open the site, tap the **⋮** menu, then **Add to Home screen** or **Install app**.
- **iPhone or iPad (Safari):** open the site, tap **Share**, then **Add to Home Screen**.
- **Computer (Chrome or Edge):** click the install icon at the right of the address bar.

It then opens in its own window, like any other app. When a new version is published, it updates itself the next time you open it online.

## The four tabs

| Tab | What you do there |
|---|---|
| **Guide** | Read how the lab works, try sample commands with one click, and run an example script. |
| **Missions** | Follow 6 small tasks, such as "Count the errors" or "Shared project folder". Each one is checked automatically from the files you create. |
| **Commands** | Search the command list. Click a command to load its example into the terminal. Each entry shows what it does and its notes page. |
| **Interview** | Answer 125 mock interview questions. Filter by question type or by topic, or press **Random question**. |

## Mock interview questions

There are **125 questions** in three styles:

| Style | Count | How it works |
|---|---|---|
| Multiple choice | 67 | Pick one of three answers. |
| True or false | 27 | Decide whether a statement is correct. |
| Type the command | 31 | Type a real command. It runs in a fresh sandbox, and the result is checked. |

Every answer shows a short explanation and the notes page it comes from. Where the notes contain a known mistake, the explanation says so.

**Topics:** system basics, processes, directories, files, redirection, logs, users, groups, shells, permissions, ACL, links and inodes, archives, disks and swap, LVM, packages, sudo, find, grep, vim, SSH and runlevels.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Enter` | Run the command |
| `Tab` | Complete a command name |
| `↑` / `↓` | Go back through earlier commands |
| `Ctrl` + `L` or `clear` | Clear the screen |

## What works

**These commands really change the sandbox:**

- **Files and folders:** `ls`, `cd`, `pwd`, `cat`, `tac`, `touch`, `mkdir`, `cp`, `mv`, `rm`, `ln`, `ln -s`, `stat`, `du`, `df`, `find`
- **Text:** `echo`, `grep` (`-i`, `-v`, `-n`, `-c`, `-w`, `-E`), `egrep`, `wc`, `sort`, `uniq`, `head`, `tail`, `cut`, `rev`, `more`
- **Pipes and redirection:** `|`, `>`, `>>`, `$?`, `;`
- **Users and groups:** `useradd`, `usermod`, `userdel`, `passwd`, `groupadd`, `gpasswd`, `id`, `groups`, `getent`, `su`
- **Permissions:** `chmod` (numbers and letters, including sticky, setgid and setuid bits), `chown`, `chgrp`, `umask`, `chattr`, `lsattr`
- **Archives:** `tar`, `gzip`, `gunzip`, `zcat`, `zip`, `unzip`
- **System info:** `whoami`, `who`, `last`, `uname`, `hostname`, `uptime`, `date`, `free`, `ps`, `kill`, `history`

**Shell scripting works too:** `if` / `elif` / `else`, `for` and `while` loops, variables, `$1` arguments, `$(command)`, `$((maths))`, `test` and `[ ]`, and `read`. Try this:

```
echo 'for name in ravi asha; do echo "hello $name"; done' > hi.sh
chmod +x hi.sh
./hi.sh
```

**These commands print example output but change nothing,** because they need real hardware, a network or system services: `yum`, `dnf`, `rpm`, `systemctl`, `service`, `fdisk`, `mkfs`, `mount`, `lvcreate` and the other LVM commands, `ssh`, `scp`, `rsync`, `ping`, `ip`, `ifconfig`, `getenforce` and `setenforce`. They still help you learn the syntax and what the output looks like.

## Known limits

- `vi` and `vim` open no editor. They only print a message.
- `tail -f` does not follow a file live.
- `fdisk` and `chage` do not ask questions interactively.
- Anything you do is lost when you reload the page.
- The very first visit needs the internet. Offline use starts after that.
- Notes page numbers come from a research index of the notes. Not all of them have been checked against the notes PDF yet, so confirm before relying on a page number.

## Run it on your own computer

You need [Node.js](https://nodejs.org/) 18 or newer.

```bash
git clone https://github.com/ashimmahapatro-dot/shell-lab.git
cd shell-lab
npm install
npm run dev
```

Then open the address it prints (usually `http://localhost:5173/shell-lab/`).

| Command | What it does |
|---|---|
| `npm run dev` | Start the app with live reload |
| `npm test` | Run the automated tests |
| `npm run build` | Check types and build the site into `dist/` |
| `npm run preview` | Serve the built site locally |

## How it is built

Shell Lab is a React and TypeScript app built with Vite. The "Linux machine" is a small engine written in TypeScript. It has no server and no real shell.

| File | Role |
|---|---|
| `src/engine/fs.ts` | Pretend filesystem: files, folders, links, owners, permissions and inodes |
| `src/engine/accounts.ts` | Users and groups |
| `src/engine/shell.ts` | Reads each command line and runs commands, pipes, redirection and scripts |
| `src/engine/archive.ts` | tar, gzip and zip support |
| `src/engine/seed.ts` | The starting machine: sample files, users and logs |
| `src/missions.ts` | Guided missions and their automatic checks |
| `src/questions.ts` | Mock interview question bank |
| `src/catalog.ts` | Command reference shown in the Commands tab |
| `src/App.tsx`, `src/styles.css` | The page layout and design |
| `vite.config.ts` | Build settings, including the offline app (PWA) setup |
| `public/` | App icons for the home screen and browser tab |

Every push to `main` runs the tests, builds the site and publishes it to GitHub Pages (see `.github/workflows/deploy.yml`).

## Feedback

Found a command that behaves differently from real RHEL, or a wrong answer? Please [open an issue](https://github.com/ashimmahapatro-dot/shell-lab/issues) with the command you typed and what you expected.
