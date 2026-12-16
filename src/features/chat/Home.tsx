import { useLayoutEffect, useRef } from "react";
import { Icon, Tool } from "../../ui/Icon";
import { focusDraft, useResources } from "../library/Creator";
import { References } from "../library/References";
import { splitLink } from "../library/resolver";
import type { useChat } from "./useChat";
import "./home.css";

export function Modes({ work, toggle }: { work: boolean; toggle: () => void }) {
	return (
		<div className="modes">
			{["Chat", "Work"].map((label) => (
				<button
					type="button"
					key={label}
					aria-pressed={work === (label === "Work")}
					onClick={() => {
						if (work !== (label === "Work")) toggle();
					}}
				>
					{label}
				</button>
			))}
		</div>
	);
}
type ComposerProps = ReturnType<typeof useChat>["composer"] & {
	thread?: boolean;
	projects?: (anchor: HTMLElement) => void;
};
export function Composer({
	draft,
	edit,
	send,
	work,
	thread,
	pending,
	cancel,
	project,
	projects,
	toggle,
	references,
	remove,
}: ComposerProps) {
	const { setModal, browse, notify } = useResources();
	function submit() {
		const link = splitLink(draft);
		if (link) setModal({ type: "video", ...link });
		else void send();
	}
	const ref = useRef<HTMLTextAreaElement>(null);
	useLayoutEffect(() => {
		const input = ref.current;
		if (!input) return;
		const resize = () => {
			input.style.height = "auto";
			input.style.height = draft ? `${input.scrollHeight}px` : "36px";
		};
		resize();
		let width = input.clientWidth;
		const observer = new ResizeObserver(() => {
			if (input.clientWidth === width) return;
			width = input.clientWidth;
			resize();
		});
		if (input.parentElement) observer.observe(input.parentElement);
		return () => observer.disconnect();
	}, [draft]);
	return (
		<div className="compose-wrap">
			{thread && <References items={references} remove={remove} />}
			<div className="composer">
				<textarea
					aria-label="Message"
					ref={ref}
					rows={1}
					value={draft}
					maxLength={32000}
					placeholder={
						thread
							? "Ask a follow-up or revise this draft"
							: work
								? "Describe a video or paste a YouTube link"
								: "Ask about a channel or paste a YouTube link"
					}
					onPaste={(e) => {
						const input = e.currentTarget;
						const pasted = e.clipboardData.getData("text/plain");
						const link = splitLink(pasted);
						if (!link) return;
						e.preventDefault();
						const brief = [
							draft.slice(0, input.selectionStart),
							link.brief,
							draft.slice(input.selectionEnd),
						]
							.filter(Boolean)
							.join(" ")
							.trim();
						edit(brief);
						setModal({ type: "video", url: link.url, brief });
					}}
					onChange={(e) => edit(e.target.value)}
					onKeyDown={(e) => {
						if (
							e.key === "Enter" &&
							!e.shiftKey &&
							!e.nativeEvent.isComposing &&
							e.keyCode !== 229
						) {
							e.preventDefault();
							if (!pending && !e.repeat && draft.trim()) submit();
						}
					}}
				/>
				<div className="bar">
					<Tool
						icon="Plus"
						label="Attach"
						onClick={() => setModal({ type: "video" })}
					/>
					<div className="spacer" />
					<button
						type="button"
						onClick={() => {
							toggle();
							focusDraft();
						}}
						title="Switch between Chat and Work"
						className="model"
					>
						ChatVCR{" "}
						<span>
							{thread ? (work ? "Work" : "Chat") : work ? "Create" : "Analyze"}
						</span>
					</button>
					<Tool icon="Mic" label="Microphone" />
					{pending ? (
						<button type="button" className="stop" onClick={cancel}>
							Stop
						</button>
					) : draft.trim() ? (
						<Tool
							className="voice send"
							icon="ArrowDown"
							label="Send"
							onClick={submit}
						/>
					) : (
						<Tool className="voice" icon="AudioLines" label="Voice" />
					)}
				</div>
			</div>
			{!thread && (
				<div className="tray bar">
					{(["Folder", "SquarePlay", "PlugCircle"] as const).map((icon, i) => {
						const title = [project ?? "Choose project", "Channels", "Plugins"][
							i
						];
						return (
							<button
								key={icon}
								type="button"
								onClick={(e) => {
									if (i === 0) projects?.(e.currentTarget);
									else if (i === 1) browse("Channels");
									else notify({ text: "Not available in this preview" });
								}}
								title={title}
								aria-label={title}
							>
								<Icon name={icon} />
								<span>{title}</span>
							</button>
						);
					})}
				</div>
			)}
		</div>
	);
}
const workSuggestions = [
	["FileText", "Turn a video idea into a 45-second script"],
	["CircleUser", "Design a character and give them a voice"],
	["Clapperboard", "Write image and video prompts for each shot"],
] as const;
const chatSuggestions = [
	["SquarePlay", "What makes the first three seconds work?"],
	["Layers2", "Compare the hooks in my saved videos"],
	["Search", "Find a new angle for my next Short"],
] as const;
export function Home(props: ComposerProps) {
	const suggestions = props.work ? workSuggestions : chatSuggestions;
	return (
		<>
			<section className="home">
				<div className="welcome">
					<References items={props.references} remove={props.remove} />
					<h1>
						{props.work
							? "What are we creating today?"
							: "What would you like to explore?"}
					</h1>
					<Composer {...props} />
					<div className="suggestions">
						{suggestions.map(([icon, text]) => (
							<button
								type="button"
								key={text}
								aria-label={text}
								onClick={() => {
									props.edit(text);
									focusDraft();
								}}
							>
								<Icon name={icon} />
								<span className="truncate">{text}</span>
							</button>
						))}
					</div>
				</div>
			</section>
			<footer>Review facts and source material before publishing.</footer>
		</>
	);
}
