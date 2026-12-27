import { useState } from "react";
import { available, type Reference } from "../../data/model";
import { Tool, Icon } from "../../ui/Icon";
import { clock } from "../chat/production";
import { useResources } from "./Creator";

export function References({
	items,
	remove,
}: {
	items: Reference[];
	remove: (id: string) => void;
}) {
	const { data, preview } = useResources();
	const [all, setAll] = useState(false);
	if (!items.length) return null;
	return (
		<div className="references">
			{items.slice(0, all ? undefined : 2).map((r) => {
				const asset = data.assets.find((a) => a.id === r.id);
				const channel = data.channels.find((c) => c.id === r.id);
				const name = asset?.title ?? channel?.title ?? "Source";
				const ok = asset ? available(data, asset) : channel?.linked;
				return (
					<div className="reference" key={r.id}>
						<button
							type="button"
							title={name}
							onClick={() => preview(r.id, r.startSeconds)}
							disabled={!ok}
						>
							<Icon
								name={
									channel || asset?.kind === "Transcript"
										? "SquarePlay"
										: "Layers2"
								}
								size={14}
							/>
							<span className="truncate">{name}</span>
							{r.startSeconds !== undefined && clock(r.startSeconds)}
							{!ok && " · Unavailable"}
						</button>
						<Tool
							icon="X"
							label={`Remove ${name}`}
							size={12}
							onClick={() => remove(r.id)}
						/>
					</div>
				);
			})}
			{items.length > 2 && (
				<button type="button" aria-expanded={all} onClick={() => setAll(!all)}>
					{all ? "Show less" : `+${items.length - 2} more`}
				</button>
			)}
		</div>
	);
}
