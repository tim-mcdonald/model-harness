/**
 * sections — restore the prompt sections that a forced system prompt drops.
 *
 * oppi replaces the whole system prompt for the run (forceSystemPrompt), so the
 * structured sections Pi would otherwise render never reach the model: Pi's own
 * tools/rules/docs/skills/model sections and the custom sections other extensions
 * add (pi-agents, codemode, ...). Extensions that add their instructions to
 * `event.systemPromptOptions.sections` run after this extension (they are packages
 * or builtins), so their sections are only complete once every before_agent_start
 * handler has run.
 *
 * `missingSections` builds the sections the request's system message is missing;
 * `appendToSystemMessage` appends them to the provider payload's leading system
 * message (OpenAI chat/responses, Anthropic, Google). Sections already present in
 * the system message are left alone.
 */
import {
	formatSkillsForPrompt,
	getDocsPath,
	getExamplesPath,
	getReadmePath,
	type NormalizedBuildSystemPromptOptions,
} from "@earendil-works/pi-coding-agent";

function docsSection(): string {
	return `Pi documentation (read only when the user asks about the harness itself, its SDK, extensions, themes, skills, or TUI):
- Main documentation: ${getReadmePath()}
- Additional docs: ${getDocsPath()}
- Examples: ${getExamplesPath()} (extensions, custom tools, SDK)
- When reading pi docs or examples, resolve docs/... under Additional docs and examples/... under Examples, not the current working directory
- When asked about: extensions (docs/extensions.md, examples/extensions/), themes (docs/themes.md), skills (docs/skills.md), prompt templates (docs/prompt-templates.md), TUI components (docs/tui.md), keybindings (docs/keybindings.md), SDK integrations (docs/sdk.md), custom providers (docs/custom-provider.md), adding models (docs/models.md), packages (docs/packages.md), environment variables (docs/environment-variables.md), MCP servers (docs/mcp.md), codemode scripts and non-LLM models such as classifiers and image models (docs/codemode.md)
- Before implementing harness changes, read the relevant docs and examples in full, following related cross-references.`;
}

function declaredTools(options: NormalizedBuildSystemPromptOptions): string[] {
	const hidden = new Set(options.hiddenTools ?? []);
	return (options.selectedTools ?? []).filter((name) => !hidden.has(name));
}

function toolsSection(options: NormalizedBuildSystemPromptOptions): string | undefined {
	const snippets = options.toolSnippets ?? {};
	const visible = declaredTools(options).filter((name) => !!snippets[name]);
	if (visible.length === 0) return undefined;
	const lines = visible.map((name) => `- ${name}: ${snippets[name]}`).join("\n");
	return `${lines}\n\nAdditional tools may be available.`;
}

function rulesSection(options: NormalizedBuildSystemPromptOptions): string | undefined {
	const declared = declaredTools(options);
	const rules: string[] = [];
	const seen = new Set<string>();
	const add = (rule: string) => {
		const normalized = rule.trim();
		if (!normalized || seen.has(normalized)) return;
		seen.add(normalized);
		rules.push(normalized);
	};
	const hasBash = declared.includes("bash");
	const hasPowerShell = declared.includes("powershell");
	const hasGrep = declared.includes("grep");
	const hasFind = declared.includes("find");
	const hasLs = declared.includes("ls");
	if ((hasBash || hasPowerShell) && !hasGrep && !hasFind && !hasLs) {
		if (hasBash && hasPowerShell) add("Use bash or PowerShell for file operations like listing, searching, and finding files");
		else if (hasPowerShell) add("Use PowerShell for file operations like listing, searching, and finding files");
		else add("Use bash for file operations like ls, rg, find");
	}
	for (const name of declared) for (const rule of options.toolGuidelines?.[name] ?? []) add(rule);
	for (const rule of options.promptGuidelines ?? []) add(rule);
	add("Be concise in your responses");
	add("Show file paths clearly when working with files");
	return rules.length ? rules.map((rule) => `- ${rule}`).join("\n") : undefined;
}

function modelSection(options: NormalizedBuildSystemPromptOptions): string | undefined {
	const model = options.model;
	if (!model) return undefined;
	const details = model.name === model.id ? `provider: ${model.provider}` : `id: ${model.id}, provider: ${model.provider}`;
	return `You are powered by the model ${model.name} (${details}).`;
}

/** The sections the request's system message is missing, rendered as Pi renders them. */
export function missingSections(options: NormalizedBuildSystemPromptOptions, systemText: string): string[] {
	const out: string[] = [];
	const has = (tag: string) => systemText.includes(`<${tag}>`);
	const push = (name: string, content: string | undefined) => {
		if (!content || has(name)) return;
		out.push(`<${name}>\n${content}\n</${name}>`);
	};
	push("tools", toolsSection(options));
	push("rules", rulesSection(options));
	push("docs", docsSection());
	if (options.skills?.length) {
		const skills = formatSkillsForPrompt(options.skills, "read").trim();
		if (skills) push("skills", skills);
	}
	push("model", modelSection(options));
	for (const [name, content] of Object.entries(options.sections ?? {})) {
		if (!content || has(name)) continue;
		out.push(`<${name}>\n${content}\n</${name}>`);
	}
	if (options.appendSystemPrompt && !systemText.includes(options.appendSystemPrompt)) out.push(options.appendSystemPrompt);
	return out;
}

/** The text of the payload's leading system message, across provider shapes. */
export function systemTextOf(payload: unknown): string | undefined {
	if (!payload || typeof payload !== "object") return undefined;
	const p = payload as Record<string, any>;
	if (Array.isArray(p.messages)) {
		const message = p.messages.find((m: any) => m && (m.role === "system" || m.role === "developer"));
		if (message) {
			if (typeof message.content === "string") return message.content;
			if (Array.isArray(message.content)) return message.content.map((b: any) => (typeof b === "string" ? b : (b?.text ?? ""))).join("\n");
		}
	}
	if (typeof p.system === "string") return p.system;
	if (Array.isArray(p.system)) return p.system.map((b: any) => b?.text ?? "").join("\n");
	if (typeof p.systemInstruction === "string") return p.systemInstruction;
	if (Array.isArray(p.systemInstruction?.parts)) return p.systemInstruction.parts.map((b: any) => b?.text ?? "").join("\n");
	return undefined;
}

/** Append text to the payload's leading system message, returning a new payload. */
export function appendToSystemMessage(payload: unknown, text: string): unknown {
	if (!payload || typeof payload !== "object") return payload;
	const p = payload as Record<string, any>;
	if (Array.isArray(p.messages)) {
		const index = p.messages.findIndex((m: any) => m && (m.role === "system" || m.role === "developer"));
		if (index >= 0) {
			const message = p.messages[index];
			const messages = p.messages.slice();
			if (typeof message.content === "string") {
				messages[index] = { ...message, content: message.content + text };
				return { ...p, messages };
			}
			if (Array.isArray(message.content)) {
				messages[index] = { ...message, content: [...message.content, { type: "text", text }] };
				return { ...p, messages };
			}
		}
	}
	if (typeof p.system === "string") return { ...p, system: p.system + text };
	if (Array.isArray(p.system)) return { ...p, system: [...p.system, { type: "text", text }] };
	if (typeof p.systemInstruction === "string") return { ...p, systemInstruction: p.systemInstruction + text };
	if (Array.isArray(p.systemInstruction?.parts)) {
		return { ...p, systemInstruction: { ...p.systemInstruction, parts: [...p.systemInstruction.parts, { text }] } };
	}
	return payload;
}
