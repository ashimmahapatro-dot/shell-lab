import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* grep questions. Each cites a notes page from the research index. */
export const grep: Question[] = [
  {
    type: "choice",
    topic: "grep",
    question: "Which grep option ignores letter case?",
    options: ["-i", "-n", "-v"],
    answer: 0,
    explain: "-i ignores case, -n shows line numbers, -v inverts the match.",
    page: "p.120",
  },
  {
    type: "choice",
    topic: "grep",
    question: "Which grep option shows lines that do NOT match?",
    options: ["-v", "-w", "-c"],
    answer: 0,
    explain: "-v inverts the match. -w matches whole words. -c counts matches.",
    page: "p.120",
  },
  {
    type: "command",
    topic: "grep",
    question: "Show each line of app.log that contains error in any case, with its line number.",
    hint: "grep -i ignores case and -n adds numbers.",
    sample: "grep -in error app.log",
    check: (output, sh) => {
      const lines = (fileText(sh, "/root/app.log") ?? "").split("\n");
      const expected = lines
        .map((l, i) => (/error/i.test(l) ? `${i + 1}:${l}` : null))
        .filter((x): x is string => x !== null)
        .join("\n");
      return expected.length > 0 && output.trim() === expected.trim();
    },
    explain: "grep -in error app.log prints the matching lines with their numbers.",
    page: "p.120",
  },
  choice("grep", "p.120", "Which grep option counts the matching lines?", ["-c", "-n", "-l", "-o"], 0, "grep -c prints a number."),
  choice("grep", "p.121", "Which grep option matches whole words only?", ["-w", "-x", "-i", "-e"], 0, "grep -w ravi does not match ravikumar."),
  choice("grep", "p.123", "What does grep -A1 error file print?", ["Each match and one line after it", "One match only", "Lines above each match", "All lines"], 0, "-A after, -B before, -C both."),
  choice("grep", "p.124", "Which grep option prints only the names of matching files?", ["-l", "-h", "-c", "-r"], 0, "Use it with -r to search a folder."),
  choice("grep", "p.124", "Which grep option searches every file in a folder?", ["-r", "-f", "-a", "-d"], 0, "grep -r pattern folder."),
  choice("grep", "p.122", "In a pattern, what do ^ and $ mean?", ["Start of line and end of line", "Any char and newline", "Not and end", "Escape and variable"], 0, "^ERROR matches lines starting with ERROR."),
  run("grep", "p.123", "Show each line of app.log containing ERROR, plus one line after it.", "grep with -A.", "grep -A1 ERROR app.log", (o) => o.includes("INFO retry scheduled") && o.includes("WARN latency") && !o.includes("service started"), "-A1 adds the next line after each match."),
  run("grep", "p.124", "Print only the names of files under /var/log that contain Failed.", "grep with -r and -l.", "grep -rl Failed /var/log", (o) => o.trim() === "/var/log/secure", "-r walks the folder, -l prints only file names."),
  run("grep", "p.121", "Show the lines of app.log that do NOT contain INFO.", "grep with -v.", "grep -v INFO app.log", (o) => !o.includes("INFO") && o.trim().split("\n").length === 4, "-v inverts the match."),
  run("grep", "p.122", "Show the lines of app.log that start with ERROR.", "Anchor the pattern with ^.", "grep ^ERROR app.log", (o) => o.trim().split("\n").length === 3 && o.trim().split("\n").every((l) => l.startsWith("ERROR")), "^ anchors the match to the start of the line."),
];
