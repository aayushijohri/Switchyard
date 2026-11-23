import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Terminal,
  ShieldCheck,
  Zap,
  Sliders,
  Layers,
  Cpu,
  Lock,
  AlertTriangle,
  Activity,
} from 'lucide-react';

export const LandingPage: React.FC = () => {
  // Interactive Hero States
  const [activeHeroTab, setActiveHeroTab] = useState<'rollouts' | 'targeting' | 'killswitch' | 'sdk'>('rollouts');
  const [killSwitchEnabled, setKillSwitchEnabled] = useState<boolean>(true);
  const [rolloutPercentage, setRolloutPercentage] = useState<number>(25);
  const [testUserKey, setTestUserKey] = useState<string>('customer_402');
  const [codeTab, setCodeTab] = useState<'node' | 'react' | 'killswitch'>('node');
  const [copied, setCopied] = useState<boolean>(false);

  // Deterministic simulation calculation for hero widget
  const simulatedHash = (key: string, salt: string): number => {
    let hash = 0;
    const str = `${salt}:${key}`;
    for (let i = 0; i < str.length; i++) {
      hash = (hash << 5) - hash + str.charCodeAt(i);
      hash |= 0;
    }
    return Math.abs(hash) % 10000;
  };

  const currentBucket = simulatedHash(testUserKey, 'k9x2q7mf');
  const isUserInRollout = killSwitchEnabled && currentBucket < rolloutPercentage * 100;

  const copySnippet = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const codeSnippets = {
    node: `// 1. Initialize local evaluation client
import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY,
  pollIntervalMs: 15000, // Background polling with HTTP 304 ETags
});

await client.waitForReady({ timeoutMs: 3000 });

// 2. Evaluate synchronously in-memory (<1 microsecond)
const showNewCheckout = client.isEnabled('new-checkout', {
  key: user.id,
  plan: user.subscriptionPlan,
  country: user.countryCode,
});

if (showNewCheckout) {
  return renderExpressCheckout();
}`,
    react: `// React SPA Integration
import { SwitchyardProvider, useFlag } from '@switchyard/sdk-react';

function App() {
  return (
    <SwitchyardProvider
      clientKey={process.env.VITE_SWITCHYARD_CLIENT_KEY}
      userContext={{ key: currentUser.id, plan: currentUser.plan }}
    >
      <CheckoutView />
    </SwitchyardProvider>
  );
}

function CheckoutView() {
  const { isEnabled, isLoading } = useFlag('new-checkout', false);

  if (isLoading) return <SkeletonLoader />;
  return isEnabled ? <OneClickCheckout /> : <StandardCheckout />;
}`,
    killswitch: `// Fallback & Graceful Degradation
// If Switchyard API is unreachable, local SDK continues
// serving the last valid snapshot with zero degradation.

const maxCartItems = client.getValue<number>(
  'max-cart-items',
  { key: user.id },
  10 // Guaranteed safe default fallback
);

// Emergency Kill Switch:
// When toggled OFF in dashboard, client immediately serves
// the offVariant for 100% of incoming evaluations.`,
  };

  return (
    <div className="min-h-screen bg-[#121316] text-[#ECEEF2] font-sans selection:bg-[#C5FF45] selection:text-black">
      {/* =========================================================================
          SECTION A: NAVIGATION
          ========================================================================= */}
      <header className="sticky top-0 z-50 bg-[#121316]/90 backdrop-blur-md border-b border-[#23272E]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Logo & Brand */}
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 rounded-lg bg-[#C5FF45] text-black flex items-center justify-center font-bold text-base shadow-sm group-hover:scale-105 transition-transform">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z" />
                <line x1="4" y1="22" x2="4" y2="15" />
              </svg>
            </div>
            <span className="font-extrabold text-lg tracking-tight text-white">Switchyard</span>
          </Link>

          {/* Desktop Nav Links */}
          <nav className="hidden md:flex items-center gap-7 text-xs font-medium text-[#A3A9B5]">
            <a href="#hero" className="hover:text-white transition">Product</a>
            <a href="#capabilities" className="hover:text-white transition">Capabilities</a>
            <a href="#architecture" className="hover:text-white transition">Architecture</a>
            <a href="#workflow" className="hover:text-white transition">Workflow</a>
            <a
              href="http://localhost:3001"
              target="_blank"
              rel="noreferrer"
              className="hover:text-[#C5FF45] transition flex items-center gap-1"
            >
              <span>Demo Store</span>
              <ExternalLink size={11} />
            </a>
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-3">
            <Link
              to="/login"
              className="text-xs font-semibold text-[#ECEEF2] hover:text-white px-3 py-2 rounded-lg hover:bg-[#1C1F26] transition"
            >
              Sign In
            </Link>
            <Link to="/signup">
              <button className="bg-[#C5FF45] hover:bg-[#b8f536] text-black font-bold text-xs sm:text-sm px-4 sm:px-5 py-2 rounded-full transition-all shadow-sm hover:shadow-md hover:shadow-[#C5FF45]/20 flex items-center gap-1.5">
                <span>Get Started</span>
                <ArrowRight size={14} />
              </button>
            </Link>
          </div>
        </div>
      </header>

      {/* =========================================================================
          SECTION B: HERO SECTION (Bold Editorial + Interactive Switchboard UI)
          ========================================================================= */}
      <section id="hero" className="relative pt-12 pb-20 lg:pt-20 lg:pb-32 overflow-hidden">
        {/* Subtle background technical grid */}
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#1C1F26_1px,transparent_1px),linear-gradient(to_bottom,#1C1F26_1px,transparent_1px)] bg-[size:4rem_4rem] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_0%,#000_70%,transparent_100%)] opacity-30 pointer-events-none" />

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          {/* Top Announcement Pill */}
          <div className="flex justify-center mb-6">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-mono bg-[#1A1D24] border border-[#2B303C] text-[#C5FF45] shadow-inner">
              <span className="w-2 h-2 rounded-full bg-[#C5FF45] animate-pulse" />
              <span>Pure In-Memory Evaluation Engine • Zero Network Latency</span>
            </div>
          </div>

          {/* Editorial Headline */}
          <div className="text-center max-w-4xl mx-auto space-y-6">
            <h1 className="text-4xl sm:text-6xl lg:text-7xl font-extrabold tracking-tight text-white leading-[1.08]">
              Control every release. <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-[#C5FF45] via-[#E2FF85] to-emerald-400">
                Ship with confidence.
              </span>
            </h1>
            <p className="text-[#A3A9B5] text-base sm:text-lg max-w-2xl mx-auto leading-relaxed font-normal">
              Feature management and remote configuration for modern software teams.
              Roll out gradually, target precisely, and change application behaviour without redeploying.
            </p>

            {/* Hero CTAs */}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Link to="/signup">
                <button className="bg-[#C5FF45] hover:bg-[#b8f536] text-black font-extrabold text-sm sm:text-base px-7 py-3 rounded-full transition-all shadow-lg shadow-[#C5FF45]/20 flex items-center gap-2 hover:scale-[1.02]">
                  <span>Get Started Free</span>
                  <ArrowRight size={16} />
                </button>
              </Link>
              <a href="http://localhost:3001" target="_blank" rel="noreferrer">
                <button className="bg-[#1C1F26] hover:bg-[#252A34] text-white font-semibold text-sm sm:text-base px-6 py-3 rounded-full border border-[#2E3440] transition flex items-center gap-2">
                  <span>Explore Live Demo Store</span>
                  <ExternalLink size={14} className="text-[#A3A9B5]" />
                </button>
              </a>
            </div>
          </div>

          {/* Interactive Mode Pills */}
          <div className="mt-14 max-w-4xl mx-auto flex flex-wrap items-center justify-center gap-2 text-xs">
            <span className="text-[#6F7684] uppercase tracking-wider text-[11px] font-mono mr-2">Live Switchboard:</span>
            {[
              { id: 'rollouts', label: 'Deterministic Rollouts' },
              { id: 'targeting', label: 'Targeting Rules' },
              { id: 'killswitch', label: 'Kill Switch Circuit Breaker' },
              { id: 'sdk', label: 'Node.js Local SDK' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveHeroTab(tab.id as any)}
                className={`px-3.5 py-1.5 rounded-full border text-xs font-medium transition ${
                  activeHeroTab === tab.id
                    ? 'bg-[#C5FF45] text-black border-[#C5FF45] font-bold shadow-sm'
                    : 'bg-[#171A21] text-[#A3A9B5] border-[#2A2E39] hover:border-[#3D4454] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* =========================================================================
              HERO UI COMPOSITION (Faithful Switchyard Platform Simulation)
              ========================================================================= */}
          <div className="mt-6 max-w-5xl mx-auto bg-[#14161A] border border-[#262A34] rounded-[24px] shadow-2xl p-6 sm:p-8 overflow-hidden">
            {/* Top Workspace Header */}
            <div className="flex flex-wrap items-center justify-between pb-6 border-b border-[#23272E] gap-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 bg-[#1C1F26] border border-[#2B303C] px-3 py-1 rounded-md text-xs font-mono text-[#ECEEF2]">
                  <span className="text-[#6F7684]">project:</span>
                  <span className="font-bold text-white">my-first-project</span>
                </div>
                <div className="flex items-center gap-1.5 bg-[#1C1F26] border border-[#2B303C] px-3 py-1 rounded-md text-xs font-mono text-[#ECEEF2]">
                  <span className="text-[#6F7684]">flag:</span>
                  <span className="font-bold text-[#C5FF45]">new-checkout</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-mono bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Production Active
                </span>
                <span className="text-xs font-mono text-[#6F7684] bg-[#1C1F26] px-2 py-1 rounded border border-[#23272E]">
                  version: v3
                </span>
              </div>
            </div>

            {/* Split Interactive Console */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
              {/* Left Control Panel (Rollout & Kill Switch) */}
              <div className="lg:col-span-6 space-y-6">
                {/* Kill Switch Toggle */}
                <div className="bg-[#181B21] border border-[#282C37] rounded-xl p-5 flex items-center justify-between">
                  <div>
                    <div className="text-xs font-mono uppercase tracking-wider text-[#6F7684]">Master Kill Switch</div>
                    <div className="font-semibold text-sm text-white mt-0.5">
                      {killSwitchEnabled ? 'Feature Enabled in Production' : 'Kill Switch Engaged (OFF)'}
                    </div>
                    <div className="text-xs text-[#A3A9B5] mt-1">
                      {killSwitchEnabled
                        ? 'Serving targeting rules & fallthrough rollout.'
                        : 'Instant circuit breaker: immediately serves offVariant (false).'}
                    </div>
                  </div>

                  {/* Toggle button */}
                  <button
                    onClick={() => setKillSwitchEnabled(!killSwitchEnabled)}
                    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      killSwitchEnabled ? 'bg-[#C5FF45]' : 'bg-[#2B303C]'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-6 w-6 transform rounded-full bg-black shadow-lg ring-0 transition duration-200 ease-in-out ${
                        killSwitchEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Deterministic Rollout Slider */}
                <div className="bg-[#181B21] border border-[#282C37] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-mono uppercase tracking-wider text-[#6F7684]">Percentage Rollout</div>
                      <div className="font-semibold text-sm text-white">SHA-256 Deterministic Allocation</div>
                    </div>
                    <div className="text-right">
                      <span className="font-mono text-xl font-bold text-[#C5FF45]">{rolloutPercentage}%</span>
                      <div className="text-[11px] font-mono text-[#6F7684]">{rolloutPercentage * 100} basis points</div>
                    </div>
                  </div>

                  {/* Visual Bar */}
                  <div className="w-full h-3 bg-[#242833] rounded-full overflow-hidden flex border border-[#2F3443]">
                    <div
                      className="bg-[#C5FF45] h-full transition-all duration-300"
                      style={{ width: `${rolloutPercentage}%` }}
                    />
                    <div
                      className="bg-[#242833] h-full transition-all duration-300"
                      style={{ width: `${100 - rolloutPercentage}%` }}
                    />
                  </div>

                  {/* Preset Buttons */}
                  <div className="flex items-center gap-2 pt-1">
                    {[10, 25, 50, 100].map((pct) => (
                      <button
                        key={pct}
                        onClick={() => setRolloutPercentage(pct)}
                        className={`px-2.5 py-1 rounded text-xs font-mono transition border ${
                          rolloutPercentage === pct
                            ? 'bg-[#C5FF45]/20 border-[#C5FF45] text-[#C5FF45] font-bold'
                            : 'bg-[#1C1F26] border-[#2A2E39] text-[#A3A9B5] hover:text-white'
                        }`}
                      >
                        {pct}%
                      </button>
                    ))}
                    <span className="text-[11px] text-[#6F7684] font-mono ml-auto">
                      salt: <code className="text-[#ECEEF2]">k9x2q7mf</code>
                    </span>
                  </div>
                </div>

                {/* Mathematical Monotonicity Guarantee */}
                <div className="p-4 rounded-xl bg-[#181B21]/60 border border-[#242833] text-xs text-[#A3A9B5] flex items-start gap-3">
                  <ShieldCheck size={18} className="text-[#C5FF45] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-white">Monotonic Expansion Property:</span> Users already included at 25% remain strictly included when ramped to 50% or 100%. Zero population reshuffling.
                  </div>
                </div>
              </div>

              {/* Right Interactive Evaluation Live Probe */}
              <div className="lg:col-span-6 space-y-6">
                <div className="bg-[#181B21] border border-[#282C37] rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between border-b border-[#282C37] pb-3">
                    <div className="flex items-center gap-2">
                      <Terminal size={15} className="text-[#C5FF45]" />
                      <span className="text-xs font-mono uppercase tracking-wider text-white">Live Evaluator Probe</span>
                    </div>
                    <span className="text-[11px] font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                      &lt;0.001ms in-memory
                    </span>
                  </div>

                  {/* Input Test Key */}
                  <div className="space-y-1.5">
                    <label className="text-xs text-[#A3A9B5] font-mono">Test Context Key (User ID):</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={testUserKey}
                        onChange={(e) => setTestUserKey(e.target.value)}
                        className="bg-[#14161A] border border-[#2B303C] rounded-lg px-3 py-2 text-xs font-mono text-white w-full focus:outline-none focus:border-[#C5FF45]"
                        placeholder="e.g. user_101"
                      />
                      <button
                        onClick={() => setTestUserKey(`customer_${Math.floor(Math.random() * 900 + 100)}`)}
                        className="px-3 py-2 bg-[#232731] hover:bg-[#2C313E] text-xs font-mono text-[#ECEEF2] rounded-lg border border-[#323746] transition shrink-0"
                      >
                        Random
                      </button>
                    </div>
                  </div>

                  {/* Evaluation Result Output Card */}
                  <div className="p-4 rounded-lg bg-[#14161A] border border-[#262A34] space-y-3 font-mono text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#6F7684]">Hash Formula:</span>
                      <span className="text-[#ECEEF2]">SHA256(&quot;k9x2q7mf:{testUserKey}&quot;)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#6F7684]">Computed Bucket:</span>
                      <span className="text-[#C5FF45] font-bold">{currentBucket} / 10,000</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#6F7684]">Kill Switch State:</span>
                      <span className={killSwitchEnabled ? 'text-emerald-400' : 'text-rose-400'}>
                        {killSwitchEnabled ? 'ENABLED' : 'OFF (CIRCUIT BREAKER)'}
                      </span>
                    </div>

                    <div className="pt-2 border-t border-[#23272E] flex items-center justify-between text-sm">
                      <span className="font-semibold text-white">Evaluated Value:</span>
                      <span
                        className={`px-3 py-1 rounded-md font-bold text-xs ${
                          isUserInRollout
                            ? 'bg-[#C5FF45]/20 text-[#C5FF45] border border-[#C5FF45]/40'
                            : 'bg-[#232731] text-[#A3A9B5] border border-[#323746]'
                        }`}
                      >
                        {isUserInRollout ? 'true (Variant: true)' : 'false (Variant: false)'}
                      </span>
                    </div>
                  </div>

                  {/* Reason Code */}
                  <div className="flex items-center justify-between text-[11px] font-mono text-[#6F7684]">
                    <span>Reason: {killSwitchEnabled ? (isUserInRollout ? 'FALLTHROUGH_ROLLOUT' : 'FALLTHROUGH_DEFAULT') : 'OFF'}</span>
                    <span>ETag: &quot;snap-v3&quot; (304)</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION C: DEVELOPER STACK STRIP (Clean pill array)
          ========================================================================= */}
      <section className="border-y border-[#23272E] bg-[#14161A] py-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <span className="text-xs font-mono uppercase tracking-wider text-[#6F7684]">
              Engineered with modern infrastructure standards:
            </span>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs font-mono">
              {[
                { name: 'Node.js 20', color: 'text-emerald-400' },
                { name: 'React 18', color: 'text-cyan-400' },
                { name: 'PostgreSQL 16', color: 'text-sky-400' },
                { name: 'TypeScript Strict', color: 'text-blue-400' },
                { name: 'Prisma ORM', color: 'text-indigo-400' },
                { name: 'Docker Native', color: 'text-amber-400' },
                { name: 'Zero Telemetry', color: 'text-[#C5FF45]' },
              ].map((item) => (
                <span
                  key={item.name}
                  className="px-3 py-1.5 rounded-full bg-[#1C1F26] border border-[#2B303C] text-[#ECEEF2] flex items-center gap-1.5"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${item.color.replace('text-', 'bg-')}`} />
                  <span>{item.name}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION D: WARM OFF-WHITE CAPABILITIES SHOWCASE ("Control every change in production.")
          Reference: LaunchDarkly light block with numbered headers and distinct micro-UIs
          ========================================================================= */}
      <section id="capabilities" className="bg-[#F4F2EC] text-[#171717] py-24 sm:py-32">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Section Header */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-16 items-end">
            <div className="lg:col-span-8 space-y-4">
              <div className="flex items-center gap-2">
                {['01', '02', '03', '04', '05'].map((num) => (
                  <span
                    key={num}
                    className="w-7 h-7 rounded-full border border-[#D5D1C7] text-xs font-mono flex items-center justify-center font-bold text-[#6B665A]"
                  >
                    {num}
                  </span>
                ))}
              </div>
              <h2 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-[#171717] leading-tight">
                Control every change <br />
                in production.
              </h2>
            </div>
            <div className="lg:col-span-4">
              <p className="text-[#59554A] text-base leading-relaxed">
                Decouple code deployment from feature release. Safely test with real traffic, target beta customers, and eliminate risky all-or-nothing cutovers.
              </p>
            </div>
          </div>

          {/* Asymmetric 5-Capability Grid */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* 01. Deterministic Percentage Rollouts */}
            <div className="md:col-span-7 bg-white rounded-[24px] p-8 border border-[#E2DDD2] shadow-sm space-y-6 flex flex-col justify-between hover:shadow-md transition">
              <div className="space-y-3">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#7A7568]">01 / Precision Rollouts</span>
                <h3 className="text-2xl font-bold text-[#171717]">Deterministic SHA-256 Percentage Rollouts</h3>
                <p className="text-sm text-[#59554A] leading-relaxed">
                  Every user assignment is computed deterministically from a flag-specific cryptographic salt and the user key.
                  Increasing rollout percentage from 10% to 50% strictly includes all existing users without reshuffling.
                </p>
              </div>

              {/* Graphic snippet */}
              <div className="p-4 rounded-xl bg-[#F8F7F4] border border-[#E8E4DA] font-mono text-xs space-y-2">
                <div className="flex items-center justify-between text-[#7A7568]">
                  <span>Bucketing Formula</span>
                  <span className="text-emerald-700 font-bold">Basis Points (0..9999)</span>
                </div>
                <div className="text-[#171717] font-semibold">
                  SHA-256(flag.salt + &quot;:&quot; + user.id) % 10000
                </div>
                <div className="w-full bg-[#E8E4DA] h-2.5 rounded-full overflow-hidden flex">
                  <div className="bg-emerald-600 h-full w-[25%]" />
                  <div className="bg-[#D5D0C4] h-full w-[75%]" />
                </div>
              </div>
            </div>

            {/* 02. Multi-Environment Isolation */}
            <div className="md:col-span-5 bg-white rounded-[24px] p-8 border border-[#E2DDD2] shadow-sm space-y-6 flex flex-col justify-between hover:shadow-md transition">
              <div className="space-y-3">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#7A7568]">02 / Strict Isolation</span>
                <h3 className="text-2xl font-bold text-[#171717]">Environment Management</h3>
                <p className="text-sm text-[#59554A] leading-relaxed">
                  Development, Staging, and Production maintain separate configuration states, distinct API keys, and independent kill switches.
                </p>
              </div>

              <div className="space-y-2">
                {[
                  { env: 'Development', status: 'Active (100% test traffic)', color: 'bg-neutral-500' },
                  { env: 'Staging', status: 'Beta Canary (50% internal)', color: 'bg-amber-500' },
                  { env: 'Production', status: 'Guarded Rollout (25%)', color: 'bg-[#C5FF45] text-black border border-black/20' },
                ].map((e) => (
                  <div key={e.env} className="flex items-center justify-between p-2.5 rounded-lg bg-[#F8F7F4] border border-[#E8E4DA] text-xs font-mono">
                    <span className="font-bold text-[#171717]">{e.env}</span>
                    <span className={`px-2 py-0.5 rounded text-[11px] ${e.color}`}>{e.status}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* 03. 12 Targeting Operators */}
            <div className="md:col-span-4 bg-white rounded-[24px] p-8 border border-[#E2DDD2] shadow-sm space-y-4 hover:shadow-md transition">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#7A7568]">03 / Targeting Engine</span>
              <h3 className="text-xl font-bold text-[#171717]">Cascading Rules (12 Operators)</h3>
              <p className="text-xs text-[#59554A] leading-relaxed">
                Support for <code>eq</code>, <code>in</code>, <code>contains</code>, <code>startsWith</code>, <code>endsWith</code>, <code>gt</code>, <code>gte</code>, <code>lt</code>, <code>lte</code>, and existence clauses evaluated top-to-bottom.
              </p>
              <div className="p-3 bg-[#F8F7F4] border border-[#E8E4DA] rounded-lg font-mono text-[11px] text-[#2A2720] space-y-1">
                <div>IF <strong>user.email</strong> endsWith &quot;@company.com&quot;</div>
                <div>AND <strong>user.plan</strong> in [&quot;pro&quot;, &quot;enterprise&quot;]</div>
                <div className="text-emerald-700 font-bold pt-1 border-t border-[#E8E4DA]">➔ SERVE Variant: true</div>
              </div>
            </div>

            {/* 04. Emergency Kill Switch */}
            <div className="md:col-span-4 bg-white rounded-[24px] p-8 border border-[#E2DDD2] shadow-sm space-y-4 hover:shadow-md transition">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#7A7568]">04 / Safety Breaker</span>
              <h3 className="text-xl font-bold text-[#171717]">Sub-Second Kill Switch</h3>
              <p className="text-xs text-[#59554A] leading-relaxed">
                When an anomaly strikes, flip the kill switch. The evaluation engine immediately returns the designated <code>offVariant</code> without requiring code deployment or pod restarts.
              </p>
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs font-mono text-rose-800 flex items-center gap-2">
                <AlertTriangle size={16} className="text-rose-600 shrink-0" />
                <span>Circuit Breaker Active: Instant fallback to safe variant.</span>
              </div>
            </div>

            {/* 05. Concurrency & Audit History */}
            <div className="md:col-span-4 bg-white rounded-[24px] p-8 border border-[#E2DDD2] shadow-sm space-y-4 hover:shadow-md transition">
              <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#7A7568]">05 / Data Integrity</span>
              <h3 className="text-xl font-bold text-[#171717]">Optimistic Concurrency & Audit</h3>
              <p className="text-xs text-[#59554A] leading-relaxed">
                Versioned updates prevent overwrite races with HTTP 409 conflict detection. Every mutation generates an immutable revision snapshot and append-only audit log.
              </p>
              <div className="p-3 bg-[#F8F7F4] border border-[#E8E4DA] rounded-lg font-mono text-[11px] text-[#2A2720] flex items-center justify-between">
                <span>SQL Version Guard</span>
                <span className="font-bold text-blue-700">WHERE version = expected</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION E: DARK ASYMMETRIC ARCHITECTURE & WORKBENCH ("Engineered for the data plane.")
          Reference: LaunchDarkly dark card with large colorful accent blocks
          ========================================================================= */}
      <section id="architecture" className="bg-[#121316] py-24 sm:py-32">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Header */}
          <div className="max-w-3xl mb-16 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-mono bg-[#1C1F26] text-[#C5FF45] border border-[#2B303C]">
              <span>Data Plane Architecture</span>
            </div>
            <h2 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              Built for developers who care <br />
              about zero latency.
            </h2>
            <p className="text-[#A3A9B5] text-base leading-relaxed">
              Why Switchyard evaluates feature flags inside your application process rather than blocking on external network HTTP roundtrips.
            </p>
          </div>

          {/* Asymmetric 2-Card Feature Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-12">
            {/* Card 1: Electric Lime Gradient Card */}
            <div className="lg:col-span-7 bg-[#171A21] border border-[#282C37] rounded-[28px] p-8 sm:p-10 relative overflow-hidden flex flex-col justify-between">
              {/* Vibrant Accent Glow */}
              <div className="absolute top-0 right-0 w-72 h-72 bg-[#C5FF45]/10 rounded-full blur-3xl pointer-events-none" />

              <div className="space-y-4 relative z-10">
                <div className="w-10 h-10 rounded-xl bg-[#C5FF45] text-black flex items-center justify-center font-bold">
                  <Zap size={22} />
                </div>
                <h3 className="text-2xl sm:text-3xl font-extrabold text-white">
                  Local In-Memory Evaluation
                </h3>
                <p className="text-[#A3A9B5] text-sm leading-relaxed max-w-xl">
                  Evaluations execute directly inside the host process in under 1 microsecond. The Node.js SDK synchronizes snapshots in the background via lightweight conditional HTTP requests (ETag <code>304 Not Modified</code>).
                </p>
              </div>

              <div className="mt-8 pt-6 border-t border-[#23272E] grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs font-mono">
                <div>
                  <div className="text-[#6F7684]">Latency</div>
                  <div className="text-white font-bold text-sm mt-0.5">&lt;0.001 ms</div>
                </div>
                <div>
                  <div className="text-[#6F7684]">Network I/O</div>
                  <div className="text-[#C5FF45] font-bold text-sm mt-0.5">Zero per eval</div>
                </div>
                <div>
                  <div className="text-[#6F7684]">Outage Safety</div>
                  <div className="text-emerald-400 font-bold text-sm mt-0.5">100% resilient</div>
                </div>
              </div>
            </div>

            {/* Card 2: Dual Key & Security Card */}
            <div className="lg:col-span-5 bg-[#171A21] border border-[#282C37] rounded-[28px] p-8 sm:p-10 relative overflow-hidden flex flex-col justify-between">
              <div className="space-y-4">
                <div className="w-10 h-10 rounded-xl bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/30 flex items-center justify-center font-bold">
                  <Lock size={20} />
                </div>
                <h3 className="text-2xl sm:text-3xl font-extrabold text-white">
                  Dual-Key Security Model
                </h3>
                <p className="text-[#A3A9B5] text-sm leading-relaxed">
                  Server keys (<code>sy_srv_</code>) download full rule snapshots for backend services.
                  Client keys (<code>sy_cli_</code>) only permit remote evaluation — raw rules and salts are never exposed to browser bundles.
                </p>
              </div>

              <div className="mt-8 pt-6 border-t border-[#23272E] space-y-2 text-xs font-mono">
                <div className="flex items-center justify-between text-[#A3A9B5]">
                  <span>Key Storage at Rest:</span>
                  <span className="text-white">SHA-256 Hashed</span>
                </div>
                <div className="flex items-center justify-between text-[#A3A9B5]">
                  <span>Show-Once Secret:</span>
                  <span className="text-emerald-400">Enforced on create</span>
                </div>
              </div>
            </div>
          </div>

          {/* =========================================================================
              CODE WORKBENCH ("Copy, paste, go.")
              ========================================================================= */}
          <div className="bg-[#171A21] border border-[#282C37] rounded-[28px] p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-6 border-b border-[#23272E]">
              <div>
                <span className="text-xs font-mono text-[#C5FF45] uppercase tracking-wider">Developer SDK</span>
                <h3 className="text-xl font-bold text-white mt-1">Copy, paste, go.</h3>
              </div>

              {/* Language / Tab switch */}
              <div className="flex items-center gap-1.5 bg-[#121316] p-1 rounded-xl border border-[#282C37]">
                {[
                  { id: 'node', label: 'Node.js SDK' },
                  { id: 'react', label: 'React Provider' },
                  { id: 'killswitch', label: 'Safety Fallbacks' },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setCodeTab(t.id as any)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono transition ${
                      codeTab === t.id
                        ? 'bg-[#C5FF45] text-black font-bold'
                        : 'text-[#A3A9B5] hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Code Block Window */}
            <div className="relative mt-6 rounded-2xl bg-[#0E1013] border border-[#23272E] p-5 font-mono text-xs overflow-hidden">
              {/* Copy button */}
              <button
                onClick={() => copySnippet(codeSnippets[codeTab])}
                className="absolute top-4 right-4 bg-[#1C1F26] hover:bg-[#282D37] text-white border border-[#2E3340] px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-xs transition"
              >
                {copied ? <Check size={13} className="text-[#C5FF45]" /> : <Copy size={13} />}
                <span>{copied ? 'Copied!' : 'Copy Code'}</span>
              </button>

              <pre className="text-[#ECEEF2] overflow-x-auto leading-relaxed pt-2">
                <code>{codeSnippets[codeTab]}</code>
              </pre>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION F: DEVELOPER WORKFLOW (4-Step Timeline)
          ========================================================================= */}
      <section id="workflow" className="border-t border-[#23272E] bg-[#14161A] py-24 sm:py-32">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16 space-y-3">
            <span className="text-xs font-mono text-[#C5FF45] uppercase tracking-wider">Release Lifecycle</span>
            <h2 className="text-3xl sm:text-5xl font-extrabold text-white tracking-tight">
              The 4-step progressive release flow.
            </h2>
            <p className="text-[#A3A9B5] text-sm sm:text-base">
              From local development to 100% production rollout with automated safety rails.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {[
              {
                step: '01',
                title: 'Create Feature Flag',
                desc: 'Define boolean, string, number, or JSON flag with typed variants and default offVariation.',
                icon: Sliders,
              },
              {
                step: '02',
                title: 'Set Target & Rollout',
                desc: 'Configure environment rules (dev, staging, prod) and assign deterministic basis-point rollouts.',
                icon: Layers,
              },
              {
                step: '03',
                title: 'Integrate Node SDK',
                desc: 'Embed SwitchyardClient with server API key; snapshot synchronizes with HTTP 304 ETags.',
                icon: Cpu,
              },
              {
                step: '04',
                title: 'Observe & Roll Back',
                desc: 'Track audit logs with actor IDs and diffs. Instant kill switch if regression occurs.',
                icon: Activity,
              },
            ].map((s) => (
              <div
                key={s.step}
                className="bg-[#181B21] border border-[#282C37] rounded-2xl p-6 space-y-4 relative group hover:border-[#3E4556] transition"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold text-[#C5FF45]">{s.step}</span>
                  <s.icon size={18} className="text-[#6F7684] group-hover:text-white transition" />
                </div>
                <h3 className="font-bold text-base text-white">{s.title}</h3>
                <p className="text-xs text-[#A3A9B5] leading-relaxed">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION G: FINAL BOLD CTA ("Ship code. Control the release.")
          ========================================================================= */}
      <section className="bg-[#121316] py-20 lg:py-28 relative overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="relative rounded-[32px] bg-gradient-to-b from-[#1C2028] to-[#14161A] border border-[#2D3342] p-10 sm:p-16 lg:p-20 text-center overflow-hidden shadow-2xl">
            {/* Lime Glow Element */}
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-[#C5FF45]/15 rounded-full blur-[100px] pointer-events-none" />

            <div className="relative z-10 max-w-3xl mx-auto space-y-6">
              <h2 className="text-4xl sm:text-6xl font-extrabold tracking-tight text-white leading-tight">
                Ship code. <br />
                <span className="text-[#C5FF45]">Control the release.</span>
              </h2>

              <p className="text-[#A3A9B5] text-base sm:text-lg max-w-xl mx-auto leading-relaxed">
                Deploy fearlessly. Switchyard gives your engineering team the control plane to ship dark, ramp gradually, and roll back in seconds.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-4 pt-4">
                <Link to="/signup">
                  <button className="bg-[#C5FF45] hover:bg-[#b8f536] text-black font-extrabold text-base px-8 py-3.5 rounded-full transition-all shadow-lg shadow-[#C5FF45]/25 flex items-center gap-2 hover:scale-[1.03]">
                    <span>Start Building with Switchyard</span>
                    <ArrowRight size={18} />
                  </button>
                </Link>
                <a href="http://localhost:3001" target="_blank" rel="noreferrer">
                  <button className="bg-[#181B21] hover:bg-[#232731] text-white font-semibold text-base px-7 py-3.5 rounded-full border border-[#2F3544] transition">
                    Open Demo Store
                  </button>
                </a>
              </div>

              <div className="pt-6 text-xs font-mono text-[#6F7684] flex flex-wrap items-center justify-center gap-4">
                <span>✓ Open Source &amp; Self-Hostable</span>
                <span>•</span>
                <span>✓ Zero External Telemetry</span>
                <span>•</span>
                <span>✓ Pure TypeScript Engine</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =========================================================================
          SECTION H: FOOTER
          ========================================================================= */}
      <footer className="border-t border-[#23272E] bg-[#0E1013] py-12 text-xs text-[#6F7684]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-2.5">
              <div className="w-6 h-6 rounded bg-[#C5FF45] text-black flex items-center justify-center font-bold text-xs">
                S
              </div>
              <span className="font-bold text-sm text-white">Switchyard</span>
              <span className="text-[#4E5362]">|</span>
              <span>Feature Flag &amp; Remote Configuration Platform</span>
            </div>

            <div className="flex flex-wrap items-center gap-6 text-[#A3A9B5]">
              <Link to="/login" className="hover:text-white transition">Sign In</Link>
              <Link to="/signup" className="hover:text-white transition">Get Started</Link>
              <a href="http://localhost:3001" target="_blank" rel="noreferrer" className="hover:text-white transition">
                Live Demo
              </a>
              <a
                href="https://github.com"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white transition"
              >
                GitHub
              </a>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-[#1C1F26] flex flex-col sm:flex-row items-center justify-between gap-4 text-[11px] text-[#4E5362]">
            <div>Switchyard &copy; 2026. Built with React 18, Node.js 20, PostgreSQL 16 &amp; strict TypeScript.</div>
            <div className="font-mono">control_plane: modular_monolith • data_plane: in_memory_sdk</div>
          </div>
        </div>
      </footer>
    </div>
  );
};
