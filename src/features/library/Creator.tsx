import {
	createContext,
	useContext,
	useCallback,
	useEffect,
	useRef,
	useState,
} from "react";
import type {
	Mode,
	Reference,
	View,
	Asset,
	Channel,
	Output,
} from "../../data/model";
import type { Store, useChat } from "../chat/useChat";
import { useSpeech } from "../chat/reply/useSpeech";
import {
	fromAsset,
	fromOutput,
	type DocumentDraft,
} from "../workspace/document";

export type ImportRequest = {
	type: "channel" | "video";
	url?: string;
	brief?: string;
	mode?: Mode;
};
export type Modal =
	| ImportRequest
	| { type: "asset"; asset: Asset; seconds?: number }
	| { type: "unlink"; channel: Channel };
type OpenDocument = (doc: DocumentDraft) => void;
export function focusDraft() {
	requestAnimationFrame(() =>
		document.querySelector<HTMLTextAreaElement>(".composer textarea")?.focus(),
	);
}
export function useCreator(
	store: Store,
	conversation: ReturnType<typeof useChat>,
	open: OpenDocument,
	showDraft: () => void,
	followPreview: (key: string, doc: DocumentDraft) => void,
) {
	const { data, notify, go, mutate, temporary } = store;
	const { composer, attach, chat } = conversation;
	const [view, setView] = useState<View>();
	const speech = useSpeech(conversation.id, view);
	const [expanded, setExpanded] = useState<string>();
	const [modal, setModal] = useState<Modal>();
	const origin = useRef<HTMLElement | null>(null);
	function browse(next: View, id?: string) {
		if (!view && document.activeElement instanceof HTMLElement)
			origin.current = document.activeElement;
		setExpanded(id);
		setView(next);
	}
	const close = useCallback(() => {
		const trigger = origin.current;
		setView(undefined);
		requestAnimationFrame(() => {
			// The user may have already focused the composer after closing the view.
			if (document.activeElement === document.body)
				trigger?.focus({ preventScroll: true });
		});
	}, []);
	function attachReference(reference: Reference, mode?: Mode, brief?: string) {
		attach(reference, mode, brief);
		setView(undefined);
		setModal(undefined);
		showDraft();
		focusDraft();
	}
	function preview(id: string, seconds?: number) {
		const asset = data.assets.find((a) => a.id === id);
		const channel = data.channels.find((c) => c.id === id);
		if (asset) setModal({ type: "asset", asset, seconds });
		else if (channel?.linked) browse("Channels", channel.id);
		else notify({ text: "Source unavailable" });
	}
	function openOutput(output: Output, owner = chat) {
		if (owner) open(fromOutput(data, owner, output));
	}
	function edit(asset: Asset) {
		setModal(undefined);
		setView(undefined);
		open(fromAsset(asset));
	}
	function original(id: string) {
		setModal(undefined);
		setView(undefined);
		go(id);
		showDraft();
	}
	async function save(doc: DocumentDraft) {
		if (temporary || doc.temporary || doc.kind === "Transcript") return;
		const id = crypto.randomUUID();
		if (
			await mutate({
				kind: "saveAsset",
				id,
				title: doc.title,
				content: doc.content,
				shots: doc.shots,
				assetKind: doc.kind,
				chatId: doc.chatId,
				outputId: doc.outputId,
				messageId: doc.parentId ? undefined : doc.messageId,
				parentId: doc.parentId,
			})
		) {
			notify({ text: "Saved to Library" });
			return id;
		}
	}
	return {
		data,
		view,
		browse,
		close,
		expanded,
		setExpanded,
		modal,
		setModal,
		attachReference,
		preview,
		edit,
		original,
		openOutput,
		openDocument: open,
		followPreview,
		speech,
		replies: conversation.replies,
		save,
		mutate,
		temporary,
		notify,
		composer,
		chat,
	};
}
export const CreatorContext = createContext<ReturnType<
	typeof useCreator
> | null>(null);
export function useResources() {
	const value = useContext(CreatorContext);
	if (!value) throw Error("Creator context missing");
	return value;
}

// Jobs outlive the Channels view. Only the native, persisted job cursor can
// advance, so late completions cannot attach to a new subscription.
function ImportProgress({ channel }: { channel: Channel }) {
	const { mutate, notify } = useResources();
	const latest = useRef({ mutate, notify });
	latest.current = { mutate, notify };
	const job = channel.job;
	const plan =
		job?.retry && channel.retryPlan?.length ? channel.retryPlan : channel.plan;
	const delay = job && plan[job.cursor]?.delayMs;
	const { token, cursor } = job ?? {};
	const id = channel.id;
	useEffect(() => {
		if (!token || cursor === undefined || delay === undefined) return;
		let cancelled = false;
		const step = async () => {
			if (
				!(await latest.current.mutate({
					kind: "advance",
					id,
					token,
					cursor,
				})) &&
				!cancelled
			) {
				latest.current.notify({
					text: "Couldn’t resume import.",
					action: "Retry",
					run: () => void step(),
				});
			}
		};
		const timer = setTimeout(step, delay);
		return () => {
			cancelled = true;
			clearTimeout(timer);
		};
	}, [id, token, cursor, delay]);
	return null;
}
export function ImportQueue() {
	const { data } = useResources();
	return (
		<>
			{data.channels
				.filter((c) => c.linked && c.job)
				.map((c) => (
					<ImportProgress key={c.id} channel={c} />
				))}
		</>
	);
}
