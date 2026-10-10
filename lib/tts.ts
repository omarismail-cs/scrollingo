import { getTtsTag } from './languages';

export function speak(text: string, langCode: string): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) return;
  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = getTtsTag(langCode);
  utterance.rate = 0.9;

  const prefix = utterance.lang.split('-')[0];
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang.startsWith(prefix));
  if (voice) utterance.voice = voice;

  window.speechSynthesis.speak(utterance);
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && window.speechSynthesis) {
    window.speechSynthesis.cancel();
  }
}
