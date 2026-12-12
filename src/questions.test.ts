import { describe, expect, it } from "vitest";
import { createSession } from "./engine/seed";
import { questions, type CommandQ } from "./questions";

/** A correct answer for each command question, typed into a fresh sandbox. */
const ANSWERS: Record<string, string> = {
  "Count the lines that contain ERROR": "grep ERROR app.log | wc -l",
  "Show the uid and the groups of user ravi": "id ravi",
  "Create a symbolic link named secure.link": "ln -s /var/log/secure secure.link",
  "Show the inode number of app.log": "ls -i app.log",
  "Search the /root folder for files named app.log": "find /root -name app.log",
};

describe("interview question bank", () => {
  it("has all three question types", () => {
    const types = new Set(questions.map((q) => q.type));
    expect(types).toEqual(new Set(["choice", "truefalse", "command"]));
  });

  it("every choice answer index is a real option", () => {
    for (const q of questions) {
      if (q.type === "choice") expect(q.answer).toBeGreaterThanOrEqual(0);
      if (q.type === "choice") expect(q.answer).toBeLessThan(q.options.length);
    }
  });

  it("every command question has a sample answer that passes its check", () => {
    const commands = questions.filter((q): q is CommandQ => q.type === "command");
    expect(commands.length).toBe(Object.keys(ANSWERS).length);
    for (const q of commands) {
      const key = Object.keys(ANSWERS).find((k) => q.question.startsWith(k));
      expect(key, q.question).toBeDefined();
      const sandbox = createSession();
      const r = sandbox.run(ANSWERS[key!]);
      expect(q.check(r.output, sandbox), `${ANSWERS[key!]} -> ${r.output}`).toBe(true);
    }
  });

  it("a wrong command does not pass the check", () => {
    const q = questions.find((x): x is CommandQ => x.type === "command" && x.question.startsWith("Show the inode"))!;
    const sandbox = createSession();
    const r = sandbox.run("ls app.log");
    expect(q.check(r.output, sandbox)).toBe(false);
  });
});
