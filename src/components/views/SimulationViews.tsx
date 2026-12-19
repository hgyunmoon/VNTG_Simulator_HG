import React, { useEffect, useState } from 'react';
import { Copy, Download, Lock, Plus, Save, Trash2, Unlock } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import { arrayToCsv, downloadTextFile } from '../../engine/csvUtils';
import { AllocationDriverType, CostBasisMode, MarginMode, OverheadMode, SLALevelName, Scenario } from '../../types/domain';
import { formatCurrency, formatFTE, formatMH, formatPercent, formatSignedDelta, getUnitLabel } from '../../utils/formatters';
import { MasterOnlyNotice } from '../common/MasterOnlyNotice';

// ==========================================
// 05.01 계열사·시스템별 서비스 Scoping
// ==========================================
export const SimulationScopingView: React.FC = () => {
  const { db, filters, activeScenario, activeSimulation, upsertScenario, setActiveMenu } = useSimulator();

  const baseServices = db.services.filter((s) => s.category === '기본 제공');
  const specServices = db.services.filter(
    (s) =>
      s.category === '특화 서비스' &&
      (filters.companyId === 'ALL' ||
        s.companyIds.includes('ALL') ||
        s.companyIds.includes(filters.companyId))
  );
  const addServices = db.services.filter((s) => s.category === '추가 요청');

  const toggleId = (list: string[], id: string) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const updateField = (patch: Partial<Scenario>) => {
    upsertScenario({ ...activeScenario, ...patch }, false);
  };

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">05.01 계열사·시스템별 서비스 Scoping (Simulation Scope)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            시나리오별 기본 제공 서비스, SLA Level, 계열사 특화 서비스, 선택·추가 요청 서비스(일회성·SI성 SM관리 포함) 포함 여부를 선택하면 대가가 실시간 재계산됩니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActiveMenu('05.03')}
          className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
        >
          대가 시뮬레이션 결과 보기 →
        </button>
      </div>

      {activeSimulation.companySummaries.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="서비스 Scoping 시뮬레이션" />
      )}

      {/* Scenario Metadata & Live KPI Strip */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 grid grid-cols-1 md:grid-cols-5 gap-3 text-[12px]">
        <label className="block md:col-span-2">
          <span className="text-[#4E607A] font-medium">시나리오명</span>
          <input
            type="text"
            value={activeScenario.name}
            onChange={(e) => updateField({ name: e.target.value })}
            className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] font-semibold"
          />
        </label>
        <label className="block">
          <span className="text-[#4E607A] font-medium">적용 SLA Level</span>
          <select
            value={activeScenario.slaLevel}
            onChange={(e) => updateField({ slaLevel: e.target.value as SLALevelName })}
            aria-label="적용 SLA Level"
            className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white font-semibold text-[#00338D]"
          >
            <option value="Basic">Basic (9x5 표준)</option>
            <option value="Standard">Standard (14x6 야간)</option>
            <option value="Premium">Premium (24x7 상시)</option>
          </select>
        </label>
        <label className="block">
          <span className="text-[#4E607A] font-medium">계약기간 (개월)</span>
          <input
            type="number"
            min={1}
            max={60}
            value={activeScenario.contractMonths}
            onChange={(e) => updateField({ contractMonths: Math.max(1, Number(e.target.value)) })}
            className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
          />
        </label>
        <div className="bg-[#F3F7FC] border border-[#B8CDE8] rounded-[2px] px-3 py-1.5 flex flex-col justify-center">
          <span className="text-[11px] text-[#4E607A]">실시간 월 정기 계약대가</span>
          <span className="text-[15px] font-bold text-[#00338D] tabular-nums">
            {formatCurrency(activeSimulation.totals.monthlyRecurringPrice, filters.unit, true)}
          </span>
        </div>
      </div>

      {/* Excluded Cost Distinction Notice */}
      {activeSimulation.totals.excludedAllocatedReduction > 0 && (
        <div className="bg-[#F7F9FC] border border-[#D6DEE8] rounded-[3px] px-3.5 py-2 text-[12px] flex flex-wrap items-center justify-between gap-2">
          <span className="text-[#24344D]">
            <strong>서비스 제외에 따른 원가 구분:</strong> 배부원가 감소액{' '}
            <strong className="tabular-nums">{formatCurrency(activeSimulation.totals.excludedAllocatedReduction, filters.unit, true)}</strong> 중
            실제 회피가능 원가 절감액은{' '}
            <strong className="text-[#0E7C47] tabular-nums">{formatCurrency(activeSimulation.totals.excludedAvoidableSavings, filters.unit, true)}</strong>
            이며, 잔여 고정 간접비는 기존 Pool 내 유지됩니다.
          </span>
        </div>
      )}

      {/* 3-Column Service Scoping Selector */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        {/* Base Services */}
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3">
          <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2 mb-2.5">
            <h2 className="text-[13px] font-semibold text-[#0F1E36]">1. 기본 제공 서비스 ({activeScenario.selectedBaseServiceIds.length}/{baseServices.length})</h2>
            <span className="text-[11px] text-[#4E607A]">기본 선택</span>
          </div>
          <div className="space-y-2">
            {baseServices.map((svc) => {
              const checked = activeScenario.selectedBaseServiceIds.includes(svc.id);
              return (
                <label key={svc.id} className="flex items-start gap-2 p-2 border border-[#ECF1F7] rounded-[2px] hover:bg-[#F3F7FC] cursor-pointer text-[12px]">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const nextSel = toggleId(activeScenario.selectedBaseServiceIds, svc.id);
                      const nextExcl = checked
                        ? [...activeScenario.excludedServiceIds, svc.id]
                        : activeScenario.excludedServiceIds.filter((x) => x !== svc.id);
                      updateField({ selectedBaseServiceIds: nextSel, excludedServiceIds: nextExcl });
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-[#0F1E36]">{svc.name}</div>
                    <div className="text-[11px] text-[#4E607A]">{svc.description}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Specialized Services */}
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3">
          <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2 mb-2.5">
            <h2 className="text-[13px] font-semibold text-[#0F1E36]">2. 계열사 특화 서비스 ({activeScenario.selectedSpecializedServiceIds.length}/{specServices.length})</h2>
            <div className="flex gap-2 text-[11px]">
              <button type="button" onClick={() => updateField({ selectedSpecializedServiceIds: specServices.map((s) => s.id), excludedServiceIds: activeScenario.excludedServiceIds.filter((id) => !specServices.some((s) => s.id === id)) })} className="text-[#00338D] hover:underline">전체선택</button>
              <button type="button" onClick={() => updateField({ selectedSpecializedServiceIds: [], excludedServiceIds: Array.from(new Set([...activeScenario.excludedServiceIds, ...specServices.map((s) => s.id)])) })} className="text-[#4E607A] hover:underline">전체제외</button>
            </div>
          </div>
          <div className="space-y-2">
            {specServices.map((svc) => {
              const checked = activeScenario.selectedSpecializedServiceIds.includes(svc.id);
              return (
                <label key={svc.id} className="flex items-start gap-2 p-2 border border-[#ECF1F7] rounded-[2px] hover:bg-[#F3F7FC] cursor-pointer text-[12px]">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => {
                      const nextSel = toggleId(activeScenario.selectedSpecializedServiceIds, svc.id);
                      const nextExcl = checked
                        ? [...activeScenario.excludedServiceIds, svc.id]
                        : activeScenario.excludedServiceIds.filter((x) => x !== svc.id);
                      updateField({ selectedSpecializedServiceIds: nextSel, excludedServiceIds: nextExcl });
                    }}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-semibold text-[#0F1E36]">{svc.name}</div>
                    <div className="text-[11px] text-[#4E607A]">{svc.description}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* Additional Services */}
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3">
          <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2 mb-2.5">
            <h2 className="text-[13px] font-semibold text-[#0F1E36]">3. 선택·추가 요청 서비스 ({activeScenario.selectedAdditionalServiceIds.length}/{addServices.length})</h2>
            <span className="text-[11px] text-[#4E607A]">일회성·변동 대가</span>
          </div>
          <div className="space-y-2">
            {addServices.map((svc) => {
              const checked = activeScenario.selectedAdditionalServiceIds.includes(svc.id);
              return (
                <label key={svc.id} className="flex items-start gap-2 p-2 border border-[#ECF1F7] rounded-[2px] hover:bg-[#F3F7FC] cursor-pointer text-[12px]">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      updateField({ selectedAdditionalServiceIds: toggleId(activeScenario.selectedAdditionalServiceIds, svc.id) })
                    }
                    className="mt-0.5"
                  />
                  <div className="flex-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#0F1E36]">{svc.name}</span>
                      <span className="text-[11px] font-mono text-[#00338D] tabular-nums">
                        {formatCurrency(svc.unitPrice, filters.unit)}/{svc.billingUnit}
                      </span>
                    </div>
                    <div className="text-[11px] text-[#4E607A]">{svc.description}</div>
                  </div>
                </label>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 05.02 업무량 및 운영조건 설정
// ==========================================
export const SimulationParametersView: React.FC = () => {
  const { db, filters, activeScenario, activeSimulation, upsertScenario, notify, setActiveMenu } = useSimulator();
  const p = activeScenario.parameters;

  const updateParam = <K extends keyof typeof p>(key: K, val: (typeof p)[K]) => {
    if (key === 'targetMarginRate' && (Number(val) >= 1 || Number(val) < 0)) {
      notify('목표 이익률은 0% 이상 100% 미만이어야 합니다.', 'error');
      return;
    }
    if (typeof val === 'number' && val < 0) {
      notify('업무량·원가·비율 파라미터는 음수를 입력할 수 없습니다.', 'error');
      return;
    }
    upsertScenario(
      {
        ...activeScenario,
        parameters: { ...p, [key]: val },
      },
      false
    );
  };

  const aiCandidates = db.activities.filter((a) => a.aiApplicable);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">05.02 업무량 및 운영조건 설정 (Workload, AI &amp; Financial Parameters)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            기본/예상 SR 건수, 최소 유지인력, AI 생산성 개선 및 AI 비용 회수율(0~100%, 5%p 단위), 공통관리비 배부방식, 목표 이익률을 설정합니다.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-[12px] tabular-nums">
            월 정기대가: <strong className="text-[#00338D]">{formatCurrency(activeSimulation.totals.monthlyRecurringPrice, filters.unit, true)}</strong>
          </div>
          <button
            type="button"
            onClick={() => setActiveMenu('05.03')}
            className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]"
          >
            시뮬레이션 결과 확인 →
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-[12px]">
        {/* Panel 1: SR & Operating Conditions */}
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[#0F1E36] border-b border-[#E4EBF3] pb-2">
            1. SR 업무량 및 운영조건
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[#4E607A]">기본 제공 SR (월 건수)</span>
              <input type="number" min={0} value={p.baseSRCount} onChange={(e) => updateParam('baseSRCount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">예상 SR 발생 (월 건수)</span>
              <input type="number" min={0} value={p.expectedSRCount} onChange={(e) => updateParam('expectedSRCount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">단순 SR 구성 비율 (%)</span>
              <input type="number" min={0} max={100} value={Math.round(p.simpleSRRatio * 100)} onChange={(e) => updateParam('simpleSRRatio', Math.min(1, Math.max(0, Number(e.target.value) / 100)))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">단순 / 복합 표준공수 (MH)</span>
              <div className="mt-1 flex gap-1">
                <input type="number" step="0.1" min={0} value={p.simpleSRMH} onChange={(e) => updateParam('simpleSRMH', Number(e.target.value))} className="w-1/2 px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
                <input type="number" step="0.1" min={0} value={p.complexSRMH} onChange={(e) => updateParam('complexSRMH', Number(e.target.value))} className="w-1/2 px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
              </div>
            </label>
            <label className="block">
              <span className="text-[#4E607A]">일 운영시간 (h)</span>
              <input type="number" min={1} max={24} value={p.operatingHoursPerDay} onChange={(e) => updateParam('operatingHoursPerDay', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">최소 유지인력 (FTE)</span>
              <input type="number" step="0.5" min={0} value={p.minMaintainedFTE} onChange={(e) => updateParam('minMaintainedFTE', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums font-semibold text-[#00338D]" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">예상 추가 Report (건/월)</span>
              <input type="number" min={0} value={p.extraReportCount} onChange={(e) => updateParam('extraReportCount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">대량 데이터 추출 (건/월)</span>
              <input type="number" min={0} value={p.extraDataExtractCount} onChange={(e) => updateParam('extraDataExtractCount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">신규 I/F 연결 개발 (건/월)</span>
              <input type="number" min={0} value={p.extraNewInterfaceCount} onChange={(e) => updateParam('extraNewInterfaceCount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">화면·기능 개선 (건/월)</span>
              <input type="number" min={0} value={p.extraFeatureImproveCount ?? 0} onChange={(e) => updateParam('extraFeatureImproveCount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
          </div>
        </div>

        {/* Panel 2: AI Productivity */}
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[#0F1E36] border-b border-[#E4EBF3] pb-2">
            2. AI 생산성 개선 및 AI 비용 회수율 설정
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[#4E607A]">AI 생산성 개선율 (%)</span>
              <input type="number" min={0} max={60} value={Math.round(p.aiProductivityRate * 100)} onChange={(e) => updateParam('aiProductivityRate', Math.min(0.6, Math.max(0, Number(e.target.value) / 100)))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#4E607A]">AI 비용 회수율 (% · 5%p)</span>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                value={Math.round((p.aiRecoveryRate ?? 0) * 100)}
                onChange={(e) => updateParam('aiRecoveryRate', Math.min(1, Math.max(0, Number(e.target.value) / 100)))}
                className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums font-semibold text-[#00338D]"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[#4E607A]">추가 AI Tool·라이선스 월 비용 (원)</span>
              <input type="number" step={100000} min={0} value={p.aiToolMonthlyCost} onChange={(e) => updateParam('aiToolMonthlyCost', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="flex items-center gap-2 col-span-2 text-[11.5px] text-[#24344D]">
              <input
                type="checkbox"
                checked={p.useCostingAiCost}
                onChange={(e) => updateParam('useCostingAiCost', e.target.checked)}
              />
              <span>01.04·03 원가산정 AI 비용({formatCurrency(activeSimulation.totals.costingAiToolCost, filters.unit, true)}) 자동 연계</span>
            </label>
            <label className="flex items-center gap-2 col-span-2 text-[11.5px] text-[#24344D]">
              <input
                type="checkbox"
                checked={Boolean(p.aiRecoveryIncludedInToBe)}
                onChange={(e) => updateParam('aiRecoveryIncludedInToBe', e.target.checked)}
              />
              <span>To-Be 월 정기 계약대가에 AI 회수액(A_C) 기포함 (V10 이중반영 방지)</span>
            </label>
          </div>
          <div>
            <div className="text-[#4E607A] mb-1.5">AI 적용 대상 Activity 선택</div>
            <div className="max-h-[150px] overflow-y-auto border border-[#E4EBF3] rounded-[2px] p-2 space-y-1">
              {aiCandidates.map((act) => {
                const checked = p.aiAppliedActivityIds.includes(act.id);
                return (
                  <label key={act.id} className="flex items-center gap-2 text-[11.5px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? p.aiAppliedActivityIds.filter((id) => id !== act.id)
                          : [...p.aiAppliedActivityIds, act.id];
                        updateParam('aiAppliedActivityIds', next);
                      }}
                    />
                    <span>{act.id} {act.name}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Panel 3: Corporate Overhead & Margin */}
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[#0F1E36] border-b border-[#E4EBF3] pb-2">
            3. 공통관리비·배부기준·목표 이익률
          </h2>
          <label className="block">
            <span className="text-[#4E607A] font-medium">공통관리비 적용 방식 (단일 선택, 중복 가산 방지)</span>
            <select value={p.overheadMode} onChange={(e) => updateParam('overheadMode', e.target.value as OverheadMode)} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white">
              <option value="pool">실제 공통관리비 Pool 배부 (03.02 기준)</option>
              <option value="rate">서비스 운영원가 대비 일정 비율(%)</option>
              <option value="fixed">계열사별 지정 정액</option>
            </select>
          </label>
          {p.overheadMode === 'rate' && (
            <label className="block">
              <span className="text-[#4E607A]">공통관리비율 (%)</span>
              <input type="number" min={0} max={50} step="0.5" value={Number((p.overheadRate * 100).toFixed(1))} onChange={(e) => updateParam('overheadRate', Number(e.target.value) / 100)} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
          )}
          {p.overheadMode === 'fixed' && (
            <label className="block">
              <span className="text-[#4E607A]">월 지정 공통관리비 (원)</span>
              <input type="number" min={0} step={500000} value={p.overheadFixedAmount} onChange={(e) => updateParam('overheadFixedAmount', Number(e.target.value))} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
          )}
          <label className="block">
            <span className="text-[#4E607A] font-medium">간접비 통합 배부 기준 (Driver)</span>
            <select
              value={p.indirectAllocationDriver}
              onChange={(e) => updateParam('indirectAllocationDriver', e.target.value as '원가항목 기본값' | AllocationDriverType)}
              className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
            >
              <option value="원가항목 기본값">원가항목별 기본 배부 기준 유지</option>
              <option value="실제 수행공수">실제 수행공수 일괄 적용</option>
              <option value="표준공수 환산 업무량">표준공수 환산 업무량 일괄 적용</option>
              <option value="SR 처리 건수">SR 처리 건수 일괄 적용</option>
              <option value="관리 시스템 수">관리 시스템 수 일괄 적용</option>
              <option value="Interface 수">Interface 수 일괄 적용</option>
              <option value="사용자 수">사용자 수 일괄 적용</option>
              <option value="라이선스 사용량">라이선스 사용량 일괄 적용</option>
              <option value="직접원가 비중">직접원가 비중 일괄 적용</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-[#4E607A] font-medium">이익 산정 방식</span>
              <select value={p.marginMode} onChange={(e) => updateParam('marginMode', e.target.value as MarginMode)} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white">
                <option value="margin">목표 이익률 (총원가/(1-r))</option>
                <option value="markup">원가 가산율 (총원가×(1+r))</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#4E607A] font-medium">목표 이익률/가산율 (%)</span>
              <input type="number" min={0} max={95} step="0.5" value={Number((p.targetMarginRate * 100).toFixed(1))} onChange={(e) => updateParam('targetMarginRate', Number(e.target.value) / 100)} className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums font-semibold text-[#00338D]" />
            </label>
          </div>
          <label className="block">
            <span className="text-[#4E607A] font-medium">적용 원가 산정 기준</span>
            <select value={p.costBasisMode} onChange={(e) => updateParam('costBasisMode', e.target.value as CostBasisMode)} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white">
              <option value="hybrid">Hybrid 절충 기준 (기본)</option>
              <option value="topdown">Top-down 실투입 배부원가</option>
              <option value="bottomup">Bottom-up 표준공수 원가</option>
            </select>
          </label>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 05.03 서비스별 대가 시뮬레이션
// ==========================================
export const PricingSimulationView: React.FC = () => {
  const { db, filters, setFilters, activeScenario, activeSimulation, activeAiBenefit, setActiveMenu, saveScenarioSnapshot, upsertScenario, notify } = useSimulator();
  const t = activeSimulation.totals;
  const p = activeScenario.parameters;

  const updateParam = <K extends keyof typeof p>(key: K, val: (typeof p)[K]) => {
    if (key === 'targetMarginRate' && (Number(val) >= 1 || Number(val) < 0)) {
      notify('목표 이익률/가산율은 0% 이상 100% 미만이어야 합니다.', 'error');
      return;
    }
    if (typeof val === 'number' && val < 0) {
      notify('수치 파라미터는 음수를 입력할 수 없습니다.', 'error');
      return;
    }
    upsertScenario(
      {
        ...activeScenario,
        parameters: { ...p, [key]: val },
      },
      false
    );
  };

  const handleExport = () => {
    const csv = arrayToCsv(
      activeSimulation.serviceBreakdowns.map((s) => ({
        serviceId: s.serviceId,
        serviceName: s.serviceName,
        category: s.category,
        requiredFTE: s.requiredFTE.toFixed(2),
        laborCost: s.laborCost,
        operatingCost: s.operatingCost,
        toolCost: s.toolCost,
        allocatedCost: s.allocatedCost,
        totalCost: s.totalCost,
        toBePrice: s.toBePrice,
      })),
      [
        { key: 'serviceId', header: 'Service ID' },
        { key: 'serviceName', header: '서비스명' },
        { key: 'category', header: '카테고리' },
        { key: 'requiredFTE', header: '필요 FTE' },
        { key: 'laborCost', header: '인력원가(원)' },
        { key: 'operatingCost', header: '운영비(원)' },
        { key: 'toolCost', header: 'Tool비용(원)' },
        { key: 'allocatedCost', header: '공통관리비(원)' },
        { key: 'totalCost', header: '총원가(원)' },
        { key: 'toBePrice', header: '월 계약대가(원)' },
      ]
    );
    downloadTextFile(`05_03_서비스별대가시뮬레이션_${activeScenario.id}.csv`, csv);
    notify('서비스별 대가 시뮬레이션 결과를 CSV로 내보냈습니다.', 'success');
  };

  return (
    <div className="space-y-3">
      {/* Header & 3-Case Switcher */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[15px] font-semibold text-[#0F1E36]">05.03 서비스별 대가 시뮬레이션 (Service-Based Pricing &amp; AI Cost Recovery)</h1>
            <p className="text-[11.5px] text-[#4E607A]">
              3종 시나리오 Case 전환 및 독립변수(SLA·Mark-up·FTE·SR·배부방식·AI 비용 회수율) 조작을 통해 서비스별 대가와 AI 회수·재무영향을 실시간 산정합니다.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV Export</span>
            </button>
            <button
              type="button"
              onClick={() => saveScenarioSnapshot(activeScenario.id)}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
            >
              <Save className="w-3.5 h-3.5" />
              <span>시나리오 Snapshot 확정 저장</span>
            </button>
          </div>
        </div>

        {/* Scenario 3-Case Selector Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#E4EBF3]">
          <span className="text-[11.5px] font-semibold text-[#24344D] mr-1">시나리오 Case:</span>
          {db.scenarios.map((scn) => {
            const isSel = scn.id === activeScenario.id;
            return (
              <button
                key={scn.id}
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, scenarioId: scn.id }))}
                className={`px-3 py-1.5 text-[12px] rounded-[2px] border transition-colors ${
                  isSel
                    ? 'bg-[#00338D] border-[#00338D] text-white font-semibold'
                    : 'bg-white border-[#B8C4D4] text-[#24344D] hover:bg-[#EEF2F7]'
                }`}
              >
                {scn.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Integrated Independent Variable Control Panel */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4EBF3] pb-1.5">
          <h2 className="text-[12.5px] font-semibold text-[#001D4A]">
            통합 독립변수 제어 패널 (Independent Variables — 변경 시 원가·배부·대가 즉시 재계산)
          </h2>
          <span className="text-[11px] text-[#4E607A]">{activeScenario.description}</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-[11.5px]">
          <label className="block">
            <span className="text-[#4E607A] font-medium">적용 SLA Level</span>
            <select
              value={activeScenario.slaLevel}
              onChange={(e) => upsertScenario({ ...activeScenario, slaLevel: e.target.value as SLALevelName }, false)}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] bg-white font-semibold text-[#00338D]"
            >
              <option value="Basic">Basic (9x5)</option>
              <option value="Standard">Standard (14x6)</option>
              <option value="Premium">Premium (24x7)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">이익 산정 방식</span>
            <select
              value={p.marginMode}
              onChange={(e) => updateParam('marginMode', e.target.value as MarginMode)}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] bg-white"
            >
              <option value="margin">목표 이익률 (Margin)</option>
              <option value="markup">원가 가산율 (Mark-up)</option>
            </select>
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">{p.marginMode === 'margin' ? '목표 이익률 (%)' : '원가 Mark-up (%)'}</span>
            <input
              type="number"
              min={0}
              max={95}
              step={0.5}
              value={Number((p.targetMarginRate * 100).toFixed(1))}
              onChange={(e) => updateParam('targetMarginRate', Math.min(0.95, Math.max(0, Number(e.target.value) / 100)))}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums font-semibold text-[#00338D]"
            />
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">최소 유지인력 (FTE)</span>
            <input
              type="number"
              min={0}
              max={40}
              step={0.5}
              value={p.minMaintainedFTE}
              onChange={(e) => updateParam('minMaintainedFTE', Math.max(0, Number(e.target.value)))}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums font-semibold"
            />
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">적용 원가 산정 기준</span>
            <select
              value={p.costBasisMode}
              onChange={(e) => updateParam('costBasisMode', e.target.value as CostBasisMode)}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] bg-white"
            >
              <option value="hybrid">Hybrid 절충 (기본)</option>
              <option value="topdown">Top-down 실투입</option>
              <option value="bottomup">Bottom-up 표준공수</option>
            </select>
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">기본 / 예상 SR (건)</span>
            <div className="mt-1 flex gap-1">
              <input
                type="number"
                min={0}
                title="기본 제공 SR 건수"
                value={p.baseSRCount}
                onChange={(e) => updateParam('baseSRCount', Math.max(0, Number(e.target.value)))}
                className="w-1/2 px-1.5 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
              <input
                type="number"
                min={0}
                title="예상 월 SR 발생 건수"
                value={p.expectedSRCount}
                onChange={(e) => updateParam('expectedSRCount', Math.max(0, Number(e.target.value)))}
                className="w-1/2 px-1.5 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </div>
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">공통관리비 배부방식</span>
            <select
              value={p.overheadMode}
              onChange={(e) => updateParam('overheadMode', e.target.value as OverheadMode)}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] bg-white"
            >
              <option value="pool">실제 Pool 배부</option>
              <option value="rate">운영원가 비율(%)</option>
              <option value="fixed">지정 정액</option>
            </select>
          </label>

          {p.overheadMode === 'rate' ? (
            <label className="block">
              <span className="text-[#4E607A] font-medium">공통관리비율 (%)</span>
              <input
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={Number((p.overheadRate * 100).toFixed(1))}
                onChange={(e) => updateParam('overheadRate', Math.max(0, Number(e.target.value) / 100))}
                className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
          ) : p.overheadMode === 'fixed' ? (
            <label className="block">
              <span className="text-[#4E607A] font-medium">공통관리비 정액 (원)</span>
              <input
                type="number"
                min={0}
                step={500000}
                value={p.overheadFixedAmount}
                onChange={(e) => updateParam('overheadFixedAmount', Math.max(0, Number(e.target.value)))}
                className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
          ) : (
            <label className="block">
              <span className="text-[#4E607A] font-medium">간접비 통합 배부 기준</span>
              <select
                value={p.indirectAllocationDriver}
                onChange={(e) => updateParam('indirectAllocationDriver', e.target.value as '원가항목 기본값' | AllocationDriverType)}
                className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] bg-white"
              >
                <option value="원가항목 기본값">원가항목 기본값</option>
                <option value="실제 수행공수">실제 수행공수</option>
                <option value="표준공수 환산 업무량">표준공수 환산 업무량</option>
                <option value="SR 처리 건수">SR 처리 건수</option>
                <option value="관리 시스템 수">관리 시스템 수</option>
                <option value="Interface 수">Interface 수</option>
                <option value="사용자 수">사용자 수</option>
                <option value="라이선스 사용량">라이선스 사용량</option>
                <option value="직접원가 비중">직접원가 비중</option>
              </select>
            </label>
          )}

          {p.overheadMode !== 'pool' && (
            <label className="block">
              <span className="text-[#4E607A] font-medium">간접비 통합 배부 기준</span>
              <select
                value={p.indirectAllocationDriver}
                onChange={(e) => updateParam('indirectAllocationDriver', e.target.value as '원가항목 기본값' | AllocationDriverType)}
                className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] bg-white"
              >
                <option value="원가항목 기본값">원가항목 기본값</option>
                <option value="실제 수행공수">실제 수행공수</option>
                <option value="표준공수 환산 업무량">표준공수 환산 업무량</option>
                <option value="SR 처리 건수">SR 처리 건수</option>
                <option value="관리 시스템 수">관리 시스템 수</option>
                <option value="Interface 수">Interface 수</option>
                <option value="사용자 수">사용자 수</option>
                <option value="라이선스 사용량">라이선스 사용량</option>
                <option value="직접원가 비중">직접원가 비중</option>
              </select>
            </label>
          )}

          <label className="block">
            <span className="text-[#4E607A] font-medium">선택 서비스(I/F·개선 건)</span>
            <div className="mt-1 flex gap-1">
              <input
                type="number"
                min={0}
                title="신규 I/F 연결 개발 (월 건수)"
                aria-label="신규 I/F 연결 개발 건수"
                value={p.extraNewInterfaceCount}
                onChange={(e) => updateParam('extraNewInterfaceCount', Math.max(0, Number(e.target.value)))}
                className="w-1/2 px-1.5 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
              <input
                type="number"
                min={0}
                title="화면·기능 개선 (월 건수)"
                aria-label="화면·기능 개선 건수"
                value={p.extraFeatureImproveCount ?? 0}
                onChange={(e) => updateParam('extraFeatureImproveCount', Math.max(0, Number(e.target.value)))}
                className="w-1/2 px-1.5 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </div>
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">AI 생산성 개선율 (%)</span>
            <input
              type="number"
              min={0}
              max={60}
              step={1}
              value={Math.round(p.aiProductivityRate * 100)}
              onChange={(e) => updateParam('aiProductivityRate', Math.min(0.6, Math.max(0, Number(e.target.value) / 100)))}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums font-semibold text-[#0E7C47]"
            />
          </label>

          <label className="block">
            <span className="text-[#4E607A] font-medium">추가 AI 월 투입비용 (원)</span>
            <input
              type="number"
              min={0}
              step={500000}
              value={p.aiToolMonthlyCost}
              onChange={(e) => updateParam('aiToolMonthlyCost', Math.max(0, Number(e.target.value)))}
              className="mt-1 w-full px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
            />
          </label>

          <label className="flex items-center gap-1.5 pt-4 cursor-pointer">
            <input
              type="checkbox"
              checked={p.useCostingAiCost}
              onChange={(e) => updateParam('useCostingAiCost', e.target.checked)}
            />
            <span className="text-[#24344D] font-medium">Claude·Gemini AI 비용 연계</span>
          </label>
        </div>
      </div>

      {activeSimulation.companySummaries.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="서비스별 대가 시뮬레이션" />
      )}

      {/* Left Cost Breakdown + Right Service Breakdown Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left Panel */}
        <div className="lg:col-span-4 bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-3 text-[12px]">
          <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2">
            <span className="font-semibold text-[#0F1E36]">대가 산정 조건 요약</span>
            <span className="text-[11px] text-[#4E607A]">{activeScenario.isLocked ? 'Snapshot 확정됨' : '실시간 시뮬레이션'}</span>
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between"><span className="text-[#4E607A]">적용 SLA Level</span><strong>{activeScenario.slaLevel}</strong></div>
            <div className="flex justify-between"><span className="text-[#4E607A]">기본 / 예상 SR</span><strong className="tabular-nums">{p.baseSRCount} / {p.expectedSRCount}건</strong></div>
            <div className="flex justify-between"><span className="text-[#4E607A]">특화 서비스 선택</span><strong>{activeScenario.selectedSpecializedServiceIds.length}개</strong></div>
            <div className="flex justify-between"><span className="text-[#4E607A]">필요 / 최소유지 FTE</span><strong className="tabular-nums">{formatFTE(t.toBeRequiredFTE)} / {formatFTE(t.toBeMaintainedFTE)} FTE</strong></div>
            <div className="flex justify-between"><span className="text-[#4E607A]">AI 절감률 / 비용 회수율</span><strong className="tabular-nums">{formatPercent(p.aiProductivityRate)} / {Math.round(t.aiRecoveryRate * 100)}%</strong></div>
            <div className="flex justify-between"><span className="text-[#4E607A]">배부 기준 / 관리비</span><strong>{p.indirectAllocationDriver === '원가항목 기본값' ? '항목기본' : p.indirectAllocationDriver} · {p.overheadMode === 'pool' ? 'Pool' : p.overheadMode === 'rate' ? '비율' : '정액'}</strong></div>
          </div>

          {/* Cost Layer Waterfall Summary A~F */}
          <div className="border-t border-[#E4EBF3] pt-2.5 space-y-1 text-[11.5px]">
            <div className="font-semibold text-[#24344D] mb-1">원가 및 대가 구성 (월 기준, {getUnitLabel(filters.unit)})</div>
            <div className="flex justify-between"><span>A. 기본 제공 서비스 원가</span><span className="tabular-nums">{formatCurrency(t.baseServiceCost, filters.unit)}</span></div>
            <div className="flex justify-between"><span>B. SLA 증분원가</span><span className="tabular-nums">{formatCurrency(t.slaIncrementalCost, filters.unit)}</span></div>
            <div className="flex justify-between"><span>C. 계열사 특화 서비스 원가</span><span className="tabular-nums">{formatCurrency(t.specializedServiceCost, filters.unit)}</span></div>
            <div className="flex justify-between"><span>D-1. 일반 Tool·라이선스</span><span className="tabular-nums">{formatCurrency(t.generalToolCost, filters.unit)}</span></div>
            <div className="flex justify-between text-[#00338D]"><span>D-2. AI 비용 (01.04 AI항목+추가)</span><span className="tabular-nums">{formatCurrency(t.aiToolCost, filters.unit)}</span></div>
            <div className="flex justify-between text-[#0E7C47]"><span>(-) AI 실질 원가절감액</span><span className="tabular-nums">-{formatCurrency(t.aiAvoidableSavings, filters.unit)}</span></div>
            <div className="flex justify-between font-semibold border-t border-[#E4EBF3] pt-1"><span>총 서비스 운영원가</span><span className="tabular-nums">{formatCurrency(t.totalServiceOperatingCost, filters.unit)}</span></div>
            <div className="flex justify-between"><span>E. 전사 공통관리비</span><span className="tabular-nums">{formatCurrency(t.corporateOverheadCost, filters.unit)}</span></div>
            <div className="flex justify-between font-semibold border-t border-[#E4EBF3] pt-1"><span>총원가 (Total Cost)</span><span className="tabular-nums">{formatCurrency(t.totalCost, filters.unit)}</span></div>
            <div className="flex justify-between text-[#00338D]"><span>F. 목표 이익 (Target Margin)</span><span className="tabular-nums">{formatCurrency(t.targetProfit, filters.unit)}</span></div>
            <div className="flex justify-between font-bold text-[13px] text-[#00338D] border-t-2 border-[#B8C4D4] pt-1.5">
              <span>월 정기 계약대가</span>
              <span className="tabular-nums">{formatCurrency(t.monthlyRecurringPrice, filters.unit, true)}</span>
            </div>
          </div>
        </div>

        {/* Right Panel: Service Breakdown Table */}
        <div className="lg:col-span-8 bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
          <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between text-[12px]">
            <span className="font-semibold text-[#0F1E36]">서비스별 원가 및 계약대가 산정 내역 ({getUnitLabel(filters.unit)})</span>
            <span className="text-[11px] text-[#4E607A]">{db.companies.find((c) => c.id === filters.companyId)?.name || '전체 계열사'} 기준</span>
          </div>
          <div className="overflow-auto max-h-[450px]">
            <table className="w-full border-collapse text-[11.5px]">
              <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">서비스명</th>
                  <th className="px-2 py-2 text-left border-r border-[#DCE4EE]">구분</th>
                  <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">필요 FTE</th>
                  <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">인력원가</th>
                  <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">운영·Tool비</th>
                  <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">서비스 총원가</th>
                  <th className="px-2 py-2 text-right">산정 월 계약대가</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {activeSimulation.serviceBreakdowns.map((s) => (
                  <tr key={s.serviceId} className="hover:bg-[#F3F7FC]">
                    <td className="px-2.5 py-1.5 font-medium border-r border-[#ECF1F7]">{s.serviceName}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#ECF1F7] text-[11px] text-[#4E607A]">{s.category}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(s.requiredFTE)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.laborCost, filters.unit)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.operatingCost + s.toolCost, filters.unit)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.totalCost, filters.unit)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-[#00338D]">{formatCurrency(s.toBePrice, filters.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Dedicated AI Cost 4-Category Attribution & Recovery Rate Panel */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2.5 bg-[#F7F9FC] border-b border-[#D6DEE8] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-[13px] font-semibold text-[#001D4A]">
              AI 비용 4대 귀속분류 및 회수율 시뮬레이션 (01.04 · 05.06 통합 연동)
            </h2>
            <p className="text-[11px] text-[#4E607A]">
              계열사 효익(T·Q·E) 기반 분담 대신 01.04 원가항목의 AI 비용 4대 귀속분류(직접비·공통비 vs. VNTG 자체·미래투자 제외)와 회수율(0~100%, 5%p 단위, 초기 0%)을 기준으로 A_C·A_V를 산정합니다.
            </p>
          </div>
          <span className="text-[11px] font-semibold text-[#00338D] tabular-nums">
            회수율 {Math.round(t.aiRecoveryRate * 100)}% · A_C {formatCurrency(t.aiRecoveredAmountAC, filters.unit, true)} / 월
          </span>
        </div>

        {/* 5-Cell AI Recovery Metric Strip */}
        <div className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-[#DCE4EE] border-b border-[#D6DEE8]">
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-[#4E607A]">유지인력 반영 실질 절감 공수</div>
            <div className="text-[13.5px] font-semibold text-[#0E7C47] tabular-nums">
              {formatMH(t.aiAvoidableSavedMH)} ({formatFTE(t.aiAvoidableSavedFTE)} FTE)
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-[#4E607A]">전체 AI 비용 (A)</div>
            <div className="text-[13.5px] font-bold text-[#0F1E36] tabular-nums">
              {formatCurrency(t.aiToolCost, filters.unit, true)}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-[#4E607A]">계열사 부담 후보액 (A_eligible)</div>
            <div className="text-[13.5px] font-bold text-[#00338D] tabular-nums">
              {formatCurrency(t.aiEligibleCostMonthly, filters.unit, true)}
            </div>
            <div className="text-[10.5px] text-[#4E607A]">직접비 + 공통비 (자체·미래투자 제외)</div>
          </div>
          <div className="px-3.5 py-2.5 bg-[#F3F7FC]">
            <div className="text-[11px] text-[#4E607A]">계열사 AI 비용 회수액 (A_C)</div>
            <div className="text-[13.5px] font-bold text-[#00338D] tabular-nums">
              {formatCurrency(t.aiRecoveredAmountAC, filters.unit, true)}
            </div>
            <div className="text-[10.5px] text-[#4E607A]">
              {p.aiRecoveryIncludedInToBe ? 'To-Be 대가 기포함 (V10)' : 'To-Be 별도 청구(ΔBill_C)'}
            </div>
          </div>
          <div className="px-3.5 py-2.5">
            <div className="text-[11px] text-[#4E607A]">VNTG 순부담 AI 비용 (A_V)</div>
            <div className="text-[13.5px] font-bold text-[#C86A00] tabular-nums">
              {formatCurrency(t.vntgNetAiBurdenAV, filters.unit, true)}
            </div>
          </div>
        </div>

        {/* Recovery Rate Control & 4-Category Breakdown */}
        <div className="p-3.5 space-y-3">
          <div className="bg-[#F7F9FC] border border-[#DCE4EE] rounded-[2px] p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
              <div className="flex flex-wrap items-center gap-4">
                <span className="font-semibold text-[#00338D]">
                  계열사 회수액(A_C): <strong className="tabular-nums">{formatCurrency(t.aiRecoveredAmountAC, filters.unit, true)}</strong>
                </span>
                <span className="font-semibold text-[#001D4A]">
                  VNTG 순부담(A_V): <strong className="tabular-nums">{formatCurrency(t.vntgNetAiBurdenAV, filters.unit, true)}</strong>
                </span>
                <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#24344D] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(p.aiRecoveryIncludedInToBe)}
                    onChange={(e) => updateParam('aiRecoveryIncludedInToBe', e.target.checked)}
                  />
                  <span>To-Be 대가 내 A_C 기포함 (V10)</span>
                </label>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#4E607A]">AI 비용 회수율(% · 5%p):</span>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((p.aiRecoveryRate ?? 0) * 100)}
                  onChange={(e) => updateParam('aiRecoveryRate', Number(e.target.value) / 100)}
                  className="w-32 accent-[#00338D]"
                />
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((p.aiRecoveryRate ?? 0) * 100)}
                  onChange={(e) => updateParam('aiRecoveryRate', Math.min(1, Math.max(0, Number(e.target.value) / 100)))}
                  className="w-16 text-right px-1.5 py-0.5 border border-[#B8C4D4] rounded-[2px] tabular-nums bg-white"
                />
              </div>
            </div>
            <div className="w-full h-3 bg-[#E4EBF3] rounded-[2px] overflow-hidden flex">
              <div
                style={{ width: `${t.aiToolCost > 0 ? Math.round((t.aiRecoveredAmountAC / t.aiToolCost) * 100) : 0}%` }}
                className="bg-[#00338D] h-full transition-all"
                title={`계열사 회수 A_C`}
              />
              <div
                style={{ width: `${t.aiToolCost > 0 ? Math.round((t.vntgNetAiBurdenAV / t.aiToolCost) * 100) : 100}%` }}
                className="bg-[#001D4A] h-full transition-all"
                title={`VNTG 순부담 A_V`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-[12px]">
            <div className="border border-[#D6DEE8] rounded-[2px] overflow-hidden">
              <div className="px-3 py-2 bg-[#EEF2F7] border-b border-[#D6DEE8] flex items-center justify-between">
                <span className="font-semibold text-[#00338D]">계열사 부담 후보 항목 (A_eligible)</span>
                <strong className="text-[#00338D] tabular-nums">{formatCurrency(t.aiEligibleCostMonthly, filters.unit, true)} / 월</strong>
              </div>
              <div className="p-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#24344D]">1. 계열사 직접비 (A_direct)</span>
                  <strong className="tabular-nums">{formatCurrency(t.aiDirectCostMonthly, filters.unit)}</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#ECF1F7]">
                  <span className="text-[#24344D]">2. 계열사 공통비 (A_shared)</span>
                  <strong className="tabular-nums">{formatCurrency(t.aiSharedCostMonthly, filters.unit)}</strong>
                </div>
              </div>
            </div>

            <div className="border border-[#D6DEE8] rounded-[2px] overflow-hidden">
              <div className="px-3 py-2 bg-[#EEF2F7] border-b border-[#D6DEE8] flex items-center justify-between">
                <span className="font-semibold text-[#C86A00]">부담 후보 제외 항목 (V09 분리)</span>
                <strong className="text-[#C86A00] tabular-nums">
                  {formatCurrency(t.aiVntgOwnCostMonthly + t.aiFutureInvestCostMonthly, filters.unit, true)} / 월
                </strong>
              </div>
              <div className="p-3 space-y-2">
                <div className="flex justify-between">
                  <span className="text-[#24344D]">3. VNTG 자체비용 (A_vntg · 제외)</span>
                  <strong className="tabular-nums">{formatCurrency(t.aiVntgOwnCostMonthly, filters.unit)}</strong>
                </div>
                <div className="flex justify-between pt-2 border-t border-[#ECF1F7]">
                  <span className="text-[#24344D]">4. 미래 투자비용 (A_future · 제외)</span>
                  <strong className="tabular-nums">{formatCurrency(t.aiFutureInvestCostMonthly, filters.unit)}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Linked 05.06 Activity x Employee x Project AI Feasibility & Recovery Bridge */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11.5px]">
        <div className="space-y-0.5">
          <div className="font-semibold text-[#001D4A]">
            05.06 Activity×인력×프로젝트 AI 순절감·경제성·회수율 시뮬레이션 연계 요약
          </div>
          <div className="text-[#4E607A] tabular-nums">
            순절감 <strong className="text-[#0F1E36]">{formatMH(activeAiBenefit.totalNetSavedMH)}</strong> ·
            확정 Pool <strong className="text-[#00338D]">{formatMH(activeAiBenefit.totalConfirmedPoolMH)}</strong> ·
            VNTG 효익(B_V=P) <strong className="text-[#001D4A]">{formatCurrency(activeAiBenefit.vntgTotalBenefitBV, filters.unit)}</strong> ·
            경제성(N=B_V−A){' '}
            <strong className={activeAiBenefit.netFeasibilityN >= 0 ? 'text-[#0E7C47]' : 'text-[#B81D24]'}>
              {formatSignedDelta(activeAiBenefit.netFeasibilityN, filters.unit)} ({activeAiBenefit.feasibilityStatus})
            </strong> ·
            회수율 <strong className="text-[#00338D]">{Math.round(activeAiBenefit.recoveryRate * 100)}%</strong> ·
            VNTG 순재무영향(N_V){' '}
            <strong className={activeAiBenefit.vntgNetFinancialImpactNV >= 0 ? 'text-[#0E7C47]' : 'text-[#B81D24]'}>
              {formatSignedDelta(activeAiBenefit.vntgNetFinancialImpactNV, filters.unit)}
            </strong>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveMenu('05.06')}
          className="px-2.5 py-1.5 text-[11.5px] font-medium bg-[#F3F7FC] hover:bg-[#E2ECF8] text-[#00338D] border border-[#B8CDE8] rounded-[2px] whitespace-nowrap"
        >
          05.06 상세 시뮬레이션 열기 →
        </button>
      </div>

      {/* Bottom Summary Strip */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 divide-y md:divide-y-0 md:divide-x divide-[#DCE4EE]">
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">월 정기 계약대가</div>
          <div className="text-[14px] font-bold text-[#00338D] tabular-nums">{formatCurrency(t.monthlyRecurringPrice, filters.unit, true)}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">연간 정기 계약대가</div>
          <div className="text-[14px] font-semibold text-[#0F1E36] tabular-nums">{formatCurrency(t.annualRecurringPrice, filters.unit, true)}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">월 추가 요청 예상대가</div>
          <div className="text-[14px] font-semibold text-[#0F1E36] tabular-nums">{formatCurrency(t.monthlyAdditionalPrice, filters.unit, true)}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">연간 예상 총매출</div>
          <div className="text-[14px] font-bold text-[#001D4A] tabular-nums">{formatCurrency(t.annualTotalRevenue, filters.unit, true)}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">월 예상 총원가</div>
          <div className="text-[14px] font-semibold text-[#0F1E36] tabular-nums">{formatCurrency(t.totalCost, filters.unit, true)}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">월 예상 이익</div>
          <div className="text-[14px] font-semibold text-[#0E7C47] tabular-nums">{formatCurrency(t.expectedProfit, filters.unit, true)}</div>
        </div>
        <div className="px-3 py-2.5">
          <div className="text-[11px] text-[#4E607A]">예상 이익률</div>
          <div className="text-[14px] font-bold text-[#0E7C47] tabular-nums">{formatPercent(t.expectedMarginRate)}</div>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 05.04 As-Is vs. To-Be 대가 비교 및 증감 원인 분석 (Waterfall & Bar Chart)
// ==========================================
export const AsIsToBeComparisonView: React.FC = () => {
  const { filters, activeScenario, activeSimulation } = useSimulator();
  const t = activeSimulation.totals;
  const wf = activeSimulation.waterfallFactors;

  // Waterfall geometry calculation
  const wfBars = React.useMemo(() => {
    let running = 0;
    return wf.map((item) => {
      if (item.category === 'base') {
        running = item.amount;
        return { ...item, start: 0, end: item.amount };
      }
      if (item.category === 'total') {
        return { ...item, start: 0, end: item.amount };
      }
      const start = running;
      const end = running + item.amount;
      running = end;
      return { ...item, start, end };
    });
  }, [wf]);

  const maxChartVal = Math.max(
    1,
    ...wfBars.map((b) => Math.max(Math.abs(b.start), Math.abs(b.end)))
  ) * 1.15;

  const barMaxVal = Math.max(
    1,
    ...activeSimulation.companySummaries.map((c) => Math.max(c.asIsContractFee, c.monthlyRecurringPrice))
  ) * 1.15;

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">05.04 As-Is vs. To-Be 대가 비교 및 증감 원인 분석</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            시나리오 [{activeScenario.name}] 기준 현행 M/M 대가 대비 서비스 기반 전환 대가 증감 원인을 Waterfall 및 서비스별 Drill-down으로 분석합니다.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-[12px] tabular-nums">
          <span>
            AI 비용 회수율:{' '}
            <strong className="text-[#00338D]">
              {Math.round(t.aiRecoveryRate * 100)}% (A_C {formatCurrency(t.aiRecoveredAmountAC, filters.unit)} / A_V {formatCurrency(t.vntgNetAiBurdenAV, filters.unit)})
            </strong>
          </span>
          <span>
            월 정기 대가 증감:{' '}
            <strong className={t.priceDeltaMonthly >= 0 ? 'text-[#00338D]' : 'text-[#0E7C47]'}>
              {formatSignedDelta(t.priceDeltaMonthly, filters.unit)} ({t.priceDeltaPct >= 0 ? '+' : ''}{(t.priceDeltaPct * 100).toFixed(1)}%)
            </strong>
          </span>
        </div>
      </div>

      {activeSimulation.companySummaries.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="As-Is vs. To-Be 대가 비교" />
      )}

      {/* As-Is vs To-Be Executive Comparison Table */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">구분 ({getUnitLabel(filters.unit)})</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">계약 M/M · 필요 FTE</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 정기 계약대가</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">실제 청구 / 추가대가</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 운영 총원가</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 예상 이익</th>
                <th className="px-3 py-2 text-right">이익률</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              <tr>
                <td className="px-3 py-2 font-semibold border-r border-[#ECF1F7]">As-Is (현행 M/M 기반)</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">계약 {t.asIsContractMM.toFixed(1)} / 실투입 {t.asIsActualMM.toFixed(1)} M/M</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.asIsContractFee, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.asIsBilledAmount, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.asIsCost, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.asIsProfit, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{formatPercent(t.asIsMarginRate)}</td>
              </tr>
              <tr className="bg-[#F3F7FC]">
                <td className="px-3 py-2 font-semibold text-[#00338D] border-r border-[#ECF1F7]">To-Be (서비스 기반 대가)</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">필요 {formatFTE(t.toBeRequiredFTE)} / 유지 {formatFTE(t.toBeMaintainedFTE)} FTE</td>
                <td className="px-3 py-2 text-right tabular-nums font-bold text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(t.monthlyRecurringPrice, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">+{formatCurrency(t.monthlyAdditionalPrice, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.totalCost, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold text-[#0E7C47] border-r border-[#ECF1F7]">{formatCurrency(t.expectedProfit, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums font-semibold text-[#0E7C47]">{formatPercent(t.expectedMarginRate)}</td>
              </tr>
              <tr className="bg-[#EEF2F7] font-semibold">
                <td className="px-3 py-2 border-r border-[#DCE4EE]">증감 (To-Be − As-Is)</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#DCE4EE]">{(t.toBeMaintainedFTE - t.asIsActualMM).toFixed(2)}</td>
                <td className={`px-3 py-2 text-right tabular-nums border-r border-[#DCE4EE] ${t.priceDeltaMonthly >= 0 ? 'text-[#00338D]' : 'text-[#0E7C47]'}`}>
                  {formatSignedDelta(t.priceDeltaMonthly, filters.unit)} ({(t.priceDeltaPct * 100).toFixed(1)}%)
                </td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#DCE4EE]">—</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#DCE4EE]">{formatSignedDelta(t.totalCost - t.asIsCost, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums border-r border-[#DCE4EE]">{formatSignedDelta(t.expectedProfit - t.asIsProfit, filters.unit)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{((t.expectedMarginRate - t.asIsMarginRate) * 100).toFixed(1)}%p</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Charts Row: Waterfall + As-Is vs To-Be Bar Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Waterfall Chart */}
        <div className="lg:col-span-7 bg-white border border-[#D6DEE8] rounded-[3px] p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[13px] font-semibold text-[#0F1E36]">대가 증감 원인 Waterfall Chart (요인별 합계 = 최종 차액 100% 일치)</h2>
            <span className="text-[11px] text-[#4E607A]">{getUnitLabel(filters.unit)}</span>
          </div>
          <svg viewBox="0 0 700 280" className="w-full h-[260px] bg-[#F7F9FC] border border-[#ECF1F7]">
            {wfBars.map((b, idx) => {
              const count = Math.max(1, wfBars.length);
              const step = 676 / count;
              const colW = Math.min(64, step - 6);
              const x = 12 + idx * step + (step - colW) / 2;
              const centerX = x + colW / 2;
              const chartH = 180;
              const baseLineY = 212;
              const yTop = baseLineY - (Math.max(b.start, b.end) / maxChartVal) * chartH;
              const yBot = baseLineY - (Math.min(b.start, b.end) / maxChartVal) * chartH;
              const h = Math.max(3, yBot - yTop);
              const fill =
                b.category === 'base'
                  ? '#4E607A'
                  : b.category === 'total'
                    ? '#00338D'
                    : b.amount >= 0
                      ? '#C86A00'
                      : '#0E7C47';
              const valLabel =
                b.category === 'delta'
                  ? formatSignedDelta(b.amount, filters.unit)
                  : formatCurrency(b.amount, filters.unit);
              const line1 = b.shortLines?.[0] ?? b.label.split(' ')[0] ?? b.label;
              const line2 = b.shortLines?.[1] ?? b.label.split(' ').slice(1).join(' ');
              return (
                <g key={b.id}>
                  <rect x={x} y={yTop} width={colW} height={h} fill={fill} rx={1} />
                  <text x={centerX} y={yTop - 5} textAnchor="middle" fontSize={9.5} fill="#0F1E36" fontWeight={600}>
                    {valLabel}
                  </text>
                  <text x={centerX} y={230} textAnchor="middle" fontSize={9.5} fill="#24344D" fontWeight={500}>
                    {line1}
                  </text>
                  {line2 && (
                    <text x={centerX} y={243} textAnchor="middle" fontSize={9.5} fill="#4E607A">
                      {line2}
                    </text>
                  )}
                </g>
              );
            })}
            <line x1={12} y1={212} x2={688} y2={212} stroke="#B8C4D4" strokeWidth={1} />
          </svg>
        </div>

        {/* Company Comparison Bar Chart */}
        <div className="lg:col-span-5 bg-white border border-[#D6DEE8] rounded-[3px] p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-[13px] font-semibold text-[#0F1E36]">계열사별 As-Is vs. To-Be 월 계약대가</h2>
            <div className="flex items-center gap-3 text-[11px]">
              <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 bg-[#4E607A]" />As-Is</span>
              <span className="flex items-center gap-1"><span className="inline-block w-2.5 h-2.5 bg-[#00338D]" />To-Be</span>
            </div>
          </div>
          <svg viewBox="0 0 460 280" className="w-full h-[260px] bg-[#F7F9FC] border border-[#ECF1F7]">
            {activeSimulation.companySummaries.map((c, idx) => {
              const count = Math.max(1, activeSimulation.companySummaries.length);
              const slotW = 412 / count;
              const groupX = 24 + idx * slotW + Math.max(0, (slotW - 76) / 2);
              const baseLineY = 220;
              const chartH = 180;
              const hAsIs = (c.asIsContractFee / barMaxVal) * chartH;
              const hToBe = (c.monthlyRecurringPrice / barMaxVal) * chartH;
              return (
                <g key={c.companyId}>
                  <rect x={groupX} y={baseLineY - hAsIs} width={34} height={Math.max(2, hAsIs)} fill="#4E607A" />
                  <text x={groupX + 17} y={baseLineY - hAsIs - 4} textAnchor="middle" fontSize={9.5} fill="#24344D">
                    {formatCurrency(c.asIsContractFee, filters.unit)}
                  </text>
                  <rect x={groupX + 40} y={baseLineY - hToBe} width={34} height={Math.max(2, hToBe)} fill="#00338D" />
                  <text x={groupX + 57} y={baseLineY - hToBe - 4} textAnchor="middle" fontSize={9.5} fill="#00338D" fontWeight={600}>
                    {formatCurrency(c.monthlyRecurringPrice, filters.unit)}
                  </text>
                  <text x={groupX + 37} y={240} textAnchor="middle" fontSize={10.5} fill="#0F1E36" fontWeight={600}>
                    {c.companyName}
                  </text>
                </g>
              );
            })}
            <line x1={16} y1={220} x2={444} y2={220} stroke="#B8C4D4" strokeWidth={1} />
          </svg>
        </div>
      </div>

      {/* Service-level Price Delta Drill-down */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="font-semibold text-[#0F1E36]">서비스 단위 대가 증감 상세 (Drill-down)</span>
          <span className="text-[11px] text-[#C86A00] font-medium">
            ※ As-Is 서비스별 대가는 실제 계약상 서비스별 대가가 아니며, Activity 원가 비중으로 재구성한 분석용 배부금액입니다.
          </span>
        </div>
        <div className="overflow-x-auto max-h-[340px]">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">서비스명</th>
                <th className="px-2 py-1.5 text-left border-r border-[#DCE4EE]">구분</th>
                <th className="px-2 py-1.5 text-right border-r border-[#DCE4EE]">필요 FTE</th>
                <th className="px-2 py-1.5 text-right border-r border-[#DCE4EE]">To-Be 원가</th>
                <th className="px-2 py-1.5 text-right border-r border-[#DCE4EE]">분석용 As-Is 배부대가</th>
                <th className="px-2 py-1.5 text-right border-r border-[#DCE4EE]">To-Be 산정 대가</th>
                <th className="px-2 py-1.5 text-right">서비스별 증감액</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {activeSimulation.serviceBreakdowns.map((s) => {
                const diff = s.toBePrice - s.allocatedAsIsPrice;
                return (
                  <tr key={s.serviceId} className="hover:bg-[#F3F7FC]">
                    <td className="px-2.5 py-1.5 font-medium border-r border-[#ECF1F7]">{s.serviceName}</td>
                    <td className="px-2 py-1.5 border-r border-[#ECF1F7] text-[#4E607A]">{s.category}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(s.requiredFTE)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.totalCost, filters.unit)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-[#4E607A] border-r border-[#ECF1F7]">{formatCurrency(s.allocatedAsIsPrice, filters.unit)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(s.toBePrice, filters.unit)}</td>
                    <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${diff >= 0 ? 'text-[#00338D]' : 'text-[#0E7C47]'}`}>
                      {formatSignedDelta(diff, filters.unit)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 05.05 시나리오별 수익성 비교
// ==========================================
export const ScenarioComparisonView: React.FC = () => {
  const {
    db,
    filters,
    setFilters,
    scenarioResultsMap,
    cloneScenario,
    saveScenarioSnapshot,
    deleteScenario,
    upsertScenario,
    setActiveMenu,
  } = useSimulator();
  const [selectedIds, setSelectedIds] = useState<string[]>(db.scenarios.map((s) => s.id));

  useEffect(() => {
    setSelectedIds((prev) => {
      const validPrev = prev.filter((id) => db.scenarios.some((s) => s.id === id));
      return validPrev.length > 0 ? validPrev : db.scenarios.map((s) => s.id);
    });
  }, [db.scenarios]);

  const comparedScenarios = db.scenarios.filter((s) => selectedIds.includes(s.id));

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">05.05 시나리오별 수익성 비교 (Multi-Scenario Profitability &amp; Snapshot)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            3대 서비스 Case(기본 / 기본+특화 / 기본+특화+선택) 및 복제 시나리오의 수익성·AI 절감 공수·AI 비용 회수율(A_C / A_V)을 나란히 비교합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => cloneScenario(filters.scenarioId)}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>현재 시나리오 복제·신규 생성</span>
        </button>
      </div>

      {/* Scenario Selector Checkboxes */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2 flex flex-wrap items-center gap-3 text-[12px]">
        <span className="font-semibold text-[#24344D]">비교 대상 선택:</span>
        {db.scenarios.map((scn) => {
          const checked = selectedIds.includes(scn.id);
          return (
            <label key={scn.id} className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  setSelectedIds((prev) =>
                    checked ? prev.filter((id) => id !== scn.id) : [...prev, scn.id]
                  )
                }
              />
              <span className={scn.id === filters.scenarioId ? 'font-semibold text-[#00338D]' : ''}>
                {scn.name} ({scn.slaLevel})
              </span>
            </label>
          );
        })}
      </div>

      {/* Multi-Scenario Matrix */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE] min-w-[200px]">시나리오명 / 상태</th>
                <th className="px-2 py-2 text-center border-r border-[#DCE4EE]">SLA</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">기본SR / 특화</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">필요 / 유지 FTE</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">AI 절감 공수</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">AI 비용 (A)</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">AI 회수율 (A_C / A_V)</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">월 총원가</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">월 정기 계약대가</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">연간 예상 총매출</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">월 예상 이익</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">이익률</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">As-Is 대비</th>
                <th className="px-2 py-2 text-center">작업</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {comparedScenarios.map((scn) => {
                const res = scenarioResultsMap[scn.id];
                if (!res) return null;
                const t = res.totals;
                const isActive = scn.id === filters.scenarioId;
                return (
                  <tr key={scn.id} className={isActive ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'}>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7]">
                      <button
                        type="button"
                        onClick={() => {
                          setFilters((prev) => ({ ...prev, scenarioId: scn.id }));
                          setActiveMenu('05.03');
                        }}
                        className="text-left font-semibold text-[#00338D] hover:underline"
                      >
                        {scn.name}
                      </button>
                      <div className="text-[10.5px] text-[#4E607A]">
                        {scn.isLocked ? 'Snapshot 확정됨 (과거 기준 보존)' : '실시간 연동'} · {scn.description.slice(0, 34)}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-center font-medium border-r border-[#ECF1F7]">{scn.slaLevel}</td>
                    <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {scn.parameters.baseSRCount}건 / {scn.selectedSpecializedServiceIds.length}종
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {formatFTE(t.toBeRequiredFTE)} / {formatFTE(t.toBeMaintainedFTE)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#0E7C47] border-r border-[#ECF1F7]">
                      {t.aiAvoidableSavedMH > 0 ? `${formatMH(t.aiAvoidableSavedMH)} (${formatFTE(t.aiAvoidableSavedFTE)})` : '—'}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {formatCurrency(t.aiToolCost, filters.unit)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {Math.round(t.aiRecoveryRate * 100)}% ({formatCurrency(t.aiRecoveredAmountAC, filters.unit)} / {formatCurrency(t.vntgNetAiBurdenAV, filters.unit)})
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.totalCost, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums font-bold text-[#00338D] border-r border-[#ECF1F7]">
                      {formatCurrency(t.monthlyRecurringPrice, filters.unit)}
                    </td>
                    <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(t.annualTotalRevenue, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#0E7C47] font-semibold border-r border-[#ECF1F7]">{formatCurrency(t.expectedProfit, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums font-semibold text-[#0E7C47] border-r border-[#ECF1F7]">{formatPercent(t.expectedMarginRate)}</td>
                    <td className={`px-2 py-2 text-right tabular-nums font-semibold border-r border-[#ECF1F7] ${t.priceDeltaPct >= 0 ? 'text-[#00338D]' : 'text-[#0E7C47]'}`}>
                      {t.priceDeltaPct >= 0 ? '+' : ''}{(t.priceDeltaPct * 100).toFixed(1)}%
                    </td>
                    <td className="px-2 py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          title="Snapshot 확정/해제"
                          onClick={() => {
                            if (scn.isLocked) {
                              upsertScenario({ ...scn, isLocked: false }, false);
                            } else {
                              saveScenarioSnapshot(scn.id);
                            }
                          }}
                          className="p-1 text-[#00338D] hover:bg-[#D8E6F5] rounded-[2px]"
                        >
                          {scn.isLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="시나리오 복제"
                          onClick={() => cloneScenario(scn.id)}
                          className="p-1 text-[#24344D] hover:bg-[#E4EBF3] rounded-[2px]"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="시나리오 삭제"
                          onClick={() => deleteScenario(scn.id)}
                          className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
