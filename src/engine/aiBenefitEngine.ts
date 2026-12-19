import {
  Activity,
  ActivityMeasurementUnit,
  AiAnalysisUnitItem,
  AiBenefitModelConfig,
  AiCostClassification,
  AiFeasibilityStatus,
  Employee,
  EmployeeActivityMapping,
  EmployeeProjectAssignment,
  ItsmMeasurementRecord,
  ProjectMasterItem,
  Workload,
} from '../types/domain';
import { AiCostBreakdown, AiCostBreakdownItem } from './costingEngine';

export const HOURS_PER_FTE = 160;
const RECON_TOLERANCE = 0.01;

export function getMeasurementBasisUnit(unit: ActivityMeasurementUnit): string {
  if (unit === '운영월') return 'MH/월';
  return `MH/${unit}`;
}

export function getEmployeeHourlyRates(emp: Employee): {
  monthlyCapacityMH: number;
  hourlyLaborCost: number;
  hourlyBillingRate: number;
  isContractRateApplied: boolean;
} {
  const monthlyCapacityMH = emp.availableMH > 0 ? emp.availableMH : HOURS_PER_FTE;
  const hourlyLaborCost = emp.monthlyCost / monthlyCapacityMH;
  const isContractRateApplied =
    typeof emp.contractHourlyBillingRate === 'number' && emp.contractHourlyBillingRate > 0;
  const hourlyBillingRate = isContractRateApplied
    ? (emp.contractHourlyBillingRate as number)
    : emp.monthlyBillingRate / monthlyCapacityMH;
  return {
    monthlyCapacityMH,
    hourlyLaborCost,
    hourlyBillingRate,
    isContractRateApplied,
  };
}

/**
 * Retained for 01.06 ITSM 전후 실측 이력 Master operational tracking view.
 */
export function resolveItsmHandlerWage(rec: ItsmMeasurementRecord): {
  derivedHourlyWage: number;
  isHandlerWageMapped: boolean;
  matchedHandlerCount: number;
  handlerNames: string[];
  handlerMappingSummary: string;
} {
  const mappedSamples = (rec.samplePairs ?? []).filter(
    (sp) => typeof sp.handlerHourlyWage === 'number' && sp.handlerHourlyWage > 0
  );
  if (mappedSamples.length === 0) {
    return {
      derivedHourlyWage: Math.max(0, rec.hourlyWage),
      isHandlerWageMapped: false,
      matchedHandlerCount: 0,
      handlerNames: [],
      handlerMappingSummary: '',
    };
  }

  let totalSavedMH = 0;
  let weightedWageSum = 0;
  let simpleWageSum = 0;
  const uniqueNames: string[] = [];

  for (const sp of mappedSamples) {
    const wage = Math.max(0, sp.handlerHourlyWage ?? 0);
    const saved = Math.max(0, sp.beforeMH - sp.afterMH);
    totalSavedMH += saved;
    weightedWageSum += saved * wage;
    simpleWageSum += wage;
    const hName = (sp.handlerName ?? '').trim();
    if (hName && !uniqueNames.includes(hName)) {
      uniqueNames.push(hName);
    }
  }

  const derivedHourlyWage =
    totalSavedMH > 0
      ? Math.round(weightedWageSum / totalSavedMH)
      : Math.round(simpleWageSum / mappedSamples.length);

  const handlerMappingSummary =
    uniqueNames.length > 0
      ? uniqueNames.length <= 2
        ? uniqueNames.join(' · ')
        : `${uniqueNames[0]} 외 ${uniqueNames.length - 1}명`
      : `SR 처리자 ${mappedSamples.length}건`;

  return {
    derivedHourlyWage,
    isHandlerWageMapped: true,
    matchedHandlerCount: uniqueNames.length || mappedSamples.length,
    handlerNames: uniqueNames,
    handlerMappingSummary,
  };
}

export function createDefaultAiBenefitModel(): AiBenefitModelConfig {
  return {
    analysisUnits: [],
    employeeActivityMappings: [],
    employeeProjectAssignments: [],
    recoveryRate: 0,
    affiliateRebateAmount: 0,
    recoveryIncludedInToBePrice: false,
    useCostingAiCostForA: true,
    additionalAiCostMonthly: 0,
    additionalAiCostClassification: '계열사 공통비',
    periodMonths: 12,
    recoveryPolicyNote: '회수율 초기값 0% 기준. 실제 회수 여부 및 비율은 별도 계약 협의로 결정.',
    isAssumption: true,
  };
}

/**
 * Distributes Activity-level monthly H0/H1/savedMH across employees based on 03.03 Workloads share ratios.
 * Generated records are strictly tagged as '시뮬레이션 가정' and isAssumption: true.
 */
export function distributeActivitySavingsByWorkloads(
  units: AiAnalysisUnitItem[],
  employees: Employee[],
  workloads: Workload[],
  period = '2026-12'
): EmployeeActivityMapping[] {
  const empMap = new Map(employees.map((e) => [e.id, e]));
  const result: EmployeeActivityMapping[] = [];
  let seq = 1;

  for (const unit of units) {
    if (unit.dataStatus === '데이터 미확보' || unit.readinessGrade === '적용 불가') continue;
    const h0Total = Number((Math.max(0, unit.h0PerUnit) * Math.max(0, unit.monthlyVolume)).toFixed(2));
    const h1Total = Number((Math.max(0, unit.h1PerUnit) * Math.max(0, unit.monthlyVolume)).toFixed(2));
    if (h0Total === 0 && h1Total === 0) continue;

    // Collect employee weights for this activity from 03.03 Workloads
    const matchedWorkloads = workloads.filter(
      (w) =>
        w.activityId === unit.activityId &&
        (unit.companyId === 'ALL' || w.companyId === unit.companyId)
    );

    const weightByEmp = new Map<string, { weight: number; companyId: string }>();
    for (const w of matchedWorkloads) {
      const emp = empMap.get(w.employeeId);
      const cap = emp ? emp.availableMH * Math.max(0.1, emp.smRatio) : HOURS_PER_FTE;
      const wVal = w.activityShare > 0 ? w.activityShare * cap : w.volume * w.standardMHPerUnit;
      const prev = weightByEmp.get(w.employeeId);
      weightByEmp.set(w.employeeId, {
        weight: (prev?.weight ?? 0) + Math.max(0.01, wVal),
        companyId: prev?.companyId ?? w.companyId,
      });
    }

    // Fallback: match employees in same company if no 03.03 workloads match this activity
    if (weightByEmp.size === 0) {
      const fallbackEmps = employees.filter(
        (e) => unit.companyId === 'ALL' || e.companyId === unit.companyId || e.companyId === 'COMMON'
      );
      const chosen = fallbackEmps.slice(0, 2);
      for (const emp of chosen) {
        weightByEmp.set(emp.id, {
          weight: Math.max(1, emp.availableMH * Math.max(0.1, emp.smRatio)),
          companyId: unit.companyId === 'ALL' ? (emp.companyId === 'COMMON' ? 'ALL' : emp.companyId) : unit.companyId,
        });
      }
    }

    const entries = Array.from(weightByEmp.entries()).sort((a, b) => b[1].weight - a[1].weight);
    const totalWeight = entries.reduce((s, [, v]) => s + v.weight, 0);
    if (entries.length === 0 || totalWeight <= 0) continue;

    let accBefore = 0;
    let accAfter = 0;

    entries.forEach(([empId, info], idx) => {
      const isLast = idx === entries.length - 1;
      const share = info.weight / totalWeight;
      const beforeMH = isLast
        ? Number((h0Total - accBefore).toFixed(2))
        : Number((h0Total * share).toFixed(2));
      const afterMH = isLast
        ? Number((h1Total - accAfter).toFixed(2))
        : Number((h1Total * share).toFixed(2));

      accBefore = Number((accBefore + beforeMH).toFixed(2));
      accAfter = Number((accAfter + afterMH).toFixed(2));

      result.push({
        id: `EAM-AUTO-${String(seq++).padStart(3, '0')}`,
        employeeId: empId,
        activityId: unit.activityId,
        companyId: info.companyId,
        serviceId: unit.serviceOrProjectName,
        period,
        beforeMH: Math.max(0, beforeMH),
        afterMH: Math.max(0, afterMH),
        essentialOperatingMH: unit.is24x7CapacityOnly ? Math.round(Math.max(0, afterMH) * 0.6) : 0,
        dataStatus: '시뮬레이션 가정',
        isAssumption: true,
        note: '03.03 업무량 비중 기준 시뮬레이션 자동배분',
      });
    });
  }

  return result;
}

export interface ComputedAnalysisUnitRow extends AiAnalysisUnitItem {
  basisUnitLabel: string;           // e.g. 'MH/장애건', 'MH/월'
  netSavedPerUnit: number;          // ΔH = H0 - H1 (Hv 미사용)
  savingsRate: number | null;       // (H0 - H1) / H0, null when H0 === 0 (display N/A)
  rawMonthlyNetSavedMH: number;     // (H0 - H1) * N (음수 보존)
  effectiveMonthlyNetSavedMH: number; // 데이터 미확보/적용불가 시 0, 그 외 음수 포함 실측값 보존
  reallocationContributableMH: number; // max(0, effectiveMonthlyNetSavedMH) (음수 시 재배치 가능 공수 0 제한)
  negativeSavingsWarning: boolean;
  zeroH0Warning: boolean;
  capacity24x7Warning: boolean;
}

export interface ComputedEmployeeActivityRow extends EmployeeActivityMapping {
  employeeName: string;
  employeeGrade: string;
  activityName: string;
  measurementUnit: ActivityMeasurementUnit;
  savedMH: number;                  // H0_{e,i} - H1_{e,i} (음수 보존)
  isActivityReconciled: boolean;
  isHeld: boolean;
}

export interface ActivityReconciliationRow {
  activityId: string;
  activityName: string;
  measurementUnit: ActivityMeasurementUnit;
  activitySavedMH: number;          // Hsave_i (영역 1)
  mappedEmployeeSavedMH: number;    // ∑_e Hsave_{e,i} (영역 2)
  diffMH: number;                   // mappedEmployeeSavedMH - activitySavedMH
  mappingCount: number;
  isReconciled: boolean;
  isHeld: boolean;
  statusLabel: '일치(확정)' | '불일치(확정 보류)' | '미확보(0MH)';
}

export interface ComputedEmployeePoolRow {
  employeeId: string;
  employeeName: string;
  grade: string;
  companyId: string;
  systemId: string;
  monthlyCapacityMH: number;        // 월간 유효 업무 가능시간
  hourlyLaborCost: number;          // 시간당 인력원가
  hourlyBillingRate: number;        // 시간당 청구단가
  isContractRateApplied: boolean;
  beforeExistingMH: number;         // AI 적용 전 기존 업무 투입공수
  afterExistingMH: number;          // AI 적용 후 기존 업무 투입공수
  essentialOperatingMH: number;     // 기존 업무 필수 운영시간
  preExistingIdleMH: number;        // 기존 유휴공수 (AI 재배치 Pool 제외)
  rawSavedMH: number;               // 인력별 전체 절감공수 (∑_i Hsave_{e,i})
  confirmedSavedMH: number;         // 정합성 일치 Activity 기준 절감공수
  heldSavedMH: number;              // 정합성 불일치로 확정 보류된 절감공수
  reallocationPoolMH: number;       // Hpool_e (음수 금지, 필수운영/월간가용 상한 적용)
  essentialViolation: boolean;      // 기존 필수 운영시간 미달 경고
  capacityCappedWarning: boolean;   // 월간 유효 업무시간 상한 도달
  p1AssignedMH: number;
  p2AssignedMH: number;
  p3AssignedMH: number;
  totalAssignedMH: number;          // ∑_p assignedMH_{e,p}
  unassignedMH: number;             // max(0, Hpool_e - totalAssignedMH)
  overAllocatedMH: number;          // max(0, totalAssignedMH - Hpool_e)
  isOverAllocated: boolean;         // V04 위반
}

export interface ComputedProjectAssignmentRow extends EmployeeProjectAssignment {
  employeeName: string;
  employeeGrade: string;
  projectCode: string;
  projectName: string;
  projectDemandMH: number;
  isContractConfirmed: boolean;
  appliedBillingRate: number;
  appliedLaborCostRate: number;
  revenue: number;
  laborCost: number;
  allocatedProjectOtherCost: number;
  totalCost: number;
  contributionProfit: number;
  isDuplicateWarning: boolean;      // V06 위반
  containsAiCostWarning: boolean;   // V08 위반
}

export interface ComputedProjectSummaryRow {
  projectId: string;
  projectCode: string;
  projectName: string;
  companyId: string;
  projectType: 'P1' | 'P2' | 'P3';
  contractStatus: string;
  isContractConfirmed: boolean;
  demandMH: number;                 // Hdemand_p
  assignedMH: number;               // ∑_e assignedMH_{e,p}
  remainingDemandMH: number;
  overDemandMH: number;
  isDemandExceeded: boolean;        // V05 위반
  masterContractAmount: number;
  revenue: number;                  // Revenue_p
  laborCost: number;                // LaborCost_p
  otherProjectCost: number;         // OtherCost_p (비-AI 원가)
  totalCost: number;                // Cost_p = LaborCost_p + OtherCost_p
  contributionProfit: number;       // P_p = Revenue_p - Cost_p
  assignedEmployeeCount: number;
  hasAiCostContamination: boolean;  // V08
}

export type ValidationRuleCode =
  | 'V01' | 'V02' | 'V03' | 'V04' | 'V05' | 'V06'
  | 'V07' | 'V08' | 'V09' | 'V10' | 'V11' | 'V12';

export interface GovernanceValidationRule {
  code: ValidationRuleCode;
  title: string;
  status: '정상' | '주의' | '오류';
  detail: string;
  affectedArea: string;
}

export interface AiBenefitValidationIssue {
  id: string;
  severity: '정보' | '주의' | '경고';
  ruleRef: string;
  message: string;
}

export interface AiBenefitSimulationResult {
  scopedCompanyId: string;
  periodMonths: number;
  isProvisional: boolean;

  // Area 1: Activity Productivity (ΔH = H0 - H1, no Hv)
  smUnitRows: ComputedAnalysisUnitRow[];
  siUnitRows: ComputedAnalysisUnitRow[];
  allUnitRows: ComputedAnalysisUnitRow[];
  totalH0MonthlyMH: number;
  totalH1MonthlyMH: number;
  totalNetSavedMH: number;              // signed sum of effectiveMonthlyNetSavedMH
  totalContributableSavedMH: number;    // sum of max(0, effectiveMonthlyNetSavedMH)
  totalNetSavedFTE: number;
  overallSavingsRate: number | null;
  measuredUnitCount: number;
  simulatedAssumptionCount: number;
  unmeasuredUnitCount: number;
  negativeSavingsUnitCount: number;

  // Area 2: Employee x Activity Attribution & Pool
  employeeActivityRows: ComputedEmployeeActivityRow[];
  activityReconciliations: ActivityReconciliationRow[];
  reconciledActivityCount: number;
  heldActivityCount: number;
  employeePoolRows: ComputedEmployeePoolRow[];
  totalConfirmedPoolMH: number;         // ∑_e Hpool_e
  totalHeldSavedMH: number;             // 확정 보류 MH

  // Area 3: Employee x Project Redeployment
  assignmentRows: ComputedProjectAssignmentRow[];
  projectRows: ComputedProjectSummaryRow[];
  p1AssignedMH: number;
  p2AssignedMH: number;
  p3AssignedMH: number;
  totalAssignedMH: number;
  totalAssignedFTE: number;
  totalUnassignedPoolMH: number;

  // Area 4: VNTG Economic Benefit (B_V = P = P1 + P2 + P3, S removed)
  vntgP1Revenue: number;
  vntgP2Revenue: number;
  vntgP3Revenue: number;
  vntgP1Cost: number;
  vntgP2Cost: number;
  vntgP3Cost: number;
  vntgP1Profit: number;
  vntgP2Profit: number;
  vntgP3Profit: number;
  vntgTotalRevenue: number;
  vntgTotalLaborCost: number;
  vntgTotalOtherCost: number;
  vntgTotalCost: number;
  vntgRedeploymentProfitP: number;
  vntgTotalBenefitBV: number;           // B_V = P

  // Area 5: AI Feasibility Validation (N = B_V - A)
  aiCostFromCosting: number;
  aiCostAdditional: number;
  aiCostTotalA: number;
  netFeasibilityN: number;              // N = B_V - A
  feasibilityStatus: AiFeasibilityStatus;

  // Area 6: AI Cost Attribution (4-category) & Recovery Simulation
  aiDirectCost: number;                 // A_direct
  aiSharedCost: number;                 // A_shared
  aiVntgOwnCost: number;                // A_vntg (excluded from A_eligible)
  aiFutureInvestCost: number;           // A_future (excluded from A_eligible)
  aiCostItems: AiCostBreakdownItem[];
  aiEligibleCost: number;               // A_eligible = A_direct + A_shared
  recoveryRate: number;                 // 0 ~ 1
  aiRecoveredAmountAC: number;          // A_C = round(A_eligible * recoveryRate)
  vntgAiBurdenAV: number;               // A_V = A - A_C
  affiliateRebateR: number;             // R
  recoveryIncludedInToBePrice: boolean;
  vntgNetFinancialImpactNV: number;     // N_V = B_V - A + A_C - R
  affiliateBillingDelta: number;        // ΔBill_C = (included ? 0 : A_C) - R
  unviableRecoveryWarning: boolean;     // V12: B_V <= A && recoveryRate > 0

  // V01 ~ V12 Governance Checklist
  validationRules: GovernanceValidationRule[];
  validationIssues: AiBenefitValidationIssue[];
}

export interface ComputeAiBenefitOptions {
  companyId?: string;
  systemId?: string;
  employees?: Employee[];
  activities?: Activity[];
  projectMaster?: ProjectMasterItem[];
  aiCostBreakdown?: AiCostBreakdown;
  costingAiCostMonthly?: number;
}

export function computeAiBenefitSimulation(
  modelInput: AiBenefitModelConfig | undefined,
  options: ComputeAiBenefitOptions = {}
): AiBenefitSimulationResult {
  const model = modelInput ?? createDefaultAiBenefitModel();
  const scopedCompanyId =
    options.companyId && options.companyId !== 'ALL' ? options.companyId : 'ALL';
  const periodMonths = Math.max(1, model.periodMonths ?? 12);

  const employees = options.employees ?? [];
  const activities = options.activities ?? [];
  const projectMaster = options.projectMaster ?? [];

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const actMap = new Map(activities.map((a) => [a.id, a]));
  const projMap = new Map(projectMaster.map((p) => [p.id, p]));

  const matchesCompany = (companyId: string) =>
    scopedCompanyId === 'ALL' ||
    companyId === 'ALL' ||
    companyId === 'COMMON' ||
    companyId === scopedCompanyId;

  const validationIssues: AiBenefitValidationIssue[] = [];

  // =========================================================================
  // AREA 1: Activity-level AI Productivity (ΔH = H0 - H1, no Hv)
  // =========================================================================
  const scopedUnits = (model.analysisUnits ?? []).filter((u) => matchesCompany(u.companyId));

  let totalH0MonthlyMH = 0;
  let totalH1MonthlyMH = 0;
  let totalNetSavedMH = 0;
  let totalContributableSavedMH = 0;
  let measuredUnitCount = 0;
  let simulatedAssumptionCount = 0;
  let unmeasuredUnitCount = 0;
  let negativeSavingsUnitCount = 0;
  let negativeInputCount = 0;
  let zeroH0UnitCount = 0;
  let capacity24x7ViolationCount = 0;

  const allUnitRows: ComputedAnalysisUnitRow[] = scopedUnits.map((u) => {
    const masterAct = actMap.get(u.activityId);
    const measurementUnit: ActivityMeasurementUnit =
      u.measurementUnit ?? masterAct?.measurementUnit ?? '장애건';
    const measurementPeriod = u.measurementPeriod ?? masterAct?.measurementPeriod ?? '월간';
    const is24x7CapacityOnly = u.is24x7CapacityOnly ?? masterAct?.is24x7CapacityOnly ?? false;

    const rawH0 = u.h0PerUnit;
    const rawH1 = u.h1PerUnit;
    const rawVol = u.monthlyVolume;

    if (rawH0 < 0 || rawH1 < 0 || rawVol < 0) {
      negativeInputCount += 1;
    }

    const h0 = Math.max(0, rawH0);
    const h1 = Math.max(0, rawH1);
    const volume = Math.max(0, rawVol);

    const netSavedPerUnit = Number((h0 - h1).toFixed(4));
    const savingsRate = h0 > 0 ? netSavedPerUnit / h0 : null;
    const rawMonthlyNetSavedMH = Number((netSavedPerUnit * volume).toFixed(4));

    const isUnmeasured = u.dataStatus === '데이터 미확보';
    const isNotApplicable = u.readinessGrade === '적용 불가';

    if (isUnmeasured) unmeasuredUnitCount += 1;
    else if (u.dataStatus === '시뮬레이션 가정' || u.isAssumption) simulatedAssumptionCount += 1;
    else measuredUnitCount += 1;

    const zeroH0Warning = !isUnmeasured && !isNotApplicable && h0 === 0;
    if (zeroH0Warning) zeroH0UnitCount += 1;

    const negativeSavingsWarning = !isUnmeasured && !isNotApplicable && netSavedPerUnit < 0;
    if (negativeSavingsWarning) {
      negativeSavingsUnitCount += 1;
      validationIssues.push({
        id: `VAL-V02-${u.id}`,
        severity: '경고',
        ruleRef: 'V02 (음수 절감 경고)',
        message: `[${u.activityName}] AI 적용 후 총투입공수(H1=${h1})가 기준공수(H0=${h0})를 초과하여 순절감공수가 음수(${rawMonthlyNetSavedMH.toFixed(1)} MH)입니다. 실측값은 보존하며 재배치 가능 공수는 0 MH로 제한됩니다.`,
      });
    }

    const capacity24x7Warning =
      !isUnmeasured &&
      Boolean(is24x7CapacityOnly) &&
      measurementUnit === '운영시간' &&
      h0 >= 24;
    if (capacity24x7Warning) {
      capacity24x7ViolationCount += 1;
      validationIssues.push({
        id: `VAL-24X7-${u.id}`,
        severity: '경고',
        ruleRef: '1-1 (24/7 상시대기 구분)',
        message: `[${u.activityName}] 24/7 상시 운영 용량을 24MH 작업공수로 산정할 수 없습니다. 실제 장애 대응공수와 구분하여 입력하세요.`,
      });
    }

    const effectiveMonthlyNetSavedMH =
      isUnmeasured || isNotApplicable ? 0 : rawMonthlyNetSavedMH;
    const reallocationContributableMH = Math.max(0, effectiveMonthlyNetSavedMH);

    if (!isUnmeasured && !isNotApplicable) {
      totalH0MonthlyMH += h0 * volume;
      totalH1MonthlyMH += h1 * volume;
      totalNetSavedMH += effectiveMonthlyNetSavedMH;
      totalContributableSavedMH += reallocationContributableMH;
    }

    return {
      ...u,
      measurementUnit,
      measurementPeriod,
      is24x7CapacityOnly,
      basisUnitLabel: getMeasurementBasisUnit(measurementUnit),
      netSavedPerUnit,
      savingsRate,
      rawMonthlyNetSavedMH,
      effectiveMonthlyNetSavedMH,
      reallocationContributableMH,
      negativeSavingsWarning,
      zeroH0Warning,
      capacity24x7Warning,
    };
  });

  const smUnitRows = allUnitRows.filter((u) => u.domainType === 'SM');
  const siUnitRows = allUnitRows.filter((u) => u.domainType === 'SI');
  const overallSavingsRate = totalH0MonthlyMH > 0 ? totalNetSavedMH / totalH0MonthlyMH : null;

  // =========================================================================
  // AREA 2: Employee x Activity Mapping & Reconciliation (V03)
  // =========================================================================
  const scopedMappings = (model.employeeActivityMappings ?? []).filter((m) => {
    if (scopedCompanyId === 'ALL') return true;
    const emp = empMap.get(m.employeeId);
    return matchesCompany(m.companyId) || (emp ? matchesCompany(emp.companyId) : false);
  });

  // Aggregate Activity-level targets from Area 1 (keyed by activityId)
  const unitByActivityId = new Map<
    string,
    {
      activityName: string;
      measurementUnit: ActivityMeasurementUnit;
      activitySavedMH: number;
      reallocationContributableMH: number;
      isUnmeasuredOnly: boolean;
    }
  >();

  for (const u of allUnitRows) {
    const prev = unitByActivityId.get(u.activityId);
    const isUnm = u.dataStatus === '데이터 미확보' || u.readinessGrade === '적용 불가';
    if (!prev) {
      unitByActivityId.set(u.activityId, {
        activityName: u.activityName,
        measurementUnit: u.measurementUnit,
        activitySavedMH: u.effectiveMonthlyNetSavedMH,
        reallocationContributableMH: u.reallocationContributableMH,
        isUnmeasuredOnly: isUnm,
      });
    } else {
      unitByActivityId.set(u.activityId, {
        ...prev,
        activitySavedMH: Number((prev.activitySavedMH + u.effectiveMonthlyNetSavedMH).toFixed(4)),
        reallocationContributableMH: Number(
          (prev.reallocationContributableMH + u.reallocationContributableMH).toFixed(4)
        ),
        isUnmeasuredOnly: prev.isUnmeasuredOnly && isUnm,
      });
    }
  }

  // Group employee mappings by activityId
  const mappedSumByActivity = new Map<string, { sum: number; count: number }>();
  for (const m of scopedMappings) {
    const saved = m.dataStatus === '데이터 미확보' ? 0 : Number((m.beforeMH - m.afterMH).toFixed(4));
    const prev = mappedSumByActivity.get(m.activityId) ?? { sum: 0, count: 0 };
    mappedSumByActivity.set(m.activityId, {
      sum: Number((prev.sum + saved).toFixed(4)),
      count: prev.count + 1,
    });
  }

  const allReconcileActivityIds = Array.from(
    new Set([...unitByActivityId.keys(), ...mappedSumByActivity.keys()])
  );

  const reconciledActivitySet = new Set<string>();
  const activityReconciliations: ActivityReconciliationRow[] = [];

  for (const actId of allReconcileActivityIds) {
    const unitAgg = unitByActivityId.get(actId);
    const mapAgg = mappedSumByActivity.get(actId) ?? { sum: 0, count: 0 };
    const masterAct = actMap.get(actId);

    const activitySavedMH = unitAgg?.activitySavedMH ?? 0;
    const mappedEmployeeSavedMH = mapAgg.sum;
    const diffMH = Number((mappedEmployeeSavedMH - activitySavedMH).toFixed(4));

    const isUnmeasuredOnly = Boolean(unitAgg?.isUnmeasuredOnly && mapAgg.count === 0);
    const isReconciled = isUnmeasuredOnly || Math.abs(diffMH) <= RECON_TOLERANCE;
    const isHeld = !isReconciled;

    if (isReconciled) {
      reconciledActivitySet.add(actId);
    } else {
      validationIssues.push({
        id: `VAL-V03-${actId}`,
        severity: '경고',
        ruleRef: 'V03 (Activity 정합성 불일치)',
        message: `[${unitAgg?.activityName ?? masterAct?.name ?? actId}] Activity 총절감공수(${activitySavedMH.toFixed(1)} MH)와 인력별 합계(${mappedEmployeeSavedMH.toFixed(1)} MH) 간 ${diffMH > 0 ? '+' : ''}${diffMH.toFixed(1)} MH 차이가 발생하여 재배치 가능 공수 확정이 보류되었습니다.`,
      });
    }

    activityReconciliations.push({
      activityId: actId,
      activityName: unitAgg?.activityName ?? masterAct?.name ?? actId,
      measurementUnit: unitAgg?.measurementUnit ?? masterAct?.measurementUnit ?? '장애건',
      activitySavedMH,
      mappedEmployeeSavedMH,
      diffMH,
      mappingCount: mapAgg.count,
      isReconciled,
      isHeld,
      statusLabel: isUnmeasuredOnly
        ? '미확보(0MH)'
        : isReconciled
          ? '일치(확정)'
          : '불일치(확정 보류)',
    });
  }

  const reconciledActivityCount = activityReconciliations.filter(
    (r) => r.statusLabel === '일치(확정)'
  ).length;
  const heldActivityCount = activityReconciliations.filter((r) => r.isHeld).length;

  const employeeActivityRows: ComputedEmployeeActivityRow[] = scopedMappings.map((m) => {
    const emp = empMap.get(m.employeeId);
    const unitAgg = unitByActivityId.get(m.activityId);
    const masterAct = actMap.get(m.activityId);
    const savedMH = m.dataStatus === '데이터 미확보' ? 0 : Number((m.beforeMH - m.afterMH).toFixed(4));
    const isActivityReconciled = reconciledActivitySet.has(m.activityId);

    return {
      ...m,
      employeeName: emp?.name ?? m.employeeId,
      employeeGrade: emp?.grade ?? '-',
      activityName: unitAgg?.activityName ?? masterAct?.name ?? m.activityId,
      measurementUnit: unitAgg?.measurementUnit ?? masterAct?.measurementUnit ?? '장애건',
      savedMH,
      isActivityReconciled,
      isHeld: !isActivityReconciled,
    };
  });

  // =========================================================================
  // AREA 3: Employee x Project Assignments & Per-Employee Pool Validation
  // =========================================================================
  const scopedAssignments = (model.employeeProjectAssignments ?? []).filter((a) => {
    if (scopedCompanyId === 'ALL') return true;
    const proj = projMap.get(a.projectId);
    const emp = empMap.get(a.employeeId);
    return (
      (proj ? matchesCompany(proj.companyId) : false) ||
      (emp ? matchesCompany(emp.companyId) : false)
    );
  });

  // Detect duplicate (employeeId, assignmentPeriod, projectId) — V06
  const dupCounter = new Map<string, number>();
  for (const a of scopedAssignments) {
    const key = `${a.employeeId}::${a.assignmentPeriod}::${a.projectId}`;
    dupCounter.set(key, (dupCounter.get(key) ?? 0) + 1);
  }
  const duplicateAssignmentKeys = new Set(
    Array.from(dupCounter.entries())
      .filter(([, count]) => count > 1)
      .map(([k]) => k)
  );

  // Build per-employee pool rows
  const involvedEmpIds = Array.from(
    new Set([
      ...employeeActivityRows.map((r) => r.employeeId),
      ...scopedAssignments.map((a) => a.employeeId),
    ])
  );

  let essentialViolationCount = 0;
  let overAllocatedEmpCount = 0;
  let totalConfirmedPoolMH = 0;
  let totalHeldSavedMH = 0;

  const employeePoolMap = new Map<string, ComputedEmployeePoolRow>();

  for (const empId of involvedEmpIds) {
    const emp = empMap.get(empId);
    const rates = emp
      ? getEmployeeHourlyRates(emp)
      : {
          monthlyCapacityMH: HOURS_PER_FTE,
          hourlyLaborCost: 50000,
          hourlyBillingRate: 100000,
          isContractRateApplied: false,
        };

    const empMappings = employeeActivityRows.filter((r) => r.employeeId === empId);
    const empAssignments = scopedAssignments.filter((a) => a.employeeId === empId);

    const beforeExistingMH = Number(
      empMappings.reduce((s, r) => s + Math.max(0, r.beforeMH), 0).toFixed(2)
    );
    const afterExistingMH = Number(
      empMappings.reduce((s, r) => s + Math.max(0, r.afterMH), 0).toFixed(2)
    );
    const essentialOperatingMH = Number(
      empMappings.reduce((s, r) => s + Math.max(0, r.essentialOperatingMH ?? 0), 0).toFixed(2)
    );
    const preExistingIdleMH = Number(
      Math.max(0, rates.monthlyCapacityMH - beforeExistingMH).toFixed(2)
    );

    const rawSavedMH = Number(empMappings.reduce((s, r) => s + r.savedMH, 0).toFixed(2));
    const confirmedSavedMH = Number(
      empMappings
        .filter((r) => r.isActivityReconciled)
        .reduce((s, r) => s + r.savedMH, 0)
        .toFixed(2)
    );
    const heldSavedMH = Number(
      empMappings
        .filter((r) => r.isHeld)
        .reduce((s, r) => s + r.savedMH, 0)
        .toFixed(2)
    );

    // Existing essential operating time check
    const essentialViolation =
      essentialOperatingMH > 0 && afterExistingMH < essentialOperatingMH - RECON_TOLERANCE;
    if (essentialViolation) {
      essentialViolationCount += 1;
      validationIssues.push({
        id: `VAL-ESS-${empId}`,
        severity: '경고',
        ruleRef: '3-2 (필수 운영시간 미달)',
        message: `[${emp?.name ?? empId}] AI 적용 후 기존업무 투입공수(${afterExistingMH.toFixed(1)} MH)가 필수 운영시간(${essentialOperatingMH.toFixed(1)} MH)보다 낮아 재배치 가능 공수가 제한됩니다.`,
      });
    }

    // Reallocation pool Hpool_e:
    // - Strictly from confirmed AI net savings (never includes pre-existing idle time)
    // - Never negative
    // - Respects essential operating time and monthly capacity limit
    const basePoolCandidate = Math.max(0, confirmedSavedMH);
    const essentialShortfall = essentialViolation
      ? essentialOperatingMH - afterExistingMH
      : 0;
    const afterEssentialPool = Math.max(0, basePoolCandidate - essentialShortfall);
    const capacityHeadroom = Math.max(
      0,
      rates.monthlyCapacityMH - Math.max(afterExistingMH, essentialOperatingMH)
    );
    const capacityCappedWarning = afterEssentialPool > capacityHeadroom + RECON_TOLERANCE;
    const reallocationPoolMH = Number(
      Math.max(0, Math.min(afterEssentialPool, capacityHeadroom)).toFixed(2)
    );

    const p1AssignedMH = Number(
      empAssignments
        .filter((a) => a.projectType === 'P1')
        .reduce((s, a) => s + Math.max(0, a.assignedMH), 0)
        .toFixed(2)
    );
    const p2AssignedMH = Number(
      empAssignments
        .filter((a) => a.projectType === 'P2')
        .reduce((s, a) => s + Math.max(0, a.assignedMH), 0)
        .toFixed(2)
    );
    const p3AssignedMH = Number(
      empAssignments
        .filter((a) => a.projectType === 'P3')
        .reduce((s, a) => s + Math.max(0, a.assignedMH), 0)
        .toFixed(2)
    );
    const totalAssignedMH = Number((p1AssignedMH + p2AssignedMH + p3AssignedMH).toFixed(2));
    const isOverAllocated = totalAssignedMH > reallocationPoolMH + RECON_TOLERANCE;
    const overAllocatedMH = isOverAllocated
      ? Number((totalAssignedMH - reallocationPoolMH).toFixed(2))
      : 0;
    const unassignedMH = Number(Math.max(0, reallocationPoolMH - totalAssignedMH).toFixed(2));

    if (isOverAllocated) {
      overAllocatedEmpCount += 1;
      validationIssues.push({
        id: `VAL-V04-${empId}`,
        severity: '경고',
        ruleRef: 'V04 (인력 Pool 초과)',
        message: `[${emp?.name ?? empId}] 프로젝트 배정공수 합계(${totalAssignedMH.toFixed(1)} MH)가 인력별 재배치 Pool(${reallocationPoolMH.toFixed(1)} MH)을 ${overAllocatedMH.toFixed(1)} MH 초과했습니다.`,
      });
    }

    totalConfirmedPoolMH = Number((totalConfirmedPoolMH + reallocationPoolMH).toFixed(2));
    totalHeldSavedMH = Number((totalHeldSavedMH + Math.max(0, heldSavedMH)).toFixed(2));

    const poolRow: ComputedEmployeePoolRow = {
      employeeId: empId,
      employeeName: emp?.name ?? empId,
      grade: emp?.grade ?? '-',
      companyId: emp?.companyId ?? 'COMMON',
      systemId: emp?.systemId ?? 'COMMON',
      monthlyCapacityMH: rates.monthlyCapacityMH,
      hourlyLaborCost: rates.hourlyLaborCost,
      hourlyBillingRate: rates.hourlyBillingRate,
      isContractRateApplied: rates.isContractRateApplied,
      beforeExistingMH,
      afterExistingMH,
      essentialOperatingMH,
      preExistingIdleMH,
      rawSavedMH,
      confirmedSavedMH,
      heldSavedMH,
      reallocationPoolMH,
      essentialViolation,
      capacityCappedWarning,
      p1AssignedMH,
      p2AssignedMH,
      p3AssignedMH,
      totalAssignedMH,
      unassignedMH,
      overAllocatedMH,
      isOverAllocated,
    };

    employeePoolMap.set(empId, poolRow);
  }

  const employeePoolRows = Array.from(employeePoolMap.values()).sort(
    (a, b) => b.reallocationPoolMH - a.reallocationPoolMH || a.employeeName.localeCompare(b.employeeName)
  );

  // =========================================================================
  // AREA 4: Project-level Aggregation & VNTG Benefit (B_V = P = P1 + P2 + P3)
  // =========================================================================
  // Pre-compute assigned MH per project to distribute master non-AI extra cost cleanly once per project
  const assignedMHByProject = new Map<string, number>();
  for (const a of scopedAssignments) {
    assignedMHByProject.set(
      a.projectId,
      Number(((assignedMHByProject.get(a.projectId) ?? 0) + Math.max(0, a.assignedMH)).toFixed(4))
    );
  }

  let aiCostContaminationCount = 0;

  const assignmentRows: ComputedProjectAssignmentRow[] = scopedAssignments.map((a) => {
    const emp = empMap.get(a.employeeId);
    const proj = projMap.get(a.projectId);
    const rates = emp
      ? getEmployeeHourlyRates(emp)
      : {
          monthlyCapacityMH: HOURS_PER_FTE,
          hourlyLaborCost: 50000,
          hourlyBillingRate: 100000,
          isContractRateApplied: false,
        };

    const mh = Math.max(0, a.assignedMH);
    const appliedBillingRate =
      a.billingRate > 0 ? a.billingRate : (proj?.unitPricePerMH ?? rates.hourlyBillingRate);
    const appliedLaborCostRate =
      typeof a.laborCostRate === 'number' && a.laborCostRate >= 0
        ? a.laborCostRate
        : rates.hourlyLaborCost;

    const isContractConfirmed = proj ? proj.contractStatus === '확정' : true;
    const revenue = isContractConfirmed ? Math.round(mh * appliedBillingRate) : 0;
    const laborCost = isContractConfirmed ? Math.round(mh * appliedLaborCostRate) : 0;

    const masterOtherCost = proj
      ? Math.max(0, proj.additionalOutsourcingCost) +
        Math.max(0, proj.additionalLicenseCost) +
        Math.max(0, proj.additionalHiringCost) +
        Math.max(0, proj.additionalOtherOpCost)
      : 0;
    const projTotalMH = assignedMHByProject.get(a.projectId) ?? 0;
    const shareOfProj = projTotalMH > 0 ? mh / projTotalMH : 0;
    const allocatedProjectOtherCost = isContractConfirmed
      ? Math.round(masterOtherCost * shareOfProj + Math.max(0, a.otherProjectCost ?? 0))
      : 0;

    const totalCost = laborCost + allocatedProjectOtherCost;
    const contributionProfit = revenue - totalCost;

    const dupKey = `${a.employeeId}::${a.assignmentPeriod}::${a.projectId}`;
    const isDuplicateWarning = duplicateAssignmentKeys.has(dupKey);
    const containsAiCostWarning = Boolean(a.containsAiCost);

    if (containsAiCostWarning) {
      aiCostContaminationCount += 1;
      validationIssues.push({
        id: `VAL-V08-${a.id}`,
        severity: '경고',
        ruleRef: 'V08 (프로젝트 원가 AI 비용 중복)',
        message: `[${proj?.name ?? a.projectId}] 배정 원가에 AI 비용이 포함되어 있습니다. AI 비용은 영역 5·6에서 별도 집계하므로 프로젝트 원가에서 제외하세요.`,
      });
    }

    return {
      ...a,
      employeeName: emp?.name ?? a.employeeId,
      employeeGrade: emp?.grade ?? '-',
      projectCode: proj?.projectCode ?? a.projectId,
      projectName: proj?.name ?? a.projectId,
      projectDemandMH: proj?.plannedMH ?? mh,
      isContractConfirmed,
      appliedBillingRate,
      appliedLaborCostRate,
      revenue,
      laborCost,
      allocatedProjectOtherCost,
      totalCost,
      contributionProfit,
      isDuplicateWarning,
      containsAiCostWarning,
    };
  });

  if (duplicateAssignmentKeys.size > 0) {
    validationIssues.push({
      id: 'VAL-V06-DUP',
      severity: '경고',
      ruleRef: 'V06 (중복 배정 금지)',
      message: `동일 인력·동일 기간·동일 프로젝트 중복 배정이 ${duplicateAssignmentKeys.size}건 감지되었습니다.`,
    });
  }

  // Group project summaries across all assigned projects + scoped active master projects
  const projectIdsInScope = Array.from(
    new Set([
      ...assignmentRows.map((a) => a.projectId),
      ...projectMaster.filter((p) => p.isActive && matchesCompany(p.companyId)).map((p) => p.id),
    ])
  );

  let demandExceededProjectCount = 0;

  let vntgP1Revenue = 0;
  let vntgP2Revenue = 0;
  let vntgP3Revenue = 0;
  let vntgP1Cost = 0;
  let vntgP2Cost = 0;
  let vntgP3Cost = 0;
  let vntgP1Profit = 0;
  let vntgP2Profit = 0;
  let vntgP3Profit = 0;
  let vntgTotalRevenue = 0;
  let vntgTotalLaborCost = 0;
  let vntgTotalOtherCost = 0;
  let p1AssignedMH = 0;
  let p2AssignedMH = 0;
  let p3AssignedMH = 0;

  const projectRows: ComputedProjectSummaryRow[] = projectIdsInScope.map((projectId) => {
    const proj = projMap.get(projectId);
    const rows = assignmentRows.filter((r) => r.projectId === projectId);
    const projectType = proj?.category ?? rows[0]?.projectType ?? 'P2';
    const isContractConfirmed = proj ? proj.contractStatus === '확정' : true;
    const demandMH = proj ? Math.max(0, proj.plannedMH) : rows.reduce((s, r) => s + r.assignedMH, 0);
    const assignedMH = Number(rows.reduce((s, r) => s + Math.max(0, r.assignedMH), 0).toFixed(2));
    const isDemandExceeded = proj ? assignedMH > demandMH + RECON_TOLERANCE : false;
    const overDemandMH = isDemandExceeded ? Number((assignedMH - demandMH).toFixed(2)) : 0;
    const remainingDemandMH = Number(Math.max(0, demandMH - assignedMH).toFixed(2));

    if (isDemandExceeded) {
      demandExceededProjectCount += 1;
      validationIssues.push({
        id: `VAL-V05-${projectId}`,
        severity: '경고',
        ruleRef: 'V05 (프로젝트 수요 초과)',
        message: `[${proj?.name ?? projectId}] 배정공수 합계(${assignedMH.toFixed(1)} MH)가 프로젝트 필요공수(${demandMH.toFixed(1)} MH)를 ${overDemandMH.toFixed(1)} MH 초과했습니다.`,
      });
    }

    const revenue = isContractConfirmed ? rows.reduce((s, r) => s + r.revenue, 0) : 0;
    const laborCost = isContractConfirmed ? rows.reduce((s, r) => s + r.laborCost, 0) : 0;

    // Master non-AI extra cost applied ONCE per project when assignedMH > 0, plus any explicit assignment otherProjectCost
    const masterOtherCost =
      proj && assignedMH > 0
        ? Math.max(0, proj.additionalOutsourcingCost) +
          Math.max(0, proj.additionalLicenseCost) +
          Math.max(0, proj.additionalHiringCost) +
          Math.max(0, proj.additionalOtherOpCost)
        : 0;
    const assignmentExtraOtherCost = rows.reduce(
      (s, r) => s + Math.max(0, r.otherProjectCost ?? 0),
      0
    );
    const otherProjectCost = isContractConfirmed
      ? Math.round(masterOtherCost + assignmentExtraOtherCost)
      : 0;

    const totalCost = laborCost + otherProjectCost;
    const contributionProfit = revenue - totalCost;

    const uniqueEmps = new Set(rows.map((r) => r.employeeId));
    const hasAiCostContamination = rows.some((r) => r.containsAiCostWarning);

    if (isContractConfirmed) {
      vntgTotalRevenue += revenue;
      vntgTotalLaborCost += laborCost;
      vntgTotalOtherCost += otherProjectCost;

      if (projectType === 'P1') {
        p1AssignedMH = Number((p1AssignedMH + assignedMH).toFixed(2));
        vntgP1Revenue += revenue;
        vntgP1Cost += totalCost;
        vntgP1Profit += contributionProfit;
      } else if (projectType === 'P2') {
        p2AssignedMH = Number((p2AssignedMH + assignedMH).toFixed(2));
        vntgP2Revenue += revenue;
        vntgP2Cost += totalCost;
        vntgP2Profit += contributionProfit;
      } else {
        p3AssignedMH = Number((p3AssignedMH + assignedMH).toFixed(2));
        vntgP3Revenue += revenue;
        vntgP3Cost += totalCost;
        vntgP3Profit += contributionProfit;
      }
    }

    return {
      projectId,
      projectCode: proj?.projectCode ?? projectId,
      projectName: proj?.name ?? projectId,
      companyId: proj?.companyId ?? 'ALL',
      projectType,
      contractStatus: proj?.contractStatus ?? '확정',
      isContractConfirmed,
      demandMH,
      assignedMH,
      remainingDemandMH,
      overDemandMH,
      isDemandExceeded,
      masterContractAmount: proj?.contractAmount ?? Math.round(demandMH * (proj?.unitPricePerMH ?? 0)),
      revenue,
      laborCost,
      otherProjectCost,
      totalCost,
      contributionProfit,
      assignedEmployeeCount: uniqueEmps.size,
      hasAiCostContamination,
    };
  });

  const totalAssignedMH = Number((p1AssignedMH + p2AssignedMH + p3AssignedMH).toFixed(2));
  const totalUnassignedPoolMH = Number(
    Math.max(0, totalConfirmedPoolMH - totalAssignedMH).toFixed(2)
  );
  const vntgTotalCost = vntgTotalLaborCost + vntgTotalOtherCost;
  // B_V = P = P1 + P2 + P3 (S concept removed per approved plan)
  const vntgRedeploymentProfitP = vntgP1Profit + vntgP2Profit + vntgP3Profit;
  const vntgTotalBenefitBV = vntgRedeploymentProfitP;

  // =========================================================================
  // AREA 5 & 6: AI Cost Attribution (4-Category), Feasibility & Recovery Rate
  // =========================================================================
  const baseBreakdown: AiCostBreakdown = options.aiCostBreakdown ?? {
    direct: 0,
    shared: Math.max(0, Math.round(options.costingAiCostMonthly ?? 0)),
    vntgOwn: 0,
    futureInvestment: 0,
    eligible: Math.max(0, Math.round(options.costingAiCostMonthly ?? 0)),
    total: Math.max(0, Math.round(options.costingAiCostMonthly ?? 0)),
    items: [],
  };

  let aiDirectCost = model.useCostingAiCostForA ? baseBreakdown.direct : 0;
  let aiSharedCost = model.useCostingAiCostForA ? baseBreakdown.shared : 0;
  let aiVntgOwnCost = model.useCostingAiCostForA ? baseBreakdown.vntgOwn : 0;
  let aiFutureInvestCost = model.useCostingAiCostForA ? baseBreakdown.futureInvestment : 0;
  const aiCostFromCosting = model.useCostingAiCostForA ? baseBreakdown.total : 0;

  const aiCostAdditional = Math.max(0, Math.round(model.additionalAiCostMonthly ?? 0));
  const extraClass: AiCostClassification = model.additionalAiCostClassification ?? '계열사 공통비';
  if (aiCostAdditional > 0) {
    if (extraClass === '계열사 직접비') aiDirectCost += aiCostAdditional;
    else if (extraClass === '계열사 공통비') aiSharedCost += aiCostAdditional;
    else if (extraClass === 'VNTG 자체비용') aiVntgOwnCost += aiCostAdditional;
    else aiFutureInvestCost += aiCostAdditional;
  }

  const aiCostTotalA = aiDirectCost + aiSharedCost + aiVntgOwnCost + aiFutureInvestCost;
  const aiEligibleCost = aiDirectCost + aiSharedCost; // Strictly excludes VNTG 자체비용 & 미래 투자비용 (V09)

  const netFeasibilityN = vntgTotalBenefitBV - aiCostTotalA;
  const feasibilityStatus: AiFeasibilityStatus =
    netFeasibilityN > 0
      ? '경제성 확보'
      : netFeasibilityN === 0
        ? '손익분기'
        : '경제성 미확보';

  const recoveryRate = Math.min(1, Math.max(0, model.recoveryRate ?? 0));
  const aiRecoveredAmountAC = Math.round(aiEligibleCost * recoveryRate);
  const vntgAiBurdenAV = aiCostTotalA - aiRecoveredAmountAC;
  const affiliateRebateR = Math.max(0, Math.round(model.affiliateRebateAmount ?? 0));
  const recoveryIncludedInToBePrice = Boolean(model.recoveryIncludedInToBePrice);

  // N_V = B_V - A + A_C - R
  const vntgNetFinancialImpactNV =
    vntgTotalBenefitBV - aiCostTotalA + aiRecoveredAmountAC - affiliateRebateR;

  // ΔBill_C = (To-Be 기포함 시 0, 미포함 시 A_C) - R (V10 이중반영 방지)
  const affiliateBillingDelta = (recoveryIncludedInToBePrice ? 0 : aiRecoveredAmountAC) - affiliateRebateR;

  const unviableRecoveryWarning = vntgTotalBenefitBV <= aiCostTotalA && recoveryRate > 0;
  if (unviableRecoveryWarning) {
    validationIssues.push({
      id: 'VAL-V12-RECOVERY',
      severity: '경고',
      ruleRef: 'V12 (경제성 미확보 회수 경고)',
      message: `AI 도입 경제성이 미확보(B_V=${vntgTotalBenefitBV.toLocaleString()}원 ≤ A=${aiCostTotalA.toLocaleString()}원)된 상태에서 회수율 ${(recoveryRate * 100).toFixed(0)}%가 설정되었습니다. 회수율 적용 시 별도 계약 협의 근거가 필요합니다.`,
    });
  }

  // =========================================================================
  // V01 ~ V12 Structured Governance Validation Checklist
  // =========================================================================
  const assumptionMappingCount = employeeActivityRows.filter(
    (r) => r.isAssumption || r.dataStatus === '시뮬레이션 가정'
  ).length;
  const assumptionAssignCount = assignmentRows.filter((r) => r.isAssumption).length;
  const totalAssumptionItems =
    simulatedAssumptionCount + assumptionMappingCount + assumptionAssignCount;

  const validationRules: GovernanceValidationRule[] = [
    {
      code: 'V01',
      title: '기준공수(H0·H1) 유효성 및 24/7 구분',
      status:
        negativeInputCount > 0 || capacity24x7ViolationCount > 0
          ? '오류'
          : zeroH0UnitCount > 0
            ? '주의'
            : '정상',
      detail:
        negativeInputCount > 0
          ? `음수 공수/업무량 입력 ${negativeInputCount}건 탐지`
          : capacity24x7ViolationCount > 0
            ? `24/7 상시대기 공수 오산정 의심 ${capacity24x7ViolationCount}건`
            : zeroH0UnitCount > 0
              ? `H0=0 항목 ${zeroH0UnitCount}건 (절감률 N/A 처리)`
              : `전체 ${allUnitRows.length}개 Activity 공수 및 단위 정상`,
      affectedArea: '영역 1',
    },
    {
      code: 'V02',
      title: 'AI 적용 후 공수 증가(음수 절감) 검증',
      status: negativeSavingsUnitCount > 0 ? '주의' : '정상',
      detail:
        negativeSavingsUnitCount > 0
          ? `음수 순절감 Activity ${negativeSavingsUnitCount}건 (실측값 보존, 재배치 기여 0 MH 제한)`
          : '모든 활성 Activity 순절감공수 ≥ 0 MH',
      affectedArea: '영역 1',
    },
    {
      code: 'V03',
      title: 'Activity 총절감 vs 인력별 합계 정합성',
      status: heldActivityCount > 0 ? '오류' : '정상',
      detail:
        heldActivityCount > 0
          ? `불일치 Activity ${heldActivityCount}건 확정 보류 (∑Hsave_e ≠ Hsave_i)`
          : `전체 ${reconciledActivityCount}개 활성 Activity 인력 귀속 100% 일치`,
      affectedArea: '영역 2',
    },
    {
      code: 'V04',
      title: '인력별 재배치 Pool 및 필수운영시간 준수',
      status:
        overAllocatedEmpCount > 0
          ? '오류'
          : essentialViolationCount > 0
            ? '주의'
            : '정상',
      detail:
        overAllocatedEmpCount > 0
          ? `Pool 초과 배정 인력 ${overAllocatedEmpCount}명 (∑assignedMH > Hpool_e)`
          : essentialViolationCount > 0
            ? `필수 운영시간 미달 인력 ${essentialViolationCount}명 (재배치 상한 제한 적용)`
            : `전체 ${employeePoolRows.length}명 인력 재배치 Pool 및 가용시간 준수`,
      affectedArea: '영역 2·3',
    },
    {
      code: 'V05',
      title: '프로젝트 필요공수(Hdemand_p) 상한 검증',
      status: demandExceededProjectCount > 0 ? '오류' : '정상',
      detail:
        demandExceededProjectCount > 0
          ? `필요공수 초과 프로젝트 ${demandExceededProjectCount}건`
          : '모든 P1/P2/P3 프로젝트 배정공수가 필요공수 범위 내',
      affectedArea: '영역 3',
    },
    {
      code: 'V06',
      title: '동일 인력·기간·프로젝트 중복 배정 금지',
      status: duplicateAssignmentKeys.size > 0 ? '오류' : '정상',
      detail:
        duplicateAssignmentKeys.size > 0
          ? `중복 배정 조합 ${duplicateAssignmentKeys.size}건 감지`
          : '인력×기간×프로젝트 중복 배정 없음',
      affectedArea: '영역 3',
    },
    {
      code: 'V07',
      title: '절감공수 이중계상 방지 (S 제거·B_V=P 단일화)',
      status: '정상',
      detail: 'VNTG 효익을 확정 재배치 기여이익(P=P1+P2+P3)으로만 산정하며 별도 S 미적용',
      affectedArea: '영역 4',
    },
    {
      code: 'V08',
      title: '프로젝트 원가 내 AI 비용 이중계상 방지',
      status: aiCostContaminationCount > 0 ? '오류' : '정상',
      detail:
        aiCostContaminationCount > 0
          ? `AI 비용 포함 의심 배정 ${aiCostContaminationCount}건 감지`
          : '프로젝트 원가는 인력원가 및 비-AI 기타원가만 반영',
      affectedArea: '영역 4·5',
    },
    {
      code: 'V09',
      title: '계열사 부담 후보액(A_eligible) 제외항목 분리',
      status: '정상',
      detail: `VNTG 자체(${aiVntgOwnCost.toLocaleString()}원)·미래투자(${aiFutureInvestCost.toLocaleString()}원) 제외 후 A_eligible=${aiEligibleCost.toLocaleString()}원 산출`,
      affectedArea: '영역 6',
    },
    {
      code: 'V10',
      title: 'To-Be 대가 내 AI 회수액(A_C) 이중반영 방지',
      status: '정상',
      detail: recoveryIncludedInToBePrice
        ? 'To-Be 대가 기포함 체크 활성화 → 별도 ΔBill_C 청구 가산 0원 처리'
        : `To-Be 대가 미포함 → ΔBill_C에 A_C(${aiRecoveredAmountAC.toLocaleString()}원) 단일 반영`,
      affectedArea: '영역 6',
    },
    {
      code: 'V11',
      title: '실측 데이터 vs 시뮬레이션 가정 구분 관리',
      status: totalAssumptionItems > 0 ? '주의' : '정상',
      detail:
        totalAssumptionItems > 0
          ? `시뮬레이션 가정(isAssumption) 항목 총 ${totalAssumptionItems}건 포함 (실측 전환 전 참고용)`
          : '모든 항목 실측 데이터 기반 산정 완료',
      affectedArea: '전 영역',
    },
    {
      code: 'V12',
      title: '경제성 미확보 상태 회수율(>0%) 경고',
      status: unviableRecoveryWarning ? '주의' : '정상',
      detail: unviableRecoveryWarning
        ? `B_V(${vntgTotalBenefitBV.toLocaleString()}원) ≤ A(${aiCostTotalA.toLocaleString()}원) 상태에서 회수율 ${(recoveryRate * 100).toFixed(0)}% 설정됨`
        : feasibilityStatus === '경제성 확보'
          ? `경제성 확보(N=+${netFeasibilityN.toLocaleString()}원) · 회수율 ${(recoveryRate * 100).toFixed(0)}%`
          : '경제성 미확보 · 회수율 0% 유지 중',
      affectedArea: '영역 5·6',
    },
  ];

  const hasBlockingError = validationRules.some((r) => r.status === '오류');
  const isProvisional = hasBlockingError || heldActivityCount > 0;

  const aiCostItems: AiCostBreakdownItem[] = model.useCostingAiCostForA
    ? [...baseBreakdown.items]
    : [];
  if (aiCostAdditional > 0) {
    aiCostItems.push({
      costElementId: 'CE-SIM-EXTRA',
      costElementName: '시뮬레이션 추가 AI 비용',
      classification: extraClass,
      monthlyAmount: aiCostAdditional,
      isAssumption: true,
    });
  }

  return {
    scopedCompanyId,
    periodMonths,
    isProvisional,
    smUnitRows,
    siUnitRows,
    allUnitRows,
    totalH0MonthlyMH: Number(totalH0MonthlyMH.toFixed(2)),
    totalH1MonthlyMH: Number(totalH1MonthlyMH.toFixed(2)),
    totalNetSavedMH: Number(totalNetSavedMH.toFixed(2)),
    totalContributableSavedMH: Number(totalContributableSavedMH.toFixed(2)),
    totalNetSavedFTE: Number((totalNetSavedMH / HOURS_PER_FTE).toFixed(4)),
    overallSavingsRate,
    measuredUnitCount,
    simulatedAssumptionCount,
    unmeasuredUnitCount,
    negativeSavingsUnitCount,
    employeeActivityRows,
    activityReconciliations,
    reconciledActivityCount,
    heldActivityCount,
    employeePoolRows,
    totalConfirmedPoolMH,
    totalHeldSavedMH,
    assignmentRows,
    projectRows,
    p1AssignedMH,
    p2AssignedMH,
    p3AssignedMH,
    totalAssignedMH,
    totalAssignedFTE: Number((totalAssignedMH / HOURS_PER_FTE).toFixed(4)),
    totalUnassignedPoolMH,
    vntgP1Revenue,
    vntgP2Revenue,
    vntgP3Revenue,
    vntgP1Cost,
    vntgP2Cost,
    vntgP3Cost,
    vntgP1Profit,
    vntgP2Profit,
    vntgP3Profit,
    vntgTotalRevenue,
    vntgTotalLaborCost,
    vntgTotalOtherCost,
    vntgTotalCost,
    vntgRedeploymentProfitP,
    vntgTotalBenefitBV,
    aiCostFromCosting,
    aiCostAdditional,
    aiCostTotalA,
    netFeasibilityN,
    feasibilityStatus,
    aiDirectCost,
    aiSharedCost,
    aiVntgOwnCost,
    aiFutureInvestCost,
    aiCostItems,
    aiEligibleCost,
    recoveryRate,
    aiRecoveredAmountAC,
    vntgAiBurdenAV,
    affiliateRebateR,
    recoveryIncludedInToBePrice,
    vntgNetFinancialImpactNV,
    affiliateBillingDelta,
    unviableRecoveryWarning,
    validationRules,
    validationIssues,
  };
}
