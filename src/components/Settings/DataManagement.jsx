import React from 'react';
import { Database, Download, Upload, Trash2, AlertTriangle } from 'lucide-react';

export default function DataManagement() {
  return (
    <div data-settings-page="" className="min-w-0 w-full box-border space-y-4 md:space-y-6">
      <div>
        <h2 className="m-0 flex items-center gap-3 text-base md:text-xl font-bold tracking-tight text-ink">
          <Database size={22} className="text-accent shrink-0" />
          Data Management & Backup
        </h2>
        <p className="hidden md:block m-0 mt-1 text-sm text-muted">Import, export, and clean up your CRM database.</p>
      </div>

      <div className="flex flex-col gap-4 md:gap-6">
        {/* Export / Import */}
        <div className="crm-saas-card p-3 md:p-6 bg-view-surface">
          <h3 className="m-0 mb-3.5 md:mb-5 text-[0.95rem] md:text-base font-semibold text-ink">Data Portability</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 md:gap-4">
            <div className="crm-saas-card crm-saas-card-interactive flex flex-col items-center p-4 md:p-6 text-center bg-view-surface">
              <div className="mb-3 md:mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-accent/10 text-accent">
                <Download size={24} />
              </div>
              <h4 className="m-0 mb-2 text-sm font-semibold text-ink">Export Database</h4>
              <p className="m-0 mb-4 md:mb-5 text-xs leading-relaxed text-muted">Download a complete CSV backup of all leads, contacts, and stages.</p>
              <button className="crm-saas-btn-primary border-0 cursor-pointer px-5 py-2.5 text-sm">
                Generate Full Backup
              </button>
            </div>

            <div className="flex flex-col items-center rounded-2xl border border-dashed border-line-strong bg-surface p-4 md:p-6 text-center transition-colors hover:border-accent/50 hover:bg-raised/40">
              <div className="mb-3 md:mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-raised text-muted">
                <Upload size={24} />
              </div>
              <h4 className="m-0 mb-2 text-sm font-semibold text-ink">Import Leads</h4>
              <p className="m-0 mb-4 md:mb-5 text-xs leading-relaxed text-muted">Upload an Excel or CSV file to bulk add leads into the CRM.</p>
              <button className="crm-saas-btn-secondary border border-solid border-line-strong cursor-pointer px-5 py-2.5 text-sm">
                Choose CSV File
              </button>
            </div>
          </div>
        </div>

        {/* Data Cleanup */}
        <div className="rounded-2xl border border-solid border-[var(--spc-view-danger-border)] bg-[var(--spc-view-danger-bg)] p-3 md:p-6">
          <div className="mb-2 flex items-center gap-2.5">
            <AlertTriangle size={20} className="text-[var(--spc-view-danger)] shrink-0" />
            <h3 className="m-0 text-[0.95rem] md:text-base font-semibold text-[var(--spc-view-danger)]">Data Cleanup (Danger Zone)</h3>
          </div>
          <p className="m-0 mb-4 md:mb-5 text-xs leading-relaxed text-[var(--spc-view-danger)] opacity-90">
            These actions are irreversible. Deleted data cannot be recovered unless you have a recent backup.
          </p>

          <div className="flex flex-col gap-2.5 md:gap-3">
            <div data-panel-toolbar="" className="flex flex-wrap items-center justify-between gap-3 md:gap-4 rounded-xl border border-solid border-[var(--spc-view-danger-border)] bg-view-surface p-3 md:p-4">
              <div>
                <div className="text-sm font-semibold text-[var(--spc-view-danger)]">Delete Junk Leads</div>
                <div className="mt-0.5 text-xs text-muted">Permanently remove all leads marked as &quot;Junk&quot; or &quot;Dead&quot;.</div>
              </div>
              <button className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-solid border-[var(--spc-view-danger)] bg-view-surface px-4 py-2 text-xs font-semibold text-[var(--spc-view-danger)] transition-colors hover:bg-rose-500/10">
                <Trash2 size={15} /> Delete Now
              </button>
            </div>

            <div data-panel-toolbar="" className="flex flex-wrap items-center justify-between gap-3 md:gap-4 rounded-xl border border-solid border-[var(--spc-view-danger-border)] bg-view-surface p-3 md:p-4">
              <div>
                <div className="text-sm font-semibold text-[var(--spc-view-danger)]">Delete Old Leads (1+ Year)</div>
                <div className="mt-0.5 text-xs text-muted tabular-nums">Remove leads that haven&apos;t been updated in over a year.</div>
              </div>
              <button className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-solid border-[var(--spc-view-danger)] bg-view-surface px-4 py-2 text-xs font-semibold text-[var(--spc-view-danger)] transition-colors hover:bg-rose-500/10">
                <Trash2 size={15} /> Delete Now
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
