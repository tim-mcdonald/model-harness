/**
 * model-harness — a small, model-aware harness extension for pi.
 *
 * It is the evolution of the "muse-code-harness" plugin: instead of injecting
 * one fixed set of Muse Spark engineering conventions, it selects a named
 * *profile* from the active model and appends that profile's compact prompt
 * fragment to the run's system prompt exactly once.
 *
 * Profiles:
 *   - muse-spark     the original 8 Muse Spark engineering conventions
 *                    (preserved verbatim; also the default for `on` mode)
 *   - muse-glimmer   Muse Glimmer 1.5 conventions from Meta's prompting guide
 *                    and model card (native tool calls, no invented results,
 *                    explicit unknown, concise reasoning/tool calls, stop when done)
 *   - laguna-s-2.1   compact, evidence-based tool-schema discipline for the
 *                    Laguna S 2.1 / Poolside family
 *
 * Modes:
 *   - auto  (default) inject only the profile detected from the active model
 *   - on    force injection (detected profile, or muse-spark fallback)
 *   - off   never inject
 *
 * Control:
 *   /model-harness auto|on|off   set mode (default auto)
 *   /model-harness reload        re-read project overrides for every profile
 *   /model-harness                show status
 *   /muse-harness ...             legacy alias for /model-harness
 *
 * Per-project overrides (override bundled content for a project):
 *   .pi/model-harness/muse-spark.md    replaces the Muse Spark conventions
 *   .pi/model-harness/muse-glimmer.md  replaces the Muse Glimmer 1.5 fragment
 *   .pi/model-harness/laguna-s-2.1.md  replaces the Laguna S 2.1 fragment
 * Legacy: .pi/conventions.md still replaces Muse Spark only, when no
 * .pi/model-harness/muse-spark.md exists.
 *
 * Behavior is intentionally tiny: no routing, no provider configuration, no
 * inference-parameter manipulation, no generic tool repair. Adding a profile
 * is one PROFILES entry (matcher + fragment + label).
 */
import { CONFIG_DIR_NAME, type ExtensionAPI, type ExtensionContext } from "@earendil-works/pi-coding-agent";

import {
	type LoadedProfile,
	type ModelLike,
	type Mode,
	type ProfileDef,
	PROFILES,
	DEFAULT_PROFILE,
	appendOverlay,
	dedupeOverlay,
	detectProfile,
	loadProfile,
	parseCommandArg,
	resolveProfile,
	setConfigDirName,
	statusText,
} from "./profiles.ts";

const STATUS_KEY = "model-harness";
/** Cleared too on shutdown so a key rename never leaves a stale footer. */
const LEGACY_STATUS_KEY = "muse-harness";

export default function modelHarness(pi: ExtensionAPI) {
	// Let the pi-core config dir name flow through to file resolution so the
	// extension honors rebranded distributions, matching the original plugin.
	setConfigDirName(CONFIG_DIR_NAME);

	let mode: Mode = "auto";
	/** effective profile id -> last-loaded override state for the cwd. */
	const cache = new Map<string, { cwd: string; loaded: LoadedProfile }>();

	/** Load (and cache) a profile's content for the current cwd. */
	const loadFor = (profile: ProfileDef, cwd: string): LoadedProfile => {
		const hit = cache.get(profile.id);
		if (hit && hit.cwd === cwd) return hit.loaded;
		const loaded = loadProfile(profile, cwd);
		cache.set(profile.id, { cwd, loaded });
		return loaded;
	};

	/** Effective profile for the active model + mode, or undefined. */
	const effectiveProfile = (model: ModelLike | undefined): ProfileDef | undefined =>
		resolveProfile(mode, model);

	const refreshStatus = (ctx: ExtensionContext) => {
		const profile = effectiveProfile(ctx.model);
		const loaded = profile ? loadFor(profile, ctx.cwd) : undefined;
		if (ctx.hasUI) {
			ctx.ui.setStatus(STATUS_KEY, statusText(mode, ctx.model, loaded?.overridden ?? false));
		}
	};

	// Load nothing eagerly at startup; content is read lazily on first use so
	// nothing is injected or read from disk unless a profile becomes active.
	pi.on("session_start", async (_event, ctx) => {
		refreshStatus(ctx);
	});

	// Clear footer status when the session is torn down (switches, reload, quit).
	pi.on("session_shutdown", async (_event, ctx) => {
		if (ctx.hasUI) {
			ctx.ui.setStatus(STATUS_KEY, undefined);
			ctx.ui.setStatus(LEGACY_STATUS_KEY, undefined);
		}
	});

	// In auto mode the footer flips with the active model.
	pi.on("model_select", async (_event, ctx) => {
		refreshStatus(ctx);
	});

	// Append the active profile's overlay to the system prompt for the run,
	// exactly once (the marker guard skips re-injection within a run).
	pi.on("before_agent_start", async (event, ctx) => {
		const profile = effectiveProfile(ctx.model);
		if (!profile) return;
		const loaded = loadFor(profile, ctx.cwd);
		const content = dedupeOverlay(profile, loaded.content, event.systemPrompt);
		return { systemPrompt: appendOverlay(event.systemPrompt, profile, content) };
	});

// Shared command logic for both the /model-harness command and the
	// /muse-harness legacy alias.
	const runCommand = async (args: string | undefined, ctx: ExtensionContext) => {
		const arg = parseCommandArg(args);
		if (arg === "invalid") {
			ctx.ui.notify("Usage: /model-harness [auto|on|off|reload]", "warning");
			return;
		}
		if (arg === "auto" || arg === "on" || arg === "off") {
			mode = arg;
		} else if (arg === "reload") {
			cache.clear();
		}

		refreshStatus(ctx);
		const profile = effectiveProfile(ctx.model);
		if (!profile) {
			const name = ctx.model?.id ?? "no model";
			ctx.ui.notify(`model-harness ${mode} — not injecting (no profile for ${name})`, "info");
			return;
		}
		const loaded = loadFor(profile, ctx.cwd);
		ctx.ui.notify(
			mode !== "off"
				? `model-harness ${mode} (${profile.label}) — injecting from ${loaded.source.kind === "override" ? "project override" : "bundled"}`
				: `model-harness off — not injecting`,
			"info",
		);
	};

	pi.registerCommand("model-harness", {
		description: "Show or control model-harness injection: /model-harness [auto|on|off|reload]. (alias: /muse-harness)",
		handler: runCommand,
	});

	// Legacy compatibility alias — delegates to the same logic.
	pi.registerCommand("muse-harness", {
		description: "Alias for /model-harness: /muse-harness [auto|on|off|reload]",
		handler: runCommand,
	});
}
