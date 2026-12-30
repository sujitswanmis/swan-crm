import React, { useState, useEffect } from 'react';
import { getInstances } from '@/app/actions/whatsappUnofficialDb';
import { Smartphone, CheckCircle, AlertTriangle, LogOut, XCircle, RefreshCw } from 'lucide-react';
import { ExecutiveKpiCard } from '@/components/common/ExecutiveKpiCard';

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

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 lux-stagger">
        <ExecutiveKpiCard
          label="Total Instances"
          value={metrics.total}
          icon={Smartphone}
          tone="blue"
        />
        <ExecutiveKpiCard
          label="Connected"
          value={metrics.connected}
          icon={CheckCircle}
          tone="emerald"
        />
        <ExecutiveKpiCard
          label="QR Required"
          value={metrics.qrRequired}
          icon={AlertTriangle}
          tone="amber"
        />
        <ExecutiveKpiCard
          label="Logged Out"
          value={metrics.loggedOut}
          icon={LogOut}
          tone="slate"
        />
        <ExecutiveKpiCard
          label="Failed"
          value={metrics.failed}
          icon={XCircle}
          tone={metrics.failed > 0 ? 'rose' : 'slate'}
        />
      </div>
    </div>
  );
}
