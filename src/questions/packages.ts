import { anyOrder, choice, fileText, lastLine, modeOf, run, tf, typed, type Question } from "./types";

/* packages questions. Each cites a notes page from the research index. */
export const packages: Question[] = [
  {
    type: "choice",
    topic: "packages",
    question: "Which tool resolves package dependencies when installing?",
    options: ["yum", "rpm -ivh", "rpm -qf"],
    answer: 0,
    explain: "yum resolves dependencies from repositories. rpm -ivh installs one file and fails on missing dependencies.",
    page: "p.157-160",
  },
  {
    type: "choice",
    topic: "packages",
    question: "Which command finds the package that owns a command?",
    options: ["rpm -qf /path/to/command", "rpm -ivh", "yum update"],
    answer: 0,
    explain: "rpm -qf shows the package that owns a file.",
    page: "p.156",
  },
  {
    type: "truefalse",
    topic: "packages",
    question: "rpm -ivh resolves package dependencies automatically.",
    answer: false,
    explain: "False. rpm installs a single package file and reports failed dependencies. yum resolves them.",
    page: "p.157-160",
  },
  choice("packages", "p.155", "What does rpm -qi finger show?", ["Details of the installed package", "Its files", "Its dependencies", "It installs it"], 0, "-q query, -i information."),
  choice("packages", "p.155", "Which command lists the files of an installed package?", ["rpm -ql finger", "rpm -qi finger", "yum list finger", "rpm -e finger"], 0, "-l lists files. The notes do not show -ql."),
  choice("packages", "p.158", "Which command shows what a package file needs?", ["rpm -qpR pkg.rpm", "rpm -ivh pkg.rpm", "rpm -qf pkg.rpm", "yum clean pkg.rpm"], 0, "-p reads the file, -R lists requirements."),
  choice("packages", "p.161", "How do you update everything except finger?", ["yum update -x finger", "yum update finger", "yum remove finger", "rpm -U finger"], 0, "-x excludes a package."),
  choice("packages", "p.161", "Which yum command finds which package provides /bin/chmod?", ["yum provides /bin/chmod", "yum search chmod -f", "yum info /bin/chmod", "rpm -ivh chmod"], 0, "rpm -qf does the same for installed files."),
  choice("packages", "p.158-159", "In a .repo file for a mounted ISO, what does baseurl point to?", ["file:// and the mount folder", "http://localhost", "/etc/yum", "The .iso file name"], 0, "Then run yum clean all and yum repolist."),
  choice("packages", "p.160", "What does -y mean in yum install -y?", ["Answer yes to every prompt", "Force", "Year", "Skip dependencies"], 0, "The notes say 'forceable'. It means assume yes."),
  choice("packages", "p.153", "What is rpm?", ["The package tool; .rpm is the package file extension", "Only a file extension", "A repository", "A service"], 0, "The notes call rpm the setup file extension."),
  choice("packages", "p.158", "What does gpgcheck=0 in a repo file do?", ["Turns off package signature checks", "Speeds up yum", "Enables the repo", "Deletes keys"], 0, "Fine in a lab. Use gpgcheck=1 on real servers."),
  typed("packages", "p.156", "Find which installed package owns /usr/bin/free.", "rpm -q with f.", "rpm -qf /usr/bin/free", [/^rpm -qf \/usr\/bin\/free$/], "rpm -qf prints the package name."),
  typed("packages", "p.160", "Install finger with yum, answering yes to every prompt.", "yum install with -y.", "yum install -y finger", [/^(yum|dnf) install -y finger$/, /^(yum|dnf) -y install finger$/], "yum resolves the dependencies."),
  typed("packages", "p.157", "Install the file finger.rpm with rpm, verbose, with hash marks.", "rpm -ivh <file>", "rpm -ivh finger.rpm", [/^rpm -(ivh|ihv|vih|vhi|hiv|hvi) finger\.rpm$/], "rpm does not fetch missing dependencies."),
  typed("packages", "p.159", "List the configured repositories.", "yum repo...", "yum repolist", [/^(yum|dnf) repolist( all)?$/], "Run yum clean all first after editing a .repo file."),
];
