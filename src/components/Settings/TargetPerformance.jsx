import React, { useState } from 'react';
import { Target, Trophy, Save, User } from 'lucide-react';

export default function TargetPerformance() {
  const [loading, setLoading] = useState(false);
  const [targets, setTargets] = useState([
    { id: 1, name: 'Sagar Rajput', target: 50, closed: 12 },
    { id: 2, name: 'Tanu Sharma', target: 40, closed: 35 },
    { id: 3, name: 'Monika', target: 30, closed: 30 }
  ]);

  const handleTargetChange = (id, newTarget) => {
    setTargets(targets.map(t => t.id === id ? { ...t, target: parseInt(newTarget) || 0 } : t));
  };

  const handleSave = () => {
    setLoading(true);
    setTimeout(() => setLoading(false), 1000);
  };

  return (
    <div data-settings-page="" className="min-w-0 w-full box-border">
      <div className="mb-4 md:mb-8">
        <h2 className="m-0 text-ink flex items-center gap-3 text-base md:text-xl font-bold tracking-tight">
          <Target size={24} className="text-accent shrink-0" />
          Targets & Performance Metrics
        </h2>
        <p className="hidden md:block m-0 mt-1 text-sm text-muted">
          Set monthly lead closure targets for your sales team.
        </p>
      </div>

      <div className="flex flex-col gap-4 md:gap-6">
        {/* Targets Setup */}
        <div className="crm-saas-card p-3 md:p-6 rounded-2xl border border-solid border-line bg-surface">
          <div className="flex items-center gap-3 mb-4">
            <Trophy size={20} className="text-amber-500 shrink-0" />
            <h3 className="m-0 text-[0.95rem] md:text-[1.1rem] font-semibold text-ink">
              Monthly Goals (Current Month)
            </h3>
          </div>

          <div className="flex flex-col gap-3 md:gap-4">
            {targets.map((employee) => {
              const progress = Math.min(100, Math.round((employee.closed / employee.target) * 100)) || 0;
              const isGoalMet = employee.closed >= employee.target;

              return (
                <div
                  className="crm-saas-card crm-saas-card-interactive p-3 md:p-4 bg-surface border border-solid border-line rounded-2xl"
                  key={employee.id}
                >
                  <div
                    data-panel-toolbar=""
                    className="flex flex-wrap items-center justify-between gap-3 mb-4"
                  >
                    <div className="flex items-center gap-3 text-ink font-semibold text-sm">
                      <div className="w-8 h-8 rounded-full bg-indigo-500/15 flex items-center justify-center text-accent shrink-0">
                        <User size={16} />
                      </div>
                      {employee.name}
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-[0.85rem] text-muted">Target:</div>
                      <input
                        className="crm-saas-input w-[84px] p-2 border border-solid border-line rounded-xl bg-raised text-ink text-center text-sm font-medium tabular-nums"
                        type="number"
                        value={employee.target}
                        onChange={(e) => handleTargetChange(employee.id, e.target.value)}
                      />
                    </div>
                  </div>

                  <div>
                    <div
                      data-panel-toolbar=""
                      className="flex justify-between text-xs text-muted mb-1.5 tabular-nums"
                    >
                      <span>Closed: {employee.closed} / {employee.target}</span>
                      <span
                        className={
                          isGoalMet
                            ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                            : 'text-ink font-medium'
                        }
                      >
                        {progress}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-raised border border-solid border-line rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isGoalMet ? 'bg-emerald-500' : 'bg-accent'
                        }`}
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end mt-2">
          <button
            type="button"
            className="crm-saas-btn-primary w-full sm:w-auto justify-center border-0 px-8 py-3 rounded-xl cursor-pointer disabled:cursor-not-allowed font-semibold text-[0.95rem] flex items-center gap-2 disabled:opacity-70"
            onClick={handleSave}
            disabled={loading}
          >
            <Save size={18} />
            {loading ? 'Saving...' : 'Save Targets'}
          </button>
        </div>
      </div>
    </div>
  );
}
