"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Paperclip, Square, Volume2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AUDIO_TYPES, MAX_AUDIO_BYTES } from "@/modules/onboarding-chat/composer";

export function AudioInput({ disabled, reply, onBusy, onText, onError, endpoint = "/api/onboarding/audio", compact = false }: {
  reply?: string;
  /** Rota que transcreve. */
  endpoint?: string;
  /** Só o ícone do microfone, para caber ao lado do campo de texto. */
  compact?: boolean;
  disabled: boolean; onBusy: (busy: boolean) => void;
  onText: (text: string) => void; onError: (message: string) => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const request = useRef<AbortController | null>(null);
  const [mode, setMode] = useState<"idle" | "asking" | "recording" | "transcribing">("idle");
  const speech = useRef<SpeechSynthesisUtterance | null>(null);
  const [speaking, setSpeaking] = useState(false);

  function stopSpeech() {
    if (speech.current) {
      speech.current = null;
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  }

  useEffect(() => stopSpeech, [reply, disabled]);

  function listen() {
    if (speaking) return stopSpeech();
    if (!reply || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      return onError("Este navegador não oferece leitura em voz alta.");
    }
    const utterance = new SpeechSynthesisUtterance(reply);
    utterance.lang = "pt-BR";
    utterance.onend = utterance.onerror = () => {
      if (speech.current !== utterance) return;
      speech.current = null;
      setSpeaking(false);
    };
    speech.current = utterance;
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  useEffect(() => () => request.current?.abort(), []);

  function reset() {
    request.current?.abort();
    request.current = null;
    setMode("idle");
    onBusy(false);
  }

  async function transcribe(blob: Blob) {
    stopSpeech();
    request.current?.abort();
    onError("");
    if (!blob.size || blob.size > MAX_AUDIO_BYTES) {
      reset();
      return onError("Use um áudio não vazio de até 8 MB.");
    }
    const controller = new AbortController();
    request.current = controller;
    onBusy(true);
    setMode("transcribing");
    try {
      const response = await fetch(endpoint, { method: "POST", body: blob, signal: controller.signal });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (response.ok && result.text) onText(result.text);
      else onError(result.error || "Não consegui transcrever o áudio.");
    } catch {
      if (!controller.signal.aborted) onError("Falha ao transcrever. Confira a conexão e tente de novo.");
    } finally {
      if (request.current === controller) reset();
    }
  }

  async function record() {
    stopSpeech();
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      return onError("Não foi possível gravar neste navegador. Anexe um áudio ou digite sua resposta.");
    }
    const controller = new AbortController();
    request.current = controller;
    onError("");
    onBusy(true);
    setMode("asking");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (controller.signal.aborted) return release();
      controller.signal.addEventListener("abort", release);
      const audio = new MediaRecorder(stream);
      recorder.current = audio;
      const chunks: Blob[] = [];
      audio.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      audio.onstop = () => {
        if (!controller.signal.aborted) void transcribe(new Blob(chunks, { type: audio.mimeType || chunks[0]?.type || "audio/webm" }));
      };
      audio.onerror = () => {
        if (controller.signal.aborted) return;
        reset();
        onError("A gravação falhou. Confira o microfone e tente novamente.");
      };
      audio.start();
      setMode("recording");
      const timer = setTimeout(() => { if (audio.state === "recording") audio.stop(); }, 120000);
      controller.signal.addEventListener("abort", () => {
        clearTimeout(timer);
        recorder.current = null;
        if (audio.state === "recording") audio.stop();
      });
    } catch {
      if (controller.signal.aborted) return;
      reset();
      onError("Confira a permissão do microfone ou anexe um áudio.");
    }
  }

  if (mode !== "idle") return <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
    <span role="status">{mode === "asking" ? "Aguardando microfone…" : mode === "recording" ? "Gravando · até 2 min" : "Transcrevendo…"}</span>
    {mode === "recording" && <Button type="button" size="sm" variant="outline" onClick={() => {
      if (recorder.current?.state === "recording") recorder.current.stop();
    }}><Square size={14} />Parar e transcrever</Button>}
    <Button type="button" size="sm" variant="ghost" onClick={reset}><X size={15} />Cancelar</Button>
  </div>;

  if (compact) return <button type="button" className="assistant-icon" aria-label="Gravar áudio" title="Gravar áudio" disabled={disabled} onClick={record}><Mic size={16} aria-hidden /></button>;

  return <div className="flex flex-wrap gap-1">
    {reply && <Button size="sm" variant="ghost" type="button" disabled={disabled} onClick={listen}>
      <Volume2 size={15} />{speaking ? "Parar leitura" : "Ouvir resposta"}
    </Button>}
    <Button size="sm" variant="ghost" type="button" disabled={disabled} onClick={record}><Mic size={15} />Gravar áudio</Button>
    <Button size="sm" variant="ghost" type="button" disabled={disabled} onClick={() => file.current?.click()}><Paperclip size={15} />Anexar áudio</Button>
    <input type="file" hidden ref={file} accept={AUDIO_TYPES.join(",")} onChange={e => {
      const audio = e.target.files?.[0];
      e.target.value = "";
      if (audio) void transcribe(audio);
    }} />
  </div>;
}
