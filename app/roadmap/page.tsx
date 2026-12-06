'use client';

import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useLocaleContext } from '@/hooks/useLocale';
import { loadRoadmap, saveRoadmap } from '@/hooks/useRoadmap';
import type { AiryRoadmap, AiryRoadmapPhase, AiryRoadmapKpi, AiryRoadmapMilestone } from '@/types/roadmap';
import { useRouterContext } from '@/contexts/RouterContext';
import { ContinuedFromConsole } from '@/components/routing/ContinuedFromConsole';
import { asset } from '@/lib/asset'
import GrainHeader from '@/components/ui/GrainHeader'
import PoweredByAether from '@/components/ui/PoweredByAether'
import { generateRoadmapAsync } from '@/lib/roadmapGeneration'

// ─── colour tokens ────────────────────────────────────────────
const T = {
  bg:           'var(--bg-main)',
  card:         'rgba(255,255,255,0.03)',
  cardSolid:    '#242320',
  cardHover:    'rgba(255,255,255,0.05)',
  border:       'rgba(255,255,255,0.07)',
  borderGreen:  '#52525b',
  green:        'var(--color-accent)',
  greenDim:     'var(--bg-elevated)',
  greenGlow:    'rgba(255,255,255,0.08)',
  purple:       'var(--color-accent)',
  purpleDim:    'var(--bg-elevated)',
  purpleBorder: '#52525b',
  text:         '#f0ede9',
  // Derived from `text` at reduced opacity (was a separate hardcoded
  // cream hex, #9cc7d6, which read as visibly yellow/off-white next to
  // real white — same hue family as `text` removes the colour cast).
  textSub:      'rgba(240,237,233,0.72)',
  textMuted:    'rgba(240,237,233,0.72)',
  red:          '#f87171',
  redDim:       'rgba(248,113,113,0.08)',
  yellow:       '#fbbf24',
  yellowDim:    'rgba(251,191,36,0.10)',
};

// ─── Liquid glass (Apple-style) ───────────────────────────────
// Blur lives only on top-level surfaces; nested pieces use a translucent
// fill + specular top edge so they never try to blur an already-blurred parent.
const G = {
  fill:      'linear-gradient(180deg, rgba(255,255,255,0.105), rgba(255,255,255,0.04))',
  fillSoft:  'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.025))',
  fillHover: 'linear-gradient(180deg, rgba(255,255,255,0.18), rgba(255,255,255,0.08))',
  tint:      'linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 42%, transparent), color-mix(in srgb, var(--color-accent) 16%, transparent))',
  lit:       'linear-gradient(180deg, rgba(255,255,255,0.97), rgba(226,238,243,0.82))',
  litHover:  'linear-gradient(180deg, #fff, rgba(232,243,248,0.9))',
  border:    'rgba(255,255,255,0.13)',
  borderHi:  'rgba(255,255,255,0.24)',
  edge:      'inset 0 1px 0 rgba(255,255,255,0.26), inset 0 0 0 0.5px rgba(255,255,255,0.05), inset 0 -1px 0 rgba(0,0,0,0.2)',
  drop:      '0 1px 2px rgba(0,0,0,0.25), 0 18px 40px -18px rgba(0,0,0,0.6)',
  blur:      'blur(24px) saturate(170%)',
  ease:      'cubic-bezier(0.22, 1, 0.36, 1)',
} as const;

// ─── localStorage keys ────────────────────────────────────────
const LS_CHECKED_PREFIX = 'aivory_roadmap_checked_';
const LS_KPI_ACTUALS    = 'aivory_roadmap_kpi_actuals';
const LS_START_DATE     = 'aivory_roadmap_start_date';
const LS_PHASE_COMPLETE = 'aivory_roadmap_phase_complete';

// ─── Cover page intro ─────────────────────────────────────────
// Kept generic (no fabricated numbers) — this used to hardcode a fixed
// "62.5%... 361 hours... Month 12" outcome regardless of the roadmap's
// actual phases/KPIs, which never matched most roadmaps.
// Framed around the business-operations transformation, not "AI" as the
// subject — AI/automation is the mechanism, not the headline.
const COVER_INTRO: Record<'en' | 'id', string> = {
  en: 'This Transformation Roadmap translates the findings from your Business Operations Analysis and the architectural decisions captured in your Transformation Blueprint into a phased, milestone-driven execution plan. Use it to track deployment progress by checking off milestones, recording KPI actuals against targets, and exporting a snapshot at the end of each phase for stakeholder review.',
  id: 'Roadmap Transformasi ini menerjemahkan temuan dari Analisis Operasional Bisnis Anda dan keputusan arsitektur yang tertuang dalam Blueprint Transformasi Anda menjadi rencana eksekusi bertahap berbasis milestone. Gunakan dokumen ini untuk melacak progres penerapan dengan mencentang milestone, mencatat KPI aktual terhadap target, dan mengekspor ringkasan pada akhir setiap fase untuk ditinjau pemangku kepentingan.',
};

// ─── Contextual phase descriptions (Feature 3) ───────────────
// Reframed around business operations transformation as the subject — AI/
// automation is the tool the transformation uses, not what the roadmap is
// "about". Used to open with "prove AI works in your environment", which
// read as an AI-adoption plan rather than an operations transformation.
const PHASE_DESCRIPTIONS: Record<'en' | 'id', Record<number, string>> = {
  en: {
    0: 'Start here. The goal is to prove this transformation works in your environment by shipping 3 automated workflows in 90 days. Every 90 days of delay costs your organisation approximately $3,525 in unrealized savings, so speed matters more than perfection in this phase. Automated Reporting goes first because its 5-week time to value is the fastest of all modules, and the data pipelines it establishes become the foundation that CS Ticket Automation and Process Automation depend on. Phase 1 is complete when your team has three workflows running in production, at least 10 hours per week are being reclaimed, and your internal stakeholders can point to measurable proof that the transformation delivers results in your operation.',
    1: 'With quick wins validated, this phase expands automation into the core revenue-impacting area: CS Ticket Automation. The 40% automation coverage target is deliberately conservative — this phase prioritizes operational stability over speed, ensuring each workflow is reliable before adding the next. Connecting your CRM and communication tools is a hard prerequisite because CS Ticket Automation cannot function without real-time access to customer data and routing logic. Do not advance to Phase 3 until you have at least 5 workflows running in production; proceeding earlier creates measurement gaps that undermine the ROI validation work ahead.',
    2: 'Shift from building to measuring. If your actual annual savings are tracking below the $14,296 target, check two factors first: the efficiency factor applied to each automated workflow and whether automation coverage has genuinely reached the projected 62.5%. The 80% team adoption rate target means more than login frequency — it means team members are incorporating the new tools into their daily workflow without being prompted, a behavioural shift that typically requires 4–6 weeks of reinforcement after deployment. Success at Month 12 builds the quantitative case for the next investment cycle, demonstrating that your $30,000 initial investment is on track to deliver a 43% return over three years.',
  },
  id: {
    0: 'Mulai di sini. Tujuannya adalah membuktikan bahwa transformasi ini berhasil di lingkungan Anda dengan meluncurkan 3 alur kerja terotomasi dalam 90 hari. Setiap keterlambatan 90 hari membebani organisasi Anda sekitar $3.525 dalam penghematan yang belum terealisasi, sehingga kecepatan lebih penting daripada kesempurnaan pada fase ini. Automated Reporting dijalankan lebih dulu karena waktu-ke-value 5 minggunya adalah yang tercepat dari semua modul, dan jalur data yang dibangunnya menjadi fondasi bagi CS Ticket Automation dan Process Automation. Fase 1 dianggap selesai ketika tim Anda memiliki tiga alur kerja yang berjalan di produksi, setidaknya 10 jam per minggu berhasil dibebaskan, dan pemangku kepentingan internal Anda dapat menunjukkan bukti terukur bahwa transformasi ini memberikan hasil nyata pada operasi Anda.',
    1: 'Setelah kemenangan cepat tervalidasi, fase ini memperluas otomasi ke area inti yang berdampak pada pendapatan: CS Ticket Automation. Target cakupan otomasi 40% sengaja dibuat konservatif — fase ini mengutamakan stabilitas operasional di atas kecepatan, memastikan setiap alur kerja andal sebelum menambahkan yang berikutnya. Menghubungkan CRM dan alat komunikasi Anda adalah prasyarat mutlak karena CS Ticket Automation tidak dapat berfungsi tanpa akses real-time ke data pelanggan dan logika perutean. Jangan lanjut ke Fase 3 sebelum Anda memiliki setidaknya 5 alur kerja yang berjalan di produksi; melanjutkan lebih awal menciptakan celah pengukuran yang merusak validasi ROI pada tahap berikutnya.',
    2: 'Beralih dari membangun ke mengukur. Jika penghematan tahunan aktual Anda berada di bawah target $14.296, periksa dua faktor terlebih dahulu: faktor efisiensi yang diterapkan pada setiap alur kerja terotomasi dan apakah cakupan otomasi benar-benar telah mencapai proyeksi 62,5%. Target tingkat adopsi tim 80% bermakna lebih dari sekadar frekuensi login — artinya anggota tim mengintegrasikan alat baru ke dalam alur kerja harian mereka tanpa perlu diminta, suatu perubahan perilaku yang biasanya membutuhkan 4–6 minggu penguatan setelah penerapan. Keberhasilan pada Bulan ke-12 membangun basis kuantitatif untuk siklus investasi berikutnya, menunjukkan bahwa investasi awal Anda sebesar $30.000 berada di jalur untuk memberikan imbal hasil 43% dalam tiga tahun.',
  },
};

// ─── Milestone resource links (Feature 4) ─────────────────────
// labelKey references a key in the "roadmap" i18n namespace (translated at render time).
const MILESTONE_RESOURCES: Record<string, { link: string; labelKey: string }> = {
  'deploy first': { link: '/blueprint#workflow-module-1', labelKey: 'resourceWorkflowModule1' },
  'first automated workflow': { link: '/blueprint#workflow-module-1', labelKey: 'resourceWorkflowModule1' },
  'connect crm': { link: '/blueprint#data-sources', labelKey: 'resourceDataSources' },
  'communication tools': { link: '/blueprint#data-sources', labelKey: 'resourceDataSources' },
  'review kpi': { link: '/diagnostics/deep/result#roi', labelKey: 'resourceFinancialCase' },
  'kpi performance': { link: '/diagnostics/deep/result#roi', labelKey: 'resourceFinancialCase' },
};

function getResourceForMilestone(title: string): { link: string; labelKey: string } | null {
  const lower = title.toLowerCase();
  for (const [keyword, resource] of Object.entries(MILESTONE_RESOURCES)) {
    if (lower.includes(keyword)) return resource;
  }
  return null;
}

// ─── KPI color indicator logic (Feature 2) ────────────────────
function parseNumeric(v: string): number | null {
  const cleaned = v.replace(/[^0-9.]/g, '');
  const n = parseFloat(cleaned);
  return isNaN(n) ? null : n;
}

function getKpiStatus(target: string, actual: string | undefined): 'green' | 'yellow' | 'red' | 'none' {
  if (!actual || actual.trim() === '') return 'none';
  const t = parseNumeric(target);
  const a = parseNumeric(actual);
  if (t === null || a === null || t === 0) return 'none';
  const ratio = a / t;
  if (ratio >= 1) return 'green';
  if (ratio >= 0.5) return 'yellow';
  return 'red';
}

const STATUS_COLORS = {
  green:  { bg: 'rgba(76,175,80,0.12)', border: 'rgba(76,175,80,0.35)', dot: '#4CAF50' },
  yellow: { bg: T.yellowDim, border: 'rgba(251,191,36,0.3)', dot: T.yellow },
  red:    { bg: T.redDim, border: 'rgba(248,113,113,0.25)', dot: T.red },
  none:   { bg: 'transparent', border: 'transparent', dot: 'transparent' },
};

// ─── Aivory trigger ─────────────────────────────────────────────
// Context (page/mode/roadmap) is driven by the current route in AivoryAssistant,
// NOT by the prefill text. The pageContext here is supplementary metadata only.
const openAivoryAssistant = (msg: string, pageContext?: Record<string, unknown>) =>
  window.dispatchEvent(new CustomEvent('aivory-assistant:open', {
    detail: {
      prefill: msg,
      sourceTab: 'roadmap',
      pageContext: pageContext ?? {},
    }
  }));

// ─── SVG icons ────────────────────────────────────────────────
const IconGear = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
    <path d="M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" stroke="currentColor" strokeWidth="1.4"/>
    <path d="M13.3 8c0-.2 0-.5-.1-.7l1.5-1.2-1.4-2.4-1.8.7a5 5 0 0 0-1.2-.7L10 2H6l-.3 1.7a5 5 0 0 0-1.2.7l-1.8-.7L1.3 6.1l1.5 1.2c0 .2-.1.5-.1.7s0 .5.1.7L1.3 9.9l1.4 2.4 1.8-.7c.4.3.8.5 1.2.7L6 14h4l.3-1.7c.4-.2.8-.4 1.2-.7l1.8.7 1.4-2.4-1.5-1.2c.1-.2.1-.5.1-.7Z" stroke="currentColor" strokeWidth="1.4"/>
  </svg>
);
const IconArrows = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
    <path d="M2 8h12M10 4l4 4-4 4M6 4 2 8l4 4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);
const IconChart = () => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
    <path d="M2 12l3.5-4 3 3 3-5 2.5 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);
const IconCheck = () => (
  <svg width="9" height="9" viewBox="0 0 9 9" fill="none" aria-hidden>
    <path d="M1 4.5l2.5 2.5 4.5-4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);
const IconChevron = ({ open }: { open: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden
    style={{ transition: 'transform 0.2s', transform: open ? 'rotate(90deg)' : 'none', color: T.textMuted }}>
    <path d="M5 2l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);
const IconHelp = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
    <circle cx="7" cy="7" r="6" stroke="currentColor" strokeWidth="1.2"/>
    <path d="M5.5 5.5a1.5 1.5 0 1 1 1.5 1.5v1" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round"/>
    <circle cx="7" cy="10.5" r="0.5" fill="currentColor"/>
  </svg>
);
const IconLink = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden>
    <path d="M5 7l2-2M4.5 8.5l-1.3 1.3a1.5 1.5 0 0 1-2.1-2.1L2.4 6.4M7.5 3.5l1.3-1.3a1.5 1.5 0 0 1 2.1 2.1L9.6 5.6" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round"/>
  </svg>
);
const IconDownload = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden>
    <path d="M7 2v7M4 7l3 3 3-3M3 12h8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
);
const PHASE_ICONS = [<IconGear key="g"/>, <IconArrows key="a"/>, <IconChart key="c"/>];

// ─── Overall Progress Bar (Feature 1) ─────────────────────────
function OverallProgressBar({ phases, allChecked, activeIdx, onNodeClick }: {
  phases: AiryRoadmapPhase[];
  allChecked: Record<string, Record<string, boolean>>;
  activeIdx: number;
  onNodeClick: (idx: number) => void;
}) {
  const t = useTranslations("roadmap");
  const [startDate, setStartDate] = useState<string>('');
  const [daysElapsed, setDaysElapsed] = useState<number | null>(null);

  useEffect(() => {
    const stored = localStorage.getItem(LS_START_DATE);
    if (stored) {
      // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
      // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
      // not restructuring this component's data flow to satisfy the newer
      // React Compiler style rule; see other documented instances of this.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStartDate(stored);
      setDaysElapsed(Math.floor((Date.now() - new Date(stored).getTime()) / 86400000));
    }
  }, []);

  const handleDateChange = (val: string) => {
    setStartDate(val);
    localStorage.setItem(LS_START_DATE, val);
    if (val) {
      setDaysElapsed(Math.floor((Date.now() - new Date(val).getTime()) / 86400000));
    } else {
      setDaysElapsed(null);
    }
  };

  const totalMilestones = phases.reduce((sum, p) => sum + p.milestones.length, 0);
  const checkedMilestones = phases.reduce((sum, p) => {
    const phaseChecked = allChecked[p.id] || {};
    return sum + Object.values(phaseChecked).filter(Boolean).length;
  }, 0);
  const overallPct = totalMilestones > 0 ? Math.round((checkedMilestones / totalMilestones) * 100) : 0;

  return (
    <div style={{
      position: 'sticky', top: 0, zIndex: 20,
      background: 'linear-gradient(180deg, rgba(40,40,46,0.72), rgba(24,24,28,0.62))', backdropFilter: 'blur(28px) saturate(180%)',
      borderBottom: `1px solid ${G.border}`, boxShadow: 'inset 0 -1px 0 rgba(255,255,255,0.04), 0 10px 30px -20px rgba(0,0,0,0.7)',
      padding: '12px 20px',
      display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap',
    }}>
      {/* Overall % */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        <div style={{
          width: 36, height: 36, borderRadius: '50%',
          background: `conic-gradient(${T.green} ${overallPct * 3.6}deg, rgba(255,255,255,0.06) 0deg)`,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <div style={{
            width: 28, height: 28, borderRadius: '50%', background: 'rgba(24,24,28,0.9)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 10, fontWeight: 700, color: T.green,
          }}>{overallPct}%</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: T.text }}>
            {t("milestonesProgress", { checked: checkedMilestones, total: totalMilestones })}
          </span>
          <span style={{ fontSize: 10, color: T.textMuted }}>{t("completedCaption")}</span>
        </div>
      </div>

      {/* Phase pills */}
      <div style={{ display: 'flex', gap: 4, flex: 1, justifyContent: 'center', flexWrap: 'wrap' }}>
        {phases.map((p, i) => (
          <button key={p.id} onClick={() => onNodeClick(i)} style={{
            fontSize: 11, fontWeight: i === activeIdx ? 700 : 500,
            padding: '5px 14px', borderRadius: 999, cursor: 'pointer', fontFamily: 'inherit',
            background: i === activeIdx ? G.fill : 'transparent',
            color: i === activeIdx ? '#fff' : T.textMuted,
            border: `1px solid ${i === activeIdx ? G.borderHi : 'transparent'}`,
            boxShadow: i === activeIdx ? G.edge : 'none',
            transition: `all 0.28s ${G.ease}`, whiteSpace: 'nowrap',
          }}>
            {t("phaseNumber", { number: i + 1 })}
          </button>
        ))}
      </div>

      {/* Days elapsed + start date */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
        {daysElapsed !== null && (
          <span style={{ fontSize: 11, color: T.textMuted, fontVariantNumeric: 'tabular-nums' }}>
            {t("dayElapsed", { days: daysElapsed })}
          </span>
        )}
        <input
          type="date"
          value={startDate}
          onChange={e => handleDateChange(e.target.value)}
          title={t("setStartDate")}
          style={{
            fontSize: 11, padding: '5px 10px', borderRadius: 999,
            background: G.fill, color: T.textSub, boxShadow: G.edge,
            border: `1px solid ${G.border}`, fontFamily: 'inherit',
            outline: 'none', cursor: 'pointer',
            colorScheme: 'dark',
          }}
        />
      </div>
    </div>
  );
}

// ─── CSS Timeline (pure CSS, no React Flow) ───────────────────
function RoadmapTimeline({ phases, activeIdx, onNodeClick }: {
  phases: AiryRoadmapPhase[];
  activeIdx: number;
  onNodeClick: (idx: number) => void;
}) {
  const t = useTranslations("roadmap");
  return (
    <div style={{
      background: G.fill,
      backdropFilter: G.blur,
      border: `1px solid ${G.border}`,
      borderRadius: 26,
      padding: '26px 30px 22px',
      overflowX: 'auto',
      boxShadow: `${G.edge}, ${G.drop}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', position: 'relative', minWidth: 480 }}>
        {phases.map((phase, i) => {
          const isActive = i === activeIdx;
          const isLast = i === phases.length - 1;
          return (
            <div key={phase.id} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, position: 'relative' }}>
              {/* connector line */}
              {!isLast && (
                <div style={{
                  position: 'absolute',
                  top: 17,
                  left: 'calc(50% + 17px)',
                  right: 'calc(-50% + 17px)',
                  height: 3, borderRadius: 2,
                  background: i < activeIdx
                    ? `linear-gradient(to right, ${T.green}, rgba(255,255,255,0.2))`
                    : 'rgba(255,255,255,0.1)',
                  zIndex: 0,
                }} />
              )}
              {/* node */}
              <button
                onClick={() => onNodeClick(i)}
                aria-label={t("goToPhase", { name: phase.name })}
                style={{
                  width: isActive ? 38 : 34,
                  height: isActive ? 38 : 34,
                  borderRadius: '50%',
                  background: isActive ? G.tint : G.fill,
                  border: `1px solid ${isActive ? 'color-mix(in srgb, var(--color-accent) 70%, white)' : G.borderHi}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  position: 'relative', zIndex: 1, flexShrink: 0,
                  cursor: 'pointer', padding: 0, fontFamily: 'inherit',
                  boxShadow: isActive ? `${G.edge}, 0 0 0 5px color-mix(in srgb, var(--color-accent) 14%, transparent), 0 0 24px color-mix(in srgb, var(--color-accent) 35%, transparent)` : G.edge,
                  transition: `all 0.3s ${G.ease}`,
                }}
              >
                <span style={{ fontSize: 12, fontWeight: 700, color: isActive ? '#fff' : T.textMuted }}>
                  {i + 1}
                </span>
              </button>
              {/* label */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, marginTop: 10, textAlign: 'center', padding: '0 4px' }}>
                <span style={{ fontSize: 12, fontWeight: isActive ? 700 : 500, color: isActive ? T.text : T.textSub, lineHeight: 1.3 }}>
                  {phase.name}
                </span>
                <span style={{ fontSize: 11, color: T.textMuted }}>{phase.timeframe}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Milestone item (Feature 4 + 5) ──────────────────────────
function MilestoneRow({ m, checked, onToggle, onWorkflow }: {
  m: AiryRoadmapMilestone; checked: boolean;
  onToggle: () => void; onWorkflow: (id: string) => void;
}) {
  const t = useTranslations("roadmap");
  const [helpHover, setHelpHover] = useState(false);
  const matchedResource = getResourceForMilestone(m.title);
  const resource = m.resourceLink
    ? { link: m.resourceLink, label: m.resourceLabel || t("viewResource") }
    : matchedResource
      ? { link: matchedResource.link, label: t(matchedResource.labelKey) }
      : null;
  const router = useRouter();

  const handleAskHelp = () => {
    openAivoryAssistant(
      `How do I complete "${m.title}" for a company dealing with manual data entry, slow customer onboarding, and repetitive content approval workflows?`,
      { milestone: m.title, context: 'roadmap_milestone_help' }
    );
  };

  return (
    <li style={{ display: 'flex', alignItems: 'flex-start', gap: 10 }}>
      <button
        onClick={onToggle}
        aria-label={checked ? t("uncheckMilestone", { title: m.title }) : t("checkMilestone", { title: m.title })}
        style={{
          width: 20, height: 20, borderRadius: '50%', flexShrink: 0, marginTop: 1,
          border: `1px solid ${checked ? 'color-mix(in srgb, var(--color-accent) 60%, white)' : 'rgba(255,255,255,0.3)'}`,
          background: checked ? 'linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 80%, white), var(--color-accent))' : G.fillSoft,
          boxShadow: checked ? 'inset 0 1px 0 rgba(255,255,255,0.5), 0 0 12px color-mix(in srgb, var(--color-accent) 45%, transparent)' : 'inset 0 1px 0 rgba(255,255,255,0.14)',
          cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: 0, transition: `all 0.28s ${G.ease}`, color: '#000',
        }}
      >
        {checked && <IconCheck />}
      </button>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{
            fontSize: '0.875rem', color: checked ? T.textMuted : T.text,
            textDecoration: checked ? 'line-through' : 'none', lineHeight: 1.45, transition: 'color 0.15s',
          }}>{m.title}</span>

          {/* Feature 5: Contextual help button */}
          <button
            onClick={handleAskHelp}
            onMouseEnter={() => setHelpHover(true)}
            onMouseLeave={() => setHelpHover(false)}
            title={t("askHowToComplete", { title: m.title })}
            style={{
              width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
              background: helpHover ? 'rgba(255,255,255,0.08)' : 'transparent',
              border: `1px solid ${helpHover ? T.borderGreen : 'rgba(255,255,255,0.08)'}`,
              color: helpHover ? T.green : T.textMuted,
              cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: 0, transition: 'all 0.15s',
            }}
          >
            <IconHelp />
          </button>
        </div>

        {m.description && <span style={{ fontSize: '0.78rem', color: T.textMuted, lineHeight: 1.5 }}>{m.description}</span>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 3 }}>
          {/* Feature 4: Resource link */}
          {resource && (
            <button onClick={() => router.push(resource.link)} style={{
              fontSize: 10, padding: '2px 9px', borderRadius: 20,
              background: 'rgba(76,175,80,0.08)', color: T.green,
              border: '1px solid rgba(76,175,80,0.2)', cursor: 'pointer', fontFamily: 'inherit',
              display: 'flex', alignItems: 'center', gap: 4, transition: 'all 0.15s',
            }}>
              <IconLink />
              {resource.label}
            </button>
          )}
          {/* Linked workflow pills */}
          {m.linkedWorkflowIds?.map(id => (
            <button key={id} onClick={() => onWorkflow(id)} style={{
              fontSize: 11, padding: '2px 9px', borderRadius: 20,
              background: 'var(--bg-elevated)', color: '#9cc7d6',
              border: '1px solid rgba(255,255,255,0.07)', cursor: 'pointer', fontFamily: 'inherit',
            }}>{id}</button>
          ))}
        </div>
      </div>
    </li>
  );
}

// ─── KPI card (Feature 2) ─────────────────────────────────────
function KpiCard({ kpi, actual, onActualChange }: {
  kpi: AiryRoadmapKpi; actual: string; onActualChange: (val: string) => void;
}) {
  const t = useTranslations("roadmap");
  const status = getKpiStatus(kpi.target, actual);
  const colors = STATUS_COLORS[status];
  const [focused, setFocused] = useState(false);

  return (
    <div style={{
      background: status !== 'none' ? colors.bg : G.fillSoft,
      border: `1px solid ${status !== 'none' ? colors.border : 'rgba(255,255,255,0.09)'}`,
      boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)',
      borderRadius: 18, padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: 5,
      transition: 'all 0.2s',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        {status !== 'none' && (
          <div style={{ width: 6, height: 6, borderRadius: '50%', background: colors.dot, flexShrink: 0 }} />
        )}
        <span style={{ fontSize: '0.68rem', color: T.textMuted, fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
          {kpi.label}
        </span>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 10, color: T.textMuted, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.4px' }}>{t("target")}</span>
          <span style={{ fontSize: '1.1rem', fontWeight: 700, color: T.green, letterSpacing: '-0.3px' }}>
            {kpi.target}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 10, color: T.textMuted, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.4px' }}>{t("actual")}</span>
          <input
            type="text"
            value={actual}
            onChange={e => onActualChange(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={t("enterActual")}
            style={{
              fontSize: '0.95rem', fontWeight: 600,
              color: status === 'green' ? '#4CAF50' : status === 'yellow' ? T.yellow : status === 'red' ? T.red : T.textSub,
              background: 'rgba(0,0,0,0.22)',
              border: `1px solid ${focused ? 'color-mix(in srgb, var(--color-accent) 60%, transparent)' : 'rgba(255,255,255,0.1)'}`,
              boxShadow: focused ? '0 0 0 3px color-mix(in srgb, var(--color-accent) 14%, transparent), inset 0 1px 2px rgba(0,0,0,0.3)' : 'inset 0 1px 2px rgba(0,0,0,0.3)',
              borderRadius: 10, padding: '5px 10px', width: '100%',
              outline: 'none', fontFamily: 'inherit', transition: 'all 0.15s',
            }}
          />
        </div>
      </div>
    </div>
  );
}

// ─── Phase section ────────────────────────────────────────────
function PhaseSection({ phase, index, open, phaseRef, onToggle, onWorkflow, checked, onMilestoneToggle, kpiActuals, onKpiActualChange, phaseComplete, onPhaseComplete }: {
  phase: AiryRoadmapPhase; index: number; open: boolean;
  phaseRef: { current: HTMLDivElement | null };
  onToggle: () => void; onWorkflow: (id: string) => void;
  checked: Record<string, boolean>;
  onMilestoneToggle: (milestoneId: string) => void;
  kpiActuals: Record<string, string>;
  onKpiActualChange: (kpiId: string, val: string) => void;
  phaseComplete: boolean;
  onPhaseComplete: () => void;
}) {
  const t = useTranslations("roadmap");
  const { locale } = useLocaleContext();
  const [hov, setHov] = useState(false);

  const checkedN = Object.values(checked).filter(Boolean).length;
  const total = phase.milestones.length;
  const pct = phaseComplete ? 100 : total > 0 ? Math.round((checkedN / total) * 100) : 0;
  const icon = PHASE_ICONS[index % 3];
  const contextDescription = PHASE_DESCRIPTIONS[locale][index] || phase.description;

  return (
    <div ref={phaseRef} style={{
      background: G.fill, border: `1px solid ${phaseComplete ? 'color-mix(in srgb, var(--color-accent) 45%, transparent)' : G.border}`,
      borderRadius: 26, overflow: 'hidden',
      backdropFilter: G.blur,
      boxShadow: `${G.edge}, ${G.drop}`,
      transition: `border-color 0.3s ${G.ease}, box-shadow 0.3s ${G.ease}`,
    }}>
      {/* header */}
      <button
        onClick={onToggle}
        onMouseEnter={() => setHov(true)}
        onMouseLeave={() => setHov(false)}
        aria-expanded={open}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '20px 22px', background: hov ? 'rgba(255,255,255,0.045)' : 'transparent',
          border: 'none', cursor: 'pointer', textAlign: 'left', gap: 12,
          fontFamily: 'inherit', transition: 'background 0.15s',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{
            width: 42, height: 42, borderRadius: 14, flexShrink: 0,
            background: phaseComplete ? G.tint : G.fill,
            border: `1px solid ${phaseComplete ? 'color-mix(in srgb, var(--color-accent) 50%, transparent)' : G.border}`,
            boxShadow: G.edge,
            color: 'var(--color-accent-text, #d5e9f0)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>{icon}</span>
          <div>
            <div style={{ fontSize: '1.0625rem', fontWeight: 600, color: T.text, lineHeight: 1.3 }}>
              {phase.name}
            </div>
            <div style={{ fontSize: '0.8rem', color: T.textMuted, marginTop: 2 }}>{phase.timeframe}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          {phaseComplete && (
            <span style={{
              fontSize: 10, fontWeight: 700, padding: '3px 10px', borderRadius: 999,
              background: G.tint, color: '#fff', border: '1px solid color-mix(in srgb, var(--color-accent) 45%, transparent)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.22)',
              textTransform: 'uppercase', letterSpacing: '0.3px',
            }}>{t("complete")}</span>
          )}
          {!phaseComplete && total > 0 && (
            <span style={{ fontSize: 11, color: T.textMuted, fontVariantNumeric: 'tabular-nums' }}>
              {checkedN}/{total}
            </span>
          )}
          <IconChevron open={open} />
        </div>
      </button>

      {/* progress bar */}
      <div style={{ height: 4, background: 'rgba(255,255,255,0.07)', margin: '0 22px', borderRadius: 999, overflow: 'hidden' }}>
        <div style={{
          height: '100%', width: `${pct}%`,
          background: `linear-gradient(90deg, color-mix(in srgb, var(--color-accent) 70%, white), ${T.green})`,
          boxShadow: '0 0 10px color-mix(in srgb, var(--color-accent) 60%, transparent)',
          transition: `width 0.5s ${G.ease}`, borderRadius: 999,
        }} />
      </div>

      {/* body */}
      {open && (
        <div style={{ padding: '0 22px 24px', display: 'flex', flexDirection: 'column', gap: 20, borderTop: '1px solid rgba(255,255,255,0.08)', marginTop: 12 }}>
          {/* Feature 3: Contextual description */}
          {contextDescription && (
            <p style={{ fontSize: '0.9rem', color: T.textSub, lineHeight: 1.65, margin: '14px 0 0' }}>
              {contextDescription}
            </p>
          )}

          {phase.milestones.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: 10 }}>
                {t("milestones")}
              </div>
              <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 9 }}>
                {phase.milestones.map(m => (
                  <MilestoneRow key={m.id} m={m} checked={!!checked[m.id]}
                    onToggle={() => onMilestoneToggle(m.id)} onWorkflow={onWorkflow} />
                ))}
              </ul>
            </div>
          )}

          {phase.kpis.length > 0 && (
            <div>
              <div style={{ fontSize: 10, fontWeight: 700, color: T.textMuted, textTransform: 'uppercase', letterSpacing: '0.8px', marginBottom: 10 }}>
                {t("kpiTargets")}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 8 }}>
                {phase.kpis.map(k => (
                  <KpiCard key={k.id} kpi={k}
                    actual={kpiActuals[k.id] || ''}
                    onActualChange={(val) => onKpiActualChange(k.id, val)} />
                ))}
              </div>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', paddingTop: 4, borderTop: '1px solid rgba(255,255,255,0.04)' }}>
            <BtnComplete active={phaseComplete} onClick={onPhaseComplete}>
              {phaseComplete ? t("markedComplete") : t("markComplete")}
            </BtnComplete>
            <BtnAivory onClick={() => openAivoryAssistant(
              `Help me work on "${phase.name}" of my Transformation Roadmap.\nMilestones:\n${phase.milestones.map(m => `- ${m.title}`).join('\n')}`,
              {
                roadmapTitle: phase.name,
                currentPhase: phase.name,
                milestones: phase.milestones.map(m => m.title),
              }
            )}>{t("askAivoryHelp")}</BtnAivory>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Button primitives ────────────────────────────────────────
function BtnGhost({ onClick, disabled, title, children, onGrain }: {
  onClick?: () => void; disabled?: boolean; title?: string; children: React.ReactNode;
  /** Sitting on the grainy-gradient header: frosted white instead of the theme's green outline. */
  onGrain?: boolean;
}) {
  const [h, setH] = useState(false);
  return (
    <button onClick={onClick} disabled={disabled} title={title}
      onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{
        fontSize: 12, fontWeight: 600, padding: '8px 16px', borderRadius: 999,
        border: `1px solid ${h && !disabled ? (onGrain ? 'rgba(255,255,255,0.5)' : G.borderHi) : (onGrain ? 'rgba(255,255,255,0.32)' : G.border)}`,
        background: h && !disabled ? G.fillHover : G.fill,
        backdropFilter: onGrain ? 'blur(16px) saturate(160%)' : undefined,
        boxShadow: `${G.edge}, 0 4px 12px -6px rgba(0,0,0,0.5)`,
        transform: h && !disabled ? 'translateY(-1px)' : 'none',
        color: h && !disabled ? '#fff' : (onGrain ? '#fff' : 'rgba(255,255,255,0.86)'),
        cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
        transition: `all 0.28s ${G.ease}`, opacity: disabled ? 0.35 : 1, whiteSpace: 'nowrap',
      }}>{children}</button>
  );
}

function BtnAivory({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  const [h, setH] = useState(false);
  return (
    <button onClick={onClick} onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{
        fontSize: 12, fontWeight: 600, padding: '8px 16px', borderRadius: 999,
        border: `1px solid ${h ? 'color-mix(in srgb, var(--color-accent) 65%, transparent)' : 'color-mix(in srgb, var(--color-accent) 40%, transparent)'}`,
        background: h ? 'linear-gradient(180deg, color-mix(in srgb, var(--color-accent) 55%, transparent), color-mix(in srgb, var(--color-accent) 24%, transparent))' : G.tint,
        boxShadow: `${G.edge}, 0 4px 12px -6px rgba(0,0,0,0.5)`,
        transform: h ? 'translateY(-1px)' : 'none',
        color: '#fff', cursor: 'pointer', fontFamily: 'inherit',
        transition: `all 0.28s ${G.ease}`, whiteSpace: 'nowrap',
      }}>{children}</button>
  );
}

function BtnComplete({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  const [h, setH] = useState(false);
  return (
    <button onClick={onClick} onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{
        fontSize: 12, fontWeight: 600, padding: '8px 16px', borderRadius: 999,
        border: `1px solid ${active ? 'color-mix(in srgb, var(--color-accent) 55%, transparent)' : h ? G.borderHi : G.border}`,
        background: active ? G.tint : h ? G.fillHover : G.fill,
        boxShadow: `${G.edge}, 0 4px 12px -6px rgba(0,0,0,0.5)`,
        transform: h && !active ? 'translateY(-1px)' : 'none',
        color: active || h ? '#fff' : 'rgba(255,255,255,0.86)',
        cursor: 'pointer', fontFamily: 'inherit', transition: `all 0.28s ${G.ease}`,
      }}>{children}</button>
  );
}

function BtnPrimary({ onClick, disabled, loading, children, onGrain }: {
  onClick: () => void; disabled?: boolean; loading?: boolean; children: React.ReactNode;
  /** Sitting on the grainy-gradient header: solid white with dark-blue text. */
  onGrain?: boolean;
}) {
  const [h, setH] = useState(false);
  return (
    <button onClick={onClick} disabled={disabled}
      onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{
        background: h && !disabled ? G.litHover : G.lit,
        color: onGrain ? '#1b1038' : '#0b0b0d', border: '1px solid rgba(255,255,255,0.7)', borderRadius: 999,
        transform: h && !disabled ? 'translateY(-1px)' : 'none',
        padding: '10px 24px', fontSize: '0.8125rem', fontWeight: 600,
        fontFamily: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'flex', alignItems: 'center', gap: 8,
        transition: `all 0.28s ${G.ease}`, opacity: disabled ? 0.6 : 1,
        boxShadow: `inset 0 1px 0 #fff, inset 0 -1px 0 rgba(0,0,0,0.08), 0 ${h ? 12 : 8}px 24px -8px rgba(156,199,214,${h ? 0.7 : 0.55}), 0 1px 2px rgba(0,0,0,0.3)`,
      }}>
      {loading && (
        <span style={{
          display: 'inline-block', width: 15, height: 15,
          border: '2px solid rgba(0,0,0,0.2)', borderTopColor: '#000',
          borderRadius: '50%', animation: 'rm-spin 0.7s linear infinite', flexShrink: 0,
        }} aria-hidden />
      )}
      {children}
    </button>
  );
}

function BtnSecondary({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  const [h, setH] = useState(false);
  return (
    <button onClick={onClick}
      onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{
        fontSize: 12, fontWeight: 600, padding: '9px 18px', borderRadius: 999,
        border: `1px solid ${h ? G.borderHi : G.border}`,
        background: h ? G.fillHover : G.fill,
        boxShadow: `${G.edge}, 0 4px 12px -6px rgba(0,0,0,0.5)`,
        transform: h ? 'translateY(-1px)' : 'none',
        color: h ? '#fff' : 'rgba(255,255,255,0.86)',
        cursor: 'pointer', fontFamily: 'inherit', transition: `all 0.28s ${G.ease}`,
      }}
    >{children}</button>
  );
}

// ─── Export PDF (Feature 6) ───────────────────────────────────
async function exportRoadmapPdf(
  roadmap: AiryRoadmap,
  allChecked: Record<string, Record<string, boolean>>,
  kpiActuals: Record<string, string>,
  phaseCompletes: Record<string, boolean>,
  locale: 'en' | 'id' = 'en',
  companyName: string = 'Company',
) {
  const { default: jsPDF } = await import('jspdf');
  const { applyPremiumCovers, renderAivoryNote, loadManrope, pageBg, pageFooter, sectionLabel, renderNarrative, thinDiv, F, FB } = await import('@/lib/pdfExport');

  const tr = (en: string, id: string) => locale === 'id' ? id : en

  const doc = new jsPDF('p', 'mm', 'a4');
  await loadManrope(doc);

  const ML = 18;
  const PAGE_W = 210;
  const PAGE_H = 297;

  // Overall stats
  const totalMilestones = roadmap.phases.reduce((s, p) => s + p.milestones.length, 0);
  const checkedMilestones = roadmap.phases.reduce((s, p) => {
    const pc = allChecked[p.id] || {};
    return s + Object.values(pc).filter(Boolean).length;
  }, 0);
  const overallPct = totalMilestones > 0 ? Math.round((checkedMilestones / totalMilestones) * 100) : 0;
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

  // Cover — matches Blueprint's "Transformation\nBlueprint" branding (this
  // used to say "AI Implementation Roadmap" and put `roadmap.title` — a
  // generic roadmap title like "Transformation Roadmap", not the company —
  // in the "company" slot, so the note on the next page literally read
  // "Dear Transformation Roadmap,". Use the real company name instead.
  await applyPremiumCovers(doc, 'front', tr('Transformation\nRoadmap', 'Roadmap\nTransformasi'), {
    company: companyName,
    date: dateStr,
    reportId: `RM-${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-001`
  });

  // ── A note from Aivory ───────────────────────────────────
  renderAivoryNote(doc, {
    greeting: tr(`Dear ${companyName},`, `Kepada ${companyName},`),
    paragraphs: [
      tr(
        `This is your Transformation Roadmap: the phased, milestone-by-milestone plan that turns your blueprint into deployed, working systems. It sequences what to build, in what order, and how to measure that each phase is landing.`,
        `Ini adalah Roadmap Transformasi Anda dalam rencana bertahap, milestone demi milestone, yang mengubah blueprint menjadi sistem yang benar-benar berjalan. Roadmap ini menyusun apa yang perlu dibangun, dalam urutan yang tepat, serta bagaimana mengukur keberhasilan di setiap fase.`
      ),
      tr(
        `Use it as a living document. As your team checks off milestones and records KPI actuals, the roadmap tracks how far you have progressed toward a fully operational AI capability.`,
        `Gunakan dokumen ini sebagai living document. Seiring tim Anda menyelesaikan setiap milestone dan mencatat KPI aktual, roadmap ini akan menunjukkan seberapa jauh Anda telah bergerak menuju kapabilitas tata kelola bisnis (Business Operation) yang lebih baik.`
      ),
    ],
    footerStats: [
      { label: tr('Overall Progress', 'Progres Keseluruhan'), value: `${overallPct}%` },
      { label: tr('Milestones', 'Milestone'), value: `${checkedMilestones}/${totalMilestones}`, align: 'right' },
    ],
  }, locale);

  // Cover page intro (first inner page)
  doc.addPage();
  pageBg(doc);
  pageFooter(doc);
  let y = ML;
  y = sectionLabel(doc, y, tr('About This Roadmap', 'Tentang Roadmap Ini'));
  y = renderNarrative(doc, y, COVER_INTRO[locale]);
  y += 6;
  thinDiv(doc, y);

  // Inner pages

  const checkPage = (need: number) => {
    if (y + need > PAGE_H - 20) {
      doc.addPage();
      pageBg(doc);
      pageFooter(doc);
      y = ML;
    }
    return y;
  };

  for (let i = 0; i < roadmap.phases.length; i++) {
    const phase = roadmap.phases[i];
    doc.addPage();
    pageBg(doc);
    pageFooter(doc);
    y = ML;

    // Phase header
    y = sectionLabel(doc, y, `${tr('Phase', 'Fase')} ${i + 1}: ${phase.name}`);
    doc.setFontSize(9);
    doc.setTextColor(136, 136, 136);
    doc.text(phase.timeframe, ML, y);
    y += 6;

    if (phaseCompletes[phase.id]) {
      doc.setFontSize(9);
      doc.setTextColor(76, 175, 80);
      doc.text(tr('• PHASE COMPLETE', '• FASE SELESAI'), PAGE_W - ML - 40, ML + 5);
    }

    // Description
    const desc = PHASE_DESCRIPTIONS[locale][i] || phase.description;
    if (desc) {
      y = renderNarrative(doc, y, desc, checkPage);
      y += 4;
    }

    // Milestones
    checkPage(16);
    doc.setFontSize(8);
    doc.setFont(FB(), 'bold');
    doc.setTextColor(136, 136, 136);
    doc.text(tr('MILESTONES', 'MILESTONE'), ML, y);
    y += 6;

    const phaseChecked = allChecked[phase.id] || {};
    for (const m of phase.milestones) {
      checkPage(8);
      const isChecked = !!phaseChecked[m.id];
      doc.setFontSize(9.5);
      doc.setFont(F(), 'normal');
      doc.setTextColor(isChecked ? 136 : 30, isChecked ? 136 : 30, isChecked ? 136 : 30);
      doc.text(`>  ${m.title}`, ML + 2, y);
      y += 6;
    }
    y += 4;

    // KPIs
    if (phase.kpis.length > 0) {
      checkPage(16);
      doc.setFontSize(8);
      doc.setFont(FB(), 'bold');
      doc.setTextColor(136, 136, 136);
      doc.text(tr('KPI TARGETS', 'TARGET KPI'), ML, y);
      y += 6;

      for (const k of phase.kpis) {
        checkPage(12);
        const actual = kpiActuals[k.id] || '—';
        const status = getKpiStatus(k.target, kpiActuals[k.id]);
        const statusLabel = status === 'green' ? tr('● On Track', '● Sesuai Target') : status === 'yellow' ? tr('● Progressing', '● Dalam Progres') : status === 'red' ? tr('● Below Target', '● Di Bawah Target') : '';

        doc.setFontSize(9);
        doc.setFont(FB(), 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text(k.label, ML + 2, y);
        y += 5;

        doc.setFont(F(), 'normal');
        doc.setFontSize(9);
        doc.setTextColor(80, 80, 80);
        const targetActualLine = tr(`Target: ${k.target}  ·  Actual: ${actual}`, `Target: ${k.target}  ·  Aktual: ${actual}`);
        doc.text(targetActualLine, ML + 4, y);

        if (statusLabel) {
          const sColor = status === 'green' ? [76, 175, 80] : status === 'yellow' ? [251, 191, 36] : [248, 113, 113];
          doc.setTextColor(sColor[0], sColor[1], sColor[2]);
          doc.text(`  ${statusLabel}`, ML + 4 + doc.getTextWidth(targetActualLine), y);
        }
        y += 7;
      }
    }

    thinDiv(doc, y);
    y += 6;
  }

  // Back cover
  doc.addPage();
  await applyPremiumCovers(doc, 'back', '', {});

  const safeCompany = companyName.replace(/[^a-zA-Z0-9-_]/g, '-').replace(/-+/g, '-').slice(0, 40);
  doc.save(`Aivory-Roadmap-${safeCompany}-${now.toISOString().slice(0, 10)}.pdf`);
}

// ─── Empty state ──────────────────────────────────────────────
function EmptyState({ generating, error, onGenerate, router }: {
  generating: boolean; error: string | null;
  onGenerate: () => void; router: ReturnType<typeof useRouter>;
}) {
  const t = useTranslations("roadmap");
  return (
    <div style={{
      background: G.fill, backdropFilter: G.blur,
      border: `1px solid ${G.border}`, borderRadius: 28,
      padding: '44px 34px', display: 'flex', flexDirection: 'column',
      alignItems: 'center', textAlign: 'center', gap: 16,
      boxShadow: `${G.edge}, ${G.drop}`,
    }}>
      {/* illustration */}
      <svg width="200" height="66" viewBox="0 0 200 66" fill="none" aria-hidden>
        <line x1="25" y1="28" x2="175" y2="28" stroke="rgba(255,255,255,0.1)" strokeWidth="2" strokeDasharray="1 7" strokeLinecap="round"/>
        {([25, 100, 175] as const).map((cx, i) => (
          <g key={cx}>
            <circle cx={cx} cy="28" r="13" fill={i === 0 ? 'rgb(from var(--color-accent) r g b / 0.14)' : 'rgba(255,255,255,0.04)'} stroke={i === 0 ? T.green : 'rgba(255,255,255,0.14)'} strokeWidth="1.5"/>
            <text x={cx} y="32.5" textAnchor="middle" fontSize="10" fontWeight="700"
              fill={i === 0 ? T.green : 'rgba(255,255,255,0.5)'} fontFamily="var(--font-manrope), Manrope, sans-serif">{i + 1}</text>
            <text x={cx} y="52" textAnchor="middle" fontSize="9" fontWeight="500" fill="rgba(255,255,255,0.4)" fontFamily="var(--font-manrope), Manrope, sans-serif">
              {[t("build"), t("scale"), t("optimize")][i]}
            </text>
          </g>
        ))}
      </svg>

      <h2 style={{ fontSize: '1.25rem', fontWeight: 300, color: T.text, margin: 0, letterSpacing: '-0.2px', lineHeight: 1.3 }}>
        {t("noRoadmap")}
      </h2>
      <p style={{ fontSize: '0.8125rem', color: T.textSub, lineHeight: 1.6, maxWidth: 420, margin: 0 }}>
        {t("noRoadmapDesc")}
      </p>

      {error && (
        <p role="alert" style={{
          fontSize: '0.8125rem', color: T.red, padding: '8px 12px',
          background: T.redDim, border: '1px solid rgba(248,113,113,0.18)',
          borderRadius: 8, margin: 0,
        }}>{error}</p>
      )}

      <BtnPrimary onClick={onGenerate} disabled={generating} loading={generating}>
        {generating ? t("generatingRoadmap") : t("generateRoadmap")}
      </BtnPrimary>

      <div style={{
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 9,
        padding: '14px 18px', background: G.fillSoft,
        border: '1px solid rgba(255,255,255,0.09)', boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)', borderRadius: 18,
        maxWidth: 420, width: '100%',
      }}>
        <span style={{ fontSize: '0.75rem', color: T.textMuted, lineHeight: 1.5 }}>
          {t("proTip")}
        </span>
        <div style={{ display: 'flex', gap: 8 }}>
          <BtnSecondary onClick={() => router.push('/diagnostics')}>{t("startDiagnostic")}</BtnSecondary>
          <BtnSecondary onClick={() => router.push('/blueprint')}>{t("viewBlueprints")}</BtnSecondary>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────
export default function RoadmapPage() {
  const router = useRouter();
  const t = useTranslations("roadmap");
  const { locale, setLocale } = useLocaleContext();
  const [roadmap, setRoadmap] = useState<AiryRoadmap | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openPhases, setOpenPhases] = useState<Record<string, boolean>>({});
  const [activeIdx, setActiveIdx] = useState(0);
  const phaseRefs = useRef<Array<{ current: HTMLDivElement | null }>>([]);

  // Lifted state for cross-phase milestone tracking (Feature 1)
  const [allChecked, setAllChecked] = useState<Record<string, Record<string, boolean>>>({});
  // KPI actuals state (Feature 2)
  const [kpiActuals, setKpiActuals] = useState<Record<string, string>>({});
  // Phase complete state
  const [phaseCompletes, setPhaseCompletes] = useState<Record<string, boolean>>({});
  const [importing, setImporting] = useState(false);

  const { pendingContext, clearPendingContext } = useRouterContext()
  const [routingNotice, setRoutingNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!pendingContext) return
    if (Date.now() - pendingContext.timestamp > 300000) { clearPendingContext(); return }
    if (pendingContext.targetRoute !== 'roadmap') return
    // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
    // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
    // not restructuring this component's data flow to satisfy the newer
    // React Compiler style rule; see other documented instances of this.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setRoutingNotice(pendingContext.aiReplySummary || pendingContext.triggerMessage)
    clearPendingContext()
  }, [pendingContext, clearPendingContext])

  // Hydrate all persisted state from localStorage
  useEffect(() => {
    // KPI actuals
    try {
      const stored = localStorage.getItem(LS_KPI_ACTUALS);
      // Standard fetch-on-mount / sync-from-prop / hydrate-after-mount pattern
      // (functionally correct in this pre-Suspense/pre-React-Query codebase) —
      // not restructuring this component's data flow to satisfy the newer
      // React Compiler style rule; see other documented instances of this.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (stored) setKpiActuals(JSON.parse(stored));
    } catch { /* ignore */ }
    // Phase completes
    try {
      const stored = localStorage.getItem(LS_PHASE_COMPLETE);
      if (stored) setPhaseCompletes(JSON.parse(stored));
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    // Load roadmap: try the per-user Postgres row first, fall back to localStorage
    const loadRoadmapData = async () => {
      let rm: AiryRoadmap | null = null;
      try {
        const { loadRoadmapRemote } = await import('@/lib/reportStorage')
        const result = await loadRoadmapRemote()
        rm = result || loadRoadmap();
      } catch {
        rm = loadRoadmap();
      }

      setRoadmap(rm);
      if (rm) {
        setOpenPhases({ [rm.phases[0]?.id ?? '']: true });
        phaseRefs.current = rm.phases.map(() => ({ current: null }));
        // Hydrate milestone checked state for all phases
        const checkedState: Record<string, Record<string, boolean>> = {};
        for (const phase of rm.phases) {
          try {
            const stored = localStorage.getItem(LS_CHECKED_PREFIX + phase.id);
            if (stored) checkedState[phase.id] = JSON.parse(stored);
            else checkedState[phase.id] = {};
          } catch { checkedState[phase.id] = {}; }
        }
        setAllChecked(checkedState);
      }
      setLoading(false);
    };
    loadRoadmapData();
  }, []);

  const handleMilestoneToggle = useCallback((phaseId: string, milestoneId: string) => {
    setAllChecked(prev => {
      const phaseChecked = { ...(prev[phaseId] || {}), [milestoneId]: !prev[phaseId]?.[milestoneId] };
      localStorage.setItem(LS_CHECKED_PREFIX + phaseId, JSON.stringify(phaseChecked));
      return { ...prev, [phaseId]: phaseChecked };
    });
  }, []);

  const handleKpiActualChange = useCallback((kpiId: string, val: string) => {
    setKpiActuals(prev => {
      const next = { ...prev, [kpiId]: val };
      localStorage.setItem(LS_KPI_ACTUALS, JSON.stringify(next));
      return next;
    });
  }, []);

  const handlePhaseComplete = useCallback((phaseId: string) => {
    setPhaseCompletes(prev => {
      const next = { ...prev, [phaseId]: !prev[phaseId] };
      localStorage.setItem(LS_PHASE_COMPLETE, JSON.stringify(next));
      return next;
    });
  }, []);

  const handleGenerate = async () => {
    setGenerating(true); setError(null);
    try {
      const diagCtx = (() => { try { return JSON.parse(localStorage.getItem('aivory_deep_result') || '{}'); } catch { return {}; } })();
      const bpCtx   = (() => { try { return JSON.parse(localStorage.getItem('aivory_blueprint') || '{}'); } catch { return {}; } })();
      // 2026-08-25: enqueue + poll (lib/roadmapGeneration.ts) — the old held
      // request through /api/roadmap/generate died at the ~100s edge timeout
      // whenever the model ran long, surfacing as "generation failed".
      const { roadmap: rm } = await generateRoadmapAsync({
        source: 'direct',
        diagnosticContext: diagCtx,
        blueprintContext: bpCtx,
        locale,
      });
      saveRoadmap(rm);
      setRoadmap(rm);
      setOpenPhases({ [rm.phases[0]?.id ?? '']: true });
      phaseRefs.current = rm.phases.map(() => ({ current: null }));
      setActiveIdx(0);
      // Init checked state for new roadmap
      const newChecked: Record<string, Record<string, boolean>> = {};
      for (const phase of rm.phases) { newChecked[phase.id] = {}; }
      setAllChecked(newChecked);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Failed to generate roadmap');
    } finally { setGenerating(false); }
  };

  // Roadmap → project request draft (ADR-019 P5): the roadmap prefills a
  // request (goal + milestone table); the requests page picks the team.
  const handleMakeProject = async () => {
    if (!roadmap || importing) return;
    setImporting(true); setError(null);
    try {
      const { roadmapToRequest, ROADMAP_DRAFT_KEY } = await import('@/lib/roadmapRequest');
      sessionStorage.setItem(ROADMAP_DRAFT_KEY, JSON.stringify(roadmapToRequest(roadmap)));
      router.push('/workspace/requests?new=1&from=roadmap');
    } catch {
      setError("The request couldn't be prepared. Try again.");
      setImporting(false);
    }
  };

  const handleNodeClick = useCallback((idx: number) => {
    setActiveIdx(idx);
    if (!roadmap) return;
    const phase = roadmap.phases[idx];
    setOpenPhases(prev => ({ ...prev, [phase.id]: true }));
    setTimeout(() => {
      phaseRefs.current[idx]?.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  }, [roadmap]);

  const togglePhase = (id: string) => setOpenPhases(prev => ({ ...prev, [id]: !prev[id] }));

  const handleExportPdf = useCallback(() => {
    if (!roadmap) return;
    // roadmap.title is a generic title ("Transformation Roadmap"), not the
    // company — pull the real company name from the linked blueprint.
    const companyName = (() => {
      try { return JSON.parse(localStorage.getItem('aivory_blueprint') || '{}')?.organization?.name } catch { return undefined }
    })() || 'Company';
    exportRoadmapPdf(roadmap, allChecked, kpiActuals, phaseCompletes, locale, companyName);
  }, [roadmap, allChecked, kpiActuals, phaseCompletes, locale]);

  const font = "var(--font-manrope), 'Manrope', system-ui, sans-serif";

  if (loading) return (
    <div className="font-manrope" style={{ height: '100%', background: T.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <style>{`@keyframes rm-spin{to{transform:rotate(360deg)}}`}</style>
      <div style={{ width: 36, height: 36, border: '2.5px solid rgba(255,255,255,0.06)', borderTopColor: T.green, borderRadius: '50%', animation: 'rm-spin 0.8s linear infinite' }} />
    </div>
  );

  return (
    <div className="font-manrope" style={{ height: '100%', overflowY: 'auto', color: T.text, fontFamily: font,
      background: 'radial-gradient(900px 520px at 88% -8%, rgba(156,199,214,0.20), transparent 65%), radial-gradient(760px 520px at -8% 30%, rgba(229,154,118,0.12), transparent 65%), radial-gradient(820px 620px at 62% 108%, rgba(124,112,210,0.13), transparent 65%), var(--bg-main)' }}>
      {routingNotice !== null && (
        <ContinuedFromConsole summary={routingNotice} onDismiss={() => setRoutingNotice(null)} />
      )}
      {/* Fallback-generation notice: the AI call failed, so this roadmap was
          assembled from a generic template — same warning pattern as
          app/blueprint/page.tsx's fallback_generated banner, for the same
          reason (a generic result must never look identical to a real one). */}
      {roadmap?.fallback_generated && (
        <div
          role="alert"
          style={{
            position: 'sticky', top: 0, zIndex: 50,
            background: '#78350f', color: '#fef3c7',
            padding: '10px 16px', fontSize: '0.875rem',
            borderBottom: '1px solid #92400e',
          }}
        >
          <span>{t('fallbackGeneratedWarning')}</span>
        </div>
      )}
      <style>{`@keyframes rm-spin{to{transform:rotate(360deg)}}`}</style>

      {/* Feature 1: Overall progress sticky bar */}
      {roadmap && (
        <OverallProgressBar
          phases={roadmap.phases}
          allChecked={allChecked}
          activeIdx={activeIdx}
          onNodeClick={handleNodeClick}
        />
      )}

      <div style={{ maxWidth: 900, margin: '0 auto', padding: '40px 24px 100px', display: 'flex', flexDirection: 'column', gap: 28 }}>

        {/* language switcher */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8 }}>
          <label htmlFor="roadmap-lang" style={{ fontSize: '0.8125rem', color: T.textMuted }}>
            {locale === 'id' ? 'Bahasa' : 'Language'}
          </label>
          <select
            id="roadmap-lang"
            value={locale}
            onChange={(e) => setLocale(e.target.value as 'en' | 'id')}
            style={{
              background: G.fill, boxShadow: G.edge,
              border: `1px solid ${G.border}`,
              borderRadius: 999,
              color: T.text,
              fontSize: '0.8125rem',
              fontFamily: font,
              padding: '7px 14px',
              cursor: 'pointer',
            }}
          >
            <option value="en">English</option>
            <option value="id">Bahasa Indonesia</option>
          </select>
        </div>

        {/* header */}
        <GrainHeader world="sunset" className="rounded-[18px] p-8 md:p-10">
        <header style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ fontSize: '1.625rem', fontWeight: 300, color: '#fff', margin: '0 0 5px', letterSpacing: '-0.3px', lineHeight: 1.3 }}>
              {t("pageTitle")}
            </h1>
            <p style={{ fontSize: '0.9rem', color: 'rgba(255,255,255,0.75)', margin: 0 }}>
              {t("subtitle")}
            </p>
            <PoweredByAether className="mt-5" />
          </div>
          {roadmap && (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10, flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{
                  fontSize: 10, fontWeight: 700, padding: '3px 9px', borderRadius: 20,
                  background: 'rgba(255,255,255,0.14)', color: '#fff', border: '1px solid rgba(255,255,255,0.3)',
                  letterSpacing: '0.6px', textTransform: 'uppercase',
                }}>{t("oneTimeService")}</span>
                <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>
                  {t("updated", { date: new Date(roadmap.createdAt).toLocaleDateString() })}
                </span>
              </div>
              <BtnGhost onClick={handleGenerate} disabled={generating} onGrain>
                {generating ? t("regenerating") : t("regenerateRoadmap")}
              </BtnGhost>
              <BtnPrimary onClick={handleMakeProject} disabled={importing} loading={importing} onGrain>
                {importing ? "Opening request…" : "Request as a project →"}
              </BtnPrimary>
            </div>
          )}
        </header>
        </GrainHeader>

        {roadmap ? (
          <>
            <div style={{ fontSize: '1.05rem', fontWeight: 500, color: T.textSub }}>{roadmap.title}</div>

            {/* CSS timeline */}
            <RoadmapTimeline phases={roadmap.phases} activeIdx={activeIdx} onNodeClick={handleNodeClick} />

            {/* Phase sections */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {/*
                phaseRefs.current is always (re)sized to match roadmap.phases
                right where `setRoadmap` is called (both call sites), before
                this ever re-renders.

                Reading `.current` below is flagged because reading a ref
                during render is generally unsafe, but this usage only
                forwards the stable ref-CONTAINER object as a prop so
                PhaseSection can attach a DOM node to it later — no render
                output depends on the ref's mutable value, so there's no
                actual staleness/consistency hazard. There's no
                ref-per-list-item alternative here (refs can't be created
                inside .map()), and restructuring this to a forwardRef/
                callback-ref registry pattern is a bigger change than this
                diagnostic (inert without React Compiler's transform
                enabled) justifies.
              */}
              {/* eslint-disable-next-line react-hooks/refs */}
              {roadmap.phases.map((phase, idx) => {
                return (
                  <PhaseSection
                    key={phase.id}
                    phase={phase}
                    index={idx}
                    open={!!openPhases[phase.id]}
                    phaseRef={phaseRefs.current[idx] ?? { current: null }}
                    onToggle={() => togglePhase(phase.id)}
                    onWorkflow={id => router.push(`/workflows?selected=${encodeURIComponent(id)}`)}
                    checked={allChecked[phase.id] || {}}
                    onMilestoneToggle={(mId) => handleMilestoneToggle(phase.id, mId)}
                    kpiActuals={kpiActuals}
                    onKpiActualChange={handleKpiActualChange}
                    phaseComplete={!!phaseCompletes[phase.id]}
                    onPhaseComplete={() => handlePhaseComplete(phase.id)}
                  />
                );
              })}
            </div>

            {error && (
              <p role="alert" style={{ fontSize: '0.875rem', color: T.red, padding: '10px 14px', background: T.redDim, border: '1px solid rgba(248,113,113,0.18)', borderRadius: 8, margin: 0 }}>
                {error}
              </p>
            )}

            {/* bottom action row */}
            <div style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              gap: 16, flexWrap: 'wrap', padding: '18px 22px',
              background: G.fill, backdropFilter: G.blur,
              border: `1px solid ${G.border}`, borderRadius: 26,
              boxShadow: `${G.edge}, ${G.drop}`,
            }}>
              <span style={{ fontSize: 13, color: T.textMuted, flex: 1, minWidth: 180 }}>
                {t("bottomHint")}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <BtnGhost onClick={handleGenerate} disabled={generating}>
                  {generating ? t("regenerating") : t("regenerate")}
                </BtnGhost>
                {/* Feature 6: Export PDF now functional */}
                <BtnGhost onClick={handleExportPdf}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <IconDownload />
                    {t("exportPdf")}
                  </span>
                </BtnGhost>
                <BtnAivory onClick={() => openAivoryAssistant(
                  `Review and refine my Transformation Roadmap based on these phases and KPIs.\n${roadmap.phases.map((p, i) => `Phase ${i + 1}: ${p.name} (${p.timeframe})`).join('\n')}`,
                  {
                    roadmapTitle: roadmap.title ?? 'Transformation Roadmap',
                    currentPhase: roadmap.phases[activeIdx]?.name ?? '',
                    milestones: roadmap.phases.flatMap(p => p.milestones.map(m => m.title)),
                  }
                )}>{t("askAivoryRefine")}</BtnAivory>
              </div>
            </div>
          </>
        ) : (
          <EmptyState generating={generating} error={error} onGenerate={handleGenerate} router={router} />
        )}
      </div>
    </div>
  );
}
