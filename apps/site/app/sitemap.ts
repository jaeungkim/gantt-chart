import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/site';
import { source } from '@/lib/source';

export default function sitemap(): MetadataRoute.Sitemap {
  const docs = source.getLanguages().flatMap(({ pages }) => pages.map((page) => page.url));
  return ['/', '/playground', '/ko', '/ko/playground', ...docs].map((path) => ({
    url: SITE + path,
  }));
}
