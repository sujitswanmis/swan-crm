import React, { useState } from 'react';
import { FormInput, Plus, Trash2, GripVertical, Save } from 'lucide-react';
import { logAuditAction } from '@/app/actions/audit';

export default function CustomFields() {
  const [loading, setLoading] = useState(false);
  const [fields, setFields] = useState([
    { id: 1, name: 'Expected Budget', type: 'Number', required: false },
    { id: 2, name: 'Priority', type: 'Dropdown', required: true }
  ]);

  const handleAddField = () => {
    setFields([...fields, { id: Date.now(), name: '', type: 'Text', required: false }]);
  };

  const handleRemoveField = (id) => {
    setFields(fields.filter(f => f.id !== id));
  };

  const updateField = (id, key, value) => {
    setFields(fields.map(f => f.id === id ? { ...f, [key]: value } : f));
  };

  const handleSave = () => {
    setLoading(true);
    try {
      logAuditAction('Update Custom Fields', `Updated custom form fields (${fields.length} fields configured)`);
    } catch (e) { console.error('Audit Log failed', e); }
    setTimeout(() => setLoading(false), 1000);
  };

  return (
    <div className="w-full min-w-0 box-border">
      <div className="mb-8">
        <h2 className="m-0 text-ink flex items-center gap-3 text-xl font-bold tracking-tight">
          <FormInput size={24} className="text-accent shrink-0" />
          Custom Fields (Form Builder)
        </h2>
        <p className="m-0 mt-1 text-sm text-muted">
          Add custom data fields to your Lead Registration form without coding.
        </p>
      </div>

      <div className="crm-saas-card p-6 rounded-2xl border border-solid border-line bg-surface">
        <div className="flex flex-wrap justify-between items-center gap-3 mb-6">
          <h3 className="m-0 text-[1.1rem] font-semibold text-ink">Lead Data Fields</h3>
          <button
            type="button"
            onClick={handleAddField}
            className="crm-saas-btn-secondary border border-solid border-line px-4 py-2 rounded-xl cursor-pointer flex items-center gap-2 text-ink font-medium text-[0.85rem]"
          >
            <Plus size={16} /> Add Custom Field
          </button>
        </div>

        <div className="flex flex-col gap-3">
          {fields.map((field) => (
            <div
              key={field.id}
              className="flex flex-col sm:flex-row sm:items-center gap-4 p-4 bg-raised border border-solid border-line rounded-xl"
            >
              <GripVertical size={18} className="text-muted cursor-grab shrink-0 hidden sm:block" />

              <div className="flex-1 min-w-0">
                <label className="block text-xs font-semibold text-muted mb-1">Field Name</label>
                <input
                  type="text"
                  value={field.name}
                  onChange={(e) => updateField(field.id, 'name', e.target.value)}
                  placeholder="e.g. Budget"
                  className="crm-saas-input w-full px-3 py-2 border border-solid border-line rounded-lg bg-surface text-ink text-sm box-border"
                />
              </div>

              <div className="w-full sm:w-[150px] shrink-0">
                <label className="block text-xs font-semibold text-muted mb-1">Field Type</label>
                <select
                  value={field.type}
                  onChange={(e) => updateField(field.id, 'type', e.target.value)}
                  className="crm-saas-input w-full px-3 py-2 border border-solid border-line rounded-lg bg-surface text-ink text-sm cursor-pointer box-border"
                >
                  <option value="Text">Short Text</option>
                  <option value="Number">Number</option>
                  <option value="Dropdown">Dropdown</option>
                  <option value="Date">Date</option>
                </select>
              </div>

              <label className="flex items-center gap-2 sm:mt-5 cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={field.required}
                  onChange={(e) => updateField(field.id, 'required', e.target.checked)}
                  className="cursor-pointer w-4 h-4 border border-solid border-line-strong rounded"
                />
                <span className="text-[0.85rem] text-ink font-medium">Required</span>
              </label>

              <button
                type="button"
                onClick={() => handleRemoveField(field.id)}
                aria-label="Remove custom field"
                className="bg-transparent border-0 cursor-pointer p-2 text-rose-500 hover:bg-rose-500/15 sm:mt-5 flex items-center justify-center rounded-lg transition-colors self-end sm:self-auto"
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}

          {fields.length === 0 && (
            <div className="text-center p-8 text-muted text-sm bg-raised rounded-xl border border-dashed border-line-strong">
              No custom fields added yet. Click &quot;Add Custom Field&quot; to create one.
            </div>
          )}
        </div>

        <div className="flex justify-end mt-8 border-0 border-t border-solid border-line pt-6">
          <button
            type="button"
            onClick={handleSave}
            disabled={loading}
            className="crm-saas-btn-primary border-0 px-8 py-3 rounded-xl cursor-pointer disabled:cursor-not-allowed font-semibold text-[0.95rem] flex items-center gap-2 disabled:opacity-70"
          >
            <Save size={18} />
            {loading ? 'Saving...' : 'Save Form Schema'}
          </button>
        </div>
      </div>
    </div>
  );
}
