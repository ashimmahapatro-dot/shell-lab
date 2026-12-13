import { anyOrder, choice, run, tf, typed, type Question } from "./types";

export const security: Question[] = [
  choice("security", "p.173", "Which command shows the current SELinux mode?", ["getenforce", "setenforce", "sestatus -m", "selinux"], 0, "getenforce prints Enforcing, Permissive or Disabled."),
  choice("security", "p.173", "What does setenforce 0 do?", ["Disables SELinux for good", "Sets Permissive until the next reboot", "Sets Enforcing", "Deletes the policy"], 1, "The change is lost at reboot. Set SELINUX= in /etc/selinux/config to keep it."),
  choice("security", "p.173", "Which file sets the SELinux mode permanently?", ["/etc/selinux/config", "/etc/sysconfig/iptables", "/etc/fstab", "/etc/sudoers"], 0, "Not covered in the notes. /etc/selinux/config holds SELINUX=enforcing|permissive|disabled."),
  choice("security", "p.171", "What is the difference between Enforcing and Permissive?", ["Enforcing blocks and logs; Permissive only logs", "Permissive blocks; Enforcing only logs", "Both block", "Neither logs"], 0, "The notes describe the modes differently. Enforcing blocks policy violations; Permissive allows them but logs them."),
  choice("security", "p.171", "Which firewall service does RHEL 9 use by default?", ["iptables", "firewalld", "ufw", "pf"], 1, "The notes stop iptables. On RHEL 9 the default is firewalld, managed with firewall-cmd."),
  choice("security", "p.118", "SSH keys are in place but SSH still asks for a password, and the permissions are right. What can fix it?", ["restorecon -Rv ~/.ssh", "setenforce 1", "chmod 777 ~/.ssh", "rm ~/.ssh"], 0, "restorecon resets the SELinux labels on ~/.ssh."),
  tf("security", "p.171", "SELinux is an application-level tool.", false, "SELinux is mandatory access control in the kernel."),
  tf("security", "p.173, p.179", "service iptables stop stops the firewall on a default RHEL 9 server.", false, "RHEL 9 runs firewalld. Use systemctl stop firewalld in a lab, or open the service with firewall-cmd."),
  run("security", "p.173", "Print the current SELinux mode.", "get...", "getenforce", (o) => /^(Enforcing|Permissive|Disabled)$/.test(o.trim()), "getenforce prints one word."),
  typed("security", "p.173", "Set SELinux to Permissive until the next reboot.", "setenforce and a number.", "setenforce 0", [/^setenforce (0|permissive)$/i], "setenforce 0 is Permissive; setenforce 1 is Enforcing."),
  typed("security", "p.171", "Allow FTP through firewalld permanently.", "firewall-cmd with --permanent and --add-service.", "firewall-cmd --permanent --add-service=ftp", [anyOrder("firewall-cmd", "--permanent", "--add-service=ftp")], "--permanent keeps the rule after reload or reboot. Run firewall-cmd --reload to apply it now."),
  typed("security", "p.171", "Apply the permanent firewalld rules now.", "firewall-cmd --...", "firewall-cmd --reload", [/^firewall-cmd --reload$/], "--reload loads the permanent rules into the running firewall."),
];
