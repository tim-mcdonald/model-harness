#!/usr/bin/env node
/**
 * Sync the vendored oppi extension from upstream (huggingface/oppi).
 *
 * Usage:
 *   node scripts/sync-oppi.mjs          pull the latest main into vendor/oppi/
 *   node scripts/sync-oppi.mjs --check  report whether upstream has a newer commit
 *                                       (exit 1 when it does, 0 when up to date)
 *
 * The script resolves the latest commit on the upstream branch with `git ls-remote`,
 * downloads the vendored files from raw.githubusercontent.com, rewrites them when
 * they differ, and records the commit in vendor/oppi/UPSTREAM.json.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const VENDOR = join(ROOT, "vendor", "oppi");
const UPSTREAM = { repo: "huggingface/oppi", branch: "main" };
const FILES = [
	{ upstream: "extension/oppi.ts", local: "oppi.ts" },
	{ upstream: "LICENSE", local: "LICENSE" },
];
const META_PATH = join(VENDOR, "UPSTREAM.json");

function readMeta() {
	if (!existsSync(META_PATH)) return {};
	try {
		return JSON.parse(readFileSync(META_PATH, "utf8"));
	} catch {
		return {};
	}
}

function latestCommit() {
	const out = execFileSync("git", ["ls-remote", `https://github.com/${UPSTREAM.repo}`, `refs/heads/${UPSTREAM.branch}`], {
		encoding: "utf8",
	});
	const sha = out.trim().split(/\s+/)[0];
	if (!sha) throw new Error(`Could not resolve ${UPSTREAM.repo} ${UPSTREAM.branch}`);
	return sha;
}

async function fetchText(path, sha) {
	const url = `https://raw.githubusercontent.com/${UPSTREAM.repo}/${sha}/${path}`;
	const res = await fetch(url);
	if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
	return res.text();
}

async function commitSubject(sha) {
	try {
		const res = await fetch(`https://api.github.com/repos/${UPSTREAM.repo}/commits/${sha}`, {
			headers: { "User-Agent": "model-harness-sync" },
		});
		if (!res.ok) return undefined;
		const json = await res.json();
		return json.commit?.message?.split("\n")[0];
	} catch {
		return undefined;
	}
}

const check = process.argv.includes("--check");
const meta = readMeta();
const sha = latestCommit();
const current = meta.commit;

if (current === sha) {
	console.log(`oppi is up to date at ${sha.slice(0, 7)} (${UPSTREAM.repo}@${UPSTREAM.branch})`);
	process.exit(0);
}

const subject = await commitSubject(sha);
console.log(`oppi upstream: ${current ? current.slice(0, 7) : "(none)"} -> ${sha.slice(0, 7)}${subject ? `  ${subject}` : ""}`);

if (check) {
	console.log("Run `node scripts/sync-oppi.mjs` (or `npm run sync-oppi`) to pull it in.");
	process.exit(1);
}

let changed = 0;
for (const file of FILES) {
	const text = await fetchText(file.upstream, sha);
	const target = join(VENDOR, file.local);
	const before = existsSync(target) ? readFileSync(target, "utf8") : undefined;
	if (before !== text) {
		writeFileSync(target, text);
		changed++;
		console.log(`updated vendor/oppi/${file.local}`);
	}
}

let version;
try {
	const pkg = JSON.parse(await fetchText("package.json", sha));
	version = pkg.version;
} catch {}

writeFileSync(
	META_PATH,
	JSON.stringify({ repo: UPSTREAM.repo, branch: UPSTREAM.branch, commit: sha, version, syncedAt: new Date().toISOString() }, null, 2) + "\n",
);
console.log(`vendor/oppi/UPSTREAM.json -> ${sha.slice(0, 7)}${version ? ` (v${version})` : ""}; ${changed} file(s) changed`);
