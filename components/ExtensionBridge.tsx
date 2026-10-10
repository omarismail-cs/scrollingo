'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useHydrated, useStore, type VocabEntry } from '@/lib/store';
import { isSupportedLanguage } from '@/lib/languages';

// Two-way sync with the Scrollingo browser extension.
// The extension's content script, when running on this app's origin, answers
// window messages tagged `scrollingo-ext`. Words saved on other websites are
// merged in here; the app's vocabulary is then sent back so the extension knows
// what is already saved (the app is the source of truth for edits/deletes).

const FROM_APP = 'scrollingo-app';
const FROM_EXT = 'scrollingo-ext';

export default function ExtensionBridge() {
  const hydrated = useHydrated();
  const router = useRouter();

  useEffect(() => {
    if (!hydrated) return;
    const post = (type: string, payload: object = {}) =>
      window.postMessage({ source: FROM_APP, type, ...payload }, window.location.origin);
    const sendVocab = (vocab: VocabEntry[]) => post('vocab', { words: vocab });

    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.origin !== window.location.origin) return;
      const msg = e.data;
      if (msg?.source !== FROM_EXT) return;
      if (msg.type === 'import' && msg.doc?.content) {
        // A page imported with the extension. Add it once (matched by its URL), and
        // open it only if the user asked to ("Open in the Scrollingo app").
        const { title, content, language, url } = msg.doc;
        const state = useStore.getState();
        const existing = url ? state.documents.find((d) => d.sourceUrl === url) : undefined;
        const id =
          existing?.id ??
          state.addDocument({
            title: String(title || 'Imported page'),
            content: String(content),
            sourceLanguage: language && isSupportedLanguage(language) ? language : 'auto',
            sourceUrl: url,
          }).id;
        if (msg.open) {
          useStore.getState().setCurrentDoc(id);
          if (window.location.pathname !== '/reader') router.push('/reader');
        } else if (!existing) {
          // addDocument selects the new text; a quiet import shouldn't change what you're reading.
          useStore.getState().setCurrentDoc(state.currentDocId);
        }
      }
      if (msg.type === 'words' && Array.isArray(msg.words)) {
        useStore.getState().mergeVocab(msg.words);
        sendVocab(useStore.getState().vocab);
      }
    };

    window.addEventListener('message', onMessage);
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.vocab !== prev.vocab) sendVocab(state.vocab);
    });
    post('hello');

    return () => {
      window.removeEventListener('message', onMessage);
      unsubscribe();
    };
  }, [hydrated, router]);

  return null;
}
