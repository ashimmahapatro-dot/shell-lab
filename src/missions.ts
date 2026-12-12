import type { VirtualFs } from "./engine/fs";

export type Mission = {
  id: string;
  title: string;
  brief: string;
  hint: string;
  check: (fs: VirtualFs) => boolean;
};

const read = (fs: VirtualFs, path: string): string | null => {
  const node = fs.lookup(path);
  return node && node.type === "file" ? node.content : null;
};

export const missions: Mission[] = [
  {
    id: "count-errors",
    title: "Count the errors",
    brief:
      "Count how many lines in app.log contain ERROR, and save only that number to errors.txt in your home folder.",
    hint: "grep ERROR app.log | wc -l > errors.txt",
    check: (fs) => (read(fs, "/home/student/errors.txt") ?? "").trim() === "3",
  },
  {
    id: "unique-users",
    title: "Unique users",
    brief:
      "Create a sorted list of unique names from users.txt, and save it to unique.txt in your home folder.",
    hint: "sort users.txt | uniq > unique.txt",
    check: (fs) => (read(fs, "/home/student/unique.txt") ?? "").trim() === "asha\ndev\nravi",
  },
];
