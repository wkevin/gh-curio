import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { AddRepoForm } from './add-repo-form';

export default function NewRepoPage() {
  return (
    <div className="mx-auto max-w-screen-md px-6 py-12">
      <Link
        href="/"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back
      </Link>

      <h1 className="mt-4 text-2xl font-bold">Add a repo</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Paste a GitHub URL (or <code>owner/name</code>). We&apos;ll fetch metadata, then ask
        Claude to suggest tags from your taxonomy. You confirm before anything is saved.
      </p>

      <div className="mt-8">
        <AddRepoForm />
      </div>
    </div>
  );
}
