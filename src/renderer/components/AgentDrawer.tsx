import React, { useState } from 'react';
import { Bot, Check, Copy, FileText, Pause, Play, Sparkles, Terminal, X, Zap } from 'lucide-react';
import { runCommand } from '../../engine/controlApi';

interface AgentStatusLite {
  enabled: boolean;
  paused: boolean;
  recentCount: number;
  lastActionLabel: string;
}

interface AgentDrawerProps {
  open: boolean;
  agentStatus: AgentStatusLite;
  currentUrl: string;
  onTogglePause: () => Promise<void>;
  onExportMarkdown: () => Promise<void>;
  onClose: () => void;
}

const MCP_SNIPPET = JSON.stringify(
  { mcpServers: { 'vyro-browser': { command: 'node', args: ['scripts/vyro-mcp.mjs'] } } },
  null,
  2,
);

const AI_PROMPT_SNIPPET =
  'Use vyro fetch <url> --dump md --query "<intent>" for static reading, and vyro_page (op:"observe", mode:"refs", query:"<intent>") with since delta sync + vyro_batch for live UI.';

/**
 * Matte Monochrome HELIOS-WEB Agent & CLI Drawer:
 * live MCP status, kill switch, 1-tap Copy MD / MCP JSON / AI Prompt, and >command shell.
 */
export const AgentDrawer: React.FC<AgentDrawerProps> = ({
  open,
  agentStatus,
  currentUrl,
  onTogglePause,
  onExportMarkdown,
  onClose,
}) => {
  const [cmdInput, setCmdInput] = useState('');
  const [cmdOut, setCmdOut] = useState<string>('');
  const [copiedMode, setCopiedMode] = useState<'mcp' | 'prompt' | null>(null);

  if (!open) return null;

  const isElectron = window.vyro?.system.getPlatform() === 'electron';
  const stateLabel = !agentStatus.enabled ? 'OFFLINE' : agentStatus.paused ? 'PAUSED' : 'READY';
  const stateColor = !agentStatus.enabled
    ? 'text-zinc-400 border-white/10'
    : agentStatus.paused
      ? 'text-amber-300 border-amber-400/35'
      : 'text-[var(--vyro-accent)] border-[var(--vyro-accent)]/35';

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = cmdInput.trim();
    if (!raw) return;
    try {
      const msg = await runCommand(raw.startsWith('>') ? raw : `>${raw}`);
      setCmdOut(msg);
    } catch (err) {
      setCmdOut(String((err as Error)?.message || err));
    }
    setCmdInput('');
  };

  const copyText = async (text: string, mode: 'mcp' | 'prompt') => {
    await navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedMode(mode);
    setTimeout(() => setCopiedMode((cur) => (cur === mode ? null : cur)), 1600);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-end sm:items-center justify-center p-3"
      role="dialog"
      aria-label="VYRO-X Agent & Fast-Lane Drawer"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md vx-panel rounded-xl p-4 flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-2 border-b border-white/10">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-[var(--vyro-accent)]" />
            <span className="vx-mono text-[12px] font-semibold tracking-[0.12em] text-zinc-100 uppercase">
              HELIOS-WEB Agent
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className={`vx-mono px-2 py-0.5 rounded-md border text-[10px] font-semibold ${stateColor}`}>
              {stateLabel}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Agent Drawer"
              className="vx-panel-2 w-7 h-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-zinc-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Pure-Math Telemetry Row */}
        <div className="grid grid-cols-2 gap-2 text-[11px] vx-mono">
          <div className="vx-panel-2 rounded-lg p-2.5">
            <span className="text-zinc-500 block text-[10px]">ENGINE</span>
            <span className="text-zinc-100 font-medium flex items-center gap-1 mt-0.5">
              <Zap className="w-3 h-3 text-[var(--vyro-accent)]" />
              {isElectron ? 'HELIOS-WEB' : 'WEBVIEW'}
            </span>
          </div>
          <div className="vx-panel-2 rounded-lg p-2.5">
            <span className="text-zinc-500 block text-[10px]">OPS / MATH</span>
            <span className="text-zinc-100 font-medium block mt-0.5 truncate">
              {agentStatus.recentCount} · BM25 + SimHash
            </span>
          </div>
        </div>

        {/* Quick AI Actions */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
          <button
            type="button"
            onClick={onTogglePause}
            className="vx-panel-2 hover:border-white/25 rounded-lg py-2 px-2 text-[11px] font-medium text-zinc-100 flex items-center justify-center gap-1.5"
          >
            {agentStatus.paused ? <Play className="w-3.5 h-3.5 text-[var(--vyro-accent)]" /> : <Pause className="w-3.5 h-3.5 text-amber-300" />}
            <span>{agentStatus.paused ? 'Resume' : 'Pause'}</span>
          </button>
          <button
            type="button"
            onClick={onExportMarkdown}
            className="vx-panel-2 hover:border-white/25 rounded-lg py-2 px-2 text-[11px] font-medium text-zinc-100 flex items-center justify-center gap-1.5"
          >
            <FileText className="w-3.5 h-3.5 text-[var(--vyro-accent)]" />
            <span>Copy MD</span>
          </button>
          <button
            type="button"
            onClick={() => copyText(MCP_SNIPPET, 'mcp')}
            className="vx-panel-2 hover:border-white/25 rounded-lg py-2 px-2 text-[11px] font-medium text-zinc-100 flex items-center justify-center gap-1.5"
          >
            {copiedMode === 'mcp' ? <Check className="w-3.5 h-3.5 text-[var(--vyro-accent)]" /> : <Copy className="w-3.5 h-3.5 text-zinc-400" />}
            <span>{copiedMode === 'mcp' ? 'Copied' : 'MCP'}</span>
          </button>
          <button
            type="button"
            onClick={() => copyText(AI_PROMPT_SNIPPET, 'prompt')}
            className="vx-panel-2 hover:border-white/25 rounded-lg py-2 px-2 text-[11px] font-medium text-zinc-100 flex items-center justify-center gap-1.5"
          >
            {copiedMode === 'prompt' ? <Check className="w-3.5 h-3.5 text-[var(--vyro-accent)]" /> : <Sparkles className="w-3.5 h-3.5 text-zinc-400" />}
            <span>{copiedMode === 'prompt' ? 'Copied' : 'Prompt'}</span>
          </button>
        </div>

        {/* One-line Command Shell */}
        <form onSubmit={handleRun} className="flex items-center gap-2 rounded-lg bg-[#09090b] border border-white/10 px-3 py-2 focus-within:border-white/25">
          <Terminal className="w-3.5 h-3.5 text-[var(--vyro-accent)] shrink-0" />
          <input
            type="text"
            value={cmdInput}
            onChange={(e) => setCmdInput(e.target.value)}
            placeholder=">open example.com | >set searchEngine brave | >help"
            className="flex-1 bg-transparent vx-mono text-[11.5px] text-zinc-100 placeholder-zinc-500 focus:outline-none"
          />
          <button type="submit" className="vx-mono text-[10.5px] font-semibold text-[var(--vyro-accent)]">
            RUN
          </button>
        </form>
        <div className="flex items-center justify-between text-[10px] vx-mono text-zinc-500 px-0.5">
          <span className="truncate">{cmdOut || currentUrl}</span>
          <span className="shrink-0 ml-2">{agentStatus.lastActionLabel || '3-tool MCP'}</span>
        </div>
      </div>
    </div>
  );
};
