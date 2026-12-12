import { VirtualFs, type Node, type DirNode } from "./fs";
import { Accounts, type Process } from "./accounts";
import {
  collect,
  decodeArchive,
  encodeArchive,
  gunzipText,
  isGzip,
  GZIP_MARK,
  type ArchiveEntry,
} from "./archive";

export type RunResult = { output: string; status: number };

export type ShellInit = {
  fs: VirtualFs;
  accounts: Accounts;
  processes: Process[];
  logins: string[];
  user: string;
};

type Handler = (sh: Shell, args: string[], stdin: string | null) => RunResult;

const ok = (output = ""): RunResult => ({ output, status: 0 });
const fail = (output: string, status = 1): RunResult => ({ output, status });

/* ---------- quoting and splitting ---------- */

/** Split on a separator character, ignoring separators inside single or double quotes. */
export function splitTopLevel(line: string, sep: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let quote: string | null = null;
  for (const ch of line) {
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === sep) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  parts.push(cur.trim());
  return parts;
}

/** Split words, keeping quoted text together and removing the quote characters. */
export function tokenize(segment: string): string[] {
  const words: string[] = [];
  let cur = "";
  let quote: string | null = null;
  let started = false;
  for (const ch of segment) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      started = true;
    } else if (/\s/.test(ch)) {
      if (started) words.push(cur);
      cur = "";
      started = false;
    } else {
      cur += ch;
      started = true;
    }
  }
  if (started) words.push(cur);
  return words;
}

/* ---------- formatting ---------- */

export function modeString(node: Node): string {
  const kind = node.type === "dir" ? "d" : node.type === "link" ? "l" : "-";
  const m = node.mode;
  const triple = (shift: number, special: number, specialChar: string): string => {
    const r = m & (4 << shift) ? "r" : "-";
    const w = m & (2 << shift) ? "w" : "-";
    const execBit = m & (1 << shift);
    let x = execBit ? "x" : "-";
    if (m & special) x = execBit ? specialChar : specialChar.toUpperCase();
    return r + w + x;
  };
  return kind + triple(6, 0o4000, "s") + triple(3, 0o2000, "s") + triple(0, 0o1000, "t");
}

function formatLong(name: string, node: Node, sh: Shell, withIno: boolean): string {
  const size = node.type === "file" ? node.content.length : node.type === "link" ? node.target.length : 4096;
  const link = node.type === "link" ? ` -> ${node.target}` : "";
  const ino = withIno ? `${node.ino} ` : "";
  return `${ino}${modeString(node)}. 1 ${node.owner.padEnd(8)}${node.group.padEnd(8)}${String(size).padStart(6)} Dec 12 17:00 ${name}${link}`;
}

function globToRegex(glob: string): RegExp {
  const escaped = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`);
}

/** Apply a chmod mode string (octal or symbolic) to a number. Returns null if invalid. */
export function applyMode(current: number, spec: string): number | null {
  if (/^[0-7]{3,4}$/.test(spec)) return parseInt(spec, 8);
  let mode = current;
  for (const part of spec.split(",")) {
    const m = part.match(/^([ugoa]*)([+\-=])([rwxstugo]*)$/);
    if (!m) return null;
    const who = m[1] || "a";
    const op = m[2];
    const perms = m[3];
    const classes = { u: 6, g: 3, o: 0 } as const;
    const targets = who.includes("a") ? [6, 3, 0] : who.split("").filter((c): c is "u" | "g" | "o" => c in classes).map((c) => classes[c]);
    let bits = 0;
    let special = 0;
    for (const p of perms) {
      if (p === "r") targets.forEach((s) => (bits |= 4 << s));
      if (p === "w") targets.forEach((s) => (bits |= 2 << s));
      if (p === "x") targets.forEach((s) => (bits |= 1 << s));
      if (p === "s") {
        if (targets.includes(6)) special |= 0o4000;
        if (targets.includes(3)) special |= 0o2000;
      }
      if (p === "t") special |= 0o1000;
    }
    if (op === "+") mode |= bits | special;
    else if (op === "-") mode &= ~(bits | special);
    else {
      targets.forEach((s) => (mode &= ~(7 << s)));
      mode |= bits | special;
    }
  }
  return mode;
}

/* ---------- helpers ---------- */

function parseFlags(args: string[]): { flags: Set<string>; rest: string[] } {
  const flags = new Set<string>();
  const rest: string[] = [];
  for (const a of args) {
    if (a.startsWith("-") && a.length > 1 && !/^-\d/.test(a)) {
      for (const ch of a.slice(1)) flags.add(ch);
    } else rest.push(a);
  }
  return { flags, rest };
}

function cloneNode(fs: VirtualFs, node: Node): Node {
  if (node.type === "file") return { ...node, ino: fs.newIno() };
  if (node.type === "link") return { ...node, ino: fs.newIno() };
  const children: Record<string, Node> = {};
  for (const [name, child] of Object.entries(node.children)) children[name] = cloneNode(fs, child);
  return { ...node, children, ino: fs.newIno() };
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}`;
  return `${(bytes / 1024).toFixed(1)}K`;
}

/* ---------- command table ---------- */

const commands: Record<string, Handler> = {
  help: () => ok(Object.keys(commands).sort().join("  ")),

  whoami: (sh) => ok(sh.user),

  pwd: (sh) => ok(sh.fs.cwd),

  cd: (sh, args) => {
    const target = args[0] ?? sh.homeDir();
    const node = sh.fs.lookup(target);
    if (!node) return fail(`bash: cd: ${target}: No such file or directory`);
    if (node.type !== "dir") return fail(`bash: cd: ${target}: Not a directory`);
    sh.fs.cwd = sh.fs.normalize(target);
    return ok();
  },

  ls: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const long = flags.has("l");
    const withIno = flags.has("i");
    const showAll = flags.has("a");
    const dirAsFile = flags.has("d");
    const targets = rest.length ? rest : ["."];
    const render = (name: string, node: Node): string => {
      if (long) return formatLong(name, node, sh, withIno);
      return withIno ? `${node.ino} ${name}` : name;
    };
    const out: string[] = [];
    let status = 0;
    for (const target of targets) {
      const node = sh.fs.lookup(target, !long);
      if (!node) {
        out.push(`ls: cannot access '${target}': No such file or directory`);
        status = 2;
        continue;
      }
      if (node.type !== "dir" || dirAsFile) {
        out.push(render(target, node));
        continue;
      }
      const names = sh.fs.entryNames(node);
      const shown = showAll ? [".", "..", ...names] : names;
      for (const name of shown) {
        const child = name === "." ? node : name === ".." ? sh.fs.lookup(sh.fs.normalize(`${target}/..`)) : node.children[name];
        if (!child) continue;
        out.push(render(name, child));
      }
    }
    return { output: out.join("\n"), status };
  },

  cat: (sh, args, stdin) => {
    if (args.length === 0) return ok(stdin ?? "");
    const chunks: string[] = [];
    for (const path of args) {
      const node = sh.fs.lookup(path);
      if (!node) return fail(`cat: ${path}: No such file or directory`);
      if (node.type !== "file") return fail(`cat: ${path}: Is a directory`);
      chunks.push(node.content);
    }
    return ok(chunks.join("\n"));
  },

  echo: (_sh, args) => {
    if (args[0] === "-n") return ok(args.slice(1).join(" "));
    return ok(args.join(" "));
  },

  grep: (sh, args, stdin) => {
    const { flags, rest } = parseFlags(args);
    const [pattern, ...files] = rest;
    if (pattern === undefined) return fail("Usage: grep [OPTION]... PATTERNS [FILE]...", 2);
    let lines: { name?: string; text: string }[] = [];
    if (files.length === 0) {
      lines = (stdin ?? "").split("\n").map((text) => ({ text }));
    } else {
      for (const f of files) {
        const node = sh.fs.lookup(f);
        if (!node) return fail(`grep: ${f}: No such file or directory`, 2);
        if (node.type !== "file") return fail(`grep: ${f}: Is a directory`, 2);
        for (const text of node.content.split("\n")) lines.push({ name: files.length > 1 ? f : undefined, text });
      }
    }
    const matched = lines.filter(({ text }) => {
      const hit = flags.has("i") ? text.toLowerCase().includes(pattern.toLowerCase()) : text.includes(pattern);
      return flags.has("v") ? !hit : hit;
    });
    const out = matched.map(({ name, text }) => (name ? `${name}:${text}` : text));
    return { output: out.join("\n"), status: out.length > 0 ? 0 : 1 };
  },

  wc: (_sh, args, stdin) => {
    const { flags, rest } = parseFlags(args);
    const text = stdin ?? "";
    const lines = text.split("\n").filter((l) => l.length > 0).length;
    const words = text.split(/\s+/).filter(Boolean).length;
    if (flags.has("l") && !flags.has("w") && !flags.has("c")) return ok(String(lines));
    if (flags.has("w") && !flags.has("l") && !flags.has("c")) return ok(String(words));
    if (flags.has("c") && !flags.has("l") && !flags.has("w")) return ok(String(text.length));
    void rest;
    return ok(`${lines} ${words} ${text.length}`);
  },

  sort: (sh, args, stdin) => {
    const { flags, rest } = parseFlags(args);
    let text = stdin ?? "";
    if (rest[0] !== undefined) {
      const node = sh.fs.lookup(rest[0]);
      if (!node) return fail(`sort: cannot read: ${rest[0]}: No such file or directory`, 2);
      if (node.type !== "file") return fail(`sort: ${rest[0]}: Is a directory`, 2);
      text = node.content;
    }
    const sorted = text.split("\n").filter((l) => l.length > 0).sort();
    if (flags.has("r")) sorted.reverse();
    return ok(sorted.join("\n"));
  },

  uniq: (_sh, args, stdin) => {
    const { flags } = parseFlags(args);
    const out: { n: number; text: string }[] = [];
    for (const line of (stdin ?? "").split("\n")) {
      const last = out[out.length - 1];
      if (last && last.text === line) last.n++;
      else out.push({ n: 1, text: line });
    }
    return ok(out.map((o) => (flags.has("c") ? `${String(o.n).padStart(7)} ${o.text}` : o.text)).join("\n"));
  },

  head: (_sh, args, stdin) => {
    const { n, rest } = countArg(args);
    void rest;
    return ok((stdin ?? "").split("\n").slice(0, n).join("\n"));
  },

  tail: (_sh, args, stdin) => {
    const { n } = countArg(args);
    const lines = (stdin ?? "").split("\n");
    return ok(lines.slice(Math.max(0, lines.length - n)).join("\n"));
  },

  cut: (_sh, args, stdin) => {
    let delim = "\t";
    let fields: number[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a.startsWith("-d")) delim = a.length > 2 ? a.slice(2) : args[++i] ?? "\t";
      if (a.startsWith("-f")) fields = (a.length > 2 ? a.slice(2) : args[++i] ?? "").split(",").map(Number);
    }
    const out = (stdin ?? "")
      .split("\n")
      .map((line) => {
        const parts = line.split(delim);
        return fields.map((f) => parts[f - 1] ?? "").join(delim);
      });
    return ok(out.join("\n"));
  },

  touch: (sh, args) => {
    for (const path of args) {
      if (!sh.fs.lookup(path)) {
        const err = sh.fs.writeFile(path, "", { owner: sh.user, group: sh.groupOf(sh.user) });
        if (err) return fail(`touch: cannot touch '${path}': No such file or directory`);
      }
    }
    return ok();
  },

  mkdir: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    for (const path of rest) {
      if (flags.has("p")) sh.fs.mkdirp(path, sh.user, sh.groupOf(sh.user));
      else {
        const err = sh.fs.mkdir(path, sh.user, sh.groupOf(sh.user));
        if (err) return fail(err);
      }
    }
    return ok();
  },

  rm: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    for (const path of rest) {
      const node = sh.fs.lookup(path, false);
      if (!node) {
        if (flags.has("f")) continue;
        return fail(`rm: cannot remove '${path}': No such file or directory`);
      }
      if (node.type === "dir" && !flags.has("r")) return fail(`rm: cannot remove '${path}': Is a directory`);
      sh.fs.remove(sh.fs.normalize(path));
    }
    return ok();
  },

  cp: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    if (rest.length < 2) return fail("cp: missing file operand", 1);
    const dest = rest[rest.length - 1];
    const sources = rest.slice(0, -1);
    const destNode = sh.fs.lookup(dest);
    for (const src of sources) {
      const node = sh.fs.lookup(src);
      if (!node) return fail(`cp: cannot stat '${src}': No such file or directory`);
      if (node.type === "dir" && !flags.has("r")) return fail(`cp: -r not specified; omitting directory '${src}'`);
      const base = src.split("/").filter(Boolean).pop() ?? src;
      const target = destNode && destNode.type === "dir" ? `${dest}/${base}` : dest;
      const copy = cloneNode(sh.fs, node);
      sh.fs.remove(sh.fs.normalize(target));
      const err = sh.fs.insert(target, copy);
      if (err) return fail(`cp: ${err}`);
    }
    return ok();
  },

  mv: (sh, args) => {
    const { rest } = parseFlags(args);
    if (rest.length < 2) return fail("mv: missing file operand", 1);
    const dest = rest[rest.length - 1];
    const sources = rest.slice(0, -1);
    const destNode = sh.fs.lookup(dest);
    for (const src of sources) {
      const node = sh.fs.lookup(src, false);
      if (!node) return fail(`mv: cannot stat '${src}': No such file or directory`);
      const base = src.split("/").filter(Boolean).pop() ?? src;
      const target = destNode && destNode.type === "dir" ? `${dest}/${base}` : dest;
      sh.fs.remove(sh.fs.normalize(src));
      sh.fs.remove(sh.fs.normalize(target));
      const err = sh.fs.insert(target, node);
      if (err) return fail(`mv: ${err}`);
    }
    return ok();
  },

  ln: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    if (rest.length < 2) return fail("ln: missing file operand", 1);
    const [target, linkName] = rest;
    const linkPath = sh.fs.lookup(linkName)?.type === "dir" ? `${linkName}/${target.split("/").pop()}` : linkName;
    if (flags.has("s")) {
      const err = sh.fs.makeLink(linkPath, sh.fs.normalize(target));
      return err ? fail(err) : ok();
    }
    const node = sh.fs.lookup(target, false);
    if (!node) return fail(`ln: failed to access '${target}': No such file or directory`);
    if (node.type === "dir") return fail(`ln: '${target}': hard link not allowed for directory`);
    const err = sh.fs.insert(linkPath, node);
    return err ? fail(`ln: failed to create hard link '${linkPath}': File exists`) : ok();
  },

  stat: (sh, args) => {
    const path = args[0];
    if (!path) return fail("stat: missing operand", 1);
    const node = sh.fs.lookup(path, false);
    if (!node) return fail(`stat: cannot statx '${path}': No such file or directory`);
    const size = sh.fs.sizeOf(node);
    const kind = node.type === "dir" ? "directory" : node.type === "link" ? "symbolic link" : "regular file";
    const octal = (node.mode & 0o7777).toString(8).padStart(4, "0");
    return ok(
      [
        `  File: ${path}`,
        `  Size: ${size}\tBlocks: 8\tIO Block: 4096 ${kind}`,
        `Device: fd00h/64768d\tInode: ${node.ino}\tLinks: 1`,
        `Access: (${octal}/${modeString(node)})  Uid: (${String(sh.uidOf(node.owner)).padStart(5)}/${node.owner.padStart(8)})   Gid: (${String(sh.gidOf(node.group)).padStart(5)}/${node.group.padStart(8)})`,
      ].join("\n"),
    );
  },

  find: (sh, args) => {
    const start = args[0] && !args[0].startsWith("-") ? args[0] : ".";
    let name: string | null = null;
    let type: string | null = null;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === "-name") name = args[++i] ?? null;
      if (args[i] === "-type") type = args[++i] ?? null;
    }
    const root = sh.fs.lookup(start);
    if (!root) return fail(`find: '${start}': No such file or directory`, 1);
    const re = name ? globToRegex(name) : null;
    const out: string[] = [];
    const walk = (path: string, node: Node) => {
      const base = path.split("/").pop() ?? path;
      const typeOk = !type || (type === "f" && node.type === "file") || (type === "d" && node.type === "dir") || (type === "l" && node.type === "link");
      if (typeOk && (!re || re.test(base))) out.push(path);
      if (node.type === "dir") {
        for (const child of sh.fs.entryNames(node)) walk(`${path === "/" ? "" : path}/${child}`, node.children[child]);
      }
    };
    walk(start === "." ? "." : start, root);
    return ok(out.join("\n"));
  },

  du: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const target = rest[0] ?? ".";
    const node = sh.fs.lookup(target);
    if (!node) return fail(`du: cannot access '${target}': No such file or directory`);
    const size = sh.fs.sizeOf(node);
    return ok(`${flags.has("h") ? humanSize(size) : Math.ceil(size / 1024)}\t${target}`);
  },

  df: (sh, args) => {
    const { flags } = parseFlags(args);
    if (flags.has("i")) {
      const used = sh.fs.countInodes();
      const total = 1310720;
      return ok(
        `Filesystem     Inodes  IUsed   IFree IUse% Mounted on\n/dev/sda1     ${total} ${String(used).padStart(6)} ${String(total - used).padStart(7)}    1% /`,
      );
    }
    return ok("Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        20G  6.2G   14G  31% /");
  },

  chmod: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const [spec, ...targets] = rest;
    if (!spec || targets.length === 0) return fail("chmod: missing operand", 1);
    for (const t of targets) {
      const node = sh.fs.lookup(t);
      if (!node) return fail(`chmod: cannot access '${t}': No such file or directory`);
      const apply = (n: Node) => {
        const mode = applyMode(n.mode, spec);
        if (mode === null) return false;
        n.mode = mode;
        if (flags.has("R") && n.type === "dir") for (const c of Object.values(n.children)) apply(c);
        return true;
      };
      if (!apply(node)) return fail(`chmod: invalid mode: '${spec}'`);
    }
    return ok();
  },

  chown: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const [spec, ...targets] = rest;
    if (!spec || targets.length === 0) return fail("chown: missing operand", 1);
    const [userPart, groupPart] = spec.split(":");
    if (!sh.accounts.users[userPart] && userPart !== "") return fail(`chown: invalid user: '${userPart}'`);
    for (const t of targets) {
      const node = sh.fs.lookup(t);
      if (!node) return fail(`chown: cannot access '${t}': No such file or directory`);
      const apply = (n: Node) => {
        if (userPart) n.owner = userPart;
        if (groupPart) n.group = groupPart;
        if (flags.has("R") && n.type === "dir") for (const c of Object.values(n.children)) apply(c);
      };
      apply(node);
    }
    return ok();
  },

  chgrp: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const [group, ...targets] = rest;
    if (!group || targets.length === 0) return fail("chgrp: missing operand", 1);
    if (!sh.accounts.groups[group]) return fail(`chgrp: invalid group: '${group}'`);
    for (const t of targets) {
      const node = sh.fs.lookup(t);
      if (!node) return fail(`chgrp: cannot access '${t}': No such file or directory`);
      const apply = (n: Node) => {
        n.group = group;
        if (flags.has("R") && n.type === "dir") for (const c of Object.values(n.children)) apply(c);
      };
      apply(node);
    }
    return ok();
  },

  useradd: (sh, args) => {
    const name = args.filter((a) => !a.startsWith("-"))[0];
    if (!name) return fail("useradd: no user name given", 2);
    if (sh.accounts.users[name]) return fail(`useradd: user '${name}' already exists`, 9);
    const gid = sh.accounts.groups[name] ? sh.accounts.groups[name].gid : sh.accounts.nextGid();
    if (!sh.accounts.groups[name]) sh.accounts.addGroup(name, gid);
    sh.accounts.addUser(name, sh.accounts.nextUid(), gid, `/home/${name}`);
    sh.fs.mkdirp(`/home/${name}`, name, name);
    return ok();
  },

  groupadd: (sh, args) => {
    const name = args[0];
    if (!name) return fail("groupadd: no group name given", 2);
    if (sh.accounts.groups[name]) return fail(`groupadd: group '${name}' already exists`, 9);
    sh.accounts.addGroup(name, sh.accounts.nextGid());
    return ok();
  },

  usermod: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const hasAppend = flags.has("a") && flags.has("G");
    if (hasAppend || flags.has("G")) {
      const [group, user] = rest;
      if (!sh.accounts.users[user]) return fail(`usermod: user '${user}' does not exist in /etc/passwd`, 6);
      const g = sh.accounts.groups[group];
      if (!g) return fail(`usermod: group '${group}' does not exist in /etc/group`, 6);
      if (!g.members.includes(user)) g.members.push(user);
      return ok();
    }
    if (flags.has("u")) {
      const [uid, user] = rest;
      const u = sh.accounts.users[user];
      if (!u) return fail(`usermod: user '${user}' does not exist in /etc/passwd`, 6);
      u.uid = Number(uid);
      return ok();
    }
    return fail("usermod: use -aG <group> <user> or -u <uid> <user> in this lab", 2);
  },

  gpasswd: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    if (!flags.has("d")) return fail("gpasswd: only -d <user> <group> is supported in this lab", 2);
    const [user, group] = rest;
    const g = sh.accounts.groups[group];
    if (!g) return fail(`gpasswd: group '${group}' does not exist`, 3);
    g.members = g.members.filter((m) => m !== user);
    return ok(`Removing user ${user} from group ${group}`);
  },

  passwd: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const user = rest[0];
    if (!user) return fail("Usage: passwd [options] <accountName>", 1);
    const u = sh.accounts.users[user];
    if (!u) return fail(`passwd: user '${user}' does not exist`, 10);
    if (flags.has("l")) {
      u.locked = true;
      return ok(`Locking password for user ${user}.\npasswd: Success.`);
    }
    if (flags.has("u")) {
      u.locked = false;
      return ok(`Unlocking password for user ${user}.\npasswd: Success.`);
    }
    return fail("passwd: this lab supports -l and -u only", 1);
  },

  id: (sh, args) => {
    const name = args[0] ?? sh.user;
    const u = sh.accounts.users[name];
    if (!u) return fail(`id: '${name}': no such user`);
    const groups = sh.accounts.groupsOf(name);
    const list = groups.map((g) => `${sh.gidOf(g)}(${g})`).join(",");
    return ok(`uid=${u.uid}(${name}) gid=${u.gid}(${sh.accounts.groupNameById(u.gid)}) groups=${list}`);
  },

  groups: (sh, args) => {
    const name = args[0] ?? sh.user;
    if (!sh.accounts.users[name]) return fail(`groups: '${name}': no such user`);
    return ok(`${name} : ${sh.accounts.groupsOf(name).join(" ")}`);
  },

  getent: (sh, args) => {
    const [db, key] = args;
    if (db === "group") {
      const list = key ? (sh.accounts.groups[key] ? [sh.accounts.groups[key]] : []) : Object.values(sh.accounts.groups);
      if (list.length === 0) return fail("", 2);
      return ok(list.map((g) => `${g.name}:x:${g.gid}:${g.members.join(",")}`).join("\n"));
    }
    if (db === "passwd") {
      const list = key ? (sh.accounts.users[key] ? [sh.accounts.users[key]] : []) : Object.values(sh.accounts.users);
      if (list.length === 0) return fail("", 2);
      return ok(list.map((u) => `${u.name}:x:${u.uid}:${u.gid}::${u.home}:/bin/bash`).join("\n"));
    }
    return fail("getent: only group and passwd are supported in this lab", 2);
  },

  who: (sh) => ok(sh.logins.slice(0, 1).map((l) => l.replace(/\s+\(.*\)$/, "")).join("\n") || `${sh.user}  pts/0`),

  last: (sh, args) => {
    const { rest } = parseFlags(args);
    const nIdx = args.indexOf("-n");
    const limit = nIdx >= 0 ? Number(args[nIdx + 1]) : Infinity;
    const userFilter = rest.find((a) => !/^\d+$/.test(a) && a !== String(limit));
    let lines = sh.logins.filter((l) => !userFilter || l.startsWith(userFilter + " "));
    if (Number.isFinite(limit)) lines = lines.slice(0, limit);
    lines.push("wtmp begins Dec  1 08:00:00 2026");
    return ok(lines.join("\n"));
  },

  history: (sh) => ok(sh.history.map((h, i) => `${String(i + 1).padStart(5)}  ${h}`).join("\n")),

  tar: (sh, args) => {
    const flagStr = args[0]?.startsWith("-") ? args[0].slice(1) : "";
    const archive = args[1];
    const paths = args.slice(2);
    const create = flagStr.includes("c");
    const list = flagStr.includes("t");
    const extract = flagStr.includes("x");
    const verbose = flagStr.includes("v");
    const gz = flagStr.includes("z");
    if (!archive) return fail("tar: no archive given", 2);

    if (create) {
      const entries: ArchiveEntry[] = [];
      for (const p of paths) {
        const node = sh.fs.lookup(p);
        if (!node) return fail(`tar: ${p}: Cannot stat: No such file or directory\ntar: Exiting with failure status due to previous errors`, 2);
        entries.push(...collect(sh.fs, p, node));
      }
      const content = encodeArchive(entries);
      const err = sh.fs.writeFile(archive, gz ? GZIP_MARK + content : content, { owner: sh.user, group: sh.groupOf(sh.user) });
      if (err) return fail(`tar: ${err}`, 2);
      return ok(verbose ? entries.map((e) => e.path).join("\n") : "");
    }

    const node = sh.fs.lookup(archive);
    if (!node || node.type !== "file") return fail(`tar: ${archive}: Cannot open: No such file or directory`, 2);
    const raw = isGzip(node.content) ? gunzipText(node.content) : node.content;
    const entries = decodeArchive(raw);
    if (!entries) return fail("tar: This does not look like a tar archive", 2);

    if (list) return ok(entries.map((e) => (verbose ? `${e.kind === "dir" ? "drwxr-xr-x" : "-rw-r--r--"} root/root ${e.content.length} Dec 12 17:00 ${e.path}` : e.path)).join("\n"));

    if (extract) {
      for (const e of entries) {
        if (e.kind === "dir") sh.fs.mkdirp(`${sh.fs.cwd}/${e.path}`);
        else {
          const parent = e.path.split("/").slice(0, -1).join("/");
          if (parent) sh.fs.mkdirp(`${sh.fs.cwd}/${parent}`);
          sh.fs.remove(sh.fs.normalize(`${sh.fs.cwd}/${e.path}`));
          sh.fs.writeFile(`${sh.fs.cwd}/${e.path}`, e.content);
        }
      }
      return ok(verbose ? entries.map((e) => e.path).join("\n") : "");
    }
    return fail("tar: you must specify one of -c, -t or -x", 2);
  },

  gzip: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const file = rest[0];
    if (!file) return fail("gzip: no file given", 1);
    const node = sh.fs.lookup(file, false);
    if (!node || node.type !== "file") return fail(`gzip: ${file}: No such file or directory`);
    if (file.endsWith(".gz")) return fail(`gzip: ${file} already has .gz suffix -- unchanged`, 2);
    const compressed = GZIP_MARK + node.content;
    sh.fs.remove(sh.fs.normalize(file));
    sh.fs.writeFile(`${file}.gz`, compressed, { owner: node.owner, group: node.group });
    return flags.has("v") ? ok(`${file}:\tcompressed`) : ok();
  },

  gunzip: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const file = rest[0];
    if (!file) return fail("gunzip: no file given", 1);
    const node = sh.fs.lookup(file);
    if (!node || node.type !== "file") return fail(`gunzip: ${file}: No such file or directory`);
    if (flags.has("l")) {
      const size = node.content.length;
      return ok(`         compressed        uncompressed  ratio uncompressed_name\n${String(size).padStart(18)} ${String(size).padStart(18)}  0.0% ${file.replace(/\.gz$/, "")}`);
    }
    if (!file.endsWith(".gz")) return fail(`gunzip: ${file}: unknown suffix -- ignored`, 1);
    if (!isGzip(node.content)) return fail(`gzip: ${file}: not in gzip format`, 1);
    const plain = gunzipText(node.content);
    const target = file.replace(/\.gz$/, "");
    sh.fs.remove(sh.fs.normalize(file));
    sh.fs.writeFile(target, plain, { owner: node.owner, group: node.group });
    return ok();
  },

  zcat: (sh, args) => {
    const file = args[0];
    if (!file) return fail("zcat: no file given", 1);
    const node = sh.fs.lookup(file);
    if (!node || node.type !== "file") return fail(`gzip: ${file}: No such file or directory`);
    if (!isGzip(node.content)) return fail(`gzip: ${file}: not in gzip format`, 1);
    return ok(gunzipText(node.content));
  },

  zip: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const [archive, ...paths] = rest;
    if (!archive || paths.length === 0) return fail("zip: nothing to do!", 12);
    const entries: ArchiveEntry[] = [];
    const lines: string[] = [];
    for (const p of paths) {
      const node = sh.fs.lookup(p);
      if (!node) return fail(`zip warning: name not matched: ${p}\nzip error: Nothing to do! (${archive})`, 12);
      if (node.type === "dir" && !flags.has("r")) return fail(`zip warning: ${p} is a directory`, 12);
      const collected = collect(sh.fs, p, node);
      entries.push(...collected);
      for (const e of collected) lines.push(`  adding: ${e.path} (deflated)`);
    }
    const err = sh.fs.writeFile(archive, encodeArchive(entries), { owner: sh.user, group: sh.groupOf(sh.user) });
    if (err) return fail(`zip error: ${err}`, 12);
    return ok(lines.join("\n"));
  },

  unzip: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const [archive, member] = rest;
    if (!archive) return fail("unzip: no archive given", 9);
    const node = sh.fs.lookup(archive);
    if (!node || node.type !== "file") return fail(`unzip: cannot find or open ${archive}`, 9);
    const entries = decodeArchive(node.content);
    if (!entries) return fail(`${archive}: not a zip archive`, 9);
    if (flags.has("l")) {
      const rows = entries.map((e) => `${String(e.content.length).padStart(9)}  12-12-2026 17:00   ${e.path}`);
      return ok(`Archive:  ${archive}\n  Length      Date    Time    Name\n---------  ---------- -----   ----\n${rows.join("\n")}\n---------                     -------\n${String(entries.length).padStart(9)}                     ${entries.length} file${entries.length === 1 ? "" : "s"}`);
    }
    if (flags.has("p")) {
      const hit = entries.find((e) => e.path === member);
      if (!hit) return fail(`unzip: cannot find ${member} in ${archive}`, 11);
      return ok(hit.content);
    }
    const lines: string[] = [];
    for (const e of entries) {
      if (e.kind === "dir") sh.fs.mkdirp(`${sh.fs.cwd}/${e.path}`);
      else {
        const parent = e.path.split("/").slice(0, -1).join("/");
        if (parent) sh.fs.mkdirp(`${sh.fs.cwd}/${parent}`);
        sh.fs.remove(sh.fs.normalize(`${sh.fs.cwd}/${e.path}`));
        sh.fs.writeFile(`${sh.fs.cwd}/${e.path}`, e.content);
        lines.push(`  inflating: ${e.path}`);
      }
    }
    return ok(lines.join("\n"));
  },

  ps: (sh) => {
    const rows = sh.processes.map(
      (p) => `${p.user.padEnd(10)} ${String(p.pid).padStart(6)} ${p.command}`,
    );
    return ok(`UID        PID CMD\n${rows.join("\n")}`);
  },

  kill: (sh, args) => {
    const pids = args.filter((a) => !a.startsWith("-")).map(Number);
    if (pids.length === 0) return fail("kill: usage: kill [-9] pid", 1);
    let status = 0;
    const out: string[] = [];
    for (const pid of pids) {
      const idx = sh.processes.findIndex((p) => p.pid === pid);
      if (idx < 0) {
        out.push(`bash: kill: (${pid}) - No such process`);
        status = 1;
      } else sh.processes.splice(idx, 1);
    }
    return { output: out.join("\n"), status };
  },

  pkill: (sh, args) => {
    const name = args.find((a) => !a.startsWith("-"));
    if (!name) return fail("pkill: no process specified", 2);
    const before = sh.processes.length;
    sh.processes = sh.processes.filter((p) => !p.command.includes(name));
    return sh.processes.length < before ? ok() : fail("", 1);
  },

  uptime: (sh) => {
    const t = sh.now();
    const hh = String(t.getHours()).padStart(2, "0");
    const mm = String(t.getMinutes()).padStart(2, "0");
    const ss = String(t.getSeconds()).padStart(2, "0");
    return ok(` ${hh}:${mm}:${ss} up 3 days,  2:10,  1 user,  load average: 0.00, 0.01, 0.05`);
  },

  date: (sh) => ok(sh.now().toDateString() + " " + sh.now().toTimeString().slice(0, 8)),

  uname: (_sh, args) => {
    const { flags } = parseFlags(args);
    if (flags.has("r")) return ok("5.14.0-362.el9.x86_64");
    if (flags.has("a")) return ok("Linux rhel 5.14.0-362.el9.x86_64 #1 SMP x86_64 GNU/Linux");
    return ok("Linux");
  },

  hostname: () => ok("rhel"),

  which: (_sh, args) => {
    const known = new Set(Object.keys(commands));
    const name = args[0];
    if (name && known.has(name)) return ok(`/usr/bin/${name}`);
    return fail(`which: no ${name} in (/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin:/root/bin)`, 1);
  },

  export: (sh, args) => {
    for (const a of args) {
      const eq = a.indexOf("=");
      if (eq > 0) sh.env[a.slice(0, eq)] = a.slice(eq + 1);
    }
    return ok();
  },

  man: (_sh, args) => fail(`No manual entry for ${args[0] ?? ""} in this lab. Use the notes page cited in the Commands panel.`, 16),
};

function countArg(args: string[]): { n: number; rest: string[] } {
  let n = 10;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "-n") n = Number(args[++i] ?? 10);
    else if (/^-\d+$/.test(args[i])) n = Number(args[i].slice(1));
    else rest.push(args[i]);
  }
  return { n, rest };
}

/* ---------- the shell ---------- */

export class Shell {
  fs: VirtualFs;
  accounts: Accounts;
  processes: Process[];
  logins: string[];
  user: string;
  history: string[] = [];
  lastStatus = 0;
  env: Record<string, string>;
  now: () => Date;

  constructor(init: ShellInit & { now?: () => Date }) {
    this.fs = init.fs;
    this.accounts = init.accounts;
    this.processes = init.processes;
    this.logins = init.logins;
    this.user = init.user;
    this.now = init.now ?? (() => new Date());
    this.env = {
      USER: init.user,
      HOME: this.homeDir(),
      PATH: "/usr/local/bin:/usr/bin:/usr/sbin:/bin:/sbin:/root/bin",
      SHELL: "/bin/bash",
    };
  }

  homeDir(): string {
    return this.accounts.users[this.user]?.home ?? "/";
  }

  groupOf(user: string): string {
    return this.accounts.groupNameById(this.accounts.users[user]?.gid ?? 0);
  }

  uidOf(name: string): number {
    return this.accounts.users[name]?.uid ?? 0;
  }

  gidOf(name: string): number {
    return this.accounts.groups[name]?.gid ?? 0;
  }

  /** Expand $? and $NAME or ${NAME} outside single quotes. */
  expand(line: string): string {
    let out = "";
    let quote: string | null = null;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === "'" && quote !== '"') {
        quote = quote === "'" ? null : "'";
        out += ch;
        continue;
      }
      if (ch === "$" && quote !== "'") {
        const rest = line.slice(i + 1);
        if (rest.startsWith("?")) {
          out += String(this.lastStatus);
          i += 1;
          continue;
        }
        const brace = rest.match(/^\{(\w+)\}/);
        const plain = rest.match(/^(\w+)/);
        const m = brace ?? plain;
        if (m) {
          out += this.env[m[1]] ?? "";
          i += m[0].length;
          continue;
        }
      }
      out += ch;
    }
    return out;
  }

  run(line: string): RunResult {
    const trimmed = line.trim();
    if (trimmed === "") return ok();
    this.history.push(trimmed);

    const expanded = this.expand(trimmed);
    let body = expanded;
    let redirect: { path: string; append: boolean } | null = null;
    const redir = expanded.match(/^(.*?)\s*(>>?)\s*(\S+)$/);
    if (redir && !redir[1].trim().endsWith("|")) {
      body = redir[1].trim();
      redirect = { path: redir[3], append: redir[2] === ">>" };
    }

    const stages = splitTopLevel(body, "|");
    let stdin: string | null = null;
    let status = 0;
    let lastOutput = "";
    for (const stage of stages) {
      const [name, ...args] = tokenize(stage);
      if (!name) {
        return this.finish(fail("bash: syntax error near unexpected token `|'", 2));
      }
      const handler = commands[name];
      if (!handler) return this.finish(fail(`bash: ${name}: command not found`, 127));
      const result = handler(this, args, stdin);
      stdin = result.output;
      status = result.status;
      lastOutput = result.output;
    }
    // Like bash, a pipeline's status is the status of its last command.

    if (redirect) {
      const err = this.fs.writeFile(redirect.path, (stdin ?? "") + "\n", {
        append: redirect.append,
        owner: this.user,
        group: this.groupOf(this.user),
      });
      if (err) return this.finish(fail(`bash: ${err}`, 1));
      return this.finish(ok());
    }
    void lastOutput;
    return this.finish({ output: (stdin ?? "").replace(/\n$/, ""), status });
  }

  private finish(result: RunResult): RunResult {
    this.lastStatus = result.status;
    return result;
  }
}

export const KNOWN_COMMANDS = Object.keys(commands);

/** Build a DirNode-free helper for tests and the UI. */
export function emptyRoot(): DirNode {
  return { type: "dir", owner: "root", group: "root", mode: 0o755, ino: 1, children: {} };
}
