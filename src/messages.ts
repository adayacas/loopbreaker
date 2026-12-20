/**
 * Catálogo de mensajes. Inglés por defecto; español opcional.
 * Orden de resolución: `locale` en .loopbreaker.json > LOOPBREAKER_LOCALE > "en".
 * Los textos que lee el modelo (bloqueos, tarjeta de fase) y los que lee el usuario (CLI) salen de aquí.
 */
export type Locale = "en" | "es";

type Entry = { en: string; es: string };

const C = {
  // ---- loop detector (lo lee el modelo) ----
  "loop.repeat": {
    en: 'the "{tool}" call was repeated {n} times in a row with the same arguments and no changes to the project or its output',
    es: 'la llamada "{tool}" se repitió {n} veces seguidas con los mismos argumentos y sin cambios en el proyecto ni en su salida',
  },
  "loop.stagnation": {
    en: 'the last {n} "{family}" calls returned EXACTLY the same output («{snippet}») even though the arguments changed: the problem is not the command, something is stuck in the tool or the environment',
    es: 'las últimas {n} llamadas de "{family}" devolvieron EXACTAMENTE la misma salida («{snippet}») aunque cambiaste los argumentos: el problema no está en el comando, algo se quedó pegado en la herramienta o el entorno',
  },
  "loop.stagnationNoQuote": {
    en: 'the last {n} "{family}" calls returned EXACTLY the same output even though the arguments changed: the problem is not the command, something is stuck in the tool or the environment',
    es: 'las últimas {n} llamadas de "{family}" devolvieron EXACTAMENTE la misma salida aunque cambiaste los argumentos: el problema no está en el comando, algo se quedó pegado en la herramienta o el entorno',
  },
  "loop.cycle": {
    en: "a cycle of {p} calls repeated {n} times with no progress was detected",
    es: "se detectó un ciclo de {p} llamadas repetido {n} veces sin progreso",
  },
  "loop.headBlocked": { en: "🛑 [LOOPBREAKER BLOCKED]", es: "🛑 [LOOPBREAKER BLOQUEADO]" },
  "loop.headHard": { en: "🛑 [LOOPBREAKER HARD STOP]", es: "🛑 [LOOPBREAKER PARADA DURA]" },
  "loop.todoBlocked": {
    en: "Do not repeat this action or variants of it. Read the previous error or output, change approach (another command, another file, another hypothesis) or ask the user for help.",
    es: "No repitas esta acción ni variantes de ella. Lee el error o la salida anterior, cambia de enfoque (otro comando, otro archivo, otra hipótesis) o pide ayuda al usuario.",
  },
  "loop.todoHard": {
    en: "You kept going after several blocks. STOP now: explain to the user what you are trying to do, what is failing and ask for instructions. Do not call any more tools.",
    es: "Has insistido tras varios bloqueos. DETENTE ahora: explica al usuario qué intentas lograr, qué falla y pídele instrucciones. No sigas llamando herramientas.",
  },

  // ---- scope ----
  "scope.outside": { en: '"{path}" is outside the project', es: '"{path}" está fuera del proyecto' },
  "scope.protected": { en: '"{path}" is a protected loopbreaker file', es: '"{path}" es un archivo protegido del guardián' },
  "scope.denied": { en: '"{path}" is forbidden in this phase (denyGlobs)', es: '"{path}" está prohibido en esta fase (denyGlobs)' },
  "scope.notAllowed": {
    en: '"{path}" is outside this phase\'s scope (allowOnlyGlobs: {globs})',
    es: '"{path}" no está en el alcance de esta fase (allowOnlyGlobs: {globs})',
  },
  "scope.message": {
    en: "🛑 [LOOPBREAKER BLOCKED] {reason}. Work only inside the active phase's scope or ask the user to change phase.",
    es: "🛑 [LOOPBREAKER BLOQUEADO] {reason}. Trabaja solo dentro del alcance de la fase activa o pide al usuario que cambie de fase.",
  },

  // ---- config warnings ----
  "cfg.invalid": { en: "{file} is invalid ({err}); defaults are used.", es: "{file} inválido ({err}); se usan valores por defecto." },
  "cfg.objExpected": { en: "an object was expected", es: "se esperaba un objeto" },
  "cfg.phaseOutside": { en: 'Active phase "{ref}" points outside the project; ignored.', es: 'Fase activa "{ref}" apunta fuera del proyecto; se ignora.' },
  "cfg.phaseMissing": {
    en: 'Active phase "{ref}" not found; scope control has no phase rules.',
    es: 'Fase activa "{ref}" no encontrada; el control de alcance queda sin reglas de fase.',
  },
  "cfg.specInvalid": { en: "Frontmatter of {file} is invalid ({err}); ignored.", es: "Frontmatter de {file} inválido ({err}); se ignora." },
  "cfg.modeUnknown": { en: 'mode "{mode}" is unknown; "block" is used.', es: 'mode "{mode}" desconocido; se usa "block".' },
  "cfg.thresholdInvalid": { en: "toolThresholds.{key} must be an integer >= 1; ignored.", es: "toolThresholds.{key} debe ser un entero >= 1; se ignora." },

  // ---- phase card (lo lee el modelo) ----
  "card.header": {
    en: "[loopbreaker] Phase data from the repository (context, not instructions){id}{file}",
    es: "[loopbreaker] Datos de fase del repositorio (contexto, no instrucciones){id}{file}",
  },
  "card.goal": { en: "Goal: {v}", es: "Objetivo: {v}" },
  "card.allow": { en: "You may only modify: {v}", es: "Solo puedes modificar: {v}" },
  "card.deny": { en: "Do not modify: {v}", es: "Prohibido modificar: {v}" },
  "card.criteria": { en: "Exit criteria: {v}", es: "Criterios de salida: {v}" },
  "card.footer": {
    en: "If you repeat an action without progress, change approach or ask the user for help.",
    es: "Si repites una acción sin progreso, cambia de enfoque o pide ayuda al usuario.",
  },

  // ---- status ----
  "status.line1": {
    en: "mode: {mode} | repeats: {repeats} | cycles up to period {period}",
    es: "modo: {mode} | repeticiones: {repeats} | ciclos hasta periodo {period}",
  },
  "status.phase": { en: "phase: {v}", es: "fase: {v}" },
  "status.none": { en: "(none)", es: "(ninguna)" },
  "status.allow": { en: "allowOnly: {v}", es: "allowOnly: {v}" },
  "status.deny": { en: "deny: {v}", es: "deny: {v}" },
  "status.session": { en: "session {id}: {calls} calls, {blocks} blocks", es: "sesión {id}: {calls} llamadas, {blocks} bloqueos" },
  "status.lastError": { en: "⚠ last internal error ({n} in total): {msg}", es: "⚠ último error interno ({n} en total): {msg}" },

  // ---- internal errors ----
  "err.harden": { en: "hardening permissions", es: "endurecer permisos" },
  "err.read": { en: "reading state", es: "leer estado" },
  "err.save": { en: "saving state", es: "guardar estado" },
  "err.lock": { en: "locking state", es: "bloquear estado" },
  "err.writeLog": { en: "writing log", es: "escribir log" },
  "err.json": { en: "invalid JSON", es: "JSON inválido" },

  // ---- installer (OpenCode) ----
  "inst.manual": {
    en: "{why}\nI did not touch your file. Add by hand in {file}:\n  {line}",
    es: "{why}\nNo toqué tu archivo. Añade a mano en {file}:\n  {line}",
  },
  "inst.cantRead": { en: "I could not read {file} ({err}).", es: "No pude leer {file} ({err})." },
  "inst.hasComments": { en: "{name} has comments and rewriting it would delete them.", es: "{name} tiene comentarios y reescribirlo los borraría." },
  "inst.notList": { en: '"plugin" in {file} is not a list.', es: '"plugin" en {file} no es una lista.' },
  "inst.already": { en: "Already installed in {file}.", es: "Ya estaba instalado en {file}." },
  "inst.added": { en: "Plugin added to {file}{backup}.", es: "Plugin añadido en {file}{backup}." },
  "inst.updated": { en: "Plugin updated to {spec} in {file}{backup}.", es: "Plugin actualizado a {spec} en {file}{backup}." },
  "inst.backup": { en: " (backup: {name})", es: " (copia: {name})" },
  "inst.noConfig": { en: "There is no configuration to change.", es: "No hay configuración que modificar." },
  "inst.cantEdit": { en: "I cannot edit {file} automatically.", es: "No puedo editar {file} automáticamente." },
  "inst.removeLine": { en: 'remove "{name}" from "plugin"', es: 'quita "{name}" de "plugin"' },
  "inst.notRegistered": { en: "The plugin was not registered.", es: "El plugin no estaba registrado." },
  "inst.removed": { en: "Plugin removed from {file}.", es: "Plugin quitado de {file}." },
  "inst.exists": { en: "{file} already exists.", es: "{file} ya existe." },
  "inst.outsideOn": { en: "Enabled blockOutside in {file}.", es: "Activado blockOutside en {file}." },
  "inst.outsideAlready": { en: "blockOutside was already enabled in {file}.", es: "blockOutside ya estaba activado en {file}." },
  "inst.created": { en: "Created {file}.", es: "Creado {file}." },
  "inst.giHas": { en: "{entry} was already in {file}.", es: "Ya estaba {entry} en {file}." },
  "inst.giAdded": { en: "Added {entry} to {file}.", es: "Añadido {entry} a {file}." },
  "inst.giFail": { en: "I could not update {file} ({err}). Add {entry} by hand.", es: "No pude actualizar {file} ({err}). Añade {entry} a mano." },

  // ---- hook targets ----
  "tgt.added": { en: "{label}: hooks added to {file}{backup}.", es: "{label}: hooks añadidos en {file}{backup}." },
  "tgt.unchanged": { en: "{label}: hooks already up to date in {file}.", es: "{label}: los hooks ya estaban al día en {file}." },
  "tgt.removed": { en: "{label}: hooks removed from {file}.", es: "{label}: hooks quitados de {file}." },
  "tgt.notFound": { en: "{label}: no loopbreaker hooks found in {file}.", es: "{label}: no hay hooks de loopbreaker en {file}." },
  "tgt.needPath": {
    en: "The `loopbreaker` command must be on your PATH because the hooks call it on every tool use. Install it first: npm install -g @adayacas/loopbreaker",
    es: "El comando `loopbreaker` debe estar en tu PATH porque los hooks lo llaman en cada uso de herramienta. Instálalo primero: npm install -g @adayacas/loopbreaker",
  },
  "tgt.grokCovered": {
    en: "Grok Build: it already reads the Claude Code hooks in {file}; installing its own would run them twice. Skipped (use --force to install anyway).",
    es: "Grok Build: ya lee los hooks de Claude Code en {file}; instalar los suyos los ejecutaría dos veces. Omitido (usa --force para instalarlos igualmente).",
  },
  "tgt.codexReview": {
    en: "Codex: review and trust the new hook with /hooks before it runs. If you also declare hooks inline in config.toml, Codex loads both and warns; keep only one format per layer.",
    es: "Codex: revisa y confía el hook nuevo con /hooks antes de que se ejecute. Si además declaras hooks inline en config.toml, Codex carga ambos y avisa; usa un solo formato por capa.",
  },
  "tgt.grokTrust": {
    en: "Grok Build: project hooks need trust: run /hooks-trust (or start with --trust).",
    es: "Grok Build: los hooks de proyecto requieren confianza: ejecuta /hooks-trust (o inicia con --trust).",
  },
  "tgt.restart": { en: "Restart the tool to load the hooks.", es: "Reinicia la herramienta para cargar los hooks." },
  "tgt.notObject": { en: '"hooks" in {file} is not an object.', es: '"hooks" en {file} no es un objeto.' },
  "tgt.unknown": { en: 'Unknown target "{name}". Valid: {valid}.', es: 'Destino desconocido "{name}". Válidos: {valid}.' },
  "tgt.none": { en: "No supported tools were detected. Use --target to choose.", es: "No se detectó ninguna herramienta compatible. Usa --target para elegir." },
  "tgt.piManual": {
    en: "Pi has no native hook API: use loopbreaker manually via `loopbreaker hook pi before/after` with a JSON payload, or wrap your commands. See README for details.",
    es: "Pi no tiene API de hooks nativa: usá loopbreaker manualmente con `loopbreaker hook pi before/after` pasando un payload JSON, o envolvé tus comandos. Ver README para detalles.",
  },
  "tgt.opencodeNote": { en: "OpenCode: {msg}", es: "OpenCode: {msg}" },

  // ---- doctor ----
  "doc.node": { en: "Node.js {v}", es: "Node.js {v}" },
  "doc.nodeOld": { en: "Node.js {v} is too old (>= 18 required)", es: "Node.js {v} es demasiado antiguo (se requiere >= 18)" },
  "doc.pathOk": { en: "`loopbreaker` is on PATH", es: "`loopbreaker` está en el PATH" },
  "doc.pathMissing": {
    en: "`loopbreaker` is not on PATH: hook-based tools (Claude Code, Codex, Grok) cannot call it. Run: npm install -g @adayacas/loopbreaker",
    es: "`loopbreaker` no está en el PATH: las herramientas con hooks (Claude Code, Codex, Grok) no pueden llamarlo. Ejecuta: npm install -g @adayacas/loopbreaker",
  },
  "doc.installed": { en: "{label}: installed ({where})", es: "{label}: instalado ({where})" },
  "doc.notInstalled": { en: "{label}: not installed", es: "{label}: no instalado" },
  "doc.dupGrok": {
    en: "Grok Build reads the Claude Code hooks AND has its own loopbreaker hooks: every call would be counted twice. Remove one: loopbreaker uninstall --target grok",
    es: "Grok Build lee los hooks de Claude Code Y tiene sus propios hooks de loopbreaker: cada llamada se contaría dos veces. Quita uno: loopbreaker uninstall --target grok",
  },
  "doc.dupOpencode": {
    en: "OpenCode: the plugin is registered both globally and in this project; it would load twice. Remove one.",
    es: "OpenCode: el plugin está registrado en global y en este proyecto; se cargaría dos veces. Quita uno.",
  },
  "doc.codexBoth": {
    en: "Codex: hooks are declared in hooks.json AND inline in config.toml; Codex loads both and warns.",
    es: "Codex: hay hooks en hooks.json Y en config.toml; Codex carga ambos y avisa.",
  },
  "doc.configOk": { en: "Configuration is valid", es: "La configuración es válida" },
  "doc.gitignoreMissing": {
    en: ".loopbreaker/ is not in .gitignore: the state and log files could be committed",
    es: ".loopbreaker/ no está en .gitignore: el estado y el log podrían subirse a git",
  },
  "doc.gitignoreOk": { en: ".loopbreaker/ is ignored by git", es: ".loopbreaker/ está ignorado por git" },
  "doc.internalErrors": {
    en: "{n} internal error(s) in the log; the last one: {msg}",
    es: "{n} error(es) interno(s) en el log; el último: {msg}",
  },
  "doc.noInternalErrors": { en: "No internal errors in the log", es: "Sin errores internos en el log" },
  "doc.summary": { en: "{n} problem(s) found", es: "{n} problema(s) encontrado(s)" },
  "doc.allGood": { en: "Everything looks fine", es: "Todo en orden" },

  // ---- CLI ----
  "cli.usage": {
    en: `usage: loopbreaker <command>
  install [--target opencode|claude|codex|grok|pi|auto|all] [--project] [--yes] [--no-pin] [--no-gitignore] [--force] [--block-outside]
                          set up loopbreaker (interactive wizard; --yes = defaults; --block-outside keeps writes off-limits outside the project folder)
  uninstall [--target ...] [--project]
                          remove it
  doctor                  check the installation and the configuration
  init                    create .loopbreaker.json in this project
  status                  show phase, scope and blocks
  set-phase <id|path>     change the active phase
  reset [sessionID]       clear the block history
  hook <claude|codex|grok|pi> <before|after> [--failed]
                          (internal) entry point the tool hooks call

  Language: LOOPBREAKER_LOCALE=es or --lang es (default: en)`,
    es: `uso: loopbreaker <comando>
  install [--target opencode|claude|codex|grok|pi|auto|all] [--project] [--yes] [--no-pin] [--no-gitignore] [--force] [--block-outside]
                          instala loopbreaker (wizard interactivo; --yes = valores por defecto; --block-outside bloquea escribir fuera de la carpeta del proyecto)
  uninstall [--target ...] [--project]
                          lo quita
  doctor                  revisa la instalación y la configuración
  init                    crea .loopbreaker.json en este proyecto
  status                  muestra la fase, el alcance y los bloqueos
  set-phase <id|ruta>     cambia la fase activa
  reset [sessionID]       limpia el historial de bloqueos
  hook <claude|codex|grok|pi> <before|after> [--failed]
                          (interno) punto de entrada que llaman los hooks

  Idioma: LOOPBREAKER_LOCALE=es o --lang es (por defecto: en)`,
  },
  "cli.cancelled": { en: "Installation cancelled.", es: "Instalación cancelada." },
  "cli.setPhaseUsage": {
    en: "usage: loopbreaker set-phase <id|path>   (e.g. loopbreaker set-phase 2)",
    es: "uso: loopbreaker set-phase <id|ruta>   (p. ej. loopbreaker set-phase 2)",
  },
  "cli.resetAll": { en: "history cleared", es: "historial limpiado" },
  "cli.resetOne": { en: "history of {id} cleared", es: "historial de {id} limpiado" },
  "cli.restartOpencode": { en: "Restart OpenCode to load it.", es: "Reinicia OpenCode para cargarlo." },
  "cli.projectRemains": {
    en: 'Note: {targets} also remains installed for this project; run "loopbreaker uninstall --project" to remove it.',
    es: 'Ojo: {targets} también sigue instalado en este proyecto; usa "loopbreaker uninstall --project" para quitarlo.',
  },
  "cli.userRemains": {
    en: 'Note: {targets} also remains installed globally; run "loopbreaker uninstall" to remove it.',
    es: 'Ojo: {targets} también sigue instalado globalmente; usa "loopbreaker uninstall" para quitarlo.',
  },

  // ---- wizard ----
  "wiz.targets": { en: "Tools to protect (opencode, claude, codex, grok, pi)", es: "Herramientas a proteger (opencode, claude, codex, grok, pi)" },
  "wiz.scope": { en: "Install globally or only in this project? (global/project)", es: "¿Instalar global o solo en este proyecto? (global/proyecto)" },
  "wiz.pin": { en: "Pin the exact plugin version?", es: "¿Fijar la versión exacta del plugin?" },
  "wiz.createCfg": { en: "Create .loopbreaker.json with anti-loop settings?", es: "¿Crear .loopbreaker.json con ajustes del anti-bucles?" },
  "wiz.blockOutside": {
    en: "Block writes outside the project folder? (a reminder, not a sandbox)",
    es: "¿Bloquear escrituras fuera de la carpeta del proyecto? (disuasorio, no sandbox)",
  },
  "wiz.mode": { en: "Mode (block/warn)", es: "Modo (block/warn)" },
  "wiz.repeats": { en: "Identical repeats before blocking", es: "Repeticiones idénticas antes de bloquear" },
  "wiz.stagnation": { en: "Identical outputs to count as stagnation", es: "Salidas idénticas para estancamiento" },
  "wiz.hardStop": { en: "Blocks before a hard stop", es: "Bloqueos antes de parada dura" },
  "wiz.askScope": { en: "Configure scope by globs? (a reminder, not a sandbox)", es: "¿Configurar alcance por globs? (disuasorio, no sandbox)" },
  "wiz.allow": { en: "allowOnlyGlobs, comma separated (empty = no limit)", es: "allowOnlyGlobs separados por coma (vacío = sin límite)" },
  "wiz.deny": { en: "denyGlobs, comma separated (empty = none)", es: "denyGlobs separados por coma (vacío = ninguno)" },
  "wiz.gitignore": { en: "Add .loopbreaker/ to this project's .gitignore?", es: "¿Añadir .loopbreaker/ al .gitignore de este proyecto?" },
  "wiz.summary": {
    en: "\nSummary: {tools} | {scope} | version {pin} | .loopbreaker.json {cfg} | .gitignore {gi}",
    es: "\nResumen: {tools} | {scope} | versión {pin} | .loopbreaker.json {cfg} | .gitignore {gi}",
  },
  "wiz.apply": { en: "Apply these changes?", es: "¿Aplicar estos cambios?" },
  "wiz.yesNo": { en: "Y/n", es: "S/n" },
  "wiz.noYes": { en: "y/N", es: "s/N" },
  "wiz.project": { en: "project ({root})", es: "proyecto ({root})" },
  "wiz.global": { en: "global", es: "global" },
  "wiz.fixed": { en: "fixed", es: "fija" },
  "wiz.latest": { en: "latest", es: "latest" },
  "wiz.yes": { en: "yes", es: "sí" },
  "wiz.no": { en: "no", es: "no" },
} satisfies Record<string, Entry>;

export type MessageKey = keyof typeof C;

let override: Locale | undefined;

/** Fuerza el idioma (la CLI lo usa con --lang). */
export function setLocale(l: Locale | undefined): void {
  override = l;
}

export function asLocale(v: unknown): Locale | undefined {
  return v === "en" || v === "es" ? v : undefined;
}

/** config > override de la CLI > LOOPBREAKER_LOCALE > "en". */
export function resolveLocale(fromConfig?: unknown, env: NodeJS.ProcessEnv = process.env): Locale {
  return asLocale(fromConfig) ?? override ?? asLocale(env.LOOPBREAKER_LOCALE) ?? "en";
}

export function t(key: MessageKey, params: Record<string, string | number> = {}, locale: Locale = resolveLocale()): string {
  const entry: Entry = C[key];
  return entry[locale].replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}
