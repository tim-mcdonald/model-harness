# model-harness (pi extension)

A small, **model-aware** harness extension for pi. It combines the [oppi](https://github.com/huggingface/oppi) harness with per-model prompt profiles:

- **oppi** (vendored from `huggingface/oppi`, Apache 2.0) replaces Pi's four tools (`bash`, `read`, `edit`, `write`) with its versions — default timeout, background jobs that survive, head+tail truncation, diff results, argument aliases — and sets a compact system prompt.
- a **profile** is selected from the active model and its compact prompt fragment is appended to that prompt exactly once.
- a **section bridge** restores the prompt sections a forced prompt drops (Pi's tools/rules/docs/skills/model sections and custom sections such as pi-agents' and codemode's), so other extensions keep working.

It evolved from the Cline `muse-code-harness` plugin (ported to pi as `muse-code-harness`): instead of one fixed set of Muse Spark conventions, it selects a profile from the active model.

## Profiles

- **`muse-spark`** — the original 8 Muse Spark engineering conventions (preserved verbatim). Also the **default** profile forced in `on` mode when no model matches (preserving the legacy "`/muse-harness on` always injected" semantics).
- **`muse-glimmer`** — Muse Glimmer 1.5 conventions from Meta's [prompting guide](https://dev.meta.ai/docs/muse-glimmer/prompting) and model card: native tool calls, never invent tool results, say so explicitly when evidence is unavailable, concise reasoning and tool-call sequences, follow the stated output format, stop when the completion condition is met, verify before the final answer. When the incoming system prompt already asks for verification (for example oppi's "verify the result, then reply with a short summary"), the verify bullet is dropped so the two overlays do not duplicate it. Muse Glimmer 1.5 uses the Muse Spark Open chat format (recipients: `self` for reasoning, `commentary` for progress updates, the tool name for a tool call, `user` for the final answer) and always reasons before answering; reasoning effort comes from the request (`low`/`medium`/`high`/`xhigh`; use `high` or `xhigh` for coding and agentic work). The profile deliberately does **not** set a `Reasoning strength` line, because Meta's guide says such a line in the system prompt overrides the request's `reasoning_effort` (Pi's thinking level). Recommended sampling is a server/model setting, not a prompt fragment: `temperature 1.0`, `top_p 0.95`, `top_k 64`. Muse Glimmer 1.0 is deliberately excluded: it uses a different chat format and reasoning controls.
- **`laguna-s-2.1`** — compact tool-schema discipline for the Laguna S 2.1 / Poolside family.

Footer status shows the **mode**, the **detected profile** (or `none`), and whether a **project override** is active, e.g. `model-harness auto (Muse Spark)` or `model-harness off (none: z-ai/glm-5.2, override)`.

## Install

From GitHub (recommended):

```bash
pi install git:github.com/tim-mcdonald/model-harness
```

Or load a local checkout for one run:

```bash
pi -e ./model-harness
```

## Vendored oppi

`vendor/oppi/oppi.ts` and `vendor/oppi/LICENSE` are copied verbatim from [huggingface/oppi](https://github.com/huggingface/oppi) (Apache License 2.0). See `vendor/oppi/UPSTREAM.md`; the vendored commit is recorded in `vendor/oppi/UPSTREAM.json`.

Keep `vendor/oppi/oppi.ts` byte-identical to upstream — local integration lives in `index.ts` and `sections.ts`. To pull upstream updates:

```bash
node scripts/sync-oppi.mjs          # pull the latest main into vendor/oppi/
node scripts/sync-oppi.mjs --check  # exit 1 when upstream has a newer commit
```

The script resolves the latest `main` commit with `git ls-remote`, downloads the files from `raw.githubusercontent.com`, rewrites them when they differ, and records the commit in `UPSTREAM.json`.

## Settings

- `modelHarness.sections` (boolean, default `true`) — set `false` in `settings.json` to skip the section bridge and keep the lean prompt (oppi's prompt + the profile fragment only), e.g. for a subagent agent dir.

## Per-project overrides

Each profile can be overridden per project via a markdown file at the project's `.pi` config dir:

- `.pi/model-harness/muse-spark.md` — replaces the bundled Muse Spark conventions.
- `.pi/model-harness/muse-glimmer.md` — replaces the bundled Muse Glimmer 1.5 fragment.
- `.pi/model-harness/laguna-s-2.1.md` — replaces the bundled Laguna S 2.1 fragment.

If a profile's override file is absent, the bundled fragment is used. To **add a profile later**, add one `ProfileDef` entry in `profiles.ts` (a matcher regex, a label, and a prompt fragment) — no other code changes are needed.

### Legacy override (Muse Spark only)

For backward compatibility, `.pi/conventions.md` still replaces the Muse Spark conventions when no `.pi/model-harness/muse-spark.md` exists. (The legacy file is ignored by other profiles.)

Overrides are read lazily on first use and re-read on a new session, a model switch to that profile, or `/model-harness reload`.

## Control

`/model-harness` is the primary command. `/muse-harness` remains as a compatibility alias and does exactly the same thing.

By default the extension runs in **auto mode**: it injects only the profile detected from the active model. `muse-glimmer` / `muse-image` do **not** match `muse-spark`; recognizable Muse Glimmer **1.5** identifiers match `muse-glimmer` (Muse Glimmer 1.0 does not), and only recognizable Laguna S 2.1 / Poolside identifiers match `laguna-s-2.1`.

- `/model-harness` (or `/muse-harness`) — show status and the active fragment source.
- `/model-harness auto` — follow the active model (default).
- `/model-harness on` — always inject (the detected profile, or the default `muse-spark` profile if none matches).
- `/model-harness off` — never inject.
- `/model-harness reload` — re-read project overrides without starting a new session.

### Modes at a glance

| Mode | Muse Spark model | Muse Glimmer 1.5 model | Laguna S 2.1 model | Unrelated model |
|------|------------------|------------------------|--------------------|-----------------|
| `auto` | injects `muse-spark` | injects `muse-glimmer` | injects `laguna-s-2.1` | nothing |
| `on`   | injects `muse-spark` | injects `muse-glimmer` | injects `laguna-s-2.1` | injects default `muse-spark` |
| `off`  | nothing | nothing | nothing | nothing |

## Muse Glimmer 1.5 detection

Matches only a recognizable Muse Glimmer **1.5** identifier (`muse-glimmer-1.5`, tolerant of case and `-`/`_`/space separators, with an explicit `1`/`5` separator so versions like `1.50` don't false-match), such as `Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_S` or `Muse Glimmer 1.5`. Muse Glimmer 1.0, `muse-glimmer-1`, `muse-image`, Muse Spark, and unrelated models never match. The 1.5 requirement is deliberate: Meta's guide says Muse Glimmer 1.0 and 1.5 use different chat formats and reasoning controls.

### Where the Muse Glimmer 1.5 instructions come from

The `muse-glimmer` fragment and the notes above are drawn from Meta's own Muse Glimmer 1.5 documentation:

- [Prompting guide](https://dev.meta.ai/docs/muse-glimmer/prompting) — the Muse Spark Open chat format (recipients `self`, `commentary`, the tool name, `user`), the recommended system-prompt structure (role, Objective, Priority rules, Tools, Output, Completion), "Use native tool calls. Do not invent results", "If evidence is unavailable, return [explicit unknown]", "Stop when [condition]", and the rule that a `Reasoning strength` line in the system prompt takes precedence over `reasoning_effort`.
- [Recommended settings](https://dev.meta.ai/docs/muse-glimmer/recommended-settings) — `temperature 1.0`, `top_p 0.95`, `top_k 64`; `reasoning_effort` `low`/`medium`/`high`/`xhigh` (rendered strengths 8/32/256/512, default `xhigh`; `none` and `max` are rejected); the `muse` parsers; and the 1.0-vs-1.5 differences (chat format and reasoning controls).
- [Model card](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B) — Best Practices (sampling and reasoning effort: `high` or `xhigh` for complex problem solving, coding, and agentic tasks) and the model overview ("shorter reasoning traces and more concise tool-call sequences").
- [vLLM recipe](https://recipes.vllm.ai/meta-models/Muse-Glimmer-1.5-30B) — the same recommended sampling and `high`/`xhigh` effort for coding and agentic work.
- [Unsloth run guide](https://unsloth.ai/docs/models/muse-glimmer) — recommended settings and thinking settings (`high` or `xhigh` for coding, math, and agents that call several tools).

The fragment itself is the model-facing subset: native tool calls, no invented results, explicit unknown, concise reasoning and tool calls, follow the stated output format, stop when the completion condition is met, verify before the final answer.

## Laguna S 2.1 detection

Matches only a recognizable Laguna S 2.1 identifier (`laguna-s-2.1`, tolerant of case and `-`/`_`/space separators, with an explicit `2`/`1` separator so versions like `2.10` or `21` never false-match) **or** a recognizable Poolside provider/identifier. A Muse Spark model, a GLMs, Claude, GPT, Qwen, Kimi, etc. never matches.

## How it works

- `oppi(pi)` — registers oppi's four tools (`bash`, `read`, `edit`, `write`) and its `before_agent_start` handler, which sets the run's system prompt to oppi's prompt. `read`, `write` and `edit` are marked `executionMode: "sequential"`, so a batch of tool calls from one assistant message that contains one of them runs one call at a time instead of racing bash (bash-only batches still run in parallel).
- `session_start` — sets the footer status (content is read lazily on first use, so nothing is read from disk unless a profile becomes active).
- `model_select` — updates the footer status when the model changes (auto mode flips on/off with it).
- `before_agent_start` — appends the active profile's fragment to the chained system prompt for the run, **exactly once** (each fragment is prefixed with a `<!-- model-harness:<profile> -->` marker and is skipped if already present; pi rebuilds the system prompt fresh per run, so profiles never leak across model switches). Runs after oppi's handler, so the fragment lands on oppi's prompt.
- `before_provider_request` — appends the sections the request's system message is missing: Pi's tools/rules/docs/skills/model sections and the custom sections other extensions added (pi-agents, codemode, ...). Sections already present are left alone.
- `session_shutdown` — clears the footer status.

## Tests & typecheck

The core (`profiles.ts`, `sections.ts`) is pure (no pi imports) and unit-tested. The wiring (`index.ts`, including the vendored oppi) is exercised in-process against a fake pi context.

```bash
# run the suite (Node 24+ has built-in TypeScript type stripping; no compile step)
node --test

# typecheck (no production files are added: node_modules holds symlinks into
# the globally installed pi package so imports resolve under plain node/tsc)
npx -p typescript tsc -p test/tsconfig.json
```

Run them from the extension directory.
