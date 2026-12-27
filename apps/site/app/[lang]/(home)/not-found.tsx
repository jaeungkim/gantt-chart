'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';

export default function NotFound() {
  const korean = useParams().lang === 'ko';

  return (
    // The grid area puts it beside the sidebar inside the docs layout.
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-8 py-24 text-center [grid-area:main]">
      <h1 className="text-6xl font-bold text-fd-muted-foreground">404</h1>
      <p>{korean ? '페이지를 찾을 수 없어요' : 'Page not found'}</p>
      <Link href={korean ? '/ko' : '/'} className="underline">
        {korean ? '홈으로 돌아가기' : 'Back to home'}
      </Link>
    </div>
  );
}
