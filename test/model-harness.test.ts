import { before, test } from "node:test";
import { mkdtempSync } from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { tmpdir } from "node:os";
import { join } from "node:path";

import assert from "node:assert/strict";

import {
	type ModelLike,
	PROFILES,
	DEFAULT_PROFILE,
	appendOverlay,
	dedupeOverlay,
	detectProfile,
	loadProfile,
	overlayMarker,
	parseCommandArg,
	resolveProfile,
	setConfigDirName,
	statusText,
} from "../profiles.ts";

/** Per-test unique temp dir (os.tmpdir + mkdtempSync) — portable across node versions. */
const mkTmp = (): string => mkdtempSync(join(tmpdir(), "mh-"));

/** Look a profile up by id so tests do not depend on PROFILES order. */
const profileById = (id: string) => PROFILES.find((p) => p.id === id)!;

test("Muse Spark profile: matches the active catalog id", () => {
	const m: ModelLike = { id: "muse-spark-1.2", provider: "opencode" };
	assert.equal(detectProfile(m)?.id, "muse-spark");
});

test("Muse Spark profile: matches on the name field too", () => {
	const m: ModelLike = { id: "gpt-5", provider: "openai", name: "muse-spark-pro" };
	assert.equal(detectProfile(m)?.id, "muse-spark");
});

test("Muse Spark profile: glimmer/image models do NOT match", () => {
	for (const m of [
		{ id: "muse-glimmer-1", provider: "opencode" },
		{ id: "muse-image-1", provider: "opencode" },
		{ id: "spark-1.2", provider: "opencode" },
	]) {
		assert.equal(detectProfile(m), undefined, JSON.stringify(m));
	}
});

test("Muse Glimmer 1.5 profile: matches the active catalog id", () => {
	const m: ModelLike = { id: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_S", provider: "omlx" };
	assert.equal(detectProfile(m)?.id, "muse-glimmer");
});

test("Muse Glimmer 1.5 profile: case and separator tolerant", () => {
	const idVariants = [
		"muse-glimmer-1.5",
		"Muse_Glimmer_1.5",
		"Muse Glimmer 1.5",
		"muse-glimmer-1.5-30b-int4-q4_k",
		"MUSE-GLIMMER-1.5-30B",
		"muse-glimmer-1.5-30b-nvfp4",
	];
	for (const id of idVariants) {
		const m: ModelLike = { id, provider: "omlx" };
		assert.equal(detectProfile(m)?.id, "muse-glimmer", id);
	}
});

test("Muse Glimmer 1.5 profile: 1.0 and look-alikes do NOT match", () => {
	for (const id of ["muse-glimmer-1.0", "muse-glimmer-1", "muse-glimmer-1.50", "muse-glimmer-15", "muse-image-1.5"]) {
		const m: ModelLike = { id, provider: "omlx" };
		assert.equal(detectProfile(m), undefined, id);
	}
	// A Muse Spark model still resolves to muse-spark, never muse-glimmer.
	assert.equal(detectProfile({ id: "muse-spark-1.2", provider: "opencode" })?.id, "muse-spark");
});

test("Laguna S 2.1 profile: matches poolside/laguna-s-2.1", () => {
	const m: ModelLike = { id: "laguna-s-2.1", provider: "poolside" };
	assert.equal(detectProfile(m)?.id, "laguna-s-2.1");
});

test("Laguna S 2.1 profile: case and separator tolerant", () => {
	const idVariants = [
		"laguna-s-2.1",
		"Laguna_S_2.1",
		"laguna s 2.1",
		"laguna-s2.1",
		"LAGUNA-S-2.1-pro",
	];
	for (const id of idVariants) {
		const m: ModelLike = { id, provider: "poolside" };
		assert.equal(detectProfile(m)?.id, "laguna-s-2.1", id);
	}
});

test("Laguna S 2.1 profile: Poolside provider alone is a recognizable identifier (matches)", () => {
	// Per spec, a recognizable Poolside identifier matches even when the model
	// id is not itself a laguna-s-2.1 string.
	assert.equal(detectProfile({ id: "coder-7b", provider: "poolside" })?.id, "laguna-s-2.1");
});

test("Laguna S 2.1 profile: does NOT match unrelated versions (non-poolside provider)", () => {
	// With a non-poolside provider, only the explicit laguna-s-2.1 identifier
	// qualifies — version look-alikes and other laguna-named variants must not.
	for (const id of ["laguna-s-2.0", "laguna-s-2", "laguna-s-2.10", "laguna-s-21", "laguna-mini"]) {
		const m: ModelLike = { id, provider: "meta" };
		assert.equal(detectProfile(m), undefined, id);
	}
});

test("Unrelated model: no profile detected (none)", () => {
	for (const m of [
		{ id: "glm-5.2", provider: "z-ai" },
		{ id: "claude-sonnet-4", provider: "anthropic" },
		{ id: "gpt-5", provider: "openai" },
		{ id: "qwen-max", provider: "tencent" },
		{ id: "kimi-k2", provider: "moonshot" },
	]) {
		assert.equal(detectProfile(m), undefined, JSON.stringify(m));
	}
});

test("auto mode: injects the detected profile; unrelated model -> none", () => {
	assert.equal(resolveProfile("auto", { id: "muse-spark-1.2", provider: "opencode" })?.id, "muse-spark");
	assert.equal(
		resolveProfile("auto", { id: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_S", provider: "omlx" })?.id,
		"muse-glimmer",
	);
	assert.equal(
		resolveProfile("auto", { id: "laguna-s-2.1", provider: "poolside" })?.id,
		"laguna-s-2.1",
	);
	assert.equal(resolveProfile("auto", { id: "glm-5.2", provider: "z-ai" }), undefined);
});

test("on mode: detected profile; falls back to the default (muse-spark) for unknown models", () => {
	assert.equal(resolveProfile("on", { id: "laguna-s-2.1", provider: "poolside" })?.id, "laguna-s-2.1");
	assert.equal(resolveProfile("on", { id: "glm-5.2", provider: "z-ai" })?.id, DEFAULT_PROFILE.id);
});

test("off mode: never resolves a profile", () => {
	assert.equal(resolveProfile("off", { id: "muse-spark-1.2", provider: "opencode" }), undefined);
});

test("model switching changes the active profile (and never leaks the old one)", () => {
	const base = "base system prompt";
	const g = base;

	// Run starts with a Muse Spark model.
	let prompt = appendOverlay(g, resolveProfile("auto", { id: "muse-spark-1.2", provider: "opencode" }), loadProfile(PROFILES[0], process.cwd()).content);
	assert.ok(prompt.startsWith(base + "\n\n"));
	assert.ok(prompt.includes(overlayMarker("muse-spark")));
	assert.ok(!prompt.includes(overlayMarker("laguna-s-2.1")));

	// A new run after a model switch rebuilds from a fresh base prompt (pi's
	// contract), so the previous marker is never carried over.
	const afterSwitch = appendOverlay(
		g, // fresh base — not the mutated prompt
		resolveProfile("auto", { id: "laguna-s-2.1", provider: "poolside" }),
		loadProfile(profileById("laguna-s-2.1"), process.cwd()).content,
	);
	assert.ok(afterSwitch.includes(overlayMarker("laguna-s-2.1")));
	assert.ok(!afterSwitch.includes(overlayMarker("muse-spark")));
assert.equal(afterSwitch.indexOf(overlayMarker("laguna-s-2.1")), g.length + 2); // appended once, right after the separator (no leading dup)
});

test("no duplicate prompt injection within a run (marker idempotency)", () => {
	const profile = PROFILES[0];
	const content = profile.prompt;
	const base = "system prompt";
	const once = appendOverlay(base, profile, content);
	assert.ok(once.includes(overlayMarker("muse-spark")));
	const twice = appendOverlay(once, profile, content); // same run, called again
	assert.equal(twice, once); // unchanged -> injected exactly once
});

test("dedupeOverlay drops the Muse Glimmer verify bullet when the prompt already asks for it", () => {
	const glimmer = profileById("muse-glimmer");
	const oppiLike = "You are oppi. Work until the task is fully done, verify the result, then reply with a short summary.";
	const deduped = dedupeOverlay(glimmer, glimmer.prompt, oppiLike);
	assert.ok(!deduped.includes("Verify the result before the final answer."));
	assert.ok(deduped.includes("Use native tool calls."));
	// Without the incoming instruction the bullet stays.
	assert.equal(dedupeOverlay(glimmer, glimmer.prompt, "base prompt"), glimmer.prompt);
	// Other profiles are never touched.
	const spark = profileById("muse-spark");
	assert.equal(dedupeOverlay(spark, spark.prompt, oppiLike), spark.prompt);
});

test("appendOverlay is a no-op when no profile / no content", () => {
	const base = "system prompt";
	assert.equal(appendOverlay(base, undefined, undefined), base);
	assert.equal(appendOverlay(base, undefined, "anything"), base);
	assert.equal(appendOverlay(base, PROFILES[0], undefined), base);
});

test("profile-specific override loading: .pi/model-harness/<id>.md wins", async (t) => {
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	const harnessDir = path.join(cwd, ".pi", "model-harness");
	fs.mkdirSync(harnessDir, { recursive: true });

	const primaryOverride = "OVERRIDE-MUSE-CONTENT";
	fs.writeFileSync(path.join(harnessDir, "muse-spark.md"), primaryOverride);
	const legacyOverride = "LEGACY-CONVENTIONS";
	fs.writeFileSync(path.join(cwd, ".pi", "conventions.md"), legacyOverride);

	setConfigDirName(".pi");
	// The explicit model-harness override takes precedence over the legacy file.
	const loaded = loadProfile(PROFILES[0], cwd);
	assert.equal(loaded.overridden, true);
	assert.equal(loaded.content, primaryOverride);
	assert.equal(loaded.source.kind, "override");
});

test("legacy .pi/conventions.md still overrides muse-spark when no model-harness file exists", async (t) => {
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });
	fs.writeFileSync(path.join(cwd, ".pi", "conventions.md"), "LEGACY-ONLY");

	setConfigDirName(".pi");
	const loaded = loadProfile(PROFILES[0], cwd);
	assert.equal(loaded.overridden, true);
	assert.equal(loaded.content, "LEGACY-ONLY");
	assert.equal(loaded.source.kind, "override");
});

test("laguna-s-2.1 has no legacy override slot (legacy .pi/conventions.md does not apply to it)", async (t) => {
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });
	fs.writeFileSync(path.join(cwd, ".pi", "conventions.md"), "NOT-FOR-LAGUNA");

	setConfigDirName(".pi");
	const laguna = profileById("laguna-s-2.1");
	const loaded = loadProfile(laguna, cwd);
	assert.equal(loaded.overridden, false);
	assert.equal(loaded.content, laguna.prompt);
});

test("profile-specific override loading for laguna-s-2.1", async (t) => {
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	const harnessDir = path.join(cwd, ".pi", "model-harness");
	fs.mkdirSync(harnessDir, { recursive: true });
	fs.writeFileSync(path.join(harnessDir, "laguna-s-2.1.md"), "CUSTOM-LAGUNA");

	setConfigDirName(".pi");
	const loaded = loadProfile(profileById("laguna-s-2.1"), cwd);
	assert.equal(loaded.overridden, true);
	assert.equal(loaded.content, "CUSTOM-LAGUNA");
});

test("profile-specific override loading for muse-glimmer (and no legacy slot)", async (t) => {
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	const harnessDir = path.join(cwd, ".pi", "model-harness");
	fs.mkdirSync(harnessDir, { recursive: true });
	fs.writeFileSync(path.join(cwd, ".pi", "conventions.md"), "NOT-FOR-GLIMMER");
	fs.writeFileSync(path.join(harnessDir, "muse-glimmer.md"), "CUSTOM-GLIMMER");

	setConfigDirName(".pi");
	const glimmer = PROFILES.find((p) => p.id === "muse-glimmer")!;
	const loaded = loadProfile(glimmer, cwd);
	assert.equal(loaded.overridden, true);
	assert.equal(loaded.content, "CUSTOM-GLIMMER");
	assert.equal(loaded.source.kind, "override");

	// Without its own override, the legacy conventions.md must not apply.
	const cwd2 = mkTmp();
	fs.mkdirSync(path.join(cwd2, ".pi"), { recursive: true });
	fs.writeFileSync(path.join(cwd2, ".pi", "conventions.md"), "LEGACY-ONLY");
	const bundled = loadProfile(glimmer, cwd2);
	assert.equal(bundled.overridden, false);
	assert.equal(bundled.content, glimmer.prompt);
});

test("reload re-reads overrides (cache invalidation)", async (t) => {
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	const harnessDir = path.join(cwd, ".pi", "model-harness");
	fs.mkdirSync(harnessDir, { recursive: true });
	fs.writeFileSync(path.join(harnessDir, "muse-spark.md"), "FIRST");
	setConfigDirName(".pi");

	// Prime the cache (loadProfile reads once per cwd).
	let loaded = loadProfile(PROFILES[0], cwd);
	assert.equal(loaded.content, "FIRST");

	// Mutate the file on disk...
	fs.writeFileSync(path.join(harnessDir, "muse-spark.md"), "SECOND");
	// ...and re-load: loadProfile itself always reads from disk (the cache lives
	// in the wiring layer), so a fresh call sees the new content.
	loaded = loadProfile(PROFILES[0], cwd);
	assert.equal(loaded.content, "SECOND");
});

test("statusText reports mode, detected profile, and override flag", () => {
	const muse = { id: "muse-spark-1.2", provider: "opencode" };
	const glimmer = { id: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_S", provider: "omlx" };
	const laguna = { id: "laguna-s-2.1", provider: "poolside" };
	const other = { id: "glm-5.2", provider: "z-ai" };

	assert.equal(statusText("auto", muse, false), "model-harness auto (Muse Spark)");
	assert.equal(statusText("auto", muse, true), "model-harness auto (Muse Spark, override)");
	assert.equal(statusText("auto", glimmer, false), "model-harness auto (Muse Glimmer 1.5)");
	assert.equal(statusText("auto", laguna, false), "model-harness auto (Laguna S 2.1)");
	assert.equal(statusText("on", other, false), "model-harness on (none: glm-5.2)");
	assert.equal(statusText("off", muse, false), "model-harness off (Muse Spark)");
	assert.equal(statusText("auto", other, false), "model-harness auto (none: glm-5.2)");
});

test("parseCommandArg classifies control inputs", () => {
	assert.equal(parseCommandArg(undefined), "status");
	assert.equal(parseCommandArg(""), "status");
	assert.equal(parseCommandArg("  AUTO "), "auto");
	assert.equal(parseCommandArg("on"), "on");
	assert.equal(parseCommandArg("OFF"), "off");
	assert.equal(parseCommandArg("reload"), "reload");
	assert.equal(parseCommandArg("bogus"), "invalid");
});

// --- Wiring tests: drive the real extension against a fake pi context. ---
type Handler = (event: unknown, ctx: unknown) => Promise<unknown> | unknown;
type Ctx = { cwd: string; model?: ModelLike; hasUI: boolean; ui: { setStatus: (k: string, v: unknown) => void; notify: (m: string, t: string) => void } };
type FakePi = { on: (name: string, cb: Handler) => void; registerCommand: (name: string, spec: { description: string; handler: (args: string, ctx: Ctx) => Promise<void> }) => void; events: Map<string, Handler>; commands: Map<string, (args: string, ctx: Ctx) => Promise<void>> };
const makePi = (): FakePi => ({
	events: new Map(),
	commands: new Map(),
	on(name, cb) {
		this.events.set(name, cb);
	},
	registerCommand(name, spec) {
		this.commands.set(name, spec.handler);
	},
});
const makeCtx = (pi: FakePi, model?: ModelLike, cwd = "/proj"): Ctx => ({
	cwd,
	model,
	hasUI: true,
	ui: { setStatus: () => {}, notify: () => {} },
});

let modelHarness: (pi: ExtensionAPI) => void;
before(async () => {
	modelHarness = (await import("../index.ts")).default as (pi: ExtensionAPI) => void;
});

test("wiring: extension registers both the new and legacy commands", () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	assert.ok(pi.commands.has("model-harness"), "model-harness command registered");
	assert.ok(pi.commands.has("muse-harness"), "muse-harness alias registered");
	assert.ok(pi.events.has("session_start"));
	assert.ok(pi.events.has("session_shutdown"));
	assert.ok(pi.events.has("model_select"));
	assert.ok(pi.events.has("before_agent_start"));
});

test("wiring: before_agent_start appends the Muse profile overlay once", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" });
	const ev = { systemPrompt: "base" };
	const ret = await pi.events.get("before_agent_start")!(ev, ctx);
	assert.ok(ret && typeof ret === "object" && "systemPrompt" in ret);
	const out = (ret as { systemPrompt: string }).systemPrompt;
	assert.ok(out.startsWith("base\n\n"));
	assert.ok(out.includes(overlayMarker("muse-spark")));
	assert.equal(out.split(overlayMarker("muse-spark")).length - 1, 1); // exactly once
});

test("wiring: before_agent_start appends the Muse Glimmer 1.5 overlay for the omlx model", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_S", provider: "omlx" });
	const ret = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.ok(ret && typeof ret === "object" && "systemPrompt" in ret);
	const out = (ret as { systemPrompt: string }).systemPrompt;
	assert.ok(out.startsWith("base\n\n"));
	assert.ok(out.includes(overlayMarker("muse-glimmer")));
	assert.ok(!out.includes(overlayMarker("muse-spark")));
	assert.equal(out.split(overlayMarker("muse-glimmer")).length - 1, 1); // exactly once
});

test("wiring: Muse Glimmer overlay drops the verify bullet when oppi already asks for it", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_S", provider: "omlx" });
	const oppiLike = "You are oppi. Work until the task is fully done, verify the result, then reply with a short summary.";
	const ret = await pi.events.get("before_agent_start")!({ systemPrompt: oppiLike }, ctx);
	const out = (ret as { systemPrompt: string }).systemPrompt;
	assert.ok(out.includes(overlayMarker("muse-glimmer")));
	assert.ok(!out.includes("Verify the result before the final answer."));
	assert.ok(out.includes("Use native tool calls."));
});

test("wiring: auto mode on an unrelated model injects nothing", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "glm-5.2", provider: "z-ai" });
	const ret = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.equal(ret, undefined); // handler returned nothing -> prompt unchanged
});

test("wiring: on mode injects on an unrelated model (legacy default = muse-spark)", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "glm-5.2", provider: "z-ai" });
	await pi.commands.get("model-harness")!("on", ctx); // set mode to on
	const ret = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.ok(ret && "systemPrompt" in (ret as object));
	assert.ok((ret as { systemPrompt: string }).systemPrompt.includes(overlayMarker("muse-spark")));
});

test("wiring: off mode never injects even for a Muse model", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" });
	await pi.commands.get("model-harness")!("off", ctx);
	const ret = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.equal(ret, undefined);
});

test("wiring: model switch changes the injected profile", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" });
	const injected = (await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx)) as { systemPrompt: string };
	assert.ok(injected.systemPrompt.includes(overlayMarker("muse-spark")));

	// Switch to a Laguna model via model_select, then a new run uses Laguna.
	ctx.model = { id: "laguna-s-2.1", provider: "poolside" };
	await pi.events.get("model_select")!({ model: ctx.model, previousModel: { id: "muse-spark-1.2", provider: "opencode" }, source: "set" }, ctx);

	const injected2 = (await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx)) as { systemPrompt: string };
	assert.ok(injected2.systemPrompt.includes(overlayMarker("laguna-s-2.1")));
	assert.ok(!injected2.systemPrompt.includes(overlayMarker("muse-spark"))); // no leak
});

test("wiring: set on -> auto reverts to model-gated behavior", async () => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "glm-5.2", provider: "z-ai" });

	// on injects (default muse-spark fallback)...
	await pi.commands.get("model-harness")!("on", ctx);
	const onRet = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.ok((onRet as { systemPrompt: string }).systemPrompt.includes(overlayMarker("muse-spark")));

	// ...back to auto: unrelated model -> no injection.
	await pi.commands.get("model-harness")!("auto", ctx);
	const autoRet = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.equal(autoRet, undefined);
});

test("wiring: invalid arg warns and reloads re-reads overrides", async () => {
	const pi = makePi();
	let notified = "";
	let notifyType = "";
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" });
	// monkeypatch ui.notify to capture
	ctx.ui.notify = (m, t) => { notified = m; notifyType = t; };
	await pi.commands.get("model-harness")!("huh", ctx);
	assert.equal(notifyType, "warning");
	assert.ok(notified.startsWith("Usage:"));
	// reload clears the override cache (no throw) and still notifies.
	await pi.commands.get("model-harness")!("reload", ctx);
	assert.equal(notified.startsWith("model-harness auto (Muse Spark)"), true);
});

test("wiring: reload reflects an override added to disk", async (t) => {
	const pi = makePi();
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const cwd = mkTmp();
	const fs = await import("node:fs");
	const path = await import("node:path");
	const harnessDir = path.join(cwd, ".pi", "model-harness");
	fs.mkdirSync(harnessDir, { recursive: true });
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" }, cwd);

	// Bundled content initially.
	let ret = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.ok((ret as { systemPrompt: string }).systemPrompt.includes(overlayMarker("muse-spark")));

	// Add a project override, then reload, then next run uses the override.
	fs.writeFileSync(path.join(harnessDir, "muse-spark.md"), "DISK-OVERRIDE");
	await pi.commands.get("model-harness")!("reload", ctx);

	const ret2 = await pi.events.get("before_agent_start")!({ systemPrompt: "base" }, ctx);
	assert.equal((ret2 as { systemPrompt: string }).systemPrompt.includes("DISK-OVERRIDE"), true);
});

test("wiring: footer status reflects mode + profile + override", async () => {
	const pi = makePi();
	let status = "";
	let statusKey = "";
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" });
	ctx.ui.setStatus = (k, v) => { statusKey = k; status = (v as string) ?? ""; };
	await pi.events.get("session_start")!({ reason: "startup" }, ctx);
	assert.equal(statusKey, "model-harness");
	assert.equal(status, "model-harness auto (Muse Spark)");
});

test("wiring: session_shutdown clears the footer (and the legacy key)", () => {
	const pi = makePi();
	const cleared: string[] = [];
	modelHarness(pi as unknown as Parameters<typeof modelHarness>[0]);
	const ctx = makeCtx(pi, { id: "muse-spark-1.2", provider: "opencode" });
	ctx.ui.setStatus = (k, v) => cleared.push(`${k}=${v}`);
	void pi.events.get("session_shutdown")!(undefined, ctx);
	assert.ok(cleared.includes("model-harness=undefined"));
	assert.ok(cleared.includes("muse-harness=undefined"));
});
