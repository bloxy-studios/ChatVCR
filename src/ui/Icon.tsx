import type { ComponentProps } from "react";
import type { IconName } from "./icons";
export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
	const mask = `url("/icons/${name}.svg") center / contain no-repeat`;
	return (
		<span
			className="icon"
			aria-hidden="true"
			style={{
				width: `var(--glyph,${size}px)`,
				height: `var(--glyph,${size}px)`,
				mask,
				WebkitMask: mask,
			}}
		/>
	);
}
type ButtonProps = ComponentProps<"button"> & {
	icon: IconName;
	label: string;
	size?: number;
};
export function Tool({
	icon,
	label,
	size,
	className = "",
	onClick,
	...props
}: ButtonProps) {
	return (
		<button
			type="button"
			className={`tool ${className}`}
			aria-label={label}
			title={
				onClick || props.disabled
					? label
					: `${label} · Not available in this preview`
			}
			disabled={!onClick}
			onClick={onClick}
			{...props}
		>
			<Icon name={icon} size={size} />
		</button>
	);
}
