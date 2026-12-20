'use client';
import { authedFetch } from '@/lib/deployAuth'
import { asset } from "@/lib/asset";
import RetryImage from "@/components/shared/RetryImage";
import GrainHeader from '@/components/ui/GrainHeader';

import { useState, useRef, useEffect, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { TelegramAgentType } from '@/lib/telegramDeploy';
import { AGENT_NAMES } from '@/lib/agentRoster';
import { buildSlackOpenUrl } from '@/lib/slackDeploy';
import { listAgentActions, AgentAction } from '@/lib/agentActions';
import { listDeployments, deleteDeployment, AgentDeployment } from '@/lib/agentChat';
import CreditUsageMeter, { useCreditStatus } from '@/components/credits/CreditUsageMeter';
import { useSettingsModal } from '@/contexts/SettingsModalContext';
import CustomizeAgentModal from '@/components/agents/CustomizeAgentModal';
import { AgentAvatar } from '@/components/office/AgentAvatar';
import { groupByDepartment } from '@/lib/departments';
import IosAgents, { type IosAgentRow } from '@/components/app/IosAgents';
import { useIosApp } from '@/components/app/IosDock';

const NoiseOverlay = () => (
  <>
    {/* Layer 1 — coarse grain, high visibility */}
    <div
      className="absolute inset-0 pointer-events-none z-[2]"
      style={{
        opacity: 0.48,
        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 512 512' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g1'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='4' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g1)'/%3E%3C/svg%3E")`,
        mixBlendMode: 'overlay',
      }}
    />
    {/* Layer 2 — fine grain for depth */}
    <div
      className="absolute inset-0 pointer-events-none z-[2]"
      style={{
        opacity: 0.35,
        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g2'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.1' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g2)'/%3E%3C/svg%3E")`,
        mixBlendMode: 'soft-light',
      }}
    />
    {/* Layer 3 — ultra-fine specks */}
    <div
      className="absolute inset-0 pointer-events-none z-[2]"
      style={{
        opacity: 0.18,
        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 128 128' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='g3'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='2.5' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23g3)'/%3E%3C/svg%3E")`,
        mixBlendMode: 'multiply',
      }}
    />
  </>
);

/* Aivory-branded card headers — solid colour field with the bleeding "X"
   mark, one per agent family. Source design: public/agent-card-headers/. */
const AGENT_HEADER_IMAGES = {
  autonomous: '/agent-card-headers/pink.svg',
  service: '/agent-card-headers/purple.svg',
  leads: '/agent-card-headers/teal.svg',
  finance: '/agent-card-headers/green.svg',
  office: '/agent-card-headers/orange.svg',
  analyst: '/agent-card-headers/blue.svg',
  operations: '/agent-card-headers/amber.svg',
  marketing: '/agent-card-headers/orchid.svg',
  research: '/agent-card-headers/slate.svg',
};

const AGENTS = [
  {
    agentType: 'autonomous' as TelegramAgentType,
    name: AGENT_NAMES.autonomous,
    titleKey: 'generalistTitle',
    descKey: 'generalistDesc',
    toolsKey: 'generalistTools',
    headerImage: AGENT_HEADER_IMAGES.autonomous,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456zM16.894 20.567L16.5 21.75l-.394-1.183a2.25 2.25 0 00-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 001.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 001.423 1.423l1.183.394-1.183.394a2.25 2.25 0 00-1.423 1.423z" />
      </svg>
    )
  },
  {
    agentType: 'customer_service' as TelegramAgentType,
    name: AGENT_NAMES.customer_service,
    titleKey: 'ticketOpsTitle',
    descKey: 'ticketOpsDesc',
    toolsKey: 'ticketOpsTools',
    headerImage: AGENT_HEADER_IMAGES.service,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 20.25c4.97 0 9-3.694 9-8.25s-4.03-8.25-9-8.25S3 7.444 3 12c0 2.104.859 4.023 2.273 5.48.432.447.74 1.04.586 1.641a4.483 4.483 0 01-.923 1.785A5.969 5.969 0 006 21c1.282 0 2.47-.402 3.445-1.087.81.22 1.668.337 2.555.337z" />
      </svg>
    )
  },
  {
    agentType: 'leads_qualifier' as TelegramAgentType,
    name: AGENT_NAMES.leads_qualifier,
    titleKey: 'leadsTitle',
    descKey: 'leadsDesc',
    toolsKey: 'leadsTools',
    headerImage: AGENT_HEADER_IMAGES.leads,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 01-.659 1.591l-5.432 5.432a2.25 2.25 0 00-.659 1.591v2.927a2.25 2.25 0 01-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 00-.659-1.591L3.659 7.409A2.25 2.25 0 013 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0112 3z" />
      </svg>
    )
  },
  {
    agentType: 'finance_invoice_ops' as TelegramAgentType,
    name: AGENT_NAMES.finance_invoice_ops,
    titleKey: 'financeTitle',
    descKey: 'financeDesc',
    toolsKey: 'financeTools',
    headerImage: AGENT_HEADER_IMAGES.finance,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m0 12.75h7.5m-7.5 3H12M10.5 2.25H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" />
      </svg>
    )
  },
  {
    agentType: 'office_assistant' as TelegramAgentType,
    name: AGENT_NAMES.office_assistant,
    titleKey: 'officeTitle',
    descKey: 'officeDesc',
    toolsKey: 'officeTools',
    enterprise: true,
    headerImage: AGENT_HEADER_IMAGES.office,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 18.75a6 6 0 006-6v-1.5m-6 7.5a6 6 0 01-6-6v-1.5m6 7.5v3.75m-3.75 0h7.5M12 15.75a3 3 0 01-3-3V4.5a3 3 0 116 0v8.25a3 3 0 01-3 3z" />
      </svg>
    )
  },
  {
    agentType: 'data_analyst' as TelegramAgentType,
    name: AGENT_NAMES.data_analyst,
    titleKey: 'analystTitle',
    descKey: 'analystDesc',
    toolsKey: 'analystTools',
    headerImage: AGENT_HEADER_IMAGES.analyst,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
      </svg>
    )
  },
  {
    agentType: 'operations_inventory' as TelegramAgentType,
    name: AGENT_NAMES.operations_inventory,
    titleKey: 'operationsTitle',
    descKey: 'operationsDesc',
    toolsKey: 'operationsTools',
    headerImage: AGENT_HEADER_IMAGES.operations,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 7.5l-9-5.25L3 7.5m18 0l-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9" />
      </svg>
    )
  },
  {
    agentType: 'marketing_content' as TelegramAgentType,
    name: AGENT_NAMES.marketing_content,
    titleKey: 'marketingTitle',
    descKey: 'marketingDesc',
    toolsKey: 'marketingTools',
    headerImage: AGENT_HEADER_IMAGES.marketing,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0115.75 21H5.25A2.25 2.25 0 013 18.75V8.25A2.25 2.25 0 015.25 6H10" />
      </svg>
    )
  },
  {
    agentType: 'deep_researcher' as TelegramAgentType,
    name: AGENT_NAMES.deep_researcher,
    titleKey: 'researchTitle',
    descKey: 'researchDesc',
    toolsKey: 'researchTools',
    minTier: 'business',
    headerImage: AGENT_HEADER_IMAGES.research,
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
      </svg>
    )
  },
  {
    agentType: 'chief_of_staff' as TelegramAgentType,
    name: AGENT_NAMES.chief_of_staff,
    titleKey: 'chiefOfStaffTitle',
    descKey: 'chiefOfStaffDesc',
    toolsKey: 'chiefOfStaffTools',
    headerImage: '/agent-card-headers/Silver.svg',
    icon: (
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" className="w-4 h-4">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M6.75 3.75v16.5m10.5-16.5v16.5M3.75 17.25h16.5" />
      </svg>
    )
  }
];

function HeroBanner() {
  const t = useTranslations('agents');
  return (
    <GrainHeader world="sunset" className="rounded-2xl p-6 md:p-8 mb-8 shadow-lg">
      <div className="relative z-10">
        <span className="inline-block text-[10px] font-semibold text-white/90 uppercase tracking-[0.12em] mb-3 px-2.5 py-[3px] rounded-full bg-white/[0.14] border border-white/[0.3] backdrop-blur-md">
          {t('heroBadge')}
        </span>
        <h2
          className="text-white text-balance"
          style={{ fontSize: 22, fontWeight: 300, lineHeight: 1.25, letterSpacing: '-0.2px', margin: '0 0 10px', color: '#fff' }}
        >
          {t('heroTitle')}
        </h2>
        <p style={{ fontSize: 13, fontWeight: 300, color: 'rgba(255,255,255,0.8)', lineHeight: 1.6, margin: 0, maxWidth: '36rem' }}>
          {t('heroSubtitle')}
        </p>
      </div>
    </GrainHeader>
  );
}

function IntegrationsRow() {
  const t = useTranslations('agents');
  return (
    <div className="flex flex-col sm:flex-row items-stretch gap-3 mb-8">
      <div className="flex items-center gap-3.5 px-4 py-3 rounded-xl bg-white/[0.025] border border-white/[0.06] shadow-sm">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-full bg-white flex items-center justify-center shadow-sm ring-1 ring-white/10 hover:scale-105 transition-transform cursor-pointer overflow-hidden">
            <Image src={asset("/integrations/icons/slack.svg")} alt="Slack" width={16} height={16} />
          </div>
          <div className="w-8 h-8 rounded-full flex items-center justify-center shadow-sm ring-1 ring-white/10 hover:scale-105 transition-transform cursor-pointer overflow-hidden">
            <Image src={asset("/integrations/icons/telegram.svg")} alt="Telegram" width={32} height={32} />
          </div>
        </div>
        <div className="w-px self-stretch bg-white/[0.07]" />
        <span className="text-white/50 text-[10px] uppercase tracking-wider font-medium leading-snug">
          {t('availableAllTiers')}
        </span>
      </div>

      <div className="flex items-center gap-3.5 px-4 py-3 rounded-xl bg-white/[0.025] border border-white/[0.06] shadow-sm">
        <div className="w-8 h-8 rounded-full flex items-center justify-center shadow-sm ring-1 ring-white/10 hover:scale-105 transition-transform cursor-pointer overflow-hidden">
          <Image src={asset("/integrations/icons/whatsapp.svg")} alt="WhatsApp" width={32} height={32} />
        </div>
        <div className="w-px self-stretch bg-white/[0.07]" />
        <span className="inline-flex items-center gap-1.5 text-amber-warn/90 text-[10px] uppercase tracking-wider font-medium">
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-2.5 h-2.5 shrink-0">
            <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
          </svg>
          {t('whatsappAddonOnly')}
        </span>
      </div>
    </div>
  );
}

function DeploymentRow({ deployment, onDisconnect }: { deployment: AgentDeployment, onDisconnect: (d: AgentDeployment) => void }) {
  const t = useTranslations('agents');
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-accent/[0.05] border border-accent/[0.12]">
      <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
      <Image
        src={asset(`/integrations/icons/${deployment.kind === 'api' ? 'http-api' : deployment.kind}.svg`)}
        alt={deployment.kind}
        width={12}
        height={12}
        className="shrink-0"
      />
      {deployment.kind === 'slack' ? (
        <a
          href={buildSlackOpenUrl(deployment.id)}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[10.5px] text-white/65 hover:text-accent truncate flex-1 transition-colors"
          title={t('openInSlack', { label: deployment.label })}
        >
          {deployment.label}
        </a>
      ) : (
        <span className="text-[10.5px] text-white/65 truncate flex-1" title={deployment.label}>
          {deployment.label}
        </span>
      )}
      <button
        onClick={async () => {
          if (busy) return;
          const confirmMsg =
            deployment.kind === 'api'
              ? t('revokeApiKeyConfirm', { label: deployment.label })
              : t('disconnectAgentConfirm', { channel: deployment.kind === 'telegram' ? t('channelTelegram') : deployment.kind === 'whatsapp' ? t('channelWhatsapp') : t('channelSlack'), label: deployment.label });
          if (!window.confirm(confirmMsg)) return;
          setBusy(true);
          try { await onDisconnect(deployment); } finally { setBusy(false); }
        }}
        title={t('disconnectDeployment')}
        className="shrink-0 text-white/30 hover:text-red-400/90 transition-colors disabled:opacity-40"
        disabled={busy}
      >
        {busy ? (
          <span className="block w-3 h-3 border-2 border-white/20 border-t-white/60 rounded-full animate-spin" />
        ) : (
          <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3 h-3">
            <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
          </svg>
        )}
      </button>
    </div>
  );
}

/** Built-in, always-on deployment: Console chat, Agents mode and Group rooms. Nothing to disconnect. */
function ConsoleDeploymentRow() {
  const t = useTranslations('agents');
  return (
    <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-accent/[0.05] border border-accent/[0.12]">
      <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />
      <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3 h-3 shrink-0 text-white/60" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 7.5l3 2.25-3 2.25m4.5 0h3M5.25 20.25h13.5A2.25 2.25 0 0021 18V6a2.25 2.25 0 00-2.25-2.25H5.25A2.25 2.25 0 003 6v12a2.25 2.25 0 002.25 2.25z" />
      </svg>
      <span className="text-[10.5px] text-white/65 truncate flex-1">{t('consoleDeployment')}</span>
      <span className="text-[9.5px] uppercase tracking-wider text-white/30 shrink-0">{t('consoleDeploymentAlwaysOn')}</span>
    </div>
  );
}

function AgentCard({ agent, deployments, onConfigure, onDisconnect }: { agent: typeof AGENTS[0], deployments: AgentDeployment[], onConfigure: () => void, onDisconnect: (d: AgentDeployment) => void }) {
  const t = useTranslations('agents');
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });
  const [isHovered, setIsHovered] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setMousePosition({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  // Built-in agents carry translation keys; agents fetched live from the
  // backend catalog (dynamicAgents in AgentsPage) carry plain strings —
  // there's nothing to translate those against.
  const title = (agent as any).titleKey ? t((agent as any).titleKey) : (agent as any).title;
  const name: string | undefined = (agent as any).name;
  const description = (agent as any).descKey ? t((agent as any).descKey) : (agent as any).description;
  const tools: string[] = (agent as any).toolsKey ? (t.raw((agent as any).toolsKey) as string[]) : ((agent as any).tools || []);

  return (
    <div 
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className="bg-[#242424] rounded-xl flex flex-col h-full min-h-[240px] overflow-hidden relative shadow-[0_4px_16px_rgba(0,0,0,0.3)] border border-white/[0.06] transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_10px_28px_rgba(0,0,0,0.4)] hover:border-white/[0.1] group"
    >
      {/* Spotlight Hover Effect */}
      <div 
        className="pointer-events-none absolute inset-0 z-50 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
        style={{
          background: `radial-gradient(500px circle at ${mousePosition.x}px ${mousePosition.y}px, rgba(255,255,255,0.06), transparent 40%)`
        }}
      />
      
      {/* Top Half: Aivory-branded colour header */}
      <div className="relative w-full aspect-[602.5/207.2] shrink-0 overflow-hidden bg-white/5">
        <RetryImage
          src={asset((agent as any).headerImage)}
          alt=""
          fill
          className="object-cover pointer-events-none select-none"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/35 via-black/0 to-black/0" />
        {((agent as any).enterprise || (agent as any).minTier) && (
          <span className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 px-2 py-[3px] rounded-full bg-black/35 backdrop-blur-md border border-white/25 text-white text-[9px] font-semibold uppercase tracking-[0.1em]">
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-2.5 h-2.5 shrink-0">
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            {(agent as any).minTier === 'business' ? t('businessBadge') : t('enterpriseBadge')}
          </span>
        )}
        <div className="absolute left-4 right-4 bottom-3 z-10 flex items-center gap-2.5">
          <AgentAvatar
            type={agent.agentType}
            size={44}
            className="ring-2 ring-black/25 shadow-[0_2px_6px_rgba(0,0,0,0.35)]"
          />
          <div className="min-w-0">
            {name && (
              <div
                className="text-white font-bold text-[15px] leading-snug tracking-wide drop-shadow-[0_1px_3px_rgba(0,0,0,0.35)] truncate"
                style={{ fontFamily: "'Manrope', sans-serif" }}
              >
                {name}
              </div>
            )}
            <div
              className="text-white/60 text-[10px] font-medium uppercase tracking-[0.1em] truncate"
              style={{ fontFamily: "'Manrope', sans-serif" }}
            >
              {title}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Half: Content */}
      <div className="p-5 flex flex-col flex-1">
        <div className="text-white/70 text-[12px] leading-relaxed font-light" style={{ fontFamily: "'Manrope', sans-serif" }}>
          {description}
        </div>

        {/* Tool capability chips */}
        {tools.length > 0 && (
          <div className="flex flex-wrap gap-1.5 mt-3.5">
            {tools.map((tool: string) => (
              <span
                key={tool}
                className="inline-flex items-center gap-1 px-2 py-[3px] rounded-full bg-white/[0.05] border border-white/[0.08] text-white/55 text-[10px] font-medium tracking-wide"
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-2.5 h-2.5 text-accent/80">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.42 15.17L17.25 21A2.652 2.652 0 0021 17.25l-5.877-5.877M11.42 15.17l2.496-3.03c.317-.384.74-.626 1.208-.766M11.42 15.17l-4.655 5.653a2.548 2.548 0 11-3.586-3.586l6.837-5.63m5.108-.233c.55-.164 1.163-.188 1.743-.14a4.5 4.5 0 004.486-6.336l-3.276 3.277a3.004 3.004 0 01-2.25-2.25l3.276-3.276a4.5 4.5 0 00-6.336 4.486c.091 1.076-.071 2.264-.904 2.95l-.102.085" />
                </svg>
                {tool}
              </span>
            ))}
            {Array.isArray((agent as any).enterpriseTools) && (agent as any).enterpriseTools.map((tool: string) => (
              <span
                key={tool}
                className="inline-flex items-center gap-1 px-2 py-[3px] rounded-full bg-amber-warn/[0.06] border border-amber-warn/[0.18] text-amber-warn/85 text-[10px] font-medium tracking-wide"
                title={t('enterprisePlanOnly')}
              >
                <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-2.5 h-2.5 shrink-0">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                </svg>
                {tool}
              </span>
            ))}
          </div>
        )}

        {/* Live deployments (with disconnect) */}
        <div className="flex flex-col gap-1.5 mt-3.5">
          <ConsoleDeploymentRow />
          {deployments.map((d) => (
            <DeploymentRow key={`${d.kind}_${d.id}`} deployment={d} onDisconnect={onDisconnect} />
          ))}
        </div>

        <div className="mt-auto pt-5 flex items-center gap-2">
          <button
            data-tour="agent-configure"
            onClick={onConfigure}
            className="flex-1 py-2 rounded-lg bg-gradient-to-b from-white/[0.09] to-white/[0.03] hover:from-accent/25 hover:to-accent/10 text-white/95 hover:text-white text-[12.5px] font-medium transition-all border border-white/10 hover:border-accent/30 shadow-[0_1px_0_rgba(255,255,255,0.08)_inset,0_4px_12px_rgba(0,0,0,0.25)] flex items-center justify-center gap-2 group/btn"
          >
            {t('configure')}
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="w-3.5 h-3.5 opacity-0 -translate-x-1 group-hover/btn:opacity-100 group-hover/btn:translate-x-0 transition-all duration-200">
              <path strokeLinecap="round" strokeLinejoin="round" d="M17.25 8.25L21 12m0 0l-3.75 3.75M21 12H3" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}

const ACTION_META: Record<string, { labelKey: string; emoji: string }> = {
  lead: { labelKey: 'actionLeadSaved', emoji: '🎯' },
  ticket: { labelKey: 'actionTicketCreated', emoji: '🎫' },
  escalation: { labelKey: 'actionEscalated', emoji: '🙋' },
  invoice: { labelKey: 'actionInvoiceRecorded', emoji: '🧾' },
  anomaly: { labelKey: 'actionAnomalyFlagged', emoji: '🚩' },
  workflow: { labelKey: 'actionWorkflowTriggered', emoji: '⚡' },
  integration: { labelKey: 'actionIntegration', emoji: '🔗' },
  meeting: { labelKey: 'actionMeetingSummarised', emoji: '📝' },
  task: { labelKey: 'actionTask', emoji: '📋' },
};

// Derived from AGENTS above instead of duplicating each titleKey again.
const AGENT_TITLE_KEYS: Record<string, string> = Object.fromEntries(
  AGENTS.map((a) => [a.agentType, a.titleKey]),
);

function actionSummary(action: AgentAction): string {
  const p = action.payload || {};
  const pick = (...keys: string[]) => {
    for (const k of keys) {
      const v = (p as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  };
  switch (action.action_type) {
    case 'lead': {
      const who = [pick('name'), pick('company')].filter(Boolean).join(' — ');
      const status = pick('status');
      return [who, status && `(${status.replace(/_/g, ' ')})`].filter(Boolean).join(' ');
    }
    case 'ticket':
      return [pick('subject'), pick('priority') && `· ${pick('priority')}`].filter(Boolean).join(' ');
    case 'escalation':
      return pick('reason', 'summary');
    case 'invoice': {
      const amt = (p as Record<string, unknown>).amount;
      const amount = typeof amt === 'number' ? amt.toLocaleString() : '';
      return [pick('vendor'), amount && `· ${pick('currency') || ''} ${amount}`.trim()].filter(Boolean).join(' ');
    }
    case 'anomaly':
      return [pick('invoice_ref'), pick('anomaly_type') && `· ${pick('anomaly_type').replace(/_/g, ' ')}`].filter(Boolean).join(' ');
    case 'workflow':
      return pick('workflow').replace(/_/g, ' ');
    case 'meeting': {
      const decisions = Array.isArray((p as Record<string, unknown>).decisions) ? ((p as Record<string, unknown>).decisions as unknown[]).length : 0;
      const items = Array.isArray((p as Record<string, unknown>).action_items) ? ((p as Record<string, unknown>).action_items as unknown[]).length : 0;
      const counts = [decisions && `${decisions} decisions`, items && `${items} action items`].filter(Boolean).join(', ');
      return [pick('title'), counts && `· ${counts}`].filter(Boolean).join(' ');
    }
    case 'integration':
      return pick('tool').replace(/_/g, ' ').toLowerCase();
    case 'task': {
      const status = pick('status');
      const detail = status === 'blocked' ? pick('blocked_reason') : '';
      return [pick('title'), status && `· ${status}`, detail && `— ${detail}`].filter(Boolean).join(' ');
    }
    default:
      return '';
  }
}

function timeAgo(iso: string, t: ReturnType<typeof useTranslations>): string {
  const then = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`).getTime();
  if (Number.isNaN(then)) return '';
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 1) return t('justNow');
  if (mins < 60) return t('minutesAgo', { mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return t('hoursAgo', { hours });
  return t('daysAgo', { days: Math.floor(hours / 24) });
}

function AgentActivity() {
  const t = useTranslations('agents');
  const [actions, setActions] = useState<AgentAction[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let hasLoadedOnce = false;
    const load = () => {
      listAgentActions(20)
        .then((a) => {
          if (!alive) return;
          hasLoadedOnce = true;
          setActions(a);
        })
        .catch(() => {
          // Only hide the feed on the very first failed load (log truly
          // unreachable). A later poll hiccup must not wipe an already-
          // shown list -- it just retries again in 5s.
          if (alive && !hasLoadedOnce) setFailed(true);
        });
    };
    load();
    // Phase 4 (Agent Task Ledger): fetch-on-mount alone meant a blocked/done
    // task only appeared on the next full page load. Same 5s poll interval
    // MissionControl already uses for workspace activity -- no new socket,
    // just this feed no longer going stale until the visitor reloads.
    const t = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  if (failed) return null; // quietly hide the feed if the log isn't reachable

  return (
    <div className="mt-10">
      <div className="flex items-center gap-2.5 mb-4">
        <h3 style={{ fontSize: 16, fontWeight: 400, color: '#fff', margin: 0 }}>{t('agentActivityTitle')}</h3>
        <span className="text-white/35 text-[11px]">{t('agentActivitySubtitle')}</span>
      </div>

      <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] divide-y divide-white/[0.05]">
        {actions === null ? (
          <div className="px-5 py-6 text-white/40 text-[12px]">{t('loadingActivity')}</div>
        ) : actions.length === 0 ? (
          <div className="px-5 py-6 text-white/40 text-[12px]">
            {t('noActivity')}
          </div>
        ) : (
          actions.map((a) => {
            const meta = ACTION_META[a.action_type];
            const label = meta ? t(meta.labelKey) : a.action_type;
            const emoji = meta?.emoji || '•';
            const summary = actionSummary(a);
            const agentTitleKey = AGENT_TITLE_KEYS[a.agent_type];
            return (
              <div key={a.action_id} className="flex items-center gap-3.5 px-5 py-3">
                <span className="text-[15px] leading-none shrink-0">{emoji}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-white/85 text-[12.5px] font-medium truncate">
                    {label}
                    {summary && <span className="text-white/55 font-normal"> — {summary}</span>}
                  </div>
                  <div className="text-white/35 text-[11px] mt-0.5">
                    {agentTitleKey ? t(agentTitleKey) : a.agent_type}
                    {a.channel ? t('viaChannel', { channel: a.channel }) : ''}
                  </div>
                </div>
                <span className="text-white/30 text-[11px] shrink-0">{timeAgo(a.created_at, t)}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function CreditsPill() {
  const t = useTranslations('agents');
  const credits = useCreditStatus();
  const { openSettingsModal } = useSettingsModal();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);
  if (!credits) return null;
  const monthlyLeft = credits.monthly_balance ?? credits.balance ?? 0;
  const low = !credits.unlimited && credits.allowance
    ? monthlyLeft / credits.allowance < 0.15 && !(credits.extra_balance ?? 0)
    : false;
  return (
    <div ref={wrapRef} className="relative" data-tour="agents-credits">
      <button
        type="button"
        title={t('creditsTooltip')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-[11px] font-medium transition-colors ${
          low
            ? 'bg-amber-warn/[0.08] border-amber-warn/25 text-amber-warn/90'
            : 'bg-white/[0.04] border-white/[0.08] text-white/60 hover:text-white/80'
        }`}
      >
        <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" className="w-3 h-3 text-accent/90">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z" />
        </svg>
        {credits.unlimited
          ? t('creditsUnlimited')
          : t('creditsBalance', { balance: credits.balance ?? 0 })}
      </button>
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-[min(400px,calc(100vw-32px))] shadow-2xl shadow-black/40">
          <CreditUsageMeter
            className="glass-pop"
            credits={credits}
            onTopUp={() => {
              setOpen(false);
              openSettingsModal('usage');
            }}
          />
        </div>
      )}
    </div>
  );
}

export default function AgentsPage() {
  const t = useTranslations('agents');
  const ios = useIosApp();
  const tNav = useTranslations('nav');
  const tInt = useTranslations('integrations');
  const credits = useCreditStatus();
  const [customizingAgent, setCustomizingAgent] = useState<{ title: string, agentType: TelegramAgentType } | null>(null);
  // "Kustomisasi {name}" reads as the agent's own first-name identity
  // everywhere else in the office (Console top bar, AgentRail header) — this
  // modal used to be handed the long descriptive `title` instead ("Kustomisasi
  // Ticket Ops Agent"), the one place first-name branding hadn't landed yet.
  const customizingAgentFirstName =
    AGENTS.find((a) => a.agentType === customizingAgent?.agentType)?.name ?? customizingAgent?.title ?? null;
  const [dynamicAgents, setDynamicAgents] = useState<any[]>([]);
  const [deployments, setDeployments] = useState<AgentDeployment[]>([]);

  const refreshDeployments = useCallback(() => {
    listDeployments().then(setDeployments).catch(() => {});
  }, []);
  useEffect(() => { refreshDeployments(); }, [refreshDeployments]);

  const handleDisconnect = useCallback(async (d: AgentDeployment) => {
    try {
      await deleteDeployment(d);
      setDeployments(prev => prev.filter(x => !(x.kind === d.kind && x.id === d.id)));
    } catch {
      // refetch to resync if the delete failed server-side
      refreshDeployments();
    }
  }, [refreshDeployments]);
  useEffect(() => {
    authedFetch('/dashboard/api/agent-catalog')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (!Array.isArray(data)) return;
        // The 5 built-in agent types are seeded into this same catalog table
        // (so e.g. the admin dashboard's publish toggle has something to
        // act on) — they're already rendered from the hardcoded AGENTS
        // array above, with richer UI (icons, deploy bindings, feature
        // tags) than this generic catalog mapping gives them. Only agents
        // NOT already in AGENTS are genuinely new (future custom/user-
        // created types); without this filter every built-in type renders
        // twice, once from each source.
        const builtInTypes = new Set(AGENTS.map((a) => a.agentType));
        const custom = data.filter((a: any) => a.category !== 'built-in' && !builtInTypes.has(a.id));
        const headerImages = Object.values(AGENT_HEADER_IMAGES);
        setDynamicAgents(
          custom.map((a: any, i: number) => ({
            title: a.name,
            description: a.description || '',
            headerImage: headerImages[i % headerImages.length],
          }))
        );
      })
      .catch(() => {});
  }, []);
  const allAgents = [...AGENTS, ...dynamicAgents];

  if (ios) {
    const rows: IosAgentRow[] = groupByDepartment(allAgents as Array<{ agentType?: string }>)
      .flatMap((group) => group.items)
      .map((a) => {
        const agent = a as any;
        return {
          agentType: agent.agentType,
          name: agent.name ?? agent.title,
          title: agent.titleKey ? t(agent.titleKey) : agent.title,
          description: agent.descKey ? t(agent.descKey) : agent.description,
          plan: agent.minTier === 'business' ? t('businessBadge') : agent.enterprise || agent.minTier ? t('enterpriseBadge') : null,
        };
      });
    return (
      <>
        <IosAgents
          title={tNav('agents')}
          rows={rows}
          deployments={deployments}
          credits={credits ? (credits.unlimited ? t('creditsUnlimited') : t('creditsBalance', { balance: credits.balance ?? 0 })) : null}
          labels={{
            configure: t('configure'),
            disconnect: tInt('disconnect'),
            consoleDeployment: t('consoleDeployment'),
            teams: 'Agent teams',
            channel: { telegram: t('channelTelegram'), whatsapp: t('channelWhatsapp'), slack: t('channelSlack'), api: 'API' },
          }}
          onConfigure={(row) => setCustomizingAgent({ title: row.title, agentType: row.agentType as TelegramAgentType })}
          onDisconnect={handleDisconnect}
        />
        <CustomizeAgentModal
          isOpen={!!customizingAgent}
          onClose={() => { setCustomizingAgent(null); refreshDeployments(); }}
          agentName={customizingAgentFirstName}
          agentType={customizingAgent?.agentType ?? null}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-main)] text-white p-8 overflow-y-auto scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
      <div className="max-w-6xl mx-auto overflow-x-hidden pb-20">
        
        {/* Header Title */}
        <div className="flex items-center justify-between mb-6">
          <div className="text-[13px] font-light text-[#a1a1aa] flex items-center gap-2">
            <span className="text-white">{t('breadcrumb')}</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/agents/teams"
              className="rounded-full border border-white/10 px-3 py-1 text-[12px] text-[#a1a1aa] transition-colors hover:bg-white/[0.06] hover:text-white"
            >
              Agent teams
            </Link>
            <CreditsPill />
          </div>
        </div>

        {/* Hero Banner */}
        <HeroBanner />

        {/* Integrations Row */}
        <IntegrationsRow />

        {/* ADR-025 D1: one grid, ordered by department (Aira first, leaders next, shared services last).
            Departments currently hold one agent each, so a grid per department stacked every card on its own row. */}
        <p className="mb-4 text-[12px] text-[#a1a1aa]">{t('departmentsHint')}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 w-full" data-tour="agents-grid">
          {groupByDepartment(allAgents as Array<{ agentType?: string }>)
            .flatMap((group) => group.items)
            .map((agent, idx) => (
              <AgentCard
                key={(agent as any).agentType ?? idx}
                agent={agent as any}
                deployments={deployments.filter((d) => d.agentType === (agent as any).agentType)}
                onConfigure={() => setCustomizingAgent({ title: (agent as any).titleKey ? t((agent as any).titleKey) : (agent as any).title, agentType: (agent as any).agentType })}
                onDisconnect={handleDisconnect}
              />
            ))}
        </div>

        {/* Recent actions taken by deployed agents */}
        <AgentActivity />

      </div>

      {/* Customise agent — identity, connections, tools, MCP, and deploy, in
          one place: settings before deploy, not two competing entry points. */}
      <CustomizeAgentModal
        isOpen={!!customizingAgent}
        onClose={() => { setCustomizingAgent(null); refreshDeployments(); }}
        agentName={customizingAgentFirstName}
        agentType={customizingAgent?.agentType ?? null}
      />
    </div>
  );
}
