'use client';

import { authedFetch } from '@/lib/deployAuth'
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { CreateAgentRequest, AgentProvider, AgentRuntime } from '@/types/agents';
import { asset } from '@/lib/asset'

const PROVIDERS: AgentProvider[] = ['openrouter', 'openai', 'anthropic', 'other'];
const RUNTIMES: AgentRuntime[] = ['zeroclaw', 'direct', 'n8n'];
const MODELS = [
  { value: 'anthropic/claude-sonnet-4', label: 'Claude Sonnet 4' },
  { value: 'anthropic/claude-3-5-haiku', label: 'Claude 3.5 Haiku' },
  { value: 'qwen/qwen-2.5-72b-instruct', label: 'Qwen 2.5 72B' },
  { value: 'qwen/qwen-2.5-7b-instruct', label: 'Qwen 2.5 7B' },
  { value: 'openai/gpt-4o', label: 'GPT-4o' },
  { value: 'openai/gpt-4o-mini', label: 'GPT-4o Mini' },
  { value: 'google/gemini-2.0-flash-001', label: 'Gemini 2.0 Flash' },
];

const getProviderLabel = (provider: string): string => {
  if (provider === 'zeroclaw') return 'Aivory Agent';
  if (provider === 'direct') return 'Direct (OpenRouter)';
  if (provider === 'n8n') return 'n8n Workflow';
  return provider;
};

export default function NewAgentPage() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState<CreateAgentRequest>({
    name: '',
    description: '',
    model: 'claude-3-5-sonnet',
    provider: 'openrouter',
    runtime: 'zeroclaw',
    tags: [],
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await authedFetch(asset('/api/agents'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to create agent');
      }

      const agent = await res.json();
      router.push(`/agents/${agent.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg-main)] p-8 overflow-y-auto scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">
      <div className="max-w-2xl mx-auto overflow-x-hidden">
        {/* Header */}
        <div className="mb-8">
          <Link href="/agents" className="text-accent hover:text-accent-link-hover text-sm font-medium mb-4 inline-block">
            ← Back to Agents
          </Link>
          <h1 className="text-3xl font-bold text-zinc-100">Create New Agent</h1>
          <p className="text-zinc-400 mt-2">Configure a new AI agent for your workflows</p>
        </div>

        {/* Error state */}
        {error && (
          <div className="mb-6 p-4 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400">
            {error}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="bg-white/5 border border-white/10 rounded-lg p-6 space-y-6">
          {/* Name */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">
              Agent Name *
            </label>
            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              placeholder="e.g., Customer Support Bot"
              required
              className="w-full px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-accent transition-colors"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">
              Description
            </label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              placeholder="What does this agent do?"
              rows={3}
              className="w-full px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-zinc-100 placeholder-zinc-500 focus:outline-none focus:border-accent transition-colors resize-none"
            />
          </div>

          {/* Model */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">
              Model *
            </label>
            <select
              name="model"
              value={formData.model}
              onChange={handleChange}
              required
              className="w-full px-3 py-2 bg-[var(--bg-inset)] border border-white/10 rounded-lg text-sm text-white focus:outline-none focus:border-white/30 transition-colors"
            >
              {MODELS.map(m => (
                <option key={m.value} value={m.value} className="bg-[#2a2a26]">
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          {/* Provider */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">
              Provider *
            </label>
            <select
              name="provider"
              value={formData.provider}
              onChange={handleChange}
              required
              className="w-full px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-zinc-100 focus:outline-none focus:border-accent transition-colors"
            >
              {PROVIDERS.map(p => (
                <option key={p} value={p} className="bg-[#2a2a26]">
                  {getProviderLabel(p)}
                </option>
              ))}
            </select>
          </div>

          {/* Runtime */}
          <div>
            <label className="block text-sm font-medium text-zinc-300 mb-2">
              Runtime
            </label>
            <select
              name="runtime"
              value={formData.runtime}
              onChange={handleChange}
              className="w-full px-4 py-2 bg-white/5 border border-white/10 rounded-lg text-zinc-100 focus:outline-none focus:border-accent transition-colors"
            >
              {RUNTIMES.map(r => (
                <option key={r} value={r} className="bg-[#2a2a26]">
                  {getProviderLabel(r)}
                </option>
              ))}
            </select>
          </div>

          {/* Actions */}
          <div className="flex gap-3 pt-4">
            <button
              type="submit"
              disabled={loading}
              className="flex-1 px-4 py-2 font-semibold rounded-[20px] disabled:opacity-50 disabled:cursor-not-allowed bg-[#48484f] hover:bg-[#55555d] text-zinc-100 transition-[background-color,transform] duration-150 active:scale-[0.98]"
            >
              {loading ? 'Creating...' : 'Create Agent'}
            </button>
            <Link
              href="/agents"
              className="flex-1 px-4 py-2 font-semibold rounded-lg text-center bg-[#3a3a40] hover:bg-[#46464d] text-white/85 transition-[background-color,transform] duration-150 active:scale-[0.98]"
            >
              Cancel
            </Link>
          </div>
        </form>

        {/* Info box */}
        <div className="mt-6 p-4 bg-white/5 border border-white/10 rounded-lg">
          <p className="text-sm text-zinc-400">
            <strong className="text-zinc-300">Note:</strong> Agents start in &quot;draft&quot; status. You can activate them after creation and configure advanced settings like prompts and tools in future updates.
          </p>
        </div>
      </div>
    </div>
  );
}
