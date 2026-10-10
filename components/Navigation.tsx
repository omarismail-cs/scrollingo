'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { useHydrated, useStore } from '@/lib/store';
import { isDue } from '@/lib/srs';

export default function Navigation() {
  const pathname = usePathname();
  const hydrated = useHydrated();
  const vocab = useStore((s) => s.vocab);
  const [now] = useState(Date.now);
  const due = hydrated ? vocab.filter((v) => isDue(v, now)).length : 0;

  const items = [
    { href: '/reader', label: 'Read' },
    { href: '/flashcards', label: 'Review', count: due },
    { href: '/vocabulary', label: 'Words', count: hydrated ? vocab.length : 0 },
  ];

  return (
    <nav className="sticky top-0 z-50 border-b border-rule bg-paper/95 backdrop-blur">
      <div className="flex h-14 items-center gap-6 px-5">
        <Link href="/" className="flex-shrink-0" aria-label="Scrollingo home">
          <Image src="/logo.png" alt="Scrollingo" width={128} height={35} className="h-[22px] w-auto" priority />
        </Link>
        <div className="ml-auto flex items-center gap-1">
          {items.map(({ href, label, count }) => {
            const active = pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[15px] transition-colors ${
                  active ? 'font-semibold text-ink' : 'text-pencil hover:bg-wash hover:text-ink'
                }`}
              >
                {active && <span className="absolute inset-x-3 bottom-1 h-[5px] rounded-sm bg-marker" aria-hidden />}
                <span className="relative">{label}</span>
                {!!count && (
                  <span className="relative min-w-5 rounded-full bg-ink px-1.5 text-center text-[11px] font-semibold leading-5 text-paper">
                    {count}
                  </span>
                )}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
