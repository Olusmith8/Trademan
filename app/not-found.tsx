import Link from "next/link";
export default function NotFound() {
  return <div className="mx-auto max-w-md px-4 py-24 text-center"><h1 className="h1">Page not found</h1><p className="muted mt-2">It may have been removed or you don&apos;t have access.</p><Link href="/" className="btn-primary mt-6">Go home</Link></div>;
}
