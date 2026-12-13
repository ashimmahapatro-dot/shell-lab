import type { Shell } from "../engine/shell";

/*
 * Mock interview questions, in three types:
 *  - choice: pick the right option
 *  - truefalse: say whether a statement is right
 *  - command: type a command. It is checked one of two ways:
 *      check: the command runs in a fresh sandbox and the result is checked
 *             (for commands the sandbox really performs);
 *      match: the typed text is compared with the accepted forms
 *             (for commands the sandbox only simulates, such as LVM or yum).
 *
 * Every question cites a notes page. Pages come from the research index
 * (research_notes/Linux notes mock interview questions/pages_*.md), not from the
 * typed PDF. Where the research index flags a notes answer as wrong, the
 * explanation says so. Answers come only from the notes.
 */

export type Topic =
  | "basics"
  | "processes"
  | "directories"
  | "layout"
  | "files"
  | "wildcards"
  | "redirection"
  | "sorting"
  | "logs"
  | "users"
  | "groups"
  | "shells"
  | "permissions"
  | "acl"
  | "attributes"
  | "links"
  | "archives"
  | "remote"
  | "ssh"
  | "disks"
  | "lvm"
  | "packages"
  | "services"
  | "sudo"
  | "find"
  | "grep"
  | "vim"
  | "runlevels"
  | "fileshare"
  | "security"
  | "scripting";

export const TOPICS: { value: Topic; label: string }[] = [
  { value: "basics", label: "System basics" },
  { value: "processes", label: "Processes" },
  { value: "directories", label: "Directories" },
  { value: "layout", label: "Directory layout" },
  { value: "files", label: "Files" },
  { value: "wildcards", label: "Wildcards" },
  { value: "redirection", label: "Redirection and streams" },
  { value: "sorting", label: "Sorting and duplicates" },
  { value: "logs", label: "Logs and logins" },
  { value: "users", label: "Users" },
  { value: "groups", label: "Groups" },
  { value: "shells", label: "Shells and startup files" },
  { value: "permissions", label: "Permissions and umask" },
  { value: "acl", label: "ACL" },
  { value: "attributes", label: "File attributes (chattr)" },
  { value: "links", label: "Links and inodes" },
  { value: "archives", label: "Archives" },
  { value: "remote", label: "Remote copy (scp, rsync)" },
  { value: "ssh", label: "SSH" },
  { value: "disks", label: "Disks, mount and swap" },
  { value: "lvm", label: "LVM" },
  { value: "packages", label: "Packages (rpm, yum)" },
  { value: "services", label: "Services and cron" },
  { value: "sudo", label: "sudo" },
  { value: "find", label: "find and locate" },
  { value: "grep", label: "grep and regex" },
  { value: "vim", label: "vim" },
  { value: "runlevels", label: "Runlevels and boot" },
  { value: "fileshare", label: "FTP and NFS" },
  { value: "security", label: "SELinux and firewall" },
  { value: "scripting", label: "Shell scripting" },
];

type Base = { topic: Topic; question: string; explain: string; page: string };

export type ChoiceQ = Base & { type: "choice"; options: string[]; answer: number };
export type TrueFalseQ = Base & { type: "truefalse"; answer: boolean };
export type CommandQ = Base & {
  type: "command";
  hint: string;
  /** The correct command. Shown, and run in the terminal, after a wrong answer. */
  sample: string;
  /** Runs-in-sandbox check: receives the printed output and the sandbox. */
  check?: (output: string, sh: Shell) => boolean;
  /** Text check for simulated commands: any pattern matching the typed command passes. */
  match?: RegExp[];
};
export type Question = ChoiceQ | TrueFalseQ | CommandQ;
export type QuestionType = Question["type"];

/* ---------- helpers for command checks ---------- */

/** Text of a regular file in the sandbox, or null. */
export function fileText(sh: Shell, path: string): string | null {
  const n = sh.fs.lookup(path);
  return n && n.type === "file" ? n.content : null;
}

/** Permission bits of a path (no link follow), or -1 when missing. */
export function modeOf(sh: Shell, path: string): number {
  const n = sh.fs.lookup(path, false);
  return n ? n.mode : -1;
}

export const lastLine = (output: string) => output.trim().split("\n").pop() ?? "";

/** Collapse runs of spaces so "lvcreate  -L 1G" and "lvcreate -L 1G" compare equal. */
export const normalize = (cmd: string) => cmd.trim().replace(/\s+/g, " ");

/**
 * Build a pattern that accepts a command with its options in any order.
 * cmd("lvcreate", "-L 1G", "-n lv1", "vg1") accepts "lvcreate -n lv1 -L 1G vg1" too.
 * Each part must appear once, as whole words; nothing else may be added.
 */
export function anyOrder(name: string, ...parts: string[]): RegExp {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s+");
  const looks = parts.map((p) => `(?=.*(?:^|\\s)${esc(p)}(?:\\s|$))`).join("");
  const any = parts.map(esc).join("|");
  return new RegExp(`^${esc(name)}${looks}(?:\\s+(?:${any}))+\\s*$`);
}

/* ---------- short builders for the question files ---------- */

/** Multiple choice. `answer` is the index of the right option. */
export const choice = (topic: Topic, page: string, question: string, options: string[], answer: number, explain: string): ChoiceQ => ({
  type: "choice",
  topic,
  page,
  question,
  options,
  answer,
  explain,
});

/** True or false. */
export const tf = (topic: Topic, page: string, question: string, answer: boolean, explain: string): TrueFalseQ => ({
  type: "truefalse",
  topic,
  page,
  question,
  answer,
  explain,
});

/** Command checked by running it in a fresh sandbox. */
export const run = (
  topic: Topic,
  page: string,
  question: string,
  hint: string,
  sample: string,
  check: (output: string, sh: Shell) => boolean,
  explain: string,
): CommandQ => ({ type: "command", topic, page, question, hint, sample, check, explain });

/** Command checked by its text, for commands the sandbox only simulates. */
export const typed = (topic: Topic, page: string, question: string, hint: string, sample: string, match: RegExp[], explain: string): CommandQ => ({
  type: "command",
  topic,
  page,
  question,
  hint,
  sample,
  match,
  explain,
});
