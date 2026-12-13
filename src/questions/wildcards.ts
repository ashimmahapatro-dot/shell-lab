import { choice, fileText, run, tf, type Question } from "./types";

export const wildcards: Question[] = [
  choice("wildcards", "p.16-17", "Which pattern lists j1 to j9 but not j11?", ["j*", "j[0-9]", "j[0-9][0-9]", "j?*"], 1, "[0-9] matches exactly one digit, so j[0-9] matches j1-j9 only."),
  choice("wildcards", "p.17", "Which pattern lists only j1 and j3?", ["j[1-3]", "j[13]", "j1-3", "j{1..3}*"], 1, "[13] is a set of two characters: 1 or 3. [1-3] would also match j2."),
  choice("wildcards", "p.17", "Which pattern lists j11-j15 and j21-j25?", ["j[12][1-5]", "j[1-2][1-25]", "j1[1-5]", "j[11-25]"], 0, "The first bracket picks 1 or 2, the second picks 1-5: j11-j15 and j21-j25."),
  choice("wildcards", "p.16", "What does * match in a file name pattern?", ["Exactly one character", "Any number of characters, including none", "Only digits", "Only hidden files"], 1, "* matches any run of characters, even an empty one. ? matches exactly one."),
  choice("wildcards", "p.17", "Which files does j[1-3] match?", ["j1, j2, j3", "j1 and j3", "j1 to j13", "Any name with 1, 2 or 3 in it"], 0, "[1-3] is a range: one character from 1 to 3."),
  choice("wildcards", "p.18", "What does rm -vf r[a-z]*.txt delete?", ["Every .txt file", "Files that start with r, then one lowercase letter, then anything, ending in .txt", "Only the file r[a-z]*.txt", "Folders that start with r"], 1, "r, one character a-z, then * for the rest, then .txt. -v shows each deletion, -f forces it."),
  tf("wildcards", "p.16", "j* and j[0-9] are regular expressions.", false, "The notes title this 'Regular expression handling', but these are shell wildcards (globbing). The shell expands them before the command runs."),
  tf("wildcards", "p.16-17", "[0-9] in a file name pattern matches one character.", true, "A bracket set always matches exactly one character."),
  run("wildcards", "p.16", "Create the files j1, j2, j3, j11 and j12 in /root with one command.", "touch takes many names.", "touch j1 j2 j3 j11 j12", (_o, sh) => ["j1", "j2", "j3", "j11", "j12"].every((f) => fileText(sh, `/root/${f}`) !== null), "touch creates every name given that does not exist yet."),
  run("wildcards", "p.16", "List only the .txt files in /root, using one wildcard.", "Star, then the extension.", "ls *.txt", (o) => o.includes("notes.txt") && o.includes("users.txt") && !o.includes("app.log"), "*.txt expands to every name ending in .txt."),
  run("wildcards", "p.18", "Delete every file in /root whose name starts with u and ends in .txt.", "rm -f with a pattern.", "rm -f u*.txt", (_o, sh) => fileText(sh, "/root/users.txt") === null && fileText(sh, "/root/notes.txt") !== null, "u*.txt matches users.txt and leaves notes.txt alone."),
];
