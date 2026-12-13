import type { DirNode, FileNode } from "./fs";
import { VirtualFs } from "./fs";
import { Accounts, type Process } from "./accounts";
import { Shell } from "./shell";
import { GZIP_MARK } from "./archive";

function file(content: string, owner = "root", group = "root", mode = 0o644): FileNode {
  return { type: "file", content, owner, group, mode, ino: 0 };
}

function dir(children: Record<string, DirNode["children"][string]> = {}, owner = "root", group = "root", mode = 0o755): DirNode {
  return { type: "dir", children, owner, group, mode, ino: 0 };
}

/** Give every node a unique inode number, depth first. */
function assignInodes(node: DirNode | FileNode, next: { n: number }): void {
  node.ino = next.n++;
  if (node.type === "dir") {
    for (const child of Object.values(node.children)) {
      if (child.type === "dir") assignInodes(child, next);
      else child.ino = next.n++;
    }
  }
}

export function createAccounts(): Accounts {
  const a = new Accounts();
  a.addGroup("student", 1000);
  a.addUser("student", 1000, 1000, "/home/student");
  a.addGroup("devs", 1001);
  a.addGroup("ravi", 1002);
  a.addUser("ravi", 1001, 1002, "/home/ravi");
  a.groups["devs"].members.push("ravi", "student");
  return a;
}

export function createSession(now?: () => Date): Shell {
  const accounts = createAccounts();

  const root = dir({
    root: dir(
      {
        "app.log": file(
          [
            "INFO service started",
            "ERROR disk full on /var",
            "INFO retry scheduled",
            "ERROR timeout connecting to db",
            "WARN latency above 200ms",
            "ERROR auth failed for user ravi",
            "INFO service stopped",
          ].join("\n"),
        ),
        "users.txt": file(["ravi", "asha", "ravi", "dev", "asha", "ravi"].join("\n")),
        "check.sh": file(
          [
            "#!/bin/bash",
            "# counts ERROR lines and writes a report",
            "count=$(grep ERROR app.log | wc -l)",
            "if [ $count -gt 2 ]; then",
            '  echo "Too many errors: $count" > report.txt',
            "else",
            '  echo "Errors are fine: $count" > report.txt',
            "fi",
          ].join("\n"),
        ),
        "yy": file("hello linux, this text is compressed by gzip in the mission"),
        "notes.txt": file("kill -9 PID ends a process at once.\nchmod 770 project gives owner and group full access."),
      },
      "root",
      "root",
      0o700,
    ),
    home: dir({
      student: dir({ "readme.txt": file("Welcome to Shell Lab.", "student", "student") }, "student", "student", 0o755),
      ravi: dir({}, "ravi", "ravi", 0o755),
    }),
    srv: dir({
      shared: dir({ project: dir({}, "root", "root", 0o755) }),
    }),
    var: dir({
      log: dir({
        secure: file(
          [
            "Dec 12 09:12:01 rhel sshd[2001]: Failed password for ravi from 192.168.1.10 port 60759 ssh2",
            "Dec 12 09:12:09 rhel sshd[2002]: Accepted password for ravi from 192.168.1.10 port 60759 ssh2",
            "Dec 12 09:20:44 rhel sshd[2010]: Failed password for root from 10.0.0.7 port 51022 ssh2",
          ].join("\n"),
          "root",
          "root",
          0o600,
        ),
      }),
    }),
    etc: dir({
      shells: file(["/bin/sh", "/bin/bash", "/sbin/nologin", "/usr/bin/tcsh", "/bin/tcsh", "/bin/csh"].join("\n") + "\n"),
    }),
    tmp: dir({}, "root", "root", 0o1777),
    // /dev/null: reads give nothing, writes are thrown away (notes p.125).
    dev: dir({ null: file("", "root", "root", 0o666) }),
  });

  // Root's own home is /root; the tree above keeps it at the top level.
  const next = { n: 2000 };
  assignInodes(root, next);

  const fs = new VirtualFs(root, "/root", next.n);
  fs.cwd = "/root";

  const processes: Process[] = [
    { pid: 1, user: "root", command: "/usr/lib/systemd/systemd" },
    { pid: 812, user: "root", command: "/usr/sbin/sshd -D" },
    { pid: 1044, user: "root", command: "/usr/sbin/rsyslogd -n" },
    { pid: 2301, user: "student", command: "-bash" },
    { pid: 2388, user: "student", command: "sleep 1000" },
  ];

  const logins = [
    "root pts/0 192.168.1.5 Sat Dec 12 09:10 still logged in",
    "ravi pts/1 192.168.1.10 Fri Dec 11 10:02 - 10:40 (00:38)",
  ];

  return new Shell({ fs, accounts, processes, logins, user: "root", now });
}

/** Re-export so the UI can build gzip-looking test data if needed. */
export const GZIP_PREFIX = GZIP_MARK;
