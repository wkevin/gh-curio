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
        返回
      </Link>

      <h1 className="mt-4 text-2xl font-bold">添加 repo</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        粘贴一个 GitHub URL（或 <code>owner/name</code>），或切到「批量」一次粘贴多个。我们会抓取元数据，并让 Claude 从你的词表中推荐 tag，确认后才落盘。
      </p>

      <div className="mt-8">
        <AddRepoForm />
      </div>
    </div>
  );
}
