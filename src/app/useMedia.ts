import { useEffect, useState } from "react";
export function useMedia(query: string) {
	const [matches, set] = useState(() => matchMedia(query).matches);
	useEffect(() => {
		const media = matchMedia(query);
		const change = () => set(media.matches);
		media.addEventListener("change", change);
		return () => media.removeEventListener("change", change);
	}, [query]);
	return matches;
}
