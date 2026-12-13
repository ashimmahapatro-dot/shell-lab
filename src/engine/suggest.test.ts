import { describe, expect, it } from "vitest";
import { createSession } from "./seed";
import { KNOWN_COMMANDS } from "./shell";
import { closestCommand, editDistance, firstDifference, suggest } from "./suggest";

const check = (line: string) => {
  const sh = createSession();
  const r = sh.run(line);
  return suggest(line, r.status, KNOWN_COMMANDS);
};

describe("terminal corrections", () => {
  it("counts a swap of two letters as one edit", () => {
    expect(editDistance("sl", "ls")).toBe(1);
    expect(editDistance("mkdri", "mkdir")).toBe(1);
    expect(editDistance("grpe", "grep")).toBe(1);
  });

  it("fixes a mistyped command name and keeps the arguments", () => {
    expect(check("sl -l /tmp")).toMatchObject({ kind: "fix", command: "ls -l /tmp" });
    expect(check("mkdri jj")).toMatchObject({ kind: "fix", command: "mkdir jj" });
    expect(check("grpe ERROR app.log")).toMatchObject({ kind: "fix", command: "grep ERROR app.log" });
    expect(check("usradd asha")).toMatchObject({ kind: "fix", command: "useradd asha" });
  });

  it("does not guess when nothing is close", () => {
    expect(check("xyzzyq")).toBeNull();
    expect(closestCommand("qqqqqq", KNOWN_COMMANDS)).toBeNull();
  });

  it("says nothing about a command that worked and has no tip", () => {
    expect(check("ls -l")).toBeNull();
  });

  it("corrects the wrong forms from the notes, with the page", () => {
    const sh = createSession();
    sh.run("zip guru.zip yy");
    const r = sh.run("zcat guru.zip");
    expect(suggest("zcat guru.zip", r.status, KNOWN_COMMANDS)).toMatchObject({ kind: "fix", command: "unzip -p guru.zip", page: "p.50, p.67, p.168" });
    expect(check("cat /proc")).toMatchObject({ command: "ls /proc" });
    expect(check("grep error dmesg")).toMatchObject({ command: "dmesg | grep -i error" });
    expect(check("chage ravi")).toMatchObject({ command: "chage -l ravi" });
  });

  it("gives a tip, without changing anything, for usermod -G", () => {
    expect(check("usermod -G student ravi")).toMatchObject({ kind: "tip", command: "usermod -aG student ravi" });
  });

  it("every suggested fix runs without an error", () => {
    for (const line of ["sl", "mkdri jj", "cat /proc", "chage ravi", "grep error dmesg"]) {
      const s = check(line)!;
      expect(createSession().run(s.command).status, s.command).not.toBe(127);
    }
  });
});

describe("first difference in an interview answer", () => {
  it("finds the first word that differs", () => {
    expect(firstDifference("usermod -G devs ravi", "usermod -aG devs ravi")).toEqual({ index: 1, typed: "-G", correct: "-aG" });
    expect(firstDifference("tar -cvf li.tar", "tar -cvf li.tar dir")).toEqual({ index: 3, typed: "(nothing)", correct: "dir" });
    expect(firstDifference(" ls  -l ", "ls -l")).toBeNull();
  });
});
