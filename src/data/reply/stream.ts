import { z } from "zod";
import {
	type Block,
	type Response,
	byteSize,
	checkedBlock,
	identifier,
	maxResponseBytes,
	validateResponse,
} from "./contract";

export interface RunIds {
	runId: string;
	messageId: string;
}
const stage = z.enum([
	"reading_sources",
	"writing_shots",
	"preparing_files",
	"writing",
]);
const header = {
	version: z.literal(1),
	runId: identifier,
	messageId: identifier,
	seq: z.int().min(0).max(2_000_000),
};
const wireEvent = z.discriminatedUnion("type", [
	z.strictObject({ ...header, type: z.literal("start") }),
	z.strictObject({ ...header, type: z.literal("status"), stage }),
	z.strictObject({
		...header,
		type: z.literal("text.start"),
		blockId: identifier,
	}),
	z.strictObject({
		...header,
		type: z.literal("text.delta"),
		blockId: identifier,
		delta: z.string().max(65536),
	}),
	z.strictObject({
		...header,
		type: z.literal("text.end"),
		blockId: identifier,
	}),
	z.strictObject({ ...header, type: z.literal("block"), block: z.unknown() }),
	z.strictObject({ ...header, type: z.literal("done") }),
	z.strictObject({ ...header, type: z.enum(["interrupted", "error", "stop"]) }),
]);
type WireEvent = z.infer<typeof wireEvent>;
export type Stage = z.infer<typeof stage>;
export interface Run extends RunIds {
	status: "streaming" | "done" | "interrupted";
	stage?: Stage;
	response: Response;
	next: number;
	remaining: number;
	waiting: ReadonlyMap<number, WireEvent>;
	active?: string;
}
export function beginRun(ids: RunIds): Run {
	return {
		...ids,
		status: "streaming",
		next: 0,
		waiting: new Map(),
		remaining: maxResponseBytes,
		response: { version: 1, role: "assistant", id: ids.messageId, blocks: [] },
	};
}

export function interrupt(run: Run): Run {
	if (run.status !== "streaming") return run;
	const blocks = run.response.blocks.filter(
		(b) => b.type !== "markdown" || b.text.length > 0,
	);
	return {
		...run,
		response: { ...run.response, blocks },
		status: "interrupted",
		stage: undefined,
		waiting: new Map(),
	};
}

function apply(run: Run, event: WireEvent): Run {
	const { blocks } = run.response;
	const last = blocks[blocks.length - 1];
	if ((run.next === 0) !== (event.type === "start")) return interrupt(run);
	const next = { ...run, next: run.next + 1 };
	function append(block: Block): Run {
		if (run.active || blocks.length >= 64) return interrupt(run);
		const remaining = run.remaining - byteSize(JSON.stringify(block));
		if (remaining < 0) return interrupt(run);
		return {
			...next,
			remaining,
			response: { ...run.response, blocks: [...blocks, block] },
		};
	}
	switch (event.type) {
		case "start":
			return next;
		case "status":
			return { ...next, stage: event.stage };
		case "text.start": {
			if (blocks.some((b) => b.id === event.blockId)) return interrupt(run);
			const draft = append({ id: event.blockId, type: "markdown", text: "" });
			return { ...draft, active: event.blockId, stage: "writing" };
		}
		case "text.delta": {
			if (run.active !== event.blockId || last?.type !== "markdown")
				return interrupt(run);
			const text = last.text + event.delta;
			const remaining =
				run.remaining - byteSize(JSON.stringify(event.delta)) + 2;
			if (text.length > 65536 || remaining < 0) return interrupt(run);
			return {
				...next,
				remaining,
				response: {
					...run.response,
					blocks: [...blocks.slice(0, -1), { ...last, text }],
				},
			};
		}
		case "text.end":
			if (
				run.active !== event.blockId ||
				last?.type !== "markdown" ||
				!last.text
			)
				return interrupt(run);
			return { ...next, active: undefined };
		case "block":
			return append(checkedBlock(event.block, blocks));
		case "done":
			if (run.active || !blocks.length) return interrupt(run);
			return {
				...next,
				status: "done",
				stage: undefined,
				waiting: new Map(),
				response: validateResponse(run.response, "", run.messageId),
			};
		default:
			return interrupt(run);
	}
}

export function reduceMessage(run: Run, raw: unknown): Run {
	if (run.status !== "streaming") return run;
	// Discard unrelated or replayed events before interpreting their payload.
	if (raw && typeof raw === "object") {
		if ("runId" in raw && raw.runId !== run.runId) return run;
		if ("messageId" in raw && raw.messageId !== run.messageId) return run;
		if (
			"seq" in raw &&
			typeof raw.seq === "number" &&
			(raw.seq < run.next || run.waiting.has(raw.seq))
		)
			return run;
	}
	const parsed = wireEvent.safeParse(raw);
	if (!parsed.success) return interrupt(run);
	const event = parsed.data;
	if (event.seq > run.next) {
		// Never keep arbitrary tool objects in the reorder queue without a size bound.
		if (
			event.seq - run.next > 16 ||
			byteSize(JSON.stringify(event)) > maxResponseBytes
		)
			return interrupt(run);
		return { ...run, waiting: new Map(run.waiting).set(event.seq, event) };
	}
	let current = apply(run, event);
	if (!current.waiting.size) return current;
	const waiting = new Map(current.waiting);
	while (current.status === "streaming") {
		const pending = waiting.get(current.next);
		if (!pending) break;
		waiting.delete(current.next);
		current = apply(current, pending);
	}
	return current.status === "streaming" ? { ...current, waiting } : current;
}

export async function* readEvents(
	chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<unknown> {
	const decoder = new TextDecoder("utf-8", { fatal: true });
	let buffer = "";
	for await (const chunk of chunks) {
		const lines = (buffer + decoder.decode(chunk, { stream: true })).split(
			"\n",
		);
		buffer = lines.pop() ?? "";
		if (buffer.length > maxResponseBytes)
			throw Error("Incomplete event too large");
		for (const line of lines) {
			if (byteSize(line) > maxResponseBytes) throw Error("Event too large");
			if (line.trim()) yield JSON.parse(line);
		}
	}
	buffer += decoder.decode();
	if (byteSize(buffer) > maxResponseBytes) throw Error("Event too large");
	if (buffer.trim()) yield JSON.parse(buffer);
}

// Only the provider adapter can negotiate structured parts. A string, including
// fenced JSON, is always prose. IDs inside a response are local to this run.
export type ProviderPart =
	| string
	| { kind: "status"; stage: Stage }
	| { kind: "block"; block: unknown }
	| { kind: "response"; response: unknown; fallback: string }
	| { kind: "tool.delta"; id: string; delta: string }
	| { kind: "tool.end"; id: string };

export async function* normalizeProviderEvent(
	ids: RunIds,
	parts: AsyncIterable<ProviderPart>,
): AsyncGenerator<unknown> {
	let seq = 0;
	const event = (type: string, fields: object = {}) => ({
		...ids,
		version: 1,
		seq: seq++,
		type,
		...fields,
	});
	yield event("start");
	let textId = 0;
	let blockId: string | undefined;
	const argumentsById = new Map<string, string>();
	let outstanding = 0;
	for await (const part of parts) {
		if (typeof part === "string") {
			if (!part) continue;
			if (!blockId) {
				blockId = `text-${++textId}`;
				yield event("text.start", { blockId });
			}
			yield event("text.delta", { blockId, delta: part });
			continue;
		}
		if (part.kind === "tool.delta") {
			if (!identifier.safeParse(part.id).success)
				throw Error("Invalid tool identifier");
			outstanding += part.delta.length;
			argumentsById.set(
				part.id,
				(argumentsById.get(part.id) ?? "") + part.delta,
			);
			if (outstanding > maxResponseBytes || argumentsById.size > 8)
				throw Error("Tool input too large");
			continue;
		}
		if (part.kind === "status") {
			yield event("status", { stage: part.stage });
			continue;
		}
		if (blockId) {
			yield event("text.end", { blockId });
			blockId = undefined;
		}
		switch (part.kind) {
			case "block":
				yield event("block", { block: part.block });
				break;
			case "response": {
				const response = validateResponse(part.response, part.fallback);
				for (const block of response.blocks) yield event("block", { block });
				break;
			}
			case "tool.end": {
				const value = argumentsById.get(part.id);
				if (!value) throw Error("Missing tool input");
				argumentsById.delete(part.id);
				outstanding -= value.length;
				let block: unknown;
				try {
					block = JSON.parse(value);
				} catch {
					block = null;
				}
				yield event("block", { block });
				break;
			}
		}
	}
	if (blockId) yield event("text.end", { blockId });
	yield event(argumentsById.size ? "interrupted" : "done");
}

export async function runStream(
	ids: RunIds,
	source: AsyncIterable<unknown>,
	signal: AbortSignal,
	update: (run: Run) => void,
	idleMs = 30000,
): Promise<Run> {
	let run = beginRun(ids);
	const iterator = source[Symbol.asyncIterator]();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let stop = () => {};
	const cancel = () => stop();
	signal.addEventListener("abort", cancel, { once: true });
	let deadline = performance.now() + idleMs;
	let lastUpdate = -Infinity;
	let flush: ReturnType<typeof setTimeout> | undefined;
	function publish() {
		clearTimeout(flush);
		flush = undefined;
		if (signal.aborted || run.status !== "streaming") return;
		lastUpdate = performance.now();
		update(run);
	}
	try {
		while (!signal.aborted && run.status === "streaming") {
			const remaining = deadline - performance.now();
			if (remaining <= 0) break;
			const canceled = new Promise<undefined>((resolve) => {
				stop = () => resolve(undefined);
			});
			timer = setTimeout(stop, remaining);
			const item = await Promise.race([iterator.next(), canceled]);
			clearTimeout(timer);
			if (!item || item.done || signal.aborted) break;
			const previous = run;
			run = reduceMessage(run, item.value);
			if (run.status !== "streaming" || run === previous) continue;
			// Only contiguous progress resets the timeout. Duplicates, late events
			// and queued data cannot postpone recovery from a missing sequence.
			if (run.next === previous.next) {
				deadline = Math.min(deadline, performance.now() + 2000);
				continue;
			}
			deadline =
				performance.now() +
				(run.waiting.size ? Math.min(idleMs, 2000) : idleMs);
			// Flush the last burst even if the provider pauses before its next event.
			const delay = 32 - (performance.now() - lastUpdate);
			if (delay <= 0 || previous.stage !== run.stage) publish();
			else flush ??= setTimeout(publish, delay);
		}
	} catch {
		// Transport errors may contain provider data. Expose only the saved partial answer.
		return interrupt(run);
	} finally {
		clearTimeout(timer);
		clearTimeout(flush);
		signal.removeEventListener("abort", cancel);
		void iterator.return?.().catch(() => undefined);
	}
	return interrupt(run);
}
