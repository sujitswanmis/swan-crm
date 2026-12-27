import React, { useState, useEffect } from 'react';
import { getInstances } from '@/app/actions/whatsappUnofficialDb';
import { Smartphone, CheckCircle, AlertTriangle, LogOut, XCircle, RefreshCw } from 'lucide-react';

export default function Dashboard({ userId, isAdmin }) {
  const [metrics, setMetrics] = useState({ total: 0, connected: 0, qrRequired: 0, loggedOut: 0, failed: 0 });
  const [loading, setLoading] = useState(true);

  const fetchMetrics = async () => {
    setLoading(true);
    const { success, data } = await getInstances();
    if (success && data) {
      let total = data.length;
      let connected = 0, qrRequired = 0, loggedOut = 0, failed = 0;
      data.forEach(inst => {
        if (inst.status === 'CONNECTED') connected++;
        else if (inst.status === 'QR_REQUIRED' || inst.status === 'QR_PENDING') qrRequired++;
        else if (inst.status === 'LOGGED_OUT') loggedOut++;
        else if (inst.status === 'FAILED') failed++;
      });
      setMetrics({ total, connected, qrRequired, loggedOut, failed });
    }
    setLoading(false);
  };

  useEffect(() => {
    fetchMetrics();
    const interval = setInterval(fetchMetrics, 30000); // refresh every 30s
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex-1 p-3.5 sm:p-8 overflow-y-auto">
      <div className="flex justify-between items-center flex-wrap gap-3 mb-4 sm:mb-7">
        <h2 className="m-0 text-[16px] md:text-xl font-bold text-ink">WhatsApp Dashboard</h2>
        <button type="button" onClick={fetchMetrics} className="btn-secondary flex gap-2 items-center cursor-pointer text-[13px] md:text-[14px]">
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> <span>Refresh</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-5 lux-stagger">
        
        <div style={{ borderLeft: '4px solid #3b82f6' }} className="card p-4 sm:p-5 flex items-center gap-3 sm:gap-4">
          <div className="p-3 sm:p-3.5 bg-blue-500/10 text-blue-500 rounded-xl shrink-0">
            <Smartphone size={24} />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-xl sm:text-2xl font-bold text-ink tabular-nums">{metrics.total}</h3>
            <p className="m-0 text-muted text-[12px] sm:text-[13px]">Total Instances</p>
          </div>
        </div>

        <div style={{ borderLeft: '4px solid #10b981' }} className="card p-4 sm:p-5 flex items-center gap-3 sm:gap-4">
          <div className="p-3 sm:p-3.5 bg-emerald-500/10 text-emerald-500 rounded-xl shrink-0">
            <CheckCircle size={24} />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-xl sm:text-2xl font-bold text-ink tabular-nums">{metrics.connected}</h3>
            <p className="m-0 text-muted text-[12px] sm:text-[13px]">Connected</p>
          </div>
        </div>

        <div style={{ borderLeft: '4px solid #f59e0b' }} className="card p-4 sm:p-5 flex items-center gap-3 sm:gap-4">
          <div className="p-3 sm:p-3.5 bg-amber-500/10 text-amber-500 rounded-xl shrink-0">
            <AlertTriangle size={24} />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-xl sm:text-2xl font-bold text-ink tabular-nums">{metrics.qrRequired}</h3>
            <p className="m-0 text-muted text-[12px] sm:text-[13px]">QR Required</p>
          </div>
        </div>

        <div style={{ borderLeft: '4px solid #6b7280' }} className="card p-4 sm:p-5 flex items-center gap-3 sm:gap-4">
          <div className="p-3 sm:p-3.5 bg-slate-500/10 text-muted rounded-xl shrink-0">
            <LogOut size={24} />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-xl sm:text-2xl font-bold text-ink tabular-nums">{metrics.loggedOut}</h3>
            <p className="m-0 text-muted text-[12px] sm:text-[13px]">Logged Out</p>
          </div>
        </div>

        <div style={{ borderLeft: '4px solid #ef4444' }} className="card p-4 sm:p-5 flex items-center gap-3 sm:gap-4">
          <div className="p-3 sm:p-3.5 bg-red-500/10 text-red-500 rounded-xl shrink-0">
            <XCircle size={24} />
          </div>
          <div className="min-w-0">
            <h3 className="m-0 text-xl sm:text-2xl font-bold text-ink tabular-nums">{metrics.failed}</h3>
            <p className="m-0 text-muted text-[12px] sm:text-[13px]">Failed</p>
          </div>
        </div>

      </div>
    </div>
  );
}
