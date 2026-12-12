import type { Shell } from "./engine/shell";

/*
 * Mock interview questions, in three types:
 *  - choice: pick the right option
 *  - truefalse: say whether a statement is right
 *  - command: type a command; it is run in a fresh sandbox and checked
 *
 * Every question cites a notes page. Pages come from the research index
 * (research_notes/.../pages_*.md), not from the typed PDF. Check them there.
 * Where the notes are wrong, the explanation says so.
 */

type Base = { question: string; explain: string; page: string };

export type ChoiceQ = Base & { type: "choice"; options: string[]; answer: number };
export type TrueFalseQ = Base & { type: "truefalse"; answer: boolean };
export type CommandQ = Base & {
  type: "command";
  hint: string;
  /** Receives the printed output and the sandbox after the typed command ran. */
  check: (output: string, sh: Shell) => boolean;
};
export type Question = ChoiceQ | TrueFalseQ | CommandQ;
export type QuestionType = Question["type"];

export const questions: Question[] = [
  // Multiple choice
  {
    type: "choice",
    question: "Which command ends a process immediately?",
    options: ["kill -9 PID", "kill PID, which needs parent permission", "pkill nothing"],
    answer: 0,
    explain: "kill -9 sends SIGKILL, which cannot be caught. Any kill needs ownership of the process or root.",
    page: "p.4 and p.61 (p.61 says parent permission, which is wrong)",
  },
  {
    type: "choice",
    question: "Which pipeline counts the lines that contain ERROR in app.log?",
    options: ["grep ERROR app.log | wc -l", "wc app.log | grep ERROR", "sort -r app.log"],
    answer: 0,
    explain: "grep keeps the matching lines, and wc -l counts them.",
    page: "p.21 (wc -l)",
  },
  {
    type: "choice",
    question: "Which operator writes output to a file and replaces its content?",
    options: [">>", ">", "|"],
    answer: 1,
    explain: "> replaces the file. >> appends to it. | sends output to the next command.",
    page: "p.62 (> and >>)",
  },
  {
    type: "choice",
    question: "Which command shows the inode number of a file?",
    options: ["ls -i", "ls -l", "df -i"],
    answer: 0,
    explain: "ls -i adds the inode number. df -i shows inode use for a whole filesystem, not one file.",
    page: "p.170 (inode)",
  },

  // True or false
  {
    type: "truefalse",
    question: "kill needs the parent process's permission.",
    answer: false,
    explain:
      "False. You must own the process or be root. The notes say 'parent permission' on p.61, which is wrong.",
    page: "p.61 (flagged wrong)",
  },
  {
    type: "truefalse",
    question: "zcat can read a .zip archive.",
    answer: false,
    explain: "False. zcat reads .gz files only. For a zip file use unzip -l to list it or unzip -p to print one file.",
    page: "p.168 (flagged wrong); zip and gzip on p.67",
  },
  {
    type: "truefalse",
    question: "A hard link can point to a file on another partition.",
    answer: false,
    explain: "False. Hard links must stay on the same partition. Soft links can cross partitions.",
    page: "p.170 (hard and soft links)",
  },
  {
    type: "truefalse",
    question: "usermod -G adds a user to a group and keeps the groups the user already has.",
    answer: false,
    explain: "False. Without -a, usermod -G replaces the whole group list. Use usermod -aG to append.",
    page: "p.46 (flagged wrong); p.47 for usermod -aG",
  },

  // Type the command (checked by running it in a fresh sandbox)
  {
    type: "command",
    question: "Count the lines that contain ERROR in app.log. Type one command that prints only the number.",
    hint: "Filter with grep, then count with wc -l.",
    check: (output) => output.trim() === "3",
    explain: "grep ERROR app.log | wc -l prints 3. The pipe sends the matching lines to wc.",
    page: "p.21 (wc -l)",
  },
  {
    type: "command",
    question: "Show the uid and the groups of user ravi.",
    hint: "The id command takes a user name.",
    check: (output) => /^uid=1001\(ravi\)/.test(output.trim()),
    explain: "id ravi prints the uid, gid and every group ravi belongs to.",
    page: "pp.38, 47",
  },
  {
    type: "command",
    question: "Create a symbolic link named secure.link in /root that points to /var/log/secure.",
    hint: "ln -s takes the target first, then the link name.",
    check: (_output, sh) => {
      const node = sh.fs.lookup("/root/secure.link", false);
      return !!node && node.type === "link" && node.target === "/var/log/secure";
    },
    explain: "ln -s /var/log/secure secure.link creates a soft link. Soft links point to a path.",
    page: "pp.57-58 (soft link)",
  },
  {
    type: "command",
    question: "Show the inode number of app.log.",
    hint: "ls with the -i option.",
    check: (output) => /^\d+ app\.log$/.test(output.trim()),
    explain: "ls -i app.log prints the inode number, then the name.",
    page: "p.170 (inode)",
  },
  {
    type: "command",
    question: "Search the /root folder for files named app.log.",
    hint: "find takes a folder, then -name and a file name.",
    check: (output) => output.trim() === "/root/app.log",
    explain: "find /root -name app.log prints the full path of each match.",
    page: "pp.183-186 (find)",
  },
];
