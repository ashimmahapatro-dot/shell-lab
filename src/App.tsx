import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createSession } from "./engine/seed";
import { KNOWN_COMMANDS, type Shell } from "./engine/shell";

import { missions } from "./missions";
import { questions } from "./questions";
import { CATALOG, GROUPS } from "./catalog";

type Line = { text: string; kind: "prompt" | "out" | "err" | "info" };
type Panel = "missions" | "commands" | "interview";

const WELCOME: Line[] = [
  { text: "Shell Lab. A sandboxed RHEL-style shell for practising the notes.", kind: "info" },
  { text: "Type help, or pick a command from the Commands tab. Tab completes names. Up and down recall history.", kind: "info" },
];

function promptPath(sh: Shell): string {
  const home = sh.homeDir();
  const cwd = sh.fs.cwd;
  if (cwd === home) return "~";
  if (cwd.startsWith(home + "/")) return "~" + cwd.slice(home.length);
  return cwd;
}

export default function App() {
  const [sh] = useState<Shell>(() => createSession());
  const [lines, setLines] = useState<Line[]>(WELCOME);
  const [draft, setDraft] = useState("");
  const [tick, setTick] = useState(0);
  const [panel, setPanel] = useState<Panel>("missions");
  const [missionIndex, setMissionIndex] = useState(0);
  const [qIndex, setQIndex] = useState(0);
  const [answered, setAnswered] = useState<number | null>(null);
  const [recall, setRecall] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const outRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const mission = missions[missionIndex];
  const missionDone = useMemo(() => mission.check(sh.fs), [mission, sh, tick]);
  const doneCount = useMemo(() => missions.filter((m) => m.check(sh.fs)).length, [sh, tick]);
  const q = questions[qIndex];

  function scrollToEnd() {
    requestAnimationFrame(() => {
      if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
    });
  }

  function submit(raw: string) {
    const cmd = raw.trim();
    if (!cmd) return;
    const next: Line[] = [{ text: `root@rhel:${promptPath(sh)}# ${cmd}`, kind: "prompt" }];
    if (cmd === "clear") {
      setLines([]);
    } else {
      const result = sh.run(cmd);
      if (result.output) {
        for (const l of result.output.split("\n")) {
          next.push({ text: l, kind: result.status === 0 ? "out" : "err" });
        }
      }
      setLines((prev) => [...prev, ...next]);
    }
    setDraft("");
    setRecall(null);
    setTick((t) => t + 1);
    scrollToEnd();
  }

  function complete() {
    const word = draft.split(" ")[0];
    if (draft.includes(" ") || word === "") return;
    const matches = KNOWN_COMMANDS.filter((c) => c.startsWith(word));
    if (matches.length === 1) setDraft(matches[0] + " ");
    else if (matches.length > 1) {
      setLines((prev) => [...prev, { text: matches.join("  "), kind: "info" }]);
      scrollToEnd();
    }
  }

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter") {
      submit(draft);
    } else if (e.key === "Tab") {
      e.preventDefault();
      complete();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const h = sh.history;
      if (h.length === 0) return;
      const idx = recall === null ? h.length - 1 : Math.max(0, recall - 1);
      setRecall(idx);
      setDraft(h[idx]);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const h = sh.history;
      if (recall === null) return;
      const idx = recall + 1;
      if (idx >= h.length) {
        setRecall(null);
        setDraft("");
      } else {
        setRecall(idx);
        setDraft(h[idx]);
      }
    } else if (e.key === "l" && e.ctrlKey) {
      e.preventDefault();
      setLines([]);
    }
  }

  function useExample(example: string) {
    setDraft(example);
    inputRef.current?.focus();
  }

  const visibleCatalog = CATALOG.filter(
    (c) => !filter || c.name.includes(filter) || c.does.toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Shell Lab</h1>
          <p>Practise the Linux commands from your notes. Every command runs in a sandbox.</p>
        </div>
        <span className="badge">sandbox · no real system is touched</span>
      </header>

      <div className="layout">
        <section className="term" aria-label="Terminal">
          <div className="term-head">
            <span className="dot" aria-hidden="true" />
            <span className="dot" aria-hidden="true" />
            <span className="dot" aria-hidden="true" />
            <span className="term-title">root@rhel</span>
          </div>
          <div className="term-body" ref={outRef} aria-live="polite" onClick={() => inputRef.current?.focus()}>
            {lines.map((l, i) => (
              <div key={i} className={`line ${l.kind}`}>
                {l.text || " "}
              </div>
            ))}
          </div>
          <div className="term-input">
            <span className="ps1">root@rhel:{promptPath(sh)}#</span>
            <input
              ref={inputRef}
              aria-label="Type a Linux command"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              placeholder="type a command, for example: ls -l"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          </div>
        </section>

        <aside className="side">
          <div className="tabs" role="tablist" aria-label="Panels">
            {(["missions", "commands", "interview"] as Panel[]).map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={panel === p}
                className={panel === p ? "tab active" : "tab"}
                onClick={() => setPanel(p)}
              >
                {p === "missions" ? "Missions" : p === "commands" ? "Commands" : "Interview"}
              </button>
            ))}
          </div>

          {panel === "missions" && (
            <div className="card" role="tabpanel">
              <div className="progress">
                <span>
                  {doneCount} of {missions.length} done
                </span>
                <div className="bar" aria-hidden="true">
                  <div style={{ width: `${(doneCount / missions.length) * 100}%` }} />
                </div>
              </div>
              <p className="label">
                Mission {missionIndex + 1} of {missions.length} · {mission.notes}
              </p>
              <h2>{mission.title}</h2>
              <p className="body">{mission.brief}</p>
              <p className={missionDone ? "status ok" : "status"}>
                {missionDone ? "Done. Move on to the next one." : "Not done yet."}
              </p>
              <details>
                <summary>Show a hint</summary>
                <code>{mission.hint}</code>
              </details>
              <div className="row">
                <button type="button" onClick={() => setMissionIndex((i) => (i + 1) % missions.length)}>
                  Next mission
                </button>
              </div>
            </div>
          )}

          {panel === "commands" && (
            <div className="card" role="tabpanel">
              <input
                className="search"
                aria-label="Search commands"
                placeholder="Search, for example chmod"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <div className="cmd-list">
                {GROUPS.map((g) => {
                  const items = visibleCatalog.filter((c) => c.group === g);
                  if (items.length === 0) return null;
                  return (
                    <div key={g} className="cmd-group">
                      <p className="label">{g}</p>
                      {items.map((c) => (
                        <button key={c.name + c.example} type="button" className="cmd" onClick={() => useExample(c.example)}>
                          <span className="cmd-name">{c.usage}</span>
                          <span className="cmd-does">{c.does}</span>
                          <span className="cmd-meta">Notes {c.page}</span>
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
              <p className="fine">Page numbers come from the notes index. Check them against the PDF before relying on them.</p>
            </div>
          )}

          {panel === "interview" && (
            <div className="card" role="tabpanel">
              <p className="label">Mock interview</p>
              <p className="body">{q.question}</p>
              <div className="options">
                {q.options.map((opt, i) => (
                  <button
                    key={opt}
                    type="button"
                    className={answered === null ? "" : i === q.answer ? "right" : answered === i ? "wrong" : ""}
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
          )}
        </aside>
      </div>
    </div>
  );
}
