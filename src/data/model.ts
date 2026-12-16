export interface Named {
	id: string;
	name: string;
}
export interface Output extends Named {
	type: string;
	preview?: string;
}
export interface Source extends Named {
	entries: string[];
}
export interface Message {
	id: string;
	role: string;
	text?: string;
	time?: string;
	more?: string;
	activity?: string;
	paragraphs?: string[];
	cards?: { name: string; caption: string }[];
	comparison?: { name: string; tools: string[] }[];
	intro?: string;
	table?: { headers: string[]; rows: string[][] };
	citation?: string;
	description?: string;
	list?: string[];
	linkLabel?: string;
}
export interface Chat {
	id: string;
	title: string;
	placement: string;
	position: number;
	updated: number;
	project?: string;
	connection: string;
	tags: string[];
	outputs: Output[];
	sources: Source[];
}
export interface Preferences {
	group: string;
	sort: string;
	hidden: string[];
}
export interface Workspace extends Named {
	tier: string;
	suggestions: string[];
	projects: Named[];
	sections: Named[];
	chats: Chat[];
	preferences: Preferences;
}
export function visibleChats(data: Workspace, placement: string): Chat[] {
	const { sort, hidden } = data.preferences;
	return data.chats
		.filter(
			(chat) =>
				chat.placement === placement &&
				!hidden.includes(chat.connection) &&
				!(chat.project && hidden.includes("Project chats")) &&
				!chat.tags.some((tag) => hidden.includes(tag)),
		)
		.sort((a, b) =>
			sort === "Manual order" ? a.position - b.position : b.updated - a.updated,
		);
}
export function sectionError(input: string, sections: Named[]): string {
	const name = input.trim();
	if (!name) return "Enter a name";
	if (Array.from(name).length > 24) return "Use 24 characters or fewer";
	if (sections.some((s) => s.name.toLowerCase() === name.toLowerCase()))
		return "Section already exists";
	return "";
}
