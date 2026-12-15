import React, { useState } from 'react';
import { Check, ChevronRight, Cpu, GitBranch, ShieldCheck, Sliders, Terminal } from 'lucide-react';

const PROOF_ITEMS = [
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
    tag: 'MATHEMATICAL STABILITY',
  },
  {
    id: 'killswitch',
    label: 'CIRCUIT BREAKER',
    title: 'Kill switches and telemetry guardrails halt regressions without redeploying.',
    quote:
      'When a release degrades error rates or p95 latency across verified SDK telemetry windows, guardrails atomically transition to triggered and roll back to the previous safe configuration.',
    author: 'Guardrail Safety Pipeline',
    metricNumber: '2s + Poll',
    metricLabel: 'Bounded multi-instance snapshot propagation',
    secondaryStat: 'DDSketch',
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
    tag: 'ZERO-TRUST BOUNDARY',
  },
  {
    id: 'audit',
    label: 'AUDIT REVISIONS',
    title: 'Every flag mutation logged with full JSON diff, approvals, and revision history.',
    quote:
      'Switchyard enforces optimistic concurrency checks (HTTP 409) on every environment mutation, configurable production peer approvals with separation of duties, and append-only audit records.',
    author: 'Governance & Change Control',
    metricNumber: '409 HTTP',
    metricLabel: 'Optimistic locking rejects stale concurrent edits',
    secondaryStat: 'FOR UPDATE',
    tag: 'AUDIT & COMPLIANCE',
  },
] as const;

export const ProofAndWorkflow: React.FC = () => {
  const [activeProofTab, setActiveProofTab] = useState(0);
  const currentProof = PROOF_ITEMS[activeProofTab]!;

  return (
    <>
      <section id="proof" className="py-20 lg:py-24 bg-[#0B0C0E] border-b border-[#232730]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-4 flex flex-col gap-2.5">
              {PROOF_ITEMS.map((item, idx) => (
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
                  <ChevronRight size={14} strokeWidth={activeProofTab === idx ? 3 : 2} aria-hidden="true" />
                </button>
              ))}
            </div>

            <div className="lg:col-span-8 bg-[#F4F3EF] text-[#161614] rounded-2xl p-8 sm:p-10 border border-[#DCD7CC] shadow-xl">
              <div className="pb-5 border-b border-[#DCD7CC] mb-6">
                <span className="text-[10px] font-mono font-bold text-[#C2410C] tracking-widest block mb-2">
                  {currentProof.tag}
                </span>
                <h3 className="text-2xl sm:text-3xl font-bold text-[#161614] leading-tight tracking-tight">
                  {currentProof.title}
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-7">
                  <p className="text-sm sm:text-base text-[#3E3C36] leading-relaxed mb-5">
                    {currentProof.quote}
                  </p>
                  <div className="flex items-center gap-2 text-xs font-mono text-[#504E46]">
                    <ShieldCheck size={14} className="text-[#C2410C]" aria-hidden="true" />
                    <span className="font-semibold text-[#161614]">{currentProof.author}</span>
                  </div>
                </div>

                <div className="md:col-span-5 bg-[#FBFBFA] p-5 rounded-xl border border-[#DCD7CC]">
                  <span className="text-3xl sm:text-4xl font-bold text-[#161614] font-mono tracking-tight block mb-1.5">
                    {currentProof.metricNumber}
                  </span>
                  <span className="text-xs font-medium text-[#504E46] block mb-4 leading-snug">
                    {currentProof.metricLabel}
                  </span>
                  <div className="pt-3 border-t border-[#DCD7CC] flex items-center justify-between text-[11px] font-mono">
                    <span className="text-[#767268]">Guarantee</span>
                    <span className="text-[#C2410C] font-bold">{currentProof.secondaryStat}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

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
                    <item.icon size={17} className="text-[#8E96A5]" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold text-white mb-2">{item.title}</h3>
                  <p className="text-xs text-[#9DA5B4] leading-relaxed">{item.desc}</p>
                </div>
                <div className="pt-4 mt-5 border-t border-[#262B35] flex items-center gap-1.5 text-[11px] font-mono text-[#22C55E]">
                  <Check size={12} aria-hidden="true" />
                  <span>Production verified</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </>
  );
};
