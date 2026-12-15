import React from 'react';
import { LandingNav } from '../components/landing/LandingNav.js';
import { HeroSection } from '../components/landing/HeroSection.js';
import { CapabilitiesAndShowcase } from '../components/landing/CapabilitiesAndShowcase.js';
import { ProofAndWorkflow } from '../components/landing/ProofAndWorkflow.js';
import { ResourcesAndFooter } from '../components/landing/ResourcesAndFooter.js';

export const LandingPage: React.FC = () => {
  return (
    <div className="min-h-screen overflow-x-hidden bg-[#0B0C0E] text-[#F2F4F7] font-sans selection:bg-[#F59E0B] selection:text-[#0B0C0E]">
      <LandingNav />
      <HeroSection />
      <CapabilitiesAndShowcase />
      <ProofAndWorkflow />
      <ResourcesAndFooter />
    </div>
  );
};

export default LandingPage;
