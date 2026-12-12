import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { VirtualFs } from "./engine/fs";
import { HOME, seedRoot } from "./engine/seed";
import { runLine } from "./engine/shell";
import { missions } from "./missions";
import { questions } from "./questions";

type Line = { text: string; kind: "prompt" | "out" | "err" | "info" };

export default function App() {
  const fsRef = useRef<VirtualFs>(new VirtualFs(seedRoot(), HOME));
  const [lines, setLines] = useState<Line[]>([
    { text: "Shell Lab. Type help to see what to try.", kind: "info" },
  ]);
  const [draft, setDraft] = useState("");
  const [tick, setTick] = useState(0);
  const [missionIndex, setMissionIndex] = useState(0);
  const [qIndex, setQIndex] = useState(0);
  const [answered, setAnswered] = useState<number | null>(null);
  const outRef = useRef<HTMLDivElement>(null);

  const fs = fsRef.current;
  const mission = missions[missionIndex];
  const missionDone = useMemo(() => mission.check(fs), [mission, fs, tick]);

  function submit() {
    const cmd = draft.trim();
    if (!cmd) return;
    const next: Line[] = [{ text: `student@rhel:${fs.cwd.replace(HOME, "~")}$ ${cmd}`, kind: "prompt" }];
    if (cmd === "help") {
      next.push({
        text: "Try: ls -l, grep ERROR app.log | wc -l, sort users.txt | uniq, echo hi > hi.txt",
        kind: "info",
      });
    } else {
      const result = runLine(fs, cmd);
      if (result.output) {
        for (const l of result.output.split("\n")) {
          next.push({ text: l, kind: result.status === 0 ? "out" : "err" });
        }
      }
    }
    setLines((prev) => [...prev, ...next]);
    setDraft("");
    setTick((t) => t + 1);
    requestAnimationFrame(() => outRef.current?.scrollTo(0, outRef.current.scrollHeight));
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") submit();
  }

  const q = questions[qIndex];

  return (
    <main className="shell">
      <header className="top">
        <h1>Shell Lab</h1>
        <p>A Linux terminal for interview prep. Every answer is checked against the sandbox.</p>
      </header>

      <div className="grid">
        <section className="terminal" aria-label="Terminal">
          <div className="term-body" ref={outRef} aria-live="polite">
            {lines.map((l, i) => (
              <div key={i} className={`line ${l.kind}`}>
                {l.text}
              </div>
            ))}
          </div>
          <div className="term-input">
            <span className="prompt-label">student@rhel:{fs.cwd.replace(HOME, "~")}$</span>
            <input
              aria-label="Type a Linux command"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              placeholder="type a command"
              autoComplete="off"
              spellCheck={false}
            />
          </div>
        </section>

        <aside className="side">
          <div className="card">
            <p className="label">
              Mission {missionIndex + 1} of {missions.length}
            </p>
            <h2>{mission.title}</h2>
            <p className="body">{mission.brief}</p>
            <p className={missionDone ? "status ok" : "status"}>
              {missionDone ? "Done. Well done." : "Not done yet."}
            </p>
            <details>
              <summary>Show a hint</summary>
              <code>{mission.hint}</code>
            </details>
            <div className="row">
              <button
                type="button"
                onClick={() => setMissionIndex((i) => (i + 1) % missions.length)}
              >
                Next mission
              </button>
            </div>
          </div>

          <div className="card">
            <p className="label">Mock interview</p>
            <p className="body">{q.question}</p>
            <div className="options">
              {q.options.map((opt, i) => (
                <button
                  key={opt}
                  type="button"
                  className={answered === null ? "" : i === q.answer ? "right" : "wrong"}
                  onClick={() => setAnswered(i)}
                >
                  {opt}
                </button>
              ))}
            </div>
            {answered !== null && (
              <p className={answered === q.answer ? "status ok" : "status bad"}>
                {answered === q.answer ? "Correct. " : "Not quite. "}
                {q.explain} Source: notes {q.page}.
              </p>
            )}
            <div className="row">
              <button
                type="button"
                onClick={() => {
                  setAnswered(null);
                  setQIndex((i) => (i + 1) % questions.length);
                }}
              >
                Next question
              </button>
            </div>
          </div>
        </aside>
      </div>
    </main>
  );
}
