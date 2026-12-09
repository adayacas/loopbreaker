---
name: loopbreaker
description: Runtime guard that prevents AI agents from repeating failed tool calls and going in circles. Detects stagnation, cycles, and scope violations. Works with Claude Code, Codex, Grok, Pi, and OpenCode via native hooks.
---

# Loopbreaker

Loopbreaker is a runtime guard that sits between your AI agent and its tools. It detects when the agent is stuck in a loop — repeating the same failing command, cycling through the same sequence of calls, or stagnating on an unchanged result — and blocks further attempts until the agent changes approach.

## What it does

- **Stagnation detection:** blocks when the same tool returns identical output N times in a row
- **Cycle detection:** blocks when the agent repeats a sequence of tool calls
- **Scope guard:** validates file writes against allow/deny globs (deterrent, not sandbox)
- **Phase tracking:** enforces spec-driven development phases
- **Cross-process state:** safe concurrent access from multiple agent processes

## Installation

Run the bundled CLI to install hooks for your harness:

```bash
node loopbreaker.js install --target auto --yes
```

This detects your installed harnesses (Claude Code, Codex, Grok, Pi, OpenCode) and writes the appropriate hook configurations.

## Usage

- `loopbreaker status` — show current phase, scope, and block history
- `loopbreaker init` — create `.loopbreaker.json` config in the project
- `loopbreaker doctor` — check installation and configuration
- `loopbreaker reset` — clear block history for a session

## Configuration

Create `.loopbreaker.json` in your project root:

```json
{
  "mode": "block",
  "maxConsecutiveRepeats": 3,
  "stagnationRepeats": 3,
  "scope": {
    "denyGlobs": ["**/.env", "**/credentials/**"],
    "allowOnlyGlobs": []
  }
}
```

## Security

- Zero network calls
- No eval, no shell interpolation
- State files use owner-only permissions (0600)
- Tool output is never persisted to disk
- Git invoked via execFileSync with argument arrays (no shell)

## License

MIT
