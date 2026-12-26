import { PhaseConfig } from '@/types/deepDiagnostic'

/**
 * Deep Diagnostic Phase Questions
 * Four sequential phases assessing business operations maturity — with AI
 * positioned as the execution layer, not the headline (ops-transformation
 * narrative, see docs/OPS-TRANSFORMATION-NARRATIVE-BRIEF.md).
 *
 * ⚠️ Question `id`s and OPTION STRINGS are load-bearing: the deterministic
 * scorer, risk classifier, and score-driver table in
 * services/deepDiagnostic.ts match on the literal option text, and stored
 * answers (localStorage resume + Postgres) contain the old strings. Reword
 * question/title/description/helperText/placeholder freely; never change
 * ids or option strings without a synchronized scorer change +
 * methodologyVersion bump.
 */
export const DEEP_DIAGNOSTIC_PHASES: PhaseConfig[] = [
  {
    id: 'business_objective_kpi',
    title: 'Business Objective & KPI',
    description: 'Define your business goals and how you measure success',
    questions: [
      {
        // 2026-10-11 — where the business operates. Drives regional software
        // picks (local POS/payments/accounting/tax vendors) in the report;
        // falls back to the currency when absent (older answers). Option
        // strings are load-bearing (lib/softwareCatalog.ts marketFromCountry).
        id: 'operating_country',
        question: 'In which country does your business mainly operate?',
        type: 'select',
        options: [
          'Indonesia',
          'Singapore',
          'Malaysia',
          'Australia',
          'United Arab Emirates',
          'Saudi Arabia',
          'Oman',
          'India',
          'Japan',
          'United Kingdom',
          'European Union',
          'United States',
          'Other'
        ],
        helperText: 'Used to recommend software and vendors that are available and compliant where you operate',
        required: true
      },
      {
        id: 'currency',
        question: 'Which currency do you want to use for cost and ROI estimates?',
        type: 'select',
        options: [
          'USD — US Dollar ($)',
          'EUR — Euro (€)',
          'GBP — British Pound (£)',
          'IDR — Indonesian Rupiah (Rp)',
          'SGD — Singapore Dollar (S$)',
          'MYR — Malaysian Ringgit (RM)',
          'AUD — Australian Dollar (A$)',
          'JPY — Japanese Yen (¥)',
          'INR — Indian Rupee (₹)',
          'AED — UAE Dirham (AED)',
          'SAR — Saudi Riyal (SAR)',
          'OMR — Omani Rial (OMR)',
          'Other'
        ],
        required: true
      },
      {
        id: 'industry',
        question: 'What industry does your company operate in?',
        type: 'select',
        options: [
          'Technology / Software',
          'Professional Services / Consulting',
          'E-commerce / Retail',
          'Financial Services / Fintech',
          'Healthcare / Medtech',
          'Manufacturing',
          'Food & Beverages',
          'Logistics / Supply Chain',
          'Education / Edtech',
          'Media / Entertainment',
          'Real Estate / Property',
          'Government / Public Sector',
          'Non-profit / NGO',
          'Other'
        ],
        required: true
      },
      {
        id: 'company_size',
        question: 'What is the size of your company?',
        type: 'radio',
        options: [
          'Solo / Freelancer (1 person)',
          'Micro (2–10 employees)',
          'Small (11–50 employees)',
          'Medium (51–250 employees)',
          'Large (251–1,000 employees)',
          'Enterprise (1,000+ employees)'
        ],
        required: true
      },
      {
        id: 'annual_revenue',
        question: 'What is your approximate annual revenue?',
        type: 'select',
        options: [
          'Pre-revenue / Startup',
          'Under $100k',
          '$100k – $500k',
          '$500k – $1M',
          '$1M – $5M',
          '$5M – $20M',
          '$20M – $100M',
          'Over $100M',
          'Prefer not to say'
        ],
        helperText: 'This helps calibrate ROI estimates to your scale',
        required: false
      },
      {
        id: 'primary_objective',
        question: 'What is the primary business outcome you want to improve?',
        type: 'textarea',
        placeholder: 'Describe your main goal (e.g., reduce operational costs, improve customer experience)',
        helperText: 'Be as specific as possible',
        required: true,
        validation: {
          maxLength: 500
        }
      },
      {
        id: 'quantified_goal',
        question: 'Do you have a quantified target for this objective?',
        type: 'radio',
        options: [
          'Yes, with specific metrics (e.g., reduce costs by 20%)',
          'Yes, but not quantified (e.g., improve efficiency)',
          'No, still exploring'
        ],
        required: true
      },
      {
        id: 'target_metrics',
        question: 'If yes, what are your target metrics?',
        type: 'textarea',
        placeholder: 'e.g., Reduce processing time by 30%, Increase accuracy to 95%',
        helperText: 'Leave blank if not applicable',
        required: false
      },
      {
        id: 'kpi_tracking',
        question: 'How do you currently track these KPIs?',
        type: 'select',
        options: [
          'Automated dashboards',
          'Manual reports',
          'Spreadsheets',
          'Not currently tracked',
          'Other'
        ],
        required: true
      },
      {
        id: 'kpi_baseline',
        question: 'What are the current baseline values for your most important operational KPIs?',
        type: 'textarea',
        placeholder: 'e.g., Order cycle time ~3 days; error rate ~4%; ~1,200 invoices/month',
        helperText: 'Optional — lets the report anchor improvements against your real numbers (not scored)',
        required: false
      },
      {
        id: 'success_timeline',
        question: 'What is your expected timeline for achieving these goals?',
        type: 'select',
        options: [
          '1-3 months',
          '3-6 months',
          '6-12 months',
          '12+ months',
          'Flexible/Ongoing'
        ],
        required: true
      },
      {
        // 2026-10-10 — capacity value. Feeds ONLY the separate "hiring cost
        // avoided" line in the Financial Case (capacityAvoidance in
        // services/deepDiagnostic.ts), never the headline savings or any
        // score. Option strings are load-bearing (matched literally) and
        // frozen once shipped. Optional: absent / 'Not sure' → no line.
        id: 'volume_growth_12m',
        question: 'How much do you expect your operational volume (orders, transactions, customers) to grow in the next 12 months?',
        type: 'select',
        options: [
          'No growth expected',
          'Up to 25%',
          '25-50%',
          '50-75%',
          '75-100%',
          'More than 100%',
          'Not sure'
        ],
        helperText: 'Optional — lets the report value the hiring that automation helps you avoid as you grow (shown separately, never mixed into the savings)',
        required: false
      }
    ]
  },
  {
    id: 'data_process_readiness',
    title: 'Operations & Data Foundation',
    description: 'Assess how your core processes and data actually run today',
    questions: [
      {
        id: 'data_centralization',
        question: 'How centralized is your data?',
        type: 'radio',
        options: [
          'Fully centralized in a data warehouse/lake',
          'Partially centralized across some systems',
          'Siloed across departments',
          'No centralization'
        ],
        required: true
      },
      {
        id: 'data_quality',
        question: 'How would you rate your data quality?',
        type: 'radio',
        options: [
          'High quality, clean, and consistent',
          'Good quality with minor issues',
          'Moderate quality, needs cleanup',
          'Poor quality, significant issues'
        ],
        required: true
      },
      {
        id: 'process_documentation',
        question: 'What percentage of your key processes are documented?',
        type: 'select',
        options: [
          '0-25%',
          '25-50%',
          '50-75%',
          '75-100%'
        ],
        required: true
      },
      {
        id: 'workflow_standardization',
        question: 'How standardized are your workflows?',
        type: 'radio',
        options: [
          'Fully standardized with clear procedures',
          'Mostly standardized with some variations',
          'Some standardization, mostly ad-hoc',
          'Completely ad-hoc'
        ],
        required: true
      },
      {
        id: 'process_ownership',
        question: 'Who owns your core processes day-to-day?',
        type: 'radio',
        options: [
          'Clear owners with documented accountability',
          'Owners exist but accountability is informal',
          'Key processes depend on one or two specific people',
          'No clear ownership'
        ],
        helperText: 'Optional — person-dependency is a key operational risk signal (not scored)',
        required: false
      },
      {
        id: 'system_integration',
        question: 'What is your current level of system integration?',
        type: 'radio',
        options: [
          'Fully integrated with APIs and automation',
          'Some integration between key systems',
          'Disconnected systems with manual data transfer',
          'No integration'
        ],
        required: true
      },
      {
        id: 'automation_current',
        question: 'What percentage of your processes are currently automated?',
        type: 'select',
        options: [
          '0-10%',
          '10-25%',
          '25-50%',
          '50-75%',
          '75-100%'
        ],
        required: true
      },
      {
        // Replaces the team-wide `manual_hours_weekly` (still read for answers saved before 2026-11-06). A single
        // team-total bucket ignored how many people there were: "under 10 hours" meant 5 hours for 1 person or for 50.
        // The team total is now per-person hours x the team size answered below (lib/teamHours.ts).
        id: 'manual_hours_per_person',
        question: 'On average, how many hours per week does ONE person on your team spend on repetitive manual tasks?',
        type: 'select',
        options: [
          'Under 2 hours/person/week',
          '2-5 hours/person/week',
          '5-10 hours/person/week',
          '10-20 hours/person/week',
          'Over 20 hours/person/week',
          'Not sure'
        ],
        helperText: 'Per person, not for the whole team. Your team size (next questions) is multiplied in automatically and shown in the report.',
        required: false
      },
      {
        id: 'fte_count',
        question: 'How many full-time employees (FTEs) are in scope for automation?',
        type: 'select',
        options: [
          '1-5 FTEs',
          '6-15 FTEs',
          '16-50 FTEs',
          '51-200 FTEs',
          'Over 200 FTEs',
          'Not sure'
        ],
        helperText: 'Multiplied by the hours per person above to get the team\'s total manual hours, which drives the savings estimate',
        required: false
      },
      {
        // Optional. When given, labour savings are valued at this figure instead of a
        // market benchmark (which can be far off for a given company). The unit is the
        // currency picked in the first phase. Guarded in calculateROI against a monthly
        // salary typed into an hourly field.
        id: 'hourly_cost',
        question: 'What does one hour of work by the people doing this manual work cost your business?',
        type: 'number',
        placeholder: 'e.g. 50000',
        helperText: 'Per person, in the currency you selected: monthly salary plus benefits, divided by about 173 working hours. Leave empty to use a market benchmark estimate, which is less accurate.',
        required: false,
        validation: { min: 1 }
      },
      {
        // D2 — confidence-source signal. Qualifies the manual-hours / FTE
        // estimates above: it feeds ONLY the confidence label on the ROI
        // projection (dampConfidenceByEstimateBasis in
        // services/deepDiagnostic.ts), never any figure. Both the `id` and the
        // option strings are load-bearing per the header rule — the damping
        // logic matches on the literal option text, so they are frozen once
        // shipped. Optional, like the other quantitative-qualifier questions;
        // an absent answer is treated as neutral (no confidence change).
        id: 'estimate_basis',
        question: 'How were the time and workload estimates above arrived at?',
        type: 'radio',
        options: [
          'Rough estimate / gut feel',
          'Informal tracking (notes, spreadsheets)',
          'Formal time-tracking system'
        ],
        helperText: 'More rigorous tracking raises the confidence rating on your financial projections.',
        required: false
      },
      {
        id: 'data_infrastructure',
        question: 'What best describes your current data infrastructure?',
        // 2026-08-25: radio → multiselect. Real stacks mix tiers (spreadsheets
        // AND a database), and forcing one pick under-captured the truth.
        // Consumers in services/deepDiagnostic.ts use substring matching via
        // answerIncludes(), which handles both string (old saved answers) and
        // string[] (new) — scoring takes the highest-maturity tier selected.
        type: 'multiselect',
        options: [
          'Spreadsheets / manual files',
          'Databases (SQL / NoSQL)',
          'Data warehouse or data lake',
          'Modern data platform (streaming, catalog, governance)'
        ],
        helperText: 'Higher-maturity data platforms shorten automation time-to-value',
        required: false
      },
      {
        // Separate axis from data_infrastructure (tech stack): this is about
        // field-level data discipline — how data is captured at the point it
        // happens, before it ever reaches a system. Options are ordered
        // best-to-worst; scoreData() in services/deepDiagnostic.ts matches on
        // the literal option text, so both the id and option strings are
        // load-bearing once shipped.
        id: 'data_capture_method',
        question: 'How is your day-to-day operational data typically captured at the point it happens?',
        // 2026-08-25: radio → multiselect — field reality is mixed (POS at
        // the till, WhatsApp photos from the warehouse). scoreData() matches
        // via answerIncludes(); the best/worst scoring below picks the
        // single best and single worst signal across selections.
        type: 'multiselect',
        options: [
          'Directly into a digital system (form/app/POS) at the point of work',
          'Spreadsheet, filled in manually on a regular basis',
          'Written on paper/notebook, then re-entered into a system later',
          'Written notes photographed and sent via WhatsApp/chat, with no structured re-entry',
          'No systematic record — relies on memory'
        ],
        helperText: 'This is about day-to-day data discipline in the field, separate from what systems you use to store it',
        required: false
      }
    ]
  },
  {
    id: 'risk_constraints',
    title: 'Risk & Constraints',
    description: 'Identify potential risks and organizational constraints',
    questions: [
      {
        id: 'budget_allocated',
        question: 'Do you have a dedicated budget for operational improvement and automation?',
        type: 'radio',
        options: [
          'Yes, with specific allocation',
          'Yes, but flexible/exploratory',
          'No, but exploring options',
          'No budget currently'
        ],
        required: true
      },
      {
        id: 'budget_range',
        question: 'If yes, what is your budget range?',
        type: 'select',
        options: [
          'Under $10k',
          '$10k - $50k',
          '$50k - $100k',
          '$100k - $500k',
          'Over $500k',
          'Not applicable'
        ],
        required: false
      },
      {
        id: 'leadership_alignment',
        question: 'How aligned is your leadership on operational transformation?',
        type: 'radio',
        options: [
          'Fully aligned and championing',
          'Supportive but cautious',
          'Some interest, needs convincing',
          'No alignment or interest'
        ],
        required: true
      },
      {
        id: 'change_readiness',
        question: 'How ready is your organization for change?',
        type: 'radio',
        options: [
          'Embracing change actively',
          'Open to change with proper planning',
          'Cautious about change',
          'Resistant to change'
        ],
        required: true
      },
      {
        id: 'compliance_requirements',
        question: 'Do you have specific compliance or regulatory requirements?',
        type: 'multiselect',
        options: [
          'GDPR',
          'HIPAA',
          'SOC 2',
          'ISO 27001',
          'Industry-specific regulations',
          'None',
          'Other'
        ],
        helperText: 'Select all that apply',
        required: true
      },
      {
        id: 'risk_tolerance',
        question: 'What is your organization\'s risk tolerance for operational change and automation?',
        type: 'radio',
        options: [
          'High - willing to experiment and iterate',
          'Moderate - balanced approach',
          'Low - prefer proven solutions',
          'Very low - extremely cautious'
        ],
        required: true
      },
      {
        id: 'target_automation',
        question: 'What is your target automation level within 12 months?',
        type: 'select',
        options: [
          '10-25%',
          '25-50%',
          '50-75%',
          '75-90%',
          '90%+'
        ],
        helperText: 'Used to calculate projected ROI and savings',
        required: false
      },
      {
        id: 'data_residency',
        question: 'Do you have data residency or data sovereignty requirements?',
        type: 'radio',
        options: [
          'Yes — data must stay in-country',
          'Yes — specific cloud regions required',
          'No specific requirements',
          'Not sure'
        ],
        helperText: 'Affects which AI infrastructure options are available',
        required: false
      },
      {
        id: 'ai_governance',
        question: 'Do you have AI governance or an oversight process?',
        type: 'radio',
        options: [
          'No AI governance',
          'Informal / ad-hoc oversight',
          'Formal AI governance & oversight'
        ],
        helperText: 'Governance is a gating factor for enterprise AI adoption',
        required: false
      },
      {
        id: 'ai_data_privacy',
        question: 'How do you handle data privacy & security for AI systems?',
        type: 'radio',
        options: [
          'No formal data privacy policy',
          'Basic privacy policy',
          'Formal privacy policy with controls (DPIA, access controls, audit)'
        ],
        helperText: 'Privacy controls determine which data can be used for AI',
        required: false
      }
    ]
  },
  {
    id: 'ai_opportunity_mapping',
    title: 'Bottlenecks & Opportunities',
    description: 'Pinpoint what slows the business down and where to improve first',
    questions: [
      {
        id: 'pain_points',
        question: 'What are your top 3 operational pain points?',
        type: 'textarea',
        placeholder: 'List your biggest challenges (one per line)',
        helperText: 'Be specific about what causes delays, errors, or inefficiencies',
        required: true,
        validation: {
          maxLength: 1000
        }
      },
      {
        id: 'manual_processes',
        question: 'Which processes consume the most manual effort?',
        type: 'textarea',
        placeholder: 'Describe time-consuming manual tasks',
        helperText: 'Include approximate time spent per week if known',
        required: true,
        validation: {
          maxLength: 1000
        }
      },
      {
        id: 'pain_point_hours',
        question: 'Roughly how many hours per week does your WHOLE team spend on each pain point above?',
        type: 'textarea',
        placeholder: 'e.g., Invoice entry 10 hrs/week; chasing approvals 5 hrs/week',
        helperText: 'Add up everyone involved: 3 people at 4 hours each is 12 hours. Optional and not scored, but it makes the cost estimates in your report more accurate.',
        required: false
      },
      {
        id: 'decision_speed',
        question: 'How fast can your organization make decisions on new initiatives?',
        type: 'radio',
        options: [
          'Hours to days',
          'Days to weeks',
          'Weeks to months',
          'Months or longer'
        ],
        required: true
      },
      {
        id: 'internal_capability',
        question: 'What is your internal technical capability for automation and AI?',
        type: 'radio',
        options: [
          'Strong AI team with experience',
          'Some AI knowledge, need guidance',
          'Limited technical skills',
          'No technical team'
        ],
        required: true
      },
      {
        id: 'preferred_approach',
        question: 'What is your preferred approach to implementing these improvements?',
        type: 'radio',
        options: [
          'Build in-house with internal team',
          'Partner with external experts',
          'Hybrid approach (internal + external)',
          'Not sure yet'
        ],
        required: true
      },
      {
        id: 'priority_areas',
        question: 'Which areas are highest priority for operational improvement?',
        type: 'multiselect',
        options: [
          'Customer service/support',
          'Sales and marketing',
          'Operations and logistics',
          'Finance and accounting',
          'HR and recruitment',
          'Product development',
          'Data analysis and reporting',
          'Other'
        ],
        helperText: 'Select all that apply',
        required: true
      },
      {
        id: 'prior_ai_attempts',
        question: 'Have you previously attempted AI or automation implementation?',
        type: 'radio',
        options: [
          'Yes — successful, currently in use',
          'Yes — partially successful, some still running',
          'Yes — unsuccessful or abandoned',
          'No — this is our first attempt',
          'Currently in pilot/evaluation'
        ],
        helperText: 'Prior experience helps calibrate implementation risk',
        required: false
      },
      {
        id: 'delay_consequence',
        question: 'What is the consequence of delaying these operational improvements by 6-12 months?',
        // 2026-08-25: radio → multiselect — delay consequences compound
        // (efficiency AND revenue AND competitive position), not either/or.
        type: 'multiselect',
        options: [
          'Significant competitive disadvantage',
          'Continued operational inefficiency and cost',
          'Missed revenue or growth opportunity',
          'Minimal impact — timing is flexible',
          'Not sure'
        ],
        required: false
      }
    ]
  }
]

/**
 * Display-only English label overrides, keyed by the canonical option string.
 * The stored value (and industryBenchmarks / scorer keys) never change.
 */
export const EN_OPTION_DISPLAY: Record<string, string> = {
  'Professional Services / Consulting': 'Consulting / Professional Services',
}
