import { useLayoutEffect, useRef } from "react";
import { Icon, Tool } from "../../ui/Icon";
import mail from "../../assets/service-gmail.svg";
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
export interface ComposerProps {
	draft: string;
	edit: (draft: string) => void;
	send: () => void;
	work: boolean;
	demo: boolean;
	thread?: boolean;
	project?: string;
	projects?: (anchor: HTMLElement) => void;
	pending?: boolean;
	cancel?: () => void;
}
export function Composer({
	draft,
	edit,
	send,
	work,
	demo,
	thread,
	pending,
	cancel,
	project,
	projects,
}: ComposerProps) {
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
			<div className="composer">
				<textarea
					aria-label="Message"
					ref={ref}
					rows={1}
					value={draft}
					maxLength={32000}
					placeholder={`${work ? "Work with" : "Message"} ChatVCR`}
					onChange={(e) => edit(e.target.value)}
					onKeyDown={(e) => {
						if (
							e.key === "Enter" &&
							!e.shiftKey &&
							!e.nativeEvent.isComposing &&
							e.keyCode !== 229
						) {
							e.preventDefault();
							if (!pending && !e.repeat && draft.trim()) send();
						}
					}}
				/>
				<div className="bar">
					<Tool icon="Plus" label="Attach" />
					<div className="spacer" />
					<button
						type="button"
						disabled
						title="Model selection is not available in this preview"
						className="model"
					>
						{demo ? "GPT-6.3 Astra" : "ChatVCR"}{" "}
						<span>
							{demo ? (thread ? "Extra High" : "Light") : "Local demo"}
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
							onClick={send}
						/>
					) : (
						<Tool className="voice" icon="AudioLines" label="Voice" />
					)}
				</div>
			</div>
			{!thread && work && (
				<div className="tray bar">
					{(["Folder", "Copy", "PlugCircle"] as const).map((icon, i) => {
						const title = [project ?? "Choose project", "Files", "Plugins"][i];
						return (
							<button
								key={icon}
								type="button"
								disabled={i !== 0}
								onClick={(e) => projects?.(e.currentTarget)}
								title={
									i === 0 ? title : `${title} · Not available in this preview`
								}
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
function Suggestion({ text }: { text: string }) {
	return (
		<>
			{text
				.split(/(SLU|Form 1–4 marksheets|Clera|No Excuses Fund|Folve)/)
				.map((part, i) =>
					i % 2 ? (
						<span className="mention" key={part}>
							<u>{part}</u>
							<Icon name="ArrowUpRight" size={10} />
						</span>
					) : (
						part
					),
				)}
		</>
	);
}
export function Home({
	suggestions,
	...props
}: ComposerProps & { suggestions: string[] }) {
	return (
		<>
			<section className="home">
				<div className="welcome">
					<h1>{props.work ? "What should we work on?" : "How can I help?"}</h1>
					<Composer {...props} />
					{props.work && suggestions.length > 0 && (
						<div className="suggestions">
							{suggestions.map((text) => (
								<button
									type="button"
									key={text}
									aria-label={text}
									onClick={() => {
										props.edit(text);
										document.querySelector("textarea")?.focus();
									}}
								>
									<img src={mail} width="16" height="16" alt="" />
									<span className="truncate">
										<Suggestion text={text} />
									</span>
								</button>
							))}
						</div>
					)}
				</div>
			</section>
			{props.demo && (
				<footer>
					ChatVCR can make mistakes. Workspace data isn’t used to train models.
				</footer>
			)}
		</>
	);
}
