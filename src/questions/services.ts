import { choice, run, tf, typed, type Question } from "./types";

export const services: Question[] = [
  choice("services", "p.59, p.63", "On RHEL 9, which command shows the status of crond?", ["chkconfig crond", "systemctl status crond", "service --list crond", "crond -s"], 1, "The notes use service crond status. On RHEL 9 service is a wrapper; systemctl is the real tool."),
  choice("services", "p.63-64", "On RHEL 9, which command makes crond start at boot?", ["chkconfig crond on", "systemctl start crond", "systemctl enable crond", "service crond boot"], 2, "enable sets it to start at boot. start only starts it now. chkconfig is the RHEL 6 way shown in the notes."),
  choice("services", "p.63", "Which tool do the notes use to set services on or off at boot (RHEL 6)?", ["chkconfig", "systemctl", "service", "init"], 0, "chkconfig crond on|off and chkconfig --list. RHEL 9 uses systemctl enable|disable."),
  choice("services", "p.29", "What is the order of the cron time fields?", ["min hour dom month dow", "min hour dom dow month", "hour min month dom dow", "dow month dom hour min"], 0, "minute, hour, day of month, month, day of week. The notes list month after day of week, which is wrong."),
  choice("services", "p.29", "Which log shows cron activity?", ["/var/log/messages", "/var/log/cron", "/var/log/secure", "/var/log/boot.log"], 1, "/var/log/cron records cron jobs."),
  choice("services", "p.29", "Which log shows mail delivery?", ["/var/log/maillog", "/var/log/mail.txt", "/var/log/secure", "/var/spool/mail"], 0, "Mail delivery is logged in /var/log/maillog."),
  choice("services", "p.29", "In mailx, which option adds an attachment?", ["-c", "-b", "-a", "-s"], 2, "-s subject, -c cc, -b bcc, -a attachment."),
  choice("services", "p.63-64", "On RHEL 9, what does chkconfig --list show?", ["Every systemd service", "Only old SysV services", "Running processes", "Open ports"], 1, "Native systemd services are not in the list. Use systemctl list-unit-files."),
  tf("services", "p.64", "A service stopped with service stop stays stopped after a reboot, even when it is enabled.", false, "stop lasts until reboot. An enabled service starts again at boot. Disable it to stop that."),
  run("services", "p.63-64", "Stop crond from starting at boot (RHEL 9 form).", "The opposite of enable.", "systemctl disable crond", (_o, sh) => !sh.enabled.has("crond"), "systemctl disable crond removes it from boot. It keeps running until stopped or rebooted."),
  run("services", "p.63-64", "Check whether crond is enabled at boot. The command should print enabled or disabled.", "systemctl is-...", "systemctl is-enabled crond", (o) => o.trim() === "enabled", "systemctl is-enabled prints enabled or disabled."),
  typed("services", "p.63-64", "Restart the sshd service, using the RHEL 9 command.", "systemctl, then the action, then the service.", "systemctl restart sshd", [/^systemctl restart sshd(\.service)?$/], "systemctl restart sshd. The notes' service sshd restart still works through the wrapper."),
  typed("services", "p.63-64", "Enable crond at boot and start it now, in one command.", "enable has an option to start it too.", "systemctl enable --now crond", [/^systemctl enable --now crond(\.service)?$/, /^systemctl --now enable crond(\.service)?$/], "--now with enable also starts the service."),
];
