import * as fs from "node:fs";
import * as path from "node:path";
import { parseHookInput, responseText } from "./adapters.js";
import type { HookPhase, HookTarget } from "./adapters.js";
import { Guard } from "./guard.js";

export interface HookResult {
  /** 0 = la llamada sigue; 2 = bloqueada (Claude Code, Codex y Grok leen el motivo de stderr). */
  exitCode: 0 | 2;
  stderr?: string;
}

/**
 * Raíz del proyecto para el estado y la configuración.
 * No se usa `.claude`/`.codex`/`.grok` como marcador: también existen en el HOME del usuario.
 */
export function findRoot(cwd: string, env: NodeJS.ProcessEnv = process.env): string {
  if (env.CLAUDE_PROJECT_DIR && fs.existsSync(env.CLAUDE_PROJECT_DIR)) return env.CLAUDE_PROJECT_DIR;
  let dir = path.resolve(cwd);
  for (;;) {
    if (fs.existsSync(path.join(dir, ".loopbreaker.json")) || fs.existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(cwd);
    dir = parent;
  }
}

/**
 * Punto de entrada de los hooks. Falla EN ABIERTO: cualquier error interno (JSON ilegible, disco lleno,
 * un bug) deja pasar la llamada. Un guardián que rompe al agente es peor que ninguno.
 */
export function runHook(
  _target: HookTarget,
  phase: HookPhase,
  stdinText: string,
  opts: { failed?: boolean; env?: NodeJS.ProcessEnv; cwd?: string } = {},
): HookResult {
  const env = opts.env ?? process.env;
  try {
    const ev = parseHookInput(JSON.parse(stdinText), phase);
    if (!ev) return { exitCode: 0 };
    const root = ev.root ?? findRoot(ev.cwd ?? opts.cwd ?? process.cwd(), env);
    const guard = new Guard(root);
    if (phase === "before") {
      const msg = guard.before(ev.sessionID, ev.tool, ev.args, ev.callID);
      return msg ? { exitCode: 2, stderr: msg } : { exitCode: 0 };
    }
    guard.after(ev.sessionID, ev.tool, ev.args, responseText(ev.output), Boolean(opts.failed), ev.callID);
    return { exitCode: 0 };
  } catch (e) {
    if (env.LOOPBREAKER_DEBUG) return { exitCode: 0, stderr: `loopbreaker: ${(e as Error).message}` };
    return { exitCode: 0 };
  }
}

export function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve("");
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (c) => (data += c));
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", () => resolve(data));
  });
}
