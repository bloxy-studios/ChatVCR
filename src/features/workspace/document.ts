import type {
	Asset,
	AssetKind,
	Chat,
	Output,
	Shot,
	Workspace,
} from "../../data/model";
import { editableStoryboard } from "../../data/storyboard";

export interface DocumentDraft {
	messageId?: string;
	key: string;
	title: string;
	kind: AssetKind;
	content: string;
	chatId?: string;
	outputId?: string;
	parentId?: string;
	shots?: Shot[];
	preview?: boolean;
	temporary?: boolean;
}
export function fromAsset(asset: Asset): DocumentDraft {
	return {
		key: asset.id,
		title: asset.title,
		kind: asset.kind,
		chatId: asset.chatId,
		parentId: asset.id,
		content: editableStoryboard(asset.content, asset.shots),
		shots: asset.shots,
	};
}
export function fromOutput(
	data: Workspace,
	chat: Chat,
	output: Output,
): DocumentDraft {
	const asset = data.assets.find((a) => a.id === output.assetId);
	const content = output.content ?? asset?.content;
	const shots = output.shots ?? asset?.shots;
	return {
		key: `${chat.id}/${output.id}`,
		title: output.name,
		kind: output.kind ?? asset?.kind ?? "Script",
		chatId: chat.id,
		outputId: output.id,
		content: content
			? editableStoryboard(content, shots)
			: "This preview has no local file content.",
		shots,
		preview: output.demoPreviewOnly || !content,
		temporary: chat.id === "temporary" || !content,
	};
}
