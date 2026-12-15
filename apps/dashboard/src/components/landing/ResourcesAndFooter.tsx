import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink, FileText, Play, Terminal, Zap } from 'lucide-react';
import { DEMO_URL } from '../../lib/env.js';
import { SwitchyardMark } from '../ui/SwitchyardMark.js';

export const ResourcesAndFooter: React.FC = () => (
  <>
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
              <FileText size={24} className="text-[#F2F4F7] absolute" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-mono text-[#EA580C] font-bold block mb-1.5">Workflow</span>
              <h3 className="text-base font-semibold text-white mb-1.5">Quickstart Lifecycle</h3>
              <p className="text-xs text-[#9DA5B4] leading-relaxed">
                Walk through progressive rings, segments, and environment-scoped rollouts.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
              <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-[#F59E0B] transition" aria-hidden="true" />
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
              <Terminal size={24} className="text-[#F2F4F7] absolute" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-mono text-[#F59E0B] font-bold block mb-1.5">SDK Docs</span>
              <h3 className="text-base font-semibold text-white mb-1.5">Node & React SDKs</h3>
              <p className="text-xs text-[#9DA5B4] leading-relaxed">
                Integrate local snapshot evaluation or client-key remote evaluation cleanly.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
              <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-[#F59E0B] transition" aria-hidden="true" />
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
              <Play size={24} className="text-[#F2F4F7] absolute" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-mono text-[#22C55E] font-bold block mb-1.5">Interactive App</span>
              <h3 className="text-base font-semibold text-white mb-1.5">Parcel & Co. Demo</h3>
              <p className="text-xs text-[#9DA5B4] leading-relaxed">
                See live flag toggles change checkout flow, banners, and cart limits in real time.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
              <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-[#22C55E] transition" aria-hidden="true" />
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
              <Zap size={24} className="text-[#F59E0B] absolute" aria-hidden="true" />
            </div>
            <div>
              <span className="text-[10px] uppercase font-mono text-[#94A3B8] font-bold block mb-1.5">Specification</span>
              <h3 className="text-base font-semibold text-white mb-1.5">Architecture Deep-Dive</h3>
              <p className="text-xs text-[#9DA5B4] leading-relaxed">
                Inspect SHA-256 bucketing math, optimistic 409 locks, and DDSketch guardrails.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-[#262B35] flex justify-end">
              <ArrowRight size={14} className="text-[#9DA5B4] group-hover:text-white transition" aria-hidden="true" />
            </div>
          </a>
        </div>
      </div>
    </section>

    <section className="relative py-24 lg:py-28 bg-[#0E1014] overflow-hidden border-b border-[#232730]">
      <div className="absolute bottom-0 left-0 right-0 h-44 pointer-events-none opacity-60">
        <svg viewBox="0 0 1200 160" preserveAspectRatio="none" fill="none" className="w-full h-full">
          <path d="M0 135 H 360 C 500 135, 580 55, 760 55 H 1200" stroke="#F59E0B" strokeWidth="2.5" />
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
              <ArrowRight size={15} strokeWidth={2.5} aria-hidden="true" />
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
              <ExternalLink size={14} className="text-[#F59E0B]" aria-hidden="true" />
            </a>
          ) : (
            <a
              href="#showcase"
              className="w-full sm:w-auto h-11 bg-[#171A20] hover:bg-[#1F242C] text-white font-semibold text-sm px-7 rounded-md border border-[#363D4B] transition-colors flex items-center justify-center gap-2"
            >
              <span>Explore Capabilities</span>
              <ArrowRight size={14} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </section>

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
                    <ExternalLink size={10} aria-hidden="true" />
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
  </>
);
