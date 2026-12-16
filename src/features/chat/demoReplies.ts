// The demo workspace is the opt-in, offline provider. Keep sample content
// and routing out of the protocol, view components and native repository.
import refs from "../../../fixtures/assistant/references.json";
import wire from "../../../fixtures/assistant/stream.ndjson?raw";
import { available, type Workspace, type Reference } from "../../data/model";
import { registerFiles } from "../../data/reply/resources";
import {
	readEvents,
	normalizeProviderEvent,
	type ProviderPart,
	type RunIds,
} from "../../data/reply/stream";
import type { ProviderRequest, Replay } from "./generation";
import { z } from "zod";

function sample(text: string): boolean {
	const normalized = (s: string) =>
		s
			.toLowerCase()
			.replace(/[^\p{L}\d]+/gu, " ")
			.trim();
	return (
		normalized(text) === normalized(refs.userMessage) || /^\/reply$/i.test(text)
	);
}

export function fixtureReferences(
	data: Workspace,
	text: string,
	existing: Reference[],
): Reference[] {
	if (data.id !== "demo" || !sample(text) || existing.length) return existing;
	const sources = Object.keys(refs.sourceRegistry);
	return data.assets
		.filter((a) => sources.includes(a.id) && available(data, a))
		.map((a) => ({ id: a.id, version: a.version }));
}

async function pause(ms: number, signal: AbortSignal) {
	if (signal.aborted) throw signal.reason;
	if (!ms) return;
	await new Promise<void>((resolve, reject) => {
		const abort = () => {
			clearTimeout(timer);
			reject(signal.reason);
		};
		const timer = setTimeout(() => {
			signal.removeEventListener("abort", abort);
			resolve();
		}, ms);
		signal.addEventListener("abort", abort, { once: true });
	});
}

async function* sampleStream(
	ids: RunIds,
	signal: AbortSignal,
	delay: number,
	sources: boolean,
) {
	async function* bytes() {
		yield new TextEncoder().encode(wire);
	}
	for await (const value of readEvents(bytes())) {
		const event = z
			.looseObject({ type: z.string(), seq: z.int() })
			.parse(value);
		if (event.seq) await pause(delay, signal);
		if (!sources && event.stage === "reading_sources")
			yield { ...event, ...ids, stage: "writing" };
		else yield { ...event, ...ids };
	}
}

// Only explicit demo commands and complete follow-ups opt into a sample.
// The composer can append an offered suggestion on its own line.
function exampleFor({ text, selection }: ProviderRequest) {
	const question = text.trim().replace(/\s+/g, " ");
	if (
		/^(?:what(?:['’]s| is)|define|explain) (?:(?:a|the) )?["“'‘]?cold[ -]open["”'’]?[.?!]?$/i.test(
			question,
		) ||
		/^what does (?:(?:a|the) )?["“'‘]?cold[ -]open["”'’]? mean[.?!]?$/i.test(
			question,
		)
	)
		return "definition";
	if (/^\/table$/i.test(text)) return "table";
	if (/^\/markdown$/i.test(text)) return "markdown";
	if (/^\/media$/i.test(text)) return "media";
	if (!selection) return;
	if (/(?:^|\n)give Maya a quieter voice[.?!]?$/i.test(text)) return "voice";
	const next = /(?:^|\n)(?:write the )?next (\d+) seconds[.?!]?$/i.exec(text);
	if (next) return Math.min(590, Math.max(3, Number(next[1])));
	if (
		/^continue(?: (?:with |from )?(?:the )?selected opening)?[.?!]?$/i.test(
			text,
		)
	)
		return 35;
}

async function* localParts(
	example: NonNullable<ReturnType<typeof exampleFor>>,
	request: ProviderRequest,
	signal: AbortSignal,
	delay: number,
): AsyncGenerator<ProviderPart> {
	const { selection } = request;
	if (example === "definition") {
		yield "A **cold open** starts with a scene or question before the title or introduction. ";
		await pause(delay, signal);
		yield "Show the surprising moment first, then give viewers the context.";
		return;
	}
	if (selection && (example === "voice" || typeof example === "number")) {
		const wave = selection.selected.some((s) => s.optionId === "wave");
		yield "**" + selection.label + "** · ";
		await pause(delay, signal);
		if (example === "voice") {
			yield "Keep Maya close to the microphone. Leave a breath before the first line and let the surf fill each pause.";
			return;
		}
		const duration = example;
		const end = 10000 + duration * 1000;
		const cut = 10000 + Math.round(duration * 0.4) * 1000;
		yield "Keep the movement from the last frame and reveal why the water lights up.";
		await pause(delay, signal);
		yield {
			kind: "block",
			block: {
				type: "shotPlan",
				id: "continue",
				title: "Next " + duration + " seconds",
				shots: [
					{
						startMs: 10000,
						endMs: cut,
						visual: wave
							? "Follow the glowing foam back out to sea."
							: "Tilt from the footprint to the next step.",
						narration: wave
							? "Look at the water just behind that wave."
							: "Each step disturbs tiny organisms in the water.",
					},
					{
						startMs: cut,
						endMs: end,
						visual:
							"Hold on the glow. Match the last frame to the opening shot.",
						narration:
							"Some plankton make light when the water moves. Can you see it happen again?",
					},
				],
			},
		};
		return;
	}
	if (example === "table") {
		yield "## Compare the cuts\n\nSelect a row or copy the table to a spreadsheet.";
		const shots = selection?.plan?.shots;
		yield {
			kind: "block",
			block: {
				id: "cuts",
				type: "table",
				columns: ["Picture", "Voiceover", "Seconds"],
				rows: shots?.map((s) => [
					s.visual,
					s.narration,
					String((s.endMs - s.startMs) / 1000),
				]) ?? [
					["Wide", "Establish the location.", "3"],
					["Close-up", "Name the detail.", "2"],
				],
			},
		};
		return;
	}
	if (example === "markdown") {
		yield "## Production notes\n\n**Keep it brief.** Try *one* detail, ~~two~~.\n\n1. Open on motion.\n   - [x] Pick a frame.\n   - [ ] Record room tone.\n\n> Check the light.  \n> Hold for a beat.\n\n---\n\nUse the ";
		await pause(delay, signal);
		yield "inline `cut`" +
			' or a [reference](https://commonmark.org/).\n\n~~~json\n{\n\t"shot": "🌊"\n}\n~~~\n\n| Shot | Time |\n|---|---|\n| First | 3 |\n| Last | 4 |';
		return;
	}
	const media = request.sources.filter((asset) => asset.media);
	if (!media.length) yield "No media is attached.";
	for (const asset of media) {
		yield {
			kind: "block",
			block: {
				id: "media-" + asset.id,
				type: "media",
				assetId: asset.id,
				alt: asset.title,
				caption: asset.content.slice(0, 300) || undefined,
			},
		};
	}
}

export function replay(
	request: ProviderRequest,
	ids: RunIds,
	signal: AbortSignal,
	delay = 115,
): Replay | undefined {
	if (sample(request.text)) {
		const hasSource = request.sources.some((asset) =>
			Object.keys(refs.sourceRegistry).includes(asset.id),
		);
		return {
			events: sampleStream(ids, signal, delay, hasSource),
			files: registerFiles(refs.fileRegistry),
			durationMs: 10000,
		};
	}
	const example = exampleFor(request);
	if (example !== undefined)
		return {
			events: normalizeProviderEvent(
				ids,
				localParts(example, request, signal, delay),
			),
			files: [],
		};
}
