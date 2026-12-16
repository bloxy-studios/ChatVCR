import type { Chat, Named, Preferences } from "../../data/model";
import type { Item } from "../../ui/Float";
import type { IconName } from "../../ui/icons";
type Option = [string, IconName, boolean?];
const filters: Option[] = [
	["ChatVCR", "Clapperboard"],
	["Codex", "BotSquare"],
	["Pages", "FileText", true],
	["Slides", "GalleryVerticalEnd"],
	["Sheets", "Table"],
	["Other files", "Paperclip"],
	["Project chats", "Folder", true],
	["Chats from your dot", "BotCloud"],
	["Scheduled runs", "CalendarCheck"],
];
export function preferences(
	p: Preferences,
	save: (p: Preferences) => void,
	create: () => void,
): Item[] {
	const options = (field: keyof Preferences, entries: Option[]): Item[] =>
		entries.map(([label, icon, divider]) => {
			const checked =
				field === "hidden" ? !p.hidden.includes(label) : p[field] === label;
			return {
				label,
				icon,
				divider,
				checked,
				select: () =>
					save({
						...p,
						[field]:
							field === "hidden"
								? checked
									? [...p.hidden, label]
									: p.hidden.filter((v) => v !== label)
								: label,
					}),
			};
		});
	return [
		{
			label: "Organize sidebar",
			icon: "PanelLeft",
			items: options("group", [
				["By project", "Folder"],
				["By connection", "Monitor"],
				["In one list", "List"],
			]),
		},
		{
			label: "Sort by",
			icon: "ArrowDownUp",
			items: options("sort", [
				["Last updated", "Calendar"],
				["Manual order", "GripVertical"],
			]),
		},
		{ label: "Filter by", icon: "Filter", items: options("hidden", filters) },
		{
			label: "Show sections",
			icon: "Eye",
			items: options("hidden", [
				["Pinned", "Pin"],
				["Projects", "Folder"],
			]),
		},
		{ label: "New section", icon: "Plus", divider: true, select: create },
	];
}
export function actions(
	chat: Chat,
	sections: Named[],
	move: (to: string) => void,
	create: () => void,
): Item[] {
	const pinned = chat.placement === "pinned";
	return [
		{
			label: pinned ? "Unpin chat" : "Pin chat",
			icon: pinned ? "PinOff" : "Pin",
			select: () => move(pinned ? "recents" : "pinned"),
		},
		{
			label: "Move to section",
			icon: "FolderArrowRight",
			items: [
				{ label: "Recents", icon: "History", select: () => move("recents") },
				...sections.map(
					({ id, name }): Item => ({
						id,
						label: name,
						icon: "Layers2",
						select: () => move(id),
					}),
				),
				{ label: "New section", icon: "Plus", divider: true, select: create },
			],
		},
		{
			label: "Archive chat",
			icon: "Archive",
			divider: true,
			select: () => move("archived"),
		},
	];
}
export const account: Item[] = [
	{ label: "Show Pet", icon: "BotDroplet", hint: "⌥Space" },
	{ label: "Add teammates", icon: "UsersPlus" },
	{ label: "Workspace settings", icon: "Building" },
	{ label: "Personalization", icon: "Compass" },
	{ label: "Profile", icon: "CircleUser" },
	{ label: "Settings", icon: "Settings", hint: "⌘," },
	{ label: "Help", icon: "Lifebuoy", divider: true, hint: "›" },
	{ label: "Log out", icon: "LogOut" },
];
