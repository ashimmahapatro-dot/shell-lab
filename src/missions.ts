import type { VirtualFs } from "./engine/fs";
import { isGzip } from "./engine/archive";

export type Mission = {
  id: string;
  title: string;
  brief: string;
  hint: string;
  notes: string;
  check: (fs: VirtualFs) => boolean;
};

const text = (fs: VirtualFs, path: string): string | null => {
  const node = fs.lookup(path);
  return node && node.type === "file" ? node.content : null;
};

export const missions: Mission[] = [
  {
    id: "count-errors",
    title: "Count the errors",
    brief: "Count the lines in app.log that contain ERROR, and save only that number to errors.txt in /root.",
    hint: "grep ERROR app.log | wc -l > errors.txt",
    notes: "Pipes and redirection",
    check: (fs) => (text(fs, "/root/errors.txt") ?? "").trim() === "3",
  },
  {
    id: "unique-users",
    title: "Unique users",
    brief: "Sort the names in users.txt, remove duplicates, and save the result to unique.txt in /root.",
    hint: "sort users.txt | uniq > unique.txt",
    notes: "sort and uniq",
    check: (fs) => (text(fs, "/root/unique.txt") ?? "").trim() === "asha\ndev\nravi",
  },
  {
    id: "shared-folder",
    title: "Shared project folder",
    brief:
      "Make /srv/shared/project belong to the devs group, give the group full access, and turn on setgid so new files inherit devs. Use mode 2770.",
    hint: "chgrp devs /srv/shared/project && chmod 2770 /srv/shared/project",
    notes: "chmod, chgrp, setgid",
    check: (fs) => {
      const node = fs.lookup("/srv/shared/project");
      return !!node && node.group === "devs" && (node.mode & 0o7777) === 0o2770;
    },
  },
  {
    id: "gzip-roundtrip",
    title: "Read a file without unzipping it",
    brief:
      "Compress /root/yy with gzip so that yy.gz exists and the plain yy is gone. Then read the text with zcat, which leaves the file compressed.",
    hint: "gzip yy, then zcat yy.gz",
    notes: "gzip, gunzip, zcat",
    check: (fs) => {
      const gz = fs.lookup("/root/yy.gz");
      return !!gz && gz.type === "file" && isGzip(gz.content) && !fs.lookup("/root/yy");
    },
  },
  {
    id: "run-script",
    title: "Run a script",
    brief:
      "/root/check.sh counts the ERROR lines in app.log and writes report.txt. Make the script executable with chmod +x, then run it with ./check.sh. Done when report.txt says 'Too many errors: 3'.",
    hint: "chmod +x check.sh, then ./check.sh",
    notes: "Shell scripting",
    check: (fs) => (text(fs, "/root/report.txt") ?? "").trim() === "Too many errors: 3",
  },
  {
    id: "failed-logins",
    title: "Find failed logins",
    brief:
      "Count the failed password attempts in /var/log/secure and save the number to failed.txt in /root.",
    hint: "grep 'Failed password' /var/log/secure | wc -l > failed.txt",
    notes: "Login logs",
    check: (fs) => (text(fs, "/root/failed.txt") ?? "").trim() === "2",
  },
];
