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
| **Interview** | Answer 458 mock interview questions on 31 topics. Filter by question type or by topic, or press **Random question**. |

## Mock interview questions

There are **458 questions** in three styles:

| Style | Count | How it works |
|---|---|---|
| Multiple choice | 273 | Pick one answer. |
| True or false | 63 | Decide whether a statement is correct. |
| Type the command | 122 | Type a command. Commands the sandbox really runs are checked by their result; simulated ones, such as LVM or yum, are checked against the accepted forms. |

Every answer shows a short explanation and the notes page it comes from. Where the notes contain a known mistake, the explanation says so.

**When your command is wrong,** the panel shows the correct command and the first word where yours differs. The correct command also runs in the terminal, in a fresh sandbox, so you can see its output. Press `↑` in the terminal to use it again.

**Topics (31, each with 11 or more questions):** system basics, processes, directories, directory layout, files, wildcards, redirection and streams, sorting and duplicates, logs and logins, users, groups, shells and startup files, permissions and umask, ACL, file attributes, links and inodes, archives, remote copy (scp, rsync), SSH, disks, mount and swap, LVM, packages, services and cron, sudo, find, grep, vim, runlevels and boot, FTP and NFS, SELinux and firewall, and shell scripting.

## Mistyped commands

When a command is not found, the terminal looks for the closest real command. For example, `sl -l` becomes `ls -l` and `mkdri jj` becomes `mkdir jj`. It shows the correction and runs it. It also knows wrong forms from the notes and gives the right one with the notes page: `zcat file.zip` becomes `unzip -p file.zip`, and `grep error dmesg` becomes `dmesg | grep -i error`. For a command that works but is risky, such as `usermod -G` without `-a`, it only shows a tip.

Untick **Run corrected commands automatically** under the terminal to get a **Run it** button instead. A corrected command is never corrected again, and scripts are never corrected.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Enter` | Run the command |
| `Tab` | Complete a command name |
| `↑` / `↓` | Go back through earlier commands |
| `Ctrl` + `L` or `clear` | Clear the screen |

## What works

**These commands really change the sandbox:**

- **Files and folders:** `ls`, `cd`, `pwd`, `cat` (`-n`), `tac`, `touch`, `mkdir`, `cp`, `mv`, `rm`, `ln`, `ln -s`, `readlink`, `stat`, `du`, `df`, `find` (`-name`, `-iname`, `-type`, `-empty`, `-size`, `-perm`, `-user`, `-group`, `-mtime`)
- **Wildcards:** `*`, `?`, `[13]`, `[0-9]`, `[a-z]`
- **Text:** `echo`, `grep` (`-i`, `-v`, `-n`, `-c`, `-w`, `-E`, `-l`, `-r`, `-A`, `-B`, `-C`), `egrep`, `wc`, `sort` (`-n`, `-r`, `-u`, `-k`), `uniq` (`-c`, `-d`, `-u`), `head`, `tail`, `cut`, `rev`, `more`
- **Pipes and redirection:** `|`, `>`, `>>`, `2>`, `&>`, `/dev/null`, `$?`, `;`
- **Users and groups:** `useradd` (`-G`, `-s`), `usermod` (`-aG`, `-G`, `-g`, `-u`, `-c`, `-d`, `-s`), `userdel`, `passwd` (`-l`, `-u`), `chage` (`-l`, `-E`, `-M`), `groupadd`, `groupmod -g`, `groupdel`, `gpasswd -d`, `id`, `groups`, `getent`, `su`. `/etc/passwd`, `/etc/group` and `/etc/shadow` follow every change (the lab stores no real password hashes).
- **Permissions:** `chmod` (numbers and letters, including sticky, setgid and setuid bits), `chown`, `chgrp`, `umask`, `chattr` (`+i`, `+a`), `lsattr`, `setfacl`, `getfacl`
- **Archives:** `tar`, `gzip`, `gunzip`, `zcat`, `zip`, `unzip`
- **System info:** `whoami`, `who` (`-r`), `last`, `uname`, `hostname`, `uptime`, `date`, `free`, `ps`, `kill`, `history`
- **Services:** `systemctl enable`, `disable`, `is-enabled`, `get-default` and `set-default` remember their state.

**Shell scripting works too:** `if` / `elif` / `else`, `for` and `while` loops, variables, `$1` arguments, `$(command)`, `$((maths))`, `test` and `[ ]`, and `read`. Try this:

```
echo 'for name in ravi asha; do echo "hello $name"; done' > hi.sh
chmod +x hi.sh
./hi.sh
```

**These commands print example output but change nothing,** because they need real hardware, a network or system services: `yum`, `dnf`, `rpm`, `systemctl start` and `stop`, `service`, `fdisk`, `mkfs`, `mount`, `lvcreate` and the other LVM commands, `ssh`, `scp`, `rsync`, `ping`, `ip`, `ifconfig`, `getenforce` and `setenforce`. They still help you learn the syntax and what the output looks like.

## Known limits

- `vi` and `vim` open no editor. They only print a message.
- `tail -f` does not follow a file live.
- `fdisk` and `chage` (without options) do not ask questions interactively.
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
| `src/questions/` | Mock interview questions, one file per topic, plus `types.ts` (topics and helpers) and `index.ts` (the full list and the answer check) |
| `src/engine/suggest.ts` | Corrections for mistyped commands and wrong forms from the notes |
| `src/catalog.ts` | Command reference shown in the Commands tab |
| `src/App.tsx`, `src/styles.css` | The page layout and design |
| `vite.config.ts` | Build settings, including the offline app (PWA) setup |
| `public/` | App icons for the home screen and browser tab |

Every push to `main` runs the tests, builds the site and publishes it to GitHub Pages (see `.github/workflows/deploy.yml`).

## Feedback

Found a command that behaves differently from real RHEL, or a wrong answer? Please [open an issue](https://github.com/ashimmahapatro-dot/shell-lab/issues) with the command you typed and what you expected.
