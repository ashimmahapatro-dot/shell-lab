import type { Node, VirtualFs } from "./fs";

/** Marker for gzip-compressed content in this lab. Real gzip is binary; this is the lab's stand-in. */
export const GZIP_MARK = "\u001f\u008bGZ:";

export type ArchiveEntry = { path: string; kind: "file" | "dir"; content: string };
export const ARCHIVE_MARK = "LABARCHIVE1:";

/** Flatten a node tree into archive entries, paths relative to the given root path. */
export function collect(fs: VirtualFs, path: string, node: Node, prefix = ""): ArchiveEntry[] {
  const name = prefix || path;
  if (node.type === "file") return [{ path: name, kind: "file", content: node.content }];
  if (node.type === "link") return [{ path: name, kind: "file", content: "" }];
  const entries: ArchiveEntry[] = [{ path: name + "/", kind: "dir", content: "" }];
  for (const child of fs.entryNames(node)) {
    entries.push(...collect(fs, path, node.children[child], `${name}/${child}`));
  }
  return entries;
}

export function encodeArchive(entries: ArchiveEntry[]): string {
  return ARCHIVE_MARK + JSON.stringify(entries);
}

export function decodeArchive(content: string): ArchiveEntry[] | null {
  if (!content.startsWith(ARCHIVE_MARK)) return null;
  try {
    return JSON.parse(content.slice(ARCHIVE_MARK.length)) as ArchiveEntry[];
  } catch {
    return null;
  }
}

export function isGzip(content: string): boolean {
  return content.startsWith(GZIP_MARK);
}

export function gunzipText(content: string): string {
  return content.slice(GZIP_MARK.length);
}
