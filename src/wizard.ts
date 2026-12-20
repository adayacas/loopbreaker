import { DEFAULT_INIT } from "./installer.js";
import { t } from "./messages.js";
import { TARGETS } from "./targets.js";
import type { Target } from "./targets.js";
import type { LoopbreakerConfig, Mode } from "./types.js";

export interface InstallChoices {
  target: "global" | "project";
  pin: boolean;
  config?: LoopbreakerConfig;
  gitignore: boolean;
  /** Herramientas elegidas. Solo está presente si el asistente preguntó por ellas. */
  tools?: Target[];
}

export interface WizardIo {
  question(prompt: string): Promise<string>;
}

export interface WizardOptions {
  /** Preguntar qué herramientas proteger, con las detectadas como valor por defecto. */
  askTools?: boolean;
  detected?: Target[];
}

export function parsePositive(text: string, def: number, min = 2): number {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= min ? n : def;
}

export function parseGlobs(text: string): string[] {
  return text
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** "claude, codex" -> ["claude","codex"]; ignora lo desconocido. */
export function parseTools(text: string, def: Target[]): Target[] {
  const out = text
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s): s is Target => (TARGETS as readonly string[]).includes(s));
  return out.length ? [...new Set(out)] : def;
}

/** Respuestas ya normalizadas -> archivo .loopbreaker.json. Separado para poder testearlo. */
export function buildConfig(a: {
  mode: Mode;
  maxConsecutiveRepeats: number;
  stagnationRepeats: number;
  hardStopAfter: number;
  allowOnlyGlobs?: string[];
  denyGlobs?: string[];
  blockOutside?: boolean;
}): LoopbreakerConfig {
  const cfg: LoopbreakerConfig = {
    mode: a.mode,
    maxConsecutiveRepeats: a.maxConsecutiveRepeats,
    stagnationRepeats: a.stagnationRepeats,
    hardStopAfter: a.hardStopAfter,
  };
  const allowOnlyGlobs = a.allowOnlyGlobs ?? [];
  const denyGlobs = a.denyGlobs ?? [];
  if (allowOnlyGlobs.length || denyGlobs.length || a.blockOutside) {
    cfg.scope = { allowOnlyGlobs, denyGlobs, ...(a.blockOutside ? { blockOutside: true } : {}) };
  }
  return cfg;
}

/** Wizard de instalación. Sin TTY el CLI no lo llama y usa los mismos defaults. */
export async function runWizard(
  projectRoot: string,
  io: WizardIo,
  fixedTarget?: "global" | "project",
  opts: WizardOptions = {},
): Promise<InstallChoices | undefined> {
  const text = async (q: string): Promise<string> => (await io.question(`${q}: `)).trim();
  const ask = async (q: string, def: string): Promise<string> => (await text(`${q} [${def}]`)) || def;
  const yes = async (q: string, def: boolean): Promise<boolean> => {
    const a = (await text(`${q} (${t(def ? "wiz.yesNo" : "wiz.noYes")})`)).toLowerCase();
    if (!a) return def;
    return ["s", "si", "sí", "y", "yes"].includes(a);
  };
  const num = async (q: string, def: number, min = 2): Promise<number> => parsePositive(await text(`${q} [${def}]`), def, min);

  let tools: Target[] | undefined;
  if (opts.askTools) {
    const def: Target[] = opts.detected?.length ? opts.detected : ["opencode"];
    tools = parseTools(await ask(t("wiz.targets"), def.join(", ")), def);
  }

  const target: "global" | "project" =
    fixedTarget ?? ((await ask(t("wiz.scope"), "global")).toLowerCase().startsWith("p") ? "project" : "global");
  const pin = await yes(t("wiz.pin"), true);

  const blockOutside = await yes(t("wiz.blockOutside"), false);
  let config: LoopbreakerConfig | undefined;
  if (blockOutside || (await yes(t("wiz.createCfg"), false))) {
    const mode: Mode = (await ask(t("wiz.mode"), "block")).toLowerCase() === "warn" ? "warn" : "block";
    const maxConsecutiveRepeats = await num(t("wiz.repeats"), DEFAULT_INIT.maxConsecutiveRepeats ?? 3, 2);
    const stagnationRepeats = await num(t("wiz.stagnation"), DEFAULT_INIT.stagnationRepeats ?? 3, 2);
    const hardStopAfter = await num(t("wiz.hardStop"), DEFAULT_INIT.hardStopAfter ?? 3, 1);
    let allowOnlyGlobs: string[] = [];
    let denyGlobs: string[] = [];
    if (await yes(t("wiz.askScope"), false)) {
      allowOnlyGlobs = parseGlobs(await text(t("wiz.allow")));
      denyGlobs = parseGlobs(await text(t("wiz.deny")));
    }
    config = buildConfig({ mode, maxConsecutiveRepeats, stagnationRepeats, hardStopAfter, allowOnlyGlobs, denyGlobs, blockOutside });
  }

  const gitignore = await yes(t("wiz.gitignore"), true);
  console.log(
    t("wiz.summary", {
      tools: (tools ?? ["opencode"]).join(", "),
      scope: target === "project" ? t("wiz.project", { root: projectRoot }) : t("wiz.global"),
      pin: t(pin ? "wiz.fixed" : "wiz.latest"),
      cfg: t(config ? "wiz.yes" : "wiz.no"),
      gi: t(gitignore ? "wiz.yes" : "wiz.no"),
    }),
  );
  if (!(await yes(t("wiz.apply"), true))) return undefined;
  return { target, pin, config, gitignore, ...(tools ? { tools } : {}) };
}
