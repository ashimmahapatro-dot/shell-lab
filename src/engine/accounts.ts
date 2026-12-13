export type User = {
  name: string;
  uid: number;
  gid: number;
  home: string;
  locked: boolean;
  /** Login shell, field 7 of /etc/passwd. */
  shell: string;
  /** Comment (GECOS), field 5 of /etc/passwd. */
  comment: string;
  /** false until passwd sets a password; /etc/shadow then shows !! (notes p.27). */
  hasPassword: boolean;
  /** Account expiry date as YYYY-MM-DD, or "" for never (chage -E). */
  expires: string;
  /** Maximum password age in days (chage -M). 99999 means never. */
  maxDays: number;
};

export type Group = {
  name: string;
  gid: number;
  members: string[];
};

/** Days since 1970-01-01 for a YYYY-MM-DD date, as /etc/shadow stores it. */
function daysSinceEpoch(date: string): number {
  return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
}

/** A simple /etc/passwd and /etc/group model for the lab. */
export class Accounts {
  users: Record<string, User> = {};
  groups: Record<string, Group> = {};

  constructor() {
    this.addGroup("root", 0);
    this.addUser("root", 0, 0, "/root");
  }

  addGroup(name: string, gid: number): Group {
    const g: Group = { name, gid, members: [] };
    this.groups[name] = g;
    return g;
  }

  addUser(name: string, uid: number, gid: number, home: string, shell = "/bin/bash"): User {
    const u: User = { name, uid, gid, home, locked: false, shell, comment: "", hasPassword: false, expires: "", maxDays: 99999 };
    this.users[name] = u;
    return u;
  }

  /** /etc/passwd text, one line per user: name:x:uid:gid:comment:home:shell. */
  passwdText(): string {
    return Object.values(this.users)
      .sort((a, b) => a.uid - b.uid)
      .map((u) => `${u.name}:x:${u.uid}:${u.gid}:${u.comment}:${u.home}:${u.shell}`)
      .join("\n") + "\n";
  }

  /** /etc/group text: name:x:gid:members. */
  groupText(): string {
    return Object.values(this.groups)
      .sort((a, b) => a.gid - b.gid)
      .map((g) => `${g.name}:x:${g.gid}:${g.members.join(",")}`)
      .join("\n") + "\n";
  }

  /**
   * /etc/shadow text. The lab stores no passwords, so a set password shows a
   * placeholder instead of a hash. !! = no password set; a leading ! = locked.
   */
  shadowText(): string {
    return Object.values(this.users)
      .sort((a, b) => a.uid - b.uid)
      .map((u) => {
        const pw = u.hasPassword ? "$6$(hash-not-stored-in-lab)" : "!!";
        const field = u.locked ? `!${pw}` : pw;
        return `${u.name}:${field}:20423:0:${u.maxDays}:7::${u.expires ? daysSinceEpoch(u.expires) : ""}:`;
      })
      .join("\n") + "\n";
  }

  nextUid(): number {
    const used = Object.values(this.users).map((u) => u.uid);
    return Math.max(1000, ...used) + 1;
  }

  nextGid(): number {
    const used = Object.values(this.groups).map((g) => g.gid);
    return Math.max(1000, ...used) + 1;
  }

  groupNameById(gid: number): string {
    return Object.values(this.groups).find((g) => g.gid === gid)?.name ?? String(gid);
  }

  /** All group names a user belongs to: their primary group and any group they are a member of. */
  groupsOf(user: string): string[] {
    const u = this.users[user];
    if (!u) return [];
    const primary = this.groupNameById(u.gid);
    const extra = Object.values(this.groups)
      .filter((g) => g.members.includes(user) && g.name !== primary)
      .map((g) => g.name);
    return [primary, ...extra];
  }
}

export type Process = { pid: number; user: string; command: string };
