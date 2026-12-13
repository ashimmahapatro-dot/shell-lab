import { VirtualFs, type Node, type DirNode, type AclEntry } from "./fs";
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
  return tokenizeWords(segment).map((w) => w.text);
}

/** Words of a command line; glob is true when the word has an unquoted *, ? or [. */
export function tokenizeWords(segment: string): { text: string; glob: boolean }[] {
  const words: { text: string; glob: boolean }[] = [];
  let cur = "";
  let glob = false;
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
      if (started) words.push({ text: cur, glob });
      cur = "";
      glob = false;
      started = false;
    } else {
      if (ch === "*" || ch === "?" || ch === "[") glob = true;
      cur += ch;
      started = true;
    }
  }
  if (started) words.push({ text: cur, glob });
  return words;
}

/** Shell glob (* ? [abc] [a-z] [!a]) to a regex for one path part. */
function globPartRegex(part: string): RegExp {
  let re = "";
  for (let i = 0; i < part.length; i++) {
    const ch = part[i];
    if (ch === "*") re += "[^/]*";
    else if (ch === "?") re += "[^/]";
    else if (ch === "[") {
      const end = part.indexOf("]", i + 2);
      if (end < 0) re += "\\[";
      else {
        let body = part.slice(i + 1, end);
        if (body.startsWith("!")) body = "^" + body.slice(1);
        re += `[${body.replace(/\\/g, "\\\\")}]`;
        i = end;
      }
    } else re += ch.replace(/[.+^${}()|\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/**
 * Expand a glob word against the filesystem, as bash does: matches are sorted,
 * hidden names need a leading dot in the pattern, and no match leaves the word as it is.
 */
export function expandGlob(fs: VirtualFs, word: string): string[] {
  const absolute = word.startsWith("/");
  const parts = word.split("/").filter((p, i) => p !== "" || i === 0);
  let paths: string[] = [absolute ? "/" : ""];
  for (const part of absolute ? parts.slice(1) : parts) {
    const next: string[] = [];
    const join = (base: string, name: string) => (base === "" ? name : base === "/" ? `/${name}` : `${base}/${name}`);
    if (!/[*?[]/.test(part)) {
      for (const base of paths) if (fs.lookup(join(base, part) || ".")) next.push(join(base, part));
    } else {
      const re = globPartRegex(part);
      for (const base of paths) {
        const dir = fs.lookup(base === "" ? "." : base);
        if (!dir || dir.type !== "dir") continue;
        for (const name of fs.entryNames(dir)) {
          if (name.startsWith(".") && !part.startsWith(".")) continue;
          if (re.test(name)) next.push(join(base, name));
        }
      }
    }
    paths = next;
    if (paths.length === 0) return [word];
  }
  return paths.sort();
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
  // "+" after the mode means the file has ACL entries; "." is the SELinux context mark.
  const mark = node.acl && node.acl.length > 0 ? "+" : ".";
  return `${ino}${modeString(node)}${mark} 1 ${node.owner.padEnd(8)}${node.group.padEnd(8)}${String(size).padStart(6)} Dec 12 17:00 ${name}${link}`;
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

/**
 * Turn a grep basic regular expression into a JavaScript one.
 * In basic syntax \+ \? \{ \} \| \( \) are special and + ? { } | ( ) are plain
 * characters (notes p.121-122: [0-9]\+ and [0-9]\{3\}).
 */
function breToJs(p: string): string {
  let out = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "\\" && i + 1 < p.length) {
      const n = p[++i];
      out += "+?{}|()".includes(n) ? n : `\\${n}`;
    } else out += "+?{}|()".includes(c) ? `\\${c}` : c;
  }
  return out;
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
    const number = args.includes("-n");
    args = args.filter((a) => a !== "-n");
    const numbered = (t: string) =>
      number ? t.replace(/\n$/, "").split("\n").map((l, i) => `${String(i + 1).padStart(6)}\t${l}`).join("\n") : t;
    if (args.length === 0) return ok(numbered(stdin ?? ""));
    const chunks: string[] = [];
    for (const path of args) {
      const node = sh.fs.lookup(path);
      if (!node) return fail(`cat: ${path}: No such file or directory`);
      if (node.type !== "file") return fail(`cat: ${path}: Is a directory`);
      chunks.push(node.content);
    }
    return ok(numbered(chunks.join("\n")));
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

  // grep with the options in the notes (p.120-124): -i -v -n -c -w -E, -A/-B/-C context, -l, -r.
  grep: (sh, args, stdin) => {
    const flags = new Set<string>();
    const rest: string[] = [];
    let after = 0;
    let before = 0;
    let contextGiven = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const ctx = a.match(/^-([ABC])(\d*)$/);
      if (ctx) {
        const n = Number(ctx[2] !== "" ? ctx[2] : args[++i]);
        if (!Number.isInteger(n) || n < 0) return fail(`grep: ${args[i] ?? ""}: invalid context length argument`, 2);
        contextGiven = true;
        if (ctx[1] !== "B") after = n;
        if (ctx[1] !== "A") before = n;
      } else if (a.startsWith("-") && a.length > 1) {
        for (const ch of a.slice(1)) flags.add(ch);
      } else rest.push(a);
    }
    const [pattern, ...paths] = rest;
    if (pattern === undefined) return fail("Usage: grep [OPTION]... PATTERNS [FILE]...", 2);

    let re: RegExp;
    try {
      const body = flags.has("E") ? pattern : breToJs(pattern);
      re = new RegExp(flags.has("w") ? `\\b(?:${body})\\b` : body, flags.has("i") ? "i" : "");
    } catch {
      return fail(`grep: Invalid regular expression`, 2);
    }

    // Collect the inputs: stdin, named files, or (with -r) every file under a folder.
    const recursive = flags.has("r") || flags.has("R");
    const inputs: { name: string; text: string }[] = [];
    const walk = (path: string, node: Node) => {
      if (node.type === "file") inputs.push({ name: path, text: node.content });
      else if (node.type === "dir") {
        for (const [child, n] of Object.entries(node.children).sort(([x], [y]) => x.localeCompare(y))) {
          walk(path === "." ? child : `${path.replace(/\/$/, "")}/${child}`, n);
        }
      }
    };
    if (paths.length === 0 && recursive) walk(".", sh.fs.lookup(".") as Node);
    else if (paths.length === 0) inputs.push({ name: "(standard input)", text: stdin ?? "" });
    for (const p of paths) {
      const node = sh.fs.lookup(p);
      if (!node) return fail(`grep: ${p}: No such file or directory`, 2);
      if (node.type === "dir" && !recursive) return fail(`grep: ${p}: Is a directory`, 2);
      walk(p, node);
    }
    const showName = !flags.has("h") && (inputs.length > 1 || recursive);

    const out: string[] = [];
    let total = 0;
    let lastPrinted: { name: string; index: number } | null = null;
    for (const { name, text } of inputs) {
      const lines = text.replace(/\n$/, "").split("\n");
      const hits = lines.map((l) => re.test(l) !== flags.has("v"));
      const count = hits.filter(Boolean).length;
      total += count;
      if (flags.has("l")) {
        if (count > 0) out.push(name);
        continue;
      }
      if (flags.has("c")) {
        out.push(showName ? `${name}:${count}` : String(count));
        continue;
      }
      // Which lines to print: every hit plus its context.
      const show = new Set<number>();
      hits.forEach((h, i) => {
        if (!h) return;
        for (let j = Math.max(0, i - before); j <= Math.min(lines.length - 1, i + after); j++) show.add(j);
      });
      for (const i of [...show].sort((x, y) => x - y)) {
        const gap = lastPrinted && (lastPrinted.name !== name || i > lastPrinted.index + 1);
        if (contextGiven && gap) out.push("--");
        const sep = hits[i] ? ":" : "-";
        const prefix = (showName ? name + sep : "") + (flags.has("n") ? `${i + 1}${sep}` : "");
        out.push(prefix + lines[i]);
        lastPrinted = { name, index: i };
      }
    }
    return { output: out.join("\n"), status: total > 0 ? 0 : 1 };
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
    const { flags } = parseFlags(args);
    const kAt = args.findIndex((a) => a === "-k" || /^-[a-z]*k$/.test(a));
    const files = args.filter((a, i) => !a.startsWith("-") && !(kAt >= 0 && i === kAt + 1));
    let text = stdin ?? "";
    if (files[0] !== undefined) {
      const node = sh.fs.lookup(files[0]);
      if (!node) return fail(`sort: cannot read: ${files[0]}: No such file or directory`, 2);
      if (node.type !== "file") return fail(`sort: ${files[0]}: Is a directory`, 2);
      text = node.content;
    }
    // -k N sorts by column N (notes p.22-23); its value lands in rest.
    const kIdx = args.findIndex((a) => /^-[a-z]*k/.test(a));
    const kAfter = kIdx >= 0 ? args[kIdx].replace(/^-[a-z]*k/, "") : "";
    const kVal = kIdx >= 0 ? kAfter || args[kIdx + 1] : undefined;
    const col = kVal ? Math.max(1, parseInt(kVal, 10) || 1) : 0;
    const key = (l: string) => (col ? l.trim().split(/\s+/).slice(col - 1).join(" ") : l);
    let sorted = text.split("\n").filter((l) => l.length > 0);
    const numeric = flags.has("n");
    sorted.sort((a, b) => {
      if (numeric) {
        const d = (parseFloat(key(a)) || 0) - (parseFloat(key(b)) || 0);
        if (d !== 0) return d;
      }
      return key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
    });
    if (flags.has("r")) sorted.reverse();
    if (flags.has("u")) sorted = sorted.filter((l, i) => i === 0 || l !== sorted[i - 1]);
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
    const kept = flags.has("d") ? out.filter((o) => o.n > 1) : flags.has("u") ? out.filter((o) => o.n === 1) : out;
    return ok(kept.filter((o) => o.text !== "" || o.n > 0).map((o) => (flags.has("c") ? `${String(o.n).padStart(7)} ${o.text}` : o.text)).join("\n"));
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
      if (node.attrs?.includes("i") || node.attrs?.includes("a")) {
        return fail(`rm: cannot remove '${path}': Operation not permitted`);
      }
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
    // Tests from the notes (p.183-186): -name -iname -type -empty -size -perm -user -group -mtime -atime -ctime.
    const start = args[0] && !args[0].startsWith("-") ? args[0] : ".";
    const tests: ((path: string, node: Node) => boolean)[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      const v = args[i + 1];
      if (a === "-name" || a === "-iname") {
        const re = globToRegex(v ?? "");
        const rx = a === "-iname" ? new RegExp(re.source, "i") : re;
        tests.push((p) => rx.test(p.split("/").pop() ?? p));
        i++;
      } else if (a === "-type") {
        tests.push((_p, n) => (v === "f" && n.type === "file") || (v === "d" && n.type === "dir") || (v === "l" && n.type === "link"));
        i++;
      } else if (a === "-empty") {
        tests.push((_p, n) => (n.type === "file" && n.content.length === 0) || (n.type === "dir" && Object.keys(n.children).length === 0));
      } else if (a === "-size") {
        const m = /^([+-]?)(\d+)([ckMG]?)$/.exec(v ?? "");
        if (!m) return fail(`find: invalid argument '${v}' to '-size'`, 1);
        const unit = { c: 1, k: 1024, M: 1024 ** 2, G: 1024 ** 3, "": 512 }[m[3] as "c" | "k" | "M" | "G" | ""];
        const n = Number(m[2]);
        tests.push((_p, node) => {
          if (node.type !== "file") return false;
          const size = Math.ceil(node.content.length / unit);
          return m[1] === "+" ? size > n : m[1] === "-" ? size < n : size === n;
        });
        i++;
      } else if (a === "-perm") {
        const all = (v ?? "").startsWith("-");
        const want = parseInt((v ?? "").replace(/^[-/]/, ""), 8);
        tests.push((_p, n) => (all ? (n.mode & want) === want : (n.mode & 0o7777) === want));
        i++;
      } else if (a === "-user" || a === "-group") {
        tests.push((_p, n) => (a === "-user" ? n.owner : n.group) === v);
        i++;
      } else if (a === "-mtime" || a === "-atime" || a === "-ctime") {
        // Every file in the lab was changed today (age 0 days).
        const m = /^([+-]?)(\d+)$/.exec(v ?? "");
        if (!m) return fail(`find: invalid argument '${v}' to '${a}'`, 1);
        const n = Number(m[2]);
        tests.push(() => (m[1] === "+" ? 0 > n : m[1] === "-" ? 0 < n : n === 0));
        i++;
      }
    }
    const root = sh.fs.lookup(start);
    if (!root) return fail(`find: '${start}': No such file or directory`, 1);
    const out: string[] = [];
    const walk = (path: string, node: Node) => {
      if (tests.every((t) => t(path, node))) out.push(path);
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
      if (node.attrs?.includes("i")) return fail(`chmod: changing permissions of '${t}': Operation not permitted`);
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
    const name = args.filter((a, i) => !a.startsWith("-") && !["-G", "-s"].includes(args[i - 1]))[0];
    if (!name) return fail("useradd: no user name given", 2);
    if (sh.accounts.users[name]) return fail(`useradd: user '${name}' already exists`, 9);
    const gid = sh.accounts.groups[name] ? sh.accounts.groups[name].gid : sh.accounts.nextGid();
    if (!sh.accounts.groups[name]) sh.accounts.addGroup(name, gid);
    const opt = (f: string) => {
      const i = args.indexOf(f);
      return i >= 0 ? args[i + 1] : undefined;
    };
    const extra = (opt("-G") ?? "").split(",").filter(Boolean);
    for (const g of extra) if (!sh.accounts.groups[g]) return fail(`useradd: group '${g}' does not exist`, 6);
    sh.accounts.addUser(name, sh.accounts.nextUid(), gid, `/home/${name}`, opt("-s") ?? "/bin/bash");
    for (const g of extra) sh.accounts.groups[g].members.push(name);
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

  groupdel: (sh, args) => {
    const name = args[0];
    const g = name ? sh.accounts.groups[name] : undefined;
    if (!g) return fail(`groupdel: group '${name ?? ""}' does not exist`, 6);
    // A group that is some user's primary group cannot be removed (notes p.48).
    const owner = Object.values(sh.accounts.users).find((u) => u.gid === g.gid);
    if (owner) return fail(`groupdel: cannot remove the primary group of user '${owner.name}'`, 8);
    delete sh.accounts.groups[name];
    return ok();
  },

  groupmod: (sh, args) => {
    const i = args.indexOf("-g");
    const name = args[args.length - 1];
    const g = sh.accounts.groups[name];
    if (i < 0 || !args[i + 1]) return fail("groupmod: use groupmod -g <gid> <group> in this lab", 2);
    if (!g) return fail(`groupmod: group '${name}' does not exist`, 6);
    const gid = Number(args[i + 1]);
    for (const u of Object.values(sh.accounts.users)) if (u.gid === g.gid) u.gid = gid;
    g.gid = gid;
    return ok();
  },

  usermod: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    if (flags.has("G")) {
      const [list, user] = rest;
      if (!sh.accounts.users[user]) return fail(`usermod: user '${user}' does not exist in /etc/passwd`, 6);
      const wanted = (list ?? "").split(",").filter(Boolean);
      for (const name of wanted) {
        if (!sh.accounts.groups[name]) return fail(`usermod: group '${name}' does not exist`, 6);
      }
      // -G alone replaces the secondary groups; -aG appends (notes p.46-47, p.82).
      if (!flags.has("a")) {
        for (const g of Object.values(sh.accounts.groups)) {
          if (!wanted.includes(g.name)) g.members = g.members.filter((m) => m !== user);
        }
      }
      for (const name of wanted) {
        const g = sh.accounts.groups[name];
        if (!g.members.includes(user)) g.members.push(user);
      }
      return ok();
    }
    if (flags.has("u")) {
      const [uid, user] = rest;
      const u = sh.accounts.users[user];
      if (!u) return fail(`usermod: user '${user}' does not exist in /etc/passwd`, 6);
      u.uid = Number(uid);
      return ok();
    }
    const user = rest[rest.length - 1];
    const u = sh.accounts.users[user];
    const value = rest[0];
    if (flags.has("c") || flags.has("d") || flags.has("s") || flags.has("g")) {
      if (!u) return fail(`usermod: user '${user}' does not exist`, 6);
      if (rest.length < 2) return fail("usermod: option needs a value", 2);
      if (flags.has("c")) u.comment = value;
      if (flags.has("d")) u.home = value;
      if (flags.has("s")) u.shell = value;
      if (flags.has("g")) {
        const g = sh.accounts.groups[value];
        if (!g) return fail(`usermod: group '${value}' does not exist`, 6);
        u.gid = g.gid;
      }
      return ok();
    }
    return fail("usermod: options in this lab: -aG -G -g -u -c -d -s", 2);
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
    // No flag: set a password. The lab does not store it; /etc/shadow stops showing !!.
    u.hasPassword = true;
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
      return ok(list.map((u) => `${u.name}:x:${u.uid}:${u.gid}:${u.comment}:${u.home}:${u.shell}`).join("\n"));
    }
    return fail("getent: only group and passwd are supported in this lab", 2);
  },

  who: (sh, args) => args.includes("-r") ? ok("         run-level 5  Dec 12 08:00") : ok(sh.logins.slice(0, 1).map((l) => l.replace(/\s+\(.*\)$/, "")).join("\n") || `${sh.user}  pts/0`),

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

  readlink: (sh, args) => {
    const { flags, rest } = parseFlags(args);
    const path = rest[0];
    if (!path) return fail("readlink: missing operand", 1);
    const node = sh.fs.lookup(path, false);
    if (!node) return fail("", 1);
    if (flags.has("f")) return ok(sh.fs.normalize(node.type === "link" ? node.target : path));
    return node.type === "link" ? ok(node.target) : fail("", 1);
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
      if (!member) return ok(entries.filter((e) => e.kind !== "dir").map((e) => e.content).join(""));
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

  systemctl: (sh, args) => {
    const [action, unit] = args;
    if (!action) return fail("systemctl: no action given", 1);
    if (action === "status") {
      if (!unit) return ok("State: running");
      return ok(`● ${unit}.service\n   Active: active (running)`);
    }
    if (action === "get-default") return ok(sh.defaultTarget);
    if (action === "set-default") {
      if (!unit || !/\.target$/.test(unit)) return fail("systemctl set-default: give a target, e.g. multi-user.target", 1);
      sh.defaultTarget = unit;
      return ok(`Created symlink /etc/systemd/system/default.target → /usr/lib/systemd/system/${unit}.`);
    }
    const name = (unit ?? "").replace(/\.service$/, "");
    if (action === "is-enabled") return name ? (sh.enabled.has(name) ? ok("enabled") : fail("disabled", 1)) : fail("systemctl is-enabled: unit name required", 1);
    if (action === "is-active") return name ? ok("active") : fail("systemctl is-active: unit name required", 1);
    if (["start", "stop", "restart", "enable", "disable", "reload"].includes(action)) {
      if (!name) return fail(`systemctl ${action}: unit name required`, 1);
      if (action === "enable") sh.enabled.add(name);
      if (action === "disable") sh.enabled.delete(name);
      return ok();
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


  // chattr +i (immutable) and +a (append-only), notes p.109-110.
  chattr: (sh, args) => {
    const [spec, ...targets] = args;
    if (!spec || !/^[+-=][ia]+$/.test(spec) || targets.length === 0) {
      return fail("Usage: chattr [-+=ia] files...", 1);
    }
    for (const t of targets) {
      const node = sh.fs.lookup(t);
      if (!node) return fail(`chattr: No such file or directory while trying to stat ${t}`, 1);
      const letters = spec.slice(1);
      let attrs = node.attrs ?? "";
      if (spec[0] === "=") attrs = letters;
      else if (spec[0] === "+") for (const l of letters) { if (!attrs.includes(l)) attrs += l; }
      else attrs = [...attrs].filter((l) => !letters.includes(l)).join("");
      node.attrs = attrs;
    }
    return ok();
  },

  lsattr: (sh, args) => {
    const targets = args.length > 0 ? args : Object.keys((sh.fs.lookup(".") as { children?: object })?.children ?? {});
    const out: string[] = [];
    for (const t of targets) {
      const node = sh.fs.lookup(t);
      if (!node) return fail(`lsattr: No such file or directory while trying to stat ${t}`, 1);
      // ext4 shows e (extents) on every file; i and a sit in their usual columns.
      const cols = "----------------------".split("");
      if (node.attrs?.includes("i")) cols[4] = "i";
      if (node.attrs?.includes("a")) cols[5] = "a";
      cols[14] = "e";
      out.push(`${cols.join("")} ${args.length > 0 ? t : `./${t}`}`);
    }
    return ok(out.join("\n"));
  },

  getfacl: (sh, args) => {
    const paths = args.filter((a) => !a.startsWith("-"));
    if (paths.length === 0) return fail("Usage: getfacl [-R] file ...", 1);
    const blocks: string[] = [];
    for (const path of paths) {
      const node = sh.fs.lookup(path);
      if (!node) return fail(`getfacl: ${path}: No such file or directory`, 1);
      const triple = (shift: number) =>
        (node.mode & (4 << shift) ? "r" : "-") + (node.mode & (2 << shift) ? "w" : "-") + (node.mode & (1 << shift) ? "x" : "-");
      const lines = [`# file: ${path.replace(/^\//, "")}`, `# owner: ${node.owner}`, `# group: ${node.group}`, `user::${triple(6)}`];
      const acl = node.acl ?? [];
      for (const e of acl.filter((e) => e.kind === "user")) lines.push(`user:${e.name}:${e.perms}`);
      lines.push(`group::${triple(3)}`);
      for (const e of acl.filter((e) => e.kind === "group")) lines.push(`group:${e.name}:${e.perms}`);
      if (acl.length > 0) {
        // The mask is the most any named entry or the owning group can get.
        const all = [triple(3), ...acl.map((e) => e.perms)];
        const has = (i: number, ch: string) => all.some((p) => p[i] === ch);
        lines.push(`mask::${has(0, "r") ? "r" : "-"}${has(1, "w") ? "w" : "-"}${has(2, "x") ? "x" : "-"}`);
      }
      lines.push(`other::${triple(0)}`);
      blocks.push(lines.join("\n"));
    }
    return ok(blocks.join("\n\n"));
  },

  // setfacl -m u:NAME:rwx / g:NAME:rw, -x u:NAME, -b, -R (notes p.98-108).
  setfacl: (sh, args) => {
    let recursive = false;
    let action: "m" | "x" | "b" | null = null;
    let spec = "";
    const targets: string[] = [];
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (/^-[Rmxb]+$/.test(a)) {
        if (a.includes("R")) recursive = true;
        if (a.includes("b")) action = "b";
        if (a.includes("m") || a.includes("x")) {
          action = a.includes("m") ? "m" : "x";
          spec = args[++i] ?? "";
        }
      } else targets.push(a);
    }
    if (!action || targets.length === 0 || (action !== "b" && !spec)) {
      return fail("Usage: setfacl [-R] {-m|-x} acl_spec file ... | setfacl -b file ...", 2);
    }
    const entries: AclEntry[] = [];
    if (action !== "b") {
      for (const part of spec.split(",")) {
        const m = part.match(/^(u|user|g|group):([^:]+)(?::([rwx-]{1,3}))?$/);
        if (!m || (action === "m" && !m[3])) return fail(`setfacl: Option -${action}: Invalid argument near character 1`, 2);
        const kind = m[1].startsWith("u") ? "user" : "group";
        if (kind === "user" && !sh.accounts.users[m[2]]) return fail(`setfacl: Option -${action}: Invalid argument near character 3`, 2);
        if (kind === "group" && !sh.accounts.groups[m[2]]) return fail(`setfacl: Option -${action}: Invalid argument near character 3`, 2);
        const p = m[3] ?? "";
        const perms = `${p.includes("r") ? "r" : "-"}${p.includes("w") ? "w" : "-"}${p.includes("x") ? "x" : "-"}`;
        entries.push({ kind, name: m[2], perms });
      }
    }
    const apply = (n: Node) => {
      let acl = n.acl ?? [];
      if (action === "b") acl = [];
      for (const e of entries) {
        acl = acl.filter((x) => !(x.kind === e.kind && x.name === e.name));
        if (action === "m") acl.push(e);
      }
      n.acl = acl;
      if (recursive && n.type === "dir") for (const c of Object.values(n.children)) apply(c);
    };
    for (const t of targets) {
      const node = sh.fs.lookup(t);
      if (!node) return fail(`setfacl: ${t}: No such file or directory`, 1);
      apply(node);
    }
    return ok();
  },

  visudo: () => ok("visudo: simulated. The sudoers file is not opened in this lab."),

  chage: (sh, args) => {
    const name = args[args.length - 1];
    const u = name ? sh.accounts.users[name] : undefined;
    if (!u) return fail(`chage: user '${name ?? ""}' does not exist in /etc/passwd`, 1);
    const opt = (f: string) => {
      const i = args.indexOf(f);
      return i >= 0 ? args[i + 1] : undefined;
    };
    if (args[0] === "-l") {
      const max = u.maxDays === 99999 ? "never" : `${u.maxDays} days after the last change`;
      return ok(
        `Last password change\t\t\t\t\t: Dec 01, 2026\nPassword expires\t\t\t\t\t: ${max}\nAccount expires\t\t\t\t\t\t: ${u.expires || "never"}\nMaximum number of days between password change\t\t: ${u.maxDays}`,
      );
    }
    const e = opt("-E");
    const m = opt("-M");
    if (e !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(e) && e !== "-1") return fail(`chage: invalid date '${e}'`, 1);
      u.expires = e === "-1" ? "" : e;
    }
    if (m !== undefined) u.maxDays = Number(m);
    if (e === undefined && m === undefined) return fail("chage: interactive mode is not simulated. Use -l, -E YYYY-MM-DD or -M <days>.", 1);
    return ok();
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
  /** systemd default target (systemctl get-default / set-default). */
  defaultTarget = "graphical.target";
  /** Services enabled at boot (systemctl enable / disable / is-enabled). */
  enabled = new Set<string>(["sshd", "crond", "rsyslog"]);

  /** Write /etc/passwd, /etc/group and /etc/shadow from the account model. */
  syncAccountFiles(): void {
    this.fs.mkdirp("/etc");
    const put = (path: string, text: string, mode: number) => {
      const n = this.fs.lookup(path);
      if (n && n.type === "file") n.content = text;
      else this.fs.writeFile(path, text, { mode });
    };
    put("/etc/passwd", this.accounts.passwdText(), 0o644);
    put("/etc/group", this.accounts.groupText(), 0o644);
    put("/etc/shadow", this.accounts.shadowText(), 0o000);
  }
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
    // Redirections at the end of the line, read right to left:
    // > and 1> send normal output, 2> sends errors, &> sends both; >> appends (notes p.125).
    const redirects: { fd: 1 | 2 | 3; path: string; append: boolean }[] = [];
    for (;;) {
      const redir = body.match(/^(.*?)\s*(&>|[12]?>>?)\s*(\S+)$/);
      if (!redir || redir[1].trim() === "" || redir[1].trim().endsWith("|")) break;
      const op = redir[2];
      const fd = op === "&>" ? 3 : op.startsWith("2") ? 2 : 1;
      redirects.unshift({ fd, path: redir[3], append: op.endsWith(">>") });
      body = redir[1].trim();
    }

    const stages = splitTopLevel(body, "|");
    let stdin: string | null = null;
    let status = 0;
    for (const stage of stages) {
      this.syncAccountFiles();
      const words = tokenizeWords(stage).flatMap((w) => (w.glob ? expandGlob(this.fs, w.text) : [w.text]));
      const [name, ...args] = words;
      if (!name) {
        return this.finish(fail("bash: syntax error near unexpected token `|'", 2));
      }
      if (name.startsWith("./") || name.startsWith("/")) {
        return this.runFile(name, args, true);
      }
      const handler = commands[name];
      const result: RunResult = handler ? handler(this, args, stdin) : fail(`bash: ${name}: command not found`, 127);
      stdin = result.output;
      status = result.status;
    }
    // Like bash, a pipeline's status is the status of its last command.
    const text = (stdin ?? "").replace(/\n$/, "");
    if (redirects.length === 0) return this.finish({ output: text, status });

    // A failed command's text is its error message; a successful one's is normal output.
    const isErr = status !== 0 && text !== "";
    let shownOut = isErr ? "" : text;
    let shownErr = isErr ? text : "";
    for (const r of redirects) {
      const goes = (r.fd === 1 || r.fd === 3 ? shownOut : "") + (r.fd === 2 || r.fd === 3 ? shownErr : "");
      const content = r.fd === 1 && !isErr ? `${goes}\n` : goes === "" ? "" : `${goes}\n`;
      const err = this.fs.writeFile(r.path, content, {
        append: r.append,
        owner: this.user,
        group: this.groupOf(this.user),
        mode: 0o666 & ~this.umask,
      });
      if (err) return this.finish(fail(`bash: ${err}`, 1));
      if (r.fd === 1 || r.fd === 3) shownOut = "";
      if (r.fd === 2 || r.fd === 3) shownErr = "";
    }
    return this.finish({ output: [shownOut, shownErr].filter((s) => s !== "").join("\n"), status });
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
