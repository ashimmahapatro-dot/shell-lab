export type FileNode = {
  type: "file";
  content: string;
  owner: string;
  group: string;
  mode: number;
};

export type DirNode = {
  type: "dir";
  children: Record<string, Node>;
  owner: string;
  group: string;
  mode: number;
};

export type Node = FileNode | DirNode;

export class VirtualFs {
  root: DirNode;
  cwd: string;
  home: string;

  constructor(root: DirNode, home: string) {
    this.root = root;
    this.home = home;
    this.cwd = home;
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

  lookup(path: string): Node | null {
    const abs = this.normalize(path);
    if (abs === "/") return this.root;
    let node: Node = this.root;
    for (const part of abs.split("/").slice(1)) {
      if (node.type !== "dir") return null;
      const next: Node | undefined = node.children[part];
      if (!next) return null;
      node = next;
    }
    return node;
  }

  parentOf(path: string): { parent: DirNode; name: string } | null {
    const abs = this.normalize(path);
    const idx = abs.lastIndexOf("/");
    const parentPath = idx === 0 ? "/" : abs.slice(0, idx);
    const name = abs.slice(idx + 1);
    const parent = this.lookup(parentPath);
    if (!parent || parent.type !== "dir") return null;
    return { parent, name };
  }

  writeFile(path: string, content: string, append = false): string | null {
    const target = this.parentOf(path);
    if (!target) return `${path}: No such file or directory`;
    const existing = target.parent.children[target.name];
    if (existing && existing.type === "dir") return `${path}: Is a directory`;
    if (existing && existing.type === "file") {
      existing.content = append ? existing.content + content : content;
      return null;
    }
    target.parent.children[target.name] = {
      type: "file",
      content,
      owner: "student",
      group: "student",
      mode: 0o644,
    };
    return null;
  }
}
