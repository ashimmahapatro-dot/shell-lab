import { createSession } from "../engine/seed";
import { normalize, type CommandQ, type Question } from "./types";
import { acl } from "./acl";
import { archives } from "./archives";
import { attributes } from "./attributes";
import { basics } from "./basics";
import { directories } from "./directories";
import { disks } from "./disks";
import { files } from "./files";
import { fileshare } from "./fileshare";
import { find } from "./find";
import { grep } from "./grep";
import { groups } from "./groups";
import { layout } from "./layout";
import { links } from "./links";
import { logs } from "./logs";
import { lvm } from "./lvm";
import { packages } from "./packages";
import { permissions } from "./permissions";
import { processes } from "./processes";
import { redirection } from "./redirection";
import { remote } from "./remote";
import { runlevels } from "./runlevels";
import { scripting } from "./scripting";
import { security } from "./security";
import { services } from "./services";
import { shells } from "./shells";
import { sorting } from "./sorting";
import { ssh } from "./ssh";
import { sudo } from "./sudo";
import { users } from "./users";
import { vim } from "./vim";
import { wildcards } from "./wildcards";

export * from "./types";

/** Every question, grouped by topic in the order of the TOPICS list. */
export const questions: Question[] = [
  ...basics,
  ...processes,
  ...directories,
  ...layout,
  ...files,
  ...wildcards,
  ...redirection,
  ...sorting,
  ...logs,
  ...users,
  ...groups,
  ...shells,
  ...permissions,
  ...acl,
  ...attributes,
  ...links,
  ...archives,
  ...remote,
  ...ssh,
  ...disks,
  ...lvm,
  ...packages,
  ...services,
  ...sudo,
  ...find,
  ...grep,
  ...vim,
  ...runlevels,
  ...fileshare,
  ...security,
  ...scripting,
];

export type CommandResult = { ok: boolean; output: string };

/**
 * Check a typed command for a command question.
 * It always runs in a fresh sandbox, so earlier practice cannot change the result,
 * and the output is shown to the learner either way.
 */
export function checkCommand(q: CommandQ, typed: string): CommandResult {
  const sandbox = createSession();
  const r = sandbox.run(typed);
  const output = r.output || "(no output)";
  if (q.match) return { ok: q.match.some((re) => re.test(normalize(typed))), output };
  return { ok: q.check ? q.check(r.output, sandbox) : false, output };
}
