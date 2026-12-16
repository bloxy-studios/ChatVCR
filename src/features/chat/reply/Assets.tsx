import { useState, useMemo } from "react";
import { z } from "zod";
import { Icon, Tool } from "../../../ui/Icon";
import { byteSize, type Part } from "../../../data/reply/contract";
import {
	referencedAsset,
	resolveFile,
	timestamp,
	type Snapshot,
} from "../../../data/reply/resources";
import { Copy, More, type Dispatch } from "./controls";
import type { Item } from "../../../ui/Float";

interface Props {
	snapshot: Snapshot;
	dispatch: Dispatch;
	block: Part<"file">;
	plan?: Part<"shotPlan">;
}

const fileLabels = {
	"text/markdown": "Markdown",
	"text/plain": "Text",
	"text/csv": "CSV",
	"application/json": "JSON",
};
export function FileCard({ snapshot, dispatch, block, plan }: Props) {
	const file = resolveFile(snapshot, block.assetId);
	const pending = snapshot.record.status === "streaming";
	if (!file)
		return (
			<p className="detail">
				{pending ? "Preparing file…" : "File unavailable"}
			</p>
		);
	const target = { blockId: block.id };
	const items: Item[] = [
		{
			label: "Copy file contents",
			icon: "Copy",
			select: () => dispatch({ name: "copy", ...target }),
		},
		{
			label: "Download file",
			icon: "ArrowDown",
			select: () => dispatch({ name: "download", ...target }),
		},
	];
	if (snapshot.threadId !== "temporary" && !pending)
		items.push({
			label: "Save file to Library",
			icon: "Layers2",
			select: () => dispatch({ name: "save", ...target }),
		});
	const size = byteSize(file.content);
	const shots = plan?.shots;
	const info = [
		fileLabels[file.mime],
		shots && shots.length + (shots.length === 1 ? " shot" : " shots"),
		shots &&
			(shots[shots.length - 1].endMs - shots[0].startMs) / 1000 + " seconds",
		size < 1024 ? size + "\u00a0B" : (size / 1024).toFixed(1) + "\u00a0KB",
	]
		.filter(Boolean)
		.join("   ·   ");
	return (
		<div className="bar reply-card reply-file">
			<button
				type="button"
				className="file-preview"
				title={file.name}
				onClick={() => dispatch({ name: "preview", ...target })}
			>
				<span className="file-symbol">
					<Icon name="FileText" size={19} />
				</span>
				<span className="file-label">
					<strong className="truncate">{file.name}</strong>
					<small>{info}</small>
				</span>
			</button>
			<More label="File options" className="reply-overflow" items={items} />
			<Copy label="Copy file contents" target={target} dispatch={dispatch} />
			<Tool
				icon="ArrowDown"
				label="Download file"
				onClick={() => dispatch({ name: "download", ...target })}
			/>
			{snapshot.threadId !== "temporary" && (
				<Tool
					icon="Layers2"
					label="Save file to Library"
					disabled={pending}
					onClick={() => dispatch({ name: "save", ...target })}
				/>
			)}
		</div>
	);
}

const dimension = z.int().positive().max(8192);
const mediaSchema = z.object({
	mime: z.enum([
		"image/png",
		"image/jpeg",
		"image/webp",
		"audio/wav",
		"audio/mpeg",
		"video/mp4",
		"video/webm",
	]),
	base64: z
		.string()
		.min(4)
		.max(8 * 1024 * 1024)
		.pipe(z.base64()),
	width: dimension.optional(),
	height: dimension.optional(),
	durationMs: z.int().positive().max(86_400_000).optional(),
	captions: z.string().max(256000).optional(),
});
export function Media({
	snapshot,
	block,
}: {
	snapshot: Snapshot;
	block: Part<"media">;
}) {
	const data = referencedAsset(snapshot, block.assetId)?.media;
	const parsed = useMemo(() => mediaSchema.safeParse(data), [data]);
	const [failed, setFailed] = useState(false);
	const media = parsed.data;
	if (!media || failed)
		return <p className="detail">{block.alt} · Media unavailable</p>;
	const src = "data:" + media.mime + ";base64," + media.base64;
	const attributes = { src, onError: () => setFailed(true) };
	const track = media.captions && (
		<track
			default
			kind="captions"
			src={"data:text/vtt;charset=utf-8," + encodeURIComponent(media.captions)}
		/>
	);
	const dimensions = { width: media.width, height: media.height };
	return (
		<figure className="reply-media">
			{media.mime.startsWith("image/") ? (
				<img {...attributes} {...dimensions} loading="lazy" alt={block.alt} />
			) : media.mime.startsWith("audio/") ? (
				<audio
					{...attributes}
					aria-label={block.alt}
					controls
					preload="metadata"
				>
					{track}
				</audio>
			) : (
				<video
					{...attributes}
					{...dimensions}
					aria-label={block.alt}
					controls
					playsInline
					preload="metadata"
				>
					{track}
				</video>
			)}
			{(block.caption || media.durationMs) && (
				<figcaption>
					{[block.caption, media.durationMs && timestamp(media.durationMs)]
						.filter(Boolean)
						.join(" · ")}
				</figcaption>
			)}
		</figure>
	);
}
