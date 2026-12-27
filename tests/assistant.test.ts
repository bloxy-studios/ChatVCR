import { test, expect } from "bun:test";
import { demo } from "../src/data/preview";
import { interval, previousStoryboard } from "../src/features/chat/production";
import {
	answer,
	resolveSelection,
	type Request,
	unconfiguredService,
} from "../src/features/chat/assistant";
import sample from "../fixtures/reference-test.json";
const base: Request = {
	text: sample.question,
	threadId: "study",
	mode: "chat",
	...resolveSelection(demo, [{ id: "channel-1", version: 1 }]),
};
test("exact evidence, citation order and removal", () => {
	expect(base.sources.map((s) => s.id)).toEqual(sample.sourceIds);
	const both = answer(base);
	expect(both.text).toContain(sample.expectedExcerpt);
	expect(
		both.citations?.map((c) => ({
			assetId: c.id,
			startSeconds: c.startSeconds,
		})),
	).toEqual(sample.citations);
	const one = answer({
		...base,
		...resolveSelection(demo, [{ id: "asset-8", version: 1 }]),
	});
	expect(one.citations?.map((c) => c.id)).toEqual(["asset-8"]);
	expect(one.text).not.toContain("Both open");
	expect(answer({ ...base, sources: [] }).text).toContain("transcript");
	expect(
		answer({ ...base, text: "What camera movement made this go viral?" }).text,
	).toContain("cannot");
	expect(answer({ ...base, text: "Book a taxi" }).text).toContain("video");
});
test("a specific moment overrides a channel selection and remains deduplicated", () => {
	const selected = resolveSelection(demo, [
		{ id: "channel-1", version: 1 },
		{ id: "asset-5", version: 1, startSeconds: 3 },
	]);
	expect(selected.references).toHaveLength(2);
	expect(answer({ ...base, ...selected }).citations?.[0]).toEqual({
		id: "asset-5",
		version: 1,
		startSeconds: 3,
	});
});
test("look up a phrase in the selected excerpts and report missing evidence", () => {
	const search = { ...base, text: 'Which transcript mentions "the foam"?' };
	const result = answer(search);
	expect(result.citations).toEqual([
		{ id: "asset-8", version: 1, startSeconds: 9 },
	]);
	expect(result.text).toContain("Then the foam brings it to shore.");
	const other = resolveSelection(demo, [{ id: "asset-5", version: 1 }]);
	const missing = answer({ ...search, ...other });
	expect(missing.citations ?? []).toHaveLength(0);
	expect(missing.text).toContain("excerpt");
	expect(missing.text).not.toContain("Then the foam brings it to shore.");
});
test("pacing is grounded in the interval between the opening and next line", () => {
	const result = answer({ ...base, text: "Compare the pacing of the hooks" });
	expect(result.citations?.map((citation) => citation.startSeconds)).toEqual([
		3, 4,
	]);
	expect(result.text).toContain("3 seconds");
	expect(result.text).toContain("4 seconds");
});
test("temporary chats never claim the prompt was saved", async () => {
	const response = await unconfiguredService.reply(
		{ ...base, threadId: "temporary" },
		new AbortController().signal,
	);
	expect(response.text).not.toContain("saved locally");
});
test("a timestamp outside the supplied excerpts cannot cite the last available line", () => {
	const selected = resolveSelection(demo, [
		{ id: "asset-5", version: 1, startSeconds: 38 },
		{ id: "asset-8", version: 1, startSeconds: 5 },
	]);
	const result = answer({ ...base, ...selected });
	expect(result.citations).toEqual([
		{ id: "asset-8", version: 1, startSeconds: 4 },
	]);
	expect(result.text).toContain("00:38");
	expect(result.text).toContain("unavailable");
});
test("complete package covers the requested duration with continuity", () => {
	const result = answer({
		...base,
		mode: "work",
		text: "Create a complete package for a 45-second vertical Short",
	});
	expect(result.outputs).toHaveLength(7);
	const shots = result.outputs?.find((o) => o.kind === "Storyboard")?.shots;
	expect(shots?.map((s) => [s.start, s.end])).toEqual([
		[0, 3],
		[3, 10],
		[10, 22],
		[22, 37],
		[37, 45],
	]);
	for (const kind of ["Image prompts", "Video prompts"]) {
		const content = result.outputs?.find((o) => o.kind === kind)?.content;
		for (const shot of shots ?? []) expect(content).toContain(shot.id);
		expect(content?.match(/yellow rain jacket/gi)).toHaveLength(5);
	}
	expect(result.outputs?.find((o) => o.kind === "Script")?.content).toContain(
		"words",
	);
	const revised = answer({
		...base,
		mode: "work",
		text: "Just the storyboard, now 30 seconds",
		brief: result.brief,
	});
	expect(revised.outputs).toHaveLength(1);
	expect(revised.outputs?.[0].shots?.[4].end).toBe(30);
	expect(revised.brief?.character).toBe(result.brief?.character);
	const board = answer({
		...base,
		mode: "work",
		text: "Turn that script into a vertical storyboard.",
		brief: result.brief,
	});
	expect(board.outputs?.map((item) => item.kind)).toEqual(["Storyboard"]);
});
test("a new package and its prompts follow the requested topic with an unrelated board attached", () => {
	const saved = { ...demo.assets[3], brief: demo.chats[0].brief };
	const result = answer({
		...base,
		mode: "work",
		sources: [saved],
		text: "Create a complete package about fireflies",
	});
	expect(result.outputs).toHaveLength(7);
	const board = result.outputs?.find((item) => item.kind === "Storyboard");
	expect(board?.shots?.[0].action).toContain("fireflies");
	for (const output of result.outputs ?? []) {
		expect(output.content).not.toMatch(/Maya|sand|surf|plankton|footprint/i);
		if (output.kind?.endsWith("prompts")) {
			for (const shot of board?.shots ?? []) {
				expect(output.content).toContain(shot.action);
			}
		}
	}
	const fresh = answer({
		...base,
		mode: "work",
		sources: [saved],
		text: "Write video prompts about fireflies",
	});
	expect(fresh.outputs?.[0].content).toContain("fireflies");
	expect(fresh.outputs?.[0].content).not.toContain("Boot lands");
	const conversion = answer({
		...base,
		mode: "work",
		sources: [saved],
		text: "Make video prompts based on this storyboard",
	});
	expect(conversion.outputs?.map((item) => item.kind)).toEqual([
		"Video prompts",
	]);
	expect(conversion.outputs?.[0].content).toContain("Boot lands");
});
test("a theme label introduces the explicit new subject", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	for (const text of [
		"Generate video prompts about this theme: rebuilding after a flood",
		"Write video prompts about the same topic — rebuilding after a flood",
	]) {
		const result = answer({ ...base, ...selection, mode: "work", text });
		expect(result.brief?.topic).toBe("rebuilding after a flood");
		expect(result.outputs?.[0].content).not.toContain("Boot lands");
	}
});
test("a documentary subject takes priority over an unrelated storyboard", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	for (const text of [
		"Generate video prompts for a documentary on fireflies",
		"Write image prompts for short documentaries on fireflies",
	]) {
		const result = answer({ ...base, ...selection, mode: "work", text });
		expect(result.brief?.topic).toBe("fireflies");
		expect(result.outputs).toHaveLength(1);
		expect(result.outputs?.[0].content).toContain("fireflies");
		expect(result.outputs?.[0].content).not.toMatch(/Boot lands|plankton|surf/);
	}
});
test("a storyboard named as the input does not add a new storyboard output", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	for (const text of [
		"Make video prompts from the attached storyboard",
		"Make video prompts with the attached storyboard",
		"Convert this storyboard to video prompts",
		'Turn this storyboard into "video prompts"',
		"Convert my ‘What if?’ storyboard into “video prompts”",
		"Convert my ‘What If?’ storyboard into video prompts",
		'Turn "The Script! Part 2" into video prompts',
		"Turn my 'What if?' storyboard into video prompts",
		"Storyboard to video prompts",
		'Storyboard "Five-shot storyboard" to video prompts',
		"Shot list “Script! Part 2” to video prompts",
		"Convert the selected shot list to video prompts",
		"Using my selected storyboard, write video prompts",
		"Use the saved shot list to create video prompts",
		"Make video prompts based on the revised storyboard",
		"I edited the storyboard. Turn it into video prompts",
		"Storyboard attached. Turn it into video prompts.",
		"Storyboard that Alex edited. Turn it into video prompts.",
		"Storyboard that the director revised. Convert it to video prompts.",
		"Shot list is attached. Turn it into video prompts.",
		"Turn up the contrast in the video prompts to create a dramatic look",
		"Using my notes along with the saved storyboard, generate video prompts",
		"Using the notes and the saved shot list, write video prompts",
		"I just finished the shot list. Convert it to video prompts",
		"Generate video prompts from the attached storyboard for a documentary on the same topic",
		"Generate video prompts about this subject",
	]) {
		const result = answer({ ...base, ...selection, mode: "work", text });
		expect(result.outputs?.map((item) => item.kind)).toEqual(["Video prompts"]);
		expect(result.outputs?.[0].content).toContain(
			"Boot lands. Sand flashes blue.",
		);
		expect(result.outputs?.[0].content).toContain("00:37 – 00:45");
	}
	const fresh = answer({
		...base,
		...selection,
		mode: "work",
		text: "Make a storyboard and video prompts about fireflies",
	});
	expect(fresh.outputs?.map((item) => item.kind)).toEqual([
		"Storyboard",
		"Video prompts",
	]);
	expect(fresh.outputs?.[1].content).toContain("fireflies");
});
test("the purpose of storyboarding a named film does not request a script", () => {
	for (const text of [
		"Storyboard ‘The Great Escape’ to follow the script",
		"Storyboard “The Script!” to match the narration",
	]) {
		expect(
			answer({ ...base, mode: "work", text }).outputs?.map((o) => o.kind),
		).toEqual(["Storyboard"]);
	}
});
test("combined storyboard and prompt requests generate one new shared sequence", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	for (const text of [
		"Create a storyboard to start, then generate video prompts",
		"Make video prompts along with the storyboard.",
		"Make video prompts together with the shot list",
		"Create a storyboard and turn it into video prompts",
		"Create a storyboard. Turn it into video prompts.",
		"A storyboard, please. Turn it into video prompts.",
		"Storyboard first, then turn it into video prompts.",
		"Storyboard the opening. Turn it into video prompts.",
		"Storyboard that scene. Turn it into video prompts.",
		"Storyboard that intro. Turn it into video prompts.",
		"Storyboard that new concept, then convert it to video prompts.",
		"Please storyboard a short, then convert it to video prompts.",
	]) {
		const result = answer({ ...base, ...selection, mode: "work", text });
		expect(result.outputs?.map((output) => output.kind)).toEqual([
			"Storyboard",
			"Video prompts",
		]);
		const shots = result.outputs?.[0].shots;
		expect(shots).toHaveLength(5);
		const prompts = result.outputs?.[1].content;
		expect(prompts).not.toContain("Boot lands");
		for (const shot of shots ?? []) expect(prompts).toContain(shot.action);
	}
});
test("a relative clause can qualify a storyboard in a list of sources", () => {
	for (const text of [
		"Write a script from both the notes and storyboard that I attached",
		"Write a script from my notes and storyboard that was uploaded",
		"Write a script from my notes and storyboard that Alex edited",
		"Write a script from notes and storyboard that my collaborator sent",
	]) {
		expect(
			answer({ ...base, mode: "work", text }).outputs?.map((o) => o.kind),
		).toEqual(["Script"]);
	}
});
test("an imperative after a source list starts another Work instruction", () => {
	for (const text of [
		"Write a script from my notes and storyboard it",
		"Write a script from my notes and storyboard that.",
		"Write a script from notes and storyboard the opening",
		"Write a script from my notes and storyboard that concept",
	]) {
		expect(
			answer({ ...base, mode: "work", text }).outputs?.map((o) => o.kind),
		).toEqual(["Script", "Storyboard"]);
	}
});
test("an explicit subject can start with a production term", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	for (const subject of [
		"Focus groups in market research",
		"Frame rates in animation",
		"Change management",
	]) {
		const text = `Make video prompts about this subject: ${subject}`;
		const result = answer({ ...base, ...selection, mode: "work", text });
		expect(result.brief?.topic).toBe(subject);
		expect(result.outputs?.[0].content).not.toContain("Boot lands");
	}
});
test("production overrides after a topic reference reframe the saved shots", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	for (const override of [
		"switch aspect ratio to 16:9",
		"change format to 16:9",
	]) {
		const result = answer({
			...base,
			...selection,
			mode: "work",
			text: `Make video prompts about the same topic — ${override}`,
		});
		expect(result.brief?.topic).toBe("Why the ocean glows");
		expect(result.outputs?.[0].content).toContain("Boot lands");
		expect(result.outputs?.[0].content).toContain("16:9");
	}
});
test("camera placement and focus instructions keep the selected storyboard's topic and shots", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	const request = { ...base, ...selection, mode: "work" as const };
	for (const text of [
		"Turn this storyboard into video prompts with the camera on a tripod",
		"Make video prompts from the attached storyboard, focusing on the footprint",
		"Write video prompts with the camera on a dolly",
		"Make video prompts about the same topic — make the first shot a close-up",
		"Make video prompts about this subject: keep the existing timing",
		"Make video prompts about this subject: focus on the footprints",
	]) {
		const result = answer({ ...request, text });
		expect(result.brief?.topic).toBe("Why the ocean glows");
		expect(result.outputs?.[0].content).toContain(
			"Boot lands. Sand flashes blue.",
		);
		expect(result.outputs?.[0].content).toContain("00:37 – 00:45");
	}
	const fresh = answer({ ...request, text: "Make video prompts on fireflies" });
	expect(fresh.brief?.topic).toBe("fireflies");
	expect(fresh.outputs?.[0].content).not.toContain("Boot lands");
});
test("convert the saved storyboard into one prompt per original shot", () => {
	const selection = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	const result = answer({
		...base,
		...selection,
		mode: "work",
		text: "Turn this storyboard into image and video prompts",
	});
	expect(result.outputs?.map((o) => o.kind)).toEqual([
		"Image prompts",
		"Video prompts",
	]);
	for (const output of result.outputs ?? []) {
		const prompts = output.content?.split("\n\n");
		expect(prompts).toHaveLength(5);
		for (const [i, shot] of (selection.sources[0].shots ?? []).entries()) {
			expect(prompts?.[i]).toContain(shot.id);
			expect(prompts?.[i]).toContain(shot.action);
			expect(prompts?.[i]).toContain("yellow rain jacket");
			expect(prompts?.[i]).not.toContain("undefined");
		}
	}
});
test("video prompts inherit the selected revision's timing, framing, sound, motion and cut", () => {
	const board = {
		...demo.assets[3],
		brief: demo.chats[0].brief && { ...demo.chats[0].brief, aspect: "16:9" },
		shots: [
			{
				id: "B",
				start: 0,
				end: 6,
				action: "Light the lantern",
				framing: "Wide angle",
				motion: "Dolly left",
				sound: "Chime",
				transition: "Fade to red",
			},
			{ id: "A", start: 6, end: 19, action: "Lower the lantern" },
		],
	};
	const result = answer({
		...base,
		mode: "work",
		sources: [board],
		text: "Write video prompts for this storyboard",
	});
	expect(result.outputs?.map((o) => o.kind)).toEqual(["Video prompts"]);
	expect(result.brief?.duration).toBe(19);
	const prompts = result.outputs?.[0].content?.split("\n\n");
	expect(prompts).toHaveLength(2);
	for (const detail of [
		"B · 16:9",
		"6 seconds",
		"Light the lantern",
		"Wide angle",
		"Dolly left",
		"Chime",
		"Fade to red",
	]) {
		expect(prompts?.[0]).toContain(detail);
	}
	expect(prompts?.[1]).toContain("A · 16:9");
	expect(prompts?.[1]).toContain("13 seconds");
	expect(prompts?.[1]).toContain("Lower the lantern");
});
test("storyboard conversion uses the saved brief before the current chat's defaults", () => {
	const previous = demo.chats[0].brief;
	if (!previous) throw Error("Missing fixture brief");
	const horizontal = {
		...previous,
		aspect: "16:9",
		character: "A diver wearing a red suit.",
		tone: "Calm",
	};
	const request = {
		...base,
		mode: "work" as const,
		brief: previous,
		sources: [{ ...demo.assets[3], brief: horizontal }],
	};
	const converted = answer({
		...request,
		text: "Turn this storyboard into video prompts",
	});
	expect(converted.brief).toEqual(horizontal);
	expect(converted.outputs?.[0].content).toContain("S1 · 16:9");
	expect(converted.outputs?.[0].content).toContain(horizontal.character);
	const vertical = answer({
		...request,
		text: "Turn this storyboard into 30-second vertical image prompts",
	});
	expect(vertical.outputs?.[0].content).toContain("S1 · 9:16");
	expect(vertical.brief?.character).toBe(horizontal.character);
	const { id, version } = request.sources[0];
	const followUp = {
		...request,
		brief: vertical.brief,
		previousStoryboard: { id, version },
		text: "Now make video prompts",
	};
	const next = answer(followUp);
	expect(next.outputs?.[0].content).toContain("S1 · 9:16");
	expect(next.outputs?.[0].content).toContain("00:25 – 00:30");
	const square = answer({ ...followUp, text: "Make 1:1 video prompts" });
	expect(square.outputs?.[0].content).toContain("S1 · 1:1");
	for (const previousStoryboard of [
		{ id: "other", version },
		{ id, version: 2 },
	]) {
		expect(answer({ ...followUp, previousStoryboard }).brief?.aspect).toBe(
			"16:9",
		);
	}
	expect(horizontal.aspect).toBe("16:9");
});
test("a fresh package with an attached board never sets the board's conversion preferences", () => {
	const original = demo.assets[3];
	const revised = { ...original, id: "revision", version: 2 };
	const assets = [original, revised];
	const references = assets.map(({ id, version }) => ({ id, version }));
	const user = {
		id: "prompt",
		role: "user",
		text: "Make vertical video prompts",
	};
	const reply = {
		id: "reply",
		role: "assistant",
		outputIds: ["one"],
		references,
	};
	const laterChat = { id: "later", role: "assistant", outputIds: [] };
	expect(previousStoryboard([user, reply, laterChat], assets)).toEqual(
		references[1],
	);
	const fresh = { ...user, text: "Create a complete package about fireflies" };
	expect(
		previousStoryboard([user, reply, fresh, reply], assets),
	).toBeUndefined();
});
test("older saved storyboard text takes precedence over stale shot directions", () => {
	const original = demo.assets[3];
	const content = original.shots
		?.map(
			(shot) =>
				`${interval(shot)} · ${shot.id}\n${shot.action} Wide · Pan left · Chime · Fade`,
		)
		.join("\n\n")
		.replace("Boot lands. Sand flashes blue.", "A crab appears.");
	const result = answer({
		...base,
		mode: "work",
		text: "Make video prompts for this storyboard",
		sources: [{ ...original, content: content ?? "" }],
	});
	expect(result.outputs?.[0].content).toContain("A crab appears.");
	expect(result.outputs?.[0].content).not.toContain("Boot lands");
	expect(original.shots?.[0].action).toContain("Boot lands");
});
test("attaching a shorter revision after the original selects its exact cuts", () => {
	const original = demo.assets[3];
	const revision = {
		...original,
		id: "shorter",
		version: 2,
		parentId: original.id,
		content: "00:00 – 00:03 · S1\nExit left. · Wide · Pan · Bells · Fade out",
	};
	const result = answer({
		...base,
		mode: "work",
		text: "Convert this storyboard into video prompts",
		sources: [original, revision],
	});
	expect(result.brief?.duration).toBe(3);
	const content = result.outputs?.[0].content;
	expect(content).toContain("Exit left.");
	expect(content).toContain("00:00 – 00:03 · 3 seconds · Pan");
	expect(content).not.toContain("S2");
});
test("an explicit new duration retimes saved shots without rewriting their actions", () => {
	const selected = resolveSelection(demo, [{ id: "asset-4", version: 1 }]);
	const result = answer({
		...base,
		...selected,
		mode: "work",
		text: "Convert this storyboard into 30-second video prompts",
	});
	expect(result.outputs?.[0].content).toContain("00:25 – 00:30");
	expect(result.outputs?.[0].content).toContain(
		"Return to the first footprint.",
	);
	expect(selected.sources[0].shots?.[4].end).toBe(45);
});
test("a glow in a firefly story does not select the ocean production template", () => {
	for (const sources of [[], base.sources]) {
		const result = answer({
			...base,
			sources,
			mode: "work",
			text: "Storyboard a Short about how fireflies glow",
		});
		expect(result.outputs?.[0].shots?.[0].action).toContain("fireflies");
		expect(result.outputs?.[0].content).not.toMatch(/plankton|beach|surf/);
		expect(result.brief?.character).not.toContain("Maya");
	}
});
test("storyboard times accept fractional minutes and uppercase duration units", () => {
	for (const [duration, seconds] of [
		["2 MIN", 120],
		["1.5 minutes", 90],
		["0.5-minute", 30],
		[".5 min", 30],
		["45 SEC", 45],
	] as const) {
		const result = answer({
			...base,
			mode: "work",
			text: `Make a ${duration} storyboard`,
		});
		expect(result.brief?.duration).toBe(seconds);
		expect(result.outputs?.[0].shots?.[4].end).toBe(seconds);
	}
});
test("reuse a saved voice with no video and no fabricated evidence", () => {
	const sources = [
		{ ...demo.assets[2], content: "Retain two beats of silence" },
	];
	const result = answer({
		...base,
		sources,
		mode: "work",
		text: "Write voice direction for a video about fossils",
	});
	expect(result.outputs?.[0].content).toContain(sources[0].content);
	expect(result.citations ?? []).toHaveLength(0);
	expect(result.brief?.topic).toContain("fossils");
	expect(
		answer({ ...base, sources, mode: "chat", text: "Compare the hooks" }).text,
	).toContain("transcript");
});
test("an opening and a full script with an opening keep distinct scopes", () => {
	const full = answer({
		...base,
		mode: "work",
		text: "Write a 60-second script with a cold open about fireflies.",
	});
	expect(full.outputs?.[0].content).toContain("01:00 · Loop");
	const opening = answer({
		...base,
		mode: "work",
		text: "Now just the cold open.",
		brief: full.brief,
	});
	expect(opening.outputs?.[0].content).toContain("00:00 – 00:10 · Cold open");
	expect(opening.brief?.duration).toBe(60);
	expect(opening.text).toContain("fireflies");
	const short = answer({
		...base,
		mode: "work",
		text: "Write a 6-second cold open for a 30-second video about fossils.",
	});
	expect(short.brief?.duration).toBe(30);
	expect(short.outputs?.[0].content).toContain("00:00 – 00:06 · Cold open");
	expect(short.outputs?.[0].content).toContain("fossils");
});
test("a cold open script names one opening, while separate deliverables stay separate", () => {
	for (const text of [
		"Write a 6-second cold open script.",
		"Write a 6-second cold-open script for a 30-second video.",
		"Draft the script for a 6-second cold open.",
		"Draft a script for a 6-second cold open about a film's final scene.",
		"Draft a 6-second cold open, start with a scene at night.",
		"Draft a 6-second cold open script, echo the final scene.",
		"Write a 6-second cold open script, ending on a close-up.",
		"Write a 6-second cold open, ending with a cut to black.",
		"Write a 6-second cold open, ending just before the reveal.",
		"Write a 6-second cold open, ending on a wide shot, then fade to black.",
		"Write a 6-second cold open, ending with a turn, pause, and cut to black.",
		"Write a 6-second cold open, ending with a pan and a reveal of her face.",
		"Draft a 6-second cold open script, ending on a close-up and a reveal of the logo.",
	]) {
		const result = answer({ ...base, mode: "work", text });
		expect(result.outputs?.map((o) => o.name)).toEqual(["Cold open"]);
		expect(result.text).toContain("00:00 – 00:06 · Cold open");
		const direction = text.split(", ending ")[1];
		if (direction)
			expect(result.outputs?.[0].content).toContain(`End ${direction}`);
		expect(result.text).not.toContain("Payoff");
		expect(result.text).not.toContain("Loop");
	}
	const both = answer({
		...base,
		mode: "work",
		text: "Create a script and storyboard with a cold open.",
	});
	expect(both.outputs?.map((o) => o.kind)).toEqual(["Script", "Storyboard"]);
});
test("a script that lists a cold open alongside other beats includes the full sequence", () => {
	for (const text of [
		"Write a full script for a cold open, two scenes, and a payoff.",
		"Write the full 45-second script for a cold open and the rest of the story.",
		"Write a script for a cold open and a final scene.",
		"Draft narration for the cold-open followed by the reveal.",
		"Write a script for a cold open and an ending on a cliffhanger.",
		"Draft a script for a cold open, ending, and payoff.",
		"Write a script for a cold open, ending on a close-up, and a payoff.",
		"Write a script for a cold open, ending on a wide shot, then a final scene.",
		"Write a script for a cold open, ending on a close-up and a payoff.",
	]) {
		const result = answer({ ...base, mode: "work", text });
		expect(result.outputs?.map((o) => o.name)).toEqual(["Script"]);
		const script = result.outputs?.[0].content;
		expect(script).toContain("· Setup");
		expect(script).toContain("· Discovery");
		expect(script).toContain("· Payoff");
	}
});
test("lengths after the cold open are independent of the full video duration", () => {
	const video = answer({
		...base,
		mode: "work",
		text: "Write a 60-second storyboard about fossils.",
	});
	const requests: [string, number][] = [
		[
			"Write a cold open for a 30-second video. The cold open is 6 seconds long.",
			30,
		],
		["The cold open should last 6 seconds for a 30-second video.", 30],
		["Write a cold-open script, 6 seconds long.", 60],
		["Make the cold open 6 seconds.", 60],
		["Write a cold open for 6 seconds.", 60],
	];
	for (const [text, duration] of requests) {
		const result = answer({ ...base, mode: "work", text, brief: video.brief });
		expect(result.outputs?.[0].content).toContain("00:00 – 00:06 · Cold open");
		expect(result.brief?.duration).toBe(duration);
	}
	const defaultOpening = answer({
		...base,
		mode: "work",
		text: "Write a cold open for 30 seconds of video.",
	});
	expect(defaultOpening.outputs?.[0].content).toContain(
		"00:00 – 00:10 · Cold open",
	);
	expect(defaultOpening.brief?.duration).toBe(30);
});
test("the duration of the footage belongs to the video, even after a timed opening", () => {
	for (const text of [
		"Write a 6-second cold open for 30 seconds of archival footage.",
		"Draft a 6-second cold open for 30 seconds.",
		"Draft a 6-second cold-open script for a 30-second nature documentary.",
	]) {
		const result = answer({ ...base, mode: "work", text });
		expect(result.outputs?.[0].content).toContain("00:00 – 00:06 · Cold open");
		expect(result.brief?.duration).toBe(30);
	}
	const untimed = answer({
		...base,
		mode: "work",
		text: "Write a cold open for 30 seconds of archival footage.",
	});
	expect(untimed.text).toContain("00:00 – 00:10 · Cold open");
	expect(untimed.brief?.duration).toBe(30);
});
test("scene and shot lengths do not set the runtime of a full video", () => {
	for (const text of [
		"Write a script with two 5-second scenes in a 30-second video.",
		"Write a script with two scenes of 5 seconds each for a 30-second Short.",
		"Write a script with a 5-second shot, then a reveal. Make it 30 seconds.",
		"Write a 30-second script with two 5-second scenes.",
		"Using a 5-second video clip, write a 30-second script.",
		"Write a script using a 5-second video clip. Make it 30 seconds.",
		"Using 5 seconds of archival footage, draft a script lasting 30 seconds.",
	]) {
		const result = answer({ ...base, mode: "work", text });
		expect(result.brief?.duration).toBe(30);
		expect(result.outputs?.[0].content).toContain("00:30 · Loop");
	}
});
test("total runtime qualifies the script even beside a cold open", () => {
	for (const text of [
		"Write a script with a cold open, 30 seconds total.",
		"Write a script with a cold open: 30 seconds in total.",
		"Write a script with a cold open, 0.5 minutes overall.",
	]) {
		const result = answer({ ...base, mode: "work", text });
		expect(result.brief?.duration).toBe(30);
		expect(result.outputs?.[0].content).toContain("00:00 – 00:02 · Hook");
		expect(result.outputs?.[0].content).toContain("00:30 · Loop");
	}
});
test("full scripts time the opening separately from the entire sequence", () => {
	for (const text of [
		"Write a script with a 6-second cold open, 30 seconds total.",
		"Write a script, total runtime: 30 seconds, with a 6-second cold open.",
		"Write a full script with a 6-second cold open and two 5-second scenes in a 30-second video.",
		"Write a full script for a 6-second cold open, two scenes and a payoff for a 30-second video.",
		"Write a 30-second script with a 6-second cold open.",
		"Write a full script with a cold open that lasts 6 seconds for a 30-second video.",
	]) {
		const result = answer({ ...base, mode: "work", text });
		expect(result.brief?.duration).toBe(30);
		const script = result.outputs?.[0].content;
		expect(script).toContain("00:00 – 00:06 · Hook");
		expect(script).toContain("00:06 – ");
		expect(script).toContain("00:30 · Loop");
	}
	const script = answer({
		...base,
		mode: "work",
		text: "Write a 60-second script about fireflies.",
	});
	const revised = answer({
		...base,
		mode: "work",
		text: "Write a script and storyboard with a 6-second cold open.",
		brief: script.brief,
	});
	expect(revised.brief?.duration).toBe(60);
	expect(revised.outputs?.[0].content).toContain("00:00 – 00:06 · Hook");
	expect(revised.outputs?.[1].shots?.[0].end).toBe(6);
	expect(revised.outputs?.[1].shots?.[4].end).toBe(60);
});
test("short Work scripts fit their shot times at the selected narration pace", () => {
	for (const { topic, pace } of [
		{ topic: "fossils", pace: 125 },
		{ topic: "the ocean", pace: 90 },
		{ topic: "the first migration of monarch butterflies", pace: 70 },
	]) {
		const result = answer({
			...base,
			mode: "work",
			text: `Write a 15-second horizontal script and storyboard about ${topic}.`,
			sources: [{ ...demo.assets[2], content: `Speak at ${pace} wpm.` }],
		});
		const script =
			result.outputs?.find((o) => o.kind === "Script")?.content ?? "";
		const shots =
			result.outputs?.find((o) => o.kind === "Storyboard")?.shots ?? [];
		expect(shots).toHaveLength(5);
		const beats = script.split("\n\n");
		let words = 0;
		for (const [i, shot] of shots.entries()) {
			const [title, ...body] = beats[i].split("\n");
			expect(title).toContain(interval(shot));
			expect(body.pop()).toStartWith("On screen · ");
			const count = body.join(" ").match(/\S+/g)?.length ?? 0;
			expect(count * 60).toBeLessThanOrEqual((shot.end - shot.start) * pace);
			words += count;
		}
		expect(words).toBeGreaterThan(0);
		expect(script).toContain(
			`${words} words · about ${Math.ceil((words * 60) / pace)} seconds at ${pace} wpm`,
		);
		expect(script).not.toContain("Trim about");
	}
});

test("reuse saved pace and pause instructions in both the script and voice", () => {
	const voice = "Slowly at 90 words per minute. Pause twice after the opening.";
	const result = answer({
		...base,
		mode: "work",
		sources: [{ ...demo.assets[2], content: voice }],
		text: "Write a script and voice direction for a Short about birds",
	});
	const script = result.outputs?.find((output) => output.kind === "Script");
	const cues = result.outputs?.find((output) => output.kind === "Voice");
	expect(script?.content).toContain("90 wpm");
	expect(cues?.content).toContain(voice);
	expect(cues?.content).not.toContain("125 words");
	expect(cues?.content).not.toContain("one beat after the opening");
});
