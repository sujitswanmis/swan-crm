import React from 'react';
import styles from './WorkspaceSkeleton.module.css';

/**
 * Context-aware Skeleton Screens tailored to specific page designs & module layouts.
 * Supported variants:
 * - 'table' | 'leads' | 'report' | 'party' | 'team': Full tabular view with filters & pagination
 * - 'form' | 'registration': Structured multi-section form with labeled inputs & action buttons
 * - 'analytics' | 'dashboard': KPI metric cards, comparative bar charts, donut chart & summaries
 * - 'chat' | 'whatsapp' | 'ai': Split 2-column messaging interface with contact list & chat thread
 * - 'callcenter' | 'dialer': Agent status ribbon, keypad dialer card & recent call history
 * - 'attendance': Clock banner with punch in/out button, KPI stats & attendance calendar
 * - 'settings': Vertical sidebar menu & card-based settings configuration rows with toggle switches
 * - 'checklist' | 'delegation': Stage/period tabs, progress indicator bar & task item cards
 */
export default function WorkspaceSkeleton({ variant = 'default' }) {
  // Normalize variant string
  const v = (variant || 'default').toLowerCase();

  // 1. FORM VARIANT (Client Registration & Entry Forms)
  if (v === 'form' || v === 'registration') {
    return (
      <div className={styles.root} role="status" aria-label="Loading form" aria-live="polite">
        <span className={styles.srOnly}>Loading registration form</span>
        <div className={styles.heading}>
          <div className={`${styles.shimmer} ${styles.title} w-72!`} />
          <div className={`${styles.shimmer} ${styles.action} w-32!`} />
        </div>
        <div className={styles.formContainer}>
          {/* Section 1: Basic & Contact Details */}
          <div className={styles.formCard}>
            <div className={`${styles.shimmer} ${styles.formSectionTitle}`} />
            <div className={styles.formGrid3}>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
            </div>
            <div className={styles.formGrid3}>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
            </div>
          </div>

          {/* Section 2: Address & Business Requirements */}
          <div className={styles.formCard}>
            <div className={`${styles.shimmer} ${styles.formSectionTitle} w-64!`} />
            <div className={styles.formGrid2}>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
              <div className={styles.formField}>
                <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                <div className={`${styles.shimmer} ${styles.fieldInput}`} />
              </div>
            </div>
            <div className={styles.formField}>
              <div className={`${styles.shimmer} ${styles.fieldLabel} w-1/4!`} />
              <div className={`${styles.shimmer} ${styles.fieldTextarea}`} />
            </div>
            <div className={styles.formActions}>
              <div className={`${styles.shimmer} ${styles.action} w-[6.5rem]!`} />
              <div className={`${styles.shimmer} ${styles.action} w-36!`} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. ANALYTICS / DASHBOARD VARIANT
  if (v === 'analytics' || v === 'dashboard') {
    return (
      <div className={styles.root} role="status" aria-label="Loading analytics dashboard" aria-live="polite">
        <span className={styles.srOnly}>Loading analytics dashboard</span>
        <div className={styles.heading}>
          <div className={`${styles.shimmer} ${styles.title} w-60!`} />
          <div className="flex gap-3">
            <div className={`${styles.shimmer} ${styles.filter}`} />
            <div className={`${styles.shimmer} ${styles.action}`} />
          </div>
        </div>

        {/* 4 Metric KPI Cards */}
        <div className={styles.kpiGrid4}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div className={`${styles.card} ${styles.kpiCard}`} key={i}>
              <div className={styles.kpiHeader}>
                <div className={`${styles.shimmer} ${styles.kpiLabel}`} />
                <div className={`${styles.shimmer} ${styles.kpiIcon}`} />
              </div>
              <div className={`${styles.shimmer} ${styles.kpiValue}`} />
              <div className={`${styles.shimmer} ${styles.kpiTrend}`} />
            </div>
          ))}
        </div>

        {/* Charts Grid: Left Bar Chart, Right Donut */}
        <div className={styles.chartsGrid}>
          <div className={`${styles.card} ${styles.chartCard}`}>
            <div className={`${styles.shimmer} ${styles.chartTitle}`} />
            <div className={styles.chartBars}>
              {[50, 75, 40, 90, 65, 80, 55, 95, 70, 85].map((h, i) => (
                <div
                  key={i}
                  className={`${styles.shimmer} ${styles.chartBar}`}
                  style={{ height: `${h}%` }}
                />
              ))}
            </div>
          </div>
          <div className={`${styles.card} ${styles.chartCard}`}>
            <div className={`${styles.shimmer} ${styles.chartTitle} w-36!`} />
            <div className={styles.donutContainer}>
              <div className={`${styles.shimmer} ${styles.chartDonut}`} />
              <div className={styles.donutLegend}>
                <div className={`${styles.shimmer} ${styles.legendItem}`} />
                <div className={`${styles.shimmer} ${styles.legendItem}`} />
                <div className={`${styles.shimmer} ${styles.legendItem}`} />
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Summary Table */}
        <div className={styles.table}>
          <div className={`${styles.shimmer} ${styles.tableHead}`} />
          {Array.from({ length: 4 }).map((_, i) => (
            <div className={styles.row} key={i}>
              <div className={`${styles.shimmer} ${styles.cellWide}`} />
              <div className={`${styles.shimmer} ${styles.cell}`} />
              <div className={`${styles.shimmer} ${styles.cell}`} />
              <div className={`${styles.shimmer} ${styles.cellShort}`} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 3. CHAT / MESSAGING VARIANT (WhatsApp Official, Unofficial, AI Chat)
  if (v === 'chat' || v === 'whatsapp' || v === 'ai') {
    return (
      <div className={styles.root} role="status" aria-label="Loading chat module" aria-live="polite">
        <span className={styles.srOnly}>Loading chat workspace</span>
        <div className={styles.chatContainer}>
          {/* Left Conversation List */}
          <div className={styles.chatSidebar}>
            <div className={`${styles.shimmer} ${styles.chatSearch}`} />
            <div className={styles.chatList}>
              {Array.from({ length: 7 }).map((_, i) => (
                <div className={styles.chatListItem} key={i}>
                  <div className={`${styles.shimmer} ${styles.chatAvatar}`} />
                  <div className={styles.chatMeta}>
                    <div className={`${styles.shimmer} ${styles.chatName}`} />
                    <div className={`${styles.shimmer} ${styles.chatPreview}`} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Active Chat Workspace */}
          <div className={styles.chatMain}>
            <div className={styles.chatHeader}>
              <div className={`${styles.shimmer} ${styles.chatAvatar} w-10! h-10!`} />
              <div className={styles.chatHeaderMeta}>
                <div className={`${styles.shimmer} ${styles.chatHeaderName}`} />
                <div className={`${styles.shimmer} ${styles.chatHeaderStatus}`} />
              </div>
            </div>
            <div className={styles.chatFeed}>
              <div className={`${styles.shimmer} ${styles.chatBubbleLeft}`} />
              <div className={`${styles.shimmer} ${styles.chatBubbleRight}`} />
              <div className={`${styles.shimmer} ${styles.chatBubbleLeft} h-[4.5rem]!`} />
              <div className={`${styles.shimmer} ${styles.chatBubbleRight} h-10!`} />
              <div className={`${styles.shimmer} ${styles.chatBubbleLeft} h-12!`} />
            </div>
            <div className={styles.chatInputBar}>
              <div className={`${styles.shimmer} ${styles.chatInput}`} />
              <div className={`${styles.shimmer} ${styles.chatSendBtn}`} />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 4. CALL CENTER VARIANT
  if (v === 'callcenter' || v === 'dialer') {
    return (
      <div className={styles.root} role="status" aria-label="Loading call center" aria-live="polite">
        <span className={styles.srOnly}>Loading call center</span>
        <div className={styles.ccHeader}>
          <div className="flex items-center gap-4">
            <div className={`${styles.shimmer} ${styles.title} w-52! h-[1.8rem]!`} />
            <div className={`${styles.shimmer} ${styles.ccStatusPill}`} />
          </div>
          <div className={`${styles.shimmer} ${styles.action} w-32!`} />
        </div>
        <div className={styles.ccLayout}>
          {/* Left Column: Virtual Dialer Keypad */}
          <div className={`${styles.card} ${styles.ccDialerCard}`}>
            <div className={`${styles.shimmer} ${styles.ccDisplay}`} />
            <div className={styles.ccKeypad}>
              {Array.from({ length: 12 }).map((_, i) => (
                <div className={`${styles.shimmer} ${styles.ccKey}`} key={i} />
              ))}
            </div>
            <div className={`${styles.shimmer} ${styles.ccCallAction}`} />
          </div>

          {/* Right Column: Live Call Logs */}
          <div className={styles.table}>
            <div className={`${styles.heading} mb-3! p-1!`}>
              <div className={`${styles.shimmer} ${styles.title} w-44! h-[1.6rem]!`} />
              <div className={`${styles.shimmer} ${styles.search} w-60! h-[2.2rem]!`} />
            </div>
            <div className={`${styles.shimmer} ${styles.tableHead}`} />
            {Array.from({ length: 6 }).map((_, i) => (
              <div className={styles.row} key={i}>
                <div className={`${styles.shimmer} ${styles.cellWide}`} />
                <div className={`${styles.shimmer} ${styles.cell}`} />
                <div className={`${styles.shimmer} ${styles.cell}`} />
                <div className={`${styles.shimmer} ${styles.cellShort}`} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 5. ATTENDANCE VARIANT
  if (v === 'attendance') {
    return (
      <div className={styles.root} role="status" aria-label="Loading attendance module" aria-live="polite">
        <span className={styles.srOnly}>Loading attendance workspace</span>
        {/* Top Punch Banner */}
        <div className={styles.attBanner}>
          <div className={styles.punchClockBox}>
            <div className={`${styles.shimmer} ${styles.punchTime}`} />
            <div className={`${styles.shimmer} ${styles.punchDate}`} />
          </div>
          <div className={`${styles.shimmer} ${styles.punchBtn}`} />
        </div>

        {/* 4 Attendance KPI Counters */}
        <div className={styles.kpiGrid4}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div className={`${styles.card} ${styles.kpiCard} min-h-[6.5rem]!`} key={i}>
              <div className={`${styles.shimmer} ${styles.kpiLabel} w-[60%]!`} />
              <div className={`${styles.shimmer} ${styles.kpiValue} w-[45%]!`} />
            </div>
          ))}
        </div>

        {/* Monthly Attendance Records Grid */}
        <div className={styles.table}>
          <div className={`${styles.shimmer} ${styles.tableHead}`} />
          {Array.from({ length: 7 }).map((_, i) => (
            <div className={styles.row} key={i}>
              <div className={`${styles.shimmer} ${styles.cellWide}`} />
              <div className={`${styles.shimmer} ${styles.cell}`} />
              <div className={`${styles.shimmer} ${styles.cell}`} />
              <div className={`${styles.shimmer} ${styles.cellShort}`} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 6. SETTINGS VARIANT
  if (v === 'settings') {
    return (
      <div className={styles.root} role="status" aria-label="Loading settings" aria-live="polite">
        <span className={styles.srOnly}>Loading settings</span>
        <div className={styles.heading}>
          <div className={`${styles.shimmer} ${styles.title} w-56!`} />
          <div className={`${styles.shimmer} ${styles.action} w-28!`} />
        </div>
        <div className={styles.settingsLayout}>
          {/* Vertical Menu Sidebar */}
          <div className={styles.settingsSidebar}>
            {Array.from({ length: 8 }).map((_, i) => (
              <div className={styles.settingsMenuItem} key={i}>
                <div className={`${styles.shimmer} ${styles.settingsMenuIcon}`} />
                <div className={`${styles.shimmer} ${styles.settingsMenuText}`} />
              </div>
            ))}
          </div>

          {/* Right Configuration Cards */}
          <div className={styles.settingsContent}>
            <div className={styles.settingsCard}>
              <div className={`${styles.shimmer} ${styles.formSectionTitle}`} />
              {Array.from({ length: 3 }).map((_, i) => (
                <div className={styles.settingsRow} key={i}>
                  <div className={styles.settingsRowMeta}>
                    <div className={`${styles.shimmer} ${styles.settingsRowTitle}`} />
                    <div className={`${styles.shimmer} ${styles.settingsRowDesc}`} />
                  </div>
                  <div className={`${styles.shimmer} ${styles.settingsToggle}`} />
                </div>
              ))}
            </div>
            <div className={styles.settingsCard}>
              <div className={`${styles.shimmer} ${styles.formSectionTitle} w-40!`} />
              <div className={styles.formGrid2}>
                <div className={styles.formField}>
                  <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                  <div className={`${styles.shimmer} ${styles.fieldInput}`} />
                </div>
                <div className={styles.formField}>
                  <div className={`${styles.shimmer} ${styles.fieldLabel}`} />
                  <div className={`${styles.shimmer} ${styles.fieldInput}`} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 7. CHECKLIST & DELEGATION VARIANT
  if (v === 'checklist' || v === 'delegation') {
    return (
      <div className={styles.root} role="status" aria-label="Loading checklist" aria-live="polite">
        <span className={styles.srOnly}>Loading task checklist</span>
        <div className={styles.heading}>
          <div className={`${styles.shimmer} ${styles.title} w-60!`} />
          <div className={`${styles.shimmer} ${styles.action} w-36!`} />
        </div>

        {/* Stage / Period Filter Tabs */}
        <div className={styles.tabsBar}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div className={`${styles.shimmer} ${styles.tabItem}`} key={i} />
          ))}
        </div>

        {/* Progress Bar Card */}
        <div className={styles.progressCard}>
          <div className="flex justify-between">
            <div className={`${styles.shimmer} w-32 h-4`} />
            <div className={`${styles.shimmer} w-12 h-4`} />
          </div>
          <div className={`${styles.shimmer} ${styles.progressBar}`} />
        </div>

        {/* Task Items List */}
        <div className={styles.taskList}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div className={styles.taskItem} key={i}>
              <div className={`${styles.shimmer} ${styles.taskCheck}`} />
              <div className={styles.taskBody}>
                <div className={`${styles.shimmer} ${styles.taskTitle}`} />
                <div className={styles.taskMeta}>
                  <div className={`${styles.shimmer} ${styles.taskTag}`} />
                  <div className={`${styles.shimmer} ${styles.taskTag} w-[5.5rem]!`} />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 8. TABLE VARIANT (Default for LeadTable, Party Master, Teams, Users, Reports)
  return (
    <div className={styles.root} role="status" aria-label="Loading table content" aria-live="polite">
      <span className={styles.srOnly}>Loading table content</span>
      <div className={styles.heading}>
        <div className={`${styles.shimmer} ${styles.title}`} />
        <div className={`${styles.shimmer} ${styles.action}`} />
      </div>
      <div className={styles.filters}>
        <div className={`${styles.shimmer} ${styles.search}`} />
        <div className={`${styles.shimmer} ${styles.filter}`} />
        <div className={`${styles.shimmer} ${styles.filter}`} />
        <div className={`${styles.shimmer} ${styles.filter}`} />
      </div>
      <div className={styles.table}>
        <div className={`${styles.shimmer} ${styles.tableHead}`} />
        {Array.from({ length: 8 }).map((_, index) => (
          <div className={styles.row} key={index}>
            <div className={`${styles.shimmer} ${styles.cellWide}`} />
            <div className={`${styles.shimmer} ${styles.cell}`} />
            <div className={`${styles.shimmer} ${styles.cell}`} />
            <div className={`${styles.shimmer} ${styles.cellShort}`} />
          </div>
        ))}
      </div>
      <div className={styles.paginationBar}>
        <div className={`${styles.shimmer} w-32 h-[1.2rem]`} />
        <div className={styles.pagePills}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div className={`${styles.shimmer} ${styles.pagePill}`} key={i} />
          ))}
        </div>
      </div>
    </div>
  );
}
