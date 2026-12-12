import { describe, expect, it } from "vitest";
import { createSession } from "./engine/seed";
import { questions, TOPICS, type CommandQ } from "./questions";

describe("interview question bank", () => {
  it("has all three question types with enough questions to practise", () => {
    const count = (t: string) => questions.filter((q) => q.type === t).length;
    expect(count("choice")).toBeGreaterThanOrEqual(40);
    expect(count("truefalse")).toBeGreaterThanOrEqual(20);
    expect(count("command")).toBeGreaterThanOrEqual(20);
  });

  it("every question has a page citation and a topic that is listed", () => {
    const topics = new Set(TOPICS.map((t) => t.value));
    for (const q of questions) {
      expect(q.page, q.question).toMatch(/p\.\d/);
      expect(topics.has(q.topic), q.question).toBe(true);
    }
  });

  it("every choice answer index is a real option", () => {
    for (const q of questions) {
      if (q.type === "choice") {
        expect(q.answer, q.question).toBeGreaterThanOrEqual(0);
        expect(q.answer, q.question).toBeLessThan(q.options.length);
      }
    }
  });

  it("no two questions have the same text", () => {
    const texts = questions.map((q) => q.question);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it("every command question's sample answer passes its own check in a fresh sandbox", () => {
    const commands = questions.filter((q): q is CommandQ => q.type === "command");
    for (const q of commands) {
      const sandbox = createSession();
      const r = sandbox.run(q.sample);
      expect(q.check(r.output, sandbox), `${q.sample} -> ${JSON.stringify(r.output)}`).toBe(true);
    }
  });

  it("a wrong command does not pass the inode check", () => {
    const q = questions.find((x): x is CommandQ => x.type === "command" && x.question.startsWith("Show the inode"))!;
    const sandbox = createSession();
    const r = sandbox.run("ls app.log");
    expect(q.check(r.output, sandbox)).toBe(false);
  });
});
