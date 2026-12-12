import { VirtualFs, type Node } from "./fs";

export type RunResult = { output: string; status: number };

const MODE_DIGITS = (n: number): string => {
  const bits = ["r", "w", "x"];
  let s = "";
  for (let shift = 6; shift >= 0; shift -= 3) {
    const b = (n >> shift) & 7;
    for (let i = 0; i < 3; i++) s += b & (4 >> i) ? bits[i] : "-";
  }
  return s;
};

export function formatLong(name: string, node: Node): string {
  const kind = node.type === "dir" ? "d" : "-";
  const size = node.type === "file" ? node.content.length : 4096;
  return `${kind}${MODE_DIGITS(node.mode)} ${node.owner.padEnd(8)}${node.group.padEnd(8)}${String(size).padStart(6)} ${name}`;
}

/** Split a line on a character, ignoring the separator inside double quotes. */
function splitOutsideQuotes(line: string, sep: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    if (ch === sep && !quoted) {
      parts.push(cur);
      cur = "";
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map((p) => p.trim());
}

/** Split words, keeping double-quoted text together and removing the quotes. */
export function tokenize(segment: string): string[] {
  const words: string[] = [];
  let cur = "";
  let quoted = false;
  let started = false;
  for (const ch of segment) {
    if (ch === '"') {
      quoted = !quoted;
      started = true;
    } else if (/\s/.test(ch) && !quoted) {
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

type Command = (fs: VirtualFs, args: string[], stdin: string | null) => RunResult;

const ok = (output: string): RunResult => ({ output, status: 0 });
const fail = (output: string, status = 1): RunResult => ({ output, status });

const commands: Record<string, Command> = {
  pwd: (fs) => ok(fs.cwd),

  cd: (fs, args) => {
    const target = args[0] ?? fs.home;
    const node = fs.lookup(target);
    if (!node) return fail(`cd: ${target}: No such file or directory`);
    if (node.type !== "dir") return fail(`cd: ${target}: Not a directory`);
    fs.cwd = fs.normalize(target);
    return ok("");
  },

  ls: (fs, args) => {
    const long = args.includes("-l");
    const paths = args.filter((a) => !a.startsWith("-"));
    const target = paths[0] ?? ".";
    const node = fs.lookup(target);
    if (!node) return fail(`ls: cannot access '${target}': No such file or directory`, 2);
    if (node.type === "file") return ok(long ? formatLong(target, node) : target);
    const lines = Object.entries(node.children).map(([name, child]) =>
      long ? formatLong(name, child) : name,
    );
    return ok(lines.join("\n"));
  },

  cat: (fs, args, stdin) => {
    if (args.length === 0) return ok(stdin ?? "");
    const chunks: string[] = [];
    for (const path of args) {
      const node = fs.lookup(path);
      if (!node) return fail(`cat: ${path}: No such file or directory`);
      if (node.type !== "file") return fail(`cat: ${path}: Is a directory`);
      chunks.push(node.content);
    }
    return ok(chunks.join("\n"));
  },

  echo: (_fs, args) => ok(args.join(" ")),

  grep: (fs, args, stdin) => {
    const pattern = args[0];
    if (pattern === undefined) return fail("grep: no pattern given", 2);
    let text: string;
    if (args[1] !== undefined) {
      const node = fs.lookup(args[1]);
      if (!node) return fail(`grep: ${args[1]}: No such file or directory`, 2);
      if (node.type !== "file") return fail(`grep: ${args[1]}: Is a directory`, 2);
      text = node.content;
    } else {
      text = stdin ?? "";
    }
    const hits = text.split("\n").filter((line) => line.includes(pattern));
    return { output: hits.join("\n"), status: hits.length > 0 ? 0 : 1 };
  },

  wc: (_fs, args, stdin) => {
    if (args[0] !== "-l") return fail("wc: only -l is supported in this lab");
    const lines = (stdin ?? "").split("\n").filter((l) => l.length > 0);
    return ok(String(lines.length));
  },

  sort: (fs, args, stdin) => {
    let text = stdin ?? "";
    if (args[0] !== undefined) {
      const node = fs.lookup(args[0]);
      if (!node) return fail(`sort: cannot read: ${args[0]}: No such file or directory`, 2);
      if (node.type !== "file") return fail(`sort: ${args[0]}: Is a directory`, 2);
      text = node.content;
    }
    return ok(text.split("\n").filter((l) => l.length > 0).sort().join("\n"));
  },

  uniq: (_fs, _args, stdin) => {
    const out: string[] = [];
    for (const line of (stdin ?? "").split("\n")) {
      if (out[out.length - 1] !== line) out.push(line);
    }
    return ok(out.join("\n"));
  },

  id: () => ok("uid=1000(student) gid=1000(student) groups=1000(student)"),
};

/**
 * Run one command line. Supports pipes (|), and a final > or >> redirect.
 * Returns the printed output and the exit status of the last command.
 */
export function runLine(fs: VirtualFs, line: string): RunResult {
  const trimmed = line.trim();
  if (trimmed === "") return ok("");

  let redirect: { path: string; append: boolean } | null = null;
  const redirMatch = trimmed.match(/^(.*?)\s*(>>?)\s*(\S+)$/);
  let body = trimmed;
  if (redirMatch) {
    body = redirMatch[1].trim();
    redirect = { path: redirMatch[3], append: redirMatch[2] === ">>" };
  }

  const stages = splitOutsideQuotes(body, "|");
  let stdin: string | null = null;
  let status = 0;

  for (const stage of stages) {
    const [name, ...args] = tokenize(stage);
    if (!name) return fail("syntax error: empty pipe stage", 2);
    const cmd = commands[name];
    if (!cmd) return fail(`${name}: command not found`, 127);
    const result = cmd(fs, args, stdin);
    stdin = result.output;
    status = result.status;
    if (result.status !== 0 && name !== "grep") {
      return { output: result.output, status };
    }
  }

  if (redirect) {
    const err = fs.writeFile(redirect.path, (stdin ?? "") + "\n", redirect.append);
    if (err) return fail(err);
    return ok("");
  }
  return { output: (stdin ?? "").replace(/\n$/, ""), status };
}
