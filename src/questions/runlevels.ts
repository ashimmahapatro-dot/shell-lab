import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* runlevels questions. Each cites a notes page from the research index. */
export const runlevels: Question[] = [
  {
    type: "choice",
    topic: "runlevels",
    question: "Which command prints the current runlevel?",
    options: ["runlevel", "init 3", "service runlevel"],
    answer: 0,
    explain: "runlevel prints the previous and current levels. init 3 changes the level.",
    page: "p.32",
  },
  {
    type: "choice",
    topic: "runlevels",
    question: "Which command changes to runlevel 3 for this boot?",
    options: ["init 3", "init 6", "chkconfig 3"],
    answer: 0,
    explain: "init 3 changes the runlevel now. init 6 reboots.",
    page: "p.32",
  },
  {
    type: "truefalse",
    topic: "runlevels",
    question: "In the notes' runlevel table, level 5 is graphical.",
    answer: true,
    explain: "True. The table on p.31 lists 5 as graphical and 3 as command line.",
    page: "p.31",
  },
  choice("runlevels", "p.32", "runlevel prints N 5. What does it mean?", ["No previous level; current level 5", "Level N then 5", "5 users", "Network on, level 5"], 0, "The first value is the previous level."),
  choice("runlevels", "p.32", "Which command also prints the current runlevel?", ["who -r", "who -b", "uptime", "ps -r"], 0, "who -r shows run-level and the time."),
  choice("runlevels", "p.32", "On RHEL 9, how do you boot to command-line mode permanently?", ["systemctl set-default multi-user.target", "Edit /etc/inittab", "init 3", "chkconfig 3"], 0, "The notes edit /etc/inittab, which RHEL 9 does not use. init 3 lasts only this boot."),
  choice("runlevels", "p.31, p.167", "Which systemd target is runlevel 3?", ["multi-user.target", "graphical.target", "rescue.target", "emergency.target"], 0, "5 is graphical.target. 1 is rescue.target."),
  choice("runlevels", "p.31-33, p.68", "When do you use single user mode?", ["To reset the root password or repair the system", "To add users", "For normal work", "For networking"], 0, "On systemd it is rescue.target."),
  choice("runlevels", "p.33", "On RHEL 9, what do you add to the kernel line in GRUB to reset the root password?", ["rd.break", "single", "init=1", "root=reset"], 0, "Then mount -o remount,rw /sysroot, chroot /sysroot, passwd root, touch /.autorelabel."),
  choice("runlevels", "p.33", "Why run touch /.autorelabel after resetting the root password?", ["SELinux relabels files at the next boot", "To reboot faster", "To save the password", "To clear logs"], 0, "Without it the new shadow file has the wrong SELinux label. The notes skip this step."),
  tf("runlevels", "p.32", "On RHEL 9, /etc/inittab sets the default runlevel.", false, "Use systemctl set-default. /etc/inittab is not used."),
  tf("runlevels", "p.66, p.68", "The /proc folder shows the live runlevel.", false, "The mock list says /proc. Use runlevel, who -r or systemctl get-default."),
  run("runlevels", "p.32", "Make the system boot to command-line mode by default (RHEL 9).", "systemctl set-default ...", "systemctl set-default multi-user.target", (_o, sh) => sh.defaultTarget === "multi-user.target", "systemctl get-default then prints multi-user.target."),
  run("runlevels", "p.32", "Print the default boot target.", "systemctl get-...", "systemctl get-default", (o) => o.trim() === "graphical.target", "graphical.target is runlevel 5."),
];
