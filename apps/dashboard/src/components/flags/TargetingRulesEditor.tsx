import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react';
import type { FlagVariant } from '@switchyard/eval-core';
import type { ClauseOperator, DraftClause, DraftTargetingRule, SegmentRecord } from '../../lib/types.js';
import { Button } from '../ui/Button.js';

export type ClauseValueType = 'string' | 'number' | 'boolean';

export interface TargetingRulesEditorProps {
  rules: DraftTargetingRule[];
  variants: FlagVariant[];
  segments: SegmentRecord[];
  onChange: (nextRules: DraftTargetingRule[]) => void;
}

function inferValueType(values: unknown[]): ClauseValueType {
  if (values.length === 0) return 'string';
  const first = values[0];
  if (typeof first === 'boolean') return 'boolean';
  if (typeof first === 'number') return 'number';
  return 'string';
}

function parseTypedScalar(raw: string, valueType: ClauseValueType): string | number | boolean {
  if (valueType === 'boolean') return raw === 'true';
  if (valueType === 'number') {
    const trimmed = raw.trim();
    if (trimmed === '') return '';
    const num = Number(trimmed);
    return Number.isFinite(num) ? num : trimmed;
  }
  return raw;
}

const STRING_ONLY_OPS: ClauseOperator[] = ['contains', 'startsWith', 'endsWith'];
const NUMERIC_ONLY_OPS: ClauseOperator[] = ['gt', 'gte', 'lt', 'lte'];
const MULTI_VALUE_OPS: ClauseOperator[] = ['in', 'notIn'];

export const TargetingRulesEditor: React.FC<TargetingRulesEditorProps> = ({
  rules,
  variants,
  segments,
  onChange,
}) => {
  const [pendingMultiInputs, setPendingMultiInputs] = useState<Record<string, string>>({});
  const [typeOverrides, setTypeOverrides] = useState<Record<string, ClauseValueType>>({});

  const clauseKey = (ruleIdx: number, clauseIdx: number) => `${ruleIdx}:${clauseIdx}`;

  const getValueType = (ruleIdx: number, clauseIdx: number, clause: DraftClause): ClauseValueType => {
    if (NUMERIC_ONLY_OPS.includes(clause.operator)) return 'number';
    if (clause.operator === 'exists') return 'boolean';
    if (STRING_ONLY_OPS.includes(clause.operator)) return 'string';
    return typeOverrides[clauseKey(ruleIdx, clauseIdx)] ?? inferValueType(clause.values);
  };

  const handleAddRule = () => {
    const newRule: DraftTargetingRule = {
      id: `rule_${Date.now()}`,
      name: `Rule ${rules.length + 1}`,
      enabled: true,
      clauses: [{ attribute: 'email', operator: 'endsWith', values: ['@company.com'] }],
      serve: { type: 'variant', variant: variants[0]?.key || 'true' },
    };
    onChange([...rules, newRule]);
  };

  const handleRemoveRule = (ruleIndex: number) => {
    onChange(rules.filter((_, i) => i !== ruleIndex));
  };

  const handleMoveRule = (ruleIndex: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? ruleIndex - 1 : ruleIndex + 1;
    if (targetIndex < 0 || targetIndex >= rules.length) return;
    const next = [...rules];
    const current = next[ruleIndex]!;
    next[ruleIndex] = next[targetIndex]!;
    next[targetIndex] = current;
    onChange(next);
  };

  const updateRule = (ruleIdx: number, updater: (rule: DraftTargetingRule) => DraftTargetingRule) => {
    onChange(rules.map((r, idx) => (idx === ruleIdx ? updater(r) : r)));
  };

  const updateClause = (ruleIdx: number, clauseIdx: number, updater: (clause: DraftClause) => DraftClause) => {
    updateRule(ruleIdx, (rule) => ({
      ...rule,
      clauses: rule.clauses.map((c, idx) => (idx === clauseIdx ? updater(c) : c)),
    }));
  };

  const handleAddClause = (ruleIdx: number) => {
    updateRule(ruleIdx, (rule) => ({
      ...rule,
      clauses: [...rule.clauses, { attribute: 'plan', operator: 'eq', values: ['pro'] }],
    }));
  };

  const handleRemoveClause = (ruleIdx: number, clauseIdx: number) => {
    updateRule(ruleIdx, (rule) => ({
      ...rule,
      clauses: rule.clauses.filter((_, idx) => idx !== clauseIdx),
    }));
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold text-text-1">Ordered Targeting Rules</h2>
          <p className="text-[11px] text-text-3">Evaluated top-to-bottom; first matching rule wins.</p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={handleAddRule} className="gap-1">
          <Plus size={13} aria-hidden="true" /> Add Rule
        </Button>
      </div>

      {rules.length === 0 ? (
        <div className="p-6 bg-bg-1 border border-border rounded-lg text-center text-xs text-text-3">
          No targeting rules defined. All requests evaluate the default fallthrough policy below.
        </div>
      ) : (
        <div className="space-y-3">
          {rules.map((rule, ruleIdx) => (
            <div key={rule.id} className="bg-bg-1 border border-border rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 bg-bg-2/50 border-b border-border flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span className="px-1.5 py-0.5 rounded bg-bg-1 text-accent font-mono text-[10px] border border-border">
                    #{ruleIdx + 1}
                  </span>
                  <input
                    type="text"
                    aria-label={`Rule ${ruleIdx + 1} name`}
                    value={rule.name || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateRule(ruleIdx, (r) => ({ ...r, name: val }));
                    }}
                    className="bg-transparent text-xs font-semibold text-text-1 focus:outline-none border-b border-transparent focus:border-accent flex-1 min-w-0"
                    placeholder="Rule description"
                  />
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleMoveRule(ruleIdx, 'up')}
                    disabled={ruleIdx === 0}
                    className="p-1 rounded text-text-3 hover:text-text-1 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-label={`Move rule ${ruleIdx + 1} up`}
                  >
                    <ChevronUp size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveRule(ruleIdx, 'down')}
                    disabled={ruleIdx === rules.length - 1}
                    className="p-1 rounded text-text-3 hover:text-text-1 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-label={`Move rule ${ruleIdx + 1} down`}
                  >
                    <ChevronDown size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveRule(ruleIdx)}
                    className="p-1 rounded text-text-3 hover:text-danger ml-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    aria-label={`Remove rule ${ruleIdx + 1}`}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="p-4 space-y-3">
                {rule.clauses.map((clause, clauseIdx) => {
                  const keyId = clauseKey(ruleIdx, clauseIdx);
                  const isSegmentOp = clause.operator === 'segmentMatch' || clause.operator === 'segmentNotMatch';
                  const isMultiOp = MULTI_VALUE_OPS.includes(clause.operator);
                  const valueType = getValueType(ruleIdx, clauseIdx, clause);
                  const supportsTypeSelector =
                    clause.operator === 'eq' || clause.operator === 'neq' || isMultiOp;

                  return (
                    <div key={clauseIdx} className="space-y-1.5">
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 text-xs">
                        {isSegmentOp ? (
                          <span className="w-full sm:w-1/4 h-7 px-2 bg-bg-2/70 border border-border rounded font-mono text-text-3 flex items-center">
                            segment
                          </span>
                        ) : (
                          <input
                            type="text"
                            aria-label={`Rule ${ruleIdx + 1} clause ${clauseIdx + 1} attribute`}
                            value={clause.attribute}
                            onChange={(e) => {
                              const attr = e.target.value;
                              updateClause(ruleIdx, clauseIdx, (c) => ({ ...c, attribute: attr }));
                            }}
                            placeholder="attribute (e.g. age, plan)"
                            className="w-full sm:w-1/4 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          />
                        )}

                        <select
                          aria-label={`Rule ${ruleIdx + 1} clause ${clauseIdx + 1} operator`}
                          value={clause.operator}
                          onChange={(e) => {
                            const op = e.target.value as ClauseOperator;
                            updateClause(ruleIdx, clauseIdx, (c) => {
                              if (op === 'segmentMatch' || op === 'segmentNotMatch') {
                                return {
                                  ...c,
                                  operator: op,
                                  attribute: 'segment',
                                  values: segments[0] ? [segments[0].key] : [],
                                };
                              }
                              if (op === 'exists') {
                                return { ...c, operator: op, values: [true] };
                              }
                              if (NUMERIC_ONLY_OPS.includes(op)) {
                                const firstNum = Number(c.values[0]);
                                return { ...c, operator: op, values: [Number.isFinite(firstNum) ? firstNum : 0] };
                              }
                              if (STRING_ONLY_OPS.includes(op)) {
                                return { ...c, operator: op, values: [String(c.values[0] ?? '')] };
                              }
                              return { ...c, operator: op };
                            });
                          }}
                          className="h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-2 text-[11px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                        >
                          <option value="eq">is (eq)</option>
                          <option value="neq">is not (neq)</option>
                          <option value="in">is one of (in)</option>
                          <option value="notIn">is not one of (notIn)</option>
                          <option value="contains">contains</option>
                          <option value="startsWith">starts with</option>
                          <option value="endsWith">ends with</option>
                          <option value="gt">&gt;</option>
                          <option value="gte">&gt;=</option>
                          <option value="lt">&lt;</option>
                          <option value="lte">&lt;=</option>
                          <option value="exists">exists</option>
                          <option value="segmentMatch">in segment</option>
                          <option value="segmentNotMatch">not in segment</option>
                        </select>

                        {supportsTypeSelector && (
                          <select
                            aria-label={`Rule ${ruleIdx + 1} clause ${clauseIdx + 1} value type`}
                            value={valueType}
                            onChange={(e) => {
                              const nextType = e.target.value as ClauseValueType;
                              setTypeOverrides((prev) => ({ ...prev, [keyId]: nextType }));
                              updateClause(ruleIdx, clauseIdx, (c) => ({
                                ...c,
                                values:
                                  c.values.length > 0
                                    ? c.values.map((v) =>
                                        nextType === 'boolean'
                                          ? v === true || v === 'true'
                                          : nextType === 'number'
                                          ? Number.isFinite(Number(v))
                                            ? Number(v)
                                            : 0
                                          : String(v)
                                      )
                                    : nextType === 'boolean'
                                    ? [true]
                                    : nextType === 'number'
                                    ? [0]
                                    : [''],
                              }));
                            }}
                            className="h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-2 text-[11px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            <option value="string">string</option>
                            <option value="number">number</option>
                            <option value="boolean">boolean</option>
                          </select>
                        )}

                        {isSegmentOp ? (
                          <select
                            aria-label={`Rule ${ruleIdx + 1} clause ${clauseIdx + 1} segment`}
                            value={String(clause.values?.[0] ?? '')}
                            onChange={(e) => {
                              const segKey = e.target.value;
                              updateClause(ruleIdx, clauseIdx, (c) => ({ ...c, values: segKey ? [segKey] : [] }));
                            }}
                            className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            <option value="">Select a segment...</option>
                            {segments.map((s) => (
                              <option key={s.key} value={s.key}>
                                {s.name} ({s.key})
                              </option>
                            ))}
                          </select>
                        ) : clause.operator === 'exists' || (valueType === 'boolean' && !isMultiOp) ? (
                          <select
                            aria-label={`Rule ${ruleIdx + 1} clause ${clauseIdx + 1} boolean value`}
                            value={clause.values[0] === false ? 'false' : 'true'}
                            onChange={(e) => {
                              const boolVal = e.target.value === 'true';
                              updateClause(ruleIdx, clauseIdx, (c) => ({ ...c, values: [boolVal] }));
                            }}
                            className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            <option value="true">true</option>
                            <option value="false">false</option>
                          </select>
                        ) : isMultiOp ? (
                          <div className="flex-1 flex items-center gap-1.5">
                            {valueType === 'boolean' ? (
                              <select
                                aria-label={`Add boolean value to rule ${ruleIdx + 1} clause ${clauseIdx + 1}`}
                                value={pendingMultiInputs[keyId] ?? 'true'}
                                onChange={(e) => setPendingMultiInputs((prev) => ({ ...prev, [keyId]: e.target.value }))}
                                className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1"
                              >
                                <option value="true">true</option>
                                <option value="false">false</option>
                              </select>
                            ) : (
                              <input
                                type={valueType === 'number' ? 'number' : 'text'}
                                step={valueType === 'number' ? 'any' : undefined}
                                aria-label={`Add value to rule ${ruleIdx + 1} clause ${clauseIdx + 1}`}
                                value={pendingMultiInputs[keyId] ?? ''}
                                onChange={(e) => setPendingMultiInputs((prev) => ({ ...prev, [keyId]: e.target.value }))}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const raw = (pendingMultiInputs[keyId] ?? '').trim();
                                    if (!raw) return;
                                    const typed = parseTypedScalar(raw, valueType);
                                    if (valueType === 'number' && typeof typed !== 'number') return;
                                    if (!clause.values.includes(typed)) {
                                      updateClause(ruleIdx, clauseIdx, (c) => ({ ...c, values: [...c.values, typed] }));
                                    }
                                    setPendingMultiInputs((prev) => ({ ...prev, [keyId]: '' }));
                                  }
                                }}
                                placeholder={`Add ${valueType} value...`}
                                className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                              />
                            )}
                            <Button
                              type="button"
                              variant="secondary"
                              size="sm"
                              onClick={() => {
                                const raw =
                                  valueType === 'boolean'
                                    ? (pendingMultiInputs[keyId] ?? 'true')
                                    : (pendingMultiInputs[keyId] ?? '').trim();
                                if (!raw) return;
                                const typed = parseTypedScalar(raw, valueType);
                                if (valueType === 'number' && typeof typed !== 'number') return;
                                if (!clause.values.includes(typed)) {
                                  updateClause(ruleIdx, clauseIdx, (c) => ({ ...c, values: [...c.values, typed] }));
                                }
                                if (valueType !== 'boolean') {
                                  setPendingMultiInputs((prev) => ({ ...prev, [keyId]: '' }));
                                }
                              }}
                            >
                              Add
                            </Button>
                          </div>
                        ) : (
                          <input
                            type={valueType === 'number' ? 'number' : 'text'}
                            step={valueType === 'number' ? 'any' : undefined}
                            aria-label={`Rule ${ruleIdx + 1} clause ${clauseIdx + 1} value`}
                            value={clause.values[0] !== undefined ? String(clause.values[0]) : ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              const typed = parseTypedScalar(raw, valueType);
                              updateClause(ruleIdx, clauseIdx, (c) => ({ ...c, values: [typed] }));
                            }}
                            placeholder={valueType === 'number' ? 'e.g. 30' : 'exact value (commas preserved)'}
                            className="flex-1 h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          />
                        )}

                        {rule.clauses.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveClause(ruleIdx, clauseIdx)}
                            aria-label={`Remove clause ${clauseIdx + 1}`}
                            className="p-1 text-text-3 hover:text-danger rounded focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                          >
                            <Trash2 size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      {isMultiOp && (
                        <div className="flex flex-wrap gap-1.5 pl-1">
                          {clause.values.length === 0 ? (
                            <span className="text-[11px] font-mono text-warning">Add at least one value</span>
                          ) : (
                            clause.values.map((val, valIdx) => (
                              <span
                                key={`${valIdx}:${String(val)}`}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-bg-2 border border-border font-mono text-[11px] text-text-1"
                              >
                                <span className="text-text-3 text-[9px] uppercase">{typeof val}:</span>
                                <span>{JSON.stringify(val)}</span>
                                <button
                                  type="button"
                                  aria-label={`Remove value ${String(val)}`}
                                  onClick={() =>
                                    updateClause(ruleIdx, clauseIdx, (c) => ({
                                      ...c,
                                      values: c.values.filter((_, i) => i !== valIdx),
                                    }))
                                  }
                                  className="text-text-3 hover:text-danger focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded"
                                >
                                  <X size={11} aria-hidden="true" />
                                </button>
                              </span>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <div className="flex items-center justify-between pt-2.5 border-t border-border text-xs">
                  <div className="flex items-center gap-3">
                    <span className="text-text-3 font-mono text-[11px]">SERVE VARIANT</span>
                    <button
                      type="button"
                      onClick={() => handleAddClause(ruleIdx)}
                      className="text-[11px] font-mono text-accent hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded"
                    >
                      + AND Clause
                    </button>
                  </div>
                  <select
                    aria-label={`Rule ${ruleIdx + 1} serve variant`}
                    value={rule.serve.type === 'variant' ? rule.serve.variant : ''}
                    onChange={(e) => {
                      const variantKey = e.target.value;
                      updateRule(ruleIdx, (r) => ({ ...r, serve: { type: 'variant', variant: variantKey } }));
                    }}
                    className="h-7 px-2 bg-bg-2 border border-border rounded font-mono text-text-1 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                  >
                    {variants.map((v) => (
                      <option key={v.key} value={v.key}>
                        {v.key}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
