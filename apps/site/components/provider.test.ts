import { usePathname } from 'fumadocs-core/framework';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const next = vi.hoisted(() => ({ pathname: '/' }));

vi.mock('next/navigation', () => ({
  usePathname: () => next.pathname,
  useParams: () => ({}),
  useRouter: () => ({}),
}));

import { Provider } from './provider';

const Probe = () => createElement('output', null, usePathname());

const seenAt = (pathname: string) => {
  next.pathname = pathname;
  const html = renderToString(
    createElement(Provider, { search: { enabled: false }, children: createElement(Probe) })
  );
  return html.match(/<output>(.*)<\/output>/)?.[1];
};

describe('site provider', () => {
  it.each([
    ['/en/docs/task-data', '/docs/task-data'],
    ['/en', '/'],
  ])('reads the prerendered path %s as the URL the browser shows, %s', (prerendered, visible) => {
    expect(seenAt(prerendered)).toBe(visible);
    expect(seenAt(visible)).toBe(visible);
  });

  it.each(['/ko', '/ko/docs/task-data', '/enterprise'])('leaves %s alone', (pathname) => {
    expect(seenAt(pathname)).toBe(pathname);
  });
});
