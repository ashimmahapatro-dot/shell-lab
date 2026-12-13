/*
 * Corrections for commands typed in the terminal.
 *
 * Two kinds:
 *  - fix: the command failed, and there is one clear correct form. The app shows it
 *         and (when auto-run is on) runs it.
 *  - tip: the command worked, but the notes warn about it. The app only shows the tip.
 *
 * Every rule from the notes names the page, so the learner can look it up.
 */

export type Suggestion = {
  kind: "fix" | "tip";
  /** The corrected command. For a tip, the safer form to use next time. */
  command: string;
  reason: string;
  page?: string;
};

/** Edit distance where swapping two neighbouring letters counts as one edit (sl -> ls). */
export function editDistance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** The closest known command name, or null when none is close or two are equally close. */
export function closestCommand(word: string, known: readonly string[]): string | null {
  const limit = word.length <= 3 ? 1 : 2;
  let best: string[] = [];
  let bestD = Infinity;
  for (const k of known) {
    if (k === word) return null;
    const dist = editDistance(word, k);
    if (dist < bestD) {
      bestD = dist;
      best = [k];
    } else if (dist === bestD) best.push(k);
  }
  if (bestD > limit || best.length === 0) return null;
  if (best.length === 1) return best[0];
  // A tie: prefer the one made of the same letters (two letters swapped, as in sl for ls),
  // then the one with the same first letter, if only one fits.
  const letters = (w: string) => [...w].sort().join("");
  const swapped = best.filter((k) => letters(k) === letters(word));
  if (swapped.length === 1) return swapped[0];
  const same = best.filter((k) => k[0] === word[0]);
  return same.length === 1 ? same[0] : null;
}

type Rule = {
  /** Matched against the whole typed line, spaces collapsed. */
  when: RegExp;
  /** Only when the command failed (fix) or only when it worked (tip). */
  kind: "fix" | "tip";
  to: (m: RegExpMatchArray) => string;
  reason: string;
  page: string;
};

/* Wrong forms from the notes, with the correct command. */
const RULES: Rule[] = [
  {
    when: /^zcat (\S+\.zip)$/,
    kind: "fix",
    to: (m) => `unzip -p ${m[1]}`,
    reason: "zcat reads .gz files only. For a .zip file use unzip -p (or unzip -l to list it).",
    page: "p.50, p.67, p.168",
  },
  {
    when: /^grep (-i )?(\S+) dmesg$/,
    kind: "fix",
    to: (m) => `dmesg | grep -i ${m[2]}`,
    reason: "grep ... dmesg searches a file named dmesg. Pipe the dmesg command into grep instead.",
    page: "p.28",
  },
  {
    when: /^cat \/proc\/?$/,
    kind: "fix",
    to: () => "ls /proc",
    reason: "/proc is a folder. cat cannot print a folder; list it with ls.",
    page: "p.100",
  },
  {
    when: /^tar zcat (\S+)$/,
    kind: "fix",
    to: (m) => `tar -tzf ${m[1]}`,
    reason: "tar has no zcat action. tar -tzf lists the names inside a .tar.gz file.",
    page: "p.102",
  },
  {
    when: /^chage (\w[\w.-]*)$/,
    kind: "fix",
    to: (m) => `chage -l ${m[1]}`,
    reason: "chage with no option asks questions one by one. chage -l shows the aging details.",
    page: "p.49",
  },
  {
    when: /^chkconfig (\S+) (on|off)$/,
    kind: "tip",
    to: (m) => `systemctl ${m[2] === "on" ? "enable" : "disable"} ${m[1]}`,
    reason: "chkconfig is the RHEL 6 tool shown in the notes. RHEL 9 uses systemctl enable or disable.",
    page: "p.63-64",
  },
  {
    when: /^\/etc\/init\.d\/(\S+) (start|stop|restart|status)$/,
    kind: "fix",
    to: (m) => `systemctl ${m[2]} ${m[1]}`,
    reason: "RHEL 9 has no init.d scripts for these services. Use systemctl.",
    page: "p.181",
  },
  {
    when: /^service iptables (stop|start|restart|status)$/,
    kind: "tip",
    to: (m) => `systemctl ${m[1]} firewalld`,
    reason: "RHEL 9 runs firewalld, not iptables.",
    page: "p.173, p.179",
  },
  {
    when: /^usermod -G (\S+) (\S+)$/,
    kind: "tip",
    to: (m) => `usermod -aG ${m[1]} ${m[2]}`,
    reason: "usermod -G without -a removed the user's other secondary groups. Use -aG to add a group and keep the rest.",
    page: "p.46-47, p.82",
  },
  {
    when: /^egrep (.+)$/,
    kind: "tip",
    to: (m) => `grep -E ${m[1]}`,
    reason: "egrep is obsolete. grep -E does the same.",
    page: "p.121",
  },
];

/**
 * Suggest a correction for a typed line.
 * @param line the command as typed
 * @param status the exit status it returned (127 = command not found)
 * @param known the command names the shell knows
 */
export function suggest(line: string, status: number, known: readonly string[]): Suggestion | null {
  const text = line.trim().replace(/\s+/g, " ");
  if (!text) return null;
  const failed = status !== 0;

  for (const r of RULES) {
    const m = text.match(r.when);
    if (!m) continue;
    if ((r.kind === "fix") !== failed) continue;
    return { kind: r.kind, command: r.to(m), reason: r.reason, page: r.page };
  }

  // A mistyped command name: replace just that word.
  if (status === 127) {
    const [first, ...rest] = text.split(" ");
    const near = closestCommand(first, known);
    if (near) {
      return {
        kind: "fix",
        command: [near, ...rest].join(" "),
        reason: `${first} is not a command. The closest one is ${near}.`,
      };
    }
  }
  return null;
}

/**
 * Where a typed answer first differs from the correct command, word by word.
 * Returns null when they match (ignoring extra spaces).
 */
export function firstDifference(typed: string, correct: string): { index: number; typed: string; correct: string } | null {
  const a = typed.trim().split(/\s+/).filter(Boolean);
  const b = correct.trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i]) return { index: i, typed: a[i] ?? "(nothing)", correct: b[i] ?? "(nothing)" };
  }
  return null;
}
