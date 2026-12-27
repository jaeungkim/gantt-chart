import { notFound } from 'next/navigation';

// An unmatched URL would get Next's plain 404. Calling notFound here shows ../not-found.tsx instead.
export default function UnknownPage() {
  notFound();
}
