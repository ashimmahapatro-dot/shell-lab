import { choice, run, tf, type Question } from "./types";

const lines = (o: string) => o.trim().split("\n").map((l) => l.trim());

export const sorting: Question[] = [
  choice("sorting", "p.22", "Which command sorts a file and removes duplicate lines in one step?", ["uniq file", "sort -u file", "sort -r file", "sort -n file"], 1, "sort -u keeps one copy of each line. The notes use sort | uniq, which gives the same result."),
  choice("sorting", "p.22", "Why do you sort before running uniq?", ["uniq only removes duplicates that are next to each other", "uniq needs sorted input to start", "sort makes uniq faster", "There is no reason"], 0, "uniq compares each line with the one before it. Sorting puts equal lines together."),
  choice("sorting", "p.22, p.100", "Which command shows only the lines that appear more than once?", ["sort file | uniq -c", "sort file | uniq -d", "uniq -u file", "sort -u file"], 1, "uniq -d prints one copy of each duplicated line."),
  choice("sorting", "p.22", "Which command shows how many times each line appears?", ["sort file | uniq -c", "wc -l file", "sort -c file", "uniq -d file"], 0, "uniq -c puts the count in front of each line."),
  choice("sorting", "p.22-23", "Which option sorts lines as numbers, so 2 comes before 10?", ["-r", "-u", "-n", "-k"], 2, "Without -n, sort compares text, so 10 comes before 2."),
  choice("sorting", "p.23", "Which command sorts by column 2 as numbers, largest first?", ["sort -k2 -nr file", "sort -2 -n file", "sort -r file", "sort -k1 -n file"], 0, "-k2 picks column 2, -n compares numbers, -r reverses."),
  choice("sorting", "p.53", "Which command lists the 10 biggest items in a folder, sizes in KB?", ["du -sk * | sort -k1 -nr | head", "du -sh * | sort", "ls -lS | tail", "df -h | head"], 0, "The notes use du -sh, but sort -n cannot order values like 1.2M and 300K. du -sk gives plain KB numbers."),
  tf("sorting", "p.22", "sort changes the original file.", false, "sort prints the sorted lines. The file stays as it was unless you redirect the output."),
  tf("sorting", "p.53", "sort -n orders du -sh sizes such as 1.2M and 300K correctly.", false, "sort -n reads only the number, so 300K looks bigger than 1.2M. Use du -sk, or sort -h."),
  run("sorting", "p.22", "Print users.txt sorted, with each name only once.", "sort has an option for unique lines.", "sort -u users.txt", (o) => lines(o).join(",") === "asha,dev,ravi", "sort -u users.txt prints asha, dev and ravi once each."),
  run("sorting", "p.22", "Show how many times each name appears in users.txt.", "Sort, then uniq with a count.", "sort users.txt | uniq -c", (o) => /3 ravi/.test(o) && /2 asha/.test(o) && /1 dev/.test(o), "uniq -c counts each group of equal lines."),
  run("sorting", "p.100", "Show only the names that appear more than once in users.txt.", "Sort, then uniq for duplicates only.", "sort users.txt | uniq -d", (o) => lines(o).join(",") === "asha,ravi", "uniq -d prints asha and ravi. dev appears once, so it is left out."),
  run("sorting", "p.22", "Print users.txt in reverse alphabetical order.", "sort has a reverse option.", "sort -r users.txt", (o) => lines(o)[0] === "ravi" && lines(o).slice(-1)[0] === "asha" && lines(o).length === 6, "sort -r puts ravi first and asha last."),
];
