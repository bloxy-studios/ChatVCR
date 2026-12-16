import { z } from "zod";

// Tauri's WebView runs with script-src 'self'. Use the interpreter on every host.
z.config({ jitless: true });

export const identifier = z
	.string()
	.min(1)
	.max(80)
	.regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/);
const milliseconds = z.int().min(0).max(86_400_000);
const text = (max: number, min = 1) => z.string().min(min).max(max);
const when = z.strictObject({ choiceId: identifier, optionId: identifier });
const conditional = { id: identifier, when: when.optional() };
const option = z.strictObject({
	id: identifier,
	label: text(100),
	description: text(400).optional(),
});
const shot = z.strictObject({
	startMs: milliseconds,
	endMs: milliseconds,
	visual: text(1600),
	narration: text(1600, 0),
});

const blockSchema = z.discriminatedUnion("type", [
	z.strictObject({
		...conditional,
		type: z.literal("markdown"),
		text: text(65536),
	}),
	z.strictObject({
		...conditional,
		type: z.literal("citation"),
		sourceId: identifier,
		startMs: milliseconds.optional(),
	}),
	z.strictObject({
		...conditional,
		type: z.literal("code"),
		language: text(28).regex(/^[a-zA-Z0-9_.+#-]+$/),
		title: text(120).optional(),
		code: text(65536),
	}),
	z.strictObject({
		id: identifier,
		type: z.literal("choice"),
		label: text(200),
		initial: identifier,
		options: z.array(option).min(2).max(6),
	}),
	z.strictObject({
		...conditional,
		type: z.literal("shotPlan"),
		title: text(140),
		shots: z.array(shot).min(1).max(100),
	}),
	z.strictObject({
		...conditional,
		type: z.literal("file"),
		assetId: identifier,
	}),
	z.strictObject({
		...conditional,
		type: z.literal("suggestions"),
		items: z.array(text(300)).min(1).max(4),
	}),
	z.strictObject({
		...conditional,
		type: z.literal("table"),
		columns: z.array(text(100)).min(1).max(12),
		rows: z
			.array(z.array(text(1000, 0)).min(1).max(12))
			.min(1)
			.max(200),
	}),
	z.strictObject({
		...conditional,
		type: z.literal("media"),
		assetId: identifier,
		alt: text(300),
		caption: text(300).optional(),
	}),
]);
const envelope = z.strictObject({
	version: z.literal(1),
	id: identifier,
	role: z.literal("assistant"),
	blocks: z.array(z.unknown()).min(1).max(64),
});
export const contract = envelope.extend({
	blocks: z.array(blockSchema).min(1).max(64),
});
export type Response = z.infer<typeof contract>;
export type Block = Response["blocks"][number];
export type Part<K extends Block["type"]> = Extract<Block, { type: K }>;
export type Choices = Readonly<Record<string, string>>;
export const maxResponseBytes = 1_048_576;
export const byteSize = (value: string): number =>
	new TextEncoder().encode(value).length;

// Bound traversal before schema parsing, including data loaded from old caches.
function withinBudget(
	value: unknown,
	depth = 0,
	budget = { nodes: 0, chars: 0 },
): boolean {
	if (depth > 12 || ++budget.nodes > 32000) return false;
	if (typeof value === "string") budget.chars += value.length;
	if (budget.chars > maxResponseBytes) return false;
	if (!value || typeof value !== "object") return true;
	return Object.values(value).every((item) =>
		withinBudget(item, depth + 1, budget),
	);
}

function isConsistent(block: Block, earlier: Block[]): boolean {
	if (earlier.some((previous) => previous.id === block.id)) return false;
	if (block.type === "choice") {
		const options = new Set(block.options.map((o) => o.id));
		return options.size === block.options.length && options.has(block.initial);
	}
	const condition = block.when;
	if (
		condition &&
		!earlier.some(
			(b) =>
				b.type === "choice" &&
				b.id === condition.choiceId &&
				b.options.some((o) => o.id === condition.optionId),
		)
	)
		return false;
	if (block.type === "table")
		return block.rows.every((row) => row.length === block.columns.length);
	if (block.type === "shotPlan")
		return block.shots.every(
			(item, i) =>
				item.endMs > item.startMs &&
				item.startMs >= (block.shots[i - 1]?.endMs ?? 0),
		);
	return true;
}

export function timingWarning(
	plan: Part<"shotPlan">,
	durationMs?: number,
	startMs = 0,
): string | undefined {
	if (
		plan.shots.some(
			(item, i) => item.startMs !== (plan.shots[i - 1]?.endMs ?? startMs),
		)
	)
		return "There is a gap between the planned shots.";
	if (
		durationMs !== undefined &&
		plan.shots[plan.shots.length - 1].endMs !== durationMs
	)
		return "The shot list differs from the requested duration.";
}

export function checkedBlock(value: unknown, earlier: Block[]): Block {
	const parsed = withinBudget(value) ? blockSchema.safeParse(value) : undefined;
	if (parsed?.success && isConsistent(parsed.data, earlier)) return parsed.data;
	let index = earlier.length;
	while (earlier.some((b) => b.id === `unavailable-${index}`)) index++;
	return {
		id: `unavailable-${index}`,
		type: "markdown",
		text: "*This part of the reply is unavailable.*",
	};
}

export function validateResponse(
	value: unknown,
	fallback: string,
	expectedId?: string,
): Response {
	const parsed = envelope.safeParse(value);
	if (!parsed.success || (expectedId && parsed.data.id !== expectedId)) {
		return {
			version: 1,
			id: expectedId ?? "fallback",
			role: "assistant",
			blocks: [
				{
					id: "text",
					type: "markdown",
					text: fallback.slice(0, 65536) || "Reply unavailable.",
				},
			],
		};
	}
	const blocks: Block[] = [];
	let remaining = maxResponseBytes;
	for (const raw of parsed.data.blocks) {
		const block = checkedBlock(raw, blocks);
		remaining -= byteSize(JSON.stringify(block));
		blocks.push(remaining >= 0 ? block : checkedBlock(null, blocks));
	}
	return { ...parsed.data, blocks };
}

export function selectedOption(
	block: Part<"choice">,
	choices: Choices,
): Part<"choice">["options"][number] {
	return (
		block.options.find((o) => o.id === choices[block.id]) ??
		block.options.find((o) => o.id === block.initial) ??
		block.options[0]
	);
}

export function visibleBlocks(response: Response, choices: Choices): Block[] {
	const selected = new Map<string, string>();
	return response.blocks.filter((block) => {
		if (block.type === "choice") {
			selected.set(block.id, selectedOption(block, choices).id);
			return true;
		}
		return (
			!block.when || selected.get(block.when.choiceId) === block.when.optionId
		);
	});
}
