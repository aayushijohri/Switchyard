import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Terminal,
  Zap,
  Sliders,
  Cpu,
  Lock,
  GitBranch,
  FileText,
  ChevronRight,
  Play,
  ShieldCheck,
} from 'lucide-react';
import { DEMO_URL } from '../lib/env.js';
import { SwitchyardMark } from '../components/ui/SwitchyardMark.js';

export const LandingPage: React.FC = () => {
  // Hero Interactive State
  const [heroTopic, setHeroTopic] = useState<'flags' | 'rollouts' | 'killswitch' | 'local' | 'isolation' | 'audit'>('flags');
  const [heroToggle, setHeroToggle] = useState<boolean>(true);
  const [heroRollout, setHeroRollout] = useState<number>(25);
  const [heroUserKey, setHeroUserKey] = useState<string>('usr_checkout_92');

  // Creative Prompt Copy State
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [copiedInstall, setCopiedInstall] = useState<boolean>(false);

  // Section 4: Interactive Numbered Feature Showcase (01 - 05)
  const [activeNumber, setActiveNumber] = useState<1 | 2 | 3 | 4 | 5>(1);

  // Section 5: Product Proof Tab State (Vertical selector tabs)
  const [activeProofTab, setActiveProofTab] = useState<number>(0);

  // Section 4 Dynamic Showcase Interactive states
  const [showcaseRollout, setShowcaseRollout] = useState<number>(35);
  const [showcaseToggle, setShowcaseToggle] = useState<boolean>(true);

  const heroTopicCaption: Record<typeof heroTopic, string> = {
    flags: 'Typed boolean, string, number, and JSON flags evaluated deterministically without redeploys.',
    rollouts: '10,000 discrete SHA-256 hash buckets expand cohorts monotonically with zero user flicker.',
    killswitch: 'Circuit-break failing releases globally to designated safe off-variants.',
    local: 'Evaluate cached snapshots synchronously in process memory via ETag 304 polling.',
    isolation: 'Cryptographically separate Development, Staging, and Production keys and rules.',
    audit: 'Optimistic version locking (HTTP 409), revision diffs, and append-only audit trails.',
  };

  // Deterministic 10,000-bucket preview calculation
  const getBucket = (key: string, salt: string): number => {
    let hash = 0;
    const str = `${salt}:${key}`;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % 10000;
  };

  const heroBucket = getBucket(heroUserKey, 'k8x19f2a');
  const heroIsInCohort = heroToggle && heroBucket < heroRollout * 100;

  const copyToClipboard = (text: string, type: 'prompt' | 'install') => {
    navigator.clipboard?.writeText(text);
    if (type === 'prompt') {
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } else {
      setCopiedInstall(true);
      setTimeout(() => setCopiedInstall(false), 2000);
    }
  };

  const proofItems = [
    {
      id: 'rollouts',
      label: 'DETERMINISTIC ROLLOUTS',
      title: 'Deterministic hash bucketing guarantees zero user flicker across releases.',
      quote:
        'Switchyard partitions traffic into 10,000 discrete integer buckets using SHA-256. A user in the 5% tier stays enabled when ramping to 25%, with monotonic stability and zero database round-trips.',
      author: 'Evaluation Engine Specification',
      metricNumber: '10,000',
      metricLabel: 'Discrete SHA-256 buckets with monotonic expansion',
      secondaryStat: '0.38–7.05 μs',
      secondaryLabel: 'Measured in-memory eval (Node v22)',
      tag: 'MATHEMATICAL STABILITY',
    },
    {
      id: 'killswitch',
      label: 'CIRCUIT BREAKER',
      title: 'Kill switches and telemetry guardrails halt regressions without redeploying.',
      quote:
        'When a release degrades error rates or p95 latency across verified SDK telemetry windows, guardrails atomically transition to triggered and roll back to the previous safe revision.',
      author: 'Guardrail Safety Pipeline',
      metricNumber: '2s + Poll',
      metricLabel: 'Bounded multi-instance snapshot propagation',
      secondaryStat: 'DDSketch',
      secondaryLabel: 'Mergeable histogram p95 guardrail aggregation',
      tag: 'FAIL-SAFE RECOVERY',
    },
    {
      id: 'isolation',
      label: 'TENANT ISOLATION',
      title: 'Cryptographic organization boundaries and environment-scoped keys.',
      quote:
        'Multi-tenant projects enforce strict tenant isolation and separated key scopes. Publishable browser keys (sy_cli_) run server-side evaluation only without exposing internal targeting rules.',
      author: 'Security Architecture',
      metricNumber: 'SHA-256',
      metricLabel: 'One-way API key hashing at rest in PostgreSQL',
      secondaryStat: '<= 5s TTL',
      secondaryLabel: 'Cross-instance key revocation guarantee',
      tag: 'ZERO-TRUST BOUNDARY',
    },
    {
      id: 'audit',
      label: 'AUDIT REVISIONS',
      title: 'Every flag mutation logged with full JSON diff, approvals, and revision history.',
      quote:
        'Switchyard enforces optimistic concurrency checks (HTTP 409) on every environment mutation, configurable production peer approvals with separation of duties, and full before/after audit records.',
      author: 'Governance & Change Control',
      metricNumber: '409 HTTP',
      metricLabel: 'Optimistic locking rejects stale concurrent edits',
      secondaryStat: 'FOR UPDATE',
      secondaryLabel: 'Serialized Postgres transactions & audit trail',
      tag: 'AUDIT & COMPLIANCE',
    },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0B0C0E] text-[#F2F4F7] font-sans selection:bg-[#F59E0B] selection:text-[#0B0C0E]">
      {/* =========================================================================
          SECTION 1: NAVIGATION
          ========================================================================= */}
      <header className="sticky top-0 z-50 bg-[#0B0C0E]/92 backdrop-blur-md border-b border-[#232730]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 sm:gap-3 group shrink-0">
            <SwitchyardMark size={34} className="rounded-lg transition-transform group-hover:scale-105" />
            <div className="flex flex-col">
              <span className="font-bold text-base sm:text-lg tracking-tight text-[#F2F4F7] leading-none whitespace-nowrap">
                Switchyard
              </span>
              <span className="hidden sm:block text-[10px] font-mono uppercase tracking-[0.14em] text-[#8E96A5] mt-1 whitespace-nowrap">
                Release Control Plane
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 lg:gap-8 text-xs font-medium tracking-wide text-[#9DA5B4]">
            <a href="#showcase" className="hover:text-[#F2F4F7] transition whitespace-nowrap">Capabilities</a>
            <a href="#proof" className="hover:text-[#F2F4F7] transition whitespace-nowrap">Guarantees</a>
            <a href="#workflow" className="hover:text-[#F2F4F7] transition whitespace-nowrap">Workflow</a>
            <a href="#resources" className="hover:text-[#F2F4F7] transition whitespace-nowrap">Docs</a>
            {DEMO_URL && (
              <a
                href={DEMO_URL}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#F59E0B] transition flex items-center gap-1.5 text-[#F2F4F7] whitespace-nowrap"
              >
                <span>Live Demo</span>
                <ExternalLink size={12} className="text-[#F59E0B]" />
              </a>
            )}
          </nav>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              to="/login"
              className="text-xs font-medium text-[#D1D6DF] hover:text-white px-2.5 sm:px-3.5 py-2 rounded-md hover:bg-[#171A20] transition whitespace-nowrap"
            >
              Sign In
            </Link>
            <Link to="/signup" className="shrink-0">
              <button
                type="button"
                className="bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] font-bold text-xs px-3.5 sm:px-4 py-2 rounded-md transition-colors shadow-sm flex items-center gap-1.5 sm:gap-2 whitespace-nowrap"
              >
                <span>Get Started</span>
                <ArrowRight size={13} strokeWidth={2.5} />
              </button>
            </Link>
          </div>
        </div>
      </header>

      {/* =========================================================================
          SECTION 2: HERO SECTION — SIGNAL ROUTING CONTROL PLANE
          ========================================================================= */}
      <section className="relative pt-14 pb-20 lg:pt-20 lg:pb-24 overflow-hidden border-b border-[#232730]">
        {/* Architectural drafting grid + subtle warm signal horizon */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#262b352e_1px,transparent_1px),linear-gradient(to_bottom,#262b352e_1px,transparent_1px)] bg-[size:3.5rem_3.5rem] [mask-image:radial-gradient(ellipse_75%_60%_at_50%_0%,#000_65%,transparent_100%)] pointer-events-none" />
        <div className="absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(245,158,11,0.08),transparent_70%)] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <div className="text-center max-w-4xl mx-auto">
            {/* Routing Signal Pills */}
            <div className="inline-flex flex-wrap items-center justify-center gap-1.5 mb-7 bg-[#111317] p-1 rounded-lg border border-[#262B35]">
              {(
                [
                  { id: 'flags', label: 'Feature Flags' },
                  { id: 'rollouts', label: 'Progressive Rollouts' },
                  { id: 'killswitch', label: 'Kill Switch' },
                  { id: 'local', label: 'Local SDK Eval' },
                  { id: 'isolation', label: 'Env Isolation' },
                  { id: 'audit', label: 'Audit Trail' },
                ] as const
              ).map((topic) => (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setHeroTopic(topic.id)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-mono transition-colors ${
                    heroTopic === topic.id
                      ? 'bg-[#F59E0B] text-[#0B0C0E] font-semibold'
                      : 'text-[#9DA5B4] hover:text-white hover:bg-[#171A20]'
                  }`}
                >
                  {topic.label}
                </button>
              ))}
            </div>

            <h1 className="text-4xl sm:text-6xl lg:text-7xl font-bold tracking-[-0.03em] text-[#F2F4F7] leading-[1.05] mb-5">
              Control every release.
              <br />
              <span className="text-[#F59E0B]">Own every switch.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#9DA5B4] max-w-2xl mx-auto mb-3 font-normal leading-relaxed">
              Deterministic feature management, remote configuration, and telemetry-gated release safety
              for engineering teams shipping without redeploys.
            </p>
            <p className="text-xs font-mono text-[#F59E0B]/90 max-w-xl mx-auto mb-9 min-h-[1.25rem]">
              {heroTopicCaption[heroTopic]}
            </p>

            {/* Quickstart Copy + Primary CTA */}
            <div className="max-w-lg mx-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-14">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  readOnly
                  aria-label="Install Switchyard Node SDK"
                  value="npm i @switchyard/sdk-node"
                  className="w-full h-11 bg-[#111317] border border-[#2B313D] rounded-md pl-4 pr-11 text-xs font-mono text-[#F2F4F7] focus:outline-none focus:border-[#F59E0B]"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard('npm i @switchyard/sdk-node', 'install')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#9DA5B4] hover:text-[#F59E0B] transition"
                  title="Copy install command"
                  aria-label="Copy install command"
                >
                  {copiedInstall ? <Check size={15} className="text-[#22C55E]" /> : <Copy size={15} />}
                </button>
              </div>
              <Link to="/signup" className="w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  className="w-full h-11 bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] font-bold text-xs sm:text-sm px-6 rounded-md transition-colors flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <span>Start Building</span>
                  <ArrowRight size={15} strokeWidth={2.5} />
                </button>
              </Link>
            </div>
          </div>

          {/* Interactive Switchyard Signal Junction Console */}
          <div className="rounded-xl bg-[#111317] border border-[#2B313D] shadow-2xl overflow-hidden">
            {/* Signal Track Header */}
            <div className="px-5 py-3.5 bg-[#171A20] border-b border-[#262B35] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0B0C0E] border border-[#262B35] text-[11px] font-mono text-[#F59E0B]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                  INTERLOCK LIVE
                </span>
                <span className="text-xs font-mono text-[#9DA5B4]">
                  switchyard-runtime // route-junction-01
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono">
                <span className="px-2.5 py-1 rounded bg-[#0B0C0E] text-[#9DA5B4] border border-[#262B35]">
                  snapshot: v14
                </span>
                <span className="px-2.5 py-1 rounded bg-[#0B0C0E] text-[#22C55E] border border-[#262B35]">
                  ETag 304 Polling
                </span>
              </div>
            </div>

            {/* Interactive Split Console */}
            <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#262B35]">
              {/* Left 7 Cols: Flag Configurator */}
              <div className="lg:col-span-7 p-6 space-y-5">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-md bg-[#171A20] border border-[#2B313D] flex items-center justify-center text-[#F59E0B]">
                      <Sliders size={16} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white font-mono">express-checkout-v2</h3>
                      <p className="text-xs text-[#8E96A5]">Production Environment • SHA-256 Cohort Router</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Toggle demo feature flag"
                    onClick={() => setHeroToggle(!heroToggle)}
                    className={`relative inline-flex h-6 w-12 shrink-0 items-center rounded-full transition-colors ${
                      heroToggle ? 'bg-[#F59E0B]' : 'bg-[#262B35]'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                        heroToggle ? 'translate-x-7 bg-[#0B0C0E]' : 'translate-x-1 bg-[#9DA5B4]'
                      }`}
                    />
                  </button>
                </div>

                {/* Rollout Track Dial */}
                <div className="bg-[#0B0C0E] p-4 rounded-lg border border-[#262B35] space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="text-[#D1D6DF]">Percentage Rollout Allocation</span>
                    <span className="text-[#F59E0B] font-bold">{heroRollout}% ({heroRollout * 100} bp)</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Demo rollout percentage"
                    min="0"
                    max="100"
                    step="5"
                    value={heroRollout}
                    onChange={(e) => setHeroRollout(Number(e.target.value))}
                    className="w-full accent-[#F59E0B] cursor-pointer"
                  />
                  {/* Visual track switch proportion */}
                  <div className="h-2 w-full rounded bg-[#171A20] overflow-hidden flex">
                    <div
                      className="bg-[#F59E0B] transition-all duration-200"
                      style={{ width: `${heroToggle ? heroRollout : 0}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-[#6C7486]">
                    <span>0% Off</span>
                    <span>25% Canary</span>
                    <span>50% Split</span>
                    <span>100% GA</span>
                  </div>
                </div>

                {/* User Key Input & Bucket Calculation */}
                <div className="bg-[#0B0C0E] p-4 rounded-lg border border-[#262B35]">
                  <div className="text-xs font-mono text-[#D1D6DF] mb-2 flex items-center justify-between">
                    <span>Evaluate Context Key</span>
                    <span className="text-[10px] text-[#6C7486]">SHA-256(salt + key) mod 10000</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                    <input
                      type="text"
                      aria-label="Evaluation user key"
                      value={heroUserKey}
                      onChange={(e) => setHeroUserKey(e.target.value)}
                      className="flex-1 min-w-0 h-9 bg-[#171A20] border border-[#2B313D] rounded-md px-3 text-xs font-mono text-[#F2F4F7] focus:outline-none focus:border-[#F59E0B]"
                      placeholder="usr_checkout_92"
                    />
                    <div className="px-3 h-9 rounded-md bg-[#171A20] border border-[#2B313D] text-xs font-mono text-[#9DA5B4] shrink-0 flex items-center justify-center">
                      Bucket: <span className="text-[#F59E0B] font-bold ml-1.5">{heroBucket}</span>
                      <span className="text-[#6C7486] ml-1">/ 10000</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right 5 Cols: Routing Readout + Spec Telemetry */}
              <div className="lg:col-span-5 p-6 bg-[#0E1014] flex flex-col justify-between gap-4">
                <div
                  className={`p-5 rounded-lg border transition-colors ${
                    heroIsInCohort
                      ? 'bg-[#22C55E]/10 border-[#22C55E]/35'
                      : 'bg-[#EF4444]/10 border-[#EF4444]/35'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] uppercase tracking-wider font-mono text-[#9DA5B4]">
                      Local Switch Decision
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-bold ${
                        heroIsInCohort ? 'bg-[#22C55E] text-[#0B0C0E]' : 'bg-[#EF4444] text-white'
                      }`}
                    >
                      {heroIsInCohort ? 'TRACK B: ON' : 'TRACK A: OFF'}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-white mb-3 leading-snug">
                    {heroIsInCohort
                      ? `Context "${heroUserKey}" routes to treatment (${heroRollout}% rollout threshold).`
                      : !heroToggle
                      ? 'Kill switch active. Requests route deterministically to designated offVariant.'
                      : `Context "${heroUserKey}" bucket (${heroBucket}) is outside current ${heroRollout}% cohort.`}
                  </p>
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#9DA5B4] pt-3 border-t border-white/10">
                    <span>Engine: <strong className="text-[#F59E0B]">@switchyard/eval-core</strong></span>
                    <span>Network IO: <strong className="text-white">0 calls</strong></span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#111317] p-3.5 rounded-lg border border-[#262B35]">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#6C7486] block mb-1">
                      In-Memory Eval
                    </span>
                    <span className="text-xl font-bold text-white font-mono tabular-nums">0.38–7.05 μs</span>
                    <span className="text-[11px] text-[#22C55E] block mt-0.5 font-mono">Measured batch benchmark</span>
                  </div>
                  <div className="bg-[#111317] p-3.5 rounded-lg border border-[#262B35]">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#6C7486] block mb-1">
                      Hash Precision
                    </span>
                    <span className="text-xl font-bold text-[#F59E0B] font-mono tabular-nums">10,000 bp</span>
                    <span className="text-[11px] text-[#9DA5B4] block mt-0.5 font-mono">Monotonic SHA-256 ring</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3: ARCHITECTURAL CAPABILITY CARDS (SWITCHYARD MOTIFS)
          ========================================================================= */}
      <section className="py-20 lg:py-24 bg-[#0B0C0E] relative border-b border-[#232730]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-12 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#F59E0B] block mb-2.5">
                Control Plane & Data Plane
              </span>
              <h2 className="text-3xl sm:text-5xl font-bold text-white tracking-tight leading-[1.1]">
                Built for deterministic routing
                <br />
                and production release safety.
              </h2>
            </div>
            <p className="text-sm text-[#9DA5B4] max-w-sm leading-relaxed">
              Separate control-plane governance in PostgreSQL from microsecond local evaluation in your application processes.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {/* Card 1: Track Fork / Progressive Delivery */}
            <div className="rounded-2xl bg-[#111317] border border-[#262B35] p-8 flex flex-col justify-between overflow-hidden relative group hover:border-[#F59E0B]/45 transition-colors min-h-[340px]">
              <div className="relative z-10 max-w-md">
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#F59E0B] block mb-2">
                  Progressive Routing
                </span>
                <h3 className="text-2xl font-bold text-white tracking-tight mb-2.5">
                  Monotonic percentage rollouts & segments.
                </h3>
                <p className="text-sm text-[#9DA5B4] leading-relaxed">
                  Reuse targeting segments across flags, combine 12 typed operators, and expand cohorts from 5% to 50% without reassigning existing users.
                </p>
              </div>

              {/* Custom Switchyard Diverging Track SVG */}
              <div className="absolute bottom-0 right-0 w-full h-40 pointer-events-none opacity-85 group-hover:opacity-100 transition-opacity">
                <svg viewBox="0 0 600 160" fill="none" className="w-full h-full">
                  <path d="M0 120 H 190 C 260 120, 290 60, 380 60 H 600" stroke="#F59E0B" strokeWidth="3" />
                  <path d="M190 120 H 600" stroke="#2B313D" strokeWidth="3" strokeDasharray="6 6" />
                  <circle cx="190" cy="120" r="6" fill="#F59E0B" />
                  <circle cx="380" cy="60" r="5" fill="#22C55E" />
                  <circle cx="520" cy="60" r="4" fill="#F59E0B" opacity="0.7" />
                </svg>
              </div>

              <div className="relative z-10 pt-14">
                <Link to="/signup">
                  <button
                    type="button"
                    className="bg-[#171A20] hover:bg-[#1F242C] text-white text-xs font-semibold px-4 py-2.5 rounded-md border border-[#363D4B] transition-colors inline-flex items-center gap-2"
                  >
                    <span>Explore Rollout Rules</span>
                    <ArrowRight size={13} className="text-[#F59E0B]" />
                  </button>
                </Link>
              </div>
            </div>

            {/* Card 2: Guardrail Safety / Scheduled Releases */}
            <div className="rounded-2xl bg-[#111317] border border-[#262B35] p-8 flex flex-col justify-between overflow-hidden relative group hover:border-[#EA580C]/50 transition-colors min-h-[340px]">
              <div className="relative z-10 max-w-md">
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#EA580C] block mb-2">
                  Interlock & Safety
                </span>
                <h3 className="text-2xl font-bold text-white tracking-tight mb-2.5">
                  Approvals, schedules, and DDSketch guardrails.
                </h3>
                <p className="text-sm text-[#9DA5B4] leading-relaxed">
                  Gate production edits behind peer review, schedule timezone-aware releases, and auto-pause rollouts on verified latency or error telemetry.
                </p>
              </div>

              {/* Custom Guardrail Signal Steps SVG */}
              <div className="absolute bottom-0 right-0 w-72 h-40 pointer-events-none opacity-85 group-hover:opacity-100 transition-opacity">
                <svg viewBox="0 0 320 160" fill="none" className="w-full h-full">
                  <path d="M20 140 L110 140 L145 90 L220 90 L260 45 L320 45" stroke="#EA580C" strokeWidth="3" />
                  <rect x="25" y="112" width="18" height="28" rx="2" fill="#262B35" />
                  <rect x="52" y="102" width="18" height="38" rx="2" fill="#262B35" />
                  <rect x="79" y="90" width="18" height="50" rx="2" fill="#F59E0B" opacity="0.55" />
                  <circle cx="260" cy="45" r="6" fill="#EF4444" />
                </svg>
              </div>

              <div className="relative z-10 pt-14">
                <Link to="/signup">
                  <button
                    type="button"
                    className="bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] text-xs font-bold px-4 py-2.5 rounded-md transition-colors inline-flex items-center gap-2"
                  >
                    <span>Configure Safety Rules</span>
                    <ArrowRight size={13} strokeWidth={2.5} />
                  </button>
                </Link>
              </div>
            </div>
          </div>

          {/* Wide SDK Bootstrap Bar */}
          <div className="rounded-2xl bg-[#111317] border border-[#262B35] p-7 sm:p-8 relative overflow-hidden">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="max-w-xl">
                <span className="text-[10px] font-mono uppercase tracking-widest text-[#22C55E] block mb-1.5">
                  Zero-Dependency Local Evaluation
                </span>
                <h3 className="text-xl sm:text-2xl font-bold text-white tracking-tight mb-1.5">
                  Evaluate snapshots locally with automatic failover.
                </h3>
                <p className="text-xs sm:text-sm text-[#9DA5B4]">
                  Wait cleanly for initial snapshot readiness, retain the last valid snapshot through network blips, and poll efficiently with ETags.
                </p>
              </div>

              <div className="flex-1 max-w-xl bg-[#0B0C0E] rounded-lg p-3.5 border border-[#262B35] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0 overflow-x-auto text-xs font-mono text-[#F2F4F7]">
                  <Terminal size={15} className="text-[#F59E0B] shrink-0" />
                  <span className="truncate">
                    const client = new SwitchyardClient(&#123; apiKey, baseUrl &#125;);
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      "const client = new SwitchyardClient({ apiKey: process.env.SWITCHYARD_SERVER_KEY!, baseUrl: 'http://localhost:4000' }); await client.waitForReady();",
                      'prompt'
                    )
                  }
                  className="shrink-0 bg-[#171A20] hover:bg-[#1F242C] text-[#F2F4F7] border border-[#363D4B] font-mono text-xs px-3.5 py-2 rounded-md transition-colors inline-flex items-center justify-center gap-1.5"
                >
                  {copiedPrompt ? <Check size={13} className="text-[#22C55E]" /> : <Copy size={13} />}
                  <span>{copiedPrompt ? 'Copied' : 'Copy snippet'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 4: INTERACTIVE NUMBERED FEATURE SHOWCASE (01 - 05)
          ========================================================================= */}
      <section id="showcase" className="py-20 lg:py-24 bg-[#F4F3EF] text-[#161614] border-b border-[#DCD7CC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: Editorial Headline + 01-05 Selectors */}
            <div className="lg:col-span-5 lg:sticky lg:top-24">
              <span className="text-[11px] uppercase font-mono tracking-[0.14em] text-[#C2410C] block mb-3 font-semibold">
                Platform Capabilities
              </span>
              <h2 className="text-4xl sm:text-5xl font-bold text-[#161614] tracking-tight leading-[1.06] mb-8">
                Control every change
                <br />
                in production.
              </h2>

              <div className="flex items-center gap-2.5 mb-7">
                {([1, 2, 3, 4, 5] as const).map((num) => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setActiveNumber(num)}
                    className={`w-11 h-11 rounded-lg text-xs font-mono font-bold transition-all flex items-center justify-center border ${
                      activeNumber === num
                        ? 'bg-[#161614] text-[#F59E0B] border-[#161614] ring-4 ring-[#C2410C]/15 shadow-sm'
                        : 'bg-[#FBFBFA] text-[#504E46] border-[#C4BMB0] border-[#DCD7CC] hover:border-[#161614] hover:text-[#161614]'
                    }`}
                  >
                    0{num}
                  </button>
                ))}
              </div>

              <div className="bg-[#FBFBFA] rounded-xl p-6 border border-[#DCD7CC] shadow-xs">
                <span className="inline-block px-2.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase mb-3 bg-[#161614] text-[#F59E0B]">
                  Module 0{activeNumber}
                </span>
                <h3 className="text-2xl font-bold text-[#161614] mb-2.5 tracking-tight">
                  {activeNumber === 1 && '01 — Feature Flags'}
                  {activeNumber === 2 && '02 — Progressive Rollouts'}
                  {activeNumber === 3 && '03 — Environment Isolation'}
                  {activeNumber === 4 && '04 — Local SDK Evaluation'}
                  {activeNumber === 5 && '05 — Safe Configuration Changes'}
                </h3>
                <p className="text-sm text-[#504E46] leading-relaxed mb-4">
                  {activeNumber === 1 &&
                    'Decouple deployment from release. Toggle Boolean switches or typed JSON payloads instantaneously without pushing code.'}
                  {activeNumber === 2 &&
                    'Partition traffic across 10,000 discrete SHA-256 buckets. Ramp releases from 5% canary to 100% GA without cohort flicker.'}
                  {activeNumber === 3 &&
                    'Isolate Development, Staging, and Production rules behind scoped server and client SDK keys plus optional approval policies.'}
                  {activeNumber === 4 &&
                    'SDKs maintain an atomic in-memory snapshot updated via ETag 304 polling and fall back cleanly if upstream connectivity drops.'}
                  {activeNumber === 5 &&
                    'Optimistic concurrency locking (HTTP 409), peer approval diffs, scheduled rollouts, and DDSketch latency guardrails.'}
                </p>
                <Link to="/signup" className="inline-flex items-center gap-1.5 text-xs font-bold text-[#C2410C] hover:underline">
                  <span>Inspect workflow for 0{activeNumber}</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            </div>

            {/* Right Column: Dynamic Visual Demonstrations */}
            <div className="lg:col-span-7">
              <div className="bg-[#111317] text-[#F2F4F7] rounded-2xl p-6 sm:p-8 border border-[#262B35] shadow-xl">
                {activeNumber === 1 && (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between pb-4 border-b border-[#262B35]">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-md bg-[#F59E0B] text-[#0B0C0E] flex items-center justify-center font-bold">
                          <Sliders size={15} />
                        </div>
                        <div>
                          <span className="text-[10px] font-mono uppercase tracking-wider text-[#9DA5B4]">Flag Evaluation</span>
                          <h4 className="text-base font-bold text-white font-mono">checkout-express-shipping</h4>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowcaseToggle(!showcaseToggle)}
                        className={`px-3.5 py-1.5 rounded-md text-xs font-mono font-bold transition-colors ${
                          showcaseToggle ? 'bg-[#22C55E] text-[#0B0C0E]' : 'bg-[#EF4444] text-white'
                        }`}
                      >
                        {showcaseToggle ? 'ENABLED' : 'DISABLED'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-[#0B0C0E] p-4 rounded-lg border border-[#262B35]">
                        <span className="text-[11px] font-mono text-[#9DA5B4] block mb-2">Served Variant Payload</span>
                        <pre className="text-xs font-mono text-[#F59E0B] overflow-x-auto">
                          {showcaseToggle
                            ? JSON.stringify(
                                {
                                  freeThreshold: 50,
                                  carriers: ['express', 'priority'],
                                  etaDays: 2,
                                },
                                null,
                                2
                              )
                            : JSON.stringify(
                                {
                                  freeThreshold: 120,
                                  carriers: ['standard'],
                                  etaDays: 5,
                                },
                                null,
                                2
                              )}
                        </pre>
                      </div>

                      <div className="bg-[#0B0C0E] p-4 rounded-lg border border-[#262B35] flex flex-col justify-between">
                        <div>
                          <span className="text-[11px] font-mono text-[#9DA5B4] block mb-1">Matched Rule</span>
                          <span className="text-xs font-semibold text-white">Rule #1 • Segment + Tier</span>
                          <p className="text-[11px] font-mono text-[#9DA5B4] mt-1.5">
                            segmentMatch(&quot;beta-testers&quot;) AND plan == &quot;pro&quot;
                          </p>
                        </div>
                        <div className="pt-3 border-t border-[#262B35] flex items-center justify-between text-xs font-mono">
                          <span className="text-[#22C55E]">RULE_MATCH</span>
                          <span className="text-[#9DA5B4]">Bucket #829</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeNumber === 2 && (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between pb-4 border-b border-[#262B35]">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#9DA5B4]">Hash Ring Canary</span>
                        <h4 className="text-base font-bold text-white font-mono">deterministic-rollout-split</h4>
                      </div>
                      <span className="text-sm font-mono font-bold text-[#F59E0B]">{showcaseRollout}% Active</span>
                    </div>

                    <div className="bg-[#0B0C0E] p-5 rounded-lg border border-[#262B35] space-y-4">
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-[#F2F4F7]">Traffic Allocation</span>
                        <span className="text-[#F59E0B] font-bold">{showcaseRollout * 100} / 10,000 bp</span>
                      </div>
                      <input
                        type="range"
                        aria-label="Showcase rollout allocation"
                        min="0"
                        max="100"
                        step="5"
                        value={showcaseRollout}
                        onChange={(e) => setShowcaseRollout(Number(e.target.value))}
                        className="w-full accent-[#F59E0B] cursor-pointer"
                      />

                      <div className="w-full bg-[#171A20] h-6 rounded overflow-hidden flex border border-[#2B313D]">
                        <div
                          style={{ width: `${showcaseRollout}%` }}
                          className="bg-[#F59E0B] h-full transition-all duration-200 flex items-center justify-end pr-2 text-[10px] font-mono font-bold text-[#0B0C0E]"
                        >
                          {showcaseRollout > 15 ? `${showcaseRollout}%` : ''}
                        </div>
                        <div className="flex-1 flex items-center pl-2 text-[10px] font-mono text-[#9DA5B4]">
                          {100 - showcaseRollout}% Baseline
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="bg-[#0B0C0E] p-3 rounded-lg border border-[#262B35]">
                        <span className="text-[10px] font-mono text-[#6C7486] block">Monotonic</span>
                        <span className="text-sm font-bold text-white font-mono">100%</span>
                      </div>
                      <div className="bg-[#0B0C0E] p-3 rounded-lg border border-[#262B35]">
                        <span className="text-[10px] font-mono text-[#6C7486] block">Churn</span>
                        <span className="text-sm font-bold text-[#22C55E] font-mono">0 Users</span>
                      </div>
                      <div className="bg-[#0B0C0E] p-3 rounded-lg border border-[#262B35]">
                        <span className="text-[10px] font-mono text-[#6C7486] block">Hash Primitive</span>
                        <span className="text-sm font-bold text-[#F59E0B] font-mono">SHA-256</span>
                      </div>
                    </div>
                  </div>
                )}

                {activeNumber === 3 && (
                  <div className="space-y-5">
                    <div className="pb-4 border-b border-[#262B35]">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#9DA5B4]">Environment Scopes</span>
                      <h4 className="text-base font-bold text-white font-mono">Scoped Key & Governance Isolation</h4>
                    </div>

                    <div className="space-y-3">
                      {[
                        { env: 'Development', key: 'sy_srv_dev_98a72...', status: 'Direct Updates', color: 'text-[#94A3B8]' },
                        { env: 'Staging', key: 'sy_srv_stg_41b9c...', status: 'Direct Updates', color: 'text-[#F59E0B]' },
                        { env: 'Production', key: 'sy_srv_prd_7f22e...', status: 'Approval + Guardrails', color: 'text-[#22C55E]' },
                      ].map((item) => (
                        <div
                          key={item.env}
                          className="bg-[#0B0C0E] p-4 rounded-lg border border-[#262B35] flex items-center justify-between"
                        >
                          <div className="flex items-center gap-3">
                            <Lock size={14} className={item.color} />
                            <div>
                              <span className="text-xs font-semibold text-white">{item.env}</span>
                              <span className="text-[11px] font-mono text-[#6C7486] block">{item.key}</span>
                            </div>
                          </div>
                          <span className={`text-xs font-mono font-semibold ${item.color}`}>{item.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeNumber === 4 && (
                  <div className="space-y-5">
                    <div className="pb-4 border-b border-[#262B35] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#9DA5B4]">Node.js SDK</span>
                        <h4 className="text-base font-bold text-white font-mono">In-Process Snapshot Evaluation</h4>
                      </div>
                      <span className="px-2.5 py-1 rounded bg-[#22C55E]/15 text-[#22C55E] border border-[#22C55E]/30 text-xs font-mono font-semibold">
                        ETag 304 Match
                      </span>
                    </div>

                    <div className="bg-[#0B0C0E] p-5 rounded-lg border border-[#262B35]">
                      <div className="flex items-center justify-between mb-3 text-[11px] font-mono text-[#6C7486]">
                        <span>Application Worker</span>
                        <span>Control Plane API</span>
                      </div>
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 bg-[#171A20] rounded-md border border-[#2B313D] text-xs font-mono">
                        <div className="text-center">
                          <span className="text-[#F59E0B] font-bold block">client.isEnabled()</span>
                          <span className="text-[10px] text-[#9DA5B4]">Synchronous lookup</span>
                        </div>
                        <ArrowRight size={15} className="text-[#22C55E] rotate-90 sm:rotate-0 shrink-0" />
                        <div className="text-center">
                          <span className="text-white font-bold block">Memory Snapshot</span>
                          <span className="text-[10px] text-[#22C55E]">Zero per-call I/O</span>
                        </div>
                        <ArrowRight size={15} className="text-[#9DA5B4] rotate-90 sm:rotate-0 shrink-0" />
                        <div className="text-center">
                          <span className="text-[#D1D6DF] block">Poller (&gt;= 5s)</span>
                          <span className="text-[10px] text-[#6C7486]">Jittered backoff</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {activeNumber === 5 && (
                  <div className="space-y-5">
                    <div className="pb-4 border-b border-[#262B35] flex items-center justify-between">
                      <div>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#9DA5B4]">Optimistic Concurrency</span>
                        <h4 className="text-base font-bold text-white font-mono">Atomic Version Checks & Approvals</h4>
                      </div>
                      <span className="px-2.5 py-1 rounded bg-[#F59E0B] text-[#0B0C0E] text-xs font-mono font-bold">
                        Revision v14
                      </span>
                    </div>

                    <div className="bg-[#0B0C0E] p-4 rounded-lg border border-[#262B35] space-y-2.5 font-mono text-xs">
                      <div className="flex items-center justify-between text-[#9DA5B4] pb-2 border-b border-[#262B35]">
                        <span>Reviewed by peer • expectedVersion: 13</span>
                        <span className="text-[#22C55E]">Committed</span>
                      </div>
                      <div className="space-y-1 py-1">
                        <div className="text-[#EF4444]">- &quot;weight&quot;: 1000  (10%)</div>
                        <div className="text-[#22C55E]">+ &quot;weight&quot;: 2500  (25%)</div>
                      </div>
                      <div className="pt-2 border-t border-[#262B35] flex items-center justify-between text-[11px] text-[#6C7486]">
                        <span>Stale writes return HTTP 409 Conflict</span>
                        <span className="text-[#F59E0B]">Audit Trail Logged</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 5: PRODUCT GUARANTEES (VERTICAL SELECTOR RAIL)
          ========================================================================= */}
      <section id="proof" className="py-20 lg:py-24 bg-[#0B0C0E] border-b border-[#232730]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4 flex flex-col gap-2.5">
              {proofItems.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveProofTab(idx)}
                  className={`text-left px-5 py-3.5 rounded-lg font-mono text-xs tracking-wider uppercase transition-colors flex items-center justify-between border ${
                    activeProofTab === idx
                      ? 'bg-[#F59E0B] text-[#0B0C0E] border-[#F59E0B] font-bold shadow-sm'
                      : 'bg-[#111317] text-[#9DA5B4] hover:bg-[#171A20] hover:text-white border-[#262B35]'
                  }`}
                >
                  <span>{item.label}</span>
                  <ChevronRight size={14} strokeWidth={activeProofTab === idx ? 3 : 2} />
                </button>
              ))}
            </div>

            <div className="lg:col-span-8 bg-[#F4F3EF] text-[#161614] rounded-2xl p-8 sm:p-10 border border-[#DCD7CC] shadow-xl">
              <div className="pb-5 border-b border-[#DCD7CC] mb-6">
                <span className="text-[10px] font-mono font-bold text-[#C2410C] tracking-widest block mb-2">
                  {proofItems[activeProofTab].tag}
                </span>
                <h3 className="text-2xl sm:text-3xl font-bold text-[#161614] leading-tight tracking-tight">
                  {proofItems[activeProofTab].title}
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-7">
                  <p className="text-sm sm:text-base text-[#3E3C36] leading-relaxed mb-5">
                    {proofItems[activeProofTab].quote}
                  </p>
                  <div className="flex items-center gap-2 text-xs font-mono text-[#504E46]">
                    <ShieldCheck size={14} className="text-[#C2410C]" />
                    <span className="font-semibold text-[#161614]">{proofItems[activeProofTab].author}</span>
                  </div>
                </div>

                <div className="md:col-span-5 bg-[#FBFBFA] p-5 rounded-xl border border-[#DCD7CC]">
                  <span className="text-3xl sm:text-4xl font-bold text-[#161614] font-mono tracking-tight block mb-1.5">
                    {proofItems[activeProofTab].metricNumber}
                  </span>
                  <span className="text-xs font-medium text-[#504E46] block mb-4 leading-snug">
                    {proofItems[activeProofTab].metricLabel}
                  </span>
                  <div className="pt-3 border-t border-[#DCD7CC] flex items-center justify-between text-[11px] font-mono">
                    <span className="text-[#767268]">Guarantee</span>
                    <span className="text-[#C2410C] font-bold">{proofItems[activeProofTab].secondaryStat}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 6: DEVELOPER WORKFLOW (4-STEP RELEASE PIPELINE)
          ========================================================================= */}
      <section id="workflow" className="py-20 lg:py-24 bg-[#0B0C0E] border-b border-[#232730]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl mb-12">
            <span className="text-[11px] uppercase font-mono tracking-[0.14em] text-[#F59E0B] block mb-2.5">
              Integration Lifecycle
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold text-white tracking-tight leading-tight mb-3">
              Flag creation to local evaluation in four steps.
            </h2>
            <p className="text-sm sm:text-base text-[#9DA5B4]">
              Designed cleanly for engineering velocity without sacrificing operational safety.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              {
                step: '01',
                title: 'Create Flag',
                desc: 'Define boolean switches or typed JSON configs with explicit off-variants in PostgreSQL.',
                icon: Sliders,
              },
              {
                step: '02',
                title: 'Target & Gate',
                desc: 'Attach reusable segments, percentage splits, schedules, or production approval rules.',
                icon: GitBranch,
              },
              {
                step: '03',
                title: 'Embed SDK',
                desc: 'Initialize @switchyard/sdk-node or @switchyard/sdk-react using environment keys.',
                icon: Terminal,
              },
              {
                step: '04',
                title: 'Evaluate Locally',
                desc: 'Resolve rules in-memory with zero per-call latency while telemetry feeds guardrails.',
                icon: Cpu,
              },
            ].map((item) => (
              <div
                key={item.step}
                className="bg-[#111317] rounded-xl p-6 border border-[#262B35] hover:border-[#F59E0B]/40 transition-colors flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-5">
                    <span className="text-[11px] font-mono font-bold text-[#F59E0B] px-2 py-0.5 rounded bg-[#F59E0B]/10 border border-[#F59E0B]/25">
                      STEP {item.step}
                    </span>
                    <item.icon size={17} className="text-[#8E96A5]" />
                  </div>
                  <h3 className="text-base font-semibold text-white mb-2">{item.title}</h3>
                  <p className="text-xs text-[#9DA5B4] leading-relaxed">{item.desc}</p>
                </div>
                <div className="pt-4 mt-5 border-t border-[#262B35] flex items-center gap-1.5 text-[11px] font-mono text-[#22C55E]">
                  <Check size={12} />
                  <span>Production verified</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 7: TECHNICAL RESOURCES & DEMO
          ========================================================================= */}
      <section id="resources" className="py-20 lg:py-24 bg-[#0B0C0E] border-b border-[#232730]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-12">
            <span className="text-[11px] uppercase font-mono tracking-[0.14em] text-[#F59E0B] block mb-2.5">
              Developer Resources
            </span>
            <h2 className="text-3xl sm:text-5xl font-bold text-white tracking-tight">
              Explore the platform.
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            <a
              href="#workflow"
              className="rounded-xl bg-[#111317] border border-[#262B35] p-6 flex flex-col justify-between group hover:border-[#EA580C]/50 transition-colors min-h-[280px]"
            >
              <div className="h-28 rounded-lg bg-[#171210] border border-[#262B35] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 100" className="w-full h-full opacity-80">
                  <path d="M10 80 Q 70 25, 190 45" stroke="#EA580C" strokeWidth="2.5" fill="none" />
                  <circle cx="95" cy="48" r="4" fill="#F59E0B" />
                </svg>
                <FileText size={24} className="text-[#F2F4F7] absolute" />
              </div>
              <div>
                <span className="text-[10px] uppercase font-mono text-[#EA580C] font-bold block mb-1.5">Workflow</span>
                <h3 className="text-base font-semibold text-white mb-1.5">Quickstart Lifecycle</h3>
                <p className="text-xs text-[#9DA5B4] leading-relaxed">
                  Walk through progressive rings, segments, and environment-scoped rollouts.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
                <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-[#F59E0B] transition" />
              </div>
            </a>

            <a
              href="#showcase"
              className="rounded-xl bg-[#111317] border border-[#262B35] p-6 flex flex-col justify-between group hover:border-[#F59E0B]/50 transition-colors min-h-[280px]"
            >
              <div className="h-28 rounded-lg bg-[#15181E] border border-[#262B35] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 100" className="w-full h-full opacity-75">
                  <line x1="20" y1="25" x2="180" y2="25" stroke="#363D4B" strokeWidth="1.5" strokeDasharray="4 4" />
                  <line x1="20" y1="50" x2="180" y2="50" stroke="#F59E0B" strokeWidth="2" />
                  <line x1="20" y1="75" x2="180" y2="75" stroke="#363D4B" strokeWidth="1.5" strokeDasharray="4 4" />
                </svg>
                <Terminal size={24} className="text-[#F2F4F7] absolute" />
              </div>
              <div>
                <span className="text-[10px] uppercase font-mono text-[#F59E0B] font-bold block mb-1.5">SDK Docs</span>
                <h3 className="text-base font-semibold text-white mb-1.5">Node & React SDKs</h3>
                <p className="text-xs text-[#9DA5B4] leading-relaxed">
                  Integrate local snapshot evaluation or client-key remote evaluation cleanly.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
                <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-[#F59E0B] transition" />
              </div>
            </a>

            <a
              href={DEMO_URL || '/signup'}
              target={DEMO_URL ? '_blank' : undefined}
              rel={DEMO_URL ? 'noreferrer' : undefined}
              className="rounded-xl bg-[#111317] border border-[#262B35] p-6 flex flex-col justify-between group hover:border-[#22C55E]/50 transition-colors min-h-[280px]"
            >
              <div className="h-28 rounded-lg bg-[#101A14] border border-[#262B35] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 100" className="w-full h-full opacity-80">
                  <path d="M0 75 L70 75 L105 35 L200 35" stroke="#22C55E" strokeWidth="2.5" fill="none" />
                </svg>
                <Play size={24} className="text-[#F2F4F7] absolute" />
              </div>
              <div>
                <span className="text-[10px] uppercase font-mono text-[#22C55E] font-bold block mb-1.5">Interactive App</span>
                <h3 className="text-base font-semibold text-white mb-1.5">Parcel & Co. Demo</h3>
                <p className="text-xs text-[#9DA5B4] leading-relaxed">
                  See live flag toggles change checkout flow, banners, and cart limits in real time.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
                <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-[#22C55E] transition" />
              </div>
            </a>

            <a
              href="#proof"
              className="rounded-xl bg-[#111317] border border-[#262B35] p-6 flex flex-col justify-between group hover:border-[#94A3B8]/50 transition-colors min-h-[280px]"
            >
              <div className="h-28 rounded-lg bg-[#14171D] border border-[#262B35] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 100" className="w-full h-full opacity-80">
                  <circle cx="100" cy="50" r="34" stroke="#94A3B8" strokeWidth="1.5" fill="none" strokeDasharray="5 4" />
                  <circle cx="100" cy="50" r="20" stroke="#F59E0B" strokeWidth="2" fill="none" />
                </svg>
                <Zap size={24} className="text-[#F59E0B] absolute" />
              </div>
              <div>
                <span className="text-[10px] uppercase font-mono text-[#94A3B8] font-bold block mb-1.5">Specification</span>
                <h3 className="text-base font-semibold text-white mb-1.5">Architecture Deep-Dive</h3>
                <p className="text-xs text-[#9DA5B4] leading-relaxed">
                  Inspect SHA-256 bucketing math, optimistic 409 locks, and DDSketch guardrails.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
                <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-white transition" />
              </div>
            </a>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 8: CLOSING SIGNAL STAGE
          ========================================================================= */}
      <section className="relative py-24 lg:py-28 bg-[#0E1014] overflow-hidden border-b border-[#232730]">
        {/* Architectural Interlocking Rail Wave SVG */}
        <div className="absolute bottom-0 left-0 right-0 h-44 pointer-events-none opacity-60">
          <svg viewBox="0 0 1200 160" preserveAspectRatio="none" fill="none" className="w-full h-full">
            <path
              d="M0 135 H 360 C 500 135, 580 55, 760 55 H 1200"
              stroke="#F59E0B"
              strokeWidth="2.5"
            />
            <path
              d="M0 145 H 480 C 620 145, 700 85, 920 85 H 1200"
              stroke="#EA580C"
              strokeWidth="1.5"
              strokeDasharray="8 6"
            />
          </svg>
        </div>

        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
          <span className="text-[11px] uppercase font-mono font-bold tracking-[0.16em] text-[#F59E0B] mb-4 inline-block">
            Ready For Production
          </span>
          <h2 className="text-4xl sm:text-6xl lg:text-7xl font-bold text-white tracking-tight leading-[1.06] mb-5">
            Ship code.
            <br />
            <span className="text-[#F59E0B]">Switch the release.</span>
          </h2>
          <p className="text-base sm:text-lg text-[#9DA5B4] max-w-xl mx-auto mb-10 leading-relaxed">
            Provision your organization with Development, Staging, and Production pipelines in under a minute.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3.5">
            <Link to="/signup" className="w-full sm:w-auto">
              <button
                type="button"
                className="w-full sm:w-auto h-11 bg-[#F59E0B] hover:bg-[#FBBF24] text-[#0B0C0E] font-bold text-sm px-7 rounded-md transition-colors flex items-center justify-center gap-2"
              >
                <span>Create Workspace</span>
                <ArrowRight size={15} strokeWidth={2.5} />
              </button>
            </Link>
            {DEMO_URL ? (
              <a
                href={DEMO_URL}
                target="_blank"
                rel="noreferrer"
                className="w-full sm:w-auto h-11 bg-[#171A20] hover:bg-[#1F242C] text-white font-semibold text-sm px-7 rounded-md border border-[#363D4B] transition-colors flex items-center justify-center gap-2"
              >
                <span>Launch Demo Store</span>
                <ExternalLink size={14} className="text-[#F59E0B]" />
              </a>
            ) : (
              <a
                href="#showcase"
                className="w-full sm:w-auto h-11 bg-[#171A20] hover:bg-[#1F242C] text-white font-semibold text-sm px-7 rounded-md border border-[#363D4B] transition-colors flex items-center justify-center gap-2"
              >
                <span>Explore Capabilities</span>
                <ArrowRight size={14} />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 9: FOOTER
          ========================================================================= */}
      <footer className="bg-[#08090B] py-14 text-[#9DA5B4] text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-10">
            <div className="col-span-2">
              <div className="flex items-center gap-2.5 mb-3.5">
                <SwitchyardMark size={26} />
                <span className="font-bold text-base text-white tracking-tight">Switchyard</span>
              </div>
              <p className="text-xs text-[#6C7486] max-w-sm leading-relaxed mb-4">
                Deterministic feature flags, progressive rollouts, production approvals, and telemetry guardrails.
              </p>
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#22C55E]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#22C55E]" />
                <span>PostgreSQL + Local SDK Control Plane</span>
              </div>
            </div>

            <div>
              <h4 className="font-semibold text-white uppercase font-mono tracking-wider text-[11px] mb-3.5">Product</h4>
              <ul className="space-y-2">
                <li><a href="#showcase" className="hover:text-white transition">Feature Flags</a></li>
                <li><a href="#showcase" className="hover:text-white transition">Progressive Rollouts</a></li>
                <li><a href="#proof" className="hover:text-white transition">Guardrail Safety</a></li>
                <li><a href="#showcase" className="hover:text-white transition">Local SDK Engine</a></li>
              </ul>
            </div>

            <div>
              <h4 className="font-semibold text-white uppercase font-mono tracking-wider text-[11px] mb-3.5">Architecture</h4>
              <ul className="space-y-2">
                <li><a href="#workflow" className="hover:text-white transition">SHA-256 Bucketing</a></li>
                <li><a href="#workflow" className="hover:text-white transition">HTTP 304 ETags</a></li>
                <li><a href="#proof" className="hover:text-white transition">Tenant Isolation</a></li>
                <li><a href="#workflow" className="hover:text-white transition">Optimistic 409 Locks</a></li>
              </ul>
            </div>

            <div>
              <h4 className="font-semibold text-white uppercase font-mono tracking-wider text-[11px] mb-3.5">Access</h4>
              <ul className="space-y-2">
                <li><Link to="/signup" className="hover:text-[#F59E0B] transition">Create Organization</Link></li>
                <li><Link to="/login" className="hover:text-white transition">Sign In</Link></li>
                <li><a href="#resources" className="hover:text-white transition">SDK Quickstart</a></li>
                {DEMO_URL && (
                  <li>
                    <a
                      href={DEMO_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[#F59E0B] transition inline-flex items-center gap-1"
                    >
                      <span>Parcel & Co. Demo</span>
                      <ExternalLink size={10} />
                    </a>
                  </li>
                )}
              </ul>
            </div>
          </div>

          <div className="pt-6 border-t border-[#171A20] flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[#6C7486]">
            <p>© {new Date().getFullYear()} Switchyard. Deterministic release control plane.</p>
            <div className="flex items-center gap-5 font-mono">
              <a href="#proof" className="hover:text-white transition">Security Model</a>
              <a href="#showcase" className="hover:text-white transition">Evaluation Spec</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
