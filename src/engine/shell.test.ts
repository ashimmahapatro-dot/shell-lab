import { describe, expect, it, beforeEach } from "vitest";
import { VirtualFs } from "./fs";
import { seedRoot, HOME } from "./seed";
import { runLine, tokenize } from "./shell";

let fs: VirtualFs;

beforeEach(() => {
  fs = new VirtualFs(seedRoot(), HOME);
});

describe("tokenize", () => {
  it("keeps double-quoted text as one word", () => {
    expect(tokenize('echo "hello linux"')).toEqual(["echo", "hello linux"]);
  });
});

describe("navigation and listing", () => {
  it("prints the working directory", () => {
    expect(runLine(fs, "pwd").output).toBe(HOME);
  });

  it("changes directory with relative paths", () => {
    runLine(fs, "cd ..");
    expect(fs.cwd).toBe("/home");
  });

  it("reports a missing directory with status 1", () => {
    const result = runLine(fs, "cd nowhere");
    expect(result.status).toBe(1);
    expect(result.output).toContain("No such file or directory");
  });

  it("shows permissions in ls -l", () => {
    const line = runLine(fs, "ls -l").output.split("\n")[0];
    expect(line.startsWith("-rw-r--r--")).toBe(true);
  });
});

describe("pipes and redirection", () => {
  it("counts matching lines with grep and wc", () => {
    expect(runLine(fs, "grep ERROR app.log | wc -l").output).toBe("3");
  });

  it("sorts and removes duplicate lines", () => {
    expect(runLine(fs, "sort users.txt | uniq").output).toBe("asha\ndev\nravi");
  });

  it("writes output to a file with >", () => {
    const result = runLine(fs, "grep ERROR app.log | wc -l > errors.txt");
    expect(result.status).toBe(0);
    expect(runLine(fs, "cat errors.txt").output).toBe("3");
  });

  it("appends to a file with >>", () => {
    runLine(fs, "echo first > log2.txt");
    runLine(fs, "echo second >> log2.txt");
    expect(runLine(fs, "cat log2.txt").output).toBe("first\nsecond");
  });
});

describe("errors", () => {
  it("returns 127 for an unknown command", () => {
    const result = runLine(fs, "ssh host");
    expect(result.status).toBe(127);
    expect(result.output).toBe("ssh: command not found");
  });

  it("returns 1 when grep finds nothing", () => {
    expect(runLine(fs, "grep ZZZ app.log").status).toBe(1);
  });
});
