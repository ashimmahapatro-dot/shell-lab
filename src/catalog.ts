export type CatalogEntry = {
  name: string;
  group: string;
  usage: string;
  example: string;
  does: string;
  /**
   * Notes page from the research index (research_notes/.../pages_*.md).
   * "not in index yet" means the index does not list this command with a page; check the PDF.
   */
  page: string;
};

const NOT_INDEXED = "not in index yet";

export const CATALOG: CatalogEntry[] = [
  // Files and folders
  { group: "Files and folders", name: "pwd", usage: "pwd", example: "pwd", does: "Print the current directory.", page: NOT_INDEXED },
  { group: "Files and folders", name: "cd", usage: "cd <dir>", example: "cd /srv/shared", does: "Change directory.", page: NOT_INDEXED },
  { group: "Files and folders", name: "ls", usage: "ls [-l] [-a] [-i] [-d] [dir]", example: "ls -l", does: "List files. -l long format; -i shows inode numbers; -d shows a folder itself.", page: "p.170 (inode, -i)" },
  { group: "Files and folders", name: "mkdir", usage: "mkdir [-p] <dir>", example: "mkdir -p reports/2026", does: "Create directories. -p creates parent folders too.", page: NOT_INDEXED },
  { group: "Files and folders", name: "touch", usage: "touch <file>", example: "touch notes.txt", does: "Create an empty file.", page: NOT_INDEXED },
  { group: "Files and folders", name: "cp", usage: "cp [-r] <src> <dst>", example: "cp -r project backup", does: "Copy files. -r copies folders.", page: NOT_INDEXED },
  { group: "Files and folders", name: "mv", usage: "mv <src> <dst>", example: "mv app.log old.log", does: "Move or rename.", page: NOT_INDEXED },
  { group: "Files and folders", name: "rm", usage: "rm [-r] <path>", example: "rm -r backup", does: "Remove files. -r removes folders.", page: "p.59 (unlink, rm of link target)" },
  { group: "Files and folders", name: "ln", usage: "ln [-s] <target> <link>", example: "ln -s /var/log/secure secure.link", does: "Hard link (same inode) or soft link with -s (points to the path).", page: "pp.57-58" },
  { group: "Files and folders", name: "stat", usage: "stat <file>", example: "stat app.log", does: "Show inode, size, permissions and owner in full.", page: "pp.53, 170" },
  { group: "Files and folders", name: "find", usage: "find <dir> -name <glob> [-type f|d]", example: "find /srv -name 'project'", does: "Search for files by name or type.", page: "pp.183-186" },
  { group: "Files and folders", name: "du", usage: "du [-h] <path>", example: "du -h /root", does: "Disk usage of a folder.", page: "pp.53, 170" },
  { group: "Files and folders", name: "df", usage: "df [-h] [-i]", example: "df -i", does: "Disk free space. -i shows inode use.", page: "p.54 (df -i)" },

  // Text
  { group: "Text and pipes", name: "cat", usage: "cat <file>", example: "cat app.log", does: "Print a file.", page: NOT_INDEXED },
  { group: "Text and pipes", name: "echo", usage: "echo <text>", example: "echo hello > hi.txt", does: "Print text, or redirect it into a file.", page: NOT_INDEXED },
  { group: "Text and pipes", name: "grep", usage: "grep [-i] [-v] <pattern> [file]", example: "grep -i error app.log", does: "Print lines that match. -i ignores case, -v inverts.", page: NOT_INDEXED },
  { group: "Text and pipes", name: "wc", usage: "wc -l | -w | -c", example: "grep ERROR app.log | wc -l", does: "Count lines, words or characters.", page: "p.21 (wc -l), p.169 (wc -c, wc -w)" },
  { group: "Text and pipes", name: "sort", usage: "sort [-r] <file>", example: "sort users.txt", does: "Sort lines. -r reverses.", page: NOT_INDEXED },
  { group: "Text and pipes", name: "uniq", usage: "uniq [-c]", example: "sort users.txt | uniq -c", does: "Remove repeated adjacent lines. -c counts them.", page: NOT_INDEXED },
  { group: "Text and pipes", name: "head", usage: "head [-n N]", example: "head -n 3 app.log", does: "First lines of input.", page: "p.62 (head | tail)" },
  { group: "Text and pipes", name: "tail", usage: "tail [-n N]", example: "tail -n 2 /var/log/secure", does: "Last lines of input.", page: "p.62 (head | tail), p.167" },
  { group: "Text and pipes", name: "cut", usage: "cut -d<char> -f<n>", example: "cut -d: -f1 /etc/passwd", does: "Print selected fields.", page: NOT_INDEXED },

  // Permissions, users and groups
  { group: "Permissions and users", name: "chmod", usage: "chmod [-R] <mode> <path>", example: "chmod -R 770 project", does: "Change permissions. Octal (770) or symbolic (u+x).", page: "pp.163-165 (sudo chmod), p.161 (yum provides /bin/chmod)" },
  { group: "Permissions and users", name: "chmod setgid", usage: "chmod 2770 <dir>", example: "chmod 2770 /srv/shared/project", does: "Set setgid so new files inherit the folder's group.", page: NOT_INDEXED },
  { group: "Permissions and users", name: "chmod sticky", usage: "chmod +t <dir>", example: "chmod +t /tmp", does: "Sticky bit: only the owner can delete a file in the folder.", page: NOT_INDEXED },
  { group: "Permissions and users", name: "chown", usage: "chown [-R] <user>[:group] <path>", example: "chown -R ravi /srv/shared/project", does: "Change the owner. -R applies to everything inside.", page: "p.175 (chown ftp:ftp), p.164" },
  { group: "Permissions and users", name: "chgrp", usage: "chgrp [-R] <group> <path>", example: "chgrp devs project", does: "Change the group.", page: NOT_INDEXED },
  { group: "Permissions and users", name: "useradd", usage: "useradd <user>", example: "useradd asha", does: "Create a user, a matching group and a home folder.", page: "p.191, p.168 (files created at user creation)" },
  { group: "Permissions and users", name: "groupadd", usage: "groupadd <group>", example: "groupadd devs", does: "Create a group.", page: "p.46" },
  { group: "Permissions and users", name: "usermod", usage: "usermod -aG <group> <user>", example: "usermod -aG devs ravi", does: "Add a user to a group without removing other groups.", page: "p.46-47, p.48 (usermod -g), p.169" },
  { group: "Permissions and users", name: "gpasswd", usage: "gpasswd -d <user> <group>", example: "gpasswd -d ravi devs", does: "Remove a user from a group.", page: "p.48, p.169" },
  { group: "Permissions and users", name: "passwd", usage: "passwd -l | -u <user>", example: "passwd -l ravi", does: "Lock (-l) or unlock (-u) a user's password.", page: "p.49, p.170 (locked password check)" },
  { group: "Permissions and users", name: "id", usage: "id [user]", example: "id ravi", does: "Show uid, gid and groups.", page: "p.38, p.47" },
  { group: "Permissions and users", name: "groups", usage: "groups [user]", example: "groups ravi", does: "List the groups a user belongs to.", page: "p.47-48, p.169" },
  { group: "Permissions and users", name: "getent", usage: "getent passwd | group [name]", example: "getent passwd ravi", does: "Read the user or group database.", page: "p.191" },
  { group: "Permissions and users", name: "last", usage: "last [-n N] [user]", example: "last -n 1 ravi", does: "Show the most recent logins.", page: "pp.21, 23, 167" },
  { group: "Permissions and users", name: "who", usage: "who", example: "who", does: "Show who is logged in now. The runlevel view (who -r) is not simulated.", page: "p.167 (who -r)" },
  { group: "Permissions and users", name: "history", usage: "history", example: "history", does: "List the commands you ran in this session.", page: NOT_INDEXED },

  // Archives
  { group: "Archives", name: "tar", usage: "tar -cvf <out.tar> <dir> | -tvf <file> | -xvf <file>", example: "tar -cvf li.tar aritdir", does: "Create, list or extract a tar archive.", page: "pp.51-52" },
  { group: "Archives", name: "gzip", usage: "gzip <file>", example: "gzip yy", does: "Compress a file to file.gz and remove the original.", page: "pp.51, 67" },
  { group: "Archives", name: "gunzip", usage: "gunzip <file.gz>", example: "gunzip yy.gz", does: "Decompress a .gz file back to plain text.", page: "pp.51, 67" },
  { group: "Archives", name: "zcat", usage: "zcat <file.gz>", example: "zcat yy.gz", does: "Read a .gz file without decompressing it. For gzip only.", page: "p.67 (the notes use zcat on a zip, which is wrong)" },
  { group: "Archives", name: "zip", usage: "zip <out.zip> <files>", example: "zip guru.zip yy", does: "Create a zip archive. The original stays.", page: "pp.50, 67" },
  { group: "Archives", name: "unzip", usage: "unzip -l <file.zip> | unzip -p <file.zip> <name>", example: "unzip -l guru.zip", does: "List a zip's contents, or print one file, without extracting.", page: "pp.50, 67-68" },

  // Processes and system
  { group: "Processes and system", name: "ps", usage: "ps -eaf", example: "ps -eaf | grep sshd", does: "List running processes.", page: "p.4" },
  { group: "Processes and system", name: "kill", usage: "kill [-9] <pid>", example: "kill -9 2388", does: "Send a signal. -9 ends a process at once. Only the owner or root can signal it.", page: "pp.4, 61" },
  { group: "Processes and system", name: "pkill", usage: "pkill <name>", example: "pkill sleep", does: "Kill processes by name.", page: "pp.4, 61" },
  { group: "Processes and system", name: "uptime", usage: "uptime", example: "uptime", does: "Show time, uptime and load averages.", page: "p.2, p.24" },
  { group: "Processes and system", name: "date", usage: "date", example: "date", does: "Show the current date and time.", page: "p.2" },
  { group: "Processes and system", name: "uname", usage: "uname [-r | -a]", example: "uname -r", does: "Show the kernel version.", page: NOT_INDEXED },
  { group: "Processes and system", name: "hostname", usage: "hostname", example: "hostname", does: "Show the machine name.", page: NOT_INDEXED },
  { group: "Processes and system", name: "which", usage: "which <command>", example: "which ls", does: "Show where a command lives.", page: NOT_INDEXED },
  { group: "Processes and system", name: "export", usage: "export NAME=value", example: "export PATH=$PATH:/opt/tools", does: "Set an environment variable for the session.", page: NOT_INDEXED },
  { group: "Processes and system", name: "echo $?", usage: "echo $?", example: "echo $?", does: "Show the exit status of the last command. 0 means success. Run a failing command such as ls nowhere first.", page: "p.62" },
];

export const GROUPS = Array.from(new Set(CATALOG.map((c) => c.group)));
