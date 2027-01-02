// Operations, HR, Finance, Comms, Settings & Master Admin User Guide Data (21 Modules)
// Covers: HR & Payroll (3), Finance & Purchase (3), Operations & Workflows (2),
//         Communication Center (5), User Mgmt & Settings (3), Master Admin Only (5)

export const OPS_GUIDE_MODULES = [
  // ===================== HR & PAYROLL (3) =====================
  {
    id: 'recruiter',
    categoryId: 'hr',
    path: '/recruiter',
    iconName: 'Users',
    masterAdminOnly: false,
    badge: { en: '15 Tabs · S00–S12', hi: '15 Tabs · S00–S12' },
    title: { en: 'Recruiter System', hi: 'Recruiter System' },
    tagline: {
      en: 'End-to-end hiring pipeline from requirement intake (S00) and resume screening to LOI, joining, ID mapping and working rating (S12).',
      hi: 'Requirement intake (S00) se resume filter, interview, ED approval, LOI, joining, ID mapping aur working rating (S12) tak.'
    },
    whoUses: {
      en: 'HR Recruiters, Hiring Managers, Executive Directors (ED) and HR Heads.',
      hi: 'HR Recruiters, Hiring Managers, ED aur HR Heads.'
    },
    prerequisites: {
      en: ['Recruiter stages & workload rules configured in Settings > Recruiter Config.', 'Assigned recruiter stages in Roles & Permissions.'],
      hi: ['Settings > Recruiter Config mein stages set hon.', 'User ko relevant recruiter stages assigned hon.']
    },
    steps: [
      {
        title: { en: 'Log vacancy & post JD (S00–S01)', hi: 'Requirement aur JD banayein (S00–S01)' },
        detail: {
          en: 'Receive hiring requests in S00 and prepare/publish job descriptions in S01.',
          hi: 'S00 mein hiring requirement register karein aur S01 mein JD banakar post karein.'
        }
      },
      {
        title: { en: 'Screen, interview & test (S02–S04)', hi: 'Filter, Interview & Test (S02–S04)' },
        detail: {
          en: 'Filter resumes (S02), conduct interviews with notes (S03) and record practical/written test results (S04).',
          hi: 'Resumes filter karein (S02), interview remarks dalen (S03) aur test score save karein (S04).'
        }
      },
      {
        title: { en: 'Approvals, negotiation & LOI (S05–S08)', hi: 'ED Approval se LOI tak (S05–S08)' },
        detail: {
          en: 'Get ED approval (S05), complete salary negotiation (S06), mark Shortlisted (S07) and release LOI (S08).',
          hi: 'ED approval lein (S05), salary negotiate karein (S06), shortlist karein (S07) aur LOI release karein (S08).'
        }
      },
      {
        title: { en: 'Joining, documents & final rating (S09–S12)', hi: 'Joining, Docs & Rating (S09–S12)' },
        detail: {
          en: 'Confirm Joined (S09), collect KYC docs (S10), issue Employee ID & map manager (S11) and track performance rating (S12).',
          hi: 'Joined mark karein (S09), docs collect karein (S10), Employee ID & mapping (S11) aur working rating (S12) update karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Recruiter Dashboard', desc: { en: 'Open positions, pipeline funnel and hiring speed KPIs.', hi: 'Open positions, pipeline funnel aur hiring speed.' } },
      { id: 'all_stages', name: 'Recruiter All Stage', desc: { en: 'Searchable master list across S00–S12.', hi: 'S00–S12 ke sabhi candidates ki master table.' } },
      { id: 's00_s04', name: 'S00–S04 Intake to Test', desc: { en: 'S00 Req, S01 JD Posted, S02 Filtered, S03 Interview, S04 Test Results.', hi: 'Requirement, JD, resume screening, interview aur test.' } },
      { id: 's05_s08', name: 'S05–S08 Approval to LOI', desc: { en: 'S05 ED Approval, S06 Salary Negotiation, S07 Shortlisted, S08 LOI Released.', hi: 'ED approval, salary negotiation, shortlist aur LOI.' } },
      { id: 's09_s12', name: 'S09–S12 Onboarding to Rating', desc: { en: 'S09 Joined, S10 Docs, S11 Emp ID & Mapping, S12 Working Rating.', hi: 'Joining, document collection, Employee ID aur rating.' } }
    ],
    tips: {
      en: [
        'Dashboard and All Stage views require manager access or explicit tab permissions.',
        'Candidates can also submit applications directly via the public /apply form when enabled.'
      ],
      hi: [
        'Dashboard aur All Stage dekhne ke liye manager access ya explicit tab permission zaroori hai.',
        'S09–S11 time par close karne se employee attendance aur payroll mein turant ready ho jaata hai.'
      ]
    },
    relatedIds: ['joining', 'attendance', 'payroll', 'user_management_new']
  },
  {
    id: 'joining',
    categoryId: 'hr',
    path: '/joining',
    iconName: 'CheckCircle',
    masterAdminOnly: false,
    badge: { en: 'Onboarding', hi: 'Joining Flow' },
    title: { en: 'Joining Process', hi: 'Joining Process' },
    tagline: {
      en: 'Structured employee onboarding checklist to verify KYC documents, bank details, department mapping and first-day activation.',
      hi: 'Naye employees ki KYC, bank details, department/manager mapping aur first-day onboarding verify karne ka module.'
    },
    whoUses: {
      en: 'HR Executives, Onboarding Coordinators and HR Managers.',
      hi: 'HR Executives, Onboarding Staff aur HR Managers.'
    },
    prerequisites: {
      en: ['Candidate confirmed from Recruiter System (or manual joining entry).'],
      hi: ['Recruiter System se confirmed candidate (ya manual entry).']
    },
    steps: [
      {
        title: { en: 'Open pending joining record', hi: 'Pending joining entry kholein' },
        detail: {
          en: 'Select the newly joined employee and confirm personal, contact and emergency contact info.',
          hi: 'Naye employee ko open karke personal, contact aur emergency details verify karein.'
        }
      },
      {
        title: { en: 'Verify ID & bank documents', hi: 'KYC aur Bank documents check karein' },
        detail: {
          en: 'Upload/verify Aadhaar, PAN, education certificates, previous experience letters and bank account details.',
          hi: 'Aadhaar, PAN, certificates aur bank details upload/verify karein.'
        }
      },
      {
        title: { en: 'Complete Employee ID & branch mapping', hi: 'Employee ID aur Branch map karein' },
        detail: {
          en: 'Assign official Employee Code, designation, department, reporting manager and joining date.',
          hi: 'Official Employee ID, designation, department, reporting manager aur joining date save karein.'
        }
      },
      {
        title: { en: 'Hand over assets & CRM login', hi: 'Assets aur CRM login issue karein' },
        detail: {
          en: 'Coordinate with IT/Admin to create user access in User Management and issue laptop/SIM via Compliance & Assets.',
          hi: 'User Management mein login banwayein aur Compliance & Assets se laptop/SIM handover karein.'
        }
      }
    ],
    tabs: [
      { id: 'onboarding', name: 'Joining Queue', desc: { en: 'Active onboarding records and document checklists.', hi: 'Pending onboarding entries aur document checklists.' } }
    ],
    tips: {
      en: [
        'Complete bank & PAN verification during joining week so first-month payroll never gets delayed.'
      ],
      hi: [
        'Joining ke pehle hafte mein hi PAN/Bank verify kar lein taaki pehli salary delay na ho.'
      ]
    },
    relatedIds: ['recruiter', 'user_management_new', 'payroll', 'compliance_assets']
  },
  {
    id: 'payroll',
    categoryId: 'hr',
    path: '/payroll',
    iconName: 'IndianRupee',
    masterAdminOnly: false,
    badge: { en: '9 Tabs', hi: '9 Tabs' },
    title: { en: 'Payroll & Salary', hi: 'Payroll & Salary' },
    tagline: {
      en: 'Complete monthly salary processing synced with attendance: CTC structures, loans/advances, gratuity, payslips and bank/statutory exports.',
      hi: 'Attendance se synced monthly salary run — CTC structures, advances/loans, gratuity, payslips aur PF/ESI/bank files.'
    },
    whoUses: {
      en: 'Payroll Admins, HR Heads, Accounts Managers and Directors.',
      hi: 'Payroll Admins, HR Heads, Accounts Managers aur Directors.'
    },
    prerequisites: {
      en: ['Payroll Setup (PF/ESI/PT/bank details) completed.', 'Salary & CTC structures defined for employees.', 'Monthly Attendance approvals locked.'],
      hi: ['Payroll Setup (PF/ESI/PT) complete hona chahiye.', 'Employees ke CTC structures set hon.', 'Monthly attendance approvals clear hon.']
    },
    steps: [
      {
        title: { en: 'Configure Payroll Setup & CTC Structures', hi: 'Setup aur Salary Structures set karein' },
        detail: {
          en: 'Enter company statutory rates in Payroll Setup and assign Basic/HRA/Allowances/PF/ESI in Salary & CTC.',
          hi: 'Payroll Setup mein statutory rules aur Salary & CTC mein har employee ka breakup set karein.'
        }
      },
      {
        title: { en: 'Sync Attendance & check Advances/Loans', hi: 'Attendance sync aur Loans check karein' },
        detail: {
          en: 'Pull final present/LOP days inside Attendance & Approvals and verify active EMI deductions in Advances & Loans.',
          hi: 'Attendance & Approvals se final present/absent sync karein aur Advances & Loans EMI check karein.'
        }
      },
      {
        title: { en: 'Execute Monthly Payroll Run', hi: 'Monthly Payroll Run chalayein' },
        detail: {
          en: 'Select the month, preview net payable amounts, resolve warnings and finalize/lock the payroll run.',
          hi: 'Month chunein, net salary preview check karein, error verify karke payroll lock/finalize karein.'
        }
      },
      {
        title: { en: 'Generate Payslips & Bank/Statutory Files', hi: 'Payslips & Bank file download karein' },
        detail: {
          en: 'Share payslips from Payslips tab and export NEFT bank payout plus PF/ESI/TDS summaries from Bank & Statutory.',
          hi: 'Payslips distribute karein aur Bank & Statutory tab se bank transfer & PF/ESI reports export karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Dashboard', desc: { en: 'Total payroll cost, headcount and monthly trends.', hi: 'Monthly salary cost, headcount aur trends.' } },
      { id: 'attendance_sync', name: 'Attendance & Approvals', desc: { en: 'Sync LOP, paid days and pending approvals.', hi: 'LOP, paid days aur attendance approval sync.' } },
      { id: 'structures', name: 'Salary & CTC', desc: { en: 'Employee salary breakup and revision history.', hi: 'Employee CTC breakup aur increments.' } },
      { id: 'run_payroll', name: 'Monthly Payroll Run', desc: { en: 'Calculate, review and lock monthly salaries.', hi: 'Salary calculate, preview aur finalize karein.' } },
      { id: 'advances_loans', name: 'Advances & Loans', desc: { en: 'Salary advances, loan ledger and monthly EMIs.', hi: 'Advances, loans aur auto EMI deductions.' } },
      { id: 'gratuity_encashment', name: 'Gratuity & Encashment', desc: { en: 'Leave encashment and gratuity calculations.', hi: 'Leave encashment aur gratuity calculation.' } },
      { id: 'payslips', name: 'Payslips', desc: { en: 'Generate, view and share employee salary slips.', hi: 'Employee salary slips generate aur share karein.' } },
      { id: 'bank_statutory', name: 'Bank & Statutory', desc: { en: 'Bank transfer sheet, PF, ESI, PT and TDS exports.', hi: 'Bank payout sheet aur PF/ESI/PT/TDS reports.' } },
      { id: 'setup', name: 'Payroll Setup', desc: { en: 'Company salary cycle, components and statutory rules.', hi: 'Salary cycle, components aur statutory settings.' } }
    ],
    tips: {
      en: [
        'Double-check Attendance & Approvals BEFORE locking a monthly run so LOP deductions are 100% accurate.'
      ],
      hi: [
        'Monthly Payroll lock karne se pehle Attendance & Approvals zaroor double-check karein.'
      ]
    },
    relatedIds: ['attendance', 'joining', 'finance_gst']
  },

  // ===================== FINANCE & PURCHASE (3) =====================
  {
    id: 'finance_gst',
    categoryId: 'finance',
    path: '/finance_gst',
    iconName: 'IndianRupee',
    masterAdminOnly: false,
    badge: { en: '11 Tabs', hi: '11 Tabs' },
    title: { en: 'Billing & GST Book', hi: 'Billing & GST Book' },
    tagline: {
      en: 'GST-ready accounting hub covering Sales Invoices, Credit/Debit Notes, Purchases, Expenses, Payments, Bank Recon, Documents and CA Monthly Reports.',
      hi: 'GST invoices, Credit/Debit notes, Purchase & Expense register, Payments, Bank matching, Documents vault aur CA monthly pack.'
    },
    whoUses: {
      en: 'Accountants, Billing Executives, Finance Managers, CAs and Business Owners.',
      hi: 'Accountants, Billing Staff, Finance Managers, CA aur Business Owners.'
    },
    prerequisites: {
      en: ['GST & Bank Setup filled (company GSTIN, invoice series, bank accounts).', 'Customer/Vendor GST details maintained.'],
      hi: ['GST & Bank Setup (GSTIN, invoice series, bank account) complete ho.', 'Party/Vendor GST details ready hon.']
    },
    steps: [
      {
        title: { en: 'Complete GST & Bank Setup first', hi: 'GST & Bank Setup pehle karein' },
        detail: {
          en: 'Enter legal name, GSTIN, state code, bank details and invoice prefix numbering inside GST & Bank Setup.',
          hi: 'GST & Bank Setup mein company GSTIN, address, bank details aur invoice numbering set karein.'
        }
      },
      {
        title: { en: 'Record Sales, Notes, Purchases & Expenses', hi: 'Sales, Purchase & Expenses darj karein' },
        detail: {
          en: 'Generate GST tax invoices in Sales & Invoices, adjustments in Credit/Debit Notes, vendor bills in Purchase Register and overheads in Expense Register.',
          hi: 'Sales mein invoices banayein, returns ke liye Credit/Debit Notes aur bills/kharchon ke liye Purchase/Expense register use karein.'
        }
      },
      {
        title: { en: 'Log Payments & reconcile bank statements', hi: 'Payments aur Bank Recon match karein' },
        detail: {
          en: 'Record receipts/payouts in Payments and match statement lines inside Bank Reconciliation to spot pending entries.',
          hi: 'Payments tab mein receipts/payouts update karein aur Bank Reconciliation mein statement entries match karein.'
        }
      },
      {
        title: { en: 'Store proofs & export CA Monthly Report', hi: 'Documents save karein aur CA Report nikalein' },
        detail: {
          en: 'Keep bills/PDFs in Documents Vault and export GST-ready summaries each month from CA Monthly Report.',
          hi: 'Bills Documents Vault mein store karein aur har mahine CA Monthly Report se GSTR pack export karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Dashboard', desc: { en: 'Revenue, receivables, payables, GST and cashflow KPIs.', hi: 'Sales, pending dues, GST aur cashflow summary.' } },
      { id: 'sales', name: 'Sales & Invoices', desc: { en: 'GST tax invoices, HSN/SAC and tax calculations.', hi: 'GST tax invoices aur auto tax calculation.' } },
      { id: 'notes', name: 'Credit / Debit Notes', desc: { en: 'Sales returns, price adjustments and credit/debit notes.', hi: 'Returns aur rate adjustment notes.' } },
      { id: 'purchases', name: 'Purchase Register', desc: { en: 'Vendor bills and input GST tracking.', hi: 'Vendor bills aur input tax credit (ITC) tracking.' } },
      { id: 'expenses', name: 'Expense Register', desc: { en: 'Daily business expenses by category and bill proof.', hi: 'Daily kharche category aur bill proof ke saath.' } },
      { id: 'payments', name: 'Payments', desc: { en: 'Customer receipts and vendor payouts ledger.', hi: 'Customer collections aur vendor payments.' } },
      { id: 'parties', name: 'Customers & Vendors', desc: { en: 'Billing address, GSTIN and party balances.', hi: 'Customers/Vendors GSTIN aur pending balance.' } },
      { id: 'bank_recon', name: 'Bank Reconciliation', desc: { en: 'Match bank statements against CRM ledger entries.', hi: 'Bank statement ko ledger entries se match karein.' } },
      { id: 'documents', name: 'Documents Vault', desc: { en: 'Centralized bill copies and financial attachments.', hi: 'Invoices aur bill copies ka safe vault.' } },
      { id: 'ca_report', name: 'CA Monthly Report', desc: { en: 'Exportable monthly GST/accounting pack for your CA.', hi: 'CA ko bhejne ke liye monthly GST report pack.' } },
      { id: 'setup', name: 'GST & Bank Setup', desc: { en: 'Business GSTIN, bank details and invoice series.', hi: 'Company GSTIN, bank details aur numbering series.' } }
    ],
    tips: {
      en: [
        'Reconcile Bank Reconciliation weekly instead of month-end to avoid GST filing rush.'
      ],
      hi: [
        'Mahine ke end mein rush se bachne ke liye har hafte Bank Reconciliation match kar lein.'
      ]
    },
    relatedIds: ['channel_ops', 'payroll', 'compliance_assets']
  },
  {
    id: 'mrp',
    categoryId: 'finance',
    path: '/mrp',
    iconName: 'Archive',
    masterAdminOnly: false,
    badge: { en: 'Purchase / ERP', hi: 'MRP Purchase' },
    title: { en: 'MRP System', hi: 'MRP System' },
    tagline: {
      en: 'Material Requirements Planning module for tracking stock demand, procurement planning and purchase follow-ups.',
      hi: 'Raw material demand, stock planning aur purchase requirements ko track karne ka ERP module.'
    },
    whoUses: {
      en: 'Purchase Managers, Store/Inventory Team and Production Planners.',
      hi: 'Purchase Managers, Store/Inventory Team aur Production Planners.'
    },
    prerequisites: {
      en: ['MRP System module access granted by Admin.'],
      hi: ['Admin dwara MRP System access enabled hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Review material requirements', hi: 'Material requirements check karein' },
        detail: {
          en: 'Open MRP System to inspect current demand, shortages and pending purchase quantities.',
          hi: 'MRP System mein current demand, stock shortage aur pending purchase quantities dekhein.'
        }
      },
      {
        title: { en: 'Coordinate procurement actions', hi: 'Purchase orders & follow-up track karein' },
        detail: {
          en: 'Track vendor follow-ups and delivery timelines alongside your production/order pipeline.',
          hi: 'Production/order pipeline ke hisaab se vendor follow-up aur material ETA track karein.'
        }
      },
      {
        title: { en: 'Cross-check with MRP Against', hi: 'MRP Against ke saath match karein' },
        detail: {
          en: 'Use MRP Against to verify orders/invoices mapped directly against each requirement.',
          hi: 'Har requirement ke against PO/receipts verify karne ke liye MRP Against dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'mrp_main', name: 'MRP Planning View', desc: { en: 'Track material planning and shortages.', hi: 'Material requirement aur shortage tracking.' } }
    ],
    tips: {
      en: [
        'Keep Purchase Register in Billing & GST Book aligned with MRP receipts.'
      ],
      hi: [
        'Stock receiving ke baad Billing & GST Book ke Purchase Register ko updated rakhein.'
      ]
    },
    relatedIds: ['mrp_against', 'channel_ops', 'finance_gst']
  },
  {
    id: 'mrp_against',
    categoryId: 'finance',
    path: '/mrp_against',
    iconName: 'FileText',
    masterAdminOnly: false,
    badge: { en: 'Purchase Audit', hi: 'MRP Linking' },
    title: { en: 'MRP Against', hi: 'MRP Against' },
    tagline: {
      en: 'Companion module to reconcile and track purchase orders, receipts and transactions linked against MRP records.',
      hi: 'MRP requirements ke against kiye gaye purchase orders aur receipts ko match aur audit karne ka module.'
    },
    whoUses: {
      en: 'Purchase Auditors, Store Heads and Accounts/ERP Teams.',
      hi: 'Purchase Auditors, Store Heads aur Accounts/ERP Teams.'
    },
    prerequisites: {
      en: ['MRP Against permission and active MRP entries.'],
      hi: ['MRP Against permission aur active MRP data hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Open MRP Against view', hi: 'MRP Against open karein' },
        detail: {
          en: 'Filter by item, vendor or reference number to inspect pending vs fulfilled quantities.',
          hi: 'Item, vendor ya reference number se pending vs fulfilled quantity filter karein.'
        }
      },
      {
        title: { en: 'Verify shortages & excess', hi: 'Shortage ya extra receipt check karein' },
        detail: {
          en: 'Reconcile any variance before approving final vendor payment in Billing & GST Book.',
          hi: 'Final vendor payment se pehle qty difference ko clear karein.'
        }
      }
    ],
    tabs: [
      { id: 'mrp_against_main', name: 'MRP Against Ledger', desc: { en: 'Reference-linked MRP fulfillment tracking.', hi: 'Reference-linked MRP fulfillment tracking.' } }
    ],
    tips: {
      en: [
        'Review MRP Against weekly to catch delayed partial deliveries early.'
      ],
      hi: [
        'Partial/delayed deliveries jaldi pakadne ke liye hafte mein ek baar MRP Against zaroor dekhein.'
      ]
    },
    relatedIds: ['mrp', 'finance_gst']
  },

  // ===================== OPERATIONS & WORKFLOWS (2) =====================
  {
    id: 'compliance_assets',
    categoryId: 'operations',
    path: '/compliance-assets',
    iconName: 'ShieldCheck',
    masterAdminOnly: false,
    badge: { en: '9 Tabs', hi: '9 Tabs' },
    title: { en: 'Compliance & Assets', hi: 'Compliance & Assets' },
    tagline: {
      en: 'Track business licenses, contract renewals, monthly recurring bills, expiry alerts, company assets (laptops/SIMs/vehicles), digital handover signatures and maintenance.',
      hi: 'Business licenses, contracts/renewals, monthly bills, expiry alerts, company assets, digital handover signing aur maintenance logs.'
    },
    whoUses: {
      en: 'Admin Officers, Legal/Compliance Managers, IT Asset Managers and Finance.',
      hi: 'Admin Staff, Compliance/Legal Team, IT Asset Managers aur Finance.'
    },
    prerequisites: {
      en: ['Compliance & Assets permission.', 'Reminder notification recipients configured.'],
      hi: ['Compliance & Assets permission.', 'Alerts ke liye responsible user assigned ho.']
    },
    steps: [
      {
        title: { en: 'Upload Licenses & Contracts', hi: 'Licenses & Contracts add karein' },
        detail: {
          en: 'Store GST/FSSAI/Trade/ISO certificates in Licenses & Compliance and vendor agreements in Contracts & Renewals with expiry dates.',
          hi: 'Licenses & Compliance mein certificates aur Contracts & Renewals mein agreements expiry date ke saath save karein.'
        }
      },
      {
        title: { en: 'Track Monthly Bills & Alerts Calendar', hi: 'Monthly Bills & Alerts Calendar dekhein' },
        detail: {
          en: 'Log recurring rent/utility/internet bills in Monthly Bills and monitor upcoming due dates on Alerts Calendar.',
          hi: 'Rent/electricity/internet jaise recurring bills Monthly Bills mein dalein aur Alerts Calendar par due dates dekhein.'
        }
      },
      {
        title: { en: 'Register & issue Company Assets', hi: 'Assets register & employee handover karein' },
        detail: {
          en: 'Add laptops, phones, SIMs or tools in Company Assets, then issue them inside Issue & Custody using the shareable digital handover sign link.',
          hi: 'Laptop/phone/SIM Company Assets mein add karein aur Issue & Custody se digital signature link bhejkar handover karein.'
        }
      },
      {
        title: { en: 'Maintain logs & export Audit Pack', hi: 'Maintenance Logs & Audit Export' },
        detail: {
          en: 'Track repairs/services inside Maintenance Logs and download full compliance/asset registers from Audit & Exports.',
          hi: 'Repairs ka record Maintenance Logs mein rakhein aur Audit & Exports se report download karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Dashboard', desc: { en: 'Expiring items, overdue bills and active asset totals.', hi: 'Expiring licenses, pending bills aur assets summary.' } },
      { id: 'compliance_vault', name: 'Licenses & Compliance', desc: { en: 'Statutory licenses, certificates and renewal proofs.', hi: 'Certificates, licenses aur renewal documents.' } },
      { id: 'contracts_renewals', name: 'Contracts & Renewals', desc: { en: 'Vendor/client agreements with expiry alerts.', hi: 'Agreements aur auto renewal tracking.' } },
      { id: 'monthly_billing', name: 'Monthly Bills', desc: { en: 'Recurring rent, electricity, SaaS and utility bills.', hi: 'Recurring monthly utility/rent/SaaS bills.' } },
      { id: 'alerts_calendar', name: 'Alerts Calendar', desc: { en: 'Calendar timeline of upcoming renewals and dues.', hi: 'Aane wali expiry aur payment due dates ka calendar.' } },
      { id: 'assets_register', name: 'Company Assets', desc: { en: 'Serial numbers, purchase value, warranty and status.', hi: 'Assets ka serial no., warranty aur status.' } },
      { id: 'asset_custody', name: 'Issue & Custody', desc: { en: 'Assign/return assets with digital handover signing.', hi: 'Asset issue/return aur digital handover signature.' } },
      { id: 'maintenance_logs', name: 'Maintenance Logs', desc: { en: 'Service, repair history and costs.', hi: 'Repair/service history aur kharcha.' } },
      { id: 'audit_export', name: 'Audit & Exports', desc: { en: 'Export registers for internal/external audits.', hi: 'Audit ke liye Excel/CSV exports.' } }
    ],
    tips: {
      en: [
        'Use the digital handover signature link in Issue & Custody so every employee signs off on company devices.'
      ],
      hi: [
        'Issue & Custody ka digital signature link use karein taaki har laptop/SIM handover ka signed proof rahe.'
      ]
    },
    relatedIds: ['joining', 'finance_gst', 'workplace']
  },
  {
    id: 'workplace',
    categoryId: 'operations',
    path: '/workflow',
    iconName: 'GitMerge',
    masterAdminOnly: false,
    badge: { en: '3 Tabs', hi: '3 Tabs' },
    title: { en: 'Workflow Builder', hi: 'Workflow Builder' },
    tagline: {
      en: 'Design and monitor structured multi-step operational workflows, live work item trackers and safe workflow trash recovery.',
      hi: 'Multi-step operational workflows design karein, Live Working Tracker mein progress dekhein aur Trash Bin se restore karein.'
    },
    whoUses: {
      en: 'Admins, Process Owners and Operations Heads (admin-managed access).',
      hi: 'Admins, Process Owners aur Operations Heads (admin-managed).'
    },
    prerequisites: {
      en: ['Admin access to configure workflows.'],
      hi: ['Workflow configure karne ke liye Admin access hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Build or inspect Active Workflows', hi: 'Active Workflows manage karein' },
        detail: {
          en: 'Open Active Workflows to create multi-stage SOPs with deadlines, owners and step handoffs.',
          hi: 'Active Workflows mein stage-by-stage SOPs, deadlines aur responsible owners define karein.'
        }
      },
      {
        title: { en: 'Track live execution', hi: 'Live Working Tracker check karein' },
        detail: {
          en: 'Monitor active runs, current step owners and timing delays inside Live Working Tracker.',
          hi: 'Live Working Tracker mein dekhein har process abhi kis step par hai aur kitna time lag raha hai.'
        }
      },
      {
        title: { en: 'Safely restore from Trash Bin', hi: 'Trash Bin se restore karein' },
        detail: {
          en: 'Deleted workflow definitions or items can be inspected or restored inside Trash Bin.',
          hi: 'Galti se delete hue workflows ko Trash Bin se wapas restore karein.'
        }
      }
    ],
    tabs: [
      { id: 'active', name: 'Active Workflows', desc: { en: 'Create and manage live process templates.', hi: 'Live process templates banayein aur edit karein.' } },
      { id: 'tracker', name: 'Live Working Tracker', desc: { en: 'Real-time step progress and SLA monitoring.', hi: 'Real-time progress aur timing tracker.' } },
      { id: 'trash', name: 'Trash Bin', desc: { en: 'Soft-deleted workflows with restore option.', hi: 'Deleted workflows ka recovery bin.' } }
    ],
    tips: {
      en: [
        'Test every new workflow with one dummy item before rolling it out to all departments.'
      ],
      hi: [
        'Naya workflow poori team ko dene se pehle 1 dummy entry se test zaroor karein.'
      ]
    },
    relatedIds: ['delegation', 'checklist', 'compliance_assets']
  },

  // ===================== COMMUNICATION CENTER (5) =====================
  {
    id: 'whatsapp_official',
    categoryId: 'communication',
    path: '/whatsapp_official',
    iconName: 'MessageCircle',
    masterAdminOnly: false,
    badge: { en: 'Meta API · 10+ Tabs', hi: 'WhatsApp API · 10+ Tabs' },
    title: { en: 'WhatsApp Official', hi: 'WhatsApp Official (API)' },
    tagline: {
      en: 'Official Meta WhatsApp Business API suite: templates, stage automations, broadcast campaigns, live inbox, template sync, campaign costs and 3-view sent logs.',
      hi: 'Official WhatsApp API — templates library, stage automations, bulk campaigns, live chat inbox, template sync, costs aur detailed sent logs.'
    },
    whoUses: {
      en: 'Marketing Teams, Sales/Support Agents (Live Chat) and Admins (API/Automations).',
      hi: 'Marketing Teams, Support/Sales Agents (Live Chat) aur Admins (Setup/Automations).'
    },
    prerequisites: {
      en: ['Official BSP/Meta API credentials configured in API Credentials & Setup (allocated by Master Admin where applicable).'],
      hi: ['API Credentials & Setup mein approved WhatsApp API credentials configured hon.']
    },
    steps: [
      {
        title: { en: 'Connect API & Sync Templates', hi: 'API Setup aur Template Sync karein' },
        detail: {
          en: 'Save verified WABA credentials in API Credentials & Setup, then pull Meta-approved templates using Template Sync.',
          hi: 'API Credentials & Setup mein details save karein aur Template Sync se Meta-approved templates CRM mein layein.'
        }
      },
      {
        title: { en: 'Configure Stage Automations', hi: 'Stage Automations ON karein' },
        detail: {
          en: 'Map approved templates to lead/order stages in Stage Automations so updates send automatically.',
          hi: 'Stage Automations mein lead/order stages par templates map karein taaki messages auto-send hon.'
        }
      },
      {
        title: { en: 'Run Campaigns & handle Live Chat', hi: 'Campaigns aur Live Chat use karein' },
        detail: {
          en: 'Send targeted broadcasts in Broadcast Campaigns and reply to incoming customer messages inside Live Chat.',
          hi: 'Broadcast Campaigns se bulk approved messages bhejein aur customers ke replies Live Chat inbox mein dekhein.'
        }
      },
      {
        title: { en: 'Audit Campaign Costs & Sent Logs', hi: 'Costs aur Sent Logs track karein' },
        detail: {
          en: 'Check spend inside Campaign Costs and inspect delivery/read/failed stats across all 3 API Message Sent Logs views.',
          hi: 'Campaign Costs mein kharcha dekhein aur Sent Logs mein raw logs, customer frequency & daily breakdown check karein.'
        }
      }
    ],
    tabs: [
      { id: 'templates', name: 'Templates Library', desc: { en: 'View approved templates, variables and preview.', hi: 'Approved templates aur variable placeholders dekhein.' } },
      { id: 'automations', name: 'Stage Automations', desc: { en: 'Trigger WhatsApp automatically on stage changes.', hi: 'Stage change hone par auto WhatsApp trigger rules.' } },
      { id: 'campaigns', name: 'Broadcast Campaigns', desc: { en: 'Schedule & send template broadcasts.', hi: 'Bulk template campaigns schedule aur send karein.' } },
      { id: 'live_chat', name: 'Live Chat', desc: { en: '2-way customer inbox for WhatsApp replies.', hi: 'Customer replies ke liye 2-way WhatsApp inbox.' } },
      { id: 'template_sync', name: 'Template Sync', desc: { en: 'Pull latest templates from Meta/BSP.', hi: 'Meta/BSP se naye templates sync karein.' } },
      { id: 'campaign_costs', name: 'Campaign Costs', desc: { en: 'Estimate and monitor conversation charges.', hi: 'Campaign aur conversation cost tracking.' } },
      { id: 'sent_logs_raw', name: 'Sent Logs · Detailed Raw Logs', desc: { en: 'Every individual API message with status.', hi: 'Har message ka delivery/read/failed raw log.' } },
      { id: 'sent_logs_customers', name: 'Sent Logs · Customer Frequency', desc: { en: 'How frequently each customer is messaged.', hi: 'Har customer ko kitni baar message gaya.' } },
      { id: 'sent_logs_breakdown', name: 'Sent Logs · Template & Daily', desc: { en: 'Daily and template-wise performance stats.', hi: 'Daily aur template-wise sent/delivered counts.' } },
      { id: 'settings', name: 'API Credentials & Setup', desc: { en: 'BSP keys, webhook URL and sender number.', hi: 'API keys, webhook aur sender setup.' } }
    ],
    tips: {
      en: [
        'Use Broadcast Campaigns responsibly and monitor Customer Frequency Activity to avoid spam reports/blocks.',
        'Master BSP Catalog and Client Allocation Matrix are Master Admin only tabs.'
      ],
      hi: [
        'Spam/block se bachne ke liye Sent Logs mein Customer Frequency Activity zaroor check karte rahein.',
        'Master BSP Catalog aur Client Allocation Matrix sirf Master Admin ko dikhte hain.'
      ]
    },
    relatedIds: ['whatsapp_unofficial', 'email_config', 'leads', 'channel_ops']
  },
  {
    id: 'whatsapp_unofficial',
    categoryId: 'communication',
    path: '/whatsapp_unofficial',
    iconName: 'MessageSquare',
    masterAdminOnly: false,
    badge: { en: '8 Tabs', hi: '8 Tabs' },
    title: { en: 'WhatsApp UnOfficial', hi: 'WhatsApp UnOfficial' },
    tagline: {
      en: 'QR/instance-based WhatsApp messaging desk with dashboards, templates, live chat inbox, instance management, user authorization and logs.',
      hi: 'Instance/QR based WhatsApp setup — dashboard, templates, live chat inbox, instances, user authorization, test aur logs.'
    },
    whoUses: {
      en: 'Authorized Sales/Support Teams and Admins.',
      hi: 'Authorized Sales/Support Teams aur Admins.'
    },
    prerequisites: {
      en: ['Connected WhatsApp instance and gateway API setup.', 'User authorized in User Authorization tab.'],
      hi: ['Connected WhatsApp instance & API setup ready ho.', 'User Authorization tab mein employee allowed ho.']
    },
    steps: [
      {
        title: { en: 'Configure API & connect Instance', hi: 'API Setup aur Instance connect karein' },
        detail: {
          en: 'Enter gateway details in API & BSP Setup, then scan QR / connect your active number inside Instance Management.',
          hi: 'API & BSP Setup mein keys dalen aur Instance Management mein apna WhatsApp number connect karein.'
        }
      },
      {
        title: { en: 'Authorize team users', hi: 'User Authorization set karein' },
        detail: {
          en: 'Grant specific employees access to send/view chats inside User Authorization.',
          hi: 'User Authorization mein select karein kaunse employees is instance se chat kar sakte hain.'
        }
      },
      {
        title: { en: 'Run a Test Message', hi: 'Test Message bhejkar verify karein' },
        detail: {
          en: 'Send a quick check to your own phone in Test Message before using templates or Live Chat.',
          hi: 'Live use se pehle Test Message tab se apne number par test zaroor bhejein.'
        }
      },
      {
        title: { en: 'Chat & monitor Message Logs', hi: 'Live Chat aur Logs monitor karein' },
        detail: {
          en: 'Respond in Live Chat Inbox and review sent/failed status in Message Logs and Dashboard.',
          hi: 'Live Chat Inbox mein replies dein aur Message Logs mein delivery status check karein.'
        }
      }
    ],
    tabs: [
      { id: 'dashboard', name: 'Dashboard', desc: { en: 'Instance health and message volume stats.', hi: 'Instance status aur message counts.' } },
      { id: 'templates', name: 'Message Templates', desc: { en: 'Quick reusable message drafts.', hi: 'Bar-bar use hone wale quick message drafts.' } },
      { id: 'live_chat', name: 'Live Chat Inbox', desc: { en: 'Real-time customer conversation inbox.', hi: 'Real-time customer chat inbox.' } },
      { id: 'instances', name: 'Instance Management', desc: { en: 'Connect/disconnect QR WhatsApp instances.', hi: 'QR WhatsApp instances connect/manage karein.' } },
      { id: 'settings', name: 'API & BSP Setup', desc: { en: 'Gateway URL, tokens and webhook configuration.', hi: 'Gateway URL, tokens aur webhook settings.' } },
      { id: 'auth', name: 'User Authorization', desc: { en: 'Control who can use each instance.', hi: 'Kaunsa user kis instance ko use karega.' } },
      { id: 'test', name: 'Test Message', desc: { en: 'Quick connectivity test tool.', hi: 'Instant connectivity test tool.' } },
      { id: 'logs', name: 'Message Logs', desc: { en: 'History of outbound and failed messages.', hi: 'Sent aur failed messages ki poori history.' } }
    ],
    tips: {
      en: [
        'For high-volume marketing broadcasts, always prefer WhatsApp Official API to protect your number from bans.'
      ],
      hi: [
        'Bulk marketing messages ke liye hamesha WhatsApp Official API use karein taaki number ban na ho.'
      ]
    },
    relatedIds: ['whatsapp_official', 'email_config']
  },
  {
    id: 'email_config',
    categoryId: 'communication',
    path: '/email_config',
    iconName: 'Mail',
    masterAdminOnly: false,
    badge: { en: '7 Tabs', hi: '7 Tabs' },
    title: { en: 'Email Configuration', hi: 'Email Configuration' },
    tagline: {
      en: 'Manage SMTP settings, branded email templates, stage automations, daily work digest emails, broadcast campaigns, live tests and sent history.',
      hi: 'SMTP server setup, email templates, stage automations, Daily Work Digest, campaigns, live email test aur sent history.'
    },
    whoUses: {
      en: 'Admins, Marketing Coordinators and Operations Heads.',
      hi: 'Admins, Marketing Coordinators aur Operations Heads.'
    },
    prerequisites: {
      en: ['Valid SMTP host, port, username and App Password/API key.'],
      hi: ['Valid SMTP host, port, email ID aur App Password ready hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Configure SMTP & run Live Email Test', hi: 'SMTP set karke Test Email bhejein' },
        detail: {
          en: 'Enter SMTP details in SMTP Server Settings, save, and verify delivery in Live Email Test.',
          hi: 'SMTP Server Settings save karein aur Live Email Test tab se delivery verify karein.'
        }
      },
      {
        title: { en: 'Build reusable Email Templates', hi: 'Email Templates banayein' },
        detail: {
          en: 'Design HTML/text templates with dynamic placeholders (name, company, stage, amount).',
          hi: 'Dynamic variables (naam, company, stage) ke saath reusable templates banayein.'
        }
      },
      {
        title: { en: 'Enable Stage Automations & Daily Digest', hi: 'Automations aur Daily Digest ON karein' },
        detail: {
          en: 'Trigger automated emails on CRM stage changes and schedule summary digests in Daily Work Digest.',
          hi: 'Stage change par auto email trigger aur management ke liye Daily Work Digest schedule karein.'
        }
      },
      {
        title: { en: 'Launch Campaigns & review Sent History', hi: 'Campaigns aur Sent History dekhein' },
        detail: {
          en: 'Run newsletter/announcement sends in Broadcast Campaigns and check bounce/error logs in Sent History.',
          hi: 'Broadcast Campaigns chalayein aur Sent History mein delivered/failed status check karein.'
        }
      }
    ],
    tabs: [
      { id: 'smtp', name: 'SMTP Server Settings', desc: { en: 'Sender email, SMTP host/port and auth credentials.', hi: 'Sender ID, host/port aur credentials.' } },
      { id: 'templates', name: 'Email Templates', desc: { en: 'Reusable email layouts with dynamic variables.', hi: 'Dynamic variables wale email layouts.' } },
      { id: 'automations', name: 'Stage Automations', desc: { en: 'Auto-email rules linked to CRM stages.', hi: 'CRM stage change par auto-email rules.' } },
      { id: 'daily_digest', name: 'Daily Work Digest', desc: { en: 'Automated daily summary email scheduler.', hi: 'Daily summary email scheduler.' } },
      { id: 'campaigns', name: 'Broadcast Campaigns', desc: { en: 'Targeted bulk email sends.', hi: 'Bulk email broadcast campaigns.' } },
      { id: 'test', name: 'Live Email Test', desc: { en: 'Verify SMTP connectivity instantly.', hi: 'SMTP connection test karein.' } },
      { id: 'logs', name: 'Sent History', desc: { en: 'Delivery status and error logs.', hi: 'Sent/failed email history logs.' } }
    ],
    tips: {
      en: [
        'Use Google Workspace/Zoho App Passwords instead of your regular login password for SMTP.'
      ],
      hi: [
        'Gmail/Workspace ya Zoho SMTP ke liye normal password nahi, hamesha App Password use karein.'
      ]
    },
    relatedIds: ['whatsapp_official', 'sms_config', 'settings']
  },
  {
    id: 'sms_config',
    categoryId: 'communication',
    path: '/sms_config',
    iconName: 'Send',
    masterAdminOnly: false,
    badge: { en: 'View / Config', hi: 'SMS Setup' },
    title: { en: 'SMS Configuration', hi: 'SMS Configuration' },
    tagline: {
      en: 'View and reference company SMS gateway settings, DLT sender headers and automated OTP/alert status.',
      hi: 'Company SMS gateway setup, DLT sender IDs aur transactional OTP/alert status dekhein.'
    },
    whoUses: {
      en: 'Company Admins and Communication Coordinators.',
      hi: 'Company Admins aur Communication Coordinators.'
    },
    prerequisites: {
      en: ['DLT registration & SMS provider allocation configured by Admin/Master Admin.'],
      hi: ['DLT registration aur SMS provider setup configured ho.']
    },
    steps: [
      {
        title: { en: 'Check active SMS gateway status', hi: 'Active SMS status check karein' },
        detail: {
          en: 'Open SMS Configuration to verify enabled sender IDs, template IDs and provider readiness.',
          hi: 'SMS Configuration kholkar enabled sender IDs aur template status verify karein.'
        }
      },
      {
        title: { en: 'Coordinate template updates', hi: 'Naye templates update karwayein' },
        detail: {
          en: 'Request new DLT-approved SMS templates via your Master Admin / Admin Message Config team when needed.',
          hi: 'Naye DLT templates ke liye Admin / Master Admin team se coordinate karein.'
        }
      }
    ],
    tabs: [
      { id: 'overview', name: 'SMS Overview', desc: { en: 'Read-only status of SMS routing and templates.', hi: 'SMS routing aur templates ka status view.' } }
    ],
    tips: {
      en: [
        'Keep exact DLT text matching intact — even an extra space can cause Indian SMS carriers to drop the message.'
      ],
      hi: [
        'DLT template text bilkul exact hona chahiye — ek extra space se bhi SMS fail ho sakta hai.'
      ]
    },
    relatedIds: ['rcs_config', 'email_config', 'whatsapp_official']
  },
  {
    id: 'rcs_config',
    categoryId: 'communication',
    path: '/rcs_config',
    iconName: 'Sparkles',
    masterAdminOnly: false,
    badge: { en: 'View / Config', hi: 'RCS Setup' },
    title: { en: 'RCS Configuration', hi: 'RCS Configuration' },
    tagline: {
      en: 'View company Rich Communication Services (RCS) messaging setup for interactive branded cards and buttons.',
      hi: 'Branded rich-card aur button wale RCS messaging setup ka status aur details dekhein.'
    },
    whoUses: {
      en: 'Company Admins and Marketing Managers.',
      hi: 'Company Admins aur Marketing Managers.'
    },
    prerequisites: {
      en: ['RCS agent approved & allocated by Master Admin.'],
      hi: ['RCS brand agent approved aur allocated hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Review RCS setup status', hi: 'RCS setup status dekhein' },
        detail: {
          en: 'Open RCS Configuration to verify whether your company brand agent and templates are active.',
          hi: 'RCS Configuration kholkar check karein ki company brand agent active hai ya nahi.'
        }
      },
      {
        title: { en: 'Plan fallback channels', hi: 'Fallback channels ready rakhein' },
        detail: {
          en: 'Combine RCS campaigns with SMS or WhatsApp Official for recipients on non-RCS handsets.',
          hi: 'Jin customers ke phone mein RCS nahi hai unke liye SMS ya WhatsApp fallback rakhein.'
        }
      }
    ],
    tabs: [
      { id: 'overview', name: 'RCS Overview', desc: { en: 'RCS brand agent readiness and channel summary.', hi: 'RCS brand agent aur channel summary.' } }
    ],
    tips: {
      en: [
        'RCS works best for rich visual product launches and verified branded reminders.'
      ],
      hi: [
        'Visual product launches aur verified brand alerts ke liye RCS kaafi effective hota hai.'
      ]
    },
    relatedIds: ['sms_config', 'whatsapp_official', 'email_config']
  },

  // ===================== USER MANAGEMENT & SETTINGS (3) =====================
  {
    id: 'user_management_new',
    categoryId: 'admin_settings',
    path: '/user_management_new',
    iconName: 'Shield',
    masterAdminOnly: false,
    badge: { en: '5 Tabs · 2 Groups', hi: '5 Tabs · 2 Groups' },
    title: { en: 'User Management', hi: 'User Management' },
    tagline: {
      en: 'Complete access control center: create/approve users, design granular Roles & Permissions, manage Org Hierarchy, kill Active Sessions and inspect Audit Logs.',
      hi: 'Users banana/approve karna, Roles & Permissions set karna, Org Hierarchy, Active Sessions aur security Audit Logs.'
    },
    whoUses: {
      en: 'Company Admins, HR Admins and Security Officers.',
      hi: 'Company Admins, HR Admins aur Security Officers.'
    },
    prerequisites: {
      en: ['User Management permission (typically Admin role).', 'Departments & Branches set in Settings.'],
      hi: ['User Management permission honi chahiye.', 'Settings mein Departments aur Branches setup hon.']
    },
    steps: [
      {
        title: { en: 'Create or approve users (User Manage)', hi: 'User Manage mein accounts banayein' },
        detail: {
          en: 'Add employees, approve pending accounts, assign branches/departments, tracking policy and role templates.',
          hi: 'Naye employees add ya approve karein, branch/department, tracking policy aur role assign karein.'
        }
      },
      {
        title: { en: 'Configure Roles & Permissions', hi: 'Roles & Permissions customize karein' },
        detail: {
          en: 'Use Role Presets or toggle individual module/stage permissions (e.g. Lead stages 01–08, Order stages S01–S13).',
          hi: 'Role presets use karein ya module/stage wise (jaise Lead 01–08, Order S01–S13) exact permissions tick karein.'
        }
      },
      {
        title: { en: 'Define Org Hierarchy', hi: 'Org Hierarchy set karein' },
        detail: {
          en: 'Link each employee to their reporting manager so HOD approvals, analytics and lead visibility work automatically.',
          hi: 'Har employee ka reporting manager map karein taaki HOD approvals aur team reports sahi chalein.'
        }
      },
      {
        title: { en: 'Monitor Active Sessions & Audit Logs', hi: 'Sessions aur Audit Logs check karein' },
        detail: {
          en: 'Spot active logins/devices in Active Sessions (force-logout when someone exits) and review every key change inside Audit Logs.',
          hi: 'Employee resign kare to Active Sessions se force-logout karein aur Audit Logs mein har important action verify karein.'
        }
      }
    ],
    tabs: [
      { id: 'user_manage', name: 'User Manage', desc: { en: 'Create, approve, edit, branch-map and disable accounts.', hi: 'Accounts create, approve, edit aur disable karein.' } },
      { id: 'roles', name: 'Roles & Permissions', desc: { en: 'Granular module, sub-tab and stage access matrix.', hi: 'Module, tab aur stage level permission matrix.' } },
      { id: 'hierarchy', name: 'Org Hierarchy', desc: { en: 'Reporting tree from Director → HOD → Executive.', hi: 'Director → HOD → Executive reporting tree.' } },
      { id: 'sessions', name: 'Active Sessions', desc: { en: 'Live logged-in devices with force-logout control.', hi: 'Live devices list aur force-logout button.' } },
      { id: 'audit', name: 'Audit Logs', desc: { en: 'Timestamped trail of user/system security actions.', hi: 'Security aur user actions ki timestamped log history.' } }
    ],
    tips: {
      en: [
        'Use the least-privilege rule: only give Lead Delete, Export and Settings access to trusted managers.',
        'Master Admin-only modules cannot be assigned to normal roles.'
      ],
      hi: [
        'Delete, Export aur Settings permission sirf trusted managers ko dein.',
        'Resigning employee ka account turant disable karke Active Sessions se force-logout karein.'
      ]
    },
    relatedIds: ['team', 'settings', 'joining']
  },
  {
    id: 'team',
    categoryId: 'admin_settings',
    path: '/team',
    iconName: 'Users',
    masterAdminOnly: false,
    badge: { en: 'Team View', hi: 'Team Directory' },
    title: { en: 'Team Management', hi: 'Team Management' },
    tagline: {
      en: 'Manage team rosters, employee stages, reporting structure visibility and operational quick updates.',
      hi: 'Apni team list, employee status/stages, profiles aur quick operational details manage karein.'
    },
    whoUses: {
      en: 'Team Leads, Department Heads, HR and Admins.',
      hi: 'Team Leads, HODs, HR aur Admins.'
    },
    prerequisites: {
      en: ['Team Management access enabled.'],
      hi: ['Team Management module access hona chahiye.']
    },
    steps: [
      {
        title: { en: 'Browse team members', hi: 'Team list search & filter karein' },
        detail: {
          en: 'Filter staff by branch, department, role or active/inactive status.',
          hi: 'Branch, department, role ya active/inactive status se team members filter karein.'
        }
      },
      {
        title: { en: 'Review profile details & status', hi: 'Profile details check/update karein' },
        detail: {
          en: 'Open any team member card to inspect contact info, reporting line and work status.',
          hi: 'Member par click karke contact details, manager mapping aur work status dekhein.'
        }
      }
    ],
    tabs: [
      { id: 'team_main', name: 'Team Directory', desc: { en: 'Searchable employee directory and status controls.', hi: 'Searchable team list aur status controls.' } }
    ],
    tips: {
      en: [
        'For granular role checkboxes, active session logout and audit logs, use User Management.'
      ],
      hi: [
        'Detailed role permissions, session logout aur audit logs ke liye User Management use karein.'
      ]
    },
    relatedIds: ['user_management_new', 'joining', 'attendance']
  },
  {
    id: 'settings',
    categoryId: 'admin_settings',
    path: '/settings',
    iconName: 'Settings2',
    masterAdminOnly: false,
    badge: { en: '23 Tabs · Incl. API', hi: '23 Tabs + Integrations' },
    title: { en: 'Settings & Integrations', hi: 'Settings & Integrations' },
    tagline: {
      en: 'Central configuration hub for Business Profile, Branches, Billing, Products, CRM/Order/Complaint/Recruiter stages, Holidays, Theme, Data/Media AND Integrations & API (Webhooks & Meta Leads).',
      hi: 'Business Profile, Branches, Subscription, Products, CRM/Order/Complaint/Recruiter rules, Holidays, Theme, Data/Media aur API/Webhooks/Meta Leads integrations.'
    },
    whoUses: {
      en: 'Company Admins, Operations Heads and Technical Integrators.',
      hi: 'Company Admins, Operations Heads aur Developers/Integrators.'
    },
    prerequisites: {
      en: ['Settings access (tab-level permissions supported).'],
      hi: ['Settings access (har group ki alag permission bhi possible hai).']
    },
    steps: [
      {
        title: { en: 'Setup Company & Billing first', hi: 'Company & Billing setup karein' },
        detail: {
          en: 'Configure company logo/address & branches in Business Profile & Branches, departments in Manage Departments and plan status in Subscription & Billing.',
          hi: 'Business Profile & Branches, Departments aur Subscription & Billing details check/update karein.'
        }
      },
      {
        title: { en: 'Tune Sales, Channel & HR configs', hi: 'Sales, Order & HR config rules set karein' },
        detail: {
          en: 'Customize lead sources/products/targets, Party Master stages, Order/Complaint SLAs, Recruiter stages, Holidays and Session security.',
          hi: 'Products, targets, Party/Order/Complaint config, Recruiter stages, company holidays aur session rules customize karein.'
        }
      },
      {
        title: { en: 'Adjust Alerts & Theme', hi: 'Notifications aur Theme set karein' },
        detail: {
          en: 'Control alert delivery in Notifications & Alerts and workspace branding in Theme Config (Admin only).',
          hi: 'Notifications & Alerts manage karein aur admins Theme Config se color theme customize karein.'
        }
      },
      {
        title: { en: 'Connect Integrations & API (7 sub-tabs)', hi: 'API, Webhooks & Meta Leads connect karein' },
        detail: {
          en: 'Create scoped API keys, configure external pull/push APIs, incoming/outgoing webhooks and Facebook/Meta Lead Ads inside Integrations & API — then monitor delivery inside Logs.',
          hi: 'Integrations & API mein API Keys, External Connections, Webhooks aur Meta Leads connect karein aur Logs mein delivery check karein.'
        }
      },
      {
        title: { en: 'Manage Data & Media Storage', hi: 'Data aur Media Storage maintain karein' },
        detail: {
          en: 'Run bulk imports/cleanup in Data Management and configure attachment rules in File & Media Settings.',
          hi: 'Data Management se import/backup aur File & Media Settings se file upload limits manage karein.'
        }
      }
    ],
    tabs: [
      { id: 'company_group', name: 'Company & Billing (3 tabs)', desc: { en: 'Business Profile & Branches, Manage Departments, Subscription & Billing.', hi: 'Business Profile, Departments aur Subscription & Billing.' } },
      { id: 'sales_group', name: 'Sales & CRM Setup (3 tabs)', desc: { en: 'CRM & Lead Config, Product List & Branches, Targets & Performance.', hi: 'CRM/Lead config, Products list aur Targets setup.' } },
      { id: 'channel_group', name: 'Channel, Orders & Complaints (3 tabs)', desc: { en: 'Party Master Config, Order to Delivery Config, Complaint Management Config.', hi: 'Party, Order S01–S13 aur Complaint C01–C06 config.' } },
      { id: 'hr_group', name: 'HR, Recruitment & Rules (3 tabs)', desc: { en: 'Recruiter Config, Holidays Calendar Config, Work & Session Rules.', hi: 'Recruiter stages, company holidays aur session security.' } },
      { id: 'appearance_group', name: 'Appearance & Alerts (2 tabs)', desc: { en: 'Notifications & Alerts, Theme Config (Admin only).', hi: 'Notifications aur Theme Config (Admin only).' } },
      { id: 'integrations', name: 'Integrations & API (7 tabs)', desc: { en: 'Overview, API Access, Connections, Incoming/Outgoing Webhooks, Meta Leads, Logs.', hi: 'Overview, API Keys, Connections, Webhooks, Meta Leads aur Logs.' } },
      { id: 'data_group', name: 'Data & Media Storage (2 tabs)', desc: { en: 'Data Management, File & Media Settings.', hi: 'Data import/cleanup aur file/media settings.' } }
    ],
    tips: {
      en: [
        'Use minimal API scopes (e.g. leads:read only) when sharing keys with external websites or agencies.',
        'Check Integrations > Logs immediately after connecting Meta Leads to confirm live lead delivery.'
      ],
      hi: [
        'External website/agency ko API key dete waqt sirf zaroori scopes (jaise leads:create) hi enable karein.',
        'Meta Leads connect karne ke baad Integrations > Logs mein test lead delivery zaroor check karein.'
      ]
    },
    relatedIds: ['user_management_new', 'location_master', 'whatsapp_official']
  },

  // ===================== MASTER ADMIN ONLY (5) =====================
  {
    id: 'saas_master',
    categoryId: 'master_admin',
    path: '/saas-master',
    iconName: 'Crown',
    masterAdminOnly: true,
    badge: { en: 'Master Admin · 3 Tabs', hi: 'Master Admin · 3 Tabs' },
    title: { en: 'SaaS Master', hi: 'SaaS Master' },
    tagline: {
      en: 'Platform owner control panel for dynamic SaaS pricing catalog, client tenant subscriptions/approvals and master billing ledger.',
      hi: 'Master Admin panel — dynamic pricing plans, client workspaces/subscriptions approve karna aur master invoices ledger.'
    },
    whoUses: {
      en: 'Platform Master Admin only.',
      hi: 'Sirf Platform Master Admin.'
    },
    prerequisites: {
      en: ['Signed in as the Master Admin account.'],
      hi: ['Master Admin account se login hona zaroori hai.']
    },
    steps: [
      {
        title: { en: 'Publish plans in Dynamic Pricing & Catalog', hi: 'Dynamic Pricing & Catalog manage karein' },
        detail: {
          en: 'Configure per-user tiers, custom module prices, hybrid bundles and add-ons reflected on /pricing.',
          hi: 'Plans, per-module pricing, bundles aur branch add-ons update karein — yeh /pricing par reflect hote hain.'
        }
      },
      {
        title: { en: 'Manage Client Workspaces & Subscriptions', hi: 'Client Workspaces approve & manage karein' },
        detail: {
          en: 'Approve pending tenant signups, adjust seat limits, extend trials or toggle feature entitlements.',
          hi: 'Naye tenant signups approve karein, seat limits aur module entitlements control karein.'
        }
      },
      {
        title: { en: 'Reconcile Master Invoices & Billing Ledger', hi: 'Master Invoices & Billing check karein' },
        detail: {
          en: 'Track Cashfree payments, GST invoices, renewals and overdue subscriptions.',
          hi: 'Cashfree payments, invoices aur renewal status track karein.'
        }
      }
    ],
    tabs: [
      { id: 'pricing', name: 'Dynamic Pricing & Catalog', desc: { en: 'Manage SaaS plans, rates, modules and add-ons.', hi: 'SaaS plans, rates, modules aur add-ons.' } },
      { id: 'tenants', name: 'Client Workspaces & Subscriptions', desc: { en: 'Approve tenants, manage seats and expiry.', hi: 'Tenants approval, seats aur expiry.' } },
      { id: 'billing', name: 'Master Invoices & Billing Ledger', desc: { en: 'All platform invoices and payment settlements.', hi: 'Sabhi platform invoices aur payments.' } }
    ],
    tips: {
      en: [
        'Verify pricing changes on the live /pricing page immediately after publishing.'
      ],
      hi: [
        'Pricing publish karne ke baad /pricing page par live check zaroor kar lein.'
      ]
    },
    relatedIds: ['config_master', 'admin_message_config', 'offline_rule']
  },
  {
    id: 'config_master',
    categoryId: 'master_admin',
    path: '/config-master',
    iconName: 'ShieldCheck',
    masterAdminOnly: true,
    badge: { en: 'Master Admin · 11 Tabs', hi: 'Master Admin · 11 Tabs' },
    title: { en: 'Config Master', hi: 'Config Master' },
    tagline: {
      en: 'Global platform administration for broadcast notifications, OTP messaging, server health logs, webhooks, tenant API toggles, pagination rules, offline policy, public users, app releases, cron monitors and security overview.',
      hi: 'Pure platform ki global settings — notifications, OTPs, system health logs, automation APIs, table pagination rules, offline policy, public users, app releases, cron monitor aur security overview.'
    },
    whoUses: {
      en: 'Platform Master Admin only.',
      hi: 'Sirf Platform Master Admin.'
    },
    prerequisites: {
      en: ['Master Admin account only.'],
      hi: ['Master Admin login zaroori hai.']
    },
    steps: [
      {
        title: { en: 'Monitor System Health & Server Logs', hi: 'System Health & Logs check karein' },
        detail: {
          en: 'Inspect database/API latency, service health and recent errors before deploying changes.',
          hi: 'API/DB health aur error logs regularly monitor karein.'
        }
      },
      {
        title: { en: 'Broadcast User Notifications & OTP config', hi: 'Broadcasts & Platform Messaging' },
        detail: {
          en: 'Send workspace announcements from User Notifications and verify login OTP routes in Platform Messaging & OTPs.',
          hi: 'Announcements bhejein aur login OTP delivery health check karein.'
        }
      },
      {
        title: { en: 'Govern Tenant Integrations & Navigation Rules', hi: 'Tenant Integrations & Nav Rules' },
        detail: {
          en: 'Toggle tenant API access inside Tenant API & Integrations and manage global menu visibility inside Page Navigation Rules.',
          hi: 'Client-wise API access aur global page navigation rules control karein.'
        }
      }
    ],
    tabs: [
      { id: 'notifications', name: 'User Notifications', desc: { en: 'Platform-wide broadcast announcements.', hi: 'Global broadcast announcements.' } },
      { id: 'messages', name: 'Platform Messaging & OTPs', desc: { en: 'System login OTPs and transactional alerts.', hi: 'System OTP aur transactional alerts.' } },
      { id: 'status', name: 'System Health & Server Logs', desc: { en: 'Live platform diagnostics and logs.', hi: 'Live system health aur server logs.' } },
      { id: 'automation', name: 'Automation & Webhook API', desc: { en: 'Global automation webhook controls.', hi: 'Global automation webhook controls.' } },
      { id: 'tenant_integrations', name: 'Tenant API & Integrations', desc: { en: 'Enable/disable integration features per tenant.', hi: 'Har tenant ke integration permissions.' } },
      { id: 'navigation', name: 'Page Navigation Rules', desc: { en: 'Table pagination, page jumps, row limits and sticky bottom bars.', hi: 'Table pagination, page jumps, row limits aur sticky bottom bar rules.' } },
      { id: 'offline_rule', name: 'Offline Rules & Sync Policy', desc: { en: 'Quick access to global offline sync policies.', hi: 'Global offline sync policy settings.' } },
      { id: 'public_users', name: 'Public User Management', desc: { en: 'Manage external public chat accounts.', hi: 'External public chat users manage karein.' } },
      { id: 'app_releases', name: 'App Releases & Force-Update', desc: { en: 'Manage Android APK, Windows EXE and iOS versions and upgrade prompts.', hi: 'Android, Windows aur iOS app versions aur force-update rules.' } },
      { id: 'cron_jobs', name: 'Cron Jobs Monitor', desc: { en: 'Read-only status and live counters for all 5 scheduled backend routes.', hi: '5 automatic daily cron jobs ka status aur env readiness.' } },
      { id: 'security', name: 'Platform Security & Audit', desc: { en: 'Cross-tenant active sessions, admin counts, env readiness and recent audit events.', hi: 'Sabhi companies ke active logins, env status aur security audit trail.' } }
    ],
    tips: {
      en: [
        'Always review Server Logs before rolling back or tweaking tenant integration toggles.'
      ],
      hi: [
        'Koi bhi global toggle badalne se pehle Server Logs zaroor check karein.'
      ]
    },
    relatedIds: ['saas_master', 'admin_message_config', 'offline_rule', 'public_users']
  },
  {
    id: 'admin_message_config',
    categoryId: 'master_admin',
    path: '/admin_message_config',
    iconName: 'MessageCircle',
    masterAdminOnly: true,
    badge: { en: 'Master Admin · 5 Tabs', hi: 'Master Admin · 5 Tabs' },
    title: { en: 'Admin Message Config', hi: 'Admin Message Config' },
    tagline: {
      en: 'Central master gateway configuration for WhatsApp Official, WhatsApp Unofficial, SMS, RCS and Email defaults across tenants.',
      hi: 'Master Admin level par WhatsApp Official/Unofficial, SMS, RCS aur Email ke default gateways configure karein.'
    },
    whoUses: {
      en: 'Platform Master Admin only.',
      hi: 'Sirf Platform Master Admin.'
    },
    prerequisites: {
      en: ['Master Admin account and verified provider credentials.'],
      hi: ['Master Admin account aur verified provider keys.']
    },
    steps: [
      {
        title: { en: 'Select channel tab', hi: 'Channel tab chunein' },
        detail: {
          en: 'Switch between WhatsApp Official, WhatsApp Unofficial, SMS, RCS and Email Setup tabs.',
          hi: 'WhatsApp Official/Unofficial, SMS, RCS ya Email tab chunein.'
        }
      },
      {
        title: { en: 'Update master credentials & templates', hi: 'Default keys & templates save karein' },
        detail: {
          en: 'Maintain system templates, routing rules and default BSP fallback keys securely.',
          hi: 'System templates aur fallback gateway keys securely update karein.'
        }
      }
    ],
    tabs: [
      { id: 'wa_official', name: 'WhatsApp Official', desc: { en: 'Master BSP API defaults.', hi: 'Master BSP API defaults.' } },
      { id: 'wa_unofficial', name: 'WhatsApp Unofficial', desc: { en: 'Master unofficial gateway settings.', hi: 'Master unofficial gateway settings.' } },
      { id: 'sms', name: 'SMS Configuration', desc: { en: 'Global DLT SMS provider settings.', hi: 'Global DLT SMS provider settings.' } },
      { id: 'rcs', name: 'RCS Configuration', desc: { en: 'Global RCS provider settings.', hi: 'Global RCS provider settings.' } },
      { id: 'email', name: 'Email Setup', desc: { en: 'Platform SMTP defaults.', hi: 'Platform SMTP defaults.' } }
    ],
    tips: {
      en: [
        'Test OTP and alert flows immediately after rotating any master email or SMS secret.'
      ],
      hi: [
        'Master SMTP ya SMS key badalne ke baad login OTP turant test kar lein.'
      ]
    },
    relatedIds: ['config_master', 'whatsapp_official', 'email_config']
  },
  {
    id: 'offline_rule',
    categoryId: 'master_admin',
    path: '/offline_rule',
    iconName: 'WifiOff',
    masterAdminOnly: true,
    badge: { en: 'Master Admin', hi: 'Master Admin' },
    title: { en: 'Offline Rule', hi: 'Offline Rule' },
    tagline: {
      en: 'Control offline data caching, queue retry policies and force-sync rules for field and mobile CRM users.',
      hi: 'Mobile aur field staff ke liye offline caching, retry policy aur force-sync rules control karein.'
    },
    whoUses: {
      en: 'Platform Master Admin only.',
      hi: 'Sirf Platform Master Admin.'
    },
    prerequisites: {
      en: ['Master Admin login.'],
      hi: ['Master Admin login zaroori hai.']
    },
    steps: [
      {
        title: { en: 'Review active offline sync rules', hi: 'Offline sync rules check karein' },
        detail: {
          en: 'Inspect which modules allow offline queuing and how often background sync retries run.',
          hi: 'Check karein kaunse modules offline queue support karte hain aur sync interval kya hai.'
        }
      },
      {
        title: { en: 'Trigger force-sync if required', hi: 'Zaroorat par Force Sync karein' },
        detail: {
          en: 'Use force-sync directives carefully during major schema updates so devices pull fresh caches.',
          hi: 'Major update ke baad devices ko fresh cache lene ke liye force-sync carefully use karein.'
        }
      }
    ],
    tabs: [
      { id: 'offline_main', name: 'Offline Sync Controls', desc: { en: 'Caching, queue retry and force-sync management.', hi: 'Caching, retry aur force-sync settings.' } }
    ],
    tips: {
      en: [
        'Avoid aggressive cache wipes during peak field-work hours.'
      ],
      hi: [
        'Peak field hours ke dauran aggressive force cache wipe na chalayein.'
      ]
    },
    relatedIds: ['config_master', 'field_force']
  },
  {
    id: 'public_users',
    categoryId: 'master_admin',
    path: '/public_users',
    iconName: 'Users',
    masterAdminOnly: true,
    badge: { en: 'Master Admin', hi: 'Master Admin' },
    title: { en: 'Public User Management', hi: 'Public User Management' },
    tagline: {
      en: 'Monitor, moderate and manage external customer accounts interacting through the public /chat portal.',
      hi: 'Public /chat portal se judne wale external customer accounts ko monitor aur manage karein.'
    },
    whoUses: {
      en: 'Platform Master Admin only.',
      hi: 'Sirf Platform Master Admin.'
    },
    prerequisites: {
      en: ['Master Admin login.'],
      hi: ['Master Admin login zaroori hai.']
    },
    steps: [
      {
        title: { en: 'Review registered public users', hi: 'Public users list dekhein' },
        detail: {
          en: 'Search external customer accounts by name, email or status inside Public User Management.',
          hi: 'External customer accounts ko naam, email ya status se search karein.'
        }
      },
      {
        title: { en: 'Moderate or block spam accounts', hi: 'Spam accounts manage karein' },
        detail: {
          en: 'Inspect suspicious activity and restrict unauthorized access to keep public chat clean.',
          hi: 'Suspicious ya spam accounts ko restrict/manage karein.'
        }
      }
    ],
    tabs: [
      { id: 'public_main', name: 'Public Users Directory', desc: { en: 'List and controls for /chat customer accounts.', hi: '/chat customer accounts ki list aur controls.' } }
    ],
    tips: {
      en: [
        'Keep internal employee roles strictly separate from external customer role accounts.'
      ],
      hi: [
        'Internal employee accounts aur external customer accounts ko hamesha alag rakhein.'
      ]
    },
    relatedIds: ['config_master', 'saas_master']
  }
];
