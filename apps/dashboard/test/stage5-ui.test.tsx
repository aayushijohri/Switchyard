// @vitest-environment jsdom
import React, { useState } from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { RolloutEditor } from '../src/components/flags/RolloutEditor.js';
import { TargetingRulesEditor } from '../src/components/flags/TargetingRulesEditor.js';
import { Modal } from '../src/components/ui/Modal.js';
import { QueryErrorState } from '../src/components/ui/QueryState.js';
import type { DraftTargetingRule } from '../src/lib/types.js';

describe('Stage 5 UI — Accessibility, Error States, Typed Targeting & Rollout Editors (Items S, T, U)', () => {
  afterEach(() => {
    cleanup();
  });

  it('RolloutEditor preserves fractional percentages and avoids in-place state mutation', () => {
    const initialFallthrough = {
      type: 'rollout' as const,
      bucketBy: 'key',
      variations: [
        { variant: 'a', weight: 1234 },
        { variant: 'b', weight: 8766 },
      ],
    };
    const snapshotBefore = structuredClone(initialFallthrough);
    const onChange = vi.fn();

    render(
      <RolloutEditor
        fallthrough={initialFallthrough}
        variants={[
          { key: 'a', value: 'A' },
          { key: 'b', value: 'B' },
        ]}
        onChange={onChange}
      />
    );

    const inputA = screen.getByLabelText('a rollout percentage') as HTMLInputElement;
    expect(inputA.value).toBe('12.34');

    fireEvent.change(inputA, { target: { value: '25.75' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    const nextArg = onChange.mock.calls[0]![0];
    expect(nextArg.variations[0].weight).toBe(2575);
    expect(nextArg.variations[1].weight).toBe(8766);
    // Original object remained completely unmutated
    expect(initialFallthrough).toEqual(snapshotBefore);
  });

  it('TargetingRulesEditor preserves typed numeric/boolean/string values without comma splitting', () => {
    const initialRules: DraftTargetingRule[] = [
      {
        id: 'r1',
        name: 'Typed rule',
        enabled: true,
        clauses: [{ attribute: 'age', operator: 'eq', values: [30] }],
        serve: { type: 'variant', variant: 'true' },
      },
    ];
    const snapshotBefore = structuredClone(initialRules);

    const Wrapper: React.FC = () => {
      const [rules, setRules] = useState(initialRules);
      return (
        <div>
          <TargetingRulesEditor
            rules={rules}
            variants={[
              { key: 'true', value: true },
              { key: 'false', value: false },
            ]}
            segments={[]}
            onChange={setRules}
          />
          <pre data-testid="serialized">{JSON.stringify(rules[0]!.clauses[0]!.values)}</pre>
        </div>
      );
    };

    render(<Wrapper />);
    expect(screen.getByTestId('serialized').textContent).toBe('[30]');

    const valueInput = screen.getByLabelText('Rule 1 clause 1 value');
    fireEvent.change(valueInput, { target: { value: '42' } });
    expect(screen.getByTestId('serialized').textContent).toBe('[42]');

    // Switching value type to string preserves literal commas in eq
    const typeSelect = screen.getByLabelText('Rule 1 clause 1 value type');
    fireEvent.change(typeSelect, { target: { value: 'string' } });
    fireEvent.change(screen.getByLabelText('Rule 1 clause 1 value'), {
      target: { value: 'hello, world' },
    });
    expect(screen.getByTestId('serialized').textContent).toBe('["hello, world"]');

    // Switching value type to boolean yields boolean value and supports explicit true/false toggle
    fireEvent.change(typeSelect, { target: { value: 'boolean' } });
    expect(screen.getByTestId('serialized').textContent).toBe('[false]');
    fireEvent.change(screen.getByLabelText('Rule 1 clause 1 boolean value'), {
      target: { value: 'true' },
    });
    expect(screen.getByTestId('serialized').textContent).toBe('[true]');
    expect(initialRules).toEqual(snapshotBefore);
  });

  it('Modal traps focus inside dialog, handles Escape, and restores focus on close', () => {
    const ModalHarness: React.FC = () => {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Open Dialog
          </button>
          <Modal isOpen={open} onClose={() => setOpen(false)} title="Accessible Modal">
            <input aria-label="First field" />
            <button type="button" onClick={() => setOpen(false)}>
              Confirm
            </button>
          </Modal>
        </div>
      );
    };

    render(<ModalHarness />);
    const trigger = screen.getByRole('button', { name: 'Open Dialog' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    const closeBtn = screen.getByRole('button', { name: 'Close modal' });
    const confirmBtn = screen.getByRole('button', { name: 'Confirm' });
    expect(document.activeElement).toBe(closeBtn);

    // Tabbing from last element wraps to first element inside dialog
    confirmBtn.focus();
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    // Pressing Escape closes modal and restores focus back to trigger
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('QueryErrorState displays API error message and invokes retry handler', () => {
    const onRetry = vi.fn();
    render(<QueryErrorState error={new Error('HTTP 503 Gateway Timeout')} onRetry={onRetry} />);

    expect(screen.getByRole('alert').textContent).toContain('HTTP 503 Gateway Timeout');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
