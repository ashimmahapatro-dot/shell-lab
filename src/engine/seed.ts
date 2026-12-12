import type { DirNode } from "./fs";

export const HOME = "/home/student";

/** Build a fresh sample RHEL-style filesystem for each session. */
export function seedRoot(): DirNode {
  return {
    type: "dir",
    owner: "root",
    group: "root",
    mode: 0o755,
    children: {
      home: {
        type: "dir",
        owner: "root",
        group: "root",
        mode: 0o755,
        children: {
          student: {
            type: "dir",
            owner: "student",
            group: "student",
            mode: 0o755,
            children: {
              "app.log": {
                type: "file",
                owner: "student",
                group: "student",
                mode: 0o644,
                content: [
                  "INFO service started",
                  "ERROR disk full on /var",
                  "INFO retry scheduled",
                  "ERROR timeout connecting to db",
                  "WARN latency above 200ms",
                  "ERROR auth failed for user ravi",
                  "INFO service stopped",
                ].join("\n"),
              },
              "users.txt": {
                type: "file",
                owner: "student",
                group: "student",
                mode: 0o644,
                content: ["ravi", "asha", "ravi", "dev", "asha", "ravi"].join("\n"),
              },
              "notes.txt": {
                type: "file",
                owner: "student",
                group: "student",
                mode: 0o644,
                content: "kill -9 PID ends a process at once.\nchmod 770 project gives owner and group full access.",
              },
            },
          },
        },
      },
    },
  };
}
