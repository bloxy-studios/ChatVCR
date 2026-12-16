import { useCallback, useEffect, useRef, useState } from "react";

function localVoice(synth: SpeechSynthesis) {
	const local = synth.getVoices().filter((voice) => voice.localService);
	const language = navigator.language.split("-")[0];
	return (
		local.find((voice) => voice.default) ??
		local.find((voice) => voice.lang.startsWith(language)) ??
		local[0]
	);
}

export function useSpeech(threadId: string, view?: string) {
	const [owner, setOwner] = useState<string>();
	const [supported, setSupported] = useState(false);
	const active = useRef<SpeechSynthesisUtterance | undefined>(undefined);
	const synth = window.speechSynthesis;
	const stop = useCallback(() => {
		if (!active.current) return;
		active.current = undefined;
		window.speechSynthesis.cancel();
		setOwner(undefined);
	}, []);
	useEffect(() => {
		if (!synth || typeof SpeechSynthesisUtterance === "undefined") return;
		const refresh = () => {
			const available = !!localVoice(synth);
			setSupported(available);
			if (!available) stop();
		};
		synth.addEventListener("voiceschanged", refresh);
		refresh();
		return () => synth.removeEventListener("voiceschanged", refresh);
	}, [stop]);
	useEffect(() => {
		if (threadId || view) stop();
		return stop;
	}, [threadId, view, stop]);
	function read(id: string, text: string, failed: () => void) {
		stop();
		const voice = localVoice(synth);
		if (!voice || !text.trim()) {
			failed();
			return;
		}
		const request = new SpeechSynthesisUtterance(text);
		request.voice = voice;
		request.onend = () => {
			if (active.current === request) stop();
		};
		request.onerror = () => {
			if (active.current !== request) return;
			stop();
			failed();
		};
		active.current = request;
		setOwner(id);
		synth.speak(request);
	}
	return {
		supported,
		owner,
		stop,
		read,
	};
}
