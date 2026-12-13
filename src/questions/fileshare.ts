import { choice, tf, typed, type Question } from "./types";

export const fileshare: Question[] = [
  choice("fileshare", "p.171", "Which port does FTP (vsftpd) use?", ["21", "22", "80", "2049"], 0, "FTP control uses port 21. SSH, and SFTP, use 22."),
  choice("fileshare", "p.171", "Where is the vsftpd configuration file?", ["/etc/vsftpd/vsftpd.conf", "/etc/vsftpd/conf/vsftpd.conf", "/etc/ftp.conf", "/var/ftp/vsftpd.conf"], 0, "The notes write /etc/vsftpd/conf/vsftpd.conf. The real path is /etc/vsftpd/vsftpd.conf."),
  choice("fileshare", "p.172", "Where do files go so that anonymous FTP users can download them?", ["/var/ftp/pub", "/home/ftp", "/srv/ftp", "/tmp/ftp"], 0, "Anonymous users see /var/ftp; shared files go in /var/ftp/pub."),
  choice("fileshare", "p.173-174", "A client gets 'connection refused' to the FTP server. What is the first thing to check?", ["vsftpd is not started on the server", "The client has no home folder", "The file is too big", "SELinux is disabled"], 0, "Start it: systemctl start vsftpd (the notes use service vsftpd start)."),
  choice("fileshare", "p.174-175", "Which vsftpd setting allows anonymous upload?", ["anon_upload_enable=YES", "anonymous_enable=NO", "local_enable=YES", "upload=on"], 0, "anon_upload_enable=YES, together with write_enable=YES. With SELinux enforcing, a boolean and a label are also needed."),
  choice("fileshare", "p.180", "Which port does NFS use?", ["21", "111", "2049", "445"], 2, "NFS uses 2049. rpcbind uses 111."),
  choice("fileshare", "p.180", "Which file lists the folders shared by NFS?", ["/etc/exports", "/etc/nfs.conf", "/etc/fstab", "/etc/shares"], 0, "Each line in /etc/exports is a folder and who may mount it."),
  choice("fileshare", "p.182", "After editing /etc/exports, which command applies the change?", ["exportfs -rv", "mount -a", "nfs reload", "systemctl daemon-reload"], 0, "exportfs -rv re-exports every entry and shows them."),
  choice("fileshare", "p.180", "What does sync mean in /etc/exports?", ["The server writes data to disk before it replies", "Two servers copy each other", "Clients sync their clocks", "Files are copied every hour"], 0, "The notes say 'to sync both servers'. That is wrong."),
  choice("fileshare", "p.182", "What does the default root_squash option do?", ["Root on the client is treated as nobody on the server", "Root gets full access", "Root cannot mount", "The share is read-only"], 0, "root_squash stops a client's root from acting as root on the server."),
  tf("fileshare", "p.171", "FTP is also called SFTP.", false, "SFTP runs over SSH on port 22. It is not vsftpd."),
  typed("fileshare", "p.182", "Mount the NFS share 192.168.1.20:/share on /mnt/nfs.", "mount <server>:<folder> <mount point>", "mount 192.168.1.20:/share /mnt/nfs", [/^mount (-t nfs )?192\.168\.1\.20:\/share\/? \/mnt\/nfs\/?$/], "mount server:/folder /local-folder mounts an NFS share."),
  typed("fileshare", "p.173", "Start the vsftpd service, using the RHEL 9 command.", "systemctl start ...", "systemctl start vsftpd", [/^systemctl start vsftpd(\.service)?$/], "systemctl start vsftpd. The notes use service vsftpd start."),
];
