import type { Nodes, Root } from "mdast";
import { visibleBlocks, type Block, type Part, type Choices } from "./contract";
import { linkTarget, markdownPart, parseMarkdown } from "./markdown";
import {
	resolveCitation,
	resolveFile,
	safeName,
	type FileExtension,
	type Snapshot,
	type ReplyState,
} from "./resources";
import { separated, serializeMessage, tableRows } from "./serialize";

export interface ReplyDocument {
	key: string;
	title: string;
	kind: "Script";
	content: string;
	chatId: string;
	messageId: string;
	temporary: boolean;
}
export interface Capabilities {
	copy: (text: string) => Promise<void>;
	download: (name: string, content: string) => Promise<boolean>;
	save: (doc: ReplyDocument) => Promise<boolean>;
	preview: (doc: ReplyDocument) => void;
	followPreview?: (key: string, doc: ReplyDocument) => void;
	deferPreview?: (id: string, previous: Choices) => void;
	source: (id: string, seconds?: number) => void;
	link: (url: string) => Promise<void>;
	suggest: (text: string) => void;
	change: (state: ReplyState) => void;
	retry: () => void;
	speak: (text: string) => void;
}
export interface BlockRef {
	blockId: string;
	offset?: number;
}
export type Action =
	| ({ name: "copy" | "download" | "save" | "preview" } & Partial<BlockRef>)
	| { name: "plain" | "retry" | "speak" }
	| { name: "feedback"; value?: ReplyState["feedback"] }
	| { name: "choose"; blockId: string; optionId: string }
	| { name: "suggest"; blockId: string; index: number }
	| { name: "source"; blockId: string }
	| { name: "link"; blockId: string; url: string };

export function identity({ data, threadId, messageId, record }: Snapshot) {
	return {
		workspaceId: data.id,
		threadId,
		messageId,
		revision: record.revision,
	};
}

function unavailable(): never {
	throw Error("This action is unavailable for this reply.");
}

function allowedLink(node: Nodes, root: Root, url: string): boolean {
	if (node.type === "link" || node.type === "linkReference")
		return linkTarget(node, root) === url;
	return (
		"children" in node &&
		node.children.some((child) => allowedLink(child, root, url))
	);
}
const extensions = new Map<string, FileExtension>([
	["js", "js"],
	["javascript", "js"],
	["typescript", "ts"],
	["ts", "ts"],
	["rust", "rs"],
	["python", "py"],
	["py", "py"],
	["css", "css"],
	["sql", "sql"],
	["json", "json"],
	["html", "html"],
	["markdown", "md"],
	["md", "md"],
]);

function exportContent(
	source: Snapshot,
	block: Block | undefined,
	copy: boolean,
) {
	if (!block)
		return {
			name: "ChatVCR.md",
			content: serializeMessage(source, "markdown"),
		};
	switch (block.type) {
		case "code":
			return {
				name: safeName(
					block.title ?? "Code",
					extensions.get(block.language.toLowerCase()) ?? "txt",
				),
				content: block.code,
			};
		case "table":
		case "shotPlan":
			return {
				name: safeName(block.type === "table" ? "Table" : block.title, "csv"),
				content: separated(tableRows(block), copy ? "tsv" : "csv"),
			};
		case "file":
			return resolveFile(source, block.assetId) ?? unavailable();
		default:
			return unavailable();
	}
}

function documentKey(source: Snapshot, blockId?: string) {
	return [source.threadId, source.messageId, blockId ?? "answer"].join("/");
}

function documentFor(
	source: Snapshot,
	blockId: string | undefined,
	file: { name: string; content: string },
): ReplyDocument {
	return {
		key: documentKey(source, blockId),
		title: file.name,
		kind: "Script",
		content: file.content,
		messageId: source.messageId,
		chatId: source.threadId,
		temporary: source.threadId === "temporary",
	};
}

// Match files by their order within each alternative. The workspace follows
// only a preview the reader already opened, keeping each edit in its own tab.
export function followChoice(
	source: Snapshot,
	choiceId: string,
	previous: Choices,
	follow: NonNullable<Capabilities["followPreview"]>,
): boolean {
	const files = (choices: Choices) =>
		visibleBlocks(source.record.response, choices).filter(
			(b): b is Part<"file"> =>
				b.type === "file" && b.when?.choiceId === choiceId,
		);
	const current = files(source.choices);
	let ready = true;
	for (const [index, old] of files(previous).entries()) {
		const block = current[index];
		if (block?.id === old.id) continue;
		const file = block && resolveFile(source, block.assetId);
		if (file)
			follow(documentKey(source, old.id), documentFor(source, block.id, file));
		else ready = false;
	}
	return ready;
}

// Resolve the current revision and visible branch before granting a single capability.
// The caller never supplies bytes, paths, native commands or executable UI.
export async function dispatchMessageAction(
	source: Snapshot & { feedback?: ReplyState["feedback"] },
	target: ReturnType<typeof identity>,
	action: Action,
	tools: Capabilities,
): Promise<string | undefined> {
	const { data, threadId, messageId, record, choices, feedback } = source;
	const temporary = threadId === "temporary";
	if (
		target.workspaceId !== data.id ||
		target.threadId !== threadId ||
		target.messageId !== messageId ||
		record.response.id !== messageId ||
		record.revision !== target.revision ||
		(!temporary && !data.chats.some((c) => c.id === threadId))
	)
		return unavailable();
	const blockId = "blockId" in action ? action.blockId : undefined;
	const block =
		blockId === undefined
			? undefined
			: (visibleBlocks(record.response, choices).find(
					(b) => b.id === blockId,
				) ?? unavailable());
	if (block && record.unfinished === block.id) return unavailable();
	const streaming = record.status === "streaming";
	switch (action.name) {
		case "choose": {
			if (
				block?.type !== "choice" ||
				!block.options.some((o) => o.id === action.optionId)
			)
				return unavailable();
			const next = { ...choices, [block.id]: action.optionId };
			tools.change({ choices: next, feedback });
			if (tools.followPreview) {
				const ready = followChoice(
					{ ...source, choices: next },
					block.id,
					choices,
					tools.followPreview,
				);
				if (!ready && streaming) tools.deferPreview?.(block.id, choices);
			}
			return;
		}
		case "suggest": {
			if (block?.type !== "suggestions" || !Number.isInteger(action.index))
				return unavailable();
			tools.suggest(block.items[action.index] ?? unavailable());
			return;
		}
		case "source": {
			if (block?.type !== "citation") return unavailable();
			const asset = resolveCitation(source, block) ?? unavailable();
			tools.source(
				asset.id,
				block.startMs === undefined ? undefined : block.startMs / 1000,
			);
			return;
		}
		case "link": {
			if (block?.type !== "markdown") return unavailable();
			const root = parseMarkdown(block.text);
			if (!allowedLink(root, root, action.url)) return unavailable();
			await tools.link(action.url);
			return;
		}
		case "retry":
			if (streaming) return unavailable();
			tools.retry();
			return;
		case "feedback":
			if (streaming) return unavailable();
			tools.change({ choices, feedback: action.value });
			return;
		case "speak":
			if (streaming) return unavailable();
			tools.speak(serializeMessage(source, "plain"));
			return;
		case "plain":
			await tools.copy(serializeMessage(source, "plain"));
			return "Copied";
		case "copy":
		case "download":
		case "preview":
		case "save": {
			let part = block;
			if (action.offset !== undefined) {
				if (block?.type !== "markdown") return unavailable();
				part =
					markdownPart(parseMarkdown(block.text), action.offset) ??
					unavailable();
			}
			const { name, content } = exportContent(
				source,
				part,
				action.name === "copy",
			);
			if (action.name === "copy") {
				await tools.copy(content);
				return "Copied";
			}
			if (action.name === "download") {
				return (await tools.download(name, content)) ? "Saved" : "Canceled";
			}
			if (
				(part && part.type !== "file") ||
				(action.name === "save" && (streaming || temporary))
			)
				return unavailable();
			const doc = documentFor(source, part?.id, { name, content });
			if (action.name === "preview") {
				tools.preview(doc);
				return;
			}
			if (!(await tools.save(doc))) throw Error("Save failed");
			return "Saved to Library";
		}
		default:
			return unavailable();
	}
}
