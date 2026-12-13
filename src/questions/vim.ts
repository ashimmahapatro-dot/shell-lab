import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* vim questions. Each cites a notes page from the research index. */
export const vim: Question[] = [
  {
    type: "choice",
    topic: "vim",
    question: "Which vim command deletes 10 lines starting at the cursor?",
    options: ["10dd", "dd10", "d10"],
    answer: 0,
    explain: "10dd deletes 10 lines in total, starting at the cursor. The notes say 'current line to next 10 lines' (p.34), which is 11 lines.",
    page: "p.34",
  },
  {
    type: "choice",
    topic: "vim",
    question: "Which vim command replaces every occurrence of old with new in the whole file?",
    options: [":%s/old/new/g", ":s/old/new", ":w old new"],
    answer: 0,
    explain: "% means all lines and g means every match on each line.",
    page: "p.35",
  },
  {
    type: "truefalse",
    topic: "vim",
    question: "In vim, 10dd deletes 11 lines.",
    answer: false,
    explain: "False. 10dd deletes 10 lines starting at the cursor.",
    page: "p.34",
  },
  choice("vim", "p.34", "In vim, how do you go to line 15?", [":15 then Enter", "15G only in insert mode", "/15", "Ctrl+15"], 0, "Press Esc, type :15, press Enter."),
  choice("vim", "p.34", "In vim, how do you go to the last line?", [":$", ":0", ":last", "gg"], 0, ":$ jumps to the last line."),
  choice("vim", "p.34", "In vim, how do you save and quit?", [":wq!", ":q!", ":s", "Ctrl+S"], 0, ":wq! writes and quits, even for a read-only file you own."),
  choice("vim", "p.34", "In vim, how do you quit without saving?", [":q!", ":wq", ":x", "ZZ"], 0, ":q! throws away the changes."),
  choice("vim", "p.34", "Which key starts insert mode?", ["i", "Esc", ":", "u"], 0, "Esc goes back to command mode."),
  choice("vim", "p.35", "Which key undoes the last change in vim?", ["u", "Ctrl+Z", ":undo!", "r"], 0, "u undoes; Ctrl+R redoes."),
  choice("vim", "p.35", "What does :%s/old/new/ (without g) replace?", ["The first match on each line", "Every match", "Only line 1", "Nothing"], 0, "g replaces every match on the line."),
  choice("vim", "p.35", "Which command replaces old with new on lines 10 to 28?", [":10,28s/old/new/g", ":%s/old/new/10-28", ":s10-28/old/new", ":28s/old/new/10"], 0, "Put the range before s."),
  choice("vim", "p.36-37", "Which command adds text at the start of every line?", [":%s/^/text/g", ":%s/$/text/g", ":%s/text/^/g", ":^text"], 0, "^ is the start of the line, $ the end."),
  choice("vim", "p.36", "Which command replaces praveen followed by one or more digits?", [":%s/praveen[0-9]\\+/new/g", ":%s/praveen[0-9]+/new/g", ":%s/praveen*/new/g", ":%s/praveen./new/g"], 0, "In vim's default mode + is literal, so write \\+. The notes write [0-9]+."),
  tf("vim", "p.36", "In vim's default mode, + after [0-9] means one or more.", false, "+ is a plain character. Write \\+, or start the pattern with \\v."),
];
