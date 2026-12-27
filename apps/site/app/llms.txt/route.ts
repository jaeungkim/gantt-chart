import { llms } from 'fumadocs-core/source/llms';
import { source } from '@/lib/source';

export const dynamic = 'force-static';

export function GET() {
  return new Response(llms(source).index('en'));
}
