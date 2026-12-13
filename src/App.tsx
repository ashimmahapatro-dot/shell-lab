import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createSession } from "./engine/seed";
import { KNOWN_COMMANDS, type Shell } from "./engine/shell";
import { firstDifference, suggest } from "./engine/suggest";

import { missions } from "./missions";
import { checkCommand as checkTyped, questions, TOPICS, type QuestionType, type Topic } from "./questions";
import { CATALOG, GROUPS } from "./catalog";

type Line = { text: string; kind: "prompt" | "out" | "err" | "info" | "fix" };

const AUTO_FIX_KEY = "shell-lab-autofix";
type Panel = "guide" | "missions" | "commands" | "interview";

const PANEL_LABELS: Record<Panel, string> = {
  guide: "Guide",
  missions: "Missions",
  commands: "Commands",
  interview: "Interview",
};

const SCRIPT_EXAMPLE = `echo '#!/bin/bash' > hello.sh
echo 'name=$1' >> hello.sh
echo 'if [ -z "$name" ]; then' >> hello.sh
echo '  echo "Hello, stranger"' >> hello.sh
echo 'else' >> hello.sh
echo '  echo "Hello, $name"' >> hello.sh
echo 'fi' >> hello.sh
chmod +x hello.sh
./hello.sh Asha`;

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
  const [panel, setPanel] = useState<Panel>("guide");
  const [missionIndex, setMissionIndex] = useState(0);
  const [qKind, setQKind] = useState<"all" | QuestionType>("all");
  const [qTopic, setQTopic] = useState<"all" | Topic>("all");
  const [qIndex, setQIndex] = useState(0);
  // The learner's answer to the current question: the picked option or true/false, or the typed command.
  const [answered, setAnswered] = useState<{ ok: boolean; shown: string } | null>(null);
  const [picked, setPicked] = useState<number | boolean | null>(null);
  const [typed, setTyped] = useState("");
  const [recall, setRecall] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  /** Run a corrected command straight away (on by default), or wait for the Run it button. */
  const [autoFix, setAutoFix] = useState(() => localStorage.getItem(AUTO_FIX_KEY) !== "off");
  const [pendingFix, setPendingFix] = useState<string | null>(null);
  const outRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const mission = missions[missionIndex];
  const missionDone = useMemo(() => mission.check(sh.fs), [mission, sh, tick]);
  const doneCount = useMemo(() => missions.filter((m) => m.check(sh.fs)).length, [sh, tick]);
  const pool = questions.filter(
    (x) => (qKind === "all" || x.type === qKind) && (qTopic === "all" || x.topic === qTopic),
  );
  const q = pool.length > 0 ? pool[qIndex % pool.length] : null;

  function resetQuestion(next: number) {
    setQIndex(pool.length > 0 ? ((next % pool.length) + pool.length) % pool.length : 0);
    setAnswered(null);
    setPicked(null);
    setTyped("");
  }

  function randomQuestion() {
    if (pool.length < 2) return resetQuestion(0);
    let next = qIndex;
    while (next === qIndex) next = Math.floor(Math.random() * pool.length);
    resetQuestion(next);
  }

  /** Check a typed command in a fresh sandbox, so earlier practice cannot change the result. */
  function checkCommand(command: string) {
    if (!q || q.type !== "command") return;
    const { ok, output } = checkTyped(q, command);
    setTyped(command);
    setAnswered({ ok, shown: output });
    if (!ok) showCorrectAnswer(q.sample);
  }

  /**
   * After a wrong command answer, run the correct command in a fresh sandbox and print it
   * in the terminal, so the learner sees what it does. It is added to the history (Up key).
   */
  function showCorrectAnswer(sample: string) {
    const sandbox = createSession();
    const result = sandbox.run(sample);
    const number = pool.length > 0 ? (qIndex % pool.length) + 1 : 0;
    const next: Line[] = [
      { text: `# Correct answer for question ${number}, run in a fresh sandbox:`, kind: "fix" },
      { text: `root@rhel:~# ${sample}`, kind: "prompt" },
      ...outputLines(result.output, result.status),
    ];
    sh.history.push(sample);
    setLines((prev) => [...prev, ...next]);
    scrollToEnd();
  }

  function scrollToEnd() {
    requestAnimationFrame(() => {
      if (outRef.current) outRef.current.scrollTop = outRef.current.scrollHeight;
    });
  }

  function outputLines(output: string, status: number): Line[] {
    return output ? output.split("\n").map((l) => ({ text: l, kind: status === 0 ? "out" : "err" })) : [];
  }

  /** Run one command in the live shell and return its terminal lines. */
  function runLines(cmd: string): { lines: Line[]; status: number } {
    const lines: Line[] = [{ text: `root@rhel:${promptPath(sh)}# ${cmd}`, kind: "prompt" }];
    const result = sh.run(cmd);
    return { lines: [...lines, ...outputLines(result.output, result.status)], status: result.status };
  }

  function submit(raw: string) {
    const cmd = raw.trim();
    if (!cmd) return;
    setPendingFix(null);
    if (cmd === "clear") {
      setLines([]);
    } else {
      const first = runLines(cmd);
      const next = [...first.lines];
      // Offer a correction once. A corrected command is never corrected again.
      const s = suggest(cmd, first.status, KNOWN_COMMANDS);
      if (s) {
        const source = s.page ? ` (notes ${s.page})` : "";
        if (s.kind === "tip") {
          next.push({ text: `Tip: ${s.reason}${source} Next time: ${s.command}`, kind: "fix" });
        } else if (autoFix) {
          next.push({ text: `Did you mean: ${s.command}  ${s.reason}${source} Running it:`, kind: "fix" });
          next.push(...runLines(s.command).lines);
        } else {
          next.push({ text: `Did you mean: ${s.command}  ${s.reason}${source}`, kind: "fix" });
          setPendingFix(s.command);
        }
      }
      setLines((prev) => [...prev, ...next]);
    }
    setDraft("");
    setRecall(null);
    setTick((t) => t + 1);
    scrollToEnd();
  }

  function runPendingFix() {
    if (!pendingFix) return;
    const { lines: more } = runLines(pendingFix);
    setPendingFix(null);
    setLines((prev) => [...prev, ...more]);
    setTick((t) => t + 1);
    scrollToEnd();
    inputRef.current?.focus();
  }

  function toggleAutoFix() {
    setAutoFix((on) => {
      localStorage.setItem(AUTO_FIX_KEY, on ? "off" : "on");
      return !on;
    });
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
          <div className="term-foot">
            <label className="fine">
              <input type="checkbox" checked={autoFix} onChange={toggleAutoFix} /> Run corrected commands automatically
            </label>
            {pendingFix && (
              <button type="button" onClick={runPendingFix}>
                Run it: <code>{pendingFix}</code>
              </button>
            )}
          </div>
        </section>

        <aside className="side">
          <div className="tabs" role="tablist" aria-label="Panels">
            {(["guide", "missions", "commands", "interview"] as Panel[]).map((p) => (
              <button
                key={p}
                role="tab"
                aria-selected={panel === p}
                className={panel === p ? "tab active" : "tab"}
                onClick={() => setPanel(p)}
              >
                {PANEL_LABELS[p]}
              </button>
            ))}
          </div>

          {panel === "guide" && (
            <div className="card guide" role="tabpanel">
              <section>
                <h2>What this is for</h2>
                <p>
                  Shell Lab is a Linux terminal that runs in your browser. It lets you practise the commands from your
                  Linux notes safely: nothing on your computer or on a real server is changed. Use it to learn what a
                  command does before you need it in an interview or on a real RHEL 9 machine.
                </p>
              </section>

              <section>
                <h2>Start in five steps</h2>
                <ol>
                  <li>
                    Pick a command in the <strong>Commands</strong> tab. Its example loads into the terminal. Press Enter
                    to run it.
                  </li>
                  <li>
                    Press <kbd>Tab</kbd> to complete a command name. Use <kbd>↑</kbd> and <kbd>↓</kbd> to repeat earlier
                    lines. Press <kbd>Ctrl</kbd>+<kbd>L</kbd> or type <code>clear</code> to empty the screen.
                  </li>
                  <li>
                    Open <strong>Missions</strong> and follow the tasks in order. Each one checks the files you made in
                    the sandbox.
                  </li>
                  <li>
                    Open <strong>Interview</strong>. Questions come in three types: multiple choice, true or false, and
                    type the command, which runs in a fresh sandbox. Filter by type or topic, use Random question to
                    mix them, and read the explanation and the notes page each one comes from. When a typed command is
                    wrong, the correct one is shown and run in the terminal so you can see what it does.
                  </li>
                  <li>
                    Mistype a command, such as <code>sl</code> for <code>ls</code>, and the terminal suggests the
                    right one and runs it. It also catches wrong forms from the notes, such as <code>zcat</code> on a
                    .zip file. Untick <strong>Run corrected commands automatically</strong> to get a Run it button
                    instead.
                  </li>
                  <li>
                    Read the <strong>Commands</strong> tab to see the notes page for each command, then check it in your
                    typed PDF.
                  </li>
                </ol>
                <div className="examples">
                  {["ls -l", "grep ERROR app.log | wc -l", "useradd asha", "id asha"].map((ex) => (
                    <button key={ex} type="button" onClick={() => useExample(ex)}>
                      <code>{ex}</code>
                    </button>
                  ))}
                </div>
              </section>

              <section>
                <h2>Write a script</h2>
                <p>
                  A script is a text file of commands. Shell Lab runs it line by line. It supports <code>if</code>,{" "}
                  <code>elif</code> and <code>else</code>, <code>$(...)</code> to store a command's output, variables,
                  and <code>$1</code> for the first argument. Loops work too: <code>for name in a b c; do ...; done</code>{" "}
                  and <code>while [ ... ]; do ...; done</code>. <code>$((...))</code> does arithmetic. A while loop stops
                  after 1000 passes so it cannot hang the page.
                </p>
                <pre>
                  <code>{SCRIPT_EXAMPLE}</code>
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    for (const l of SCRIPT_EXAMPLE.split("\n")) submit(l);
                    inputRef.current?.focus();
                  }}
                >
                  Run this script line by line
                </button>
                <p className="fine">
                  Like on a real system, a script needs the executable bit before it runs. Use <code>chmod +x</code>, or
                  run it with <code>sh hello.sh</code> instead.
                </p>
              </section>

              <section>
                <h2>What is simulated</h2>
                <p>
                  File commands such as <code>ls</code>, <code>cp</code>, <code>chmod</code>, <code>tar</code> and{" "}
                  <code>grep</code> really change the sandbox. Commands that need real hardware or services, such as{" "}
                  <code>yum</code>, <code>systemctl</code>, <code>mkfs</code>, <code>lvcreate</code>, <code>ssh</code> and{" "}
                  <code>ping</code>, print example output and change nothing.
                </p>
              </section>

              <section>
                <h2>Where the page numbers come from</h2>
                <p>
                  Page numbers come from the research index of your Linux notes. They have not all been checked against
                  the typed PDF yet, so confirm them there before you rely on them.
                </p>
              </section>
            </div>
          )}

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
              <div className="row" role="group" aria-label="Question type">
                {(
                  [
                    ["all", "All"],
                    ["choice", "Multiple choice"],
                    ["truefalse", "True or false"],
                    ["command", "Type the command"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={qKind === value ? "active" : ""}
                    aria-pressed={qKind === value}
                    onClick={() => {
                      setQKind(value);
                      resetQuestion(0);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="row">
                <label className="fine" htmlFor="topic-filter">Topic</label>
                <select
                  id="topic-filter"
                  value={qTopic}
                  onChange={(e) => {
                    setQTopic(e.target.value as "all" | Topic);
                    resetQuestion(0);
                  }}
                >
                  <option value="all">All topics ({questions.filter((x) => qKind === "all" || x.type === qKind).length})</option>
                  {TOPICS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label} ({questions.filter((x) => x.topic === t.value && (qKind === "all" || x.type === qKind)).length})
                    </option>
                  ))}
                </select>
                <span className="fine">
                  {pool.length === 0 ? "0 questions" : `Question ${(qIndex % pool.length) + 1} of ${pool.length}`}
                </span>
              </div>

              {q === null ? (
                <p className="body">No questions match these filters. Choose another type or topic.</p>
              ) : (
                <>
              <p className="body">{q.question}</p>

              {q.type === "choice" && (
                <div className="options">
                  {q.options.map((opt, i) => (
                    <button
                      key={opt}
                      type="button"
                      disabled={answered !== null}
                      className={
                        answered === null ? "" : i === q.answer ? "right" : picked === i ? "wrong" : ""
                      }
                      onClick={() => {
                        setPicked(i);
                        setAnswered({ ok: i === q.answer, shown: opt });
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              )}

              {q.type === "truefalse" && (
                <div className="options">
                  {[true, false].map((value) => (
                    <button
                      key={String(value)}
                      type="button"
                      disabled={answered !== null}
                      className={
                        answered === null ? "" : value === q.answer ? "right" : picked === value ? "wrong" : ""
                      }
                      onClick={() => {
                        setPicked(value);
                        setAnswered({ ok: value === q.answer, shown: value ? "True" : "False" });
                      }}
                    >
                      {value ? "True" : "False"}
                    </button>
                  ))}
                </div>
              )}

              {q.type === "command" && (
                <form
                  className="typed"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const command = (e.currentTarget.elements.namedItem("answer") as HTMLInputElement).value.trim();
                    if (command) checkCommand(command);
                  }}
                >
                  <input
                    name="answer"
                    aria-label="Your command"
                    placeholder="type one command"
                    autoComplete="off"
                    spellCheck={false}
                    defaultValue=""
                    key={`${qIndex}-${qKind}`}
                    disabled={answered !== null}
                  />
                  <button type="submit" disabled={answered !== null}>
                    Check
                  </button>
                  <p className="fine">Hint: {q.hint}</p>
                  {answered && (
                    <p className="fine">
                      You typed <code>{typed}</code>. Its output was <code>{answered.shown}</code>.
                    </p>
                  )}
                  {answered && !answered.ok && (() => {
                    const diff = firstDifference(typed, q.sample);
                    return (
                      <div className="correct">
                        <p>
                          Correct command: <code>{q.sample}</code>
                        </p>
                        {diff && (
                          <p className="fine">
                            First difference: you typed <code>{diff.typed}</code> where the answer has{" "}
                            <code>{diff.correct}</code>. Other forms can also be right; this one is checked.
                          </p>
                        )}
                        <p className="fine">It ran in the terminal on the left. Press Up there to use it again.</p>
                      </div>
                    );
                  })()}
                </form>
              )}

              {answered !== null && (
                <p className={answered.ok ? "status ok" : "status bad"}>
                  {answered.ok ? "Correct. " : "Not quite. "}
                  {q.explain} Source: notes {q.page}.
                </p>
              )}
              <div className="row">
                <button type="button" onClick={() => resetQuestion(qIndex + 1)}>
                  Next question
                </button>
                <button type="button" onClick={randomQuestion}>
                  Random question
                </button>
              </div>
                </>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
