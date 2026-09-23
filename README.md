# model-harness (pi extension)

A small, **model-aware** harness extension for pi. It evolved from the [Cline `muse-code-harness` plugin](https://github.com/cline/plugins/tree/main/plugins/muse-code-harness) (ported to pi as `muse-code-harness`): instead of one fixed set of conventions, the extension now selects a **profile** from the active model and appends that profile's compact prompt fragment to the run's system prompt.

Profiles are minimal by design — a conservative matcher plus a small, evidence-based prompt. The first two share the original plugin's spirit:

- **`muse-spark`** — the original 8 Muse Spark engineering conventions (preserved verbatim). Also the **default** profile forced in `on` mode when no model matches (preserving the legacy "`/muse-harness on` always injected" semantics).
- **`laguna-s-2.1`** — compact tool-schema discipline for the Laguna S 2.1 / Poolside family.

Footer status shows the **mode**, the **detected profile** (or `none`), and whether a **project override** is active, e.g. `model-harness auto (Muse Spark)` or `model-harness off (none: z-ai/glm-5.2, override)`.

## Install

Already installed globally at `~/.pi/agent/extensions/muse-code-harness/index.ts` on this machine, so pi picks it up automatically in every project. It hot-reloads with `/reload`.

## Per-project overrides

Each profile can be overridden per project via a markdown file at the project's `.pi` config dir:

- `.pi/model-harness/muse-spark.md` — replaces the bundled Muse Spark conventions.
- `.pi/model-harness/laguna-s-2.1.md` — replaces the bundled Laguna S 2.1 fragment.

If a profile's override file is absent, the bundled fragment is used. To **add a profile later**, add one `ProfileDef` entry in `profiles.ts` (a matcher regex, a label, and a prompt fragment) — no other code changes are needed.

### Legacy override (Muse Spark only)

For backward compatibility, `.pi/conventions.md` still replaces the Muse Spark conventions when no `.pi/model-harness/muse-spark.md` exists. (The legacy file is ignored by other profiles.)

Overrides are read lazily on first use and re-read on a new session, a model switch to that profile, or `/model-harness reload`.

## Control

`/model-harness` is the primary command. `/muse-harness` remains as a compatibility alias and does exactly the same thing.

By default the extension runs in **auto mode**: it injects only the profile detected from the active model. `muse-glimmer` / `muse-image` do **not** match `muse-spark`, and only recognizable Laguna S 2.1 / Poolside identifiers match `laguna-s-2.1`.

- `/model-harness` (or `/muse-harness`) — show status and the active fragment source.
- `/model-harness auto` — follow the active model (default).
- `/model-harness on` — always inject (the detected profile, or the default `muse-spark` profile if none matches).
- `/model-harness off` — never inject.
- `/model-harness reload` — re-read project overrides without starting a new session.

### Modes at a glance

| Mode | Muse Spark model | Laguna S 2.1 model | Unrelated model |
|------|------------------|--------------------|-----------------|
| `auto` | injects `muse-spark` | injects `laguna-s-2.1` | nothing |
| `on`   | injects `muse-spark` | injects `laguna-s-2.1` | injects default `muse-spark` |
| `off`  | nothing | nothing | nothing |

## Laguna S 2.1 detection

Matches only a recognizable Laguna S 2.1 identifier (`laguna-s-2.1`, tolerant of case and `-`/`_`/space separators, with an explicit `2`/`1` separator so versions like `2.10` or `21` don't false-match) **or** a recognizable Poolside provider/identifier. A Muse Spark model, a GLMs, Claude, GPT, Qwen, Kimi, etc. never matches.

## How it works

- `session_start` — sets the footer status (content is read lazily on first use, so nothing is read from disk unless a profile becomes active).
- `model_select` — updates the footer status when the model changes (auto mode flips on/off with it).
- `before_agent_start` — appends the active profile's fragment to the chained system prompt for the run, **exactly once** (each fragment is prefixed with a `<!-- model-harness:<profile> -->` marker and is skipped if already present; pi rebuilds the system prompt fresh per run, so profiles never leak across model switches).
- `session_shutdown` — clears the footer status.
- The original Cline plugin registered a `rules` capability; pi's equivalent is a system-prompt modification via `before_agent_start`.

## Tests & typecheck

The core (`profiles.ts`) is pure (no pi imports) and fully unit-tested. The wiring (`index.ts`) is exercised in-process against a fake pi context.

```bash
# run the suite (Node 24+ has built-in TypeScript type stripping; no compile step)
node --test

# typecheck (no production files are added: node_modules holds two symlinks into
# the globally installed pi package so imports resolve under plain node/tsc)
npx -p typescript tsc -p test/tsconfig.json
```

Run them from the extension directory.
