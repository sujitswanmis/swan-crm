import React, { useState, useEffect } from 'react';
import { Save, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';

export default function PageNavigationConfig() {
  const [settings, setSettings] = useState({
    pageNumberingJump: 7,
    defaultPageSize: '15',
    availablePageSizes: '3, 5, 10, 15, 20, 50, 100'
  });
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null); // 'success' | 'error' | null
  const [statusMessage, setStatusMessage] = useState('');

  // Load settings on mount from API + LocalStorage fallback
  useEffect(() => {
    let isMounted = true;
    
    // First load from localStorage for instant display
    try {
      const cached = localStorage.getItem('crmPageNavSettings');
      if (cached) {
        setSettings(prev => ({ ...prev, ...JSON.parse(cached) }));
      }
    } catch (e) {}

    // Then fetch from database via API
    fetch('/api/settings/page-navigation')
      .then(res => res.json())
      .then(data => {
        if (isMounted && data?.settings) {
          setSettings(prev => ({
            ...prev,
            pageNumberingJump: data.settings.pageNumberingJump ?? 7,
            defaultPageSize: String(data.settings.defaultPageSize ?? '15'),
            availablePageSizes: data.settings.availablePageSizes ?? '3, 5, 10, 15, 20, 50, 100'
          }));
          localStorage.setItem('crmPageNavSettings', JSON.stringify(data.settings));
        }
      })
      .catch(err => {
        console.error('Failed to load page navigation settings from server:', err);
      })
      .finally(() => {
        if (isMounted) setIsLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  const handleChange = (e) => {
    const { name, value } = e.target;
    if (name === 'pageNumberingJump') {
      const parsed = parseInt(value, 10);
      setSettings(prev => ({ ...prev, [name]: isNaN(parsed) ? '' : parsed }));
    } else {
      setSettings(prev => ({ ...prev, [name]: value }));
    }
    setSaveStatus(null);
  };

  const handleSave = async () => {
    setIsSaving(true);
    setSaveStatus(null);

    let size = settings.defaultPageSize;
    if (String(size).toLowerCase() !== 'all') {
      size = parseInt(size, 10);
      if (isNaN(size) || size < 1) size = 15;
    } else {
      size = 'All';
    }

    const finalSettings = {
      pageNumberingJump: settings.pageNumberingJump || 7,
      defaultPageSize: size,
      availablePageSizes: settings.availablePageSizes || '3, 5, 10, 15, 20, 50, 100'
    };

    setSettings(prev => ({ ...prev, ...finalSettings }));

    // 1. Save to LocalStorage immediately
    try {
      localStorage.setItem('crmPageNavSettings', JSON.stringify(finalSettings));
      
      const crmConfigRaw = localStorage.getItem('crm_config');
      const crmConfig = crmConfigRaw ? JSON.parse(crmConfigRaw) : {};
      crmConfig.pageNavSettings = finalSettings;
      localStorage.setItem('crm_config', JSON.stringify(crmConfig));
    } catch (e) {
      console.error('LocalStorage write error:', e);
    }

    // 2. Dispatch global events so open tables update live
    window.dispatchEvent(new Event('crm_page_nav_updated'));
    window.dispatchEvent(new Event('crm_config_updated'));

    // 3. Save to Database via API
    try {
      const res = await fetch('/api/settings/page-navigation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(finalSettings)
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || 'Server returned an error');
      }

      setSaveStatus('success');
      setStatusMessage('Settings saved permanently to database & applied!');
    } catch (err) {
      console.error('Error saving settings to server:', err);
      setSaveStatus('warning');
      setStatusMessage('Saved to browser locally. Server sync failed: ' + err.message);
    } finally {
      setIsSaving(false);
      setTimeout(() => {
        setSaveStatus(null);
      }, 5000);
    }
  };

  return (
    <div className="w-full min-w-0">
      <div className="mb-4">
        <h2 className="text-lg font-bold m-0">Page navigation settings</h2>
        <p className="mt-1 mb-0 text-sm text-muted">Choose how records and page numbers appear in CRM tables.</p>
      </div>
      <div className="crm-saas-card p-4 sm:p-6 mb-4 flex flex-col gap-5">
        <div className="grid gap-2">
          <label htmlFor="master-jump" className="text-sm font-semibold">Page numbering jump</label>
          <p className="m-0 text-sm text-muted">A jump of 3 shows up to three page numbers on each side of the current page.</p>
          <input id="master-jump" type="number" name="pageNumberingJump" min="1" max="15"
            value={settings.pageNumberingJump} onChange={handleChange} className="crm-saas-input w-36 px-3 py-2" />
        </div>
        <div className="grid gap-2">
          <label htmlFor="master-sizes" className="text-sm font-semibold">Available page sizes</label>
          <p className="m-0 text-sm text-muted">Separate sizes with commas. The dropdown includes All automatically.</p>
          <input id="master-sizes" type="text" name="availablePageSizes" value={settings.availablePageSizes}
            onChange={handleChange} placeholder="3, 5, 10, 15, 20, 50, 100" className="crm-saas-input w-full max-w-md px-3 py-2" />
        </div>
        <div className="grid gap-2">
          <label htmlFor="master-default-size" className="text-sm font-semibold">Default records per page</label>
          <p className="m-0 text-sm text-muted">Enter a page size or All for the initial table view.</p>
          <input id="master-default-size" type="text" name="defaultPageSize" value={settings.defaultPageSize}
            onChange={handleChange} placeholder="15, 50, or All" className="crm-saas-input w-36 px-3 py-2" />
        </div>
      </div>

      <div className="flex items-center gap-4 flex-wrap">
        <button 
          onClick={handleSave}
          disabled={isSaving}
          className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-4 py-2.5 text-sm cursor-pointer disabled:cursor-wait"
        >
          {isSaving ? <Loader2 size={18} className="spin" /> : <Save size={18} />} 
          {isSaving ? 'Saving to Database...' : 'Save Settings'}
        </button>

        {saveStatus === 'success' && (
          <span className="text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1.5 text-sm font-semibold">
            <CheckCircle2 size={18} /> {statusMessage}
          </span>
        )}

        {saveStatus === 'warning' && (
          <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1.5 text-sm font-medium">
            <AlertCircle size={18} /> {statusMessage}
          </span>
        )}
      </div>

    </div>
  );
}
