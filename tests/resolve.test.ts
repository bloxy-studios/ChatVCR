import { test, expect } from "bun:test";
import { demo } from "../src/data/preview";
import {
	parseYouTube,
	resolveImport,
	splitLink,
} from "../src/features/library/resolver";

test("normalize channel handles and recognize only supported channel paths", () => {
	for (const input of [
		"@FrameStudy",
		"https://youtube.com/@framestudy/videos",
		"youtube.com/@framestudy?si=123",
		"https://www.youtube.com/@FrameStudy/",
	]) {
		expect(parseYouTube(input)).toEqual({ type: "channel", id: "@framestudy" });
		expect(resolveImport(demo, "channel", input)).toMatchObject({
			channel: { id: "channel-4" },
		});
	}
	expect(
		parseYouTube("https://youtube.com/channel/UC0123456789012345678901"),
	).toMatchObject({ type: "channel" });
	for (const invalid of [
		"@",
		"@a",
		"@abc/def",
		"https://example.org/@framestudy",
		"https://youtube.com.x/@framestudy",
		"ftp://youtube.com/@test",
		"https://www.youtube.com@other.org/watch?v=VCRdemo0101",
		"youtube.com/playlist?list=id",
		"youtu.be/bad-id",
		"youtube.com/watch?v=a",
		"youtube.com/shorts/VCRdemo0101/more",
		"youtube.com/shorts/../watch?v=VCRdemo0101",
		"youtube.com/%2E%2E/watch?v=VCRdemo0101",
		"youtube.com/shorts%2FVCRdemo0101",
		"https:////youtube.com/shorts/VCRdemo0101",
		"youtu.be/VCRdemo0101?t=",
		"youtu.be/VCRdemo0101?t=4x",
		"youtube.com/watch?v=VCRdemo0101&v=VCRdemo0102",
	]) {
		expect(parseYouTube(invalid)).toBeUndefined();
	}
});
test("deduplicate videos, retain start and isolate the brief", () => {
	for (const input of [
		"https://m.youtube.com/watch?v=VCRdemo0101&t=63s&si=secret",
		"https://youtube.com/shorts/VCRdemo0101?start=63",
		"youtu.be/VCRdemo0101#t=1m3s",
	]) {
		expect(parseYouTube(input)).toEqual({
			type: "video",
			id: "VCRdemo0101",
			startSeconds: 63,
		});
	}
	const pasted =
		"Compare this https://youtu.be/VCRdemo0101?t=3s&si=tracking with my script";
	expect(splitLink(pasted)).toEqual({
		brief: "Compare this with my script",
		url: "https://youtu.be/VCRdemo0101?t=3s&si=tracking",
	});
	for (const url of [
		"youtube.com/watch?v=VCRdemo0101",
		"youtube.com/shorts/VCRdemo0101",
		"youtu.be/VCRdemo0101",
	]) {
		expect(resolveImport(demo, "video", url)).toMatchObject({
			asset: { id: "asset-5" },
		});
	}
});
test("show specific errors without requesting unrecognized sources", () => {
	expect(resolveImport(demo, "channel", "youtu.be/VCRdemo0101")).toMatchObject({
		error: expect.stringContaining("video"),
	});
	expect(resolveImport(demo, "video", "@tidenotes")).toMatchObject({
		error: expect.stringContaining("channel"),
	});
	expect(resolveImport(demo, "video", "youtu.be/VCRdemo0103")).toMatchObject({
		error: expect.stringContaining("unavailable"),
	});
	expect(
		resolveImport(
			{ ...demo, id: "local", channels: [] },
			"video",
			"youtu.be/abcdefghijk",
		),
	).toMatchObject({ error: expect.stringContaining("configured") });
});
