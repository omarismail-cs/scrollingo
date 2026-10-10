import { NextRequest, NextResponse } from 'next/server';

// Fetches a web page and pulls out its readable text, for "Import from URL".
// This is a simple heuristic (headings + paragraphs), not a full Readability port.

const PRIVATE_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[?::1\]?$)/i;

export async function GET(req: NextRequest) {
  const raw = req.nextUrl.searchParams.get('url')?.trim();
  let url: URL;
  try {
    url = new URL(raw ?? '');
  } catch {
    return NextResponse.json({ error: 'That doesn’t look like a valid URL' }, { status: 400 });
  }
  if (!/^https?:$/.test(url.protocol) || PRIVATE_HOST.test(url.hostname)) {
    return NextResponse.json({ error: 'Only public http(s) pages can be imported' }, { status: 400 });
  }

  let html: string;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Scrollingo/1.0)', Accept: 'text/html' },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    html = (await res.text()).slice(0, 3_000_000);
  } catch (err) {
    return NextResponse.json(
      { error: `Couldn’t fetch the page (${err instanceof Error ? err.message : 'network error'})` },
      { status: 502 }
    );
  }

  const title = decode(stripTags(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '')) || url.hostname;
  const lang = html.match(/<html[^>]*\blang=["']?([a-zA-Z-]+)/i)?.[1]?.split('-')[0].toLowerCase();

  const body = html
    .replace(/<(script|style|noscript|nav|header|footer|aside|form|figure|svg)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const scope = body.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? body;

  const blocks: string[] = [];
  for (const m of scope.matchAll(/<(p|h[1-3]|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = decode(stripTags(m[2])).replace(/\s+/g, ' ').trim();
    const isHeading = m[1].toLowerCase().startsWith('h');
    if (text && (isHeading || text.length > 40)) blocks.push(text);
  }

  const content = blocks.join('\n\n').slice(0, 100_000);
  if (content.length < 80) {
    return NextResponse.json(
      { error: 'Couldn’t find readable text on that page. Try copying and pasting it instead.' },
      { status: 422 }
    );
  }
  return NextResponse.json({ title, content, language: lang ?? null, url: url.toString() });
}

function stripTags(s: string) {
  return s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '');
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–',
};

function decode(s: string) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : all;
    }
    return ENTITIES[code.toLowerCase()] ?? all;
  });
}
