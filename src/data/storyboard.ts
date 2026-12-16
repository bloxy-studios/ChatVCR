import type { Shot } from "./model";

export function clock(seconds: number): string {
	const pad = (value: number) => String(value).padStart(2, "0");
	return `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;
}
export function interval(shot: Shot): string {
	return `${clock(shot.start)} – ${clock(shot.end)}`;
}

export function storyboardText(shots: Shot[]): string {
	return shots
		.map((shot) => {
			const { id, action, framing, motion, sound, transition } = shot;
			const cues = [framing, motion, sound, transition];
			const direction = cues.some(Boolean)
				? [action, ...cues].join(" · ")
				: action;
			return `${interval(shot)} · ${id}\n${direction}`;
		})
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

// Older drafts separated the action and framing with just a space. Use the
// original field boundaries when one of the two has been edited.
function direction(text: string, previous?: Shot) {
	const parts = text.split(/[ \t]*·[ \t]*/);
	if (parts.length === 4) {
		const first = parts[0];
		const boundary =
			previous?.framing && first.endsWith(` ${previous.framing}`)
				? first.length - previous.framing.length - 1
				: previous && first.startsWith(`${previous.action} `)
					? previous.action.length
					: (first.match(/^(.*[.!?]) [^.!?]+$/)?.[1].length ?? -1);
		if (boundary > 0)
			parts.splice(0, 1, first.slice(0, boundary), first.slice(boundary + 1));
	}
	if (parts.length < 5) return { ...previous, action: text };
	const [framing, motion, sound, transition] = parts.slice(-4);
	return {
		action: parts.slice(0, -4).join(" · "),
		framing: framing || undefined,
		motion: motion || undefined,
		sound: sound || undefined,
		transition: transition || undefined,
	};
}

const header =
	/^[ \t]*(\d{1,2}):([0-5]\d)[ \t]*[-–][ \t]*(\d{1,2}):([0-5]\d)[ \t]*·[ \t]*([a-zA-Z0-9-]+)[ \t]*\r?\n/;
// Split on a potential time row before validating its complete range. A broken
// header must never become part of the preceding shot's direction.
const timedRow = /^(?=[ \t]*(?:\d+:\d+|(?:\d+[ \t]*)?[-–][ \t]*\d+:\d+))/m;

export function editableStoryboard(content: string, shots?: Shot[]): string {
	// Some fixture boards store a synopsis separately from the timed rows.
	return shots?.length && !timedRow.test(content)
		? [content, storyboardText(shots)].join("\n\n")
		: content;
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
		shots.push({
			...direction(block.slice(label.length).trim(), original.get(id)),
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
