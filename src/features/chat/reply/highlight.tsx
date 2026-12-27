import { createLowlight } from "lowlight";
import json from "highlight.js/lib/languages/json";
import javascript from "highlight.js/lib/languages/javascript";
import typescript from "highlight.js/lib/languages/typescript";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import css from "highlight.js/lib/languages/css";
import sql from "highlight.js/lib/languages/sql";
import xml from "highlight.js/lib/languages/xml";
import type { ReactNode } from "react";

const languages = createLowlight({
	json,
	javascript,
	typescript,
	python,
	rust,
	css,
	sql,
	xml,
});
type Token = ReturnType<typeof languages.highlight>["children"][number];
function paint(node: Token, index: number): ReactNode {
	if (node.type === "text") return node.value;
	if (node.type !== "element") return null;
	const names = node.properties.className;
	return (
		<span
			key={index}
			className={Array.isArray(names) ? names.join(" ") : undefined}
		>
			{node.children.map(paint)}
		</span>
	);
}
export function highlight(language: string, code: string): ReactNode {
	if (!languages.registered(language)) return code;
	const tree = languages.highlight(language, code);
	return tree.children.map(paint);
}
