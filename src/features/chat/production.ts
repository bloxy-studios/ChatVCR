import type {
	Asset,
	AssetKind,
	Brief,
	Message,
	Output,
	Reference,
	Shot,
} from "../../data/model";
import {
	clock,
	editableStoryboard,
	interval,
	readStoryboard,
	storyboardText,
} from "../../data/storyboard";
import type { Reply, Request } from "./assistant";

export { clock, interval } from "../../data/storyboard";
const formats: [AssetKind, string, RegExp][] = [
	["Script", "Script", /\bscript\b|narration/i],
	["Character", "Character sheet", /character|model sheet/i],
	["Voice", "Narrator direction", /narrator|voice|sound|delivery/i],
	["Storyboard", "Storyboard", /storyboard|shot list/i],
	["Image prompts", "Still-image prompts", /image|still/i],
	["Video prompts", "Video prompts", /video prompts?|motion prompts?/i],
	["Packaging", "Packaging", /packaging|thumbnail|title|hook|description/i],
];
const oceanTopic =
	/\b(?:oceans?|shores?|shorelines?|beach(?:es)?|plankton|reefs?)\b/i;
const durationPattern =
	/(?:^|[^\d.])(\d+(?:\.\d+)?|\.\d+)\s*(?:-\s*)?(s(?:ec(?:ond)?s?)?|min(?:ute)?s?)\b/gi;

function durationScope(
	text: string,
	match: RegExpExecArray,
	hasOpening: boolean,
) {
	const after = text.slice(match.index + match[0].length).trimStart();
	const before = text.slice(0, match.index).trimEnd();
	if (
		/^(?:in total|total|overall|in all)\b/i.test(after) ||
		/\b(?:total|overall|runtime|total length|total duration)(?:\s+(?:of|is))?:?$/i.test(
			before,
		)
	)
		return "total";
	if (/^cold[ -]open\b/i.test(after)) return "opening";
	// A source can imply the runtime only when no target length is given.
	if (
		/^(?:of\s+)?(?:(?:archival|archive|source|video|film|audio|stock)\s+)*(?:clips?|footage|excerpts?)\b/i.test(
			after,
		) ||
		(/\b(?:using|use|from|with|based on)(?: (?:a|an|the|my))?$/i.test(before) &&
			/^(?:of )?(?:video|film|audio)\b/i.test(after))
	)
		return "source";
	if (
		/^(?:video|film|short|reel|episode|script|storyboard|shot list)\b/i.test(
			after,
		)
	)
		return "video";
	if (
		/^(?:scenes?|shots?|beats?|each|per (?:scene|shot|beat))\b/i.test(after) ||
		/\b(?:scenes?|shots?|beats?) (?:of|lasts?|lasting|for)$/i.test(before)
	)
		return "beat";
	// "For 6 seconds" can time an opening. Once it has a length, or when
	// "of" introduces the material, "for" describes the larger piece.
	if (
		(/\bfor$/i.test(before) && (hasOpening || /^of\b/i.test(after))) ||
		/^(?:of\s+)?(?:video|film|short|reel|episode|clip|footage)\b/i.test(after)
	)
		return "other";
	if (
		/\bcold[ -]open(?:\s+(?:script|narration))?(?:[,:–—-]|\s+(?:that |which )?(?:is|lasts?|runs?|for|to|at|should (?:be|last)))?$/i.test(
			before,
		)
	)
		return "opening";
	return "other";
}

function requestedTiming(text: string, openingOnly: boolean) {
	// Prefer the named production's runtime over an unlabeled duration.
	// A timed scene or shot is only a part of the production.
	const lengths: Partial<Record<ReturnType<typeof durationScope>, number>> = {};
	for (const match of text.matchAll(durationPattern)) {
		const scope = durationScope(text, match, lengths.opening !== undefined);
		if (scope === "beat") continue;
		const seconds = Math.round(
			Number(match[1]) * (/^m/i.test(match[2]) ? 60 : 1),
		);
		if (scope === "opening")
			lengths.opening = Math.max(1, Math.min(600, seconds));
		else lengths[scope] ??= seconds;
	}
	return {
		video: lengths.total ?? lengths.video ?? lengths.other ?? lengths.source,
		standalone: openingOnly ? (lengths.opening ?? 10) : undefined,
		firstCut: lengths.opening,
	};
}

function briefFor(
	{ text, brief: previous, previousStoryboard, sources }: Request,
	requestedTopic: string | undefined,
	timing: ReturnType<typeof requestedTiming>,
	board?: Asset,
): Brief {
	const continuing =
		board &&
		previous &&
		previousStoryboard?.id === board.id &&
		previousStoryboard.version === board.version;
	const brief = continuing ? previous : (board?.brief ?? previous);
	const savedDuration = continuing
		? previous.duration
		: board?.shots?.[board.shots.length - 1]?.end;
	const selected = (kind: AssetKind) =>
		sources.find((a) => a.kind === kind)?.content;
	const topic =
		requestedTopic ??
		brief?.topic ??
		board?.source ??
		(sources.some((s) => s.channelId === "channel-1") || oceanTopic.test(text)
			? "Why the ocean glows"
			: (selected("Script")?.split(".")[0].slice(0, 96) ??
				(timing.standalone ? "the first frame" : text.trim().slice(0, 96))));
	const ocean = oceanTopic.test(topic);
	const character = text.match(
		/\b(?:character|appearance)\s*[:=]\s*([^\n]+)/i,
	)?.[1];
	const voice = text.match(/\b(?:voice|narrator)\s*[:=]\s*([^\n]+)/i)?.[1];
	return {
		topic,
		audience:
			text.match(
				/\bfor (kids|teens|beginners|adults|families|students|young viewers)/i,
			)?.[1] ??
			brief?.audience ??
			"Curious viewers",
		duration: Math.max(
			board?.shots?.length ?? 5,
			Math.min(
				600,
				timing.video ??
					savedDuration ??
					brief?.duration ??
					timing.standalone ??
					45,
			),
		),
		aspect:
			text.match(/\b(9:16|16:9|1:1|4:5)\b/)?.[1] ??
			(/vertical/i.test(text)
				? "9:16"
				: /horizontal/i.test(text)
					? "16:9"
					: (brief?.aspect ?? "9:16")),
		tone:
			text.match(
				/\b(playful|quiet|curious|gentle|dramatic|urgent|calm|energetic|warm)\b/i,
			)?.[1] ??
			brief?.tone ??
			"Quiet and curious",
		character:
			character ??
			selected("Character") ??
			brief?.character ??
			(ocean
				? "Maya, short curls, yellow rain jacket with the hood down, dark sea boots and a headlamp."
				: "A field reporter with short curls, a teal jacket and a pocket notebook."),
		voice:
			voice ??
			selected("Voice") ??
			brief?.voice ??
			"Close to the microphone, clear and unhurried.",
		ending:
			text.match(/\b(?:end with|ending:)\s*([^\n]+)/i)?.[1] ??
			brief?.ending ??
			(ocean
				? "Return to the first footprint. Let the surf finish the loop."
				: "Match the opening frame to close the loop."),
	};
}
function sequence(
	brief: Brief,
	ocean: boolean,
	saved?: Shot[],
	firstCut?: number,
): Shot[] {
	const { duration, topic, ending } = brief;
	const ends = saved?.map((shot) => shot.end) ?? [3, 10, 22, 37, 45];
	const original = ends[ends.length - 1];
	if (saved && original === duration) return saved;
	// Pin an explicitly timed opening in a new sequence, then scale the
	// remaining cuts together, leaving at least one second per shot.
	const opening =
		!saved && firstCut ? Math.min(firstCut, duration - ends.length + 1) : 0;
	const offset = opening ? ends[0] : 0;
	const times = [0];
	for (const [i, end] of ends.entries()) {
		const scaled =
			opening +
			Math.round(((duration - opening) * (end - offset)) / (original - offset));
		const latest = duration - (ends.length - i - 1);
		times.push(Math.max(times[i] + 1, Math.min(latest, scaled)));
	}
	if (saved) {
		return saved.map((shot, i) => ({
			...shot,
			start: times[i],
			end: times[i + 1],
		}));
	}
	const directions = ocean
		? [
				[
					"A boot lifts from wet sand, leaving a spark of blue.",
					"Close-up",
					"Tilt up",
					"A single step",
					"Cut on the lift",
				],
				[
					"Maya turns toward the water.",
					"Medium profile",
					"Push in",
					"Sharp intake of breath",
					"Match her gaze",
				],
				[
					"Tiny plankton flash in moving water.",
					"Macro",
					"Track a ripple",
					"Soft clicks",
					"Dissolve into foam",
				],
				[
					"A blue wave draws a line down the beach.",
					"Wide",
					"Pan along the shore",
					"Breaking surf",
					"Follow the foam",
				],
				[ending, "Low close-up", "Ease back", "Waves recede", "Match cut"],
			]
		: [
				[
					`Reveal a surprising detail of ${topic}.`,
					"Extreme close-up",
					"Pull back",
					"Single tap",
					"Cut on action",
				],
				[
					"The presenter points out the change.",
					"Medium",
					"Push in",
					"Room tone",
					"Eyeline match",
				],
				[
					"Show the mechanism behind the result.",
					"Macro",
					"Track across the detail",
					"Soft pulse",
					"Dissolve",
				],
				[
					"Repeat the moment in context.",
					"Wide",
					"Pan left",
					"Music rises",
					"Cut to detail",
				],
				[ending, "Close-up", "Lock off", "Room tone fades", "Match cut"],
			];
	return directions.map(([action, framing, motion, sound, transition], i) => ({
		id: `S${i + 1}`,
		start: times[i],
		end: times[i + 1],
		action,
		framing,
		motion,
		sound,
		transition,
	}));
}
const defaultPace = 125;
function wordsPerMinute(voice: string) {
	const match = voice.match(/\b([1-9]\d{1,2})\s*(?:wpm|words per minute)\b/i);
	return match ? Number(match[1]) : undefined;
}
function wordCount(line: string) {
	return line.match(/\S+/g)?.length ?? 0;
}

// Keep complete lines. A very short cut can carry the caption alone.
function fitLine(seconds: number, pace: number, ...options: string[]) {
	return options.find((line) => wordCount(line) * 60 <= seconds * pace) ?? "";
}

function coldOpen(brief: Brief, seconds: number, direction?: string): string {
	const pace = wordsPerMinute(brief.voice) ?? defaultPace;
	const line = fitLine(
		seconds,
		pace,
		`Watch ${brief.topic} closely. One tiny detail gives the whole story away. Can you spot it before the cut?`,
		`Watch ${brief.topic} closely. What changes first?`,
		"See that?",
		"Watch.",
	);
	const words = wordCount(line);
	const cut = direction
		? `End ${direction}.`
		: "Cut to the title just before the reveal.";
	return [
		`00:00 – ${clock(seconds)} · Cold open`,
		line,
		`On screen · Open tight on ${brief.topic}. ${cut}`,
		`${words} words · about ${Math.ceil((words * 60) / pace)} seconds at ${pace} wpm.`,
	]
		.filter(Boolean)
		.join("\n");
}

function script(brief: Brief, shots: Shot[], ocean: boolean): string {
	const full = ocean
		? [
				"Who switched on the sand?",
				"Maya lifts her boot. A little constellation appears where the sole pressed down.",
				"It fades almost at once. She draws a circle at the edge of the water and the circle answers in blue.",
				"Some microscopic plankton produce a flash when the water around them moves. One foot can disturb a handful. Imagine what a breaking wave can do.",
				"There it is, a ribbon of light. Now look back at her first step.",
			]
		: [
				"What just changed here?",
				"Take a closer look at " +
					brief.topic +
					". Start with the smallest detail you can see.",
				"Cover the rest of the scene for a moment. Which part moves first? Keep watching that spot as we run it again.",
				"Now bring the whole picture back. Follow the chain from that first small change to the result. Would you have noticed it on the first pass?",
				"Back where we started, the clue was there all along. Can you spot it now?",
			];
	const short = ocean
		? [
				"Glowing sand?",
				"Maya steps back.",
				"Her footprint flashes blue.",
				"Moving water makes tiny plankton glow.",
				"Watch her step.",
			]
		: [
				"See that?",
				`Look at ${brief.topic}.`,
				"One tiny detail gives the game away.",
				"Pull back. That shape repeats across the whole scene.",
				"Did you catch the first one?",
			];
	const cues = ["Watch.", "Right there.", "Spot it?", "Zoom out.", "Again?"];
	const pace = wordsPerMinute(brief.voice) ?? defaultPace;
	const custom = shots.length !== full.length;
	const lines = shots.map((shot, i) =>
		custom
			? fitLine(shot.end - shot.start, pace, shot.action)
			: fitLine(shot.end - shot.start, pace, full[i], short[i], cues[i]),
	);
	const words = wordCount(lines.join(" "));
	const spoken = Math.ceil((words * 60) / pace);
	const captions = ocean
		? [
				"Light underfoot",
				"One step",
				"A flash of blue",
				"Bioluminescence",
				"Look again",
			]
		: ["Watch closely", brief.topic, "The clue", "The result", "Replay"];
	return (
		shots
			.map((s, i) =>
				[
					interval(s) +
						" · " +
						(custom
							? s.id
							: ["Hook", "Setup", "Discovery", "Payoff", "Loop"][i]),
					lines[i],
					`On screen · ${custom ? s.action : captions[i]}`,
				]
					.filter(Boolean)
					.join("\n"),
			)
			.join("\n\n") +
		"\n\n" +
		words +
		" words · about " +
		spoken +
		` seconds at ${pace} wpm. Allow ${brief.duration - spoken} seconds for action and pauses.` +
		"\n" +
		brief.ending
	);
}
function write(
	kind: AssetKind,
	brief: Brief,
	shots: Shot[],
	ocean: boolean,
): string {
	const { topic, aspect, character, tone, voice } = brief;
	const setting = ocean
		? "a moonless beach, wet sand, blue light reflected in foam"
		: `a field location for ${topic}, soft side light`;
	switch (kind) {
		case "Script":
			return script(brief, shots, ocean);
		case "Character":
			return (
				character +
				"\n\nProps · " +
				(ocean ? "Headlamp and sample vial" : "Sketchbook and pencil") +
				"\nPalette · " +
				(ocean
					? "Midnight blue, yellow and sea green"
					: "Teal, slate and cream") +
				"\nFront · Curious, eyes wide.\nSide · Lean toward the discovery.\nBack · Keep the same silhouette, hair and clothing."
			);
		case "Voice":
			return [
				voice,
				`Tone · ${tone}.`,
				wordsPerMinute(voice) ? "" : `Pace · ${defaultPace} words per minute.`,
				/\b(?:pause|pauses|silence)\b/i.test(voice)
					? ""
					: "Pause for one beat after the opening.",
				"Emphasis · Lean into the first question. Let the answer settle.",
				ocean
					? "Pronunciation · bioluminescence (bye-oh-loo-mih-NESS-ence)."
					: "Pronunciation · Articulate each syllable of the topic on first mention.",
				`Closing cue · ${brief.ending}`,
			]
				.filter(Boolean)
				.join("\n");
		case "Storyboard":
			return storyboardText(shots);
		case "Image prompts":
		case "Video prompts":
			return shots
				.map((s) => {
					const framing = s.framing ?? "Medium shot";
					const still = `${s.id} · ${aspect} · ${framing} at ${setting}. ${character} ${s.action}`;
					if (kind === "Image prompts") return still;
					return [
						still,
						`${interval(s)} · ${s.end - s.start} seconds · ${s.motion ?? "Hold steady"}.`,
						`Start on ${framing.toLowerCase()}. End on the completed action.`,
						s.sound,
						s.transition ?? "Cut on action",
					]
						.filter(Boolean)
						.join("\n");
				})
				.join("\n\n");
		case "Packaging":
			return [
				"Title 1 · " +
					topic +
					" in " +
					brief.duration +
					" seconds — a clear time promise.",
				"Title 2 · What changed in the first frame? — invites a second look.",
				`Description · Follow one small clue to discover ${topic}.`,
				"Thumbnail A · Isolate the first clue against a dark field for contrast.",
				"Thumbnail B · Pair the reaction with the reveal to show scale.",
				"Hook A · “Did you catch that?” invites a search.",
				"Hook B · “Run it backwards.” promises a different perspective.",
			].join("\n\n");
		default:
			return topic;
	}
}
const creation =
	/\b(?:make|write|draw|create|draft|generate|produce|design|give|build)\b/i;
function storyboardCommand(clause: string) {
	const object = /^\s*(?:please\s+)?storyboard\s+(.+)/i.exec(clause)?.[1];
	if (!object) return false;
	if (!/^that\b/i.test(object))
		return /^(?:it|the|my|our|a|an|your|each|every|this)\b/i.test(object);
	// "That" can point at any subject ("that new concept"). Only treat
	// it as a relative clause when it describes the existing board.
	const description = object
		.slice(4)
		.trim()
		.split(/[,;.!?\n]/, 1)[0];
	return !/^(?:i|we|you|they|he|she|was|is|has|had)\b|\s(?:\w+ed|sent|made|drew|wrote|gave|did)\b/i.test(
		description,
	);
}
// Separate the target of an explicit conversion from its source. A preceding
// description of the input isn't an output request ("I edited the board.").
function outputRequest(text: string) {
	// Title punctuation doesn't split a command. Keep offsets so that topics
	// and requested formats outside the source retain their original spelling.
	const syntax = text.replace(
		/“[^”\n]*”|‘[^’\n]*’|"[^"\n]*"|(?<!\w)'[^'\n]*'(?!\w)/g,
		(title) => "_".repeat(title.length),
	);
	// In "Storyboard ‘Title’ to follow the script", the script is a
	// constraint on the requested storyboard, not the conversion target.
	const purpose =
		/^\s*(storyboard|shot\s+list)\s+(?:_+\s+)?to\s+(?:follow|match|reflect|fit|illustrate|accompany|align\s+with)\s+(?:(?:the|my|our|this|that|a|an|existing|attached|saved)\s+)*(?:script|narration|voiceover|voice|character sheet|shot list)\b/i.exec(
			syntax,
		);
	if (purpose) return purpose[1] + text.slice(purpose[0].length);
	const conversion =
		/\b(?:turn(?!\s+(?:up|down)\b)|convert|transform)\b[^.!?\n]*?\b(?:into|to)\s+|^\s*(?:storyboard|shot\s+list)\s+(?:_+\s+)?(?:into|to)\s+/i.exec(
			syntax,
		);
	if (!conversion) return text;
	const target = text.slice(conversion.index + conversion[0].length);
	if (!formats.some(([, , pattern]) => pattern.test(target))) return text;
	const earlier = text.slice(0, conversion.index);
	const nounRequest =
		/(?:^|[.!?\n])\s*(?:please\s+)?(?:a\s+|an\s+)?(?:storyboard|shot list|script|narration|character sheet|voice|image prompts?|video prompts?|packaging)\b(?=\s*(?:[,;.!?\n]|$|(?:first|please|and|then|about|of|for|on|with)\b))/i;
	return creation.test(earlier) ||
		nounRequest.test(earlier) ||
		earlier.split(/[;.!?\n]/).some(storyboardCommand)
		? earlier + target
		: target;
}

function sourceConjunction(join: string, index: number, input: string): string {
	const next = input.slice(index + join.length);
	// A relative clause ("storyboard that I attached") still describes
	// the input. A standalone pronoun is the object of a new command.
	if (storyboardCommand(next)) return join;
	const clause =
		input
			.slice(0, index)
			.split(/[,;.!?\n]/)
			.pop() ?? "";
	const source = clause.search(/\b(?:use|using|from|based on)\b/i);
	return source >= 0 && !creation.test(clause.slice(source)) ? "using" : join;
}
// "Ending on a close-up" describes the cut. "An ending" names another beat.
const endingDirection =
	/,\s*ending\s+((?!(?:and|then|plus|followed by)\b)[^;.!?\n]+)/i;
function onlyColdOpen(intent: string): boolean {
	const output = intent.replace(durationPattern, " ").replace(/\s+/g, " ");
	// "Script for a cold open" can name the opening alone or introduce a
	// list of beats. Keep the script request when it covers the whole story.
	const opening =
		/\b(?:(?:script|narration) for (?:(?:a|the|this|my) )?)?cold[ -]open(?: (?:script|narration))?\b/i.exec(
			output,
		);
	if (
		!opening ||
		/\b(?:full|complete|entire|whole)(?:[- ]length)? (?:script|narration)\b/i.test(
			output,
		)
	)
		return false;
	const after = output.slice(opening.index + opening[0].length);
	// Within an ending cue, coordinated camera movements ("a pan and a
	// reveal of her face") belong together. A new structural beat or an
	// explicit sequence boundary ends that cue.
	const beats = after.replace(
		/, *ending (?!and |then |plus |followed by )[^,;.!?\n]*?(?=[,;.!?\n]|$| (?:then|plus|followed by) | and (?:a |an |the )?(?:payoff|outro|ending|loop|(?:final )?scene)\b)/gi,
		"",
	);
	if (
		/(?:, *| (?:and|plus|then|followed by) )(?:(?:a|an|the|one|two|three|\d+) (?:[\w-]+ ){0,2})?(?:scenes?|beats?|setup|discovery|reveal|payoff|ending|outro|loop)\b/i.test(
			beats,
		)
	)
		return false;
	const rest = output.slice(0, opening.index) + after;
	return !formats.some(([, , pattern]) => pattern.test(rest));
}

function workIntent(text: string) {
	// In a source list, "along with" joins inputs. In an output request
	// it joins outputs ("make video prompts along with the storyboard").
	const intent = outputRequest(text)
		.replace(/\b(?:along\s+with|together\s+with|and)\b/gi, sourceConjunction)
		.replace(/\b(?:along|together)\s+with\b/gi, "and")
		.replace(
			/\b(?:from|for|use|using|with|based\s+on)\s+(?:(?:this|the|my|that|our|saved|attached|selected|edited|current|revised|existing)\s+)*(?:storyboard|shot\s+list)\b/gi,
			" ",
		);
	const requested = formats.filter(([, , pattern]) => pattern.test(intent));
	const complete = /complete package|all outputs|full package/i.test(text);
	const openingOnly = !complete && onlyColdOpen(intent);
	const kinds = complete
		? formats
		: requested.length || openingOnly
			? requested
			: formats.filter(([kind]) =>
					["Script", "Voice", "Storyboard"].includes(kind),
				);
	// "On" introduces a subject after a media format, but also occurs in camera directions.
	const subject = intent
		.match(
			/\b(?:about|(?:(?:video|short|prompt|script|storyboard|package|film|reel)s?|documentar(?:y|ies))\s+on)\s+([^.!?\n]+)/i,
		)?.[1]
		.trim();
	const reference =
		/^(?:(?:the\s+)?(?:same|current|previous|original)|this|that)\s+(?:topic|subject|story|theme)\b/i;
	const label = subject?.match(reference);
	const explicit = label
		? subject?.slice(label[0].length).match(/^\s*[:–—-]\s*(.+)$/)?.[1]
		: subject;
	// Require an instruction's object or direction. A production verb
	// alone can also be part of a subject such as "Focus groups".
	const instruction =
		/^(?:please\s+)?(?:make|keep|change|replace|move|use|start|end|add|remove|cut|focus|show|hold|frame|zoom|shoot|turn|switch|continue)\s+(?:a|an|the|this|that|my|our|it|them|each|all|on|in|out|with|to|from|at|for|by|into|up|down|left|right|closer|wide|slowly|faster|slower|more|less|aspect\s+ratio|format|duration|orientation|shot|scene|timing|camera|framing|cuts?|shots|pacing|narration|sound|music|captions|transitions)\b/i;
	const requestedTopic =
		explicit &&
		!/^(?:it|this|that)$/i.test(explicit) &&
		!(label && instruction.test(explicit))
			? explicit
			: undefined;
	// When creating a storyboard, its prompts must share the new sequence.
	const convertShots =
		!requestedTopic &&
		!kinds.some(([kind]) => kind === "Storyboard") &&
		kinds.some(
			([kind]) => kind === "Image prompts" || kind === "Video prompts",
		);
	return { kinds, requestedTopic, convertShots, openingOnly };
}

// Find the most recent opening length in the current topic's Work turns.
// Intervening revisions inherit that timing without repeating it in the brief.
export function previousOpening(
	messages: Message[],
	topic: string,
): number | undefined {
	for (let i = messages.length - 1; i > 0; i--) {
		const { brief } = messages[i];
		if (!brief) continue;
		const prompt = messages[i - 1];
		if (brief.topic !== topic || prompt.role !== "user" || !prompt.text) return;
		const intent = workIntent(prompt.text);
		// A conversion establishes a new sequence even for the same topic.
		// The rendered video prompts include the actual (possibly retimed) cut.
		if (intent.convertShots && messages[i].references?.length) {
			const cut = /^00:00 – (\d{2}):(\d{2}) · \d+ seconds · /m.exec(
				messages[i].text ?? "",
			);
			return cut ? Number(cut[1]) * 60 + Number(cut[2]) : undefined;
		}
		const timing = requestedTiming(prompt.text, intent.openingOnly);
		if (timing.standalone) return Math.min(timing.standalone, brief.duration);
		if (timing.firstCut !== undefined) return timing.firstCut;
	}
}

// Only the last successful Work turn owns the thread brief. Its references
// alone cannot distinguish a conversion from a new package with a board attached.
export function previousStoryboard(
	messages: Message[],
	assets: Asset[],
): Reference | undefined {
	for (let i = messages.length - 1; i > 0; i--) {
		const response = messages[i];
		if (
			response.role !== "assistant" ||
			(!response.outputIds?.length && !response.brief)
		)
			continue;
		const prompt = messages[i - 1];
		if (prompt.role !== "user" || !workIntent(prompt.text ?? "").convertShots)
			return;
		return response.references
			?.filter((ref) =>
				assets.some(
					(asset) => asset.id === ref.id && asset.kind === "Storyboard",
				),
			)
			.pop();
	}
}

export function compose(request: Request): Reply {
	const { kinds, requestedTopic, convertShots, openingOnly } = workIntent(
		request.text,
	);
	const timing = requestedTiming(request.text, openingOnly);
	// Keep the converted board's actual cuts only while that revision is
	// selected. A new topic or explicit opening length starts a new sequence.
	const preserveCuts =
		!requestedTopic &&
		!timing.firstCut &&
		!openingOnly &&
		kinds.some(([kind]) => kind === "Script") &&
		/\b(?:keep|retain|preserve|match|follow|reuse|use)\b[^.!?\n]*\b(?:cuts|timings?|shot lengths)\b/i.test(
			request.text,
		);
	const converted = request.previousStoryboard;
	const source = convertShots
		? request.sources.filter((source) => source.kind === "Storyboard").pop()
		: preserveCuts && converted
			? request.sources.find(
					(s) =>
						s.kind === "Storyboard" &&
						s.id === converted.id &&
						s.version === converted.version,
				)
			: undefined;
	const saved =
		source &&
		readStoryboard(
			editableStoryboard(source.content, source.shots),
			source.shots,
		);
	if (saved?.error) return { text: saved.error };
	if (source && !saved?.shots?.length)
		return {
			text: "Add timed shots to this storyboard in the workspace before generating prompts.",
		};
	const board = source && { ...source, shots: saved?.shots };
	const brief = briefFor(request, requestedTopic, timing, board);
	if (timing.standalone) {
		const text = coldOpen(
			brief,
			Math.min(brief.duration, timing.standalone),
			endingDirection.exec(request.text)?.[1].trim(),
		);
		return {
			brief,
			text,
			outputs: [
				{
					id: crypto.randomUUID(),
					name: "Cold open",
					kind: "Script",
					type: "Doc",
					content: text,
				},
			],
		};
	}
	const ocean = oceanTopic.test(brief.topic);
	const firstCut =
		timing.firstCut ??
		(brief.topic === request.brief?.topic
			? request.previousOpening
			: undefined);
	const shots = sequence(brief, ocean, board?.shots, firstCut);
	const outputs: Output[] = kinds.map(([kind, name]) => ({
		id: crypto.randomUUID(),
		name,
		kind,
		type: "Doc",
		content: write(kind, brief, shots, ocean),
		shots: kind === "Storyboard" ? shots : undefined,
	}));
	const structure = request.sources.some((s) => s.segments?.length)
		? "Start on one detail, then widen the reveal. "
		: "";
	return {
		brief,
		outputs,
		text: [
			brief.topic +
				" · " +
				brief.duration +
				" seconds · " +
				brief.aspect +
				" · " +
				brief.audience,
			`${structure + brief.tone}. ${brief.ending}`,
			outputs.find((o) => o.kind === "Script")?.content ?? outputs[0].content,
		].join("\n\n"),
	};
}
