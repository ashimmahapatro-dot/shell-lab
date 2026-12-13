import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* links questions. Each cites a notes page from the research index. */
export const links: Question[] = [
  {
    type: "choice",
    topic: "links",
    question: "What is an inode?",
    options: [
      "A numbered record that tracks each file and folder",
      "A type of password",
      "A network port",
    ],
    answer: 0,
    explain: "The filesystem gives each file and folder an inode number when it is created.",
    page: "p.53",
  },
  {
    type: "choice",
    topic: "links",
    question: "What does df -i show?",
    options: ["Free disk blocks", "Inode usage per filesystem", "The list of partitions"],
    answer: 1,
    explain: "df -i shows inode use. df -h shows block (space) use.",
    page: "p.54",
  },
  {
    type: "choice",
    topic: "links",
    question: "Which kind of link can cross partitions?",
    options: ["Hard link", "Soft link", "Neither"],
    answer: 1,
    explain: "A hard link shares an inode, which belongs to one filesystem. A soft link is a path pointer.",
    page: "p.57-59",
  },
  {
    type: "truefalse",
    topic: "links",
    question: "A hard link can point to a directory.",
    answer: false,
    explain: "False. Hard links cannot point to directories and cannot cross partitions.",
    page: "p.57",
  },
  {
    type: "truefalse",
    topic: "links",
    question: "A soft link is removed when its target is deleted.",
    answer: false,
    explain: "False. The soft link stays and becomes broken. The notes say the link is deleted (p.58), which is wrong.",
    page: "p.58-59",
  },
  {
    type: "truefalse",
    topic: "links",
    question: "If df -i shows zero free inodes, you can still create a new empty file.",
    answer: false,
    explain: "False. Creating even an empty file needs a free inode. With free inodes but no free blocks you can create an empty file, but not write data.",
    page: "p.54",
  },
  {
    type: "command",
    topic: "links",
    question: "Create a hard link named app-link.log to app.log.",
    hint: "ln without -s makes a hard link.",
    sample: "ln app.log app-link.log",
    check: (_output, sh) => {
      const a = sh.fs.lookup("/root/app.log", false);
      const b = sh.fs.lookup("/root/app-link.log", false);
      return !!a && !!b && a.ino === b.ino;
    },
    explain: "A hard link shares the same inode number as the original.",
    page: "p.55-57",
  },
  {
    type: "command",
    topic: "links",
    question: "Create a soft link named secure.link in /root that points to /var/log/secure.",
    hint: "ln -s takes the target first, then the link name.",
    sample: "ln -s /var/log/secure secure.link",
    check: (_output, sh) => {
      const node = sh.fs.lookup("/root/secure.link", false);
      return !!node && node.type === "link" && node.target === "/var/log/secure";
    },
    explain: "ln -s target link creates a soft link.",
    page: "p.58",
  },
  {
    type: "command",
    topic: "links",
    question: "Show the inode number of app.log.",
    hint: "ls with the -i option.",
    sample: "ls -i app.log",
    check: (output) => /^\d+ app\.log$/.test(output.trim()),
    explain: "ls -i app.log prints the inode number, then the name.",
    page: "p.53",
  },
  choice("links", "p.59", "What does unlink rrdir do when rrdir is a soft link?", ["Removes the link only", "Removes the target folder", "Removes both", "Breaks the target"], 0, "The original stays."),
  choice("links", "p.57", "What error do you get when hard linking to another partition?", ["Invalid cross-device link", "Permission denied", "File exists", "Not a directory"], 0, "An inode belongs to one filesystem."),
  choice("links", "p.170", "An inode number is unique within what?", ["One filesystem", "The whole system", "One folder", "One user"], 0, "The notes suggest it is unique everywhere. Two partitions can use the same number."),
  tf("links", "p.55-57", "A hard link still works after the original name is deleted.", true, "The data stays while any name points to the inode."),
  run("links", "p.58", "Create a soft link named rrdir in /root that points to /srv/shared/project.", "ln with -s.", "ln -s /srv/shared/project rrdir", (_o, sh) => sh.fs.lookup("/root/rrdir", false)?.type === "link", "Soft links can point to folders. Hard links cannot."),
];
