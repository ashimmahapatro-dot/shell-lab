# Shell Lab

A browser terminal for Linux interview prep. It runs a sandboxed, RHEL-style
filesystem, so you can practise commands, pipes and redirection, and get
checked automatically on guided missions. A mock interview panel quizzes you
with notes citations.

## What it supports

- Navigation and listing: `pwd`, `cd`, `ls`, `ls -l`
- Reading and writing: `cat`, `echo`, `>`, `>>`
- Filters: `grep`, `wc -l`, `sort`, `uniq`
- Pipes: `grep ERROR app.log | wc -l`
- Exit status for errors: `127` for unknown commands, `1` for no match
- Identity: `id`

Anything else returns "command not found", as on a real shell.

## Run it

```bash
npm install
npm run dev      # open the local URL it prints
npm test         # engine unit tests
npm run build    # type-check and production build
```

## Structure

- `src/engine/fs.ts`: virtual filesystem with paths, files and directories
- `src/engine/shell.ts`: parser for commands, pipes and redirection
- `src/engine/seed.ts`: sample home folder with `app.log` and `users.txt`
- `src/missions.ts`: guided missions with automatic checks
- `src/questions.ts`: mock interview questions with notes citations
- `src/App.tsx`: terminal and side panels

## Status

Early version. The mock interview citations are marked "unverified" until they
are checked against the notes PDF.
