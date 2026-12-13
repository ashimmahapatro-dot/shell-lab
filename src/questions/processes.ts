import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* processes questions. Each cites a notes page from the research index. */
export const processes: Question[] = [
  {
    type: "choice",
    topic: "processes",
    question: "Which command ends a process immediately?",
    options: ["kill -9 PID", "kill PID, which needs parent permission", "pkill nothing"],
    answer: 0,
    explain:
      "kill -9 sends SIGKILL, which cannot be caught. The notes' 'parent permission' wording (p.61) is wrong: the owner or root can signal a process.",
    page: "p.4 and p.61",
  },
  {
    type: "choice",
    topic: "processes",
    question: "Which command shows a live, updating process view?",
    options: ["ps -eaf", "top", "pkill"],
    answer: 1,
    explain: "top is the live view. ps -eaf is a one-time list.",
    page: "p.4",
  },
  {
    type: "truefalse",
    topic: "processes",
    question: "kill -9 can be caught and handled by the process.",
    answer: false,
    explain: "False. SIGKILL (-9) cannot be caught. Plain kill (SIGTERM) can be.",
    page: "p.4 and p.61",
  },
  {
    type: "truefalse",
    topic: "processes",
    question: "You need root to kill a process you own.",
    answer: false,
    explain: "False. The owner of a process can signal it. The notes' 'parent permission' rule (p.61) is wrong.",
    page: "p.61",
  },
  {
    type: "truefalse",
    topic: "processes",
    question: "A sleeping process can be killed without anyone's permission.",
    answer: false,
    explain: "False. Sleeping status does not change who may signal a process (the notes say otherwise on p.25).",
    page: "p.25",
  },
  choice("processes", "p.4", "ps -eaf | grep firefox prints one line. What does that mean?", ["firefox is not running; only the grep itself matched", "firefox is running once", "firefox crashed", "grep failed"], 0, "The grep process contains the word too. More than one line means it is running."),
  choice("processes", "p.4, p.62", "What is the parent of all processes?", ["bash", "init or systemd, PID 1", "sshd", "kernel thread 0"], 1, "systemd has PID 1 on RHEL 9."),
  choice("processes", "p.4", "Which command ends a process by its name?", ["kill firefox", "pkill firefox", "ps -k firefox", "stop firefox"], 1, "pkill takes a name. kill takes a PID."),
  choice("processes", "p.25", "Which command lists the processes using the most CPU?", ["ps axo %cpu,pid,user,command | sort -k1 -nr | head", "top -c > file", "ps -l | tail", "df -h | sort"], 0, "Sort the %cpu column as numbers, largest first, and take the top lines."),
  choice("processes", "p.4, p.101", "Which signal does kill send when no number is given?", ["SIGKILL (9)", "SIGTERM (15)", "SIGHUP (1)", "SIGSTOP (19)"], 1, "SIGTERM lets the process clean up. SIGKILL (-9) cannot be caught."),
  choice("processes", "p.61, p.101", "Who can kill a process?", ["Its owner or root", "Only its parent", "Anyone", "Only root"], 0, "The notes say kill needs the parent's permission. That is wrong: you must own the process or be root."),
  choice("processes", "p.101", "How do you search for firefox in ps without matching the grep itself?", ["ps -ef | grep [f]irefox", "ps -ef | grep -v firefox", "ps firefox", "grep firefox /proc"], 0, "[f]irefox matches firefox, but the grep line contains [f]irefox, which does not match. pgrep -l firefox also works."),
  tf("processes", "p.61, p.101", "kill needs the parent process's permission; kill -9 does not.", false, "Both need you to own the process or be root. The difference is the signal: TERM can be caught, KILL cannot."),
  run("processes", "p.4", "The process 'sleep 1000' has PID 2388. End it with SIGKILL.", "kill with a number option.", "kill -9 2388", (_o, sh) => !/sleep 1000/.test(sh.run("ps -eaf").output), "kill -9 2388 sends SIGKILL."),
  run("processes", "p.4", "End every process named sleep, by name.", "pkill <name>", "pkill sleep", (_o, sh) => !/sleep 1000/.test(sh.run("ps -eaf").output), "pkill sleep signals each process called sleep."),
];
