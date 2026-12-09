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
} from 'lucide-react';
import { DEMO_URL } from '../lib/env.js';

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

  // Deterministic 10,000-bucket simulation calculation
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

  // Proof Section Data (Inspired by Savage X Fenty customer proof layout)
  const proofItems = [
    {
      id: 'rollouts',
      label: 'DETERMINISTIC ROLLOUTS',
      title: 'Deterministic hash bucketing guarantees zero user flicker across releases.',
      quote:
        'Switchyard partitions traffic into 10,000 discrete integer buckets using SHA-256. A user in the 5% tier is guaranteed to stay enabled when rolling out to 25%, with zero cross-environment drift or database round-trips.',
      author: 'Senior Systems Architect',
      metricNumber: '10,000',
      metricLabel: 'Discrete SHA-256 buckets with 0% cohort churn',
      secondaryStat: '~0.4–7 μs',
      secondaryLabel: 'Measured in-memory evaluation (Node v22)',
      tag: 'MATHEMATICAL STABILITY',
    },
    {
      id: 'killswitch',
      label: 'CIRCUIT BREAKER',
      title: 'Kill switch halts incidents without redeploying your service.',
      quote:
        'When a regression is detected in production, flipping the flag immediately sets enabled=false for incoming evaluations. Connected SDKs pick up the updated snapshot within the bounded cache + poll interval.',
      author: 'Principal Reliability Engineer',
      metricNumber: '2s + Poll',
      metricLabel: 'Bounded multi-instance snapshot propagation',
      secondaryStat: '100%',
      secondaryLabel: 'Reliable fallback to designated off-variant',
      tag: 'FAIL-SAFE RECOVERY',
    },
    {
      id: 'isolation',
      label: 'TENANT ISOLATION',
      title: 'Cryptographic organization boundaries and environment-scoped keys.',
      quote:
        'Multi-tenant projects enforce strict schema and token isolation. Server keys generated for staging cannot query or evaluate production flags, preventing costly misconfigurations from ever affecting live customers.',
      author: 'Security & Infrastructure Lead',
      metricNumber: '100%',
      metricLabel: 'Project & environment cryptographic isolation',
      secondaryStat: 'SHA-256',
      secondaryLabel: 'One-way API key hashing at rest in PostgreSQL',
      tag: 'ZERO-TRUST BOUNDARY',
    },
    {
      id: 'audit',
      label: 'AUDIT REVISIONS',
      title: 'Every flag mutation logged with full JSON diff and actor attribution.',
      quote:
        'Switchyard records optimistic concurrency versions on every rule change. If two engineers edit the same flag simultaneously, the second edit receives a 409 Conflict with the exact revision history.',
      author: 'Staff Platform Engineer',
      metricNumber: '100%',
      metricLabel: 'Audited configuration history with rollback diffs',
      secondaryStat: '409 HTTP',
      secondaryLabel: 'Optimistic locking prevents silent overwrites',
      tag: 'AUDIT & COMPLIANCE',
    },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-[#121316] text-[#ECEEF2] font-sans selection:bg-[#C5FF45] selection:text-black">
      {/* =========================================================================
          SECTION 1: NAVIGATION
          ========================================================================= */}
      <header className="sticky top-0 z-50 bg-[#121316]/95 backdrop-blur-md border-b border-[#23272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-[72px] flex items-center justify-between gap-4">
          {/* Logo & Brand Identity */}
          <Link to="/" className="flex items-center gap-3 group">
            <div className="w-9 h-9 rounded-xl bg-[#C5FF45] text-black flex items-center justify-center font-black text-lg shadow-sm group-hover:scale-105 transition-transform">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
            </div>
            <div className="flex flex-col">
              <span className="font-extrabold text-xl tracking-tight text-white leading-none">Switchyard</span>
              <span className="text-[10px] uppercase font-mono tracking-wider text-[#A3A9B5] mt-0.5">Control Runtime</span>
            </div>
          </Link>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-8 text-xs font-semibold uppercase tracking-wider text-[#A3A9B5]">
            <a href="#showcase" className="hover:text-white transition">Product</a>
            <a href="#proof" className="hover:text-white transition">Proof</a>
            <a href="#workflow" className="hover:text-white transition">Workflow</a>
            <a href="#resources" className="hover:text-white transition">Resources</a>
            {DEMO_URL && (
              <a
                href={DEMO_URL}
                target="_blank"
                rel="noreferrer"
                className="hover:text-[#C5FF45] transition flex items-center gap-1.5 text-white/90"
              >
                <span>Demo Store</span>
                <ExternalLink size={12} className="text-[#C5FF45]" />
              </a>
            )}
          </nav>

          {/* Navigation CTAs */}
          <div className="flex items-center gap-4">
            <Link
              to="/login"
              className="text-xs font-semibold text-[#ECEEF2] hover:text-white px-3.5 py-2 rounded-full hover:bg-[#1C1F26] transition"
            >
              Sign In
            </Link>
            <Link to="/signup">
              <button className="bg-[#C5FF45] hover:bg-[#b8f536] text-black font-extrabold text-xs sm:text-sm px-5 py-2.5 rounded-full transition-all shadow-sm hover:shadow-lg hover:shadow-[#C5FF45]/25 flex items-center gap-2">
                <span>Get Started</span>
                <ArrowRight size={14} strokeWidth={2.5} />
              </button>
            </Link>
          </div>
        </div>
      </header>

      {/* =========================================================================
          SECTION 2: HERO SECTION (LaunchDarkly Caliber Editorial Composition)
          ========================================================================= */}
      <section className="relative pt-16 pb-24 overflow-hidden border-b border-[#23272E]">
        {/* Subtle grid background texture */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#1E212815_1px,transparent_1px),linear-gradient(to_bottom,#1E212815_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          {/* Hero Header */}
          <div className="text-center max-w-4xl mx-auto">
            {/* Pill Topic Filters (LaunchDarkly Screenshot 4 pattern) */}
            <div className="inline-flex flex-wrap items-center justify-center gap-2 mb-8 bg-[#181A20] p-1.5 rounded-full border border-[#2B303B]">
              {(
                [
                  { id: 'flags', label: 'Feature Flags' },
                  { id: 'rollouts', label: 'Progressive Rollouts' },
                  { id: 'killswitch', label: 'Kill Switch' },
                  { id: 'local', label: 'Local SDK Evaluation' },
                  { id: 'isolation', label: 'Environment Isolation' },
                  { id: 'audit', label: 'Audit Trail' },
                ] as const
              ).map((topic) => (
                <button
                  key={topic.id}
                  onClick={() => setHeroTopic(topic.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-semibold transition-all ${
                    heroTopic === topic.id
                      ? 'bg-[#C5FF45] text-black shadow-sm'
                      : 'text-[#A3A9B5] hover:text-white hover:bg-[#23272F]'
                  }`}
                >
                  {topic.label}
                </button>
              ))}
            </div>

            {/* Oversized Editorial Headline */}
            <h1 className="text-5xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-white leading-[1.08] mb-6">
              Control every release.
              <br />
              <span className="text-[#C5FF45]">Own every change.</span>
            </h1>

            {/* Subtitle */}
            <p className="text-lg sm:text-xl text-[#A3A9B5] max-w-2xl mx-auto mb-9 font-normal leading-relaxed">
              Feature management and remote configuration for modern software teams.
              Roll out gradually, target precisely, and change application behaviour without redeploying.
            </p>

            {/* Quickstart Form / CTA */}
            <div className="max-w-lg mx-auto flex flex-col sm:flex-row items-stretch sm:items-center gap-3 mb-14">
              <div className="relative flex-1 min-w-0">
                <input
                  type="text"
                  readOnly
                  value="npm i @switchyard/sdk-node"
                  className="w-full h-12 bg-[#181A20] border border-[#2B303B] rounded-full pl-5 pr-12 text-xs font-mono text-[#ECEEF2] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard('npm i @switchyard/sdk-node', 'install')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2 text-[#A3A9B5] hover:text-[#C5FF45] transition"
                  title="Copy install command"
                  aria-label="Copy install command"
                >
                  {copiedInstall ? <Check size={15} className="text-[#C5FF45]" /> : <Copy size={15} />}
                </button>
              </div>
              <Link to="/signup" className="w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  className="w-full h-12 bg-[#C5FF45] hover:bg-[#b8f536] text-black font-extrabold text-sm px-6 rounded-full transition-all shadow-md hover:shadow-lg hover:shadow-[#C5FF45]/25 flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <span>Get Started</span>
                  <ArrowRight size={15} strokeWidth={2.5} />
                </button>
              </Link>
            </div>
          </div>

          {/* Hero Realistic Control Center UI Composition (Inspired by Screenshot 4 dashboard) */}
          <div className="mt-4 rounded-3xl bg-[#16181D] border border-[#2B303B] shadow-2xl p-6 sm:p-8 overflow-hidden relative">
            {/* Top Bar of Control Center */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#23272E]">
              <div className="flex items-center gap-3">
                <div className="w-3 h-3 rounded-full bg-[#F2555A]" />
                <div className="w-3 h-3 rounded-full bg-[#F5A524]" />
                <div className="w-3 h-3 rounded-full bg-[#3DD68C]" />
                <span className="text-xs font-mono text-[#A3A9B5] ml-2">switchyard-console // production-cluster-01</span>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono">
                <span className="px-3 py-1 rounded-full bg-[#1F242D] text-[#38BDF8] border border-[#2B303B] flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#38BDF8] animate-pulse" />
                  SDK Engine Active
                </span>
                <span className="px-3 py-1 rounded-full bg-[#1F242D] text-[#C5FF45] border border-[#2B303B]">
                  ETag 304 Polling
                </span>
              </div>
            </div>

            {/* Interactive Grid of Hero Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-6">
              {/* Flag Configurator Card (Left Col - 7 cols) */}
              <div className="lg:col-span-7 bg-[#1A1D24] rounded-2xl p-5 border border-[#262B35]">
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-lg bg-[#252A35] flex items-center justify-center text-[#C5FF45]">
                      <Sliders size={18} />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white font-mono">express-checkout-v2</h3>
                      <p className="text-xs text-[#A3A9B5]">Remote Feature Flag • Production Environment</p>
                    </div>
                  </div>
                  {/* Interactive Kill Switch Toggle */}
                  <button
                    type="button"
                    aria-label="Toggle demo feature flag"
                    onClick={() => setHeroToggle(!heroToggle)}
                    className={`relative inline-flex h-7 w-14 shrink-0 items-center rounded-full transition-colors ${
                      heroToggle ? 'bg-[#C5FF45]' : 'bg-[#323843]'
                    }`}
                  >
                    <span
                      className={`inline-block h-5 w-5 transform rounded-full bg-black transition-transform ${
                        heroToggle ? 'translate-x-8' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {/* Percentage Rollout Slider */}
                <div className="space-y-3 mb-6 bg-[#13151A] p-4 rounded-xl border border-[#23272E]">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-[#ECEEF2]">Targeting Rollout Percentage</span>
                    <span className="text-[#C5FF45] font-mono font-bold text-sm">{heroRollout}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={heroRollout}
                    onChange={(e) => setHeroRollout(Number(e.target.value))}
                    className="w-full accent-[#C5FF45] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] font-mono text-[#A3A9B5]">
                    <span>0% (Kill switch)</span>
                    <span>25% Canary</span>
                    <span>50% Ring</span>
                    <span>100% GA</span>
                  </div>
                </div>

                {/* Test User Evaluation Input */}
                <div className="bg-[#13151A] p-4 rounded-xl border border-[#23272E]">
                  <div className="text-xs font-semibold text-[#ECEEF2] mb-2 flex items-center justify-between">
                    <span>Evaluate User Identifier</span>
                    <span className="text-[10px] font-mono text-[#A3A9B5]">SHA-256 Hash Ring</span>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                    <input
                      type="text"
                      value={heroUserKey}
                      onChange={(e) => setHeroUserKey(e.target.value)}
                      className="flex-1 min-w-0 bg-[#1A1D24] border border-[#2B303B] rounded-lg px-3 py-2 text-xs font-mono text-[#ECEEF2] focus:outline-none focus:border-[#C5FF45]"
                      placeholder="user_key..."
                    />
                    <div className="px-3 py-2 rounded-lg bg-[#252A35] text-xs font-mono text-[#A3A9B5] shrink-0 text-center">
                      Bucket: <span className="text-white font-bold">{heroBucket}</span> / 10000
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Evaluation Telemetry (Right Col - 5 cols) */}
              <div className="lg:col-span-5 flex flex-col gap-4">
                {/* Real-time Status Card */}
                <div
                  className={`p-5 rounded-2xl border transition-all ${
                    heroIsInCohort
                      ? 'bg-[#182618] border-[#3DD68C]/40 text-[#ECEEF2]'
                      : 'bg-[#241A1C] border-[#F2555A]/30 text-[#ECEEF2]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs uppercase tracking-wider font-mono text-[#A3A9B5]">
                      Local In-Memory Decision
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-extrabold uppercase font-mono ${
                        heroIsInCohort ? 'bg-[#3DD68C] text-black' : 'bg-[#F2555A] text-white'
                      }`}
                    >
                      {heroIsInCohort ? 'ENABLED' : 'DISABLED'}
                    </span>
                  </div>
                  <p className="text-sm font-semibold mb-2">
                    {heroIsInCohort
                      ? `User "${heroUserKey}" is inside the ${heroRollout}% progressive rollout.`
                      : !heroToggle
                      ? 'Feature is killed globally. Safe offVariant served.'
                      : `User "${heroUserKey}" bucket (${heroBucket}) exceeds current ${heroRollout}% threshold.`}
                  </p>
                  <div className="flex items-center gap-4 text-xs font-mono text-[#A3A9B5] pt-2 border-t border-white/10">
                    <div>
                      Mode: <span className="text-[#C5FF45] font-bold">In-Memory Sync</span>
                    </div>
                    <div>
                      Network IO: <span className="text-white font-bold">0 calls</span>
                    </div>
                  </div>
                </div>

                {/* Telemetry Metric Widgets */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-[#1A1D24] p-4 rounded-xl border border-[#262B35]">
                    <span className="text-[11px] text-[#A3A9B5] block mb-1">Local Evaluation</span>
                    <span className="text-2xl font-black text-white font-mono">~0.4–7 μs</span>
                    <span className="text-[10px] text-[#3DD68C] block mt-1">In-Memory Cache</span>
                  </div>
                  <div className="bg-[#1A1D24] p-4 rounded-xl border border-[#262B35]">
                    <span className="text-[11px] text-[#A3A9B5] block mb-1">Bucket Precision</span>
                    <span className="text-2xl font-black text-[#C5FF45] font-mono">10,000</span>
                    <span className="text-[10px] text-[#A3A9B5] block mt-1">Discrete Hash Ring</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 3: CREATIVE EDITORIAL CARDS (LaunchDarkly Screenshot 1 & 4)
          ========================================================================= */}
      <section className="py-20 lg:py-24 bg-[#121316] relative border-b border-[#23272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Section Heading */}
          <div className="mb-14">
            <span className="text-xs uppercase font-mono tracking-widest text-[#C5FF45] block mb-3">
              Engineering Architecture
            </span>
            <h2 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight leading-tight">
              Built for production systems
              <br />
              and autonomous agents.
            </h2>
          </div>

          {/* Asymmetric 3-Card Creative Composition */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 mb-8">
            {/* Card 1: Orange sunset organic shape + Tutorial button */}
            <div className="rounded-[28px] bg-[#17191E] border border-[#262B35] p-8 sm:p-10 flex flex-col justify-between overflow-hidden relative group hover:border-[#FF6B35]/50 transition-all min-h-[380px]">
              <div className="relative z-10">
                <h3 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mb-3">
                  Dive into best practices.
                </h3>
                <p className="text-sm sm:text-base text-[#A3A9B5] max-w-sm leading-relaxed">
                  See end-to-end examples of progressive delivery, ring deployments, and resilient multi-environment feature branching.
                </p>
              </div>

              {/* Organic sunset/cloud illustration in card base */}
              <div className="absolute bottom-0 left-0 right-0 h-44 pointer-events-none opacity-90 group-hover:opacity-100 transition-opacity">
                <svg viewBox="0 0 500 180" preserveAspectRatio="none" fill="none" className="w-full h-full">
                  <defs>
                    <linearGradient id="sunsetGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                      <stop offset="0%" stopColor="#FF6B35" />
                      <stop offset="50%" stopColor="#FF8A00" />
                      <stop offset="100%" stopColor="#FFB800" />
                    </linearGradient>
                  </defs>
                  <path
                    d="M-20 180 C 60 110, 140 70, 220 100 C 300 130, 360 80, 420 110 C 470 135, 500 160, 520 180 Z"
                    fill="url(#sunsetGrad)"
                  />
                  <circle cx="160" cy="90" r="45" fill="#FF8A00" opacity="0.6" />
                </svg>
              </div>

              {/* Integrated Action Button */}
              <div className="relative z-10 pt-16">
                <Link to="/signup">
                  <button className="bg-[#17191E] hover:bg-black text-white text-xs font-bold px-5 py-3 rounded-full border border-white/20 hover:border-white/40 transition-all flex items-center gap-2 shadow-lg backdrop-blur-md">
                    <span>Explore best practices</span>
                    <ArrowRight size={13} />
                  </button>
                </Link>
              </div>
            </div>

            {/* Card 2: Electric Lime geometric wedge + SDK Integration button */}
            <div className="rounded-[28px] bg-[#17191E] border border-[#262B35] p-8 sm:p-10 flex flex-col justify-between overflow-hidden relative group hover:border-[#C5FF45]/50 transition-all min-h-[380px]">
              <div className="relative z-10">
                <h3 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mb-3">
                  Go agent-native.
                </h3>
                <p className="text-sm sm:text-base text-[#A3A9B5] max-w-sm leading-relaxed">
                  Deploy remote config and dynamic guardrails for autonomous agents with instant parameter updates and rate-limit switches.
                </p>
              </div>

              {/* Lime geometric diagonal artwork */}
              <div className="absolute bottom-0 right-0 w-80 h-44 pointer-events-none opacity-90 group-hover:opacity-100 transition-opacity">
                <svg viewBox="0 0 350 180" fill="none" className="w-full h-full">
                  <path d="M0 180 L 350 40 L 350 180 Z" fill="#C5FF45" />
                  <line x1="120" y1="180" x2="350" y2="90" stroke="#000000" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.3" />
                  <line x1="200" y1="180" x2="350" y2="130" stroke="#000000" strokeWidth="1.5" strokeDasharray="4 4" opacity="0.3" />
                </svg>
              </div>

              {/* Integrated Action Button */}
              <div className="relative z-10 pt-16">
                <Link to="/signup">
                  <button className="bg-[#C5FF45] hover:bg-[#b8f536] text-black text-xs font-extrabold px-5 py-3 rounded-full transition-all flex items-center gap-2 shadow-lg">
                    <span>View agent controls</span>
                    <ArrowRight size={13} strokeWidth={2.5} />
                  </button>
                </Link>
              </div>
            </div>
          </div>

          {/* Card 3: Full-Width "Copy, paste, go." Banner with Pink Gradient Lozenge */}
          <div className="rounded-[28px] bg-[#17191E] border border-[#262B35] p-8 sm:p-10 relative overflow-hidden group hover:border-[#FF3B81]/40 transition-all">
            {/* Header info */}
            <div className="relative z-10 mb-6">
              <h3 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mb-2">
                Copy, paste, go.
              </h3>
              <p className="text-sm sm:text-base text-[#A3A9B5] max-w-xl">
                Drop this onboarding prompt into your favorite coding assistant or terminal to configure Switchyard in seconds.
              </p>
            </div>

            {/* Vibrant pink organic wave lozenge graphic */}
            <div className="absolute bottom-0 left-0 right-0 h-32 pointer-events-none opacity-70">
              <svg viewBox="0 0 1000 120" preserveAspectRatio="none" fill="none" className="w-full h-full">
                <defs>
                  <linearGradient id="pinkGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FF3B81" />
                    <stop offset="100%" stopColor="#FA5252" />
                  </linearGradient>
                </defs>
                <path
                  d="M0 120 C 200 40, 500 10, 800 60 C 920 80, 980 100, 1000 120 Z"
                  fill="url(#pinkGrad)"
                />
              </svg>
            </div>

            {/* Prompt Command Box */}
            <div className="relative z-10 bg-[#0E1013]/90 backdrop-blur-md rounded-2xl p-4 sm:p-5 border border-white/10 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3 flex-1 min-w-0 overflow-x-auto text-xs font-mono text-[#ECEEF2]">
                <Terminal size={16} className="text-[#FF3B81] shrink-0" />
                <span className="text-[#C5FF45] font-bold">Onboard me to Switchyard:</span>
                <span className="text-[#A3A9B5] truncate">
                  npx @switchyard/cli init --project="ecommerce-app" --env="production"
                </span>
              </div>
              <button
                onClick={() =>
                  copyToClipboard(
                    'Onboard me to Switchyard: npx @switchyard/cli init --project="ecommerce-app" --env="production"',
                    'prompt'
                  )
                }
                className="shrink-0 bg-white hover:bg-[#F4F2EC] text-black font-extrabold text-xs px-5 py-2.5 rounded-full transition-all flex items-center gap-2 shadow-sm"
              >
                {copiedPrompt ? <Check size={14} className="text-green-600" /> : <Copy size={14} />}
                <span>{copiedPrompt ? 'Copied' : 'Copy to clipboard'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 4: INTERACTIVE NUMBERED FEATURE SHOWCASE (01 - 05)
          (Exact Recreation of LaunchDarkly Screenshot 3 & 4 Pattern)
          ========================================================================= */}
      <section id="showcase" className="py-20 lg:py-24 bg-[#F4F2EC] text-[#14171C] border-b border-[#D8D5CC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
            {/* Left Column: Editorial Headline + 01-05 Selectors */}
            <div className="lg:col-span-5 lg:sticky lg:top-24">
              <span className="text-xs uppercase font-mono tracking-widest text-[#555A65] block mb-3 font-bold">
                Platform Capabilities
              </span>
              <h2 className="text-4xl sm:text-5xl font-black text-[#14171C] tracking-tight leading-[1.08] mb-8">
                Control every change
                <br />
                in production.
              </h2>

              {/* Numbered Circular Selectors 01 to 05 */}
              <div className="flex items-center gap-3 mb-8">
                {([1, 2, 3, 4, 5] as const).map((num) => (
                  <button
                    key={num}
                    onClick={() => setActiveNumber(num)}
                    className={`w-11 h-11 rounded-full text-xs font-mono font-bold transition-all flex items-center justify-center ${
                      activeNumber === num
                        ? 'bg-[#14171C] text-[#C5FF45] ring-4 ring-[#14171C]/10 scale-105 shadow-md'
                        : 'bg-white text-[#555A65] border border-[#CBD0DA] hover:border-[#14171C] hover:text-[#14171C]'
                    }`}
                  >
                    0{num}
                  </button>
                ))}
              </div>

              {/* Active Item Title & Description */}
              <div className="bg-white rounded-2xl p-6 border border-[#E2E5EB] shadow-sm mb-6">
                <span className="inline-block px-3 py-1 rounded-full text-[10px] font-mono font-extrabold uppercase mb-3 bg-[#14171C] text-[#C5FF45]">
                  Capability 0{activeNumber}
                </span>
                <h3 className="text-2xl font-black text-[#14171C] mb-3">
                  {activeNumber === 1 && '01 — Feature Flags'}
                  {activeNumber === 2 && '02 — Progressive Rollouts'}
                  {activeNumber === 3 && '03 — Environment Isolation'}
                  {activeNumber === 4 && '04 — Local SDK Evaluation'}
                  {activeNumber === 5 && '05 — Safe Configuration Changes'}
                </h3>
                <p className="text-sm text-[#4A5160] leading-relaxed mb-4">
                  {activeNumber === 1 &&
                    'Decouple deployment from release. Toggle Boolean switches or dynamic JSON configurations instantly without pushing code.'}
                  {activeNumber === 2 &&
                    'Target 10,000 discrete SHA-256 hash buckets. Progressively ramp releases from 5% canary to 100% GA with zero user flickering.'}
                  {activeNumber === 3 &&
                    'Strict isolation across Development, Staging, and Production. Environment-scoped keys guarantee safe staging tests.'}
                  {activeNumber === 4 &&
                    'SDKs cache flag and segment snapshots in memory and poll with HTTP 304 ETags, evaluating rules synchronously in microseconds without network hops.'}
                  {activeNumber === 5 &&
                    'Optimistic concurrency locking prevents overwrite collisions, backed by emergency one-click kill switches and full audit logs.'}
                </p>
                <Link to="/signup" className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#14171C] hover:underline">
                  <span>Learn more about 0{activeNumber}</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            </div>

            {/* Right Column: Dynamic Visual Demonstration Cards for Active Number */}
            <div className="lg:col-span-7">
              {/* Dynamic Demonstrator Container */}
              <div className="bg-[#171A21] text-white rounded-3xl p-6 sm:p-8 border border-[#2B303B] shadow-xl">
                {/* 01: Feature Flags Demo */}
                {activeNumber === 1 && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between pb-4 border-b border-[#2A2E39]">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-[#C5FF45] text-black flex items-center justify-center font-bold">
                          <Sliders size={16} />
                        </div>
                        <div>
                          <span className="text-xs font-mono text-[#A3A9B5]">FLAG EVALUATION</span>
                          <h4 className="text-lg font-bold text-white font-mono">checkout-ai-recommendations</h4>
                        </div>
                      </div>
                      <button
                        onClick={() => setShowcaseToggle(!showcaseToggle)}
                        className={`px-4 py-1.5 rounded-full text-xs font-mono font-bold transition-all ${
                          showcaseToggle ? 'bg-[#3DD68C] text-black' : 'bg-[#F2555A] text-white'
                        }`}
                      >
                        {showcaseToggle ? 'STATUS: ON' : 'STATUS: OFF'}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="bg-[#12141A] p-4 rounded-xl border border-[#262B35]">
                        <span className="text-xs font-mono text-[#A3A9B5] block mb-2">Remote Value Payload</span>
                        <pre className="text-xs font-mono text-[#C5FF45]">
                          {showcaseToggle
                            ? JSON.stringify(
                                {
                                  enabled: true,
                                  model: 'gemini-1.5-flash',
                                  maxTokens: 512,
                                  temperature: 0.2,
                                },
                                null,
                                2
                              )
                            : JSON.stringify(
                                {
                                  enabled: false,
                                  fallbackMode: 'static-curated-list',
                                },
                                null,
                                2
                              )}
                        </pre>
                      </div>

                      <div className="bg-[#12141A] p-4 rounded-xl border border-[#262B35] flex flex-col justify-between">
                        <div>
                          <span className="text-xs font-mono text-[#A3A9B5] block mb-1">Targeting Rules</span>
                          <span className="text-xs font-bold text-white">Rule 1: Enterprise Tier</span>
                          <p className="text-[11px] text-[#A3A9B5] mt-1">user.plan IN ['enterprise', 'scale']</p>
                        </div>
                        <div className="pt-4 border-t border-[#262B35] flex items-center justify-between text-xs font-mono">
                          <span className="text-[#3DD68C]">Rule matched</span>
                          <span className="text-white">Cohort #829</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 02: Progressive Rollouts Demo */}
                {activeNumber === 2 && (
                  <div className="space-y-6">
                    <div className="flex items-center justify-between pb-4 border-b border-[#2A2E39]">
                      <div>
                        <span className="text-xs font-mono text-[#A3A9B5]">PROGRESSIVE RELEASE CANARY</span>
                        <h4 className="text-lg font-bold text-white font-mono">deterministic-hash-ring</h4>
                      </div>
                      <span className="text-sm font-mono font-bold text-[#C5FF45]">{showcaseRollout}% Traffic</span>
                    </div>

                    <div className="bg-[#12141A] p-5 rounded-xl border border-[#262B35] space-y-4">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#ECEEF2]">Adjust Rollout Dial</span>
                        <span className="text-[#C5FF45] font-mono font-bold">{showcaseRollout * 100} / 10,000 Buckets</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        value={showcaseRollout}
                        onChange={(e) => setShowcaseRollout(Number(e.target.value))}
                        className="w-full accent-[#C5FF45] cursor-pointer"
                      />

                      {/* Visual 10,000 Bucket Bar */}
                      <div className="w-full bg-[#1C2029] h-6 rounded-lg overflow-hidden flex border border-[#2B303B]">
                        <div
                          style={{ width: `${showcaseRollout}%` }}
                          className="bg-gradient-to-r from-[#C5FF45] to-[#3DD68C] h-full transition-all duration-300 flex items-center justify-end pr-2 text-[10px] font-mono font-black text-black"
                        >
                          {showcaseRollout > 15 ? `${showcaseRollout}%` : ''}
                        </div>
                        <div className="flex-1 bg-transparent flex items-center pl-2 text-[10px] font-mono text-[#A3A9B5]">
                          {100 - showcaseRollout}% Control
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-center">
                      <div className="bg-[#12141A] p-3 rounded-lg border border-[#262B35]">
                        <span className="text-[10px] text-[#A3A9B5] block">Cohort Sticky</span>
                        <span className="text-sm font-bold text-white font-mono">100%</span>
                      </div>
                      <div className="bg-[#12141A] p-3 rounded-lg border border-[#262B35]">
                        <span className="text-[10px] text-[#A3A9B5] block">Flicker Rate</span>
                        <span className="text-sm font-bold text-[#3DD68C] font-mono">0.00%</span>
                      </div>
                      <div className="bg-[#12141A] p-3 rounded-lg border border-[#262B35]">
                        <span className="text-[10px] text-[#A3A9B5] block">Hash Algorithm</span>
                        <span className="text-sm font-bold text-[#C5FF45] font-mono">SHA-256</span>
                      </div>
                    </div>
                  </div>
                )}

                {/* 03: Environment Isolation Demo */}
                {activeNumber === 3 && (
                  <div className="space-y-6">
                    <div className="pb-4 border-b border-[#2A2E39]">
                      <span className="text-xs font-mono text-[#A3A9B5]">ENVIRONMENT PIPELINE</span>
                      <h4 className="text-lg font-bold text-white font-mono">Cryptographic Boundary Separation</h4>
                    </div>

                    <div className="space-y-3">
                      {[
                        { env: 'Development', key: 'sw_dev_98a72...', status: 'Active', color: 'text-[#38BDF8]' },
                        { env: 'Staging', key: 'sw_stg_41b9c...', status: 'Active', color: 'text-[#F5A524]' },
                        { env: 'Production', key: 'sw_prd_7f22e...', status: 'Protected', color: 'text-[#C5FF45]' },
                      ].map((item, idx) => (
                        <div
                          key={idx}
                          className="bg-[#12141A] p-4 rounded-xl border border-[#262B35] flex items-center justify-between"
                        >
                          <div className="flex items-center gap-3">
                            <Lock size={15} className={item.color} />
                            <div>
                              <span className="text-xs font-bold text-white">{item.env}</span>
                              <span className="text-[11px] font-mono text-[#A3A9B5] block">{item.key}</span>
                            </div>
                          </div>
                          <span className={`text-xs font-mono font-bold ${item.color}`}>{item.status}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 04: Local SDK Evaluation Demo */}
                {activeNumber === 4 && (
                  <div className="space-y-6">
                    <div className="pb-4 border-b border-[#2A2E39] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-mono text-[#A3A9B5]">IN-MEMORY SDK ENGINE</span>
                        <h4 className="text-lg font-bold text-white font-mono">Zero-Network Synchronous Loop</h4>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-[#3DD68C]/20 text-[#3DD68C] text-xs font-mono font-bold">
                        ETag 304 Match
                      </span>
                    </div>

                    <div className="bg-[#12141A] p-5 rounded-xl border border-[#262B35]">
                      <div className="flex items-center justify-between mb-4 text-xs font-mono text-[#A3A9B5]">
                        <span>Client Application Process</span>
                        <span>Switchyard Control Plane</span>
                      </div>
                      {/* Flow Diagram */}
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3.5 bg-[#1C2029] rounded-lg border border-[#2B303B] text-xs font-mono">
                        <div className="text-center">
                          <span className="text-[#C5FF45] font-bold block">client.isEnabled()</span>
                          <span className="text-[10px] text-[#A3A9B5]">~0.4–7 μs in memory</span>
                        </div>
                        <ArrowRight size={16} className="text-[#3DD68C] rotate-90 sm:rotate-0 shrink-0" />
                        <div className="text-center">
                          <span className="text-white font-bold block">Memory Cache</span>
                          <span className="text-[10px] text-[#3DD68C]">Zero Network Hop</span>
                        </div>
                        <ArrowRight size={16} className="text-[#A3A9B5] rotate-90 sm:rotate-0 shrink-0" />
                        <div className="text-center">
                          <span className="text-[#A3A9B5] block">Polling (5–30s)</span>
                          <span className="text-[10px] text-[#A3A9B5]">HTTP 304 Not Modified</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 05: Safe Configuration Changes Demo */}
                {activeNumber === 5 && (
                  <div className="space-y-6">
                    <div className="pb-4 border-b border-[#2A2E39] flex items-center justify-between">
                      <div>
                        <span className="text-xs font-mono text-[#A3A9B5]">OPTIMISTIC CONCURRENCY</span>
                        <h4 className="text-lg font-bold text-white font-mono">Version Conflict & Kill Switch</h4>
                      </div>
                      <span className="px-3 py-1 rounded-full bg-[#C5FF45] text-black text-xs font-mono font-extrabold">
                        Revision v14
                      </span>
                    </div>

                    <div className="bg-[#12141A] p-5 rounded-xl border border-[#262B35] space-y-3 font-mono text-xs">
                      <div className="flex items-center justify-between text-[#A3A9B5] pb-2 border-b border-[#262B35]">
                        <span>Rollout mutated by: alex@switchyard.dev</span>
                        <span>2 minutes ago</span>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[#F2555A]">- "rolloutPercentage": 10</span>
                        <br />
                        <span className="text-[#3DD68C]">+ "rolloutPercentage": 25</span>
                      </div>
                      <div className="pt-3 border-t border-[#262B35] flex items-center justify-between text-[11px] text-[#A3A9B5]">
                        <span>Optimistic Lock: Version Match OK</span>
                        <span className="text-[#3DD68C]">Clean Commit</span>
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
          SECTION 5: PRODUCT PROOF (Adapted from Savage X Fenty Screenshot 1 Layout)
          ========================================================================= */}
      <section id="proof" className="py-20 lg:py-24 bg-[#121316] border-b border-[#23272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Vertical Pill Selector Buttons (Screenshot 1 Savage X Fenty style) */}
            <div className="lg:col-span-4 flex flex-col gap-3">
              {proofItems.map((item, idx) => (
                <button
                  key={item.id}
                  onClick={() => setActiveProofTab(idx)}
                  className={`text-left px-6 py-4 rounded-2xl font-extrabold text-xs tracking-wider uppercase transition-all flex items-center justify-between ${
                    activeProofTab === idx
                      ? 'bg-[#C5FF45] text-black shadow-lg shadow-[#C5FF45]/15 scale-[1.02]'
                      : 'bg-[#181A20] text-[#A3A9B5] hover:bg-[#20242D] hover:text-white border border-[#2B303B]'
                  }`}
                >
                  <span>{item.label}</span>
                  <ChevronRight size={15} strokeWidth={activeProofTab === idx ? 3 : 2} />
                </button>
              ))}
            </div>

            {/* Right Container: Proof Demonstration Card */}
            <div className="lg:col-span-8 bg-[#F4F2EC] text-[#14171C] rounded-[28px] p-8 sm:p-12 border border-[#E2E5EB] shadow-xl">
              {/* Proof Header */}
              <div className="pb-6 border-b border-[#D8D5CC] mb-8">
                <span className="text-[11px] font-mono font-black text-[#555A65] tracking-widest block mb-2">
                  {proofItems[activeProofTab].tag}
                </span>
                <h3 className="text-2xl sm:text-3xl font-black text-[#14171C] leading-tight">
                  {proofItems[activeProofTab].title}
                </h3>
              </div>

              {/* Quote & Metric Stat Grid */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 items-center">
                {/* Quote block (7 cols) */}
                <div className="md:col-span-7">
                  <div className="text-3xl text-[#555A65] mb-2 font-serif font-black">“</div>
                  <p className="text-sm sm:text-base text-[#2E333D] leading-relaxed mb-6 font-medium">
                    {proofItems[activeProofTab].quote}
                  </p>
                  <div>
                    <span className="text-xs font-bold text-[#14171C] block">
                      {proofItems[activeProofTab].author}
                    </span>
                    <span className="text-[11px] text-[#6E7482]">Core Platform Team</span>
                  </div>
                </div>

                {/* Big Stat Box (5 cols) */}
                <div className="md:col-span-5 bg-white p-6 rounded-2xl border border-[#CBD0DA] shadow-sm text-center">
                  <span className="text-4xl sm:text-5xl font-black text-[#14171C] font-mono tracking-tight block mb-2">
                    {proofItems[activeProofTab].metricNumber}
                  </span>
                  <span className="text-xs font-bold text-[#2E333D] block mb-4">
                    {proofItems[activeProofTab].metricLabel}
                  </span>
                  <div className="pt-4 border-t border-[#E2E5EB] flex items-center justify-between text-xs font-mono">
                    <span className="text-[#6E7482]">Target Spec</span>
                    <span className="text-[#14171C] font-bold">{proofItems[activeProofTab].secondaryStat}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 6: DEVELOPER WORKFLOW (4-Step Visual Flow)
          ========================================================================= */}
      <section id="workflow" className="py-20 lg:py-24 bg-[#121316] border-b border-[#23272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <span className="text-xs uppercase font-mono tracking-widest text-[#C5FF45] block mb-3 font-bold">
              Integration Lifecycle
            </span>
            <h2 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight leading-tight mb-4">
              From flag creation to local evaluation in four steps.
            </h2>
            <p className="text-base text-[#A3A9B5]">
              A complete runtime platform designed for deterministic rollouts and zero operational friction.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                step: '01',
                title: 'Create Flag',
                desc: 'Define boolean flags or remote JSON configurations with designated default values in the console.',
                icon: Sliders,
              },
              {
                step: '02',
                title: 'Target & Rollout',
                desc: 'Configure progressive rollout percentages, reusable segments, and tenant-scoped rules.',
                icon: GitBranch,
              },
              {
                step: '03',
                title: 'Embed Node SDK',
                desc: 'Initialize the local evaluation client using your environment-scoped server key.',
                icon: Terminal,
              },
              {
                step: '04',
                title: 'Evaluate In-Memory',
                desc: 'Synchronously evaluate flags in process memory with zero per-call network I/O.',
                icon: Cpu,
              },
            ].map((item, idx) => (
              <div
                key={idx}
                className="bg-[#17191E] rounded-2xl p-6 border border-[#262B35] relative group hover:border-[#C5FF45]/50 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-6">
                    <span className="text-xs font-mono font-black text-[#C5FF45] px-2.5 py-1 rounded bg-[#C5FF45]/10">
                      STEP {item.step}
                    </span>
                    <item.icon size={18} className="text-[#A3A9B5] group-hover:text-white transition" />
                  </div>
                  <h3 className="text-lg font-bold text-white mb-2">{item.title}</h3>
                  <p className="text-xs text-[#A3A9B5] leading-relaxed">{item.desc}</p>
                </div>
                <div className="pt-6 mt-6 border-t border-[#23272E] flex items-center gap-1.5 text-[11px] font-mono text-[#C5FF45]">
                  <span>Ready to run</span>
                  <Check size={12} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 7: ILLUSTRATED RESOURCES SECTION (LaunchDarkly Screenshot 1 Bottom)
          ========================================================================= */}
      <section id="resources" className="py-20 lg:py-24 bg-[#121316] border-b border-[#23272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-14">
            <span className="text-xs uppercase font-mono tracking-widest text-[#C5FF45] block mb-3 font-bold">
              Knowledge Hub
            </span>
            <h2 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
              Resources to get started.
            </h2>
          </div>

          {/* 4 Illustrated Cards in a Row (Screenshot 1 Bottom Pattern) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Resource Card 1: Orange cloud with Pencil */}
            <a
              href="#workflow"
              className="rounded-2xl bg-[#17191E] border border-[#262B35] p-6 flex flex-col justify-between overflow-hidden relative group hover:border-[#FF6B35]/50 transition-all min-h-[300px]"
            >
              {/* Graphic background */}
              <div className="h-32 rounded-xl bg-[#221B1A] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 120" preserveAspectRatio="none" className="w-full h-full">
                  <path d="M0 120 C 40 60, 100 40, 160 70 C 180 80, 190 100, 200 120 Z" fill="#FF6B35" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <FileText size={32} className="text-white drop-shadow-md" />
                </div>
              </div>
              <div>
                <h3 className="text-base font-bold text-white mb-1.5">Check out the guide.</h3>
                <span className="text-[11px] uppercase font-mono text-[#FF6B35] font-bold block mb-2">Guides</span>
                <p className="text-xs text-[#A3A9B5] leading-relaxed">
                  Read about Switchyard release patterns, ring deployments, and local evaluation architecture.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#23272E] flex justify-end">
                <ArrowRight size={14} className="text-[#A3A9B5] group-hover:text-white transition" />
              </div>
            </a>

            {/* Resource Card 2: Blue starburst with Docs */}
            <a
              href="#showcase"
              className="rounded-2xl bg-[#17191E] border border-[#262B35] p-6 flex flex-col justify-between overflow-hidden relative group hover:border-[#38BDF8]/50 transition-all min-h-[300px]"
            >
              <div className="h-32 rounded-xl bg-[#16212E] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 120" preserveAspectRatio="none" className="w-full h-full">
                  <polygon points="100,10 125,50 170,55 135,85 145,130 100,105 55,130 65,85 30,55 75,50" fill="#38BDF8" opacity="0.8" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Terminal size={32} className="text-white drop-shadow-md" />
                </div>
              </div>
              <div>
                <h3 className="text-base font-bold text-white mb-1.5">Explore our SDK docs.</h3>
                <span className="text-[11px] uppercase font-mono text-[#38BDF8] font-bold block mb-2">Documentation</span>
                <p className="text-xs text-[#A3A9B5] leading-relaxed">
                  Learn best practices for integrating the Node.js and React SDKs with ETag polling.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#23272E] flex justify-end">
                <ArrowRight size={14} className="text-[#A3A9B5] group-hover:text-white transition" />
              </div>
            </a>

            {/* Resource Card 3: Pink wave with Video Demo */}
            <a
              href={DEMO_URL || '/signup'}
              target={DEMO_URL ? '_blank' : undefined}
              rel={DEMO_URL ? 'noreferrer' : undefined}
              className="rounded-2xl bg-[#17191E] border border-[#262B35] p-6 flex flex-col justify-between overflow-hidden relative group hover:border-[#FF3B81]/50 transition-all min-h-[300px]"
            >
              <div className="h-32 rounded-xl bg-[#281822] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 120" preserveAspectRatio="none" className="w-full h-full">
                  <path d="M0 120 C 50 40, 150 20, 200 100 L 200 120 Z" fill="#FF3B81" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Play size={32} className="text-white drop-shadow-md" />
                </div>
              </div>
              <div>
                <h3 className="text-base font-bold text-white mb-1.5">Watch live demo.</h3>
                <span className="text-[11px] uppercase font-mono text-[#FF3B81] font-bold block mb-2">Interactive Store</span>
                <p className="text-xs text-[#A3A9B5] leading-relaxed">
                  Experience dynamic discount banners and instant checkout rollouts in the demo store.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#23272E] flex justify-end">
                <ArrowRight size={14} className="text-[#A3A9B5] group-hover:text-white transition" />
              </div>
            </a>

            {/* Resource Card 4: Lime radiant lines with Architecture Spec */}
            <a
              href="#proof"
              className="rounded-2xl bg-[#17191E] border border-[#262B35] p-6 flex flex-col justify-between overflow-hidden relative group hover:border-[#C5FF45]/50 transition-all min-h-[300px]"
            >
              <div className="h-32 rounded-xl bg-[#202917] relative overflow-hidden mb-5 flex items-center justify-center">
                <svg viewBox="0 0 200 120" preserveAspectRatio="none" className="w-full h-full">
                  <polygon points="0,120 200,0 200,120" fill="#C5FF45" />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Zap size={32} className="text-black drop-shadow-md" />
                </div>
              </div>
              <div>
                <h3 className="text-base font-bold text-white mb-1.5">Architecture deep-dive.</h3>
                <span className="text-[11px] uppercase font-mono text-[#C5FF45] font-bold block mb-2">Specification</span>
                <p className="text-xs text-[#A3A9B5] leading-relaxed">
                  Review the mathematical stability of SHA-256 bucketing and HTTP ETag snapshot delivery.
                </p>
              </div>
              <div className="pt-4 mt-4 border-t border-[#23272E] flex justify-end">
                <ArrowRight size={14} className="text-[#A3A9B5] group-hover:text-white transition" />
              </div>
            </a>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 8: DRAMATIC FINAL CALL TO ACTION (LaunchDarkly Screenshot 3 & 1 Bottom)
          ========================================================================= */}
      <section className="relative py-24 lg:py-28 bg-[#101115] overflow-hidden border-b border-[#23272E]">
        {/* Pink and Electric Lime Organic Wave Art */}
        <div className="absolute bottom-0 left-0 right-0 h-48 pointer-events-none opacity-80">
          <svg viewBox="0 0 1200 160" preserveAspectRatio="none" fill="none" className="w-full h-full">
            <path
              d="M0 160 C 300 40, 700 30, 1200 120 L 1200 160 Z"
              fill="#FF3B81"
              opacity="0.85"
            />
          </svg>
        </div>

        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10">
          <span className="text-xs uppercase font-mono font-black tracking-widest text-[#C5FF45] mb-4 inline-block">
            Production Ready
          </span>
          <h2 className="text-5xl sm:text-6xl lg:text-7xl font-black text-white tracking-tight leading-[1.08] mb-6">
            Ship code.
            <br />
            <span className="text-[#C5FF45]">Control the release.</span>
          </h2>
          <p className="text-base sm:text-lg text-[#A3A9B5] max-w-xl mx-auto mb-10 leading-relaxed font-normal">
            Take command of application behaviour across Development, Staging, and Production with Switchyard.
          </p>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link to="/signup" className="w-full sm:w-auto">
              <button className="w-full sm:w-auto h-12 bg-[#C5FF45] hover:bg-[#b8f536] text-black font-extrabold text-sm px-8 rounded-full transition-all shadow-xl hover:shadow-[#C5FF45]/30 flex items-center justify-center gap-2">
                <span>Start Free Trial</span>
                <ArrowRight size={15} strokeWidth={2.5} />
              </button>
            </Link>
            {DEMO_URL ? (
              <a
                href={DEMO_URL}
                target="_blank"
                rel="noreferrer"
                className="w-full sm:w-auto h-12 bg-[#1A1D24] hover:bg-[#232730] text-white font-bold text-sm px-8 rounded-full border border-white/10 transition-all flex items-center justify-center gap-2"
              >
                <span>Launch Demo Store</span>
                <ExternalLink size={14} />
              </a>
            ) : (
              <a
                href="#showcase"
                className="w-full sm:w-auto h-12 bg-[#1A1D24] hover:bg-[#232730] text-white font-bold text-sm px-8 rounded-full border border-white/10 transition-all flex items-center justify-center gap-2"
              >
                <span>Explore Capabilities</span>
                <ArrowRight size={14} />
              </a>
            )}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION 9: POLISHED EDITORIAL FOOTER
          ========================================================================= */}
      <footer className="bg-[#0B0C0E] py-16 text-[#A3A9B5] text-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-5 gap-8 mb-12">
            {/* Col 1: Brand Info */}
            <div className="col-span-2">
              <div className="flex items-center gap-2.5 mb-4">
                <div className="w-7 h-7 rounded-lg bg-[#C5FF45] text-black flex items-center justify-center font-bold text-sm">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                    <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                    <line x1="4" y1="22" x2="4" y2="15" />
                  </svg>
                </div>
                <span className="font-extrabold text-base text-white tracking-tight">Switchyard</span>
              </div>
              <p className="text-xs text-[#6F7684] max-w-sm leading-relaxed mb-4">
                Enterprise feature management and remote configuration runtime. Roll out gradually, target precisely, and protect production.
              </p>
              <div className="flex items-center gap-2 text-[11px] font-mono text-[#3DD68C]">
                <span className="w-2 h-2 rounded-full bg-[#3DD68C] animate-pulse" />
                All Systems Operational
              </div>
            </div>

            {/* Col 2: Product */}
            <div>
              <h4 className="font-bold text-white uppercase tracking-wider text-[11px] mb-4">Product</h4>
              <ul className="space-y-2.5">
                <li><a href="#showcase" className="hover:text-white transition">Feature Flags</a></li>
                <li><a href="#showcase" className="hover:text-white transition">Progressive Rollouts</a></li>
                <li><a href="#proof" className="hover:text-white transition">Kill Switch Safety</a></li>
                <li><a href="#showcase" className="hover:text-white transition">Local SDK Engine</a></li>
              </ul>
            </div>

            {/* Col 3: Architecture */}
            <div>
              <h4 className="font-bold text-white uppercase tracking-wider text-[11px] mb-4">Architecture</h4>
              <ul className="space-y-2.5">
                <li><a href="#workflow" className="hover:text-white transition">SHA-256 Hashing</a></li>
                <li><a href="#workflow" className="hover:text-white transition">HTTP 304 ETags</a></li>
                <li><a href="#proof" className="hover:text-white transition">Tenant Isolation</a></li>
                <li><a href="#workflow" className="hover:text-white transition">Optimistic Locking</a></li>
              </ul>
            </div>

            {/* Col 4: Resources */}
            <div>
              <h4 className="font-bold text-white uppercase tracking-wider text-[11px] mb-4">Resources</h4>
              <ul className="space-y-2.5">
                <li><a href="#resources" className="hover:text-white transition">Quickstart Guide</a></li>
                <li><a href="#resources" className="hover:text-white transition">Node.js SDK</a></li>
                {DEMO_URL && (
                  <li>
                    <a
                      href={DEMO_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:text-[#C5FF45] transition flex items-center gap-1"
                    >
                      <span>Demo Store</span>
                      <ExternalLink size={10} />
                    </a>
                  </li>
                )}
                <li>
                  <Link to="/login" className="hover:text-white transition">
                    Dashboard Login
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          {/* Bottom Copyright */}
          <div className="pt-8 border-t border-[#1C1F26] flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[#6F7684]">
            <p>© {new Date().getFullYear()} Switchyard Platform Inc. All rights reserved.</p>
            <div className="flex items-center gap-6">
              <span className="hover:text-white transition cursor-pointer">Privacy Policy</span>
              <span className="hover:text-white transition cursor-pointer">Terms of Service</span>
              <span className="hover:text-white transition cursor-pointer">Security Overview</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
export default LandingPage;
