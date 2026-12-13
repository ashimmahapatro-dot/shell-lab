import { choice, fileText, run, tf, type Question } from "./types";

export const scripting: Question[] = [
  choice("scripting", "p.187", "What is the first line of a bash script?", ["#!/bin/bash", "//bash", "<bash>", "#include bash"], 0, "#! names the program that runs the script."),
  choice("scripting", "p.187", "Which command reads the user's input into a variable a?", ["input a", "read a", "get a", "scan a"], 1, "read a waits for a line and stores it in a."),
  choice("scripting", "p.190", "How do you store the output of wc -l file in a variable col?", ["col=$(wc -l file)", "col=wc -l file", "$col=(wc -l file)", "col<-wc -l file"], 0, "$( ) runs the command and puts its output in place. No spaces around =."),
  choice("scripting", "p.192", "Which operator tests two numbers for equality in [[ ]]?", ["-eq", "-ne", "=~", "-gt"], 0, "The notes call -eq 'no comparison'. It is numeric equal."),
  choice("scripting", "p.192-193", "Which operator tests two strings for equality in [[ ]]?", ["-eq", "==", "-s", "-z"], 1, "== compares strings. = also works inside [[ ]]."),
  choice("scripting", "p.19, p.84", "Which variable holds the exit code of the last command?", ["$#", "$?", "$$", "$0"], 1, "0 means success; anything else means failure."),
  choice("scripting", "p.191", "How do the notes set a user's password without a prompt?", ["echo $pas | passwd --stdin $usr", "passwd $usr $pas", "useradd -p $usr", "chage $usr"], 0, "passwd --stdin reads the password from the pipe. It shows in history, so use it only in a lab."),
  choice("scripting", "p.196", "Which command reverses the characters of a line?", ["tac", "rev", "sort -r", "tr"], 1, "rev reverses characters. tac reverses the order of lines."),
  choice("scripting", "p.195-196", "Why use grep -w in a script that checks for a name?", ["So a short name does not match inside a longer word", "To make grep faster", "To ignore case", "To count lines"], 0, "grep ravi also matches ravikumar. -w matches whole words only."),
  tf("scripting", "p.187", "A script must end in .sh to run.", false, ".sh is a naming habit. The #! line or the shell you call decides how it runs."),
  tf("scripting", "p.188", "\\n is a regular expression.", false, "\\n is an escape for a new line, used by echo -e. It is not a regex."),
  run("scripting", "p.187", "Set the variable a to 5, then print it. Use one line with ;", "a=5; echo ...", "a=5; echo $a", (o) => o.trim() === "5", "No spaces around =. $a reads the value."),
  run("scripting", "p.190", "Print only the number of lines in app.log, without the file name.", "Pipe the file into wc -l.", "cat app.log | wc -l", (o, sh) => o.trim() === String((fileText(sh, "/root/app.log") ?? "").replace(/\n$/, "").split("\n").length), "wc -l app.log also prints the name. Reading from a pipe prints only the number."),
  run("scripting", "p.196", "Print the word linux reversed.", "echo the word into rev.", "echo linux | rev", (o) => o.trim() === "xunil", "rev reverses each line: xunil."),
];
