import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* groups questions. Each cites a notes page from the research index. */
export const groups: Question[] = [
  {
    type: "choice",
    topic: "groups",
    question: "Which option adds a user to a secondary group without removing its other groups?",
    options: ["usermod -G", "usermod -aG", "usermod -g"],
    answer: 1,
    explain: "usermod -G replaces the group list. -a appends. -g changes the primary group.",
    page: "p.46-47 and p.169",
  },
  {
    type: "choice",
    topic: "groups",
    question: "Which command changes a user's primary group?",
    options: ["usermod -g group user", "usermod -G group user", "gpasswd -d group user"],
    answer: 0,
    explain: "usermod -g sets the primary group. The group must exist.",
    page: "p.48 and p.62",
  },
  {
    type: "choice",
    topic: "groups",
    question: "Which command removes a user from a secondary group?",
    options: ["gpasswd -d user group", "groupdel user", "usermod -d group user"],
    answer: 0,
    explain: "gpasswd -d removes one member. groupdel deletes the whole group.",
    page: "p.48 and p.66",
  },
  {
    type: "truefalse",
    topic: "groups",
    question: "usermod -G adds a user to a new group and keeps its other groups.",
    answer: false,
    explain: "False. Without -a, usermod -G replaces the whole secondary group list. Use usermod -aG.",
    page: "p.46-47",
  },
  {
    type: "command",
    topic: "groups",
    question: "ravi is already in the group devs. Add ravi to the group student as well, without removing devs.",
    hint: "The option is -aG: append to the secondary groups.",
    sample: "usermod -aG student ravi",
    check: (_output, sh) => {
      const g = sh.run("groups ravi").output;
      return /\bstudent\b/.test(g) && /\bdevs\b/.test(g);
    },
    explain:
      "usermod -aG student ravi appends student and keeps devs. usermod -G student ravi, without -a, would drop devs.",
    page: "p.46-47",
  },
  {
    type: "command",
    topic: "groups",
    question: "Create a group named g2026-1.",
    hint: "groupadd takes the group name.",
    sample: "groupadd g2026-1",
    check: (_output, sh) => sh.run("getent group g2026-1").status === 0,
    explain: "groupadd creates the group and adds it to /etc/group.",
    page: "p.46",
  },
  choice("groups", "p.48, p.62", "What does usermod -g set?", ["The primary group", "Secondary groups", "The UID", "The shell"], 0, "-g (small) is the primary group; -G (capital) is the secondary list."),
  choice("groups", "p.47-48", "Which command lists a user's groups?", ["groups <user>", "group <user>", "lsgroup", "usermod -l"], 0, "groups user, or id user, which also shows UID and GID."),
  choice("groups", "p.48", "Why does groupdel refuse to delete a group?", ["It is a user's primary group", "It has no members", "It was created today", "Its GID is too high"], 0, "Change that user's primary group first."),
  choice("groups", "p.47", "Which command creates user feb3 already in the group glebanew?", ["useradd -G glebanew feb3", "groupadd feb3 glebanew", "usermod -G feb3", "useradd -g feb3 glebanew"], 0, "useradd -G sets secondary groups at creation."),
  choice("groups", "p.47", "In -rw-rw-r--. 1 jan28 jan28, what is the second jan28?", ["The group owner", "The user owner", "The link count", "The size"], 0, "The first name is the owner, the second is the group."),
  tf("groups", "p.46-48", "A user can belong to many secondary groups.", true, "One primary group, any number of secondary groups."),
  run("groups", "p.48", "Change ravi's primary group to devs.", "usermod with small g.", "usermod -g devs ravi", (_o, sh) => sh.accounts.users.ravi?.gid === sh.accounts.groups.devs?.gid, "id ravi then shows gid=1001(devs)."),
  run("groups", "p.38", "Change the GID of group devs to 6665.", "groupmod with the gid option.", "groupmod -g 6665 devs", (_o, sh) => sh.accounts.groups.devs?.gid === 6665, "groupmod -g changes the group ID. No logout needed."),
  run("groups", "p.48", "Remove ravi from the group devs.", "gpasswd with the delete option.", "gpasswd -d ravi devs", (_o, sh) => !sh.accounts.groups.devs?.members.includes("ravi"), "gpasswd -d user group removes one membership."),
  run("groups", "p.47", "Create user feb3 with devs as a secondary group, in one command.", "useradd with capital G.", "useradd -G devs feb3", (_o, sh) => !!sh.accounts.users.feb3 && !!sh.accounts.groups.devs?.members.includes("feb3"), "useradd -G devs feb3."),
  run("groups", "p.48", "Delete the group devs.", "group + del", "groupdel devs", (_o, sh) => !sh.accounts.groups.devs, "groupdel works because devs is no user's primary group."),
];
