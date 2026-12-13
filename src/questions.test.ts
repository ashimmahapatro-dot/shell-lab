import { describe, expect, it } from "vitest";
import { checkCommand, questions, TOPICS, type CommandQ } from "./questions";

const commandQs = questions.filter((q): q is CommandQ => q.type === "command");

describe("interview question bank", () => {
  it("has all three question types with plenty to practise", () => {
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

  it("every choice answer index is a real option, and options are not repeated", () => {
    for (const q of questions) {
      if (q.type === "choice") {
        expect(q.answer, q.question).toBeGreaterThanOrEqual(0);
        expect(q.answer, q.question).toBeLessThan(q.options.length);
        expect(new Set(q.options).size, q.question).toBe(q.options.length);
      }
    }
  });

  it("no two questions have the same text", () => {
    const texts = questions.map((q) => q.question.trim().toLowerCase());
    const dupes = texts.filter((t, i) => texts.indexOf(t) !== i);
    expect(dupes).toEqual([]);
  });

  it("every command question can be checked, by running it or by matching it", () => {
    for (const q of commandQs) expect(Boolean(q.check) || Boolean(q.match), q.question).toBe(true);
  });

  it("every command question's correct command passes its own check", () => {
    const failed = commandQs
      .map((q) => ({ q, r: checkCommand(q, q.sample) }))
      .filter((x) => !x.r.ok)
      .map((x) => `${x.q.sample} -> ${JSON.stringify(x.r.output.slice(0, 200))}`);
    expect(failed).toEqual([]);
  });

  it("a wrong command does not pass", () => {
    const q = commandQs.find((x) => x.question.startsWith("Show the inode"))!;
    expect(checkCommand(q, "ls app.log").ok).toBe(false);
    // An empty-ish or unrelated command fails every question.
    expect(commandQs.filter((x) => checkCommand(x, "pwd").ok).map((x) => x.question)).toEqual([]);
  });
});
