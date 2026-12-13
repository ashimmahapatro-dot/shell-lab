import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* acl questions. Each cites a notes page from the research index. */
export const acl: Question[] = [
  {
    type: "choice",
    topic: "acl",
    question: "Which command gives user ravi read and write on a file?",
    options: ["setfacl -m u:ravi:rw file", "chmod ravi rw file", "chgrp ravi:rw file"],
    answer: 0,
    explain: "setfacl -m u:name:perms adds a named user entry. chgrp changes the group, not per-user access.",
    page: "p.99",
  },
  choice("acl", "p.98-99", "Which command shows a file's ACL?", ["getfacl file", "lsattr file", "ls -acl file", "stat -a file"], 0, "getfacl lists the owner, group, named entries, mask and others."),
  choice("acl", "p.105", "Which command removes ravi's ACL entry from a file?", ["setfacl -x u:ravi file", "setfacl -b u:ravi file", "setfacl -m u:ravi: file", "chmod -acl file"], 0, "-x removes one entry."),
  choice("acl", "p.108", "What does setfacl -b file do?", ["Removes all extra ACL entries", "Backs up the ACL", "Blocks the file", "Adds a default ACL"], 0, "The notes call it 'blind remove'. It removes every named entry."),
  choice("acl", "p.99, p.107", "What does a + after the mode in ls -l mean?", ["The file has an ACL", "The file is immutable", "The file is a link", "SELinux is off"], 0, "A . means only an SELinux context; + means extra ACL entries."),
  choice("acl", "p.99", "What is the ACL mask?", ["The highest permission named users and groups can get", "The umask", "The owner's permission", "A backup"], 0, "getfacl shows it as mask::. The notes do not explain it."),
  choice("acl", "p.99", "A file has an ACL. What do the group bits in ls -l show?", ["The mask", "The owning group's permission", "Others", "Nothing"], 0, "With an ACL, the group column of ls -l shows the mask."),
  choice("acl", "p.98", "What does -m mean in setfacl -m?", ["Add or change an entry", "Move the file", "Show the mask", "Remove all"], 0, "-m modifies: it adds the entry or changes it."),
  tf("acl", "p.104", "setfacl can give several users and groups their own permissions on one file.", true, "chgrp sets one owning group. setfacl adds as many named entries as you need."),
  run("acl", "p.98", "Give the group devs read access on app.log with an ACL.", "setfacl -m g:<group>:<perms>", "setfacl -m g:devs:r app.log", (_o, sh) => !!sh.fs.lookup("/root/app.log")?.acl?.some((e) => e.kind === "group" && e.name === "devs" && e.perms.includes("r")), "g:devs:r adds a named group entry."),
  run("acl", "p.98-99", "Show the ACL of app.log.", "get...", "getfacl app.log", (o) => /# file: (root\/)?app\.log/.test(o) && o.includes("user::"), "getfacl shows # file, owner, group and each entry."),
  run("acl", "p.98", "Give ravi read-only ACL access on notes.txt.", "setfacl -m u:<user>:r", "setfacl -m u:ravi:r notes.txt", (_o, sh) => !!sh.fs.lookup("/root/notes.txt")?.acl?.some((e) => e.kind === "user" && e.name === "ravi" && e.perms.includes("r") && !e.perms.includes("w")), "u:ravi:r gives read only."),
  run("acl", "p.106", "Give ravi rwx on /srv/shared/project and everything inside it.", "setfacl with -R.", "setfacl -R -m u:ravi:rwx /srv/shared/project", (_o, sh) => !!sh.fs.lookup("/srv/shared/project")?.acl?.some((e) => e.name === "ravi" && e.perms === "rwx"), "-R applies the entry to the folder and its contents."),
];
