import type { Metadata } from 'next';
import { Instrument_Sans, Literata } from 'next/font/google';
import './globals.css';
import Navigation from '@/components/Navigation';
import StoreHydrator from '@/components/StoreHydrator';
import ExtensionBridge from '@/components/ExtensionBridge';

// UI text in a crisp grotesque; reading text in Literata, a serif drawn for long reading on screens.
const ui = Instrument_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-ui' });
const reading = Literata({ subsets: ['latin', 'latin-ext', 'cyrillic', 'greek'], variable: '--font-reading' });

export const metadata: Metadata = {
  title: 'Scrollingo – Learn a language by reading',
  description:
    'Read real articles in the language you’re learning. Click any word for a translation, and every word you look up becomes a flashcard.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${ui.variable} ${reading.variable}`}>
      <body className="min-h-screen bg-paper font-sans text-ink">
        <StoreHydrator />
        <ExtensionBridge />
        <Navigation />
        <main className="min-h-[calc(100vh-57px)]">{children}</main>
      </body>
    </html>
  );
}
