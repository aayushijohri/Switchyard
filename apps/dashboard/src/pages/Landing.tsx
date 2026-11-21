import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ShieldCheck, Zap, GitBranch, Terminal } from 'lucide-react';
import { Button } from '../components/ui/Button.js';

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen bg-bg-0 text-text-1 flex flex-col justify-between">
      {/* Top Navbar */}
      <nav className="h-14 border-b border-border px-6 flex items-center justify-between max-w-6xl w-full mx-auto">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded bg-accent/20 border border-accent/40 flex items-center justify-center font-bold text-accent">
            S
          </div>
          <span className="font-semibold text-sm tracking-tight">Switchyard</span>
        </div>
        <div className="flex items-center gap-3">
          <a
            href="http://localhost:3001"
            target="_blank"
            rel="noreferrer"
            className="text-xs text-text-2 hover:text-text-1 transition"
          >
            Live Demo
          </a>
          <Link to="/login" className="text-xs text-text-2 hover:text-text-1 transition">
            Log in
          </Link>
          <Link to="/signup">
            <Button variant="primary" size="sm">
              Get Started
            </Button>
          </Link>
        </div>
      </nav>

      {/* Hero Section */}
      <main className="max-w-6xl w-full mx-auto px-6 py-16 flex-1 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <div className="space-y-6">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-mono bg-accent/10 border border-accent/20 text-accent">
              <span className="w-1.5 h-1.5 rounded-full bg-accent animate-pulse" /> Local-Evaluation Feature Flag Engine
            </div>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-white leading-tight">
              Ship dark. <br />
              Release gradually. <br />
              <span className="text-accent">Roll back in a second.</span>
            </h1>
            <p className="text-text-2 text-sm sm:text-base max-w-lg leading-relaxed">
              Switchyard decouples code deployment from feature release. Manage boolean flags, multivariate remote config, ordered targeting rules, and deterministic SHA-256 percentage rollouts with zero network latency.
            </p>
            <div className="flex items-center gap-3 pt-2">
              <Link to="/signup">
                <Button variant="primary" size="md" className="gap-2">
                  <span>Start Free</span>
                  <ArrowRight size={14} />
                </Button>
              </Link>
              <a href="http://localhost:3001" target="_blank" rel="noreferrer">
                <Button variant="secondary" size="md">
                  View Demo Store
                </Button>
              </a>
            </div>
          </div>

          {/* Interactive Code Preview */}
          <div className="bg-bg-1 border border-border rounded-xl p-5 shadow-2xl space-y-3 font-mono text-xs">
            <div className="flex items-center justify-between border-b border-border pb-3 text-text-3">
              <div className="flex items-center gap-2">
                <Terminal size={14} className="text-accent" />
                <span>sdk-evaluation.ts</span>
              </div>
              <span className="text-[11px] text-emerald-400">● 0ms evaluation</span>
            </div>
            <pre className="text-text-2 overflow-x-auto leading-relaxed">
              <code>{`import { SwitchyardClient } from '@switchyard/sdk-node';

const client = new SwitchyardClient({
  apiKey: process.env.SWITCHYARD_SERVER_KEY,
  pollIntervalMs: 5000,
});

await client.waitForReady();

// Evaluates in-memory from cached ETag snapshot
const showNewCheckout = client.isEnabled('new-checkout', {
  key: user.id,
  plan: user.plan,
  country: user.country,
});

if (showNewCheckout) {
  return renderFastCheckout();
}`}</code>
            </pre>
            <div className="pt-2 border-t border-border/60 flex items-center justify-between text-[11px] text-text-3">
              <span>SHA-256 Deterministic Bucketing</span>
              <span className="text-accent">Versioned Concurrency (409)</span>
            </div>
          </div>
        </div>

        {/* 3 Value Pillars */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-20">
          <div className="bg-bg-1 border border-border rounded-lg p-5 space-y-2">
            <div className="w-8 h-8 rounded bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
              <Zap size={16} />
            </div>
            <h3 className="font-semibold text-sm text-text-1">Deterministic Bucketing</h3>
            <p className="text-xs text-text-2 leading-normal">
              Stable cohort assignment via SHA-256. Ramping from 10% to 50% guarantees users already in the rollout never get displaced.
            </p>
          </div>

          <div className="bg-bg-1 border border-border rounded-lg p-5 space-y-2">
            <div className="w-8 h-8 rounded bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <ShieldCheck size={16} />
            </div>
            <h3 className="font-semibold text-sm text-text-1">Optimistic Concurrency & Audit</h3>
            <p className="text-xs text-text-2 leading-normal">
              Every change commits versioned state, an immutable revision snapshot, and an append-only audit trail inside a single Postgres transaction.
            </p>
          </div>

          <div className="bg-bg-1 border border-border rounded-lg p-5 space-y-2">
            <div className="w-8 h-8 rounded bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-400">
              <GitBranch size={16} />
            </div>
            <h3 className="font-semibold text-sm text-text-1">Environment Isolation</h3>
            <p className="text-xs text-text-2 leading-normal">
              Development, staging, and production run independently with separate API keys, kill switches, and per-environment rule configurations.
            </p>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-border py-6 px-6 text-center text-xs text-text-3">
        Switchyard &copy; 2026. Built with React, Node.js, PostgreSQL, and strict TypeScript.
      </footer>
    </div>
  );
};
