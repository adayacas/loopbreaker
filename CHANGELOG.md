# Changelog

Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/). Versionado semántico (en 0.x, un cambio incompatible sube la versión menor).

## [0.5.0] - 2026-12-20

### Cambiado (comportamiento por defecto)
- **Escrituras fuera de la carpeta del proyecto:** ya no se bloquean por defecto. El bloqueo ahora es opt-in con `scope.blockOutside: true` en `.loopbreaker.json`.
- El wizard de instalación pregunta "¿Bloquear escrituras fuera de la carpeta del proyecto?" (por defecto No) al crear la configuración; responder sí crea `.loopbreaker.json` con `scope.blockOutside: true`.
- Instalación no interactiva: `loopbreaker install --block-outside` (junto con `--yes` o solo) crea o ajusta `.loopbreaker.json` con `scope.blockOutside: true`; `install --yes` solo no crea configuración.
- Los globs `allowOnlyGlobs`/`denyGlobs` sin `blockOutside` siguen rigiendo las rutas dentro del proyecto; fuera de la raíz solo aplican cuando `blockOutside` está activo.

## [0.4.0] - 2026-11-25

### Añadido
- **Multi-arnés.** Además de OpenCode, funciona con **Claude Code, Codex CLI y Grok Build** mediante hooks de comando (`loopbreaker hook <arnés> <before|after>`). Los hooks fallan en abierto.
- `loopbreaker install --target opencode|claude|codex|grok|auto|all` (idempotente, con copia de seguridad `*.loopbreaker.bak`, snippet manual si el archivo tiene comentarios o no se puede leer; Grok se omite si ya hay hooks de Claude Code, `--force` lo permite).
- `loopbreaker uninstall --target ...` y `loopbreaker doctor` (PATH, duplicados, configuración, `.gitignore`, errores internos).
- Wizard con selección de herramientas.
- Mensajes en **inglés por defecto**; español con `"locale": "es"`, `LOOPBREAKER_LOCALE=es` o `--lang es`.
- Estado seguro entre procesos: archivo de bloqueo, deduplicación por id de llamada (un mismo hook ejecutado dos veces no cuenta doble).
- Adaptadores tolerantes a claves snake_case y camelCase.
- **API programática.** `@adayacas/loopbreaker/lib` expone `Guard`, `loadConfig`, `phaseCard` y `parseFrontmatter` sin agregar exports al módulo del plugin de OpenCode.

### Cambiado
- Los textos de bloqueo ahora salen del catálogo `messages.ts`. Sin configurar idioma verás inglés (antes español).
- README en inglés con sección en español.

### Corregido
- **Frontmatter con claves dedent.** Un archivo de fase con la primera clave indentada y las siguientes a nivel raíz descartaba estas últimas en silencio (el `scope` dejaba de aplicarse). Ahora falla con un error explícito.
- **Falsos positivos de ciclo.** Alternar dos llamadas cuyas salidas cambian ya no se bloquea como ciclo: la salida distinta cuenta como progreso.
- **`git` colgado.** La red de seguridad usa un timeout de 5 s: un `index.lock` viejo o un filesystem de red no congela al agente.
- **Desinstalación incompleta silenciosa.** Quitar un scope avisa si el mismo destino sigue instalado en el otro (`--project` o global).

### Pendiente
- Verificación en vivo con Claude Code, Codex y Grok (cubiertos por pruebas automáticas con payloads documentados).

## [0.3.1] - 2026-11-25

### Corregido
- **Pérdida de sesiones con procesos en paralelo.** Cada proceso reescribía todo el archivo de estado desde su copia en memoria, así que dos sesiones de OpenCode sobre el mismo proyecto se borraban el historial entre sí. Ahora cada proceso solo sobrescribe las sesiones que ha usado y mezcla con lo que hay en disco.
- **Escritura no atómica del estado.** Un fallo a mitad de escritura podía dejar un JSON truncado, que se descartaba en silencio. Ahora se escribe a un archivo temporal y se renombra, sin seguir symlinks previos, y el temporal se limpia si algo falla.

### Cambiado
- **Los fallos internos ya no se ocultan.** Antes, 6 bloques `catch` vacíos ignoraban cualquier error al leer, guardar o endurecer permisos. Ahora el agente sigue trabajando igual, pero el fallo queda registrado una vez por tipo en el log (`internal-error`) y aparece en `loopbreaker status`. Que el archivo de estado no exista todavía no cuenta como error.
- Los errores de lectura de JSON no copian el contenido del archivo al log.

### Documentación
- README: texto neutral, nota sobre errores internos y versión fijada actualizada.
- Se añade este changelog.

## [0.3.0] - 2026-11-17

### Cambiado (incompatible con 0.2.x)
- Todo lo que decía `aeg` pasa a `loopbreaker`: `.loopbreaker.json`, `.opencode/loopbreaker-state.json`, `.opencode/loopbreaker.log.jsonl`, la herramienta `loopbreaker_status`, el comando `loopbreaker` y el export `LoopbreakerPlugin`. Guía de migración en el README.
- El instalador fija la versión exacta por defecto (`--no-pin` para dejar `latest`).

### Seguridad y privacidad
- El estado y el log ya no guardan fragmentos de la salida de las herramientas; los archivos se crean con permisos `0600` y los estados antiguos se sanean al cargar.
- No se escribe a través de symlinks en `.opencode/`.
- La ruta de la fase activa no puede salir de la raíz del proyecto.
- La tarjeta de fase se sanea, se limita en longitud y se marca como datos del repositorio, no como instrucciones.

### Añadido
- Asistente de instalación con valores seguros por defecto y `--yes` para uso no interactivo.
- `loopbreaker_status` funciona sin `@opencode-ai/plugin`.

## [0.2.0] - 2026-11-17

### Añadido
- Primera versión publicada: detector de bucles (repeticiones idénticas y ciclos), detección de estancamiento por salida idéntica, control de alcance por fases, tarjeta de fase en el prompt y en la compactación, red de seguridad con `git` y CLI (`install`, `init`, `status`, `set-phase`, `reset`).
