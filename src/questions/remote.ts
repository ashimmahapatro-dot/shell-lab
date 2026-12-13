import { choice, tf, typed, type Question } from "./types";

export const remote: Question[] = [
  choice("remote", "p.112", "How do you run uptime on a remote server without opening a shell there?", ["ssh root@<ip> \"uptime\"", "scp uptime root@<ip>:", "rsync uptime root@<ip>", "ping <ip> uptime"], 0, "ssh runs the command given after the address and returns."),
  choice("remote", "p.113", "Which option makes scp copy a folder?", ["-a", "-r", "-f", "-v"], 1, "scp -r copies a folder with its contents."),
  choice("remote", "p.114", "What does -h mean in rsync -avh?", ["Hashing", "Human-readable sizes", "Hidden files", "Hard links"], 1, "The notes say hashing. That is wrong: -h prints sizes such as 1.2K."),
  choice("remote", "p.113-114", "What does -z do in rsync -avz?", ["Compresses data during the transfer", "Zips the files on disk", "Deletes the source", "Skips hidden files"], 0, "-z compresses data on the wire. The files arrive normal."),
  choice("remote", "p.113", "Which scp command copies /var/log/secure FROM server 192.168.1.20 to the current folder?", ["scp root@192.168.1.20:/var/log/secure .", "scp . root@192.168.1.20:/var/log/secure", "scp /var/log/secure 192.168.1.20", "ssh root@192.168.1.20 scp secure"], 0, "Source first, destination second. A remote path is written host:path."),
  choice("remote", "p.114", "How does rsync decide which files changed, by default?", ["By size and modification time", "By always copying everything", "By file name only", "By asking the user"], 0, "rsync compares size and time. Add -c to compare checksums."),
  choice("remote", "p.111-113", "ifconfig is missing on a RHEL 9 minimal server. What do you use?", ["ip a", "netstat -i", "hostname -I", "ping"], 0, "ifconfig comes from net-tools, which is not installed by default. ip a shows the addresses."),
  tf("remote", "p.114", "rsync rewrites unchanged data every time it runs.", false, "rsync sends only what changed. Unchanged files are skipped."),
  tf("remote", "p.113", "scp -r copies a folder.", true, "-r means recursive."),
  typed("remote", "p.113", "Copy /root/app.log to /tmp on server 192.168.1.20 as root, using scp.", "scp <source> <user>@<host>:<path>", "scp /root/app.log root@192.168.1.20:/tmp", [/^scp (\/root\/)?app\.log root@192\.168\.1\.20:\/tmp\/?$/], "scp copies over SSH. The destination is root@192.168.1.20:/tmp."),
  typed("remote", "p.114", "Sync the folder /srv/shared/project to 192.168.1.20:/backup as root, with archive, verbose and compress options.", "rsync -avz <source> <user>@<host>:<path>", "rsync -avz /srv/shared/project root@192.168.1.20:/backup", [/^rsync -(avz|azv|vaz|vza|zav|zva) \/srv\/shared\/project\/? (root@)?192\.168\.1\.20:\/backup\/?$/], "rsync -avz copies only what changed, keeps permissions and times, and compresses on the wire."),
  typed("remote", "p.112", "Run uptime on 192.168.1.20 as root without opening a shell there.", "ssh <user>@<host> \"<command>\"", "ssh root@192.168.1.20 \"uptime\"", [/^ssh root@192\.168\.1\.20 ["']?uptime["']?$/], "ssh runs the command on the server and prints its output here."),
];
