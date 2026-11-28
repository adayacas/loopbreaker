import * as fs from "node:fs";
import * as path from "node:path";
import { LOG_FILE, loadConfig } from "./config-loader.js";
import { GITIGNORE_ENTRY, globalConfigDir, isInstalled } from "./installer.js";
import { t } from "./messages.js";
import { LABEL, TARGETS, hasHooks, hookFile, isTargetInstalled, onPath } from "./targets.js";
import type { HookTarget } from "./adapters.js";
import type { Scope, Target, TargetEnv } from "./targets.js";

export interface Check {
  level: "ok" | "warn" | "fail";
  text: string;
}

const ICON = { ok: "✓", warn: "⚠", fail: "✗" } as const;
export const formatCheck = (c: Check): string => `${ICON[c.level]} ${c.text}`;

/** Revisa la instalación y la configuración. No modifica nada. */
export function doctor(root: string, e: TargetEnv): Check[] {
  const out: Check[] = [];
  const add = (level: Check["level"], text: string): void => void out.push({ level, text });

  // 1) Node
  const nodeV = process.versions.node;
  if (Number(nodeV.split(".")[0]) >= 18) add("ok", t("doc.node", { v: nodeV }));
  else add("fail", t("doc.nodeOld", { v: nodeV }));

  // 2) dónde está instalado cada destino
  const where = new Map<Target, string[]>();
  const mark = (tg: Target, w: string): void => void where.set(tg, [...(where.get(tg) ?? []), w]);
  const ocGlobal = isInstalled(globalConfigDir(e.env));
  const ocProject = isInstalled(root);
  if (ocGlobal) mark("opencode", "global");
  if (ocProject) mark("opencode", "project");
  for (const tg of ["claude", "codex", "grok"] as HookTarget[]) {
    for (const sc of ["user", "project"] as Scope[]) if (hasHooks(hookFile(tg, sc, { ...e, cwd: root }))) mark(tg, sc);
  }
  if (isTargetInstalled("pi", "user", e)) mark("pi", "user");
  for (const tg of TARGETS) {
    const w = where.get(tg);
    add(w ? "ok" : "warn", w ? t("doc.installed", { label: LABEL[tg], where: w.join(", ") }) : t("doc.notInstalled", { label: LABEL[tg] }));
  }

  // 3) PATH: imprescindible solo para las herramientas con hooks
  const hookInstalled = (["claude", "codex", "grok"] as const).some((tg) => where.has(tg));
  if (onPath("loopbreaker", e.env)) add("ok", t("doc.pathOk"));
  else add(hookInstalled ? "fail" : "warn", t("doc.pathMissing"));

  // 4) duplicados: cada uno haría que una llamada se cuente dos veces
  if (where.has("grok") && where.has("claude")) add("warn", t("doc.dupGrok"));
  if (ocGlobal && ocProject) add("warn", t("doc.dupOpencode"));
  const codexToml = path.join(e.env.CODEX_HOME || path.join(e.home, ".codex"), "config.toml");
  try {
    if (where.has("codex") && /loopbreaker hook/.test(fs.readFileSync(codexToml, "utf8"))) add("warn", t("doc.codexBoth"));
  } catch {
    /* sin config.toml */
  }

  // 5) configuración del proyecto
  const cfg = loadConfig(root);
  if (cfg.warnings.length) for (const w of cfg.warnings) add("warn", w);
  else add("ok", t("doc.configOk"));

  // 6) .gitignore (solo si es un repositorio git)
  if (fs.existsSync(path.join(root, ".git"))) {
    let has = false;
    try {
      has = fs.readFileSync(path.join(root, ".gitignore"), "utf8").split(/\r?\n/).some((l) => l.trim() === GITIGNORE_ENTRY || l.trim() === ".opencode");
    } catch {
      /* sin .gitignore */
    }
    add(has ? "ok" : "warn", has ? t("doc.gitignoreOk") : t("doc.gitignoreMissing"));
  }

  // 7) errores internos que el guardián haya registrado
  try {
    const lines = fs.readFileSync(path.join(root, LOG_FILE), "utf8").split("\n").filter(Boolean);
    const errs = lines.map((l) => JSON.parse(l)).filter((x) => x?.event === "internal-error");
    if (errs.length) add("warn", t("doc.internalErrors", { n: errs.length, msg: String(errs[errs.length - 1].message ?? "").slice(0, 160) }));
    else add("ok", t("doc.noInternalErrors"));
  } catch {
    add("ok", t("doc.noInternalErrors"));
  }
  return out;
}
