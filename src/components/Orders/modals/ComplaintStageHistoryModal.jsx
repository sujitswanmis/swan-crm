'use client';

import React from 'react';
import { X, Clock, CheckCircle2, User, Wrench, Shield, Star, AlertTriangle, ArrowRight } from 'lucide-react';

function formatIST(isoDate) {
  if (!isoDate) return '-';
  try {
    const d = new Date(isoDate);
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    }).format(d);
  } catch (_) {
    return String(isoDate).slice(0, 16);
  }
}

export default function ComplaintStageHistoryModal({
  isOpen,
  onClose,
  ticket
}) {
  if (!isOpen || !ticket) return null;

  const history = Array.isArray(ticket.stage_history) ? ticket.stage_history : [];

  return (
    <div className="crm-saas-modal-backdrop z-[9999]">
      <div className="crm-saas-modal w-full max-w-[620px] max-h-[85vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-0 border-b border-solid border-line flex justify-between items-center bg-raised">
          <div className="flex items-center gap-2.5">
            <div className="w-[34px] h-[34px] rounded-lg bg-blue-500/15 flex items-center justify-center text-blue-500 shrink-0">
              <Clock size={18} />
            </div>
            <div>
              <h3 className="m-0 text-base font-extrabold text-ink">
                Complaint Stage Audit History (IST)
              </h3>
              <p className="m-0 text-[0.74rem] text-muted tabular-nums">
                Ticket #{ticket.ticket_number} — {ticket.customer_name || ticket.party?.firm_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer p-1.5 rounded-lg hover:bg-surface transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Timeline Body */}
        <div className="overflow-y-auto p-3 flex flex-col gap-2">
          {history.length === 0 ? (
            <div className="text-center py-10 px-4 text-muted">
              <Clock size={32} className="mx-auto mb-2 opacity-40" />
              <p className="m-0 mb-1 text-[0.85rem]">No stage transition history recorded yet.</p>
              <span className="text-[0.74rem] tabular-nums">Created on: {formatIST(ticket.created_at)}</span>
            </div>
          ) : (
            <div className="flex flex-col relative">
              {/* Vertical line indicator */}
              <div className="absolute top-3 bottom-3 left-[17px] w-0.5 bg-line z-[1]" />

              {history.map((item, idx) => (
                <div key={idx} className="flex gap-3 mb-3 relative z-[2]">
                  <div
                    className="w-[34px] h-[34px] rounded-full border-2 border-solid flex items-center justify-center text-[0.72rem] font-extrabold shrink-0 tabular-nums"
                    style={{
                      background: item.stage_color ? `${item.stage_color}25` : 'rgba(59, 130, 246, 0.2)',
                      borderColor: item.stage_color || '#3b82f6',
                      color: item.stage_color || '#3b82f6'
                    }}
                  >
                    {item.stage_id || `C0${idx + 1}`}
                  </div>

                  <div className="flex-1 bg-raised border border-solid border-line rounded-lg px-4 py-3">
                    <div className="flex justify-between items-center mb-1.5 flex-wrap gap-1.5">
                      <strong className="text-[0.86rem] text-ink">
                        {item.stage_name || item.stage_id}
                      </strong>
                      <span className="text-[0.72rem] text-muted flex items-center gap-1 tabular-nums">
                        <Clock size={12} />
                        {formatIST(item.executed_at || item.timestamp)}
                      </span>
                    </div>

                    <div className="text-[0.75rem] text-muted mb-1.5">
                      Updated by: <strong className="text-ink">{item.executed_by || 'Operations'}</strong>
                    </div>

                    {item.notes && (
                      <div className="text-[0.78rem] text-ink bg-surface px-2.5 py-2 rounded-md border border-solid border-line">
                        {item.notes}
                      </div>
                    )}

                    {/* Metadata chips */}
                    {item.metadata && Object.keys(item.metadata).length > 0 && (
                      <div className="flex flex-wrap gap-1.5 mt-2">
                        {item.metadata.technician_name && (
                          <span className="text-[0.7rem] bg-violet-500/15 text-violet-500 px-2 py-0.5 rounded border border-solid border-violet-500/30 tabular-nums">
                            🧑‍🔧 Tech: {item.metadata.technician_name} ({item.metadata.technician_phone})
                          </span>
                        )}
                        {item.metadata.scheduled_visit_date && (
                          <span className="text-[0.7rem] bg-blue-500/15 text-blue-500 px-2 py-0.5 rounded border border-solid border-blue-500/30 tabular-nums">
                            📅 Visit: {item.metadata.scheduled_visit_date}
                          </span>
                        )}
                        {item.metadata.job_card_no && (
                          <span className="text-[0.7rem] bg-amber-500/15 text-amber-500 px-2 py-0.5 rounded border border-solid border-amber-500/30 tabular-nums">
                            📋 Job Card #{item.metadata.job_card_no}
                          </span>
                        )}
                        {item.metadata.action_taken_type && (
                          <span className="text-[0.7rem] bg-emerald-500/15 text-emerald-500 px-2 py-0.5 rounded border border-solid border-emerald-500/30">
                            ✓ {item.metadata.action_taken_type}
                          </span>
                        )}
                        {item.metadata.customer_rating && (
                          <span className="text-[0.7rem] bg-amber-500/15 text-amber-500 px-2 py-0.5 rounded border border-solid border-amber-500/40 tabular-nums">
                            ★ {item.metadata.customer_rating}/5 CSAT
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-0 border-t border-solid border-line flex justify-end bg-raised">
          <button
            type="button"
            onClick={onClose}
            className="crm-saas-btn-secondary border border-solid border-line-strong px-4 py-2 text-[0.82rem] cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
