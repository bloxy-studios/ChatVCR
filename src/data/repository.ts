import { invoke, isTauri } from "@tauri-apps/api/core";
import type { Workspace, Preferences, Message } from "./model";

export type Change =
	| { kind: "move"; id: string; to: string }
	| { kind: "section"; id: string; name: string }
	| { kind: "swap"; id: string; other: string }
	| { kind: "preferences"; value: Preferences }
	| {
			kind: "send";
			id: string;
			messageId: string;
			role: "user" | "assistant";
			text: string;
			project?: string;
	  };

export interface Repository {
	load: () => Promise<Workspace>;
	thread: (workspace: string, id: string) => Promise<Message[]>;
	change: (workspace: string, action: Change) => Promise<Workspace>;
}
const native: Repository = {
	load: () => invoke("load_workspace"),
	thread: (workspace, id) => invoke("fetch_thread", { workspace, id }),
	change: (workspace, action) =>
		invoke("change_workspace", { workspace, action }),
};
// Only the Vite development preview may use the browser adapter.
export async function connect(): Promise<Repository> {
	if (import.meta.env.DEV && !isTauri())
		return (await import("./preview")).preview;
	return native;
}
