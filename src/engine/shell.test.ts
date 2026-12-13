import { describe, expect, it, beforeEach } from "vitest";
import { createSession } from "./seed";
import { applyMode, splitTopLevel, tokenize, type Shell } from "./shell";
import { isGzip } from "./archive";

let sh: Shell;

beforeEach(() => {
  sh = createSession(() => new Date(2026, 11, 12, 9, 30, 0));
});

describe("parsing", () => {
  it("keeps double-quoted text as one word", () => {
    expect(tokenize('echo "hello linux"')).toEqual(["echo", "hello linux"]);
  });

  it("does not split a pipe inside quotes", () => {
    expect(splitTopLevel(`grep "a|b" x | wc -l`, "|")).toEqual([`grep "a|b" x`, "wc -l"]);
  });

  it("expands $? after a failing command", () => {
    sh.run("ls /nowhere");
    expect(sh.run("echo $?").output).toBe("2");
  });
});

describe("chmod", () => {
  it("applies octal modes", () => {
    expect(applyMode(0o644, "770")).toBe(0o770);
  });

  it("applies symbolic modes", () => {
    expect(applyMode(0o644, "u+x")).toBe(0o744);
    expect(applyMode(0o755, "go-x")).toBe(0o744);
  });

  it("sets setgid with 2770 on a shared folder", () => {
    expect(sh.run("chgrp devs /srv/shared/project").status).toBe(0);
    expect(sh.run("chmod 2770 /srv/shared/project").status).toBe(0);
    const ls = sh.run("ls -l /srv/shared").output;
    expect(ls).toMatch(/drwxrws---/);
  });

  it("marks the sticky bit on /tmp", () => {
    expect(sh.run("ls -ld /tmp").output).toMatch(/^drwxrwxrwt/);
  });
});

describe("ownership and groups", () => {
  it("lists groups for a user", () => {
    expect(sh.run("groups ravi").output).toBe("ravi : ravi devs");
  });

  it("prints id with uid and gid", () => {
    expect(sh.run("id ravi").output).toMatch(/^uid=1001\(ravi\) gid=1002\(ravi\)/);
  });

  it("creates a user with a home folder and a group", () => {
    expect(sh.run("useradd asha").status).toBe(0);
    expect(sh.run("id asha").status).toBe(0);
    expect(sh.run("ls /home").output).toContain("asha");
  });

  it("adds a user to a group with usermod -aG", () => {
    sh.run("groupadd qa");
    sh.run("usermod -aG qa ravi");
    expect(sh.run("groups ravi").output).toContain("qa");
  });

  it("sets a password for a new user with passwd", () => {
    sh.run("useradd asha");
    expect(sh.run("passwd asha").output).toContain("all authentication tokens updated successfully");
  });

  it("locks a password with passwd -l", () => {
    expect(sh.run("passwd -l ravi").status).toBe(0);
  });

  it("reads a group entry with getent", () => {
    expect(sh.run("getent group devs").output).toContain("devs:x:1001:ravi,student");
  });
});

describe("pipes and redirection", () => {
  it("counts matching lines with grep and wc", () => {
    expect(sh.run("grep ERROR app.log | wc -l").output).toBe("3");
  });

  it("sorts and removes duplicate lines", () => {
    expect(sh.run("sort users.txt | uniq").output).toBe("asha\ndev\nravi");
  });

  it("writes output to a file with >", () => {
    const result = sh.run("grep ERROR app.log | wc -l > errors.txt");
    expect(result.status).toBe(0);
    expect(sh.run("cat errors.txt").output).toBe("3");
  });

  it("appends to a file with >>", () => {
    sh.run("echo first > log2.txt");
    sh.run("echo second >> log2.txt");
    expect(sh.run("cat log2.txt").output).toBe("first\nsecond");
  });

  it("uses the status of the last pipeline stage", () => {
    expect(sh.run("grep ZZZ app.log | wc -l").output).toBe("0");
    expect(sh.run("grep ZZZ app.log | wc -l").status).toBe(0);
  });
});

describe("links and inodes", () => {
  it("shows inode numbers with ls -i", () => {
    expect(sh.run("ls -i app.log").output).toMatch(/^\d+ app\.log$/);
  });

  it("creates a hard link that shares the inode", () => {
    sh.run("ln app.log hard.log");
    const a = sh.run("ls -i app.log").output.split(" ")[0];
    const b = sh.run("ls -i hard.log").output.split(" ")[0];
    expect(a).toBe(b);
  });

  it("creates a soft link that points to its target", () => {
    sh.run("ln -s /var/log/secure secure.link");
    expect(sh.run("cat secure.link").output).toContain("Failed password");
    expect(sh.run("ls -l secure.link").output).toContain("-> /var/log/secure");
  });
});

describe("archives", () => {
  it("creates and lists a tar archive", () => {
    sh.run("mkdir aritdir");
    sh.run("echo hi > aritdir/a.txt");
    expect(sh.run("tar -cvf li.tar aritdir").status).toBe(0);
    expect(sh.run("tar -tvf li.tar").output).toContain("aritdir/a.txt");
  });

  it("gzips a file and reads it back with zcat", () => {
    expect(sh.run("gzip yy").status).toBe(0);
    expect(sh.run("ls yy").status).toBe(2);
    const gz = sh.fs.lookup("/root/yy.gz");
    expect(gz && gz.type === "file" && isGzip(gz.content)).toBe(true);
    expect(sh.run("zcat yy.gz").output).toContain("hello linux");
  });

  it("refuses zcat on a zip archive", () => {
    sh.run("zip guru.zip app.log");
    expect(sh.run("zcat guru.zip").status).toBe(1);
  });

  it("lists a zip with unzip -l", () => {
    sh.run("zip compr.zip app.log");
    expect(sh.run("unzip -l compr.zip").output).toContain("1 file");
  });
});

describe("processes and logins", () => {
  it("lists processes with ps", () => {
    expect(sh.run("ps -eaf").output).toContain("sshd");
  });

  it("kills a process by pid and removes it", () => {
    expect(sh.run("kill -9 2388").status).toBe(0);
    expect(sh.run("kill 2388").status).toBe(1);
  });

  it("reads failed password attempts from /var/log/secure", () => {
    expect(sh.run("grep 'Failed password' /var/log/secure | wc -l").output).toBe("2");
  });

  it("shows the last login with last -n 1", () => {
    expect(sh.run("last -n 1").output.split("\n")[0]).toContain("root");
  });
});

describe("commands from the lecture videos", () => {
  it("runs a command through sudo", () => {
    expect(sh.run("sudo echo hi").output).toBe("hi");
  });

  it("prints the umask", () => {
    expect(sh.run("umask").output).toBe("0022");
  });

  it("prints the requested number of ping replies", () => {
    const lines = sh.run("ping -c 2 192.168.1.1").output.split("\n");
    expect(lines.filter((l) => l.includes("icmp_seq")).length).toBe(2);
  });

  it("shows a unit status with systemctl", () => {
    expect(sh.run("systemctl status sshd").output).toContain("sshd.service");
  });

  it("matches regular expressions with egrep", () => {
    expect(sh.run("egrep 'ERROR|WARN' app.log | wc -l").output).toBe("4");
  });

  it("lists installed packages with rpm -qa", () => {
    expect(sh.run("rpm -qa").output).toContain("bash-5.1.8");
  });

  it("answers yum install with a simulated success", () => {
    expect(sh.run("yum install -y httpd").output).toContain("Complete!");
  });

  it("refuses ssh because there is no remote host", () => {
    expect(sh.run("ssh 10.0.0.9").status).toBe(255);
  });

  it("shows the enforcing SELinux mode", () => {
    expect(sh.run("getenforce").output).toBe("Enforcing");
  });

  it("lists the disk partition with fdisk -l", () => {
    expect(sh.run("fdisk -l").output).toContain("/dev/sda1");
  });

  it("lists the physical volumes with pvs", () => {
    expect(sh.run("pvs").output).toContain("/dev/sdb");
  });

  it("reads file type with file", () => {
    expect(sh.run("file app.log").output).toBe("app.log: ASCII text");
  });

  it("lists the eth0 address with ip addr", () => {
    expect(sh.run("ip addr").output).toContain("192.168.1.5");
  });
});

describe("shell scripting", () => {
  it("runs an if/else script with sh", () => {
    sh.fs.writeFile("/root/t.sh", "#!/bin/bash\nif [ 3 -gt 2 ]; then\n  echo big\nelse\n  echo small\nfi\n");
    expect(sh.run("sh t.sh").output).toBe("big");
  });

  it("takes the elif branch when the if is false", () => {
    expect(sh.run("if [ 1 -eq 2 ]; then echo a; elif [ 2 -eq 2 ]; then echo b; else echo c; fi").output).toBe("b");
  });

  it("runs the else branch when nothing matches", () => {
    expect(sh.run("if [ 1 -eq 2 ]; then echo a; else echo c; fi").output).toBe("c");
  });

  it("stores command output with $(...)", () => {
    expect(sh.run("n=$(grep ERROR app.log | wc -l)").status).toBe(0);
    expect(sh.run("echo $n").output).toBe("3");
  });

  it("refuses ./script.sh until it is executable", () => {
    sh.fs.writeFile("/root/x.sh", "echo hi\n");
    expect(sh.run("./x.sh").status).toBe(126);
    sh.run("chmod +x x.sh");
    expect(sh.run("./x.sh").output).toBe("hi");
  });

  it("passes arguments as $1", () => {
    sh.fs.writeFile("/root/a.sh", 'echo "hi $1"\n');
    expect(sh.run("sh a.sh bob").output).toBe("hi bob");
  });

  it("checks file type with test and [", () => {
    expect(sh.run("if [ -f app.log ]; then echo yes; fi").output).toBe("yes");
    expect(sh.run("[ -d app.log ]").status).toBe(1);
  });

  it("reads a value from piped input with read", () => {
    sh.run("echo hello | read word");
    expect(sh.run("echo $word").output).toBe("hello");
  });

  it("runs the sample check.sh once it is executable", () => {
    sh.run("chmod +x check.sh");
    sh.run("./check.sh");
    expect(sh.run("cat report.txt").output).toBe("Too many errors: 3");
  });
});

describe("tac and userdel", () => {
  it("prints a file's lines last-first with tac", () => {
    sh.fs.writeFile("/root/abc.txt", "a\nb\nc\n");
    expect(sh.run("tac abc.txt").output).toBe("c\nb\na");
  });

  it("removes a user but keeps the home folder without -r", () => {
    sh.run("useradd asha");
    expect(sh.run("userdel asha").status).toBe(0);
    expect(sh.run("id asha").status).not.toBe(0);
    expect(sh.fs.lookup("/home/asha")).not.toBeNull();
  });

  it("removes the home folder too with userdel -r", () => {
    sh.run("useradd asha");
    sh.run("userdel -r asha");
    expect(sh.fs.lookup("/home/asha")).toBeNull();
  });

  it("runs the README loop script example", () => {
    sh.run(`echo 'for name in ravi asha; do echo "hello $name"; done' > hi.sh`);
    sh.run("chmod +x hi.sh");
    expect(sh.run("./hi.sh").output).toBe("hello ravi\nhello asha");
  });
});

describe("wc on files", () => {
  it("counts lines of a named file and prints its name", () => {
    expect(sh.run("wc -l app.log").output).toMatch(/^\d+ app\.log$/);
    expect(sh.run("wc -l app.log").output).not.toBe("0 app.log");
  });
});

describe("loops and arithmetic", () => {
  it("loops over a list with for", () => {
    expect(sh.run("for i in 1 2 3; do echo $i; done").output).toBe("1\n2\n3");
  });

  it("repeats with while and a counter", () => {
    expect(sh.run("i=0; while [ $i -lt 3 ]; do echo $i; i=$((i+1)); done").output).toBe("0\n1\n2");
  });

  it("loops inside a script file", () => {
    sh.fs.writeFile("/root/loop.sh", "#!/bin/bash\nfor name in ravi asha\ndo\n  echo hello $name\ndone\n");
    expect(sh.run("sh loop.sh").output).toBe("hello ravi\nhello asha");
  });

  it("calculates with $(( ))", () => {
    expect(sh.run("echo $((2+3*4))").output).toBe("14");
    expect(sh.run("echo $(( (2+3)*4 ))").output).toBe("20");
  });

  it("stops a runaway while loop", () => {
    expect(sh.run("while [ 1 -eq 1 ]; do echo x; done").output).toContain("stopped after 1000 passes");
  });
});

describe("errors", () => {
  it("returns 127 for an unknown command", () => {
    const result = sh.run("frobnicate host");
    expect(result.status).toBe(127);
    expect(result.output).toBe("bash: frobnicate: command not found");
  });

  it("returns 1 when grep finds nothing", () => {
    expect(sh.run("grep ZZZ app.log").status).toBe(1);
  });

  it("reports a missing directory for cd", () => {
    const result = sh.run("cd nowhere");
    expect(result.status).toBe(1);
    expect(result.output).toContain("No such file or directory");
  });
});

describe("grep options from the notes (p.120-124)", () => {
  it("prints context lines after, before and around a match", () => {
    expect(sh.run("grep -A1 WARN app.log").output).toBe("WARN latency above 200ms\nERROR auth failed for user ravi");
    expect(sh.run("grep -B1 WARN app.log").output).toBe("ERROR timeout connecting to db\nWARN latency above 200ms");
    expect(sh.run("grep -C 1 WARN app.log").output.split("\n")).toHaveLength(3);
  });

  it("separates groups of context lines with --", () => {
    expect(sh.run("grep -A0 -B0 -n ERROR app.log").output).toContain("--");
    expect(sh.run("grep -n -A1 retry app.log").output).toBe("3:INFO retry scheduled\n4-ERROR timeout connecting to db");
  });

  it("lists matching files with -l and searches folders with -r", () => {
    expect(sh.run("grep -l ERROR app.log users.txt").output).toBe("app.log");
    expect(sh.run("grep -r Failed /var/log").output).toContain("/var/log/secure:");
    expect(sh.run("grep -rl ravi /var").output).toBe("/var/log/secure");
  });

  it("understands basic regular expressions", () => {
    expect(sh.run("grep -c '[0-9]\\{3\\}' app.log").output).toBe("1");
    expect(sh.run("grep '^ERROR' app.log | wc -l").output).toBe("3");
    expect(sh.run("grep 'ms$' app.log").output).toBe("WARN latency above 200ms");
    expect(sh.run("egrep 'WARN|retry' app.log | wc -l").output).toBe("2");
  });
});

describe("output and error streams (p.125)", () => {
  it("throws errors away with 2>/dev/null and keeps the status", () => {
    const r = sh.run("cat nofile 2>/dev/null");
    expect(r.output).toBe("");
    expect(r.status).toBe(1);
    expect(sh.run("echo $?").output).toBe("1");
  });

  it("throws normal output away with 1>/dev/null", () => {
    expect(sh.run("cat app.log 1>/dev/null").output).toBe("");
    expect(sh.run("cat /dev/null").output).toBe("");
  });

  it("saves errors to a file with 2>", () => {
    sh.run("ls nofile 2> err.txt");
    expect(sh.run("cat err.txt").output).toContain("No such file or directory");
  });

  it("still shows errors when only normal output is redirected", () => {
    expect(sh.run("cat nofile > out.txt").output).toContain("No such file or directory");
  });

  it("hides command not found with 2>/dev/null", () => {
    const r = sh.run("nosuchcmd 2>/dev/null");
    expect(r.output).toBe("");
    expect(r.status).toBe(127);
  });
});

describe("ACLs (p.98-108)", () => {
  it("adds a user entry, shows + in ls -l and lists it in getfacl", () => {
    sh.run("touch acl.txt");
    expect(sh.run("setfacl -m u:ravi:rw acl.txt").status).toBe(0);
    expect(sh.run("ls -l acl.txt").output).toMatch(/^-rw-r--r--\+ /);
    const out = sh.run("getfacl acl.txt").output;
    expect(out).toContain("user:ravi:rw-");
    expect(out).toContain("mask::rw-");
  });

  it("adds group entries and removes one or all entries", () => {
    sh.run("touch acl.txt");
    sh.run("setfacl -m g:devs:rw acl.txt");
    expect(sh.run("getfacl acl.txt").output).toContain("group:devs:rw-");
    sh.run("setfacl -m u:ravi:r acl.txt");
    sh.run("setfacl -x u:ravi acl.txt");
    expect(sh.run("getfacl acl.txt").output).not.toContain("user:ravi");
    sh.run("setfacl -b acl.txt");
    expect(sh.run("ls -l acl.txt").output).toMatch(/^-rw-r--r--\. /);
  });

  it("applies entries to a whole folder with -R", () => {
    sh.run("mkdir -p proj/sub; touch proj/sub/a.txt");
    sh.run("setfacl -R -m u:ravi:rwx proj");
    expect(sh.run("getfacl proj/sub/a.txt").output).toContain("user:ravi:rwx");
  });

  it("rejects an unknown user", () => {
    expect(sh.run("setfacl -m u:nobody99:rw app.log").status).not.toBe(0);
  });
});

describe("file attributes (p.109-110)", () => {
  it("blocks writes, chmod and rm on an immutable file", () => {
    sh.run("touch lock.txt");
    sh.run("chattr +i lock.txt");
    expect(sh.run("lsattr lock.txt").output).toMatch(/^----i.* lock\.txt$/);
    expect(sh.run("echo hi > lock.txt").output).toContain("Operation not permitted");
    expect(sh.run("chmod 666 lock.txt").output).toContain("Operation not permitted");
    expect(sh.run("rm lock.txt").output).toContain("Operation not permitted");
    sh.run("chattr -i lock.txt");
    expect(sh.run("rm lock.txt").status).toBe(0);
  });

  it("lets an append-only file grow with >> but not be overwritten with >", () => {
    sh.run("echo one > log.txt");
    sh.run("chattr +a log.txt");
    expect(sh.run("echo two >> log.txt").status).toBe(0);
    expect(sh.run("echo three > log.txt").output).toContain("Operation not permitted");
    expect(sh.run("cat log.txt").output).toBe("one\ntwo");
  });
});

describe("usermod -G and -aG (p.46-47, p.82)", () => {
  it("appends a group with -aG and keeps the old ones", () => {
    sh.run("usermod -aG student ravi");
    const g = sh.run("groups ravi").output;
    expect(g).toContain("student");
    expect(g).toContain("devs");
  });

  it("replaces the secondary groups with -G alone", () => {
    sh.run("usermod -G student ravi");
    const g = sh.run("groups ravi").output;
    expect(g).toContain("student");
    expect(g).not.toContain("devs");
  });

  it("accepts a comma-separated list", () => {
    sh.run("usermod -aG student,devs ravi");
    expect(sh.run("groups ravi").output).toMatch(/devs.*student|student.*devs/);
  });
});
