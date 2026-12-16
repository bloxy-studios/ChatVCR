import type { Shot } from "./model";

export function clock(seconds: number): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}
export function interval(shot: Shot): string {
	return `${clock(shot.start)} – ${clock(shot.end)}`;
}

function directionText({ action, framing, motion, sound, transition }: Shot) {
	const cues = [framing, motion, sound, transition];
	return cues.some(Boolean) ? [action, ...cues].join(" · ") : action;
}

export function storyboardText(shots: Shot[]): string {
	return shots
		.map((shot) => `${interval(shot)} · ${shot.id}\n${directionText(shot)}`)
		.join("\n\n");
}

export function validShots(shots: Shot[]): boolean {
	const ids = new Set<string>();
	return (
		shots.length > 0 &&
		shots.every((shot, index) => {
			if (!/^[a-zA-Z0-9-]{1,64}$/.test(shot.id) || ids.has(shot.id))
				return false;
			ids.add(shot.id);
			return (
				shot.start === (shots[index - 1]?.end ?? 0) &&
				Number.isInteger(shot.end) &&
				shot.end > shot.start &&
				shot.end <= 600 &&
				!!shot.action.trim()
			);
		})
	);
}

function direction(text: string, previous?: Shot) {
	// Preserve literal middle dots in unchanged, structured directions.
	if (previous && text === directionText(previous).trim()) return previous;
	const parts = text.split("·").map((part) => part.trim());
	if (parts.length === 1) return { ...previous, action: text };
	if (parts.length !== 5) return;
	const [action, framing, motion, sound, transition] = parts;
	return {
		action,
		framing: framing || undefined,
		motion: motion || undefined,
		sound: sound || undefined,
		transition: transition || undefined,
	};
}

const header =
	/^[ \t]*(\d{1,2}):([0-5]\d)[ \t]*[-–][ \t]*(\d{1,2}):([0-5]\d)[ \t]*·[ \t]*([a-zA-Z0-9-]+)[ \t]*\r?\n/;
// Split before validating: a damaged range may lack either a full timestamp
// or its ID. A ratio followed by prose ("16:9 close-up") is an action.
const timedRow =
	/^(?=[ \t]*(?:\d+:\d+[ \t]+\d+:\d+|\d+:\d+[ \t]*·[ \t]*[\w-]+[ \t]*\r?$|[-–—][ \t]*\d+:\d+[ \t]*(?:·|\r?$)|[\d:]+[ \t]*(?:[-–—]|to)[ \t]*(?:\d+:\d+|[\d:]*[ \t]*(?:·|\r?$))))/m;

// Before the editor opens, restore the missing action/framing separator in
// older drafts. Never guess at field boundaries while a user is editing.
function restoreLegacyRow(block: string, saved: Map<string, Shot>): string {
	const match = header.exec(block);
	if (!match) return block;
	const previous = saved.get(match[5]);
	if (!previous) return block;
	const text = block.slice(match[0].length);
	const fields = text.split("·");
	if (fields.length !== 4) return block;
	const first = fields[0].trimEnd();
	if (first === previous.action || fields[1].trim() === previous.framing)
		return block;
	let boundary = 0;
	if (previous.framing && first.endsWith(` ${previous.framing}`))
		boundary = first.length - previous.framing.length - 1;
	else if (first.startsWith(`${previous.action} `))
		boundary = previous.action.length;
	else if (!previous.framing)
		boundary = first.match(/^(.*[.!?]) [^.!?]+$/)?.[1].length ?? 0;
	if (boundary <= 0) return block;
	return `${match[0]}${text.slice(0, boundary)} ·${text.slice(boundary)}`;
}

export function editableStoryboard(content: string, shots?: Shot[]): string {
	if (!shots?.length) return content;
	// Some fixture boards store a synopsis separately from the timed rows.
	if (!timedRow.test(content))
		return [content, storyboardText(shots)].join("\n\n");
	const saved = new Map(shots.map((shot) => [shot.id, shot]));
	return content
		.split(timedRow)
		.map((block) => restoreLegacyRow(block, saved))
		.join("");
}

interface Storyboard {
	shots?: Shot[];
	error?: string;
}
export function readStoryboard(content: string, saved?: Shot[]): Storyboard {
	const first = content.search(timedRow);
	if (first < 0) {
		return saved?.length
			? { error: "Keep at least one timed shot, starting at 00:00." }
			: {};
	}
	const shots: Shot[] = [];
	const original = new Map(saved?.map((shot) => [shot.id, shot]));
	for (const block of content.slice(first).split(timedRow)) {
		const match = header.exec(block);
		if (!match)
			return {
				error: "Use a time range and shot ID, like 00:00 – 00:03 · S1.",
			};
		const [label, from, start, to, end, id] = match;
		const cues = direction(block.slice(label.length).trim(), original.get(id));
		if (!cues)
			return {
				error: `${id} needs action · framing · motion · sound · transition. Keep all four separators and leave unused cues blank.`,
			};
		shots.push({
			...cues,
			id,
			start: Number(from) * 60 + Number(start),
			end: Number(to) * 60 + Number(end),
		});
	}
	if (!validShots(shots))
		return {
			error:
				"Use unique shot IDs, an action for each shot and contiguous times from 00:00 up to 10:00.",
		};
	return { shots };
}
