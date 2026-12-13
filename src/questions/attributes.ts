import { choice, run, tf, type Question } from "./types";

const attrs = (sh: { fs: { lookup: (p: string) => { attrs?: string } | null } }, p: string) => sh.fs.lookup(p)?.attrs ?? "";

export const attributes: Question[] = [
  choice("attributes", "p.110", "Which command removes the immutable flag?", ["chattr +i", "chattr -i", "chmod -i", "lsattr -i"], 1, "chattr -i removes it. After that the file can be changed or deleted again."),
  choice("attributes", "p.109", "What error do you get when writing to a file with chattr +i, even as root?", ["Permission denied", "Operation not permitted", "Read-only file system", "No such file"], 1, "The notes write Permission denied. Linux prints Operation not permitted."),
  choice("attributes", "p.110", "Which command shows a file's attributes?", ["ls -l", "stat", "lsattr", "getfacl"], 2, "lsattr shows flags such as i and a. ls -l does not show them."),
  choice("attributes", "p.110, p.169", "What does chattr +a allow?", ["Adding to the end only. No overwrite, no delete.", "Overwrite only", "Delete only", "Everything except reading"], 0, "Append-only: >> works, > and rm fail. The notes say 'add contents but overwrite it', which is the wrong way round."),
  tf("attributes", "p.109", "Root can delete a file that has chattr +i without removing the flag first.", false, "Even root gets Operation not permitted. Run chattr -i first."),
  tf("attributes", "p.169", "chattr +a lets you overwrite a file with >.", false, "Only >> (append) works. > is refused."),
  tf("attributes", "p.109-110", "lsattr shows whether chattr +i is set on a file.", true, "p.109 says you cannot tell, but p.110 shows lsattr printing the i flag."),
  run("attributes", "p.109", "Make /root/notes.txt immutable.", "chattr with + and a letter.", "chattr +i notes.txt", (_o, sh) => attrs(sh, "/root/notes.txt").includes("i"), "chattr +i notes.txt. Nobody can change or delete it until chattr -i."),
  run("attributes", "p.110", "Make /root/app.log append-only.", "chattr with + and a letter.", "chattr +a app.log", (_o, sh) => attrs(sh, "/root/app.log").includes("a"), "chattr +a app.log. >> still works; > and rm are refused."),
  run("attributes", "p.110", "Make notes.txt immutable, then show its attributes with lsattr. Use one line with ;", "chattr ... ; lsattr ...", "chattr +i notes.txt; lsattr notes.txt", (o, sh) => attrs(sh, "/root/notes.txt").includes("i") && /^\S*i\S*\s+notes\.txt/m.test(o), "lsattr prints the flags first, with i set, then the name."),
  run("attributes", "p.109", "Make app.log immutable, then try to delete it with rm -f. Use one line with ;", "chattr ... ; rm -f ...", "chattr +i app.log; rm -f app.log", (o, sh) => sh.fs.lookup("/root/app.log") !== null && /Operation not permitted/.test(o), "rm fails with Operation not permitted. The file stays."),
];
