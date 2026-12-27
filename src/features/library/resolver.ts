import type { Asset, Channel, Video, Workspace } from "../../data/model";

type SourceType = "channel" | "video";
interface Address {
	type: SourceType;
	id: string;
	startSeconds?: number;
}
const handle = /^@[\p{L}\p{N}][\p{L}\p{N}_.-]{1,28}[\p{L}\p{N}]$/u;
const hosts = [
	"youtube.com",
	"www.youtube.com",
	"m.youtube.com",
	"music.youtube.com",
	"youtu.be",
];
const urlPattern =
	/(?:https?:\/\/)?(?:[\w.-]+\.)?(?:youtube\.com|youtu\.be)\/[^\s<>"']+/i;

export function splitLink(text: string) {
	const found = urlPattern.exec(text);
	if (!found || (found.index && !/\s|\(/.test(text[found.index - 1]))) return;
	const url = found[0].replace(/[.,;!?)]+$/, "");
	const before = text.slice(0, found.index).trimEnd();
	const after = text.slice(found.index + url.length).trimStart();
	return { url, brief: [before, after].filter(Boolean).join(" ") };
}
function seconds(value: string) {
	if (!value) return;
	if (/^\d+$/.test(value)) return Number(value);
	const time = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
	if (time)
		return (
			Number(time[1] ?? 0) * 3600 +
			Number(time[2] ?? 0) * 60 +
			Number(time[3] ?? 0)
		);
}
// Parse only. Raw URLs are never opened or forwarded to the native layer.
export function parseYouTube(raw: string): Address | undefined {
	const input = raw.trim().normalize("NFC");
	if (handle.test(input)) return { type: "channel", id: input.toLowerCase() };
	if (input.length > 2048 || /[\s\\]/.test(input)) return;
	// URL normalizes dot segments, extra scheme slashes and default ports.
	// Check the original path and authority before that information is lost.
	const path = input.split(/[?#]/, 1)[0].replace(/^https?:\/\//i, "");
	if (
		!hosts.includes(path.split("/", 1)[0].toLowerCase()) ||
		/\/(?:\.|%2e){1,2}(?:\/|$)|%2f/i.test(path)
	)
		return;
	try {
		const url = new URL(
			/^https?:\/\//i.test(input) ? input : `https://${input}`,
		);
		if (
			!["https:", "http:"].includes(url.protocol) ||
			url.username ||
			url.password ||
			url.port ||
			!hosts.includes(url.hostname)
		)
			return;
		const parts = decodeURIComponent(url.pathname)
			.replace(/^\/|\/$/g, "")
			.split("/");
		const [path, next] = parts;
		const short = url.hostname === "youtu.be";
		if (!short) {
			if (
				handle.test(path) &&
				(parts.length === 1 ||
					(parts.length === 2 &&
						["videos", "shorts", "featured", "about", "streams"].includes(
							next,
						)))
			)
				return { type: "channel", id: path.toLowerCase() };
			if (
				parts.length === 2 &&
				path === "channel" &&
				/^UC[\w-]{22}$/.test(next)
			)
				return { type: "channel", id: next };
			if (
				parts.length === 2 &&
				["user", "c"].includes(path) &&
				/^[\w.-]{1,100}$/.test(next)
			)
				return { type: "channel", id: `${path}/${next.toLowerCase()}` };
		}
		let id: string | null | undefined;
		if (short && parts.length === 1) id = path;
		else if (
			!short &&
			path === "watch" &&
			parts.length === 1 &&
			url.searchParams.getAll("v").length === 1
		)
			id = url.searchParams.get("v");
		else if (!short && path === "shorts" && parts.length === 2) id = next;
		if (!id || !/^[\w-]{11}$/.test(id)) return;
		const value =
			url.searchParams.get("t") ??
			url.searchParams.get("start") ??
			new URLSearchParams(url.hash.slice(1)).get("t");
		if (value === null) return { type: "video", id };
		const startSeconds = seconds(value);
		if (
			startSeconds === undefined ||
			!Number.isSafeInteger(startSeconds) ||
			startSeconds > 86400
		)
			return;
		return { type: "video", id, startSeconds };
	} catch {
		return;
	}
}

type Resolution =
	| { error: string }
	| { channel: Channel; video?: undefined }
	| { channel: Channel; video: Video; asset: Asset; startSeconds?: number };
export function resolveImport(
	data: Workspace,
	type: SourceType,
	raw: string,
): Resolution {
	const parsed = parseYouTube(raw);
	if (!parsed)
		return {
			error:
				type === "channel"
					? "Enter a YouTube channel URL or @handle."
					: "Enter a YouTube watch, Shorts or youtu.be link.",
		};
	if (parsed.type !== type)
		return {
			error:
				type === "channel"
					? "That’s a video. Use Add video in Library."
					: "That’s a channel. Use Link channel instead.",
		};
	for (const channel of data.channels) {
		if (type === "channel" && channel.handle.toLowerCase() === parsed.id)
			return { channel };
		if (type === "video") {
			const video = channel.recentVideos.find((v) => v.youtubeId === parsed.id);
			if (!video) continue;
			const asset = data.assets.find(
				(a) => a.videoId === video.id && a.segments?.length,
			);
			if (!asset || video.status !== "ready")
				return {
					error: "Transcript unavailable. Choose another video with captions.",
				};
			if ((parsed.startSeconds ?? 0) >= video.durationSeconds)
				return {
					error:
						"Start time exceeds the video length. Choose an earlier moment.",
				};
			return { channel, video, asset, startSeconds: parsed.startSeconds };
		}
	}
	return {
		error:
			data.id === "demo"
				? "This source is unavailable in the offline demo. Try a sample."
				: "YouTube import isn’t configured. Connect an authorized service or use a saved source.",
	};
}
