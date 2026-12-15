import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { DEMO_URL } from '../../lib/env.js';
import { SwitchyardMark } from '../ui/SwitchyardMark.js';

export const LandingNav: React.FC = () => (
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

      <nav className="hidden md:flex items-center gap-6 lg:gap-8 text-xs font-medium tracking-wide text-[#9DA5B4]" aria-label="Landing navigation">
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
            <ExternalLink size={12} className="text-[#F59E0B]" aria-hidden="true" />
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
            <ArrowRight size={13} strokeWidth={2.5} aria-hidden="true" />
          </button>
        </Link>
      </div>
    </div>
  </header>
);
