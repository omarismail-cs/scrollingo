import Link from 'next/link';
import HeroDemo from '@/components/HeroDemo';

const STEPS = [
  {
    title: 'Open something you want to read',
    body: 'Paste a text, import an article by its link, or switch on the browser extension and read any site as it is.',
  },
  {
    title: 'Click the words you don’t know',
    body: 'The translation appears right above the word. Drag across a few words to translate a whole phrase.',
  },
  {
    title: 'Review them before you forget',
    body: 'Every word you look up is saved with its sentence. Flashcards bring each one back just as it starts to fade.',
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-5xl px-6">
      <section className="pb-20 pt-20 md:pt-28">
        <HeroDemo />
        <p className="mt-2 font-sans text-sm text-pencil">Try it: click any word above.</p>

        <div className="mt-14 grid gap-8 md:grid-cols-[1fr_auto] md:items-end">
          <p className="max-w-xl text-xl leading-relaxed text-ink">
            Learn a language by reading what you actually care about. Click a word you don’t know, and it becomes
            a flashcard.
          </p>
          <div className="flex gap-3">
            <Link href="/reader" className="rounded-lg bg-ink px-5 py-3 font-semibold text-paper hover:bg-blue">
              Start reading
            </Link>
            <Link href="/flashcards" className="rounded-lg border border-rule bg-sheet px-5 py-3 font-semibold hover:bg-wash">
              Review words
            </Link>
          </div>
        </div>
      </section>

      <section className="border-t border-rule py-16">
        <h2 className="mb-10 text-2xl font-semibold">How it works</h2>
        <ol className="grid gap-10 md:grid-cols-3">
          {STEPS.map((step, i) => (
            <li key={step.title}>
              <span className="mb-3 block font-serif text-4xl text-pencil/60">{i + 1}</span>
              <h3 className="mb-2 text-lg font-semibold">{step.title}</h3>
              <p className="leading-relaxed text-pencil">{step.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="grid gap-6 border-t border-rule py-16 md:grid-cols-[1fr_1.4fr]">
        <h2 className="text-2xl font-semibold">Read any website, not just this one</h2>
        <div className="space-y-4 leading-relaxed text-pencil">
          <p>
            With the Scrollingo extension, click its icon on any page and every word on it becomes clickable. Words you’ve saved
            are highlighted wherever they show up again, so you notice them in the wild.
          </p>
          <p>
            Cluttered page? Choose <span className="font-medium text-ink">Read in Scrollingo</span> and the article
            opens here, without the ads.
          </p>
        </div>
      </section>
    </div>
  );
}
