/**
 * Adaptadores: traducen lo que envía cada herramienta a un evento común.
 *
 * Formatos documentados (verificados contra la documentación oficial, noviembre 2026):
 * - Claude Code y Codex CLI: JSON por stdin en snake_case (session_id, tool_name, tool_input, tool_use_id, tool_response, cwd).
 * - Grok Build: JSON por stdin en camelCase (sessionId, toolName, toolInput, cwd, workspaceRoot).
 *   La documentación de Grok no detalla el campo de resultado de PostToolUse: se aceptan varios nombres.
 *
 * Un solo parser tolerante cubre los tres: acepta ambos estilos de claves.
 */
export type HookTarget = "claude" | "codex" | "grok" | "pi";
export type HookPhase = "before" | "after";

export const HOOK_TARGETS: readonly HookTarget[] = ["claude", "codex", "grok", "pi"];

export interface HookEvent {
  sessionID: string;
  callID?: string;
  tool: string;
  args: Record<string, unknown>;
  /** Solo en "after": lo que devolvió la herramienta (o el error, si falló). */
  output?: unknown;
  cwd?: string;
  /** Raíz del proyecto si la herramienta la informa (Grok: workspaceRoot). */
  root?: string;
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const first = (o: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};

/** Nombres de herramienta conocidos -> nombre interno (en minúsculas, como en OpenCode). */
const NAME_MAP: Record<string, string> = {
  bash: "bash",
  edit: "edit",
  multiedit: "multiedit",
  write: "write",
  notebookedit: "edit",
  read: "read",
  grep: "grep",
  glob: "glob",
  apply_patch: "patch",
  applypatch: "patch",
  patch: "patch",
};

const FILE_KEYS = ["file_path", "filePath", "path", "notebook_path"];
const CONTENT_KEYS = ["content", "old_string", "new_string", "oldString", "newString", "text", "new_source"];

/**
 * Convierte (nombre, entrada) de cualquier herramienta al par interno que entiende el guardián.
 * Para nombres desconocidos aplica una heurística conservadora: un `command` de texto es un shell;
 * una ruta junto con contenido a escribir es una edición. Lo demás pasa tal cual.
 */
export function normalizeTool(rawName: string, input: Record<string, unknown>): { tool: string; args: Record<string, unknown> } {
  const n = rawName.toLowerCase();
  const mapped = NAME_MAP[n];
  if (mapped === "patch") {
    // Codex: el parche completo viaja en tool_input.command
    const patchText = str(first(input, ["command", "patch", "patchText", "input", "diff"])) ?? "";
    return { tool: "patch", args: { patchText } };
  }
  if (mapped) {
    const args = { ...input };
    if (n === "notebookedit" && !args.filePath && !args.file_path) args.filePath = input.notebook_path;
    return { tool: mapped, args };
  }
  if (n.startsWith("mcp__") || n.startsWith("mcp.")) return { tool: n, args: input };
  if (typeof input.command === "string") return { tool: "bash", args: input };
  const hasPath = FILE_KEYS.some((k) => typeof input[k] === "string");
  const hasContent = CONTENT_KEYS.some((k) => typeof input[k] === "string");
  if (hasPath && hasContent) return { tool: "edit", args: input };
  return { tool: n, args: input };
}

/** Texto estable de lo que devolvió una herramienta, para comparar salidas entre llamadas. */
export function responseText(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    return v
      .map((x) => (typeof x === "string" ? x : str(obj(x).text) ?? JSON.stringify(x)))
      .join("\n");
  }
  const o = obj(v);
  const parts = ["stdout", "stderr", "output", "content", "text", "error", "result"]
    .map((k) => o[k])
    .filter((x): x is string => typeof x === "string" && x !== "");
  if (parts.length) return parts.join("\n");
  const nested = first(o, ["content", "result"]);
  if (Array.isArray(nested)) return responseText(nested);
  return JSON.stringify(v);
}

/** Devuelve undefined si el evento no es de una herramienta (el hook no tiene nada que hacer). */
export function parseHookInput(raw: unknown, phase: HookPhase): HookEvent | undefined {
  const o = obj(raw);
  const name = str(first(o, ["tool_name", "toolName"]));
  if (!name) return undefined;
  const input = obj(first(o, ["tool_input", "toolInput", "input", "arguments", "args"]));
  const { tool, args } = normalizeTool(name, input);
  const ev: HookEvent = {
    sessionID: str(first(o, ["session_id", "sessionId"])) ?? "default",
    callID: str(first(o, ["tool_use_id", "toolUseId", "tool_call_id", "toolCallId", "call_id", "callId"])),
    tool,
    args,
    cwd: str(o.cwd),
    root: str(first(o, ["workspaceRoot", "workspace_root", "projectDir", "project_dir"])),
  };
  if (phase === "after") ev.output = first(o, ["tool_response", "toolResponse", "tool_result", "toolResult", "tool_output", "toolOutput", "output", "error"]);
  return ev;
}
