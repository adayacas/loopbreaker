import * as fs from "node:fs";
import * as path from "node:path";
import { parseFrontmatter } from "./frontmatter.js";
import { resolveLocale, t } from "./messages.js";
import type { Locale } from "./messages.js";
import { toRel } from "./scope-validator.js";
import type { LoopbreakerConfig, PhaseSpec, ResolvedConfig, ScopeRules } from "./types.js";

export const CONFIG_FILE = ".loopbreaker.json";
export const PHASE_LOCK = ".engram/current_phase.lock";
export const STATE_FILE = ".loopbreaker/loopbreaker-state.json";
export const LOG_FILE = ".loopbreaker/loopbreaker.log.jsonl";

/** Rutas que el agente nunca puede escribir, sea cual sea la fase. */
export const DEFAULT_PROTECTED = [
  CONFIG_FILE,
  PHASE_LOCK,
  STATE_FILE,
  LOG_FILE,
  ".engram/specs/**",
];

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const strList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "") : [];
const posInt = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : undefined;

function readJson(file: string, warnings: string[], locale: Locale): LoopbreakerConfig {
  if (!fs.existsSync(file)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(t("cfg.objExpected", {}, locale));
    return raw as LoopbreakerConfig;
  } catch (e) {
    warnings.push(t("cfg.invalid", { file: CONFIG_FILE, err: (e as Error).message }, locale));
    return {};
  }
}

/** El lock contiene una ruta de spec o un id ("phase-02", "2"). */
function resolveSpecPath(root: string, cfg: LoopbreakerConfig, warnings: string[], locale: Locale): string | undefined {
  const lock = path.join(root, PHASE_LOCK);
  let ref: string | undefined;
  if (fs.existsSync(lock)) ref = fs.readFileSync(lock, "utf8").trim().split(/\r?\n/)[0]?.trim();
  ref ||= cfg.activeSpecFile;
  if (!ref) return undefined;

  const candidates = [ref, `.engram/specs/${ref}`, `.engram/specs/${ref}.md`];
  if (/^\d+$/.test(ref)) candidates.push(`.engram/specs/phase-${ref.padStart(2, "0")}.md`);
  let outside = false;
  for (const c of candidates) {
    // toRel resuelve symlinks y devuelve null si el destino queda fuera del proyecto.
    const rel = toRel(root, c);
    if (rel === null) {
      outside = true;
      continue;
    }
    const abs = path.join(root, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) return rel;
  }
  warnings.push(
    outside ? t("cfg.phaseOutside", { ref }, locale) : t("cfg.phaseMissing", { ref }, locale),
  );
  return undefined;
}

function readSpec(root: string, rel: string, warnings: string[], locale: Locale): PhaseSpec | undefined {
  try {
    const fm = parseFrontmatter(fs.readFileSync(path.join(root, rel), "utf8"));
    if (!fm) return {};
    const scope = (fm.scope ?? {}) as Record<string, unknown>;
    return {
      id: str(fm.id),
      goal: str(fm.goal),
      exitCriteria: strList(fm.exitCriteria),
      scope: { denyGlobs: strList(scope.denyGlobs), allowOnlyGlobs: strList(scope.allowOnlyGlobs) },
    };
  } catch (e) {
    warnings.push(t("cfg.specInvalid", { file: rel, err: (e as Error).message }, locale));
    return undefined;
  }
}

export function loadConfig(root: string): ResolvedConfig {
  const warnings: string[] = [];
  const cfg = readJson(path.join(root, CONFIG_FILE), warnings, resolveLocale());
  const locale = resolveLocale(cfg.locale);

  const specFile = resolveSpecPath(root, cfg, warnings, locale);
  const phase = specFile ? readSpec(root, specFile, warnings, locale) : undefined;

  // Prioridad del alcance: frontmatter de la fase > .loopbreaker.json
  const pick = (k: "denyGlobs" | "allowOnlyGlobs"): string[] => {
    const fromPhase = phase?.scope?.[k] ?? [];
    return fromPhase.length ? fromPhase : strList(cfg.scope?.[k]);
  };

  const mode = cfg.mode === "warn" ? "warn" : "block";
  if (cfg.mode !== undefined && cfg.mode !== "warn" && cfg.mode !== "block") {
    warnings.push(t("cfg.modeUnknown", { mode: String(cfg.mode) }, locale));
  }

  const thresholds: Record<string, number> = {};
  for (const [k, v] of Object.entries(cfg.toolThresholds ?? {})) {
    const n = posInt(v);
    if (n) thresholds[k] = n;
    else warnings.push(t("cfg.thresholdInvalid", { key: k }, locale));
  }

  const maxRepeats = Math.max(2, posInt(cfg.maxConsecutiveRepeats) ?? 3);
  return {
    root,
    mode,
    locale,
    maxConsecutiveRepeats: maxRepeats,
    toolThresholds: thresholds,
    cycleMaxPeriod: Math.min(5, posInt(cfg.cycleMaxPeriod) ?? 3),
    stagnationRepeats: Math.max(2, posInt(cfg.stagnationRepeats) ?? 3),
    window: Math.max(maxRepeats * 6, posInt(cfg.window) ?? 40),
    hardStopAfter: posInt(cfg.hardStopAfter) ?? 3,
    scope: { denyGlobs: pick("denyGlobs"), allowOnlyGlobs: pick("allowOnlyGlobs"), blockOutside: cfg.scope?.blockOutside === true },
    protectedGlobs: [...DEFAULT_PROTECTED, ...strList(cfg.protectedGlobs), ...(specFile ? [specFile] : [])],
    specFile,
    phase,
    warnings,
  };
}

/** El spec es contenido del repositorio: se aplana, se recorta y se trata como dato, no como instrucción. */
const oneLine = (v: string, max: number): string =>
  v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const globList = (v: string[]): string =>
  v.slice(0, 20).map((g) => oneLine(g, 100)).filter(Boolean).join(", ");

/** Resumen corto de la fase activa para inyectar en el prompt o en la compactación. */
export function phaseCard(cfg: ResolvedConfig): string | undefined {
  if (!cfg.specFile && !cfg.scope.allowOnlyGlobs.length && !cfg.scope.denyGlobs.length) return undefined;
  const id = cfg.phase?.id ? `: ${oneLine(cfg.phase.id, 80)}` : "";
  const file = cfg.specFile ? ` (${oneLine(cfg.specFile, 200)})` : "";
  const L = cfg.locale;
  const lines = [t("card.header", { id, file }, L)];
  if (cfg.phase?.goal) lines.push(t("card.goal", { v: oneLine(cfg.phase.goal, 300) }, L));
  const allow = globList(cfg.scope.allowOnlyGlobs);
  if (allow) lines.push(t("card.allow", { v: allow }, L));
  const deny = globList(cfg.scope.denyGlobs);
  if (deny) lines.push(t("card.deny", { v: deny }, L));
  const criteria = (cfg.phase?.exitCriteria ?? []).slice(0, 5).map((c) => oneLine(c, 200)).filter(Boolean);
  if (criteria.length) lines.push(t("card.criteria", { v: criteria.join(" | ") }, L));
  lines.push(t("card.footer", {}, L));
  return lines.join("\n");
}
