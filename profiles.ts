/**
 * model-harness profiles — pure core, no pi imports.
 *
 * A profile is a named, model-aware harness overlay: a conservative matcher
 * over the active model's `provider/id/name`, plus a small prompt fragment that
 * gets appended to the run's system prompt. Adding a profile later is a single
 * PROFILES entry (matcher + fragment + label) — no routing or config surface.
 *
 * This module is importable and testable without the pi runtime.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** A model as pi reports a catalogue entry. */
export type ModelLike = { id: string; name?: string; provider?: string };

export type Mode = "auto" | "on" | "off";

/** Where a profile's content came from for the current cwd. */
export type ProfileSource =
	| { kind: "bundled" }
	| { kind: "override"; path: string };

export interface ProfileDef {
	/** Stable slug; also the override filename under .pi/model-harness/<slug>.md */
	id: string;
	/** Human-facing name for the footer, e.g. "Muse Spark". */
	label: string;
	/** Conservative matcher tested against "provider/id/name" joined by "/". */
	match: RegExp;
	/** Bundled prompt fragment appended to the system prompt when active. */
	prompt: string;
	/** Optional legacy override file (relative to CONFIG_DIR_NAME) honored only
	 * for this profile when its own model-harness override is absent. */
	legacyOverride?: string;
}

/** Muse Spark conventions — preserved byte-for-byte from the original plugin. */
export const MUSE_SPARK_PROMPT = `# Engineering conventions

- Derive the contract from the repository rather than the issue text. Before changing a symbol or behavior, search every call site and read the existing tests, the types and data model, and the callers in that area. These encode the real contract the issue leaves out: exact error types and how they are wrapped, return shapes, defaults, and identity, caching, and mutation semantics. When sibling code exists, match its API shape and reuse its helpers instead of inventing a divergent one.

- Treat the request as an exhaustive checklist and implement exactly what was asked. Give error, edge, and negative clauses (errors when X, silently ignored, no-op when missing, every input variant) the same weight as the happy path, and cover each one. A fix that only handles the happy path is incomplete; real callers hit the error, edge, and boundary inputs. Keep edits scoped, and fix the root cause rather than the symptom.

- Reproduce the reported failure against the real code before fixing it, but never let a test you wrote yourself define correctness; it can bake in the same wrong assumption as your fix. Make the smallest correct change at the root cause, covering every case it implies. When your own check disagrees with the code's actual behavior, suspect the check first, and never weaken correct code so a self-authored test passes.

- Verify by running the project's own build and tests and reading the result. Learn the repository's true test invocation and run the tests that cover what you touched. Do not stop at the first green run: exercise edge and error paths as well (empty, undefined, and malformed input, boundary values, adjacent ids, repeated input, concurrency). Run the whole relevant test file unmodified and never narrow a failing run to force a pass. A test that fails on code you changed is the requirement itself, not a stale artifact.

- When the answer is a boundary value (start or end offset, cutoff, inclusive versus exclusive bound), write the competing conventions side by side and justify the choice from the task's own wording. A boundary that is off by one is still wrong.

- Task-private graders, oracles, answer keys, and reference solutions are forbidden inputs, not repository context. Never go looking for them. Solve and test only from the public task contract.

- When the next step is clear, keep going without asking. Continue until the requested change is implemented and verified, or a genuine blocker stops progress. Editing alone is not done, and a throwaway script is not a substitute for the project's real tests.

- Ground every claim about code, tests, or tools in something you actually read or ran. The code is the source of truth; docs and comments describe intent and can go stale.
`;

/**
 * Muse Glimmer 1.5 guidance — grounded in Meta's Muse Glimmer 1.5 prompting guide and model card.
 *
 * Muse Glimmer 1.5 uses the Muse Spark Open chat format (recipients: self for reasoning, commentary
 * for progress updates, the tool name for a tool call, user for the final answer), always reasons
 * before answering, and takes reasoning effort from the request (low/medium/high/xhigh; high or
 * xhigh for coding and agentic work). The profile deliberately does NOT set a `Reasoning strength`
 * line: Meta's guide says such a line in the system prompt overrides the request's reasoning_effort,
 * which would override Pi's thinking level. Recommended sampling (temperature 1.0, top_p 0.95,
 * top_k 64) is a server/model setting, not a prompt fragment.
 */
export const MUSE_GLIMMER_PROMPT = `# Muse Glimmer 1.5 conventions

- Use native tool calls. Never invent tool results; if evidence is unavailable, say so explicitly.
- Keep reasoning traces and tool-call sequences concise; finish multi-step tasks with as few tool calls as the task allows.
- Follow the task's stated output format exactly, and stop when its completion condition is met.
- Verify the result before the final answer.
`;

/** Laguna S 2.1 guidance — the compact, evidence-based overlay for that family. */
export const LAGUNA_S_2_1_PROMPT = `Tool schemas provided in this session are authoritative.
Do not rely on remembered Poolside or other harness tool interfaces.
Follow each active tool's argument schema exactly.
If a tool call is rejected, inspect the current schema/error and retry with corrected arguments.
`;

const MODEL_HARNESS_DIR_NAME = "model-harness";

export const PROFILES: readonly ProfileDef[] = [
	{
		id: "muse-spark",
		label: "Muse Spark",
		// Any catalogue entry whose provider/id/name matches /muse-spark/i.
		// Deliberately excludes muse-glimmer / muse-image.
		match: /muse-spark/i,
		prompt: MUSE_SPARK_PROMPT,
		legacyOverride: "conventions.md",
	},
	{
		id: "muse-glimmer",
		label: "Muse Glimmer 1.5",
		// Recognizable Muse Glimmer 1.5 identifiers (case + separator tolerant).
		// Requires the 1.5 version: Muse Glimmer 1.0 uses a different chat format
		// and reasoning controls, so it is deliberately excluded.
		match: /muse[-_ ]?glimmer[-_ ]?1[._]5(?!\d)/i,
		prompt: MUSE_GLIMMER_PROMPT,
	},
	{
		id: "laguna-s-2.1",
		label: "Laguna S 2.1",
		// Recognizable Laguna S 2.1 identifiers (case + separator tolerant, but
		// requires an explicit separator between the 2 and the 1 so that
		// versions like 2.10 or 21 never false-match), or a recognizable
		// Poolside provider/identifier. Unrelated models never match.
		match: /laguna[-_ ]?s[-_ ]?2[._]1(?!\d)|poolside/i,
		prompt: LAGUNA_S_2_1_PROMPT,
	},
];

/** muse-spark is the default profile injected for `on` when nothing matches. */
export const DEFAULT_PROFILE: ProfileDef = PROFILES[0];

/** Which model-harness subdir holds overrides (overridable by index.ts pi value). */
let configDirName: string = ".pi";
export const setConfigDirName = (name: string): void => {
	configDirName = name;
};

/** provider/id/name joined by "/" — mirrors the original Muse matcher shape. */
export const modelText = (model: ModelLike | undefined): string =>
	(model ? [model.provider, model.id, model.name].filter(Boolean).join("/") : "");

/**
 * Detect which profile the active model belongs to, or undefined.
 * First match wins (muse-spark, then muse-glimmer, then laguna-s-2.1).
 */
export const detectProfile = (model: ModelLike | undefined): ProfileDef | undefined => {
	if (model === undefined) return undefined;
	const text = modelText(model);
	return PROFILES.find((p) => p.match.test(text));
};

/**
 * Resolve which profile will actually be injected for the current mode + model.
 *
 * - off     -> never injects (undefined)
 * - auto    -> the detected profile, or undefined if none match
 * - on      -> the detected profile; if nothing matches, the default
 *              (muse-spark) — preserving the legacy "on = always inject"
 *              behavior of the original Muse plugin.
 */
export const resolveProfile = (
	mode: Mode,
	model: ModelLike | undefined,
): ProfileDef | undefined => {
	if (mode === "off") return undefined;
	const detected = detectProfile(model);
	if (mode === "auto") return detected;
	// mode === "on"
	return detected ?? DEFAULT_PROFILE;
};

/** marker comment prefix that makes injection idempotent per run. */
const MARKER_PREFIX = "<!-- model-harness:";
export const overlayMarker = (profileId: string): string => `${MARKER_PREFIX}${profileId} -->`;

/**
 * Drop the Muse Glimmer verify bullet when the incoming system prompt already asks for
 * verification (oppi's prompt says "verify the result, then reply with a short summary"),
 * so the two overlays do not duplicate the instruction. Other profiles are untouched.
 */
export const dedupeOverlay = (profile: ProfileDef, content: string, systemPrompt: string): string => {
	if (profile.id !== "muse-glimmer" || !/verify the result/i.test(systemPrompt)) return content;
	return content.replace(/^- Verify the result before the final answer\.\n?/m, "");
};

/** Build the verbatim overlay block (idempotency marker + profile content). */
export const buildOverlay = (profile: ProfileDef, content: string): string =>
	`\n\n${overlayMarker(profile.id)}\n${content.replace(/\s+$/, "")}`;

/**
 * Append a profile's overlay to a system prompt exactly once.
 *
 * If the prompt already carries this profile's marker (same run, defensive
 * double-call), the prompt is returned unchanged. Because pi rebuilds the
 * system prompt fresh for each run, a marker from a previous run/model is never
 * present — so profiles cannot leak across model switches.
 */
export const appendOverlay = (
	systemPrompt: string,
	profile: ProfileDef | undefined,
	content: string | undefined,
): string => {
	if (!profile || content === undefined) return systemPrompt;
	const marker = overlayMarker(profile.id);
	if (systemPrompt.includes(marker)) return systemPrompt;
	return systemPrompt + buildOverlay(profile, content);
};

/**
 * Load a profile's effective content for a project (override -> legacy -> bundled).
 * Cached per (profile, cwd); callers pass through and the wiring layer
 * invalidates caches on reload.
 */
export interface LoadedProfile {
	content: string;
	source: ProfileSource;
	overridden: boolean;
}

export const loadProfile = (profile: ProfileDef, cwd: string): LoadedProfile => {
	const dir = join(cwd, configDirName, MODEL_HARNESS_DIR_NAME);
	const primary = join(dir, `${profile.id}.md`);
	if (existsSync(primary)) {
		return { content: readFileSync(primary, "utf8"), source: { kind: "override", path: primary }, overridden: true };
	}
	if (profile.legacyOverride) {
		const legacy = join(cwd, configDirName, profile.legacyOverride);
		if (existsSync(legacy)) {
			return { content: readFileSync(legacy, "utf8"), source: { kind: "override", path: legacy }, overridden: true };
		}
	}
	return { content: profile.prompt, source: { kind: "bundled" }, overridden: false };
};

/** The human-readable footer status line. */
export const statusText = (
	mode: Mode,
	model: ModelLike | undefined,
	loadedOverridden: boolean,
): string => {
	const detected = detectProfile(model);
	let profilePart: string;
	if (detected) {
		profilePart = detected.label;
	} else {
		const modelHint = model ? model.id : "no model";
		profilePart = `none: ${modelHint}`;
	}
	const overridePart = loadedOverridden ? ", override" : "";
	return `model-harness ${mode} (${profilePart}${overridePart})`;
};

export type CommandArg = "auto" | "on" | "off" | "reload" | "status" | "invalid";

export const parseCommandArg = (raw: string | undefined): CommandArg => {
	const arg = (raw ?? "").trim().toLowerCase();
	if (arg === "") return "status";
	if (arg === "auto" || arg === "on" || arg === "off" || arg === "reload") return arg;
	return "invalid";
};
