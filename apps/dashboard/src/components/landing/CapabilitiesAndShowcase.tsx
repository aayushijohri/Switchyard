import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Copy, Lock, Sliders, Terminal } from 'lucide-react';

export const CapabilitiesAndShowcase: React.FC = () => {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [activeNumber, setActiveNumber] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [showcaseRollout, setShowcaseRollout] = useState(35);
  const [showcaseToggle, setShowcaseToggle] = useState(true);

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(
      "const client = new SwitchyardClient({ apiKey: process.env.SWITCHYARD_SERVER_KEY!, baseUrl: 'http://localhost:4000' }); await client.waitForReady();"
    );
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 2000);
  };

  return (
    <>
      {/* SECTION 3: ARCHITECTURAL CAPABILITY CARDS */}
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
                    <ArrowRight size={13} className="text-[#F59E0B]" aria-hidden="true" />
                  </button>
                </Link>
              </div>
            </div>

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
                    <ArrowRight size={13} strokeWidth={2.5} aria-hidden="true" />
                  </button>
                </Link>
              </div>
            </div>
          </div>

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
                  <Terminal size={15} className="text-[#F59E0B] shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    const client = new SwitchyardClient(&#123; apiKey, baseUrl &#125;);
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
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

      {/* SECTION 4: INTERACTIVE NUMBERED FEATURE SHOWCASE (01 - 05) */}
      <section id="showcase" className="py-20 lg:py-24 bg-[#F4F3EF] text-[#161614] border-b border-[#DCD7CC]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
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
                        : 'bg-[#FBFBFA] text-[#504E46] border-[#DCD7CC] hover:border-[#161614] hover:text-[#161614]'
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
                  <ArrowRight size={13} aria-hidden="true" />
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="bg-[#111317] text-[#F2F4F7] rounded-2xl p-6 sm:p-8 border border-[#262B35] shadow-xl">
                {activeNumber === 1 && (
                  <div className="space-y-5">
                    <div className="flex items-center justify-between pb-4 border-b border-[#262B35]">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-md bg-[#F59E0B] text-[#0B0C0E] flex items-center justify-center font-bold">
                          <Sliders size={15} aria-hidden="true" />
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
                            <Lock size={14} className={item.color} aria-hidden="true" />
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
                        <ArrowRight size={15} className="text-[#22C55E] rotate-90 sm:rotate-0 shrink-0" aria-hidden="true" />
                        <div className="text-center">
                          <span className="text-white font-bold block">Memory Snapshot</span>
                          <span className="text-[10px] text-[#22C55E]">Zero per-call I/O</span>
                        </div>
                        <ArrowRight size={15} className="text-[#9DA5B4] rotate-90 sm:rotate-0 shrink-0" aria-hidden="true" />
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
    </>
  );
};
