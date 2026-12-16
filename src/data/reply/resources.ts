import { z } from "zod";
import {
	available,
	segmentAt,
	type Asset,
	type Message,
	type Reference,
	type Workspace,
} from "../model";
import {
	byteSize,
	identifier,
	type Choices,
	type Part,
	type Response,
	validateResponse,
} from "./contract";

const formats = {
	"text/markdown": "md",
	"text/plain": "txt",
	"application/json": "json",
	"text/csv": "csv",
};
const fileSchema = z.strictObject({
	id: identifier,
	name: z.string().min(1).max(200),
	content: z.string().min(1).max(256000),
	mime: z.enum(["text/markdown", "text/plain", "application/json", "text/csv"]),
});
export type ReplyFile = z.infer<typeof fileSchema>;
export type FileExtension =
	| "txt"
	| "md"
	| "json"
	| "csv"
	| "js"
	| "ts"
	| "py"
	| "rs"
	| "css"
	| "html"
	| "sql";
export interface ReplyRecord {
	response: Response;
	promptId: string;
	runId: string;
	revision: number;
	status: "done" | "interrupted" | "streaming";
	unfinished?: string;
	durationMs?: number;
	files: ReplyFile[];
}
export interface ReplyState {
	choices: Choices;
	feedback?: "helpful" | "revise";
}
export interface Snapshot {
	data: Workspace;
	threadId: string;
	messageId: string;
	record: ReplyRecord;
	references: Reference[];
	choices: Choices;
}

export function safeName(input: string, extension: string): string {
	const leaf = input.normalize("NFKC").split(/[/\\]/).pop() ?? "";
	const stem = leaf
		.replace(/\.[a-zA-Z0-9]{1,12}$/, "")
		.replace(/[^\p{L}\p{N} _-]/gu, "")
		.trim()
		.slice(0, 72)
		.trim();
	const name = /^(?:con|prn|aux|nul|com\d|lpt\d)?$/i.test(stem)
		? "ChatVCR"
		: stem;
	return `${name}.${extension}`;
}

function verifiedFile(value: unknown): ReplyFile | undefined {
	const entry = fileSchema.safeParse(value);
	if (!entry.success || byteSize(entry.data.content) > 256000) return;
	const file = entry.data;
	return { ...file, name: safeName(file.name, formats[file.mime]) };
}

// Files arrive through a separate, application-owned tool result, never via a block.
export function collectFiles(entries: readonly unknown[]): ReplyFile[] {
	const files: ReplyFile[] = [];
	let budget = 1_048_576;
	for (const entry of entries.slice(0, 32)) {
		const file = verifiedFile(entry);
		if (!file || files.some((existing) => existing.id === file.id)) continue;
		const size = byteSize(file.content);
		if (size > budget) continue;
		files.push(file);
		budget -= size;
	}
	return files;
}

export function registerFiles(input: Record<string, unknown>): ReplyFile[] {
	return collectFiles(
		Object.entries(input)
			.slice(0, 32)
			.map(([id, entry]) =>
				entry && typeof entry === "object" ? { ...entry, id } : undefined,
			),
	);
}

const recordSchema = z.object({
	promptId: identifier,
	runId: identifier,
	revision: z.int().positive(),
	status: z.enum(["done", "interrupted"]),
	unfinished: identifier.optional(),
	durationMs: z.int().min(1).max(86_400_000).optional(),
	response: z.unknown(),
	files: z.array(z.unknown()).max(32).catch([]),
});
const stateSchema = z.object({
	choices: z.record(identifier, identifier),
	feedback: z.enum(["helpful", "revise"]).optional(),
});

// Hydration runs once at the repository boundary. Source availability is
// deliberately looked up again when a block renders or an action is invoked.
export function hydrateMessage(message: Message): Message {
	if (!message.reply) return message;
	const parsed = recordSchema.safeParse(message.reply);
	if (!parsed.success || message.role !== "assistant")
		return { ...message, reply: undefined, replyState: undefined };
	const { response, files, ...metadata } = parsed.data;
	const state = stateSchema.safeParse(message.replyState);
	return {
		...message,
		reply: {
			...metadata,
			files: collectFiles(files),
			response: validateResponse(response, message.text ?? "", message.id),
		},
		replyState: state.success ? state.data : { choices: {} },
	};
}

export function referencedAsset(
	snapshot: Snapshot,
	id: string,
): Asset | undefined {
	const ref = snapshot.references.find((item) => item.id === id);
	if (!ref) return;
	const asset = snapshot.data.assets.find(
		(a) => a.id === ref.id && a.version === ref.version,
	);
	if (asset && available(snapshot.data, asset)) return asset;
}
export function resolveCitation(
	snapshot: Snapshot,
	block: Part<"citation">,
): Asset | undefined {
	const asset = referencedAsset(snapshot, block.sourceId);
	if (asset?.kind !== "Transcript") return;
	if (block.startMs !== undefined && !segmentAt(asset, block.startMs / 1000))
		return;
	return asset;
}
export function resolveFile(
	snapshot: Snapshot,
	id: string,
): ReplyFile | undefined {
	const file = snapshot.record.files.find((f) => f.id === id);
	if (file) return verifiedFile(file);
	const asset = referencedAsset(snapshot, id);
	if (!asset || asset.kind === "Transcript" || asset.media) return;
	return verifiedFile({
		id,
		name: asset.title,
		mime: "text/markdown",
		content: asset.content,
	});
}

export function timestamp(ms: number): string {
	const minutes = Math.floor(ms / 60000);
	const seconds = (ms % 60000) / 1000;
	return `${minutes}:${seconds < 10 ? "0" : ""}${seconds}`;
}
export function sourceLabel(
	snapshot: Snapshot,
	block: Part<"citation">,
): string {
	const asset = resolveCitation(snapshot, block);
	if (!asset) return "Source unavailable";
	return [
		asset.source,
		asset.title,
		block.startMs === undefined ? "" : timestamp(block.startMs),
	]
		.filter(Boolean)
		.join(", ");
}
