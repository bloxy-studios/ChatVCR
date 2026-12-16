import { invoke, isTauri } from "@tauri-apps/api/core";
import {
	hydrateMessage,
	type ReplyRecord,
	type ReplyState,
} from "./reply/resources";
import type {
	Workspace,
	Preferences,
	Message,
	AssetKind,
	Mode,
	Reference,
	Citation,
	Output,
	Brief,
	Shot,
} from "./model";

export interface Send {
	reply?: ReplyRecord;
	editOf?: string;
	kind: "send";
	id: string;
	messageId: string;
	role: "user" | "assistant";
	text: string;
	project?: string;
	mode?: Mode;
	channelId?: string;
	references?: Reference[];
	citations?: readonly Citation[];
	outputs?: Output[];
	brief?: Brief;
}
export interface SaveAsset {
	messageId?: string;
	kind: "saveAsset";
	id: string;
	title: string;
	content: string;
	assetKind: AssetKind;
	shots?: Shot[];
	chatId?: string;
	outputId?: string;
	parentId?: string;
}
export type ChannelChange =
	| { kind: "link" | "sync"; id: string; token: string; retry?: boolean }
	| { kind: "advance"; id: string; token: string; cursor: number }
	| { kind: "unlink"; id: string };

export interface SetReplyState {
	kind: "setReplyState";
	id: string;
	messageId: string;
	revision: number;
	state: ReplyState;
}
export type Change =
	| { kind: "move"; id: string; to: string }
	| { kind: "section"; id: string; name: string }
	| { kind: "swap"; id: string; other: string }
	| { kind: "preferences"; value: Preferences }
	| Send
	| SetReplyState
	| SaveAsset
	| ChannelChange
	| { kind: "keep"; id: string };

export interface Repository {
	load: () => Promise<Workspace>;
	thread: (workspace: string, id: string) => Promise<Message[]>;
	change: (workspace: string, action: Change) => Promise<Workspace>;
}
const native: Repository = {
	load: () => invoke("load_workspace"),
	thread: async (workspace, id) =>
		(await invoke<Message[]>("fetch_thread", { workspace, id })).map(
			hydrateMessage,
		),
	change: (workspace, action) =>
		invoke("change_workspace", { workspace, action }),
};
// Only the Vite development preview may use the browser adapter.
export async function connect(): Promise<Repository> {
	if (import.meta.env.DEV && !isTauri())
		return (await import("./preview")).preview;
	return native;
}
