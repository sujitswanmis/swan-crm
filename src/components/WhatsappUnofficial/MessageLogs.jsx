import React from 'react';

export default function MessageLogs({ userId, isAdmin }) {
  return (
    <div className="card flex-1 p-4 md:p-8 overflow-y-auto">
      <h2 className="m-0 mb-1.5 text-[16px] md:text-xl font-bold">Message Logs</h2>
      <p className="m-0 text-[13px] md:text-sm text-muted">View webhook events and send logs here.</p>
    </div>
  );
}
