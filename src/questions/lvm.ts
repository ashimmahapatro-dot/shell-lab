import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* lvm questions. Each cites a notes page from the research index. */
export const lvm: Question[] = [
  {
    type: "choice",
    topic: "lvm",
    question: "What is the correct order of the LVM steps?",
    options: [
      "pvcreate, vgcreate, lvcreate, mkfs",
      "mkfs, lvcreate, pvcreate, vgcreate",
      "vgcreate, pvcreate, lvcreate, mkfs",
    ],
    answer: 0,
    explain: "Make physical volumes, then a volume group, then logical volumes, then the filesystem.",
    page: "p.141-143",
  },
  {
    type: "choice",
    topic: "lvm",
    question: "Which command adds a physical volume to a volume group?",
    options: ["vgextend", "lvextend", "pvs"],
    answer: 0,
    explain: "vgextend adds a physical volume to a volume group. lvextend grows a logical volume.",
    page: "p.147",
  },
  choice("lvm", "p.140", "In LVM, what is a PV, a VG and an LV?", ["Disk or partition; pool of PVs; the volume you format and mount", "Partition; volume; group", "Process; virtual; link", "Primary; virtual; logical"], 0, "PV physical volume, VG volume group, LV logical volume."),
  choice("lvm", "p.141", "Why use LVM instead of a normal partition?", ["An LV can grow by adding disks to its VG", "It is faster", "It needs no filesystem", "It cannot be full"], 0, "A normal partition cannot grow past its disk."),
  choice("lvm", "p.144, p.148", "After lvextend, df -h still shows the old size. Why?", ["The filesystem was not resized", "The VG is full", "A reboot is needed", "df is broken"], 0, "Run resize2fs (ext4) or xfs_growfs (XFS), or use lvextend -r."),
  choice("lvm", "p.144", "Which command grows an XFS filesystem?", ["xfs_growfs <mount point>", "resize2fs", "e2fsck", "mkfs.xfs"], 0, "resize2fs is for ext filesystems only."),
  choice("lvm", "p.149", "In /etc/fstab, what are fields 5 and 6?", ["dump, then fsck pass", "fsck pass, then dump", "options, then type", "UUID, then size"], 0, "The notes list them the wrong way round."),
  choice("lvm", "p.149-150", "How do you check an ext4 filesystem safely?", ["Unmount it, then e2fsck -f", "e2fsck while mounted", "mkfs again", "fsck -r /"], 0, "Never check a mounted filesystem."),
  tf("lvm", "p.140", "An XFS filesystem can be shrunk.", false, "XFS can only grow. ext4 can shrink, offline."),
  typed("lvm", "p.142", "Make /dev/sdb2 an LVM physical volume.", "pv + create", "pvcreate /dev/sdb2", [/^pvcreate \/dev\/sdb2$/], "Check with pvs."),
  typed("lvm", "p.142", "Create the volume group vg-feb18 from /dev/sdb2.", "vgcreate <name> <pv>", "vgcreate vg-feb18 /dev/sdb2", [/^vgcreate vg-feb18 \/dev\/sdb2$/], "Check with vgs."),
  typed("lvm", "p.142", "Create a 1G logical volume named lvm-feb18 in vg-feb18.", "lvcreate -L <size> -n <name> <vg>", "lvcreate -L 1G -n lvm-feb18 vg-feb18", [anyOrder("lvcreate", "-L 1G", "-n lvm-feb18", "vg-feb18")], "-L size, -n name, then the VG."),
  typed("lvm", "p.147", "Add /dev/sdb3 to the volume group vg-feb18.", "vg + extend", "vgextend vg-feb18 /dev/sdb3", [/^vgextend vg-feb18 \/dev\/sdb3$/], "The notes call this 'converting PV to VG'. It adds a PV to a VG."),
  typed("lvm", "p.148", "Grow /dev/vg-feb18/lvm-feb18 to use all free space in its VG.", "lvextend -l with a percent.", "lvextend -l 100%FREE /dev/vg-feb18/lvm-feb18", [/^lvextend -l \+?100%FREE \/dev\/vg-feb18\/lvm-feb18$/], "Then grow the filesystem."),
  typed("lvm", "p.148", "Grow the ext4 filesystem on /dev/vg-feb18/lvm-feb18 to fill the LV.", "resize2fs <device>", "resize2fs /dev/vg-feb18/lvm-feb18", [/^resize2fs \/dev\/vg-feb18\/lvm-feb18$/], "For XFS use xfs_growfs on the mount point."),
];
