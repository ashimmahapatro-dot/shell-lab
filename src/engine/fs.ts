/** One named ACL entry, as setfacl -m u:ravi:rw- or g:devs:r-- sets it. */
export type AclEntry = { kind: "user" | "group"; name: string; perms: string };

type Meta = {
  owner: string;
  group: string;
  mode: number;
  ino: number;
  /** Named ACL entries. ls -l shows "+" when there are any. */
  acl?: AclEntry[];
  /** chattr attributes: "i" immutable, "a" append-only. */
  attrs?: string;
};

export type FileNode = Meta & { type: "file"; content: string };
export type DirNode = Meta & { type: "dir"; children: Record<string, Node> };
export type LinkNode = Meta & { type: "link"; target: string };
export type Node = FileNode | DirNode | LinkNode;

const MAX_LINK_DEPTH = 8;

export class VirtualFs {
  root: DirNode;
  cwd: string;
  home: string;
  private nextIno: number;

  constructor(root: DirNode, home: string, nextIno = 2000) {
    this.root = root;
    this.home = home;
    this.cwd = home;
    this.nextIno = nextIno;
  }

  newIno(): number {
    return this.nextIno++;
  }

  normalize(path: string): string {
    const abs = path.startsWith("/") ? path : `${this.cwd}/${path}`;
    const parts: string[] = [];
    for (const part of abs.split("/")) {
      if (part === "" || part === ".") continue;
      if (part === "..") parts.pop();
      else parts.push(part);
    }
    return "/" + parts.join("/");
  }

  /** Find a node. Symlinks are followed, unless follow is false for the last part. */
  lookup(path: string, follow = true, depth = 0): Node | null {
    if (depth > MAX_LINK_DEPTH) return null;
    const abs = this.normalize(path);
    if (abs === "/") return this.root;
    const parts = abs.split("/").slice(1);
    let node: Node = this.root;
    for (let i = 0; i < parts.length; i++) {
      if (node.type === "link") {
        const resolved = this.lookup(node.target, true, depth + 1);
        if (!resolved) return null;
        node = resolved;
      }
      if (node.type !== "dir") return null;
      const next: Node | undefined = node.children[parts[i]];
      if (!next) return null;
      node = next;
    }
    if (follow && node.type === "link") return this.lookup(node.target, true, depth + 1);
    return node;
  }

  /** Parent directory and entry name for a path, or null if the parent is missing. */
  parentOf(path: string): { parent: DirNode; name: string } | null {
    const abs = this.normalize(path);
    if (abs === "/") return null;
    const idx = abs.lastIndexOf("/");
    const parentPath = idx === 0 ? "/" : abs.slice(0, idx);
    const name = abs.slice(idx + 1);
    const parent = this.lookup(parentPath);
    if (!parent || parent.type !== "dir") return null;
    return { parent, name };
  }

  entryNames(node: DirNode): string[] {
    return Object.keys(node.children).sort();
  }

  /** Create or overwrite a file. Returns an error message or null. */
  writeFile(
    path: string,
    content: string,
    opts: { append?: boolean; owner?: string; group?: string; mode?: number } = {},
  ): string | null {
    const existing = this.lookup(path);
    if (existing && existing.type === "dir") return `${path}: Is a directory`;
    // /dev/null swallows everything written to it.
    if (this.normalize(path) === "/dev/null") return null;
    if (existing && existing.type === "file") {
      // chattr +i blocks every write; chattr +a allows only appending (notes p.109-110).
      if (existing.attrs?.includes("i")) return `${path}: Operation not permitted`;
      if (existing.attrs?.includes("a") && !opts.append) return `${path}: Operation not permitted`;
      existing.content = opts.append ? existing.content + content : content;
      return null;
    }
    const target = this.parentOf(path);
    if (!target) return `${path}: No such file or directory`;
    target.parent.children[target.name] = {
      type: "file",
      content,
      owner: opts.owner ?? "root",
      group: opts.group ?? "root",
      mode: opts.mode ?? 0o644,
      ino: this.newIno(),
    };
    return null;
  }

  mkdir(path: string, owner = "root", group = "root", mode = 0o755): string | null {
    const target = this.parentOf(path);
    if (!target) return `mkdir: cannot create directory '${path}': No such file or directory`;
    if (target.parent.children[target.name]) return `mkdir: cannot create directory '${path}': File exists`;
    target.parent.children[target.name] = { type: "dir", children: {}, owner, group, mode, ino: this.newIno() };
    return null;
  }

  /** Create any missing directories along the path (mkdir -p). */
  mkdirp(path: string, owner = "root", group = "root"): void {
    const abs = this.normalize(path);
    let acc = "";
    for (const part of abs.split("/").slice(1)) {
      acc += "/" + part;
      if (!this.lookup(acc)) this.mkdir(acc, owner, group);
    }
  }

  remove(path: string): Node | null {
    const target = this.parentOf(path);
    if (!target) return null;
    const node = target.parent.children[target.name];
    if (!node) return null;
    delete target.parent.children[target.name];
    return node;
  }

  /** Insert an existing node object (keeps its inode, used by mv and ln). */
  insert(path: string, node: Node): string | null {
    const target = this.parentOf(path);
    if (!target) return `${path}: No such file or directory`;
    if (target.parent.children[target.name]) return `${path}: File exists`;
    target.parent.children[target.name] = node;
    return null;
  }

  makeLink(path: string, targetAbs: string): string | null {
    const target = this.parentOf(path);
    if (!target) return `${path}: No such file or directory`;
    if (target.parent.children[target.name]) return `ln: failed to create symbolic link '${path}': File exists`;
    target.parent.children[target.name] = {
      type: "link",
      target: targetAbs,
      owner: "root",
      group: "root",
      mode: 0o777,
      ino: this.newIno(),
    };
    return null;
  }

  /** Total size in bytes of a node, including all children. */
  sizeOf(node: Node): number {
    if (node.type === "file") return node.content.length;
    if (node.type === "link") return node.target.length;
    return Object.values(node.children).reduce((sum, child) => sum + this.sizeOf(child), 0) + 4096;
  }

  /** Count every inode in the tree, used by df -i. */
  countInodes(node: Node = this.root): number {
    if (node.type !== "dir") return 1;
    return 1 + Object.values(node.children).reduce((sum, child) => sum + this.countInodes(child), 0);
  }
}
