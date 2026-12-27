import { invoke, isTauri } from "@tauri-apps/api/core";
import { externalURL } from "./markdown";

export async function copyText(text: string): Promise<void> {
	if (isTauri()) return invoke("copy_text", { text });
	await navigator.clipboard.writeText(text);
}

export async function downloadText(
	name: string,
	content: string,
): Promise<boolean> {
	if (isTauri()) return invoke("download_text", { name, content });
	// Only the development preview uses the browser download manager.
	const url = URL.createObjectURL(
		new Blob([content], { type: "application/octet-stream" }),
	);
	const anchor = document.createElement("a");
	anchor.href = url;
	anchor.download = name;
	try {
		anchor.click();
		return true;
	} finally {
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}
}

export async function openWebLink(url: string): Promise<void> {
	if (!externalURL(url)) throw Error("Invalid link");
	if (isTauri()) return invoke("open_web_link", { url });
	window.open(url, "_blank", "noopener,noreferrer");
}
