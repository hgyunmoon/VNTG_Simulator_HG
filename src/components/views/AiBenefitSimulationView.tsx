import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import {
  createDefaultAiBenefitModel,
  distributeActivitySavingsByWorkloads,
  getEmployeeHourlyRates,
  getMeasurementBasisUnit,
} from '../../engine/aiBenefitEngine';
import { arrayToCsv, downloadTextFile } from '../../engine/csvUtils';
import {
  ActivityMeasurementUnit,
  AiAnalysisUnitItem,
  AiBenefitModelConfig,
  AiCostClassification,
  AiReadinessGrade,
  DataMeasurementStatus,
  EmployeeActivityMapping,
  EmployeeProjectAssignment,
} from '../../types/domain';
import { formatCurrency, formatFTE, formatMH, formatPercent, formatSignedDelta } from '../../utils/formatters';

const MEASUREMENT_UNITS: ActivityMeasurementUnit[] = [
  '장애건',
  '수정건',
  '기능',
  '점검회차',
  '운영시간',
  '운영월',
  '대응건',
  'SR건',
  '보고회차',
  '추출건',
];

const READINESS_GRADES: AiReadinessGrade[] = ['상', '중', '하', '적용 불가'];
const DATA_STATUS_OPTIONS: DataMeasurementStatus[] = ['실측', '시뮬레이션 가정', '데이터 미확보'];
const AI_COST_CLASSIFICATIONS: AiCostClassification[] = [
  '계열사 직접비',
  '계열사 공통비',
  'VNTG 자체비용',
  '미래 투자비용',
];

export const AiBenefitSimulationView: React.FC = () => {
  const {
    db,
    filters,
    setFilters,
    activeScenario,
    activeAiBenefit: sim,
    updateAiBenefitModel,
    setActiveMenu,
    notify,
  } = useSimulator();

  const [domainFilter, setDomainFilter] = useState<'ALL' | 'SM' | 'SI'>('ALL');
  const [periodMode, setPeriodMode] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [checklistOpen, setChecklistOpen] = useState(false);

  const model: AiBenefitModelConfig = activeScenario.aiBenefitModel ?? createDefaultAiBenefitModel();
  const unit = filters.unit;
  const periodMonths = sim.periodMonths || 12;
  const periodMultiplier = periodMode === 'ANNUAL' ? periodMonths : 1;
  const periodTag = periodMode === 'ANNUAL' ? `연간(${periodMonths}개월 환산)` : '월간 기준';

  const pilotCompanies = useMemo(() => {
    const pilots = db.companies.filter((c) => c.isPilot);
    return pilots.length > 0 ? pilots : db.companies.slice(0, 10);
  }, [db.companies]);

  const activeProjects = useMemo(
    () =>
      db.projectMaster.filter(
        (p) =>
          p.isActive &&
          (filters.companyId === 'ALL' || p.companyId === 'ALL' || p.companyId === filters.companyId)
      ),
    [db.projectMaster, filters.companyId]
  );

  const empPoolMap = useMemo(
    () => new Map(sim.employeePoolRows.map((r) => [r.employeeId, r])),
    [sim.employeePoolRows]
  );
  const projectSummaryMap = useMemo(
    () => new Map(sim.projectRows.map((p) => [p.projectId, p])),
    [sim.projectRows]
  );

  const visibleUnitRows = useMemo(() => {
    if (domainFilter === 'SM') return sim.smUnitRows;
    if (domainFilter === 'SI') return sim.siUnitRows;
    return sim.allUnitRows;
  }, [domainFilter, sim.allUnitRows, sim.siUnitRows, sim.smUnitRows]);

  const ruleCounts = useMemo(() => {
    let ok = 0;
    let warn = 0;
    let err = 0;
    for (const r of sim.validationRules) {
      if (r.status === '정상') ok += 1;
      else if (r.status === '주의') warn += 1;
      else err += 1;
    }
    return { ok, warn, err };
  }, [sim.validationRules]);

  const patchModel = (patch: Partial<AiBenefitModelConfig>) => {
    updateAiBenefitModel({
      ...model,
      ...patch,
    });
  };

  // =========================================================================
  // Area 1 Handlers (Activity Productivity)
  // =========================================================================
  const handleUpdateUnit = (id: string, patch: Partial<AiAnalysisUnitItem>) => {
    const nextUnits = model.analysisUnits.map((u) => {
      if (u.id !== id) return u;
      const merged = { ...u, ...patch };
      if (patch.activityId && patch.activityId !== u.activityId) {
        const masterAct = db.activities.find((a) => a.id === patch.activityId);
        if (masterAct) {
          merged.activityName = masterAct.name;
          if (masterAct.measurementUnit) merged.measurementUnit = masterAct.measurementUnit;
          if (masterAct.measurementPeriod) merged.measurementPeriod = masterAct.measurementPeriod;
          if (typeof masterAct.baselineMHPerUnit === 'number') merged.h0PerUnit = masterAct.baselineMHPerUnit;
          if (typeof masterAct.aiAppliedMHPerUnit === 'number') merged.h1PerUnit = masterAct.aiAppliedMHPerUnit;
          if (typeof masterAct.monthlyWorkload === 'number') merged.monthlyVolume = masterAct.monthlyWorkload;
          if (typeof masterAct.is24x7CapacityOnly === 'boolean') {
            merged.is24x7CapacityOnly = masterAct.is24x7CapacityOnly;
          }
        }
      }
      if (patch.companyId && patch.companyId !== u.companyId) {
        const comp = db.companies.find((c) => c.id === patch.companyId);
        merged.companyName = patch.companyId === 'ALL' ? '공통(전 계열사)' : comp?.name || patch.companyId;
      }
      if (patch.dataStatus) {
        merged.isAssumption = patch.dataStatus === '시뮬레이션 가정';
      }
      return merged;
    });
    patchModel({ analysisUnits: nextUnits });
  };

  const handleAddUnit = () => {
    const usedIds = new Set(model.analysisUnits.map((u) => u.activityId));
    const candidateAct = db.activities.find((a) => !usedIds.has(a.id)) || db.activities[0];
    const defaultCompId = filters.companyId !== 'ALL' ? filters.companyId : pilotCompanies[0]?.id || 'ALL';
    const defaultCompName =
      defaultCompId === 'ALL'
        ? '공통(전 계열사)'
        : db.companies.find((c) => c.id === defaultCompId)?.name || defaultCompId;

    const newItem: AiAnalysisUnitItem = {
      id: `AU-${Date.now().toString().slice(-4)}`,
      domainType: domainFilter === 'SI' ? 'SI' : 'SM',
      companyId: defaultCompId,
      companyName: defaultCompName,
      serviceOrProjectName: candidateAct?.domainName || '운영지원',
      workUnitOrPackage: candidateAct?.name || '신규 Activity',
      activityId: candidateAct?.id || 'ACT-01',
      activityName: candidateAct?.name || '신규 Activity',
      measurementUnit: candidateAct?.measurementUnit || '장애건',
      measurementPeriod: candidateAct?.measurementPeriod || '월간',
      is24x7CapacityOnly: Boolean(candidateAct?.is24x7CapacityOnly),
      readinessGrade: '중',
      structuredScore: 3,
      repeatabilityScore: 3,
      techFeasibilityScore: 3,
      securityConstraintNote: '실측 검증 필요',
      dataStatus: '시뮬레이션 가정',
      h0PerUnit: candidateAct?.baselineMHPerUnit ?? candidateAct?.standardMH ?? 4,
      h1PerUnit: candidateAct?.aiAppliedMHPerUnit ?? Math.max(1, (candidateAct?.standardMH ?? 4) * 0.75),
      monthlyVolume: candidateAct?.monthlyWorkload ?? 10,
      isAssumption: true,
    };
    patchModel({ analysisUnits: [...model.analysisUnits, newItem] });
    notify(`Activity 생산성 항목(${newItem.activityName})이 추가되었습니다. (01.03 연동)`, 'info');
  };

  const handleDeleteUnit = (id: string) => {
    patchModel({
      analysisUnits: model.analysisUnits.filter((u) => u.id !== id),
    });
  };

  // =========================================================================
  // Area 2 Handlers (Employee x Activity Mapping)
  // =========================================================================
  const handleAutoDistributeByWorkloads = () => {
    const generated = distributeActivitySavingsByWorkloads(
      model.analysisUnits,
      db.employees,
      db.workloads,
      activeScenario.period || `${filters.year}-${String(filters.month).padStart(2, '0')}`
    );
    patchModel({ employeeActivityMappings: generated });
    notify(
      `03.03 업무량 비중 기준으로 인력별 귀속 ${generated.length}건을 자동 배분했습니다. (전 항목 '시뮬레이션 가정' 표시)`,
      'success'
    );
  };

  const handleAddEmpActivityMapping = () => {
    const defaultEmp = db.employees[0];
    const defaultUnit = model.analysisUnits[0];
    if (!defaultEmp || !defaultUnit) {
      notify('인력 Master 또는 영역 1 Activity가 먼저 등록되어야 합니다.', 'warning');
      return;
    }
    const newMapping: EmployeeActivityMapping = {
      id: `EAM-${Date.now().toString().slice(-4)}`,
      employeeId: defaultEmp.id,
      activityId: defaultUnit.activityId,
      companyId: defaultUnit.companyId,
      serviceId: defaultUnit.serviceOrProjectName,
      period: activeScenario.period || `${filters.year}-${String(filters.month).padStart(2, '0')}`,
      beforeMH: 20,
      afterMH: 14,
      essentialOperatingMH: 0,
      dataStatus: '시뮬레이션 가정',
      isAssumption: true,
      note: '신규 인력 귀속 추가',
    };
    patchModel({
      employeeActivityMappings: [...model.employeeActivityMappings, newMapping],
    });
  };

  const handleUpdateEmpActivityMapping = (
    id: string,
    patch: Partial<EmployeeActivityMapping>
  ) => {
    const nextMappings = model.employeeActivityMappings.map((m) => {
      if (m.id !== id) return m;
      const merged = { ...m, ...patch };
      if (patch.activityId) {
        const matchedUnit = model.analysisUnits.find((u) => u.activityId === patch.activityId);
        if (matchedUnit) {
          merged.companyId = matchedUnit.companyId;
          merged.serviceId = matchedUnit.serviceOrProjectName;
        }
      }
      if (patch.dataStatus) {
        merged.isAssumption = patch.dataStatus === '시뮬레이션 가정';
      }
      return merged;
    });
    patchModel({ employeeActivityMappings: nextMappings });
  };

  const handleDeleteEmpActivityMapping = (id: string) => {
    patchModel({
      employeeActivityMappings: model.employeeActivityMappings.filter((m) => m.id !== id),
    });
  };

  // =========================================================================
  // Area 3 Handlers (Employee x Project Assignment)
  // =========================================================================
  const handleAddProjectAssignment = () => {
    const empWithPool =
      sim.employeePoolRows.find((r) => r.unassignedMH > 0) ||
      sim.employeePoolRows[0] ||
      null;
    const emp = empWithPool
      ? db.employees.find((e) => e.id === empWithPool.employeeId)
      : db.employees[0];
    const proj =
      activeProjects.find((p) => {
        const s = projectSummaryMap.get(p.id);
        return !s || s.remainingDemandMH > 0;
      }) || activeProjects[0];

    if (!emp || !proj) {
      notify('배정 가능한 인력 또는 01.05 신규 프로젝트가 없습니다.', 'warning');
      return;
    }

    const rates = getEmployeeHourlyRates(emp);
    const empAvail = empWithPool ? Math.max(0, empWithPool.unassignedMH) : 0;
    const projRem = projectSummaryMap.get(proj.id)?.remainingDemandMH ?? proj.plannedMH;
    const suggestedMH = Number(Math.min(empAvail || 10, projRem || 10, 20).toFixed(1));

    const newAsgn: EmployeeProjectAssignment = {
      id: `EPA-${Date.now().toString().slice(-4)}`,
      employeeId: emp.id,
      projectId: proj.id,
      projectType: proj.category,
      assignmentPeriod: activeScenario.period || `${filters.year}-${String(filters.month).padStart(2, '0')}`,
      assignedMH: suggestedMH,
      billingRate: proj.unitPricePerMH || Math.round(rates.hourlyBillingRate),
      laborCostRate: Math.round(rates.hourlyLaborCost),
      otherProjectCost: 0,
      containsAiCost: false,
      isAssumption: proj.contractStatus !== '확정',
      note: `${proj.name} 재배치 배정`,
    };
    patchModel({
      employeeProjectAssignments: [...model.employeeProjectAssignments, newAsgn],
    });
  };

  const handleUpdateProjectAssignment = (
    id: string,
    patch: Partial<EmployeeProjectAssignment>
  ) => {
    const current = model.employeeProjectAssignments.find((a) => a.id === id);
    if (!current) return;

    const merged: EmployeeProjectAssignment = { ...current, ...patch };

    if (patch.employeeId && patch.employeeId !== current.employeeId) {
      const emp = db.employees.find((e) => e.id === patch.employeeId);
      if (emp) {
        const rates = getEmployeeHourlyRates(emp);
        merged.laborCostRate = Math.round(rates.hourlyLaborCost);
      }
    }

    if (patch.projectId && patch.projectId !== current.projectId) {
      const proj = db.projectMaster.find((p) => p.id === patch.projectId);
      if (proj) {
        merged.projectType = proj.category;
        merged.billingRate = proj.unitPricePerMH;
        merged.isAssumption = proj.contractStatus !== '확정';
      }
    }

    if (typeof patch.assignedMH === 'number') {
      const safeMH = Math.max(0, patch.assignedMH);
      merged.assignedMH = safeMH;

      const empRow = empPoolMap.get(merged.employeeId);
      if (empRow) {
        const otherEmpAssigned = model.employeeProjectAssignments
          .filter((a) => a.id !== id && a.employeeId === merged.employeeId)
          .reduce((s, a) => s + Math.max(0, a.assignedMH), 0);
        if (otherEmpAssigned + safeMH > empRow.reallocationPoolMH + 0.01) {
          notify(
            `[V04 주의] ${empRow.employeeName}의 재배치 Pool(${formatMH(empRow.reallocationPoolMH)} MH)을 초과합니다.`,
            'warning'
          );
        }
      }

      const projMaster = db.projectMaster.find((p) => p.id === merged.projectId);
      if (projMaster) {
        const otherProjAssigned = model.employeeProjectAssignments
          .filter((a) => a.id !== id && a.projectId === merged.projectId)
          .reduce((s, a) => s + Math.max(0, a.assignedMH), 0);
        if (otherProjAssigned + safeMH > projMaster.plannedMH + 0.01) {
          notify(
            `[V05 주의] ${projMaster.name}의 필요공수(${formatMH(projMaster.plannedMH)} MH)를 초과합니다.`,
            'warning'
          );
        }
      }
    }

    patchModel({
      employeeProjectAssignments: model.employeeProjectAssignments.map((a) =>
        a.id === id ? merged : a
      ),
    });
  };

  const handleDeleteProjectAssignment = (id: string) => {
    patchModel({
      employeeProjectAssignments: model.employeeProjectAssignments.filter((a) => a.id !== id),
    });
  };

  // =========================================================================
  // CSV Export (Complete Area 1~6 Summary & Mappings)
  // =========================================================================
  const handleExportCsv = () => {
    const rows: Record<string, string | number>[] = [];

    for (const u of sim.allUnitRows) {
      rows.push({
        구분: '영역1_Activity생산성',
        항목ID: u.activityId,
        항목명: u.activityName,
        세부구분: `${u.domainType} / ${u.measurementUnit} (${u.basisUnitLabel})`,
        기준값: u.h0PerUnit,
        적용후값: u.h1PerUnit,
        업무량_배정MH: u.monthlyVolume,
        순절감MH: Number(u.effectiveMonthlyNetSavedMH.toFixed(2)),
        절감률: u.savingsRate === null ? 'N/A' : `${(u.savingsRate * 100).toFixed(1)}%`,
        금액_월KRW: 0,
        데이터구분: u.dataStatus,
        가정여부: u.isAssumption ? 'TRUE' : 'FALSE',
      });
    }

    for (const r of sim.employeePoolRows) {
      rows.push({
        구분: '영역2_인력별재배치Pool',
        항목ID: r.employeeId,
        항목명: `${r.employeeName} (${r.grade})`,
        세부구분: `확정 ${r.confirmedSavedMH.toFixed(1)}MH / 보류 ${r.heldSavedMH.toFixed(1)}MH`,
        기준값: r.beforeExistingMH,
        적용후값: r.afterExistingMH,
        업무량_배정MH: r.totalAssignedMH,
        순절감MH: r.reallocationPoolMH,
        절감률: `${((r.reallocationPoolMH / Math.max(1, r.monthlyCapacityMH)) * 100).toFixed(1)}%`,
        금액_월KRW: Math.round(r.hourlyBillingRate),
        데이터구분: r.isOverAllocated ? 'V04초과오류' : '정상',
        가정여부: 'FALSE',
      });
    }

    for (const p of sim.projectRows) {
      rows.push({
        구분: `영역3_4_프로젝트재배치_${p.projectType}`,
        항목ID: p.projectCode,
        항목명: p.projectName,
        세부구분: `계약:${p.contractStatus} / 수요:${p.demandMH}MH`,
        기준값: p.revenue,
        적용후값: p.totalCost,
        업무량_배정MH: p.assignedMH,
        순절감MH: p.remainingDemandMH,
        절감률: p.revenue > 0 ? `${((p.contributionProfit / p.revenue) * 100).toFixed(1)}%` : '0.0%',
        금액_월KRW: Math.round(p.contributionProfit),
        데이터구분: p.isContractConfirmed ? '확정계약' : '가정(협의/제안)',
        가정여부: p.isContractConfirmed ? 'FALSE' : 'TRUE',
      });
    }

    rows.push(
      {
        구분: '영역5_6_재무요약',
        항목ID: 'SUMMARY-BV',
        항목명: 'VNTG 총 경제적 효익 (B_V = P)',
        세부구분: periodTag,
        기준값: sim.vntgP1Profit * periodMultiplier,
        적용후값: (sim.vntgP2Profit + sim.vntgP3Profit) * periodMultiplier,
        업무량_배정MH: sim.totalAssignedMH * periodMultiplier,
        순절감MH: sim.totalConfirmedPoolMH * periodMultiplier,
        절감률: '-',
        금액_월KRW: Math.round(sim.vntgTotalBenefitBV * periodMultiplier),
        데이터구분: sim.feasibilityStatus,
        가정여부: sim.isProvisional ? 'TRUE' : 'FALSE',
      },
      {
        구분: '영역5_6_재무요약',
        항목ID: 'SUMMARY-A',
        항목명: '전체 AI 비용 (A) 및 회수 후보 (A_eligible)',
        세부구분: `회수율 ${Math.round(sim.recoveryRate * 100)}%`,
        기준값: sim.aiDirectCost * periodMultiplier,
        적용후값: sim.aiSharedCost * periodMultiplier,
        업무량_배정MH: 0,
        순절감MH: 0,
        절감률: `${Math.round(sim.recoveryRate * 100)}%`,
        금액_월KRW: Math.round(sim.aiCostTotalA * periodMultiplier),
        데이터구분: `A_C=${Math.round(sim.aiRecoveredAmountAC * periodMultiplier)} / N_V=${Math.round(sim.vntgNetFinancialImpactNV * periodMultiplier)}`,
        가정여부: 'FALSE',
      }
    );

    const csv = arrayToCsv(rows, [
      { key: '구분', header: '구분' },
      { key: '항목ID', header: '항목ID' },
      { key: '항목명', header: '항목명' },
      { key: '세부구분', header: '세부구분' },
      { key: '기준값', header: '기준값' },
      { key: '적용후값', header: '적용후값' },
      { key: '업무량_배정MH', header: '업무량_배정MH' },
      { key: '순절감MH', header: '순절감MH' },
      { key: '절감률', header: '절감률' },
      { key: '금액_월KRW', header: '금액_KRW' },
      { key: '데이터구분', header: '데이터구분' },
      { key: '가정여부', header: '가정여부' },
    ]);
    downloadTextFile(`05_06_AI_시뮬레이션_${activeScenario.id}.csv`, csv);
    notify('05.06 전체 시뮬레이션 결과를 CSV로 내보냈습니다.', 'success');
  };

  // =========================================================================
  // Chart Calculations for Area 5
  // =========================================================================
  const maxFeasibilityBar = Math.max(
    1,
    Math.abs(sim.vntgTotalBenefitBV * periodMultiplier),
    Math.abs(sim.aiCostTotalA * periodMultiplier),
    Math.abs(sim.netFeasibilityN * periodMultiplier)
  );

  const feasibilityBadgeStyle =
    sim.feasibilityStatus === '경제성 확보'
      ? 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
      : sim.feasibilityStatus === '손익분기'
      ? 'text-[#C86A00] bg-[#FEF6EB] border-[#F3D2A2]'
      : 'text-[#B81D24] bg-[#FDF1F2] border-[#F2C3C5]';

  return (
    <div className="space-y-6">
      {/* ===================================================================== */}
      {/* TOP HEADER & CONTROLS                                                 */}
      {/* ===================================================================== */}
      <div className="bg-white border border-[#D6DEE8] rounded-sm p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
              05.06 AI PRODUCTIVITY · REDEPLOYMENT · COST RECOVERY
            </div>
            <h2 className="text-xl font-bold text-[#001D4A] mt-1">
              AI 순절감공수·경제성·비용회수 시뮬레이션
            </h2>
            <p className="text-xs text-[#54667B] mt-1">
              Activity × Employee × Project 실측·가정 구분 기반 경제성 검증(B_V vs A) 및 01.04 4대 귀속분류 AI 비용 회수율 시뮬레이션
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Scenario Switcher */}
            <select
              aria-label="시나리오 선택"
              value={activeScenario.id}
              onChange={(e) => setFilters((prev) => ({ ...prev, scenarioId: e.target.value }))}
              className="h-9 px-3 text-xs font-medium text-[#001D4A] bg-white border border-[#D6DEE8] rounded-sm focus:outline-none focus:border-[#00338D]"
            >
              {db.scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id} · {s.name}
                </option>
              ))}
            </select>

            {/* Period Toggle */}
            <div className="inline-flex border border-[#D6DEE8] rounded-sm overflow-hidden bg-[#F4F6F9]">
              <button
                type="button"
                onClick={() => setPeriodMode('MONTHLY')}
                className={`px-3 h-9 text-xs font-semibold whitespace-nowrap transition-colors ${
                  periodMode === 'MONTHLY'
                    ? 'bg-[#001D4A] text-white'
                    : 'text-[#54667B] hover:text-[#001D4A]'
                }`}
              >
                월간 기준
              </button>
              <button
                type="button"
                onClick={() => setPeriodMode('ANNUAL')}
                className={`px-3 h-9 text-xs font-semibold whitespace-nowrap transition-colors ${
                  periodMode === 'ANNUAL'
                    ? 'bg-[#001D4A] text-white'
                    : 'text-[#54667B] hover:text-[#001D4A]'
                }`}
              >
                연간 환산 ({periodMonths}개월)
              </button>
            </div>

            {/* CSV Export */}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#001D4A] bg-white border border-[#D6DEE8] hover:border-[#00338D] rounded-sm whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              CSV 내보내기
            </button>
          </div>
        </div>

        {/* Provisional / Error Banner */}
        {sim.isProvisional && (
          <div className="mt-4 px-3.5 py-2.5 bg-[#FDF1F2] border border-[#F2C3C5] rounded-sm flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-[#B81D24] shrink-0 mt-0.5" />
            <div className="text-xs text-[#7D1418] leading-relaxed">
              <span className="font-bold mr-1.5">[잠정 결과 (Provisional)]</span>
              공수 정합성 불일치(보류 Activity {sim.heldActivityCount}건) 또는 V01~V12 정합성 오류가 감지되었습니다.
              오류 해소 전까지 일부 재배치 Pool이 확정 보류되거나 재무 판정이 잠정 처리됩니다.
            </div>
          </div>
        )}

        {/* Governance V01~V12 Summary & Toggle */}
        <div className="mt-4 pt-3.5 border-t border-[#E6ECF2]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <span className="font-semibold text-[#001D4A]">
                V01~V12 정합성·거버넌스 검증
              </span>
              <span className="inline-flex items-center gap-1 text-[#0E7C47] font-semibold tabular-nums whitespace-nowrap">
                <CheckCircle2 className="w-3.5 h-3.5" />
                정상 {ruleCounts.ok}
              </span>
              <span className="inline-flex items-center gap-1 text-[#C86A00] font-semibold tabular-nums whitespace-nowrap">
                <AlertTriangle className="w-3.5 h-3.5" />
                주의 {ruleCounts.warn}
              </span>
              <span className="inline-flex items-center gap-1 text-[#B81D24] font-semibold tabular-nums whitespace-nowrap">
                <ShieldAlert className="w-3.5 h-3.5" />
                오류 {ruleCounts.err}
              </span>
              <span className="text-[#6B7C93]">
                표시 기간: <strong className="text-[#001D4A]">{periodTag}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setChecklistOpen((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#00338D] hover:underline whitespace-nowrap"
            >
              {checklistOpen ? '검증 체크리스트 접기' : '12개 검증 규칙 상세 보기'}
              {checklistOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          </div>

          {checklistOpen && (
            <div className="mt-3 overflow-x-auto border border-[#E6ECF2] rounded-sm">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                    <th className="py-2 px-3 text-left font-semibold whitespace-nowrap w-16">코드</th>
                    <th className="py-2 px-3 text-left font-semibold whitespace-nowrap w-48">검증 항목</th>
                    <th className="py-2 px-3 text-left font-semibold whitespace-nowrap w-28">대상 영역</th>
                    <th className="py-2 px-3 text-center font-semibold whitespace-nowrap w-20">상태</th>
                    <th className="py-2 px-3 text-left font-semibold">판정 상세</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6ECF2]">
                  {sim.validationRules.map((rule) => (
                    <tr key={rule.code} className="hover:bg-[#FAFBFD]">
                      <td className="py-2 px-3 font-mono font-bold text-[#001D4A] whitespace-nowrap">
                        {rule.code}
                      </td>
                      <td className="py-2 px-3 font-medium text-[#1E2B3B] whitespace-nowrap">
                        {rule.title}
                      </td>
                      <td className="py-2 px-3 text-[#54667B] whitespace-nowrap">
                        {rule.affectedArea}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border ${
                            rule.status === '정상'
                              ? 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                              : rule.status === '주의'
                              ? 'text-[#C86A00] bg-[#FEF6EB] border-[#F3D2A2]'
                              : 'text-[#B81D24] bg-[#FDF1F2] border-[#F2C3C5]'
                          }`}
                        >
                          {rule.status}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-[#3E4F63]">{rule.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* 영역 1: Activity별 AI 순절감공수 산정 (ΔH = H0 - H1, Hv 미사용)          */}
      {/* ===================================================================== */}
      <section className="bg-white border border-[#D6DEE8] rounded-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
              AREA 1 · ACTIVITY PRODUCTIVITY (ΔH = H0 - H1)
            </div>
            <h3 className="text-base font-bold text-[#001D4A] mt-0.5">
              1. Activity별 AI 순절감공수 산정
            </h3>
            <p className="text-xs text-[#54667B] mt-0.5">
              Activity 성격별 측정단위 표준화 · H1에 직접수행/검토/수정·재작업/통합·현장검증 공수 일괄 포함(Hv 별도 미사용) · 01.03 Master 양방향 연동
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex border border-[#D6DEE8] rounded-sm overflow-hidden bg-[#F4F6F9]">
              {(['ALL', 'SM', 'SI'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setDomainFilter(tab)}
                  className={`px-2.5 h-8 text-xs font-semibold whitespace-nowrap ${
                    domainFilter === tab
                      ? 'bg-[#00338D] text-white'
                      : 'text-[#54667B] hover:text-[#001D4A]'
                  }`}
                >
                  {tab === 'ALL' ? `전체 (${sim.allUnitRows.length})` : `${tab} (${tab === 'SM' ? sim.smUnitRows.length : sim.siUnitRows.length})`}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleAddUnit}
              className="inline-flex items-center gap-1 h-8 px-3 text-xs font-semibold text-white bg-[#00338D] hover:bg-[#00256B] rounded-sm whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Activity 추가
            </button>
            <button
              type="button"
              onClick={() => setActiveMenu('01.03')}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-[#00338D] bg-[#F4F6F9] hover:bg-[#E8EEF5] border border-[#D6DEE8] rounded-sm whitespace-nowrap"
            >
              01.03 Master
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Area 1 KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-[#E2E8F0] rounded-sm p-3 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">기준 총공수 (∑H0×N · {periodTag})</div>
            <div className="text-lg font-bold text-[#001D4A] tabular-nums mt-1">
              {formatMH(sim.totalH0MonthlyMH * periodMultiplier)} <span className="text-xs font-normal text-[#54667B]">MH</span>
            </div>
          </div>
          <div className="border border-[#E2E8F0] rounded-sm p-3 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">AI 적용후 총공수 (∑H1×N · {periodTag})</div>
            <div className="text-lg font-bold text-[#001D4A] tabular-nums mt-1">
              {formatMH(sim.totalH1MonthlyMH * periodMultiplier)} <span className="text-xs font-normal text-[#54667B]">MH</span>
            </div>
          </div>
          <div className="border border-[#E2E8F0] rounded-sm p-3 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">순절감공수 합계 (Hsave · {periodTag})</div>
            <div className="text-lg font-bold text-[#00338D] tabular-nums mt-1">
              {formatMH(sim.totalNetSavedMH * periodMultiplier)}{' '}
              <span className="text-xs font-normal text-[#54667B]">
                MH ({formatFTE(sim.totalNetSavedFTE)} FTE/월)
              </span>
            </div>
          </div>
          <div className="border border-[#E2E8F0] rounded-sm p-3 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">전체 순절감률 / 데이터 구분</div>
            <div className="text-lg font-bold text-[#0E7C47] tabular-nums mt-1">
              {sim.overallSavingsRate === null ? 'N/A' : formatPercent(sim.overallSavingsRate, true, 1)}
              <span className="text-[11px] font-medium text-[#54667B] ml-2">
                실측 {sim.measuredUnitCount} · 가정 {sim.simulatedAssumptionCount} · 미확보 {sim.unmeasuredUnitCount}
              </span>
            </div>
          </div>
        </div>

        {/* Formula / Rule Bar */}
        <div className="px-3 py-2 bg-[#F4F6F9] border border-[#E2E8F0] rounded-sm text-[11px] text-[#3E4F63] flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            <strong className="text-[#001D4A]">산식:</strong> ΔH = H0 - H1, Hsave = ΔH × N, r = ΔH / H0 (H0=0 시 N/A)
          </span>
          <span>
            <strong className="text-[#001D4A]">24/7 원칙:</strong> 상시 대기용량과 실제 장애대응 공수 분리 (24h=24MH 자동계산 금지)
          </span>
          <span>
            <strong className="text-[#001D4A]">활용수준 등급:</strong> 참고 평가용(상/중/하/불가)이며 절감률로 자동 변환하지 않음
          </span>
        </div>

        {/* Area 1 Table */}
        <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                <th className="py-2.5 px-2.5 text-left font-semibold whitespace-nowrap">Activity / 계열사</th>
                <th className="py-2.5 px-2 text-left font-semibold whitespace-nowrap">측정단위 (기준)</th>
                <th className="py-2.5 px-2 text-center font-semibold whitespace-nowrap">24/7</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">H0 (전)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">H1 (후)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">ΔH</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">절감률</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">월 업무량(N)</th>
                <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">
                  순절감 ({periodMode === 'ANNUAL' ? `${periodMonths}개월` : '월'})
                </th>
                <th className="py-2.5 px-2 text-center font-semibold whitespace-nowrap">활용수준(참고)</th>
                <th className="py-2.5 px-2 text-center font-semibold whitespace-nowrap">데이터 구분</th>
                <th className="py-2.5 px-2 text-center font-semibold whitespace-nowrap">삭제</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6ECF2]">
              {visibleUnitRows.length === 0 ? (
                <tr>
                  <td colSpan={12} className="py-8 text-center text-[#6B7C93]">
                    표시할 Activity 항목이 없습니다. 상단 &lsquo;Activity 추가&rsquo; 버튼으로 추가하세요.
                  </td>
                </tr>
              ) : (
                visibleUnitRows.map((row) => (
                  <tr
                    key={row.id}
                    className={`hover:bg-[#FAFBFD] ${
                      row.negativeSavingsWarning ? 'bg-[#FDF6F6]' : ''
                    }`}
                  >
                    <td className="py-2 px-2.5 min-w-[210px]">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label="Activity 선택"
                          value={row.activityId}
                          onChange={(e) => handleUpdateUnit(row.id, { activityId: e.target.value })}
                          className="w-full max-w-[190px] h-7 px-1.5 text-xs font-medium text-[#001D4A] bg-white border border-[#D6DEE8] rounded-sm"
                        >
                          {db.activities.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.id} · {a.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <select
                          aria-label="도메인"
                          value={row.domainType}
                          onChange={(e) =>
                            handleUpdateUnit(row.id, { domainType: e.target.value as 'SM' | 'SI' })
                          }
                          className="h-6 px-1 text-[11px] text-[#54667B] bg-[#F4F6F9] border border-[#D6DEE8] rounded-sm"
                        >
                          <option value="SM">SM</option>
                          <option value="SI">SI</option>
                        </select>
                        <select
                          aria-label="계열사"
                          value={row.companyId}
                          onChange={(e) => handleUpdateUnit(row.id, { companyId: e.target.value })}
                          className="h-6 px-1 text-[11px] text-[#54667B] bg-[#F4F6F9] border border-[#D6DEE8] rounded-sm max-w-[130px]"
                        >
                          <option value="ALL">공통(전 계열사)</option>
                          {pilotCompanies.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>

                    <td className="py-2 px-2 whitespace-nowrap">
                      <select
                        aria-label="측정단위"
                        value={row.measurementUnit}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, {
                            measurementUnit: e.target.value as ActivityMeasurementUnit,
                          })
                        }
                        className="h-7 px-1.5 text-xs text-[#1E2B3B] bg-white border border-[#D6DEE8] rounded-sm"
                      >
                        {MEASUREMENT_UNITS.map((mu) => (
                          <option key={mu} value={mu}>
                            {mu}
                          </option>
                        ))}
                      </select>
                      <div className="text-[10px] text-[#6B7C93] mt-0.5">
                        {getMeasurementBasisUnit(row.measurementUnit)}
                      </div>
                    </td>

                    <td className="py-2 px-2 text-center">
                      <input
                        type="checkbox"
                        aria-label="24/7 상시운영 구분"
                        checked={Boolean(row.is24x7CapacityOnly)}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, { is24x7CapacityOnly: e.target.checked })
                        }
                        className="w-3.5 h-3.5 accent-[#00338D]"
                      />
                      {row.capacity24x7Warning && (
                        <div className="text-[10px] font-semibold text-[#C86A00] whitespace-nowrap">
                          대기분리주의
                        </div>
                      )}
                    </td>

                    <td className="py-2 px-2 text-right">
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        aria-label="H0 기준공수"
                        value={row.h0PerUnit}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, { h0PerUnit: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-16 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                      />
                    </td>

                    <td className="py-2 px-2 text-right">
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        aria-label="H1 AI 적용후 공수"
                        value={row.h1PerUnit}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, { h1PerUnit: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-16 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                      />
                    </td>

                    <td
                      className={`py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap ${
                        row.netSavedPerUnit < 0
                          ? 'text-[#B81D24]'
                          : row.netSavedPerUnit > 0
                          ? 'text-[#00338D]'
                          : 'text-[#6B7C93]'
                      }`}
                    >
                      {row.netSavedPerUnit > 0 ? '+' : ''}
                      {row.netSavedPerUnit.toFixed(2)}
                    </td>

                    <td className="py-2 px-2 text-right font-semibold tabular-nums whitespace-nowrap">
                      {row.savingsRate === null ? (
                        <span className="text-[#6B7C93]">N/A</span>
                      ) : (
                        <span className={row.savingsRate < 0 ? 'text-[#B81D24]' : 'text-[#0E7C47]'}>
                          {formatPercent(row.savingsRate, true, 1)}
                        </span>
                      )}
                    </td>

                    <td className="py-2 px-2 text-right">
                      <input
                        type="number"
                        step="1"
                        min={0}
                        aria-label="월간 업무량"
                        value={row.monthlyVolume}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, {
                            monthlyVolume: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-16 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                      />
                    </td>

                    <td className="py-2 px-2.5 text-right tabular-nums whitespace-nowrap">
                      <div
                        className={`font-bold ${
                          row.negativeSavingsWarning
                            ? 'text-[#B81D24]'
                            : row.effectiveMonthlyNetSavedMH > 0
                            ? 'text-[#001D4A]'
                            : 'text-[#6B7C93]'
                        }`}
                      >
                        {formatMH(row.effectiveMonthlyNetSavedMH * periodMultiplier)} MH
                      </div>
                      {row.negativeSavingsWarning && (
                        <div className="text-[10px] font-semibold text-[#B81D24]">
                          음수보존 · 재배치 0 제한
                        </div>
                      )}
                    </td>

                    <td className="py-2 px-2 text-center">
                      <select
                        aria-label="AI 활용수준"
                        value={row.readinessGrade}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, {
                            readinessGrade: e.target.value as AiReadinessGrade,
                          })
                        }
                        className="h-7 px-1.5 text-xs text-[#1E2B3B] bg-white border border-[#D6DEE8] rounded-sm"
                      >
                        {READINESS_GRADES.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      <select
                        aria-label="데이터 구분"
                        value={row.dataStatus}
                        onChange={(e) =>
                          handleUpdateUnit(row.id, {
                            dataStatus: e.target.value as DataMeasurementStatus,
                          })
                        }
                        className={`h-7 px-1.5 text-xs font-medium border rounded-sm ${
                          row.dataStatus === '실측'
                            ? 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                            : row.dataStatus === '시뮬레이션 가정'
                            ? 'text-[#C86A00] bg-[#FEF6EB] border-[#F3D2A2]'
                            : 'text-[#6B7C93] bg-[#F4F6F9] border-[#D6DEE8]'
                        }`}
                      >
                        {DATA_STATUS_OPTIONS.map((ds) => (
                          <option key={ds} value={ds}>
                            {ds}
                          </option>
                        ))}
                      </select>
                    </td>

                    <td className="py-2 px-2 text-center">
                      <button
                        type="button"
                        onClick={() => handleDeleteUnit(row.id)}
                        title="행 삭제"
                        className="p-1 text-[#6B7C93] hover:text-[#B81D24]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 영역 2: 인력별 AI 절감공수 귀속 (Employee × Activity Mapping & Pool)   */}
      {/* ===================================================================== */}
      <section className="bg-white border border-[#D6DEE8] rounded-sm p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
              AREA 2 · EMPLOYEE × ACTIVITY ATTRIBUTION &amp; REDEPLOYMENT POOL
            </div>
            <h3 className="text-base font-bold text-[#001D4A] mt-0.5">
              2. 인력 Master 기반 절감공수 귀속 및 인력별 재배치 Pool 산정
            </h3>
            <p className="text-xs text-[#54667B] mt-0.5">
              임의 재배치 인정률(100%/50%/0%) 폐지 · ∑_e Hsave_(e,i) = Hsave_i 정합성 일치 Activity만 인력별 재배치 Pool(Hpool_e)로 확정
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAutoDistributeByWorkloads}
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#001D4A] bg-[#F4F6F9] hover:bg-[#E8EEF5] border border-[#D6DEE8] rounded-sm whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#00338D]" />
              03.03 비중 자동배분 (시뮬레이션 가정)
            </button>
            <button
              type="button"
              onClick={handleAddEmpActivityMapping}
              className="inline-flex items-center gap-1 h-8 px-3 text-xs font-semibold text-white bg-[#00338D] hover:bg-[#00256B] rounded-sm whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              인력 귀속 추가
            </button>
            <button
              type="button"
              onClick={() => setActiveMenu('02.01')}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-[#00338D] bg-[#F4F6F9] hover:bg-[#E8EEF5] border border-[#D6DEE8] rounded-sm whitespace-nowrap"
            >
              02.01 인력 Master
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* 2-A. Activity Reconciliation Status (V03) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[#001D4A]">
              2-A. Activity별 공수 정합성 검증 (V03: ∑ 인력 절감공수 = Activity 절감공수)
            </h4>
            <div className="text-xs tabular-nums text-[#54667B]">
              일치 <strong className="text-[#0E7C47]">{sim.reconciledActivityCount}건</strong> · 확정 보류{' '}
              <strong className={sim.heldActivityCount > 0 ? 'text-[#B81D24]' : 'text-[#001D4A]'}>
                {sim.heldActivityCount}건
              </strong>{' '}
              (확정 Pool {formatMH(sim.totalConfirmedPoolMH)} MH / 보류 {formatMH(sim.totalHeldSavedMH)} MH)
            </div>
          </div>

          <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                  <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">Activity</th>
                  <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">측정단위</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">Activity 순절감 (Hsave_i)</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">인력 귀속 합계 (∑Hsave_e,i)</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">차이 MH</th>
                  <th className="py-2 px-3 text-center font-semibold whitespace-nowrap">매핑 인력수</th>
                  <th className="py-2 px-3 text-center font-semibold whitespace-nowrap">정합성 판정</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6ECF2]">
                {sim.activityReconciliations.map((rec) => (
                  <tr key={rec.activityId} className={rec.isHeld ? 'bg-[#FDF6F6]' : 'hover:bg-[#FAFBFD]'}>
                    <td className="py-2 px-3 font-medium text-[#001D4A] whitespace-nowrap">
                      {rec.activityId} · {rec.activityName}
                    </td>
                    <td className="py-2 px-3 text-[#54667B] whitespace-nowrap">{rec.measurementUnit}</td>
                    <td className="py-2 px-3 text-right tabular-nums font-medium">
                      {formatMH(rec.activitySavedMH)} MH
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-medium">
                      {formatMH(rec.mappedEmployeeSavedMH)} MH
                    </td>
                    <td
                      className={`py-2 px-3 text-right tabular-nums font-bold ${
                        Math.abs(rec.diffMH) > 0.01 ? 'text-[#B81D24]' : 'text-[#0E7C47]'
                      }`}
                    >
                      {rec.diffMH > 0 ? '+' : ''}
                      {formatMH(rec.diffMH)} MH
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums text-[#54667B]">
                      {rec.mappingCount}명
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border ${
                          rec.statusLabel === '일치(확정)'
                            ? 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                            : rec.statusLabel === '불일치(확정 보류)'
                            ? 'text-[#B81D24] bg-[#FDF1F2] border-[#F2C3C5]'
                            : 'text-[#6B7C93] bg-[#F4F6F9] border-[#D6DEE8]'
                        }`}
                      >
                        {rec.statusLabel}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* 2-B. Employee x Activity Mapping Editable Table */}
        <div className="space-y-2">
          <h4 className="text-xs font-bold text-[#001D4A]">
            2-B. Employee × Activity 절감공수 귀속 내역 (편집 가능)
          </h4>
          <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                  <th className="py-2 px-2.5 text-left font-semibold whitespace-nowrap">수행 인력</th>
                  <th className="py-2 px-2.5 text-left font-semibold whitespace-nowrap">Activity</th>
                  <th className="py-2 px-2 text-center font-semibold whitespace-nowrap">측정기간</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">AI 전 (H0_e,i)</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">AI 후 (H1_e,i)</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">필수운영시간</th>
                  <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">인력 순절감</th>
                  <th className="py-2 px-2 text-center font-semibold whitespace-nowrap">데이터 구분</th>
                  <th className="py-2 px-2 text-center font-semibold whitespace-nowrap">확정상태</th>
                  <th className="py-2 px-2 text-center font-semibold whitespace-nowrap">삭제</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6ECF2]">
                {sim.employeeActivityRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-6 text-center text-[#6B7C93]">
                      인력별 귀속 데이터가 없습니다. &lsquo;03.03 비중 자동배분&rsquo; 또는 &lsquo;인력 귀속 추가&rsquo;를 클릭하세요.
                    </td>
                  </tr>
                ) : (
                  sim.employeeActivityRows.map((row) => (
                    <tr key={row.id} className={row.isHeld ? 'bg-[#FDF6F6]' : 'hover:bg-[#FAFBFD]'}>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <select
                          aria-label="인력 선택"
                          value={row.employeeId}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, { employeeId: e.target.value })
                          }
                          className="h-7 px-1.5 text-xs font-medium text-[#001D4A] bg-white border border-[#D6DEE8] rounded-sm"
                        >
                          {db.employees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name} ({emp.grade})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <select
                          aria-label="Activity 선택"
                          value={row.activityId}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, { activityId: e.target.value })
                          }
                          className="h-7 px-1.5 text-xs text-[#1E2B3B] bg-white border border-[#D6DEE8] rounded-sm max-w-[200px]"
                        >
                          {model.analysisUnits.map((u) => (
                            <option key={u.activityId} value={u.activityId}>
                              {u.activityId} · {u.activityName}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="text"
                          aria-label="측정기간"
                          value={row.period}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, { period: e.target.value })
                          }
                          className="w-20 h-7 px-1.5 text-center text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          aria-label="AI 적용전 공수"
                          value={row.beforeMH}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, {
                              beforeMH: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          aria-label="AI 적용후 공수"
                          value={row.afterMH}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, {
                              afterMH: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="1"
                          min={0}
                          aria-label="필수 운영시간"
                          value={row.essentialOperatingMH ?? 0}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, {
                              essentialOperatingMH: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td
                        className={`py-2 px-2.5 text-right font-bold tabular-nums whitespace-nowrap ${
                          row.savedMH < 0
                            ? 'text-[#B81D24]'
                            : row.savedMH > 0
                            ? 'text-[#00338D]'
                            : 'text-[#6B7C93]'
                        }`}
                      >
                        {formatMH(row.savedMH)} MH
                      </td>
                      <td className="py-2 px-2 text-center">
                        <select
                          aria-label="데이터 구분"
                          value={row.dataStatus}
                          onChange={(e) =>
                            handleUpdateEmpActivityMapping(row.id, {
                              dataStatus: e.target.value as DataMeasurementStatus,
                            })
                          }
                          className={`h-7 px-1.5 text-xs border rounded-sm ${
                            row.dataStatus === '실측'
                              ? 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                              : row.dataStatus === '시뮬레이션 가정'
                              ? 'text-[#C86A00] bg-[#FEF6EB] border-[#F3D2A2]'
                              : 'text-[#6B7C93] bg-[#F4F6F9] border-[#D6DEE8]'
                          }`}
                        >
                          {DATA_STATUS_OPTIONS.map((ds) => (
                            <option key={ds} value={ds}>
                              {ds}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-2 px-2 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border ${
                            row.isHeld
                              ? 'text-[#B81D24] bg-[#FDF1F2] border-[#F2C3C5]'
                              : 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                          }`}
                        >
                          {row.isHeld ? '보류' : '확정'}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteEmpActivityMapping(row.id)}
                          title="귀속 행 삭제"
                          className="p-1 text-[#6B7C93] hover:text-[#B81D24]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* 2-C. Employee Capacity & Redeployment Pool (Hpool_e) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-xs font-bold text-[#001D4A]">
              2-C. 인력별 가용공수 및 재배치 Pool (Hpool_e) 현황 — 기존 유휴공수 제외 · 필수운영시간 보호
            </h4>
            <div className="text-xs tabular-nums text-[#54667B]">
              총 재배치 Pool <strong className="text-[#00338D]">{formatMH(sim.totalConfirmedPoolMH)} MH</strong> · 배정{' '}
              <strong className="text-[#0E7C47]">{formatMH(sim.totalAssignedMH)} MH</strong> · 미배정{' '}
              <strong className="text-[#001D4A]">{formatMH(sim.totalUnassignedPoolMH)} MH</strong>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                  <th className="py-2 px-2.5 text-left font-semibold whitespace-nowrap">인력 (등급)</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">월 유효시간</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">원가/청구단가</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">AI전/후 기존업무</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">기존유휴(제외)</th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">확정/보류 절감</th>
                  <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap bg-[#EDF3FC] text-[#001D4A]">
                    재배치 Pool (Hpool_e)
                  </th>
                  <th className="py-2 px-2 text-right font-semibold whitespace-nowrap">P1/P2/P3 배정</th>
                  <th className="py-2 px-2.5 text-right font-semibold whitespace-nowrap">미배정 공수</th>
                  <th className="py-2 px-2 text-center font-semibold whitespace-nowrap">검증</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6ECF2]">
                {sim.employeePoolRows.map((r) => (
                  <tr
                    key={r.employeeId}
                    className={
                      r.isOverAllocated || r.essentialViolation
                        ? 'bg-[#FDF6F6]'
                        : 'hover:bg-[#FAFBFD]'
                    }
                  >
                    <td className="py-2 px-2.5 whitespace-nowrap">
                      <div className="font-semibold text-[#001D4A]">{r.employeeName}</div>
                      <div className="text-[10px] text-[#6B7C93]">
                        {r.grade} · {r.employeeId}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                      {formatMH(r.monthlyCapacityMH)} MH
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                      <div className="text-[#1E2B3B]">
                        {Math.round(r.hourlyLaborCost).toLocaleString('ko-KR')}원
                      </div>
                      <div className="text-[10px] text-[#00338D]">
                        청구 {Math.round(r.hourlyBillingRate).toLocaleString('ko-KR')}원
                        {r.isContractRateApplied ? '(계약)' : ''}
                      </div>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap text-[#3E4F63]">
                      {formatMH(r.beforeExistingMH)} → {formatMH(r.afterExistingMH)}
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap text-[#6B7C93]">
                      {formatMH(r.preExistingIdleMH)} MH
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                      <span className="font-semibold text-[#001D4A]">{formatMH(r.confirmedSavedMH)}</span>
                      {r.heldSavedMH > 0 && (
                        <span className="text-[#B81D24] ml-1">(보류 {formatMH(r.heldSavedMH)})</span>
                      )}
                    </td>
                    <td className="py-2 px-2.5 text-right tabular-nums font-bold text-[#00338D] bg-[#F5F9FF] whitespace-nowrap">
                      {formatMH(r.reallocationPoolMH)} MH
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[#001D4A]">{formatMH(r.totalAssignedMH)} MH</div>
                      <div className="text-[10px] text-[#6B7C93]">
                        P1:{formatMH(r.p1AssignedMH)} · P2:{formatMH(r.p2AssignedMH)} · P3:{formatMH(r.p3AssignedMH)}
                      </div>
                    </td>
                    <td className="py-2 px-2.5 text-right tabular-nums font-semibold whitespace-nowrap">
                      {r.isOverAllocated ? (
                        <span className="text-[#B81D24]">-{formatMH(r.overAllocatedMH)} MH</span>
                      ) : (
                        <span className="text-[#0E7C47]">{formatMH(r.unassignedMH)} MH</span>
                      )}
                    </td>
                    <td className="py-2 px-2 text-center whitespace-nowrap">
                      {r.isOverAllocated ? (
                        <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border text-[#B81D24] bg-[#FDF1F2] border-[#F2C3C5]">
                          V04 초과
                        </span>
                      ) : r.essentialViolation ? (
                        <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border text-[#C86A00] bg-[#FEF6EB] border-[#F3D2A2]">
                          필수운영주의
                        </span>
                      ) : (
                        <span className="inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]">
                          정상
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 영역 3: 인력별 프로젝트 재배치 (Employee × P1/P2/P3 Mapping)           */}
      {/* ===================================================================== */}
      <section className="bg-white border border-[#D6DEE8] rounded-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
              AREA 3 · EMPLOYEE × PROJECT REDEPLOYMENT (P1 · P2 · P3)
            </div>
            <h3 className="text-base font-bold text-[#001D4A] mt-0.5">
              3. 01.05 신규 프로젝트 Master 연계 인력별 재배치 배정
            </h3>
            <p className="text-xs text-[#54667B] mt-0.5">
              인력별 재배치 Pool(Hpool_e) 한도 내 P1(기존 SM 확장)·P2(신규 SI)·P3(신규 AX) 배정 · V04 인력한도·V05 프로젝트수요·V08 AI비용 중복차단 검증
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAddProjectAssignment}
              className="inline-flex items-center gap-1 h-8 px-3 text-xs font-semibold text-white bg-[#00338D] hover:bg-[#00256B] rounded-sm whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              프로젝트 재배치 추가
            </button>
            <button
              type="button"
              onClick={() => setActiveMenu('01.05')}
              className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-[#00338D] bg-[#F4F6F9] hover:bg-[#E8EEF5] border border-[#D6DEE8] rounded-sm whitespace-nowrap"
            >
              01.05 프로젝트 Master
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Assignment Interactive Table */}
        <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                <th className="py-2.5 px-2.5 text-left font-semibold whitespace-nowrap">재배치 인력</th>
                <th className="py-2.5 px-2.5 text-left font-semibold whitespace-nowrap">신규 프로젝트 (01.05)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">배정공수(MH)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">청구단가(원/MH)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">인력원가(원/MH)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">비-AI 기타원가(월)</th>
                <th className="py-2.5 px-2 text-right font-semibold whitespace-nowrap">매출 ({periodMode === 'ANNUAL' ? '연' : '월'})</th>
                <th className="py-2.5 px-2.5 text-right font-semibold whitespace-nowrap">기여이익 ({periodMode === 'ANNUAL' ? '연' : '월'})</th>
                <th className="py-2.5 px-2 text-center font-semibold whitespace-nowrap">AI비용혼입(V08)</th>
                <th className="py-2.5 px-2 text-center font-semibold whitespace-nowrap">삭제</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6ECF2]">
              {sim.assignmentRows.length === 0 ? (
                <tr>
                  <td colSpan={10} className="py-6 text-center text-[#6B7C93]">
                    등록된 프로젝트 재배치 배정이 없습니다. 상단 &lsquo;프로젝트 재배치 추가&rsquo; 버튼으로 인력을 배정하세요.
                  </td>
                </tr>
              ) : (
                sim.assignmentRows.map((row) => {
                  const empPool = empPoolMap.get(row.employeeId);
                  const projSum = projectSummaryMap.get(row.projectId);
                  const hasIssue =
                    row.isDuplicateWarning ||
                    row.containsAiCostWarning ||
                    empPool?.isOverAllocated ||
                    projSum?.isDemandExceeded;

                  return (
                    <tr key={row.id} className={hasIssue ? 'bg-[#FDF6F6]' : 'hover:bg-[#FAFBFD]'}>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <select
                          aria-label="재배치 인력"
                          value={row.employeeId}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, { employeeId: e.target.value })
                          }
                          className="h-7 px-1.5 text-xs font-medium text-[#001D4A] bg-white border border-[#D6DEE8] rounded-sm"
                        >
                          {db.employees.map((e) => {
                            const pool = empPoolMap.get(e.id);
                            return (
                              <option key={e.id} value={e.id}>
                                {e.name} ({e.grade} · Pool {formatMH(pool?.reallocationPoolMH ?? 0)}MH)
                              </option>
                            );
                          })}
                        </select>
                      </td>
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <select
                          aria-label="신규 프로젝트"
                          value={row.projectId}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, { projectId: e.target.value })
                          }
                          className="h-7 px-1.5 text-xs text-[#1E2B3B] bg-white border border-[#D6DEE8] rounded-sm max-w-[230px]"
                        >
                          {db.projectMaster.map((p) => (
                            <option key={p.id} value={p.id}>
                              [{p.category}] {p.name} ({p.contractStatus} · 수요 {p.plannedMH}MH)
                            </option>
                          ))}
                        </select>
                        {row.isDuplicateWarning && (
                          <div className="text-[10px] font-semibold text-[#B81D24] mt-0.5">
                            [V06] 동일 인력·프로젝트·기간 중복 배정
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="1"
                          min={0}
                          aria-label="배정공수"
                          value={row.assignedMH}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, {
                              assignedMH: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-16 h-7 px-1.5 text-right text-xs font-semibold tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="1000"
                          min={0}
                          aria-label="청구단가"
                          value={row.billingRate}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, {
                              billingRate: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="1000"
                          min={0}
                          aria-label="인력원가"
                          value={Math.round(row.appliedLaborCostRate)}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, {
                              laborCostRate: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          step="50000"
                          min={0}
                          aria-label="비-AI 기타원가"
                          value={row.otherProjectCost ?? 0}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, {
                              otherProjectCost: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-24 h-7 px-1.5 text-right text-xs tabular-nums border border-[#D6DEE8] rounded-sm"
                        />
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums whitespace-nowrap text-[#1E2B3B]">
                        {formatCurrency(row.revenue * periodMultiplier, unit)}
                      </td>
                      <td
                        className={`py-2 px-2.5 text-right tabular-nums font-bold whitespace-nowrap ${
                          row.contributionProfit >= 0 ? 'text-[#0E7C47]' : 'text-[#B81D24]'
                        }`}
                      >
                        {formatCurrency(row.contributionProfit * periodMultiplier, unit)}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="checkbox"
                          aria-label="AI 비용 혼입 여부"
                          checked={Boolean(row.containsAiCost)}
                          onChange={(e) =>
                            handleUpdateProjectAssignment(row.id, { containsAiCost: e.target.checked })
                          }
                          className="w-3.5 h-3.5 accent-[#B81D24]"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <button
                          type="button"
                          onClick={() => handleDeleteProjectAssignment(row.id)}
                          title="배정 삭제"
                          className="p-1 text-[#6B7C93] hover:text-[#B81D24]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Project Demand vs Assigned Summary (V05) */}
        <div className="space-y-2 pt-1">
          <h4 className="text-xs font-bold text-[#001D4A]">
            01.05 프로젝트별 수요 대비 배정 현황 (V05: ∑ 배정공수 ≤ 필요공수 Hdemand_p)
          </h4>
          <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                  <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">유형</th>
                  <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">프로젝트명 (01.05 Master)</th>
                  <th className="py-2 px-3 text-center font-semibold whitespace-nowrap">계약상태</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">필요공수 (Hdemand)</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">배정공수</th>
                  <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">잔여수요</th>
                  <th className="py-2 px-3 text-center font-semibold whitespace-nowrap">투입인력</th>
                  <th className="py-2 px-3 text-center font-semibold whitespace-nowrap">V05 검증</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6ECF2]">
                {sim.projectRows.map((p) => (
                  <tr
                    key={p.projectId}
                    className={p.isDemandExceeded ? 'bg-[#FDF6F6]' : 'hover:bg-[#FAFBFD]'}
                  >
                    <td className="py-2 px-3 font-bold text-[#00338D] whitespace-nowrap">{p.projectType}</td>
                    <td className="py-2 px-3 font-medium text-[#001D4A] whitespace-nowrap">
                      {p.projectCode} · {p.projectName}
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border ${
                          p.isContractConfirmed
                            ? 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                            : 'text-[#C86A00] bg-[#FEF6EB] border-[#F3D2A2]'
                        }`}
                      >
                        {p.contractStatus}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">{formatMH(p.demandMH)} MH</td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold text-[#001D4A]">
                      {formatMH(p.assignedMH)} MH
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {p.isDemandExceeded ? (
                        <span className="font-bold text-[#B81D24]">+{formatMH(p.overDemandMH)} MH 초과</span>
                      ) : (
                        <span className="text-[#54667B]">{formatMH(p.remainingDemandMH)} MH</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-center tabular-nums text-[#54667B]">
                      {p.assignedEmployeeCount}명
                    </td>
                    <td className="py-2 px-3 text-center whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 text-[11px] font-semibold rounded-sm border ${
                          p.isDemandExceeded
                            ? 'text-[#B81D24] bg-[#FDF1F2] border-[#F2C3C5]'
                            : 'text-[#0E7C47] bg-[#ECF8F2] border-[#BCE3CE]'
                        }`}
                      >
                        {p.isDemandExceeded ? '수요초과' : '정상'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 영역 4: VNTG 경제적 효익 산정 (B_V = P = P1 + P2 + P3, S 제거)         */}
      {/* ===================================================================== */}
      <section className="bg-white border border-[#D6DEE8] rounded-sm p-5 space-y-4">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
            AREA 4 · VNTG ECONOMIC BENEFIT (B_V = P = P1 + P2 + P3)
          </div>
          <h3 className="text-base font-bold text-[#001D4A] mt-0.5">
            4. VNTG 경제적 효익 산정 (프로젝트 재배치 기여이익 집계)
          </h3>
          <p className="text-xs text-[#54667B] mt-0.5">
            P_p = Revenue_p - (LaborCost_p + 비-AI OtherCost_p) · 별도 외주/초과근무 절감(S) 항목 미적용(V07 공수 이중계상 방지) · 표시기준: {periodTag}
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">P1 기존 SM 확장 이익</div>
            <div className="text-lg font-bold text-[#001D4A] tabular-nums mt-1">
              {formatCurrency(sim.vntgP1Profit * periodMultiplier, unit, true)}
            </div>
            <div className="text-[11px] text-[#6B7C93] tabular-nums mt-0.5">
              배정 {formatMH(sim.p1AssignedMH * periodMultiplier)} MH · 매출 {formatCurrency(sim.vntgP1Revenue * periodMultiplier, unit)}
            </div>
          </div>
          <div className="border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">P2 신규 SI 프로젝트 이익</div>
            <div className="text-lg font-bold text-[#001D4A] tabular-nums mt-1">
              {formatCurrency(sim.vntgP2Profit * periodMultiplier, unit, true)}
            </div>
            <div className="text-[11px] text-[#6B7C93] tabular-nums mt-0.5">
              배정 {formatMH(sim.p2AssignedMH * periodMultiplier)} MH · 매출 {formatCurrency(sim.vntgP2Revenue * periodMultiplier, unit)}
            </div>
          </div>
          <div className="border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
            <div className="text-[11px] font-medium text-[#54667B]">P3 신규 AX 서비스 이익</div>
            <div className="text-lg font-bold text-[#001D4A] tabular-nums mt-1">
              {formatCurrency(sim.vntgP3Profit * periodMultiplier, unit, true)}
            </div>
            <div className="text-[11px] text-[#6B7C93] tabular-nums mt-0.5">
              배정 {formatMH(sim.p3AssignedMH * periodMultiplier)} MH · 매출 {formatCurrency(sim.vntgP3Revenue * periodMultiplier, unit)}
            </div>
          </div>
          <div className="border border-[#00338D] rounded-sm p-3.5 bg-[#F5F9FF]">
            <div className="text-[11px] font-semibold text-[#00338D]">VNTG 총 효익 B_V (= P)</div>
            <div className="text-lg font-bold text-[#001D4A] tabular-nums mt-1">
              {formatCurrency(sim.vntgTotalBenefitBV * periodMultiplier, unit, true)}
            </div>
            <div className="text-[11px] text-[#54667B] tabular-nums mt-0.5">
              총매출 {formatCurrency(sim.vntgTotalRevenue * periodMultiplier, unit)} - 총원가 {formatCurrency(sim.vntgTotalCost * periodMultiplier, unit)}
            </div>
          </div>
        </div>

        {/* Project Financial Breakdown Table */}
        <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">유형</th>
                <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">프로젝트명</th>
                <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">배정공수</th>
                <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">매출 (Revenue)</th>
                <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">인력원가 (Labor)</th>
                <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">비-AI 기타원가</th>
                <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">총 프로젝트 원가</th>
                <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">기여이익 (P_p)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6ECF2]">
              {sim.projectRows
                .filter((p) => p.assignedMH > 0)
                .map((p) => (
                  <tr key={p.projectId} className="hover:bg-[#FAFBFD]">
                    <td className="py-2 px-3 font-bold text-[#00338D] whitespace-nowrap">{p.projectType}</td>
                    <td className="py-2 px-3 font-medium text-[#001D4A] whitespace-nowrap">
                      {p.projectName}
                      {!p.isContractConfirmed && (
                        <span className="ml-1.5 text-[10px] font-semibold text-[#C86A00]">({p.contractStatus})</span>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {formatMH(p.assignedMH * periodMultiplier)} MH
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums">
                      {formatCurrency(p.revenue * periodMultiplier, unit)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#54667B]">
                      {formatCurrency(p.laborCost * periodMultiplier, unit)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#54667B]">
                      {formatCurrency(p.otherProjectCost * periodMultiplier, unit)}
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-medium">
                      {formatCurrency(p.totalCost * periodMultiplier, unit)}
                    </td>
                    <td
                      className={`py-2 px-3 text-right tabular-nums font-bold ${
                        p.contributionProfit >= 0 ? 'text-[#0E7C47]' : 'text-[#B81D24]'
                      }`}
                    >
                      {formatCurrency(p.contributionProfit * periodMultiplier, unit)}
                    </td>
                  </tr>
                ))}
            </tbody>
            <tfoot>
              <tr className="bg-[#F4F6F9] font-bold text-[#001D4A] border-t border-[#D6DEE8]">
                <td colSpan={2} className="py-2.5 px-3">합계 (B_V = P · {periodTag})</td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatMH(sim.totalAssignedMH * periodMultiplier)} MH
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatCurrency(sim.vntgTotalRevenue * periodMultiplier, unit)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatCurrency(sim.vntgTotalLaborCost * periodMultiplier, unit)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatCurrency(sim.vntgTotalOtherCost * periodMultiplier, unit)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatCurrency(sim.vntgTotalCost * periodMultiplier, unit)}
                </td>
                <td className="py-2.5 px-3 text-right tabular-nums text-[#00338D]">
                  {formatCurrency(sim.vntgTotalBenefitBV * periodMultiplier, unit, true)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 영역 5: AI 도입 경제성 검증 (N = B_V - A)                              */}
      {/* ===================================================================== */}
      <section className="bg-white border border-[#D6DEE8] rounded-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
              AREA 5 · AI ECONOMIC FEASIBILITY VALIDATION (N = B_V - A)
            </div>
            <h3 className="text-base font-bold text-[#001D4A] mt-0.5">
              5. AI 도입 경제성 검증
            </h3>
            <p className="text-xs text-[#54667B] mt-0.5">
              VNTG 재배치 기여이익(B_V)과 01.04·03 연계 전체 AI 비용(A) 비교 판정 ({periodTag})
            </p>
          </div>
          <span className={`px-3 py-1 text-xs font-bold rounded-sm border whitespace-nowrap ${feasibilityBadgeStyle}`}>
            판정: {sim.feasibilityStatus}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-6 grid grid-cols-3 gap-3">
            <div className="border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
              <div className="text-[11px] font-medium text-[#54667B]">VNTG 총 효익 (B_V)</div>
              <div className="text-base font-bold text-[#00338D] tabular-nums mt-1">
                {formatCurrency(sim.vntgTotalBenefitBV * periodMultiplier, unit, true)}
              </div>
            </div>
            <div className="border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
              <div className="text-[11px] font-medium text-[#54667B]">전체 AI 비용 (A)</div>
              <div className="text-base font-bold text-[#001D4A] tabular-nums mt-1">
                {formatCurrency(sim.aiCostTotalA * periodMultiplier, unit, true)}
              </div>
            </div>
            <div className="border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
              <div className="text-[11px] font-medium text-[#54667B]">순경제성 (N = B_V - A)</div>
              <div
                className={`text-base font-bold tabular-nums mt-1 ${
                  sim.netFeasibilityN > 0
                    ? 'text-[#0E7C47]'
                    : sim.netFeasibilityN < 0
                    ? 'text-[#B81D24]'
                    : 'text-[#C86A00]'
                }`}
              >
                {formatSignedDelta(sim.netFeasibilityN * periodMultiplier, unit)}
              </div>
            </div>
          </div>

          {/* Horizontal Bar Comparison SVG */}
          <div className="lg:col-span-6 border border-[#E2E8F0] rounded-sm p-3.5 bg-[#FAFBFD]">
            <svg viewBox="0 0 460 98" className="w-full h-24" role="img" aria-label="B_V 대비 AI 비용 A 비교 차트">
              {[
                {
                  label: 'VNTG 효익 (B_V)',
                  value: sim.vntgTotalBenefitBV * periodMultiplier,
                  color: '#00338D',
                  y: 12,
                },
                {
                  label: '전체 AI 비용 (A)',
                  value: sim.aiCostTotalA * periodMultiplier,
                  color: '#4B5E75',
                  y: 44,
                },
                {
                  label: '순경제성 (N)',
                  value: sim.netFeasibilityN * periodMultiplier,
                  color: sim.netFeasibilityN >= 0 ? '#0E7C47' : '#B81D24',
                  y: 76,
                },
              ].map((bar) => {
                const width = Math.max(4, Math.round((Math.abs(bar.value) / maxFeasibilityBar) * 230));
                return (
                  <g key={bar.label}>
                    <text x="0" y={bar.y + 8} fontSize="11" fill="#3E4F63" fontWeight="600">
                      {bar.label}
                    </text>
                    <rect x="115" y={bar.y - 3} width="230" height="14" fill="#E9EEF5" rx="2" />
                    <rect x="115" y={bar.y - 3} width={width} height="14" fill={bar.color} rx="2" />
                    <text
                      x="355"
                      y={bar.y + 8}
                      fontSize="11"
                      fill="#001D4A"
                      fontWeight="700"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {formatCurrency(bar.value, unit, true)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        <div className="px-3.5 py-2.5 bg-[#F4F6F9] border border-[#E2E8F0] rounded-sm text-[11px] text-[#3E4F63] space-y-1">
          <div>
            • <strong className="text-[#001D4A]">이익 정의 명시:</strong> 프로젝트 이익(P)은 본 시뮬레이터 기준의 프로젝트 기여이익(Revenue - LaborCost - 비-AI OtherCost)이며 전사 배부 고정비는 별도 관리됩니다.
          </div>
          <div>
            • <strong className="text-[#001D4A]">회수 자동승인 금지 원칙:</strong> AI 도입 경제성(B_V &gt; A) 충족 여부만으로 계열사 AI 비용 회수가 자동 승인되지 않으며, 회수 대상 및 비율은 영역 6에서 별도 검토합니다.
          </div>
        </div>
      </section>

      {/* ===================================================================== */}
      {/* 영역 6: AI 비용 4대 귀속분류 및 회수율·재무영향 시뮬레이션             */}
      {/* ===================================================================== */}
      <section className="bg-white border border-[#D6DEE8] rounded-sm p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#00338D]">
              AREA 6 · AI COST 4-CATEGORY ATTRIBUTION &amp; RECOVERY SIMULATION
            </div>
            <h3 className="text-base font-bold text-[#001D4A] mt-0.5">
              6. AI 비용 4대 귀속분류 및 회수율·재무영향 시뮬레이션
            </h3>
            <p className="text-xs text-[#54667B] mt-0.5">
              01.04 원가항목 4대 귀속분류 자동집계(A_eligible = 계열사 직접비 + 계열사 공통비) · VNTG 자체비용 및 미래 투자비용 회수 제외(V09) · 회수율 0~100% (5%p 단위, 초기값 0%)
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveMenu('01.04')}
            className="inline-flex items-center gap-1 h-8 px-2.5 text-xs font-semibold text-[#00338D] bg-[#F4F6F9] hover:bg-[#E8EEF5] border border-[#D6DEE8] rounded-sm whitespace-nowrap"
          >
            <Database className="w-3.5 h-3.5" />
            01.04 원가항목 Master
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: 4-Category Cost Attribution Table */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E6ECF2]">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#001D4A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={model.useCostingAiCostForA}
                  onChange={(e) => patchModel({ useCostingAiCostForA: e.target.checked })}
                  className="w-3.5 h-3.5 accent-[#00338D]"
                />
                01.04·03 원가산정 AI 비용 자동집계 연계
              </label>
              <span className="text-[11px] font-semibold text-[#00338D] tabular-nums">
                연계액 {formatCurrency(sim.aiCostFromCosting * periodMultiplier, unit, true)}
              </span>
            </div>

            <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                    <th className="py-2 px-3 text-left font-semibold whitespace-nowrap">AI 비용 귀속분류</th>
                    <th className="py-2 px-3 text-center font-semibold whitespace-nowrap">회수대상</th>
                    <th className="py-2 px-3 text-right font-semibold whitespace-nowrap">금액 ({periodMode === 'ANNUAL' ? '연' : '월'})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6ECF2]">
                  <tr>
                    <td className="py-2 px-3 font-medium text-[#001D4A]">계열사 직접비 (A_direct)</td>
                    <td className="py-2 px-3 text-center">
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border text-[#00338D] bg-[#F5F9FF] border-[#C5D8F5]">
                        포함
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">
                      {formatCurrency(sim.aiDirectCost * periodMultiplier, unit)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-[#001D4A]">계열사 공통비 (A_shared)</td>
                    <td className="py-2 px-3 text-center">
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border text-[#00338D] bg-[#F5F9FF] border-[#C5D8F5]">
                        포함
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">
                      {formatCurrency(sim.aiSharedCost * periodMultiplier, unit)}
                    </td>
                  </tr>
                  <tr className="bg-[#F5F9FF] font-bold text-[#001D4A]">
                    <td className="py-2 px-3">계열사 부담 후보액 (A_eligible)</td>
                    <td className="py-2 px-3 text-center text-[10px] text-[#00338D]">회수모수</td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#00338D]">
                      {formatCurrency(sim.aiEligibleCost * periodMultiplier, unit, true)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[#54667B]">VNTG 자체비용 (A_vntg)</td>
                    <td className="py-2 px-3 text-center">
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border text-[#6B7C93] bg-[#F4F6F9] border-[#D6DEE8]">
                        제외(V09)
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#54667B]">
                      {formatCurrency(sim.aiVntgOwnCost * periodMultiplier, unit)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 text-[#54667B]">미래 투자비용 (A_future)</td>
                    <td className="py-2 px-3 text-center">
                      <span className="inline-block px-1.5 py-0.5 text-[10px] font-semibold rounded-sm border text-[#6B7C93] bg-[#F4F6F9] border-[#D6DEE8]">
                        제외(V09)
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums text-[#54667B]">
                      {formatCurrency(sim.aiFutureInvestCost * periodMultiplier, unit)}
                    </td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr className="bg-[#F4F6F9] font-bold text-[#001D4A] border-t border-[#D6DEE8]">
                    <td colSpan={2} className="py-2.5 px-3">전체 AI 비용 합계 (A)</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">
                      {formatCurrency(sim.aiCostTotalA * periodMultiplier, unit, true)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Optional Additional AI Cost Simulation */}
            <div className="p-3 bg-[#FAFBFD] border border-[#E2E8F0] rounded-sm space-y-2">
              <div className="text-[11px] font-semibold text-[#54667B]">
                추가 AI 비용 시뮬레이션 (01.04 외 증분 가정 시 입력)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-[#6B7C93] mb-1">추가 AI 비용 (원/월)</label>
                  <input
                    type="number"
                    step="100000"
                    min={0}
                    value={model.additionalAiCostMonthly}
                    onChange={(e) =>
                      patchModel({
                        additionalAiCostMonthly: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-8 px-2 text-right text-xs tabular-nums bg-white border border-[#D6DEE8] rounded-sm"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-[#6B7C93] mb-1">추가 비용 귀속분류</label>
                  <select
                    value={model.additionalAiCostClassification || '계열사 공통비'}
                    onChange={(e) =>
                      patchModel({
                        additionalAiCostClassification: e.target.value as AiCostClassification,
                      })
                    }
                    className="w-full h-8 px-2 text-xs bg-white border border-[#D6DEE8] rounded-sm"
                  >
                    {AI_COST_CLASSIFICATIONS.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Detailed 01.04 Linked AI Cost Items */}
            {sim.aiCostItems.length > 0 && (
              <div className="text-[11px] text-[#54667B] space-y-1">
                <div className="font-semibold text-[#001D4A]">01.04 연계 AI 비용 세부 항목</div>
                <div className="divide-y divide-[#EEF2F6] border border-[#E6ECF2] rounded-sm bg-white">
                  {sim.aiCostItems.map((item) => (
                    <div key={item.costElementId} className="px-2.5 py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {item.costElementId} · {item.costElementName}{' '}
                        <span className="text-[#6B7C93]">({item.classification})</span>
                      </span>
                      <span className="font-semibold tabular-nums text-[#001D4A] whitespace-nowrap">
                        {formatCurrency(item.monthlyAmount * periodMultiplier, unit)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right: Recovery Rate Slider & Financial Impact */}
          <div className="lg:col-span-7 space-y-4">
            {/* V12 Warning Banner */}
            {sim.unviableRecoveryWarning && (
              <div className="px-3.5 py-2.5 bg-[#FDF1F2] border border-[#F2C3C5] rounded-sm flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#B81D24] shrink-0 mt-0.5" />
                <div className="text-xs text-[#7D1418] leading-relaxed">
                  <strong className="font-bold">[V12 경고] 경제성 미확보 상태에서 AI 비용 회수 적용 중:</strong>{' '}
                  현재 VNTG 효익(B_V)이 AI 비용(A) 이하입니다. 내부 생산성·재배치 경제성이 확보되지 않은 상태에서 계열사 비용 회수율({Math.round(sim.recoveryRate * 100)}%)을 적용하고 있으므로 경영 검토 및 별도 근거가 필요합니다.
                </div>
              </div>
            )}

            {/* Controls Box */}
            <div className="p-4 bg-[#FAFBFD] border border-[#D6DEE8] rounded-sm space-y-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-bold text-[#001D4A]">
                    계열사 AI 비용 회수율 (RecoveryRate · 5%p 단위 · 초기값 0%)
                  </label>
                  <div className="flex items-center gap-1.5">
                    {[0, 0.25, 0.5, 0.75, 1].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => patchModel({ recoveryRate: preset })}
                        className={`px-2 py-0.5 text-[11px] font-semibold rounded-sm border whitespace-nowrap ${
                          Math.abs(model.recoveryRate - preset) < 0.001
                            ? 'bg-[#00338D] text-white border-[#00338D]'
                            : 'bg-white text-[#54667B] border-[#D6DEE8] hover:border-[#00338D]'
                        }`}
                      >
                        {Math.round(preset * 100)}%
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    aria-label="AI 비용 회수율 슬라이더"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(model.recoveryRate * 100)}
                    onChange={(e) =>
                      patchModel({ recoveryRate: Math.min(1, Math.max(0, Number(e.target.value) / 100)) })
                    }
                    className="flex-1 accent-[#00338D]"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      aria-label="AI 비용 회수율 입력"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(model.recoveryRate * 100)}
                      onChange={(e) => {
                        const clamped = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                        patchModel({ recoveryRate: clamped / 100 });
                      }}
                      className="w-16 h-8 px-2 text-right text-xs font-bold tabular-nums bg-white border border-[#D6DEE8] rounded-sm"
                    />
                    <span className="text-xs font-semibold text-[#54667B]">%</span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#E6ECF2]">
                <div>
                  <label className="block text-[11px] font-semibold text-[#001D4A] mb-1">
                    계열사 대가 환원액 (R, 원/월)
                  </label>
                  <input
                    type="number"
                    step="100000"
                    min={0}
                    value={model.affiliateRebateAmount}
                    onChange={(e) =>
                      patchModel({
                        affiliateRebateAmount: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-8 px-2.5 text-right text-xs tabular-nums bg-white border border-[#D6DEE8] rounded-sm"
                  />
                </div>
                <div className="flex items-end">
                  <label className="flex items-start gap-2 text-xs text-[#1E2B3B] cursor-pointer pb-1">
                    <input
                      type="checkbox"
                      checked={Boolean(model.recoveryIncludedInToBePrice)}
                      onChange={(e) =>
                        patchModel({ recoveryIncludedInToBePrice: e.target.checked })
                      }
                      className="w-3.5 h-3.5 mt-0.5 accent-[#00338D]"
                    />
                    <span>
                      <strong className="text-[#001D4A]">To-Be 계약대가에 A_C 기포함 (V10)</strong>
                      <span className="block text-[10px] text-[#6B7C93]">
                        체크 시 계열사 청구변동액에서 A_C 이중가산 제외
                      </span>
                    </span>
                  </label>
                </div>
              </div>
            </div>

            {/* Financial Impact Result Table */}
            <div className="overflow-x-auto border border-[#D6DEE8] rounded-sm">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#F4F6F9] text-[#54667B] border-b border-[#D6DEE8]">
                    <th className="py-2.5 px-3 text-left font-semibold">재무영향 항목</th>
                    <th className="py-2.5 px-3 text-left font-semibold">산식</th>
                    <th className="py-2.5 px-3 text-right font-semibold whitespace-nowrap">금액 ({periodTag})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6ECF2]">
                  <tr>
                    <td className="py-2 px-3 font-medium text-[#001D4A]">계열사 부담 후보액 (A_eligible)</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#6B7C93]">A_direct + A_shared</td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">
                      {formatCurrency(sim.aiEligibleCost * periodMultiplier, unit, true)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-[#00338D]">계열사 AI 비용 회수액 (A_C)</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#6B7C93]">
                      A_eligible × {Math.round(sim.recoveryRate * 100)}%
                    </td>
                    <td className="py-2 px-3 text-right tabular-nums font-bold text-[#00338D]">
                      {formatCurrency(sim.aiRecoveredAmountAC * periodMultiplier, unit, true)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 font-medium text-[#001D4A]">VNTG 순부담 AI 비용 (A_V)</td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#6B7C93]">A - A_C</td>
                    <td className="py-2 px-3 text-right tabular-nums font-semibold">
                      {formatCurrency(sim.vntgAiBurdenAV * periodMultiplier, unit, true)}
                    </td>
                  </tr>
                  <tr className="bg-[#F5F9FF]">
                    <td className="py-2.5 px-3 font-bold text-[#001D4A]">VNTG 순재무영향 (N_V)</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[#54667B]">B_V - A + A_C - R</td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums font-bold text-sm ${
                        sim.vntgNetFinancialImpactNV >= 0 ? 'text-[#0E7C47]' : 'text-[#B81D24]'
                      }`}
                    >
                      {formatSignedDelta(sim.vntgNetFinancialImpactNV * periodMultiplier, unit)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-bold text-[#001D4A]">계열사 청구변동액 (ΔBill_C)</td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-[#6B7C93]">
                      {sim.recoveryIncludedInToBePrice ? '0 (To-Be 기포함) - R' : 'A_C - R'}
                    </td>
                    <td className="py-2.5 px-3 text-right tabular-nums font-bold text-[#001D4A]">
                      {formatSignedDelta(sim.affiliateBillingDelta * periodMultiplier, unit)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Policy Memo */}
            <div>
              <label className="block text-[11px] font-semibold text-[#54667B] mb-1">
                회수 정책·계약 협의 메모
              </label>
              <input
                type="text"
                value={model.recoveryPolicyNote}
                onChange={(e) => patchModel({ recoveryPolicyNote: e.target.value })}
                placeholder="회수율 적용 근거 및 계열사 협의 메모를 입력하세요."
                className="w-full h-8 px-2.5 text-xs bg-white border border-[#D6DEE8] rounded-sm"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
