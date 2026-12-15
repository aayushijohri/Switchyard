import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Copy, Sliders } from 'lucide-react';

type HeroTopic = 'flags' | 'rollouts' | 'killswitch' | 'local' | 'isolation' | 'audit';

const HERO_TOPIC_CAPTION: Record<HeroTopic, string> = {
  flags: 'Typed boolean, string, number, and JSON flags evaluated deterministically without redeploys.',
  rollouts: '10,000 discrete SHA-256 hash buckets expand cohorts monotonically with zero user flicker.',
  killswitch: 'Circuit-break failing releases globally to designated safe off-variants.',
  local: 'Evaluate cached snapshots synchronously in process memory via ETag 304 polling.',
  isolation: 'Cryptographically separate Development, Staging, and Production keys and rules.',
  audit: 'Optimistic version locking (HTTP 409), revision diffs, and append-only audit trails.',
};

function getBucket(key: string, salt: string): number {
  let hash = 0;
  const str = `${salt}:${key}`;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % 10000;
}

export const HeroSection: React.FC = () => {
  const [heroTopic, setHeroTopic] = useState<HeroTopic>('flags');
  const [heroToggle, setHeroToggle] = useState(true);
  const [heroRollout, setHeroRollout] = useState(25);
  const [heroUserKey, setHeroUserKey] = useState('usr_checkout_92');
  const [copiedInstall, setCopiedInstall] = useState(false);

  const heroBucket = getBucket(heroUserKey, 'k8x19f2a');
  const heroIsInCohort = heroToggle && heroBucket < heroRollout * 100;

  const handleCopyInstall = () => {
    navigator.clipboard?.writeText('npm i @switchyard/sdk-node');
    setCopiedInstall(true);
    setTimeout(() => setCopiedInstall(false), 2000);
  };

  return (
    <section className="relative pt-14 pb-20 lg:pt-20 lg:pb-24 overflow-hidden border-b border-[#232730]">
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#262b352e_1px,transparent_1px),linear-gradient(to_bottom,#262b352e_1px,transparent_1px)] bg-[size:3.5rem_3.5rem] [mask-image:radial-gradient(ellipse_75%_60%_at_50%_0%,#000_65%,transparent_100%)] pointer-events-none" />
      <div className="absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(245,158,11,0.08),transparent_70%)] pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="text-center max-w-4xl mx-auto">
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
            {HERO_TOPIC_CAPTION[heroTopic]}
          </p>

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
                onClick={handleCopyInstall}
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
                <ArrowRight size={15} strokeWidth={2.5} aria-hidden="true" />
              </button>
            </Link>
          </div>
        </div>

        <div className="rounded-xl bg-[#111317] border border-[#2B313D] shadow-2xl overflow-hidden">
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

          <div className="grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-[#262B35]">
            <div className="lg:col-span-7 p-6 space-y-5">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-md bg-[#171A20] border border-[#2B313D] flex items-center justify-center text-[#F59E0B]">
                    <Sliders size={16} aria-hidden="true" />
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
  );
};
