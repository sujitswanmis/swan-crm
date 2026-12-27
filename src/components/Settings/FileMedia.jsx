import React, { useState } from 'react';
import { FileType, HardDrive, FileImage, Save } from 'lucide-react';

export default function FileMedia() {
  const [loading, setLoading] = useState(false);
  const [limit, setLimit] = useState('10');
  const [template, setTemplate] = useState('modern');

  const handleSave = () => {
    setLoading(true);
    setTimeout(() => setLoading(false), 1000);
  };

  return (
    <div data-settings-page="" className="min-w-0 w-full box-border">
      <div className="mb-4 md:mb-8">
        <h2 className="m-0 text-ink flex items-center gap-3 text-base md:text-xl font-bold tracking-tight">
          <FileType size={24} className="text-accent shrink-0" />
          File & Media Settings
        </h2>
        <p className="hidden md:block m-0 mt-1 text-sm text-muted">Configure attachment limits and document templates.</p>
      </div>

      <div className="flex flex-col gap-4 md:gap-6">
        {/* Storage Limits */}
        <div className="crm-saas-card p-3 md:p-6 rounded-2xl border border-solid border-line bg-surface">
          <div className="flex items-center gap-3 mb-4">
            <HardDrive size={20} className="text-ink shrink-0" />
            <h3 className="m-0 text-[0.95rem] md:text-[1.1rem] font-semibold text-ink">Storage & Upload Limits</h3>
          </div>

          <div className="flex items-center gap-6">
            <div className="flex-1 min-w-0">
              <label className="block text-[0.85rem] font-semibold text-muted mb-2">
                Maximum file size per attachment
              </label>
              <select
                className="crm-saas-input w-full sm:max-w-[200px] min-w-0 px-4 py-3 border border-solid border-line rounded-xl bg-surface text-ink text-sm cursor-pointer tabular-nums"
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              >
                <option value="5">5 MB</option>
                <option value="10">10 MB</option>
                <option value="25">25 MB</option>
                <option value="50">50 MB</option>
              </select>
              <p className="m-0 mt-2 text-xs text-muted">
                Limits apply to PDFs and images uploaded in Lead Profiles.
              </p>
            </div>
          </div>
        </div>

        {/* Invoice Templates */}
        <div className="crm-saas-card p-3 md:p-6 rounded-2xl border border-solid border-line bg-surface">
          <div className="flex items-center gap-3 mb-2">
            <FileImage size={20} className="text-ink shrink-0" />
            <h3 className="m-0 text-[0.95rem] md:text-[1.1rem] font-semibold text-ink">Document Templates</h3>
          </div>
          <p className="m-0 mb-4 md:mb-6 text-[0.85rem] text-muted">
            Select the design layout for PDF Quotations and Invoices generated from the CRM.
          </p>

          <div className="grid grid-cols-2 gap-3 md:gap-6">
            <button
              type="button"
              onClick={() => setTemplate('classic')}
              className={`crm-saas-card-interactive p-2.5 md:p-4 border-2 border-solid rounded-xl cursor-pointer text-center bg-surface transition-colors ${
                template === 'classic' ? 'border-accent' : 'border-line'
              }`}
            >
              <div className="w-full h-[90px] md:h-[120px] bg-raised border border-solid border-line rounded-lg mb-2.5 md:mb-4 flex items-center justify-center text-xs md:text-sm font-medium text-muted">
                Classic Layout
              </div>
              <div className="font-semibold text-ink text-xs md:text-sm">Classic</div>
            </button>

            <button
              type="button"
              onClick={() => setTemplate('modern')}
              className={`crm-saas-card-interactive p-2.5 md:p-4 border-2 border-solid rounded-xl cursor-pointer text-center bg-surface transition-colors ${
                template === 'modern' ? 'border-accent' : 'border-line'
              }`}
            >
              <div className="w-full h-[90px] md:h-[120px] bg-gradient-to-br from-surface to-raised border border-solid border-line rounded-lg mb-2.5 md:mb-4 flex items-center justify-center text-xs md:text-sm font-bold text-accent">
                Modern Layout
              </div>
              <div className="font-semibold text-ink text-xs md:text-sm">Modern</div>
            </button>
          </div>
        </div>

        <div className="flex justify-end mt-2">
          <button
            type="button"
            className="crm-saas-btn-primary w-full sm:w-auto justify-center border-0 px-8 py-3 rounded-xl font-semibold text-[0.95rem] flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
            onClick={handleSave}
            disabled={loading}
          >
            <Save size={18} />
            {loading ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>
    </div>
  );
}
