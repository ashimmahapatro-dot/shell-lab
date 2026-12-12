export type User = {
  name: string;
  uid: number;
  gid: number;
  home: string;
  locked: boolean;
};

export type Group = {
  name: string;
  gid: number;
  members: string[];
};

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

  addUser(name: string, uid: number, gid: number, home: string): User {
    const u: User = { name, uid, gid, home, locked: false };
    this.users[name] = u;
    return u;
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
