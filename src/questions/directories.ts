import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* directories questions. Each cites a notes page from the research index. */
export const directories: Question[] = [
  {
    type: "choice",
    topic: "directories",
    question: "Which directory holds configuration files?",
    options: ["/etc", "/var", "/proc"],
    answer: 0,
    explain: "/etc holds system configuration. /var holds changing data and logs. /proc holds live kernel data.",
    page: "p.30",
  },
  {
    type: "choice",
    topic: "directories",
    question: "Which directory is for temporary files shared by all users?",
    options: ["/tmp", "/root", "/boot"],
    answer: 0,
    explain: "/tmp is temporary and shared. /root is root's home folder.",
    page: "p.26",
  },
  {
    type: "truefalse",
    topic: "directories",
    question: "The sticky bit on /tmp stops users deleting each other's files.",
    answer: true,
    explain: "True. The sticky bit blocks deletion of files you do not own in a writable directory.",
    page: "p.90-93",
  },
  choice("directories", "p.5", "Which option of mkdir creates the parent folders too?", ["-r", "-p", "-f", "-a"], 1, "mkdir -p a/b/c creates a, b and c."),
  choice("directories", "p.151", "Which command shows the permissions of a folder itself, not its contents?", ["ls -l dir", "ls -ld dir", "ls -a dir", "stat -c dir"], 1, "-d lists the folder entry instead of what is inside."),
  choice("directories", "p.72, p.151", "Which permission lets a user enter a folder with cd?", ["r", "w", "x", "t"], 2, "x on a folder allows entering it. r lists the names. The notes say read and execute are needed to access it."),
  choice("directories", "p.151", "Which permissions on a folder let you delete a file inside it?", ["w and x on the folder", "r, w and x on the file", "r only", "w on the file only"], 0, "The notes say read, write and execute. Read is not needed: deleting changes the folder, so it needs w and x."),
  choice("directories", "p.6", "Which command takes you to your home folder?", ["cd", "cd /", "cd ..", "cd -"], 0, "cd with no folder goes home. cd .. goes up one level."),
  tf("directories", "p.18", "rm without -r deletes a folder.", false, "rm refuses folders. Use rm -r, or rm -rf to skip prompts."),
  tf("directories", "p.14-15", "mv can rename a folder.", true, "mv old new renames a file or a folder in the same place."),
  run("directories", "p.5", "Create the nested folders /root/a/b/c with one command.", "mkdir with the parents option.", "mkdir -p a/b/c", (_o, sh) => sh.fs.lookup("/root/a/b/c")?.type === "dir", "mkdir -p creates every missing folder on the path."),
  run("directories", "p.12-13", "Copy the folder /srv/shared/project, with its contents, to /root/proj2.", "cp needs the recursive option.", "cp -r /srv/shared/project /root/proj2", (_o, sh) => sh.fs.lookup("/root/proj2")?.type === "dir", "cp -r copies the folder and everything in it."),
  run("directories", "p.15", "Create the folder kktdir in /root and move notes.txt into it. Use one line with ;", "mkdir ...; mv ...", "mkdir kktdir; mv notes.txt kktdir/", (_o, sh) => sh.fs.lookup("/root/kktdir/notes.txt") !== null && sh.fs.lookup("/root/notes.txt") === null, "mv file folder/ moves it in, keeping its name."),
  run("directories", "p.18", "Delete the folder /srv/shared/project and everything in it, without prompts.", "rm with recursive and force.", "rm -rf /srv/shared/project", (_o, sh) => sh.fs.lookup("/srv/shared/project") === null, "rm -rf removes the folder tree. There is no recycle bin."),
];
