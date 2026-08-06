import Link from 'next/link';
import { Activity, Database } from 'lucide-react';
import { runTagDoctorScan, type TagDoctorReport } from '@/lib/tag-doctor';

/**
 * UC-16-01 — Tag Doctor scan summary card shown above the legacy
 * misbucketed + reconcile queue on `/admin/tags/reconcile`.
 *
 * This is the first stop in the migration from "two panels" to "one
 * Tag Doctor main panel + N sub-sections". Right now it surfaces the
 * unified report (`runTagDoctorScan` outputs a `TagDoctorReport` whose
 * `categories[]` lists what each scanner found) so admin sees the
 * full taxonomy health at a glance.
 *
 * Full UI replacement of `<FixBucketsPanel>` + `<ReconcilePanel>`
 * with a single `<TagDoctorPanel>` is queued behind a separate
 * flesh item — this card is the lightweight preview.
 */
export async function TagDoctorSummary() {
  const report = (await runTagDoctorScan()) as TagDoctorReport;
  return (
    <section className="mb-6 rounded-lg border bg-card p-4">
      <header className="mb-3 flex items-center gap-2">
        <Activity className="h-4 w-4 text-muted-foreground" />
        <h2 className="text-sm font-medium">Tag Doctor</h2>
        <span className="ml-auto text-xs text-muted-foreground">
          扫描 {report.scannedCount} 个 repo ·{' '}
          {new Date(report.scannedAt).toLocaleString('zh-CN')}
        </span>
      </header>
      <div className="grid gap-3 sm:grid-cols-3">
        {report.categories.map((cat) => (
          <div key={cat.category} className="rounded-md border bg-background p-3">
            <div className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
              <Database className="h-3 w-3" />
              {cat.category}
            </div>
            <div className="mt-1 text-xl font-bold tabular-nums">
              {cat.total}
              <span className="ml-1 text-xs font-normal text-muted-foreground">条问题</span>
            </div>
            <Link
              href={`/admin/tags/reconcile?category=${cat.category}`}
              className="mt-1 inline-block text-xs text-muted-foreground hover:underline"
            >
              查看详情 →
            </Link>
          </div>
        ))}
      </div>
    </section>
  );
}
