import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { globalConfigDir, install, isInstalled, manual, readJsonFile, uninstall } from "./installer.js";
import type { InstallResult } from "./installer.js";
import { t } from "./messages.js";
import type { HookTarget } from "./adapters.js";

export type Target = "opencode" | HookTarget;
export type Scope = "user" | "project";

export const TARGETS: readonly Target[] = ["opencode", "claude", "codex", "grok", "pi"];
export const LABEL: Record<Target, string> = { opencode: "OpenCode", claude: "Claude Code", codex: "Codex CLI", grok: "Grok Build", pi: "Pi" };
const BINARY: Record<Target, string> = { opencode: "opencode", claude: "claude", codex: "codex", grok: "grok", pi: "pi" };

export interface TargetEnv {
  home: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
}

export function defaultEnv(): TargetEnv {
  return { home: process.env.HOME || process.env.USERPROFILE || os.homedir(), cwd: process.cwd(), env: process.env };
}

// ---------------------------------------------------------------- rutas

const codexHome = (e: TargetEnv): string => e.env.CODEX_HOME || path.join(e.home, ".codex");

/** Archivo donde cada herramienta lee sus hooks (documentado por cada una). */
export function hookFile(target: HookTarget, scope: Scope, e: TargetEnv): string {
  const user = scope === "user";
  switch (target) {
    case "claude":
      return user ? path.join(e.home, ".claude", "settings.json") : path.join(e.cwd, ".claude", "settings.json");
    case "codex":
      return user ? path.join(codexHome(e), "hooks.json") : path.join(e.cwd, ".codex", "hooks.json");
    case "grok":
      return user ? path.join(e.home, ".grok", "hooks", "loopbreaker.json") : path.join(e.cwd, ".grok", "hooks", "loopbreaker.json");
    case "pi":
      return user ? path.join(e.home, ".pi", "agent", "extensions", "loopbreaker.ts") : path.join(e.cwd, ".pi", "extensions", "loopbreaker.ts");
  }
}

// ---------------------------------------------------------------- Pi homes

/** Directorios de extensiones de Pi donde puede instalarse loopbreaker.
 *  Cubre Pi estándar (~/.pi) y Gentle Shell (~/.gentle-shell/agent), que usa
 *  su propio PI_CODING_AGENT_DIR y no lee ~/.pi/agent/extensions. */
export function piExtensionDirs(e: TargetEnv, scope: Scope): string[] {
  const dirs = new Set<string>();
  if (scope === "project") {
    dirs.add(path.join(e.cwd, ".pi", "extensions"));
  } else {
    dirs.add(path.join(e.home, ".pi", "agent", "extensions"));
    const agentHome = e.env.GENTLE_PI_AGENT_HOME || e.env.PI_CODING_AGENT_DIR || path.join(e.home, ".gentle-shell", "agent");
    if (agentHome) dirs.add(path.join(agentHome, "extensions"));
    dirs.add(path.join(e.home, ".gentle-shell", "agent", "extensions"));
  }
  return [...dirs];
}

// ---------------------------------------------------------------- PATH

/** ¿Está el ejecutable en el PATH? (los hooks llaman a `loopbreaker` en cada uso de herramienta). */
export function onPath(bin: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const exts = process.platform === "win32" ? ["", ".cmd", ".exe", ".bat", ".ps1"] : [""];
  for (const dir of (env.PATH || env.Path || "").split(path.delimiter).filter(Boolean)) {
    for (const x of exts) {
      try {
        if (fs.statSync(path.join(dir, bin + x)).isFile()) return true;
      } catch {
        /* siguiente */
      }
    }
  }
  return false;
}

export function detectTargets(e: TargetEnv): Target[] {
  const dirs: Record<Target, string> = {
    opencode: globalConfigDir(e.env),
    claude: path.join(e.home, ".claude"),
    codex: codexHome(e),
    grok: path.join(e.home, ".grok"),
    pi: fs.existsSync(path.join(e.home, ".gentle-shell")) ? path.join(e.home, ".gentle-shell") : path.join(e.home, ".pi"),
  };
  return TARGETS.filter((tg) => fs.existsSync(dirs[tg]) || onPath(BINARY[tg], e.env));
}

/** "claude,codex" | "auto" | "all" -> lista de destinos. */
export function parseTargets(spec: string, e: TargetEnv): { targets: Target[] } | { error: string } {
  const out: Target[] = [];
  for (const raw of spec.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)) {
    if (raw === "all") out.push(...TARGETS);
    else if (raw === "auto") out.push(...detectTargets(e));
    else if ((TARGETS as readonly string[]).includes(raw)) out.push(raw as Target);
    else return { error: t("tgt.unknown", { name: raw, valid: `${TARGETS.join(", ")}, auto, all` }) };
  }
  const targets = [...new Set(out)];
  return targets.length ? { targets } : { error: t("tgt.none") };
}

// ---------------------------------------------------------------- hooks

type Json = Record<string, unknown>;

const command = (target: HookTarget, phase: "before" | "after", failed = false): string => `loopbreaker hook ${target} ${phase}${failed ? " --failed" : ""}`;
export const isOurCommand = (c: unknown): boolean => typeof c === "string" && /^loopbreaker hook (claude|codex|grok|pi) /.test(c);

const groupIsOurs = (g: unknown): boolean =>
  !!g && typeof g === "object" && Array.isArray((g as Json).hooks) && ((g as Json).hooks as unknown[]).some((h) => isOurCommand((h as Json)?.command));

/** Grupos de hooks por evento. Codex y Grok solo documentan PreToolUse/PostToolUse; PostToolUseFailure solo en Claude Code. */
function groupsFor(target: HookTarget): Array<[string, Json]> {
  const mk = (phase: "before" | "after", failed = false): Json => {
    const group: Json = { hooks: [{ type: "command", command: command(target, phase, failed), timeout: 10 }] };
    if (target === "claude") group.matcher = "*";
    if (target === "codex") group.matcher = ".*";
    return group; // Grok: sin matcher = todas las herramientas
  };
  const base: Array<[string, Json]> = [
    ["PreToolUse", mk("before")],
    ["PostToolUse", mk("after")],
  ];
  if (target === "claude") base.push(["PostToolUseFailure", mk("after", true)]);
  return base;
}

/** ¿Hay hooks de loopbreaker en este archivo? */
export function hasHooks(file: string): boolean {
  const r = readJsonFile(file);
  if ("error" in r) return false;
  const hooks = r.data.hooks;
  if (!hooks || typeof hooks !== "object") return false;
  return Object.values(hooks as Json).some((arr) => Array.isArray(arr) && arr.some(groupIsOurs));
}

function writeJson(file: string, data: unknown, backup: boolean): string {
  let note = "";
  if (backup && fs.existsSync(file)) {
    fs.copyFileSync(file, file + ".loopbreaker.bak");
    note = t("inst.backup", { name: `${path.basename(file)}.loopbreaker.bak` });
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  return note;
}

export function installHooks(target: HookTarget, scope: Scope, e: TargetEnv, opts: { force?: boolean; checkPath?: boolean } = {}): InstallResult {
  const label = LABEL[target];
  const file = hookFile(target, scope, e);

  if (opts.checkPath !== false && !onPath("loopbreaker", e.env)) {
    return { ok: false, changed: false, file, message: `${label}: ${t("tgt.needPath")}` };
  }
  // Grok Build ya lee los hooks de Claude Code: tener ambos ejecutaría cada hook dos veces.
  if (target === "grok" && !opts.force) {
    for (const sc of ["user", "project"] as Scope[]) {
      const cf = hookFile("claude", sc, e);
      if (hasHooks(cf)) return { ok: true, changed: false, file: cf, message: t("tgt.grokCovered", { file: cf }) };
    }
  }

  const groups = groupsFor(target);
  const snippet = JSON.stringify({ hooks: Object.fromEntries(groups.map(([ev, g]) => [ev, [g]])) });
  const r = readJsonFile(file);
  if ("error" in r) return manual(file, `${label}: ${t("inst.cantRead", { file, err: r.error })}`, snippet);
  if (r.hadComments) return manual(file, `${label}: ${t("inst.hasComments", { name: path.basename(file) })}`, snippet);
  const cur = r.data.hooks;
  if (cur !== undefined && (cur === null || typeof cur !== "object" || Array.isArray(cur))) {
    return manual(file, `${label}: ${t("tgt.notObject", { file })}`, snippet);
  }

  const nextHooks: Json = { ...((cur as Json | undefined) ?? {}) };
  for (const [event, group] of groups) {
    const arr = Array.isArray(nextHooks[event]) ? ([...(nextHooks[event] as unknown[])] as unknown[]) : [];
    const idx = arr.findIndex(groupIsOurs);
    const rest = arr.filter((g) => !groupIsOurs(g));
    rest.splice(idx === -1 ? rest.length : idx, 0, group); // conserva la posición si ya estaba
    nextHooks[event] = rest;
  }
  const next = { ...r.data, hooks: nextHooks };
  if (JSON.stringify(next) === JSON.stringify(r.data)) {
    return { ok: true, changed: false, file, message: t("tgt.unchanged", { label, file }) };
  }
  const backup = writeJson(file, next, true);
  const notes = [t("tgt.added", { label, file, backup })];
  if (target === "codex") notes.push(t("tgt.codexReview"));
  if (target === "grok" && scope === "project") notes.push(t("tgt.grokTrust"));
  notes.push(t("tgt.restart"));
  return { ok: true, changed: true, file, message: notes.join("\n") };
}

export function uninstallHooks(target: HookTarget, scope: Scope, e: TargetEnv): InstallResult {
  const label = LABEL[target];
  const file = hookFile(target, scope, e);
  if (!fs.existsSync(file)) return { ok: true, changed: false, file, message: t("tgt.notFound", { label, file }) };
  const r = readJsonFile(file);
  if ("error" in r || r.hadComments) return manual(file, `${label}: ${t("inst.cantEdit", { file })}`, "loopbreaker hook …");
  const cur = r.data.hooks;
  if (!cur || typeof cur !== "object" || !hasHooks(file)) return { ok: true, changed: false, file, message: t("tgt.notFound", { label, file }) };

  const nextHooks: Json = {};
  for (const [event, arr] of Object.entries(cur as Json)) {
    if (!Array.isArray(arr)) {
      nextHooks[event] = arr;
      continue;
    }
    const rest = arr.filter((g) => !groupIsOurs(g));
    if (rest.length) nextHooks[event] = rest;
  }
  const next: Json = { ...r.data };
  if (Object.keys(nextHooks).length) next.hooks = nextHooks;
  else delete next.hooks;

  // El archivo propio de Grok se borra entero si ya no queda nada.
  if (target === "grok" && Object.keys(next).length === 0) {
    fs.rmSync(file, { force: true });
  } else {
    writeJson(file, next, true);
  }
  return { ok: true, changed: true, file, message: t("tgt.removed", { label, file }) };
}

// ---------------------------------------------------------------- orquestación

export function installTarget(target: Target, scope: Scope, e: TargetEnv, opts: { pin?: boolean; force?: boolean } = {}): InstallResult {
  if (target === "pi") {
    const ext = `import { execFileSync } from "node:child_process";

export default function (pi: any) {
  const session = process.env.PI_SESSION_ID || "pi";
  const cwd = process.cwd();
  pi.on("tool_call", (event: any) => {
    try {
      const payload = JSON.stringify({ session_id: session, tool_name: event.toolName, tool_input: event.input, cwd });
      execFileSync("loopbreaker", ["hook", "pi", "before"], { input: payload, stdio: ["pipe", "pipe", "pipe"] });
    } catch (e: any) {
      const stderr = e && e.stderr ? e.stderr.toString() : "";
      if (stderr) return { block: true, reason: stderr };
    }
    return undefined;
  });
  pi.on("tool_result", (event: any) => {
    try {
      const content = Array.isArray(event.content) ? event.content.map((c: any) => (typeof c === "string" ? c : (c && c.text) || "")).join("\\n") : "";
      const payload = JSON.stringify({ session_id: session, tool_name: event.toolName, tool_input: event.input, tool_response: { stdout: content, exit_code: event.isError ? 1 : 0 }, cwd });
      execFileSync("loopbreaker", ["hook", "pi", "after"], { input: payload, stdio: ["pipe", "pipe", "pipe"] });
    } catch {
      /* fail open */
    }
  });
}
`;
    const candidateDirs = piExtensionDirs(e, scope).filter((d) => {
      if (d === path.join(e.home, ".pi", "agent", "extensions")) return true;
      const parent = path.dirname(d);
      if (fs.existsSync(parent)) return true;
      if (e.env.PI_CODING_AGENT_DIR || e.env.GENTLE_PI_AGENT_HOME) return true;
      return fs.existsSync(path.join(e.home, ".gentle-shell"));
    });
    const files: string[] = [];
    for (const dir of candidateDirs) {
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, "loopbreaker.ts");
      fs.writeFileSync(file, ext);
      files.push(file);
    }
    if (files.length === 0) {
      const dir = path.join(e.home, ".pi", "agent", "extensions");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, "loopbreaker.ts");
      fs.writeFileSync(file, ext);
      files.push(file);
    }
    return { ok: true, changed: true, file: files[0] ?? "", message: `Pi: extension written to ${files.join(", ")}. Restart Pi to load it. loopbreaker must be on PATH.` };
  }
  if (target === "opencode") {
    const r = install(scope === "project" ? e.cwd : globalConfigDir(e.env), opts.pin !== false);
    return { ...r, message: `${r.message}${r.changed ? `\n${t("cli.restartOpencode")}` : ""}` };
  }
  return installHooks(target, scope, e, { force: opts.force });
}

export function uninstallTarget(target: Target, scope: Scope, e: TargetEnv): InstallResult {
  if (target === "pi") {
    const files: string[] = [];
    for (const dir of piExtensionDirs(e, scope)) {
      const file = path.join(dir, "loopbreaker.ts");
      try { fs.rmSync(file, { force: true }); files.push(file); } catch { /* ignore */ }
    }
    return { ok: true, changed: true, file: files[0] ?? "", message: `Pi: extension removed (${files.join(", ")})` };
  }
  if (target === "opencode") return uninstall(scope === "project" ? e.cwd : globalConfigDir(e.env));
  return uninstallHooks(target, scope, e);
}

/** ¿El destino sigue instalado en este scope? Sirve para avisar cuando queda activo en el otro. */
export function isTargetInstalled(target: Target, scope: Scope, e: TargetEnv): boolean {
  if (target === "pi") return piExtensionDirs(e, scope).some((d) => fs.existsSync(path.join(d, "loopbreaker.ts")));
  if (target === "opencode") return isInstalled(scope === "project" ? e.cwd : globalConfigDir(e.env));
  return hasHooks(hookFile(target, scope, e));
}
