import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* sudo questions. Each cites a notes page from the research index. */
export const sudo: Question[] = [
  {
    type: "choice",
    topic: "sudo",
    question: "Which command safely edits the sudoers file?",
    options: ["visudo", "vim /etc/passwd", "sudo -l"],
    answer: 0,
    explain: "visudo checks the syntax before saving. sudo -l lists your rights.",
    page: "p.163-164",
  },
  {
    type: "choice",
    topic: "sudo",
    question: "Which command lists your own sudo rights?",
    options: ["sudo -l", "sudo -k", "sudo -u"],
    answer: 0,
    explain: "sudo -l lists the commands you may run with sudo.",
    page: "p.166",
  },
  {
    type: "choice",
    topic: "sudo",
    question: "What does NOPASSWD in a sudoers rule do?",
    options: [
      "Stops sudo asking for a password",
      "Hides the command from the log",
      "Turns sudo off for the user",
    ],
    answer: 0,
    explain: "NOPASSWD lets the rule run without a password prompt.",
    page: "p.165",
  },
  {
    type: "truefalse",
    topic: "sudo",
    question: "visudo -f means 'forceable'.",
    answer: false,
    explain: "False. -f names the sudoers file to edit. The notes' comment is wrong (p.163-165).",
    page: "p.163-165",
  },
  choice("sudo", "p.163-164", "Which sudoers rule lets ravi run only chmod as root?", ["ravi ALL=(ALL) /bin/chmod", "ravi chmod=ALL", "%ravi ALL /bin/chmod", "ravi ALL=(ALL) ALL"], 0, "user host=(runas) command."),
  choice("sudo", "p.166", "How do you write a sudoers rule for the group g10?", ["%g10 ALL=(ALL) /bin/chmod", "g10 ALL=(ALL) /bin/chmod", "@g10 ALL /bin/chmod", "group:g10 ALL"], 0, "% marks a group."),
  choice("sudo", "p.165", "Which rule lets ravi run everything except chmod?", ["ravi ALL=(ALL) ALL, !/bin/chmod", "ravi ALL=(ALL) -/bin/chmod", "ravi ALL NOT chmod", "ravi !ALL /bin/chmod"], 0, "! excludes a command."),
  choice("sudo", "p.165", "How long does sudo remember your password by default?", ["About 5 minutes", "Until logout", "1 hour", "It never asks"], 0, "Set timestamp_timeout in sudoers to change it."),
  choice("sudo", "p.163", "Why edit sudoers with visudo?", ["It checks the syntax before saving", "It is faster", "It makes a backup on a server", "Only root has vi"], 0, "A broken sudoers file can stop sudo for everyone."),
  tf("sudo", "p.166", "%g10 in sudoers means a user named g10.", false, "% means group g10."),
  tf("sudo", "p.165", "ravi ALL=(ALL) NOPASSWD: ALL lets ravi run every command without a password.", true, "NOPASSWD skips the password prompt."),
  typed("sudo", "p.163", "Open the sudoers file safely for editing.", "visudo", "visudo", [/^visudo( -f \/etc\/sudoers)?$/], "visudo checks the syntax when you save."),
  typed("sudo", "p.166", "As a normal user, list your own sudo rights.", "sudo with an option.", "sudo -l", [/^sudo -l$/], "sudo -l prints the rules that apply to you."),
];
