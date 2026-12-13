/**
 * Bulk upload (feature.bulk_upload; off at launch) for NGOs, government offices and school
 * proprietors with the bulk_uploader role: download a template, check a CSV, import good rows as
 * drafts. Each draft still needs photos and goes through the normal review.
 */
import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { ApiError, bulkTemplateUrl, importBulk, listBulkBatches, previewBulk, type BulkRow } from '../api';
import { useAuth } from '../auth';
import { BackHeader, Page, StatusCard } from '../ui/Shell';
import { useCategories } from '../ui/listingTypes';
import { whenLabel } from '../ui/format';
import { useFeature } from '../ui/pilot';

export const canBulkUpload = (roles: string[] = []) => roles.some((role) => ['bulk_uploader', 'super_admin', 'admin'].includes(role));

export function BulkPage() {
  const { user, loading } = useAuth();
  const on = useFeature('bulk_upload');
  const categories = useCategories();
  const [categoryKey, setCategoryKey] = useState('school');
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [rows, setRows] = useState<BulkRow[] | null>(null);
  const [result, setResult] = useState<{ created: number; failed: number } | null>(null);
  const [batches, setBatches] = useState<Awaited<ReturnType<typeof listBulkBatches>>['items']>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (user && on && canBulkUpload(user.roles)) listBulkBatches().then((r) => setBatches(r.items)).catch(() => undefined);
  }, [user, on, result]);
  if (loading) return null;
  if (!user) return <Navigate to="/sign-in?next=/bulk" replace />;
  const enabled = categories ?? [];
  const run = async (mode: 'preview' | 'import') => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (mode === 'preview') {
        setRows((await previewBulk(categoryKey, file.text)).rows);
        setResult(null);
      } else {
        const done = await importBulk(categoryKey, file.text, file.name);
        setRows(done.report);
        setResult({ created: done.created, failed: done.failed });
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'That did not work.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page bottom={0}>
      <BackHeader title="Bulk upload" fallback="/account" />
      <main className="flex-1 w-full max-w-4xl mx-auto px-gutter-md py-gutter-md flex flex-col gap-gutter-md">
        {!on && <StatusCard icon="upload_file" title="Bulk upload is not open yet" />}
        {on && !canBulkUpload(user.roles) && <StatusCard icon="upload_file" title="Bulk upload is for partner organisations">NGOs, government offices and school proprietors can ask MonKpa for access.</StatusCard>}
        {on && canBulkUpload(user.roles) && (
          <>
            <section className="flex flex-col gap-gutter-sm" data-bulk>
              <p className="font-body text-body-md">Up to 200 rows at a time. Each good row becomes a draft in My listings. Add photos to each draft, then send it for review.</p>
              <div className="flex flex-wrap items-end gap-gutter-sm">
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Type</span>
                  <select name="bulkCategory" value={categoryKey} onChange={(event) => setCategoryKey(event.target.value)} className="min-h-[44px] px-gutter-sm rounded border border-light-outline font-body text-body-md">
                    {enabled.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  </select>
                </label>
                <a href={bulkTemplateUrl(categoryKey)} className="min-h-[44px] px-gutter-sm rounded border border-light-outline font-label text-label-md inline-flex items-center">Download template</a>
                <label className="flex flex-col gap-1">
                  <span className="font-label text-label-md">Your file (CSV)</span>
                  <input
                    name="bulkFile"
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => {
                      const chosen = event.target.files?.[0];
                      setRows(null);
                      setResult(null);
                      if (chosen) void chosen.text().then((text) => setFile({ name: chosen.name, text }));
                    }}
                    className="font-body text-body-sm"
                  />
                </label>
              </div>
              <div className="flex gap-gutter-xs">
                <button type="button" disabled={!file || busy} onClick={() => void run('preview')} className="min-h-[44px] px-gutter-md rounded border border-light-outline font-label text-label-md disabled:opacity-50">Check file</button>
                <button type="button" disabled={!file || busy || !rows || rows.every((r) => !r.ok)} onClick={() => void run('import')} className="min-h-[44px] px-gutter-md rounded bg-light-primary text-light-on-primary font-label text-label-md disabled:opacity-50">Import good rows</button>
              </div>
              {error && <p role="alert" className="font-body text-body-md text-light-error">{error}</p>}
              {result && <p role="status" className="font-body text-body-md" data-bulk-result>{result.created} drafts made, {result.failed} rows not imported. <Link to="/my-listings" className="text-light-primary">Open My listings</Link></p>}
            </section>
            {rows && (
              <table className="w-full text-left font-body text-body-sm" data-bulk-rows>
                <thead><tr className="text-light-on-surface-variant"><th className="p-1">Row</th><th className="p-1">Title</th><th className="p-1">Result</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.row} className="border-t border-light-outline-variant">
                      <td className="p-1">{r.row}</td>
                      <td className="p-1">{r.title}</td>
                      <td className={`p-1 ${r.errors?.length ? 'text-light-error' : ''}`}>{r.errors?.length ? r.errors.map((e) => e.message).join(' ') : r.listingId ? 'Draft made' : 'Ready'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {batches.length > 0 && (
              <section className="flex flex-col gap-1">
                <h2 className="font-title text-title-md">Earlier imports</h2>
                {batches.map((b) => <p key={b.id} className="font-body text-body-sm">{whenLabel(b.createdAt)} · {b.fileName ?? 'file'} · {b.created} made, {b.failed} not</p>)}
              </section>
            )}
          </>
        )}
      </main>
    </Page>
  );
}
