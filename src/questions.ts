export type Question = {
  question: string;
  options: string[];
  answer: number;
  explain: string;
  page: string;
};

/**
 * Mock interview questions. Each page citation must be checked against the
 * notes PDF before publishing. Entries marked "unverified" are not yet checked.
 */
export const questions: Question[] = [
  {
    question: "Which command ends a process immediately?",
    options: ["kill -9 PID", "kill PID, which needs parent permission", "pkill nothing"],
    answer: 0,
    explain: "kill -9 sends SIGKILL. Ownership or root is needed for any kill.",
    page: "p.4 (unverified page, check PDF)",
  },
  {
    question: "Which pipeline counts the lines that contain ERROR in app.log?",
    options: ["grep ERROR app.log | wc -l", "wc app.log | grep ERROR", "sort -r app.log"],
    answer: 0,
    explain: "grep filters the lines, and wc -l counts them.",
    page: "grep and pipes (unverified page, check PDF)",
  },
  {
    question: "Which operator writes output to a file and replaces its content?",
    options: [">>", ">", "|"],
    answer: 1,
    explain: "> replaces the file. >> appends. | sends output to the next command.",
    page: "streams and redirection (unverified page, check PDF)",
  },
];
