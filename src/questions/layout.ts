import { choice, run, tf, type Question } from "./types";

export const layout: Question[] = [
  choice("layout", "p.30", "What is /var for?", ["Programs", "Data that changes, such as logs", "Boot files", "User homes"], 1, "/var holds changing data. Logs are in /var/log."),
  choice("layout", "p.30, p.100", "What is /proc?", ["A folder of programs", "Live kernel and process data, not stored on disk", "Backups", "The root user's home"], 1, "/proc is a virtual filesystem made by the kernel."),
  choice("layout", "p.30", "What is /boot for?", ["Files needed to start the system", "Temporary files", "Logs", "Mount points"], 0, "/boot holds the kernel and the boot loader files."),
  choice("layout", "p.30", "Which folder is the root user's home?", ["/home/root", "/root", "/", "/etc/root"], 1, "Root's home is /root, not under /home."),
  choice("layout", "p.30", "What is /mnt used for?", ["A temporary mount point, for example a USB disk or CD", "Mail", "Programs", "Kernel modules"], 0, "/mnt is a place to mount a device for a short time."),
  choice("layout", "p.30-31", "Where are program files installed?", ["/etc", "/var", "/usr/bin and /usr/sbin", "/tmp"], 2, "The notes say /etc (p.30) and /var (p.31). Both are wrong: config goes to /etc, programs to /usr/bin and /usr/sbin, data to /var."),
  choice("layout", "p.28", "Which folder holds the log files?", ["/var/log", "/etc/log", "/log", "/usr/log"], 0, "Logs such as messages, secure and cron are in /var/log."),
  choice("layout", "p.23, p.39", "Where is a normal user's home folder by default?", ["/home/<user>", "/root/<user>", "/usr/<user>", "/var/<user>"], 0, "useradd makes /home/<user>."),
  tf("layout", "p.30", "Applications are installed into /etc.", false, "/etc holds configuration. The notes say applications go into /etc; programs actually go into /usr/bin and /usr/sbin."),
  tf("layout", "p.31", "On RHEL 9, /bin is a link to /usr/bin.", true, "RHEL 9 merged /bin into /usr/bin. ls -ld /bin shows the link."),
  tf("layout", "p.100", "cat /proc prints what is in /proc.", false, "/proc is a directory. cat cannot print a directory. Use ls /proc."),
  run("layout", "p.26, p.151", "Show the permissions of the /tmp folder itself, not what is inside it.", "ls with the long and directory options.", "ls -ld /tmp", (o) => o.includes("drwxrwxrwt") && o.includes("/tmp"), "ls -ld shows the folder itself. The t at the end is the sticky bit."),
];
