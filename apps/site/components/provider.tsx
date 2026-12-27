'use client';

import { type Framework, FrameworkProvider } from 'fumadocs-core/framework';
import { RootProvider } from 'fumadocs-ui/provider/base';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, usePathname, useRouter } from 'next/navigation';
import type { ComponentProps } from 'react';
import { i18n } from '@/lib/i18n';

const PRERENDER_PREFIX = new RegExp(`^/${i18n.defaultLanguage}(?=/|$)`);

function useVisiblePathname() {
  return usePathname().replace(PRERENDER_PREFIX, '') || '/';
}

export function Provider(props: ComponentProps<typeof RootProvider>) {
  return (
    <FrameworkProvider
      usePathname={useVisiblePathname}
      useParams={useParams}
      useRouter={useRouter}
      Link={Link as Framework['Link']}
      Image={Image as Framework['Image']}
    >
      <RootProvider {...props} />
    </FrameworkProvider>
  );
}
