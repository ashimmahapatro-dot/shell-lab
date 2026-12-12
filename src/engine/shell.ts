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

/* ---------- scripting helpers ---------- */

type Stmt =
  | { kind: "cmd"; text: string }
  | { kind: "if"; branches: { cond: string; body: Stmt[] }[]; otherwise: Stmt[] | null }
  | { kind: "for"; name: string; words: string; body: Stmt[] }
  | { kind: "while"; cond: string; body: Stmt[] };

/** A while loop stops after this many passes, so a bad loop cannot hang the page. */
const MAX_LOOP = 1000;

/** Build a tree of commands and if-blocks from ;-separated statement fragments. */
export function parseScript(parts: string[]): Stmt[] {
  let i = 0;
  const block = (stops: string[]): Stmt[] => {
    const out: Stmt[] = [];
    while (i < parts.length) {
      const p = parts[i];
      const word = p.split(/\s+/)[0];
      if (stops.includes(word)) return out;
      if (word === "for" || word === "while") {
        i++;
        if (parts[i] === "do") i++;
        const body = block(["done"]);
        if (parts[i] === "done") i++;
        if (word === "while") {
          out.push({ kind: "while", cond: p.slice(5).trim(), body });
        } else {
          const m = p.match(/^for\s+([A-Za-z_]\w*)\s+in\s*(.*)$/);
          out.push({ kind: "for", name: m ? m[1] : "", words: m ? m[2] : "", body });
        }
        continue;
      }
      if (word === "if") {
        const branches: { cond: string; body: Stmt[] }[] = [];
        let otherwise: Stmt[] | null = null;
        let header = p.slice(2).trim();
        i++;
        for (;;) {
          const cond = header.replace(/\s+then$/, "").trim();
          if (parts[i] === "then") i++;
          branches.push({ cond, body: block(["elif", "else", "fi"]) });
          const next = parts[i] ?? "";
          const nextWord = next.split(/\s+/)[0];
          if (nextWord === "elif") {
            header = next.slice(4).trim();
            i++;
            continue;
          }
          if (nextWord === "else") {
            i++;
            otherwise = block(["fi"]);
          }
          if ((parts[i] ?? "").split(/\s+/)[0] === "fi") i++;
          break;
        }
        out.push({ kind: "if", branches, otherwise });
        continue;
      }
      out.push({ kind: "cmd", text: p });
      i++;
    }
    return out;
  };
  return block([]);
}

/**
 * Split block keywords out of one ;-separated piece, so that
 * "then echo a" becomes ["then", "echo a"] and "if X then" becomes ["if X", "then"].
 */
export function splitKeywords(piece: string): string[] {
  const head = piece.match(/^(if|elif|for|while)\b(.*?)\s+(then|do)(?:\s+(.*))?$/);
  if (head) return [`${head[1]}${head[2]}`, head[3], ...(head[4] ? splitKeywords(head[4]) : [])];
  const kw = piece.match(/^(then|else|fi|do|done)(?:\s+(.*))?$/);
  if (kw) return [kw[1], ...(kw[2] ? splitKeywords(kw[2]) : [])];
  return [piece];
}

/** Evaluate + - * / % and parentheses on whole numbers. Returns NaN if the text is not valid. */
export function evalArith(expr: string): number {
  const s = expr.replace(/\s+/g, "");
  let pos = 0;
  const sum = (): number => {
    let v = product();
    while (s[pos] === "+" || s[pos] === "-") {
      const op = s[pos++];
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const product = (): number => {
    let v = factor();
    while (s[pos] === "*" || s[pos] === "/" || s[pos] === "%") {
      const op = s[pos++];
      const r = factor();
      v = op === "*" ? v * r : op === "/" ? Math.trunc(v / r) : v % r;
    }
    return v;
  };
  const factor = (): number => {
    if (s[pos] === "-") {
      pos++;
      return -factor();
    }
    if (s[pos] === "(") {
      pos++;
      const v = sum();
      if (s[pos] === ")") pos++;
      return v;
    }
    const m = s.slice(pos).match(/^\d+/);
    if (!m) return NaN;
    pos += m[0].length;
    return Number(m[0]);
  };
  const result = sum();
  return pos === s.length ? result : NaN;
}

/** Index of the ')' that closes the '(' at index open, or -1. */
function findClose(s: string, open: number): number {
  let depth = 0;
  for (let j = open; j < s.length; j++) {
    if (s[j] === "(") depth++;
    else if (s[j] === ")") {
      depth--;
      if (depth === 0) return j;
    }
  }
  return -1;
}

/** The test command: file checks, string checks and numeric comparisons. */
export function testArgs(fs: VirtualFs, args: string[]): boolean {
  if (args[0] === "!") return !testArgs(fs, args.slice(1));
  if (args.length === 0) return false;
  if (args.length === 1) return args[0] !== "";
  if (args.length === 2) {
    const [op, x] = args;
    switch (op) {
      case "-z":
        return x === "";
      case "-n":
        return x !== "";
      case "-e":
      case "-f":
      case "-d":
      case "-r":
      case "-w":
      case "-x": {
        const node = fs.lookup(x);
        if (!node) return false;
        if (op === "-d") return node.type === "dir";
        if (op === "-f") return node.type === "file";
        if (op === "-x") return (node.mode & 0o111) !== 0;
        return true;
      }
      default:
        return false;
    }
  }
  if (args.length === 3) {
    const [a, op, b] = args;
    const na = Number(a);
    const nb = Number(b);
    switch (op) {
      case "=":
      case "==":
        return a === b;
      case "!=":
        return a !== b;
      case "-eq":
        return na === nb;
      case "-ne":
        return na !== nb;
      case "-gt":
        return na > nb;
      case "-lt":
        return na < nb;
      case "-ge":
        return na >= nb;
      case "-le":
        return na <= nb;
      default:
        return false;
    }
  }
  return false;
}

/** Simulated yum and dnf. Package names are fixed examples; nothing is installed. */
function yumCmd(args: string[]): RunResult {
  const sub = args[0];
  const pkg = args[args.length - 1];
  switch (sub) {
    case "install":
      return ok(`Installing: ${pkg}\nComplete! (simulated)`);
    case "remove":
    case "erase":
      return ok(`Removing: ${pkg}\nComplete! (simulated)`);
    case "update":
      return ok("No packages marked for update (simulated)");
    case "check-update":
      return ok("");
    case "list":
      return ok("Installed Packages\nbash.x86_64  5.1.8-6.el9  @baseos");
    case "info":
      return ok(`Name        : ${pkg}\nVersion     : 1.0\nRepository  : @System`);
    case "provides":
      return ok(`${pkg}  : simulated package for ${pkg}`);
    case "repolist":
      return ok("repo id      repo name\nbaseos       BaseOS\nappstream    AppStream");
    case "clean":
      return ok("Cleaning repos: baseos appstream");
    case "deplist":
      return ok(`package: ${pkg}\n  dependency: libc.so.6`);
    default:
      return fail(`yum: unknown command '${sub ?? ""}'. Try install, remove, update, list, info, provides, repolist, clean.`, 1);
  }
}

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

  // tac: print lines last-first (the notes, p.6).
  tac: (sh, args, stdin) => {
    const src = textInput(sh, args, stdin, "tac");
    if (typeof src !== "string") return src;
    const lines = src.replace(/\n$/, "").split("\n");
    return ok(lines.reverse().join("\n"));
  },

  echo: (_sh, args) => {
    if (args[0] === "-n") return ok(args.slice(1).join(" "));
    return ok(args.join(" "));
  },

  grep: (sh, args, stdin) => {
    const { flags, rest } = parseFlags(args);
    const [pattern, ...files] = rest;
    if (pattern === undefined) return fail("Usage: grep [OPTION]... PATTERNS [FILE]...", 2);
    let lines: { name?: string; text: string; num: number }[] = [];
    if (files.length === 0) {
      lines = (stdin ?? "").split("\n").map((text, i) => ({ text, num: i + 1 }));
    } else {
      for (const f of files) {
        const node = sh.fs.lookup(f);
        if (!node) return fail(`grep: ${f}: No such file or directory`, 2);
        if (node.type !== "file") return fail(`grep: ${f}: Is a directory`, 2);
        node.content.split("\n").forEach((text, i) => lines.push({ name: files.length > 1 ? f : undefined, text, num: i + 1 }));
      }
    }
    const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const wordRe = new RegExp(`\\b${escaped}\\b`, flags.has("i") ? "i" : "");
    const matched = lines.filter(({ text }) => {
      let hit: boolean;
      if (flags.has("E")) hit = new RegExp(pattern, flags.has("i") ? "i" : "").test(text);
      else if (flags.has("w")) hit = wordRe.test(text);
      else hit = flags.has("i") ? text.toLowerCase().includes(pattern.toLowerCase()) : text.includes(pattern);
      return flags.has("v") ? !hit : hit;
    });
    if (flags.has("c")) return ok(String(matched.length));
    const out = matched.map(({ name, text, num }) => {
      const prefix = [name, flags.has("n") ? String(num) : null].filter((x) => x !== null && x !== undefined);
      return prefix.length ? `${prefix.join(":")}:${text}` : text;
    });
    return { output: out.join("\n"), status: out.length > 0 ? 0 : 1 };
  },

  wc: (sh, args, stdin) => {
    const { flags, rest } = parseFlags(args);
    const count = (text: string, name?: string): string => {
      const lines = text.split("\n").filter((l) => l.length > 0).length;
      const words = text.split(/\s+/).filter(Boolean).length;
      // One flag prints only that count. No flag, or several, prints lines, words and bytes.
      const flagCount = [flags.has("l"), flags.has("w"), flags.has("c")].filter(Boolean).length;
      const picked: string[] = [];
      if (flagCount === 0 || flagCount > 1) picked.push(String(lines), String(words), String(text.length));
      else if (flags.has("l")) picked.push(String(lines));
      else if (flags.has("w")) picked.push(String(words));
      else picked.push(String(text.length));
      const shown = picked.join(" ");
      return name ? `${shown} ${name}` : shown;
    };
    if (rest.length === 0) return ok(count(stdin ?? ""));
    const out: string[] = [];
    for (const f of rest) {
      const node = sh.fs.lookup(f);
      if (!node) return fail(`wc: ${f}: No such file or directory`);
      if (node.type !== "file") return fail(`wc: ${f}: Is a directory`);
      out.push(count(node.content, f));
    }
    return ok(out.join("\n"));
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

  head: (sh, args, stdin) => {
    const { n, rest } = countArg(args);
    const src = textInput(sh, rest, stdin, "head");
    if (typeof src !== "string") return src;
    return ok(src.split("\n").slice(0, n).join("\n"));
  },

  tail: (sh, args, stdin) => {
    const { n, rest } = countArg(args);
    const src = textInput(sh, rest, stdin, "tail");
    if (typeof src !== "string") return src;
    const lines = src.split("\n");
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
        const err = sh.fs.writeFile(path, "", {
          owner: sh.user,
          group: sh.groupOf(sh.user),
          mode: 0o666 & ~sh.umask,
        });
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

  userdel: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const name = rest[0];
    if (!name) return fail("userdel: no user name given", 2);
    const user = sh.accounts.users[name];
    if (!user) return fail(`userdel: user '${name}' does not exist`, 6);
    if (name === "root") return fail("userdel: cannot remove the root account", 8);
    delete sh.accounts.users[name];
    for (const g of Object.values(sh.accounts.groups)) g.members = g.members.filter((m) => m !== name);
    // The user's private group goes too, when no other user has it as primary group.
    const own = sh.accounts.groups[name];
    if (own && own.gid === user.gid && !Object.values(sh.accounts.users).some((u) => u.gid === own.gid)) {
      delete sh.accounts.groups[name];
    }
    // -r also removes the home folder. Without -r the folder stays.
    if (flags.has("r")) sh.fs.remove(user.home);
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
    // No flag: set a password. The lab does not store it, so it only confirms the change.
    return ok(`Changing password for user ${user}.\npasswd: all authentication tokens updated successfully.`);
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

  date: (sh, args) => {
    const now = sh.now();
    const fmt = args.find((a) => a.startsWith("+"));
    if (!fmt) return ok(now.toDateString() + " " + now.toTimeString().slice(0, 8));
    const pad = (n: number) => String(n).padStart(2, "0");
    const parts: Record<string, string> = {
      Y: String(now.getFullYear()),
      m: pad(now.getMonth() + 1),
      d: pad(now.getDate()),
      H: pad(now.getHours()),
      M: pad(now.getMinutes()),
      S: pad(now.getSeconds()),
      F: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      T: `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`,
      "%": "%",
    };
    return ok(fmt.slice(1).replace(/%(.)/g, (whole, c: string) => (c in parts ? parts[c] : whole)));
  },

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

  sudo: (sh, args, stdin) => {
    const [name, ...rest] = args;
    if (!name) return fail("usage: sudo <command>", 1);
    const handler = commands[name];
    if (!handler) return fail(`sudo: ${name}: command not found`, 1);
    return handler(sh, rest, stdin);
  },

  su: () => fail("su: switching users is not simulated in this lab. Use sudo <command> to run as root.", 1),

  umask: (sh, args) => {
    if (args[0] === undefined) return ok("0" + sh.umask.toString(8).padStart(3, "0"));
    if (!/^[0-7]{1,4}$/.test(args[0])) return fail(`bash: umask: ${args[0]}: invalid octal number`);
    sh.umask = parseInt(args[0], 8) & 0o777;
    return ok();
  },

  ifconfig: () =>
    ok(
      [
        "eth0: flags=4163<UP,BROADCAST,RUNNING,MULTICAST>  mtu 1500",
        "        inet 192.168.1.5  netmask 255.255.255.0  broadcast 192.168.1.255",
        "        ether 00:50:56:aa:bb:cc  txqueuelen 1000",
        "lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536",
        "        inet 127.0.0.1  netmask 255.0.0.0",
      ].join("\n"),
    ),

  ip: (_sh, args) => {
    if (args[0] === "addr" || args[0] === "a") {
      return ok(
        [
          "1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536",
          "    inet 127.0.0.1/8 scope host lo",
          "2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500",
          "    inet 192.168.1.5/24 brd 192.168.1.255 scope global eth0",
        ].join("\n"),
      );
    }
    return fail("Usage: ip addr", 1);
  },

  ping: (_sh, args) => {
    const countIdx = args.indexOf("-c");
    const count = countIdx >= 0 ? Math.max(1, Number(args[countIdx + 1]) || 1) : 3;
    const host = args.filter((a, i) => !a.startsWith("-") && (countIdx < 0 || i !== countIdx + 1))[0];
    if (!host) return fail("ping: usage error: Destination address required", 2);
    const lines = [`PING ${host} (192.168.1.1) 56(84) bytes of data.`];
    for (let i = 1; i <= count; i++) {
      lines.push(`64 bytes from ${host} (192.168.1.1): icmp_seq=${i} ttl=64 time=0.${40 + i} ms`);
    }
    lines.push(`--- ${host} ping statistics ---`, `${count} packets transmitted, ${count} received, 0% packet loss`);
    return ok(lines.join("\n"));
  },

  mount: () => ok("/dev/sda1 on / type xfs (rw,relatime)"),

  umount: (_sh, args) => (args[0] ? ok() : fail("umount: usage: umount <mountpoint>", 1)),

  systemctl: (_sh, args) => {
    const [action, unit] = args;
    if (!action) return fail("systemctl: no action given", 1);
    if (action === "status") {
      if (!unit) return ok("State: running");
      return ok(`● ${unit}.service\n   Active: active (running)`);
    }
    if (["start", "stop", "restart", "enable", "disable"].includes(action)) {
      return unit ? ok() : fail(`systemctl ${action}: unit name required`, 1);
    }
    return fail(`systemctl: unknown action '${action}'`, 1);
  },

  service: (_sh, args) => {
    const [unit, action] = args;
    if (!unit || !action) return fail("Usage: service <name> status|start|stop|restart", 2);
    if (action === "status") return ok(`${unit} is running`);
    if (["start", "stop", "restart"].includes(action)) return ok(`Redirecting to /bin/systemctl ${action} ${unit}.service`);
    return fail(`Usage: service ${unit} status|start|stop|restart`, 2);
  },

  w: (sh) =>
    ok(
      [
        ` ${sh.now().toTimeString().slice(0, 8)} up 3 days,  2:10,  1 user,  load average: 0.00, 0.01, 0.05`,
        "USER     TTY      FROM             LOGIN@   IDLE",
        "root     pts/0    192.168.1.5      09:10    0.00s",
      ].join("\n"),
    ),

  reboot: () => ok("reboot is not simulated in this lab. Your session stays open."),

  exit: () => ok("exit is disabled in this lab. Use clear to reset the screen."),

  clear: () => ok(""),

  alias: (_sh, args) => ok(args.length ? "" : "alias ll='ls -l'\nalias la='ls -A'"),

  free: () =>
    ok(
      [
        "              total        used        free      shared  buff/cache   available",
        "Mem:        4001234      812345     2100000       12345      1088889     3000000",
        "Swap:       2097148           0     2097148",
      ].join("\n"),
    ),

  top: (sh) => {
    const rows = sh.processes.map((p) => `${String(p.pid).padStart(5)} ${p.user.padEnd(9)} ${p.command}`);
    return ok(
      [
        `top - ${sh.now().toTimeString().slice(0, 8)} up 3 days,  2:10,  1 user,  load average: 0.00, 0.01, 0.05`,
        `Tasks: ${sh.processes.length} total`,
        "  PID USER      COMMAND",
        ...rows,
      ].join("\n"),
    );
  },

  dmesg: () => ok("[    0.000000] Linux version 5.14.0-362.el9.x86_64\n[    1.204311] eth0: link up"),

  more: (sh, args, stdin) => (args.length ? commands.cat(sh, args, stdin) : ok(stdin ?? "")),


  rev: (_sh, _args, stdin) => ok((stdin ?? "").split("\n").map((l) => [...l].reverse().join("")).join("\n")),

  egrep: (sh, args, stdin) => commands.grep(sh, ["-E", ...args], stdin),

  sh: (shell, args) => (args[0] ? shell.runFile(args[0], args.slice(1), false) : fail("sh: no script given", 1)),

  bash: (shell, args) => (args[0] ? shell.runFile(args[0], args.slice(1), false) : fail("bash: no script given", 1)),

  test: (sh, args) => (testArgs(sh.fs, args) ? ok() : fail("", 1)),

  "[": (sh, args) => {
    const inner = args[args.length - 1] === "]" ? args.slice(0, -1) : args;
    return testArgs(sh.fs, inner) ? ok() : fail("", 1);
  },

  read: (sh, args, stdin) => {
    const name = args[0] ?? "REPLY";
    if (!stdin) {
      sh.env[name] = "";
      return fail("", 1);
    }
    sh.env[name] = stdin.split("\n")[0];
    return ok();
  },

  vi: () => ok("vi is a full-screen editor and is not simulated in this lab. Use echo or > to write files."),

  vim: () => ok("vim is a full-screen editor and is not simulated in this lab. Use echo or > to write files."),

  init: (_sh, args) => ok(args[0] ? `init ${args[0]}: switching runlevels is not simulated in this lab.` : "usage: init 0-6"),

  runlevel: () => ok("N 5"),

  chkconfig: () => ok("chkconfig is the RHEL 6 tool. On RHEL 9 use: systemctl enable <unit>."),

  getenforce: () => ok("Enforcing"),

  setenforce: () => ok("setenforce: simulated. SELinux mode is not changed in this lab."),

  setsebool: () => ok("setsebool: simulated. No SELinux boolean was changed."),

  restorecon: () => ok("restorecon: simulated. No file context was changed."),

  "firewall-cmd": (_sh, args) => (args[0] === "--state" ? ok("running") : ok("firewall-cmd: simulated. No rule was changed.")),

  iptables: () => ok("iptables: simulated. No rule was changed in this lab."),

  exportfs: (_sh, args) => (args.includes("-v") ? ok("/srv/shared  *(rw,sync)") : ok("")),

  fdisk: (_sh, args) =>
    args[0] === "-l"
      ? ok(
          [
            "Disk /dev/sda: 20 GiB, 21474836480 bytes, 41943040 sectors",
            "Device     Boot   Start      End  Sectors Size Id Type",
            "/dev/sda1  *       2048 41940991 41938944  20G 83 Linux",
          ].join("\n"),
        )
      : ok("fdisk: interactive mode is not simulated. Use fdisk -l to list disks."),

  lsblk: () => ok("NAME   SIZE TYPE MOUNTPOINT\nsda     20G disk\n└─sda1  20G part /"),

  blkid: () => ok('/dev/sda1: UUID="6b1d9c2e-4a7f-4f2e-9d1a-3c5e8f2b7a10" TYPE="xfs"'),

  dmidecode: () => ok("dmidecode: needs root hardware access. Simulated: System Information (virtual machine)."),

  lsof: () => ok("COMMAND  PID USER  NAME\nsshd     812 root  TCP *:22 (LISTEN)"),

  file: (sh, args) => {
    const path = args[0];
    if (!path) return fail("Usage: file <name>", 1);
    const node = sh.fs.lookup(path);
    if (!node) return fail(`${path}: cannot open (No such file or directory)`, 1);
    if (node.type === "dir") return ok(`${path}: directory`);
    if (node.type === "link") return ok(`${path}: symbolic link to ${node.target}`);
    return ok(`${path}: ASCII text`);
  },

  lsattr: (sh, args) => ok(args.map((a) => `---------------- ${a}`).join("\n")),

  chattr: () => ok("chattr: simulated. File attributes are not changed in this lab."),

  getfacl: (sh, args) => {
    const path = args[0];
    if (!path) return fail("Usage: getfacl <file>", 1);
    const node = sh.fs.lookup(path);
    if (!node) return fail(`getfacl: ${path}: No such file or directory`, 1);
    return ok([`# file: ${path}`, `# owner: ${node.owner}`, `# group: ${node.group}`, "user::rw-", "group::r--", "other::r--"].join("\n"));
  },

  setfacl: () => ok("setfacl: simulated. ACLs are not changed in this lab."),

  visudo: () => ok("visudo: simulated. The sudoers file is not opened in this lab."),

  chage: (_sh, args) => {
    const user = args[args.length - 1];
    if (args[0] === "-l" && user) return ok(`Last password change: Dec 01, 2026\nPassword expires: never\nAccount expires: never`);
    return fail("chage: interactive mode is not simulated. Use chage -l <user>.", 1);
  },

  mkfs: () => ok("mkfs: simulated. No filesystem was created in this lab."),
  "mkfs.ext4": () => ok("mkfs.ext4: simulated. No filesystem was created in this lab."),
  "mkfs.xfs": () => ok("mkfs.xfs: simulated. No filesystem was created in this lab."),
  mkswap: () => ok("mkswap: simulated. No swap area was created."),
  swapon: () => ok("swapon: simulated. Swap is not changed in this lab."),
  swapoff: () => ok("swapoff: simulated. Swap is not changed in this lab."),
  dd: () => ok("dd: simulated. No data was copied in this lab."),
  partprobe: () => ok("partprobe: simulated."),
  partx: () => ok("partx: simulated."),
  kpartx: () => ok("kpartx: simulated."),
  e2fsck: () => ok("e2fsck: simulated. The filesystem was not checked."),
  resize2fs: () => ok("resize2fs: simulated. No filesystem was resized."),
  xfs_growfs: () => ok("xfs_growfs: simulated. No filesystem was resized."),

  pvcreate: (_sh, args) => ok(args[0] ? `Physical volume "${args[0]}" successfully created. (simulated)` : "usage: pvcreate <device>"),
  vgcreate: (_sh, args) => ok(args[0] ? `Volume group "${args[0]}" successfully created. (simulated)` : "usage: vgcreate <name> <device>"),
  vgextend: () => ok("Volume group extended. (simulated)"),
  lvcreate: (_sh, args) => ok(args.length ? "Logical volume created. (simulated)" : "usage: lvcreate -L <size> -n <name> <vg>"),
  lvextend: () => ok("Size of logical volume extended. (simulated)"),
  lvresize: () => ok("Size of logical volume resized. (simulated)"),
  pvs: () => ok("PV         VG   Fmt  Attr PSize  PFree\n/dev/sdb  vg1  lvm2 a--  10.00g 4.00g"),
  vgs: () => ok("VG  #PV #LV #SN Attr   VSize  VFree\nvg1   1   1   0 wz--n- 10.00g 4.00g"),
  lvs: () => ok("LV   VG  Attr       LSize\nlv1  vg1 -wi-a----- 6.00g"),
  lvdisplay: () => ok("--- Logical volume ---\nLV Path   /dev/vg1/lv1\nLV Size   6.00 GiB"),

  rpm: (_sh, args) => {
    const flag = args[0] ?? "";
    if (flag === "-qa") return ok("bash-5.1.8-6.el9.x86_64\ncoreutils-8.32-34.el9.x86_64\nfindutils-4.8.0-5.el9.x86_64");
    if (flag.startsWith("-q") && flag.includes("l") && args[1]) return ok(`/usr/bin/${args[1]}\n/usr/share/doc/${args[1]}`);
    if (flag.startsWith("-q") && flag.includes("p") && args[1]) return ok(`libc.so.6()(64bit)\nglibc >= 2.34`);
    if (flag.startsWith("-q") && args[1]) return ok(`${args[1]}-1.0-1.el9.x86_64`);
    return fail("rpm: usage: rpm -qa | -q <pkg> | -ql <pkg> | -qpR <file>", 1);
  },

  yum: (_sh, args) => yumCmd(args),
  dnf: (_sh, args) => yumCmd(args),

  ssh: (_sh, args) => fail(`ssh: connect to host ${args[args.length - 1] ?? "host"} port 22: Connection refused (simulated: no remote host)`, 255),
  scp: () => fail("scp: no remote host in this lab (simulated)", 1),
  rsync: () => fail("rsync: no remote host in this lab (simulated)", 1),
  ftp: () => fail("ftp: connect: Connection refused (simulated: no remote host)", 1),
  "ssh-keygen": () => ok("Generating public/private rsa key pair (simulated). Key files are not written in this lab."),

  nmcli: (_sh, args) =>
    args[0] === "device" || args[0] === "dev"
      ? ok("DEVICE  TYPE      STATE      CONNECTION\neth0    ethernet  connected  Wired connection 1\nlo      loopback  unmanaged  --")
      : ok("nmcli: simulated. Use nmcli device to list interfaces."),

  man: (_sh, args) => fail(`No manual entry for ${args[0] ?? ""} in this lab. Use the notes page cited in the Commands panel.`, 16),
};

/**
 * Text for head and tail: the named file when one is given, otherwise piped input.
 * Returns an error result when the file is missing.
 */
function textInput(sh: Shell, files: string[], stdin: string | null | undefined, cmd: string): string | RunResult {
  if (files.length === 0) return stdin ?? "";
  const node = sh.fs.lookup(files[0]);
  if (!node) return fail(`${cmd}: cannot open '${files[0]}' for reading: No such file or directory`);
  if (node.type !== "file") return fail(`${cmd}: error reading '${files[0]}': Is a directory`);
  return node.content;
}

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
  /** File creation mask for this session (default 022, as on RHEL). */
  umask = 0o022;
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
        if (line[i + 1] === "(" && line[i + 2] === "(") {
          const end = findClose(line, i + 1);
          if (end > 0) {
            const expr = this.expand(line.slice(i + 3, end - 1)).replace(/[A-Za-z_]\w*/g, (name) => this.env[name] ?? "0");
            const v = evalArith(expr);
            out += Number.isNaN(v) ? "0" : String(v);
            i = end;
            continue;
          }
        }
        if (line[i + 1] === "(") {
          const end = findClose(line, i + 1);
          if (end > 0) {
            out += this.capture(line.slice(i + 2, end));
            i = end;
            continue;
          }
        }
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

  /** Run one typed line. Scripts and lines with several commands go through execScript. */
  run(line: string): RunResult {
    const trimmed = line.trim();
    if (trimmed === "") return ok();
    this.history.push(trimmed);
    if (trimmed.startsWith("#")) return ok();
    if (splitTopLevel(trimmed, ";").length > 1 || /^(if|for|while)\b/.test(trimmed)) return this.execScript([trimmed]);
    return this.exec(trimmed);
  }

  /** Run one simple command line: assignment, pipes, redirection. No history, no ; splitting. */
  exec(trimmed: string): RunResult {
    if (/^[A-Za-z_]\w*=/.test(trimmed) && !/\s/.test(trimmed.split("=")[0])) {
      const eq = trimmed.indexOf("=");
      this.env[trimmed.slice(0, eq)] = tokenize(this.expand(trimmed.slice(eq + 1))).join(" ");
      return this.finish(ok());
    }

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
      if (name.startsWith("./") || name.startsWith("/")) {
        return this.runFile(name, args, true);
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

  /** Run a multi-line script (or a few ;-separated commands) and return its combined output. */
  execScript(lines: string[]): RunResult {
    const parts: string[] = [];
    for (const raw of lines) {
      const line = raw.trim();
      if (line === "" || line.startsWith("#")) continue;
      for (const piece of splitTopLevel(line, ";")) if (piece) parts.push(...splitKeywords(piece));
    }
    const { output, status } = this.execStmts(parseScript(parts));
    return this.finish({ output: output.join("\n").replace(/\n$/, ""), status });
  }

  private execStmts(stmts: Stmt[]): { output: string[]; status: number } {
    const out: string[] = [];
    let status = 0;
    for (const s of stmts) {
      if (s.kind === "cmd") {
        const r = this.exec(s.text);
        if (r.output) out.push(r.output);
        status = r.status;
        continue;
      }
      if (s.kind === "for") {
        if (!s.name) {
          out.push("bash: syntax error in for loop");
          status = 2;
          continue;
        }
        for (const word of tokenize(this.expand(s.words))) {
          this.env[s.name] = word;
          const r = this.execStmts(s.body);
          out.push(...r.output);
          status = r.status;
        }
        continue;
      }
      if (s.kind === "while") {
        let passes = 0;
        while (this.evalCond(s.cond)) {
          if (++passes > MAX_LOOP) {
            out.push(`bash: while: stopped after ${MAX_LOOP} passes`);
            status = 1;
            break;
          }
          const r = this.execStmts(s.body);
          out.push(...r.output);
          status = r.status;
        }
        continue;
      }
      let ran = false;
      for (const b of s.branches) {
        if (this.evalCond(b.cond)) {
          const r = this.execStmts(b.body);
          out.push(...r.output);
          status = r.status;
          ran = true;
          break;
        }
      }
      if (!ran && s.otherwise) {
        const r = this.execStmts(s.otherwise);
        out.push(...r.output);
        status = r.status;
      } else if (!ran) {
        status = 0;
      }
    }
    return { output: out, status };
  }

  /** Condition of an if or elif: [ ... ] or test, otherwise the status of a command. */
  private evalCond(cond: string): boolean {
    const c = cond.trim();
    if (c.startsWith("[") && c.endsWith("]")) {
      return testArgs(this.fs, tokenize(this.expand(c.slice(1, -1))));
    }
    if (c.startsWith("test ")) return testArgs(this.fs, tokenize(this.expand(c.slice(5))));
    return this.exec(c).status === 0;
  }

  /** Run a script file. ./name needs the executable bit; sh and bash do not. */
  runFile(path: string, args: string[], needExec: boolean): RunResult {
    const node = this.fs.lookup(path);
    if (!node || node.type !== "file") {
      return this.finish(fail(`bash: ${path}: No such file or directory`, 127));
    }
    if (needExec && (node.mode & 0o111) === 0) {
      return this.finish(fail(`bash: ${path}: Permission denied`, 126));
    }
    const saved = args.map((_, i) => this.env[String(i + 1)]);
    args.forEach((a, i) => {
      this.env[String(i + 1)] = a;
    });
    try {
      return this.finish(this.execScript(node.content.split("\n")));
    } finally {
      args.forEach((_, i) => {
        const k = String(i + 1);
        if (saved[i] === undefined) delete this.env[k];
        else this.env[k] = saved[i];
      });
    }
  }

  /** Output of a command used inside $(...). */
  private capture(inner: string): string {
    return this.exec(inner.trim()).output.replace(/\n+$/, "");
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
