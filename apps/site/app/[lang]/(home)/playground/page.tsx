import type { Metadata } from 'next';
import { Playground } from '@/components/playground';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  return lang === 'ko'
    ? {
        title: '플레이그라운드',
        description: '실제 컴포넌트의 모든 옵션을 바로 바꿔 봐요. 설정은 URL에 남아서 그대로 공유할 수 있어요.',
      }
    : {
        title: 'Playground',
        description: 'Try every option on the real component. The URL keeps your settings, so you can share it.',
      };
}

export default function PlaygroundPage() {
  return <Playground />;
}
