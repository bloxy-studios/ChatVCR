import { useState, useRef, useLayoutEffect } from "react";
import {
	available,
	segmentAt,
	type Asset,
	type Channel,
} from "../../data/model";
import { Dialog } from "../../ui/Dialog";
import { Icon, Tool } from "../../ui/Icon";
import { clock } from "../chat/production";
import { useResources, type ImportRequest } from "./Creator";
import { assetIcon, Avatar, duration, ModeActions } from "./Collection";
import { resolveImport } from "./resolver";

function ImportDialog({ request }: { request: ImportRequest }) {
	const { setModal, mutate, data, attachReference, setExpanded, temporary } =
		useResources();
	const [value, setValue] = useState(request.url ?? "");
	const [busy, setBusy] = useState(false);
	const [failed, setFailed] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	const isChannel = request.type === "channel";
	const title = isChannel ? "Link channel" : "Add video";
	const label = isChannel
		? "YouTube channel URL or handle"
		: "YouTube video or Short";
	const result = resolveImport(data, request.type, value);
	const resolved = "error" in result ? undefined : result;
	const invalid = !!value && "error" in result;
	const existing = isChannel && resolved?.channel.linked;
	const sample = data.channels.find(
		(c) => c.id === (isChannel ? "channel-4" : "channel-1"),
	);
	const close = () => setModal(undefined);
	async function confirm() {
		if (!resolved || busy) return;
		setBusy(true);
		if (resolved.video) {
			const { asset, startSeconds } = resolved;
			if (temporary && !available(data, asset)) {
				setFailed(true);
				setBusy(false);
				return;
			}
			if (
				!temporary &&
				!data.kept.includes(asset.id) &&
				!(await mutate({ kind: "keep", id: asset.id }))
			) {
				setFailed(true);
				setBusy(false);
				return;
			}
			attachReference(
				{ id: asset.id, version: asset.version, startSeconds },
				request.mode,
				request.brief,
			);
		} else {
			if (temporary) return;
			const { id } = resolved.channel;
			if (
				!existing &&
				!(await mutate({ kind: "link", id, token: crypto.randomUUID() }))
			) {
				setFailed(true);
				setBusy(false);
				return;
			}
			setExpanded(id);
			close();
		}
	}
	return (
		<Dialog title={title} close={close}>
			<form
				className="import"
				onSubmit={(e) => {
					e.preventDefault();
					void confirm();
				}}
			>
				<label htmlFor="source-url">{label}</label>
				<div className="url">
					<Icon name="Link" />
					<input
						ref={input}
						id="source-url"
						aria-invalid={invalid}
						aria-describedby={invalid ? "source-error" : undefined}
						placeholder={
							isChannel ? "youtube.com/@channel" : "Paste a YouTube link"
						}
						maxLength={2048}
						autoComplete="off"
						autoCorrect="off"
						autoCapitalize="none"
						spellCheck={false}
						value={value}
						onChange={(e) => {
							setFailed(false);
							setValue(e.target.value);
						}}
					/>
				</div>
				{resolved ? (
					<div className="bar resolution">
						{resolved.video ? (
							<Icon name="SquarePlay" size={20} />
						) : (
							<Avatar channel={resolved.channel} />
						)}
						<span className="metadata">
							<strong className="truncate">
								{resolved.video?.title ?? resolved.channel.title}
							</strong>
							<small>
								{resolved.video
									? resolved.channel.title +
										"　·　" +
										duration(resolved.video) +
										(resolved.startSeconds !== undefined
											? `　·　from ${clock(resolved.startSeconds)}`
											: "")
									: resolved.channel.handle}
							</small>
						</span>
						{!resolved.video && <Icon name="Check" />}
					</div>
				) : (
					<>
						{invalid && (
							<p id="source-error" role="alert">
								{result.error}
							</p>
						)}
						{data.id === "demo" && sample && (
							<button
								type="button"
								className="sample"
								aria-labelledby="sample-label"
								aria-describedby="sample-title"
								onClick={() => {
									setValue(
										isChannel
											? `youtube.com/${sample.handle}`
											: "youtube.com/shorts/" +
													sample.recentVideos[0].youtubeId,
									);
									input.current?.focus();
								}}
							>
								<span id="sample-label">Try a sample</span>
								<span id="sample-title" className="truncate">
									{isChannel ? sample.handle : sample.recentVideos[0].title}
								</span>
							</button>
						)}
					</>
				)}
				<p>
					{existing
						? "This channel is already in your collection."
						: isChannel
							? "Available transcripts will sync in the background. You can keep working while they import."
							: "Use this video as a reference for your next question or creative brief."}
				</p>
				{failed && (
					<p role="alert">
						Couldn’t attach this source. Check availability and try again.
					</p>
				)}
				<div className="buttons bar">
					<button type="button" onClick={close} disabled={busy}>
						Cancel
					</button>
					<button type="submit" disabled={!resolved || busy}>
						{existing ? "Open channel" : isChannel ? title : "Use video"}
					</button>
				</div>
			</form>
		</Dialog>
	);
}
function UnlinkDialog({ channel }: { channel: Channel }) {
	const { mutate, setModal } = useResources();
	const [busy, setBusy] = useState(false);
	const close = () => setModal(undefined);
	return (
		<Dialog title="Unlink channel" close={close}>
			<div className="unlink">
				<p>
					Unlink {channel.title}? Sync will stop and linked transcripts will
					become unavailable. Your chats, drafts and independent copies will
					stay in Library.
				</p>
				<div className="buttons bar">
					<button type="button" onClick={close}>
						Cancel
					</button>
					<button
						type="button"
						disabled={busy}
						onClick={async () => {
							setBusy(true);
							if (await mutate({ kind: "unlink", id: channel.id })) close();
							else setBusy(false);
						}}
					>
						Unlink
					</button>
				</div>
			</div>
		</Dialog>
	);
}
function Preview({ asset, seconds }: { asset: Asset; seconds?: number }) {
	const { data, original, edit, setModal, temporary, mutate } = useResources();
	const [current, select] = useState(seconds);
	const moment = current === undefined ? undefined : segmentAt(asset, current);
	const body = useRef<HTMLDivElement>(null);
	const ok = available(data, asset);
	const chatId = asset.chatId;
	const transcript = asset.kind === "Transcript";
	const canKeep =
		ok && transcript && !temporary && !data.kept.includes(asset.id);
	useLayoutEffect(() => {
		if (current === undefined) return;
		body.current
			?.querySelector('[aria-current="true"]')
			?.scrollIntoView({ block: "nearest" });
	}, [current]);
	return (
		<Dialog
			title={asset.kind}
			icon={assetIcon(asset.kind)}
			close={() => setModal(undefined)}
		>
			<div className="asset-preview">
				<h2>{asset.title}</h2>
				<div className="bar origin">
					{chatId ? (
						<button
							type="button"
							aria-label="Open original conversation"
							title="Open original conversation"
							onClick={() => original(chatId)}
						>
							<span className="truncate">{asset.source}</span>
						</button>
					) : (
						asset.source
					)}
					{asset.version > 1 && <span>v{asset.version}</span>}
					<div className="spacer" />
					{!transcript && (
						<Tool
							label="Edit in workspace"
							icon="SquarePen"
							onClick={() => edit(asset)}
						/>
					)}
					{canKeep && (
						<Tool
							label="Keep independent copy"
							icon="Plus"
							onClick={() => void mutate({ kind: "keep", id: asset.id })}
						/>
					)}
				</div>
				<div className="preview-content" ref={body}>
					{ok && current !== undefined && !moment && (
						<p role="status">
							Transcript unavailable at {clock(current)}. Choose a saved
							timestamp below.
						</p>
					)}
					{!ok
						? "This transcript is unavailable. Relink the channel to use its ready excerpts."
						: (asset.segments?.map((s) => (
								<button
									key={s.startSeconds}
									type="button"
									aria-current={moment === s}
									onClick={() => select(s.startSeconds)}
								>
									<span className="moment">{clock(s.startSeconds)}</span>
									{s.text}
								</button>
							)) ?? asset.content)}
				</div>
				<ModeActions
					reference={
						ok
							? { id: asset.id, version: asset.version, startSeconds: current }
							: undefined
					}
				/>
			</div>
		</Dialog>
	);
}
export function CreatorDialog() {
	const { modal } = useResources();
	if (!modal) return null;
	if (modal.type === "asset")
		return <Preview asset={modal.asset} seconds={modal.seconds} />;
	if (modal.type === "unlink") return <UnlinkDialog channel={modal.channel} />;
	return <ImportDialog request={modal} />;
}
