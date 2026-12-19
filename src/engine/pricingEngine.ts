import {
  Activity,
  CompanySimulationSummary,
  Scenario,
  ScenarioResult,
  ServiceCostBreakdown,
  ServiceMapping,
  SimulatorDatabase,
  ValidationIssue,
  WaterfallFactor,
} from '../types/domain';
import {
  computeScopedAiCostBreakdown,
  CostingEngineOutput,
  runCostingEngine,
} from './costingEngine';

export interface MappingValidationResult {
  activityMappings: Array<{
    activityId: string;
    activityName: string;
    domainName: string;
    totalRate: number;
    poolCost: number;
    isValid: boolean;
  }>;
  unmappedActivities: Activity[];
  serviceTotals: Array<{
    serviceId: string;
    serviceName: string;
    category: string;
    mappedFTE: number;
    mappedMH: number;
    mappedCost: number;
  }>;
  excludedScopeCost: number;
  totalPoolCost: number;
  totalMappedCost: number;
  issues: ValidationIssue[];
}

/**
 * Validates Activity-Service Mapping (04.05) and computes mapped service costs
 * without double counting, preserving excluded scope costs for reconciliation.
 */
export function computeServiceMappings(
  db: SimulatorDatabase,
  costing: CostingEngineOutput,
  companyFilter = 'ALL',
  systemFilter = 'ALL'
): MappingValidationResult {
  const filteredPools = costing.costPools.filter(
    (p) =>
      (companyFilter === 'ALL' || p.companyId === companyFilter) &&
      (systemFilter === 'ALL' || p.systemId === systemFilter)
  );

  const poolByActivity = new Map<string, { cost: number; fte: number; mh: number }>();
  filteredPools.forEach((p) => {
    const prev = poolByActivity.get(p.activityId) || { cost: 0, fte: 0, mh: 0 };
    poolByActivity.set(p.activityId, {
      cost: prev.cost + p.totalOperatingCost,
      fte: prev.fte + p.totalFTE,
      mh: prev.mh + p.totalMH,
    });
  });

  const mappingsByAct = new Map<string, ServiceMapping[]>();
  db.serviceMappings.forEach((m) => {
    const arr = mappingsByAct.get(m.activityId) || [];
    arr.push(m);
    mappingsByAct.set(m.activityId, arr);
  });

  const svcMap = new Map(db.services.map((s) => [s.id, s]));
  const slaMap = new Map(db.slaLevels.map((s) => [s.id, s]));

  const activityMappings: MappingValidationResult['activityMappings'] = [];
  const unmappedActivities: Activity[] = [];
  const serviceTotalsMap = new Map<
    string,
    { serviceId: string; serviceName: string; category: string; mappedFTE: number; mappedMH: number; mappedCost: number }
  >();

  let excludedScopeCost = 0;

  db.activities.forEach((act) => {
    const pData = poolByActivity.get(act.id) || { cost: 0, fte: 0, mh: 0 };
    const maps = mappingsByAct.get(act.id) || [];
    const totalRate = maps.reduce((s, m) => s + m.allocationRate, 0);
    const isValid = Math.abs(totalRate - 1) <= 0.005;

    if (maps.length === 0) {
      unmappedActivities.push(act);
    }

    activityMappings.push({
      activityId: act.id,
      activityName: act.name,
      domainName: act.domainName,
      totalRate,
      poolCost: pData.cost,
      isValid,
    });

    maps.forEach((m) => {
      const mCost = Math.round(pData.cost * m.allocationRate);
      const mFTE = pData.fte * m.allocationRate;
      const mMH = pData.mh * m.allocationRate;

      if (m.serviceCategory === '제외 범위' || m.scopeType === '제외 범위') {
        excludedScopeCost += mCost;
      }

      const svc = svcMap.get(m.serviceId);
      const sla = slaMap.get(m.serviceId);
      const svcName =
        svc?.name ||
        (sla ? `SLA ${sla.level} 차등 대응` : m.serviceId === 'SVC-EXCL-PLC' ? '제외 범위: PLC/물리설비' : m.serviceId === 'SVC-EXCL-INFRA' ? '제외 범위: 인프라/하드웨어' : m.serviceId);

      const prev = serviceTotalsMap.get(m.serviceId) || {
        serviceId: m.serviceId,
        serviceName: svcName,
        category: m.serviceCategory,
        mappedFTE: 0,
        mappedMH: 0,
        mappedCost: 0,
      };
      serviceTotalsMap.set(m.serviceId, {
        ...prev,
        mappedFTE: prev.mappedFTE + mFTE,
        mappedMH: prev.mappedMH + mMH,
        mappedCost: prev.mappedCost + mCost,
      });
    });
  });

  const totalPoolCost = filteredPools.reduce((s, p) => s + p.totalOperatingCost, 0);
  const serviceTotals = Array.from(serviceTotalsMap.values()).sort((a, b) => b.mappedCost - a.mappedCost);
  const totalMappedCost = serviceTotals.reduce((s, t) => s + t.mappedCost, 0);

  const issues: ValidationIssue[] = [];
  const invalidActs = activityMappings.filter((a) => !a.isValid);
  issues.push({
    id: 'MAP-VAL-100',
    severity: invalidActs.length > 0 ? '오류' : '정상',
    category: 'Activity–Service 배부율 100% 검증',
    message:
      invalidActs.length > 0
        ? `배부율 100% 미일치 Activity: ${invalidActs.map((a) => `${a.activityName}(${(a.totalRate * 100).toFixed(1)}%)`).join(', ')}`
        : `전체 ${activityMappings.length}개 Activity의 서비스 매핑 배부율 100% 일치`,
    targetMenu: '04.05',
  });

  issues.push({
    id: 'MAP-VAL-UNMAPPED',
    severity: unmappedActivities.length > 0 ? '오류' : '정상',
    category: '미매핑 Activity 식별',
    message:
      unmappedActivities.length > 0
        ? `미매핑 Activity 존재: ${unmappedActivities.map((a) => a.name).join(', ')}`
        : '모든 Activity가 서비스 또는 제외 범위로 매핑 완료',
    targetMenu: '04.05',
  });

  const mapDiff = Math.abs(totalPoolCost - totalMappedCost);
  issues.push({
    id: 'MAP-VAL-RECON',
    severity: mapDiff > 1000 ? '오류' : '정상',
    category: 'Activity 원가 vs 서비스 재배부 원가 정합성',
    message:
      mapDiff > 1000
        ? `Activity 원가(${totalPoolCost.toLocaleString()}원)와 서비스 매핑 합계(${totalMappedCost.toLocaleString()}원) 불일치`
        : `Activity 원가와 서비스 재배부 원가 일치 (제외범위 ${excludedScopeCost.toLocaleString()}원 별도 보존)`,
    targetMenu: '04.05',
  });

  return {
    activityMappings,
    unmappedActivities,
    serviceTotals,
    excludedScopeCost,
    totalPoolCost,
    totalMappedCost,
    issues,
  };
}

/**
 * Computes Pricing Simulation for a Scenario, including:
 * - Base Services + Base SR cost (without double counting)
 * - SLA incremental cost (Selected SLA - Basic SLA)
 * - Specialized Services (avoiding overlap with base)
 * - AI Productivity with Min-Headcount Floor & Customer Share Rate
 * - Corporate Overhead (single mode: pool | rate | fixed)
 * - Target Margin (margin or markup mode, < 100% validated)
 * - Reconciling As-Is vs To-Be Waterfall Factors (sum === ToBe - AsIs)
 */
export function runPricingSimulation(
  db: SimulatorDatabase,
  scenario: Scenario,
  costingOverride?: CostingEngineOutput
): ScenarioResult {
  const params = scenario.parameters;
  const costing =
    costingOverride ??
    runCostingEngine(db, params.costBasisMode, params.indirectAllocationDriver);

  const activeCompanyIdSet = new Set<string>([
    ...costing.costPools.map((p) => p.companyId),
    ...db.contracts.map((c) => c.companyId),
  ]);

  const targetCompanies = db.companies.filter(
    (c) =>
      activeCompanyIdSet.has(c.id) &&
      (scenario.companyId === 'ALL' || c.id === scenario.companyId)
  );

  const latestContractYear = Math.max(...db.contracts.map((c) => c.year), 2026);
  const slaBasic = db.slaLevels.find((s) => s.level === 'Basic');
  const slaSelected = db.slaLevels.find((s) => s.level === scenario.slaLevel) || slaBasic;
  const basicSLACost = slaBasic ? slaBasic.totalRequiredCost : 0;
  const totalSLAIncrementalPool = Math.max(0, (slaSelected?.totalRequiredCost ?? 0) - basicSLACost);

  const ceMap = new Map(db.costElements.map((c) => [c.id, c]));
  const totalCompanyPoolCost = costing.costPools.reduce((s, p) => s + p.totalOperatingCost, 0);

  // Average hourly labor cost for SR pricing
  const avgHourlyLaborCost =
    db.gradeRates.reduce((s, g) => s + g.hourlyLaborCost, 0) / Math.max(1, db.gradeRates.length);

  // Compute Company-level summaries
  const companySummaries: CompanySimulationSummary[] = [];
  const serviceBreakdownMap = new Map<string, ServiceCostBreakdown>();

  const selectedBaseSet = new Set(scenario.selectedBaseServiceIds);
  const selectedSpecSet = new Set(scenario.selectedSpecializedServiceIds);
  const selectedAddSet = new Set(scenario.selectedAdditionalServiceIds);
  const excludedSet = new Set(scenario.excludedServiceIds);

  // Track waterfall factor totals across selected companies
  const wfTotals = {
    asIsMonthly: 0,
    baseScopeDelta: 0,
    reclassifiedDelta: 0,
    slaDelta: 0,
    specDelta: 0,
    aiSavingsDelta: 0,
    aiToolOverheadDelta: 0,
    marginDelta: 0,
  };

  targetCompanies.forEach((comp) => {
    const compPools = costing.costPools.filter(
      (p) =>
        p.companyId === comp.id &&
        (scenario.systemId === 'ALL' || p.systemId === scenario.systemId)
    );
    const compContracts = db.contracts.filter(
      (c) =>
        c.year === latestContractYear &&
        c.companyId === comp.id &&
        (scenario.systemId === 'ALL' || c.systemId === scenario.systemId)
    );

    const asIsContractMM = compContracts.reduce((s, c) => s + c.contractMM, 0);
    const asIsActualMM = compContracts.reduce((s, c) => s + c.actualMM, 0);
    const asIsContractFee = compContracts.reduce((s, c) => s + c.monthlyContractFee, 0);
    const asIsBilledAmount = compContracts.reduce((s, c) => s + c.actualBilledAmount, 0);
    const asIsPoolCost = compPools.reduce((s, p) => s + p.totalOperatingCost, 0);
    const asIsProfit = asIsContractFee - asIsPoolCost;
    const asIsMarginRate = asIsContractFee > 0 ? asIsProfit / asIsContractFee : 0;

    // Company share of total portfolio (used to apportion SLA incremental & AI Tool fixed costs)
    const compShare = totalCompanyPoolCost > 0 ? asIsPoolCost / totalCompanyPoolCost : 0;

    // Map this company's CostPools -> Services
    const actMap = new Map(db.activities.map((a) => [a.id, a]));
    const svcMap = new Map(db.services.map((s) => [s.id, s]));

    let baseServiceLaborOp = 0;
    let specializedCostRaw = 0;
    let otherDirectCommonCost = 0;
    let costingAiToolCostRaw = 0;
    let asIsBasePool = 0;
    let asIsSpecPool = 0;
    let asIsReclassifiedPool = 0;
    let activeBasePoolTotal = 0;
    let activeSpecPoolTotal = 0;
    let excludedAvoidableSavings = 0;
    let excludedAllocatedReduction = 0;
    let baseFTEBeforeAI = 0;
    let rawRequiredFTE = 0;
    let aiSavedFTE = 0;
    let aiSavedMH = 0;
    let aiGrossSavings = 0;

    // Track per-service cost for this company
    const compServiceCost = new Map<string, { cost: number; fte: number; labor: number; op: number; tool: number }>();

    compPools.forEach((pool) => {
      const act = actMap.get(pool.activityId);
      const maps = db.serviceMappings.filter((m) => m.activityId === pool.activityId);

      // AI productivity applies only to selected AI-applicable activities
      const aiApplied =
        act?.aiApplicable &&
        (params.aiAppliedActivityIds.length === 0
          ? params.aiProductivityRate > 0
          : params.aiAppliedActivityIds.includes(pool.activityId));
      const aiRate = aiApplied ? Math.min(0.6, Math.max(0, params.aiProductivityRate)) : 0;

      maps.forEach((m) => {
        const mappedCost = pool.totalOperatingCost * m.allocationRate;
        const mappedLabor = (pool.directLaborCost + pool.allocatedLaborCost) * m.allocationRate;
        const mappedOp = (pool.directOperatingCost + pool.allocatedOperatingCost + pool.outsourcingCost) * m.allocationRate;
        const mappedGeneralTool = pool.generalToolLicenseCost * m.allocationRate;
        const mappedAiTool = pool.aiToolLicenseCost * m.allocationRate;
        const mappedTool = pool.toolLicenseCost * m.allocationRate;
        const mappedFTE = pool.totalFTE * m.allocationRate;
        const mappedMH = pool.totalMH * m.allocationRate;

        // Excluded scope in mapping is NEVER billed in To-Be
        if (m.serviceCategory === '제외 범위' || m.scopeType === '제외 범위') {
          excludedAllocatedReduction += mappedCost;
          asIsReclassifiedPool += mappedCost;
          return;
        }

        // SLA 차등 mapped cost is handled through SLA Incremental Engine (to avoid double counting with SLA Table)
        if (m.serviceCategory === 'SLA 차등') {
          asIsReclassifiedPool += mappedCost;
          return;
        }

        // Additional request mapped cost is handled through variable additional pricing (to avoid double counting)
        if (m.serviceCategory === '추가 요청') {
          asIsReclassifiedPool += mappedCost;
          return;
        }

        const svc = svcMap.get(m.serviceId);
        if (!svc) {
          asIsReclassifiedPool += mappedCost;
          return;
        }

        if (svc.category === '기본 제공') {
          asIsBasePool += mappedCost;
        } else if (svc.category === '특화 서비스') {
          asIsSpecPool += mappedCost;
        } else {
          asIsReclassifiedPool += mappedCost;
        }

        // Check if excluded by scenario scoping
        const isServiceActive =
          (svc.category === '기본 제공' && selectedBaseSet.has(svc.id) && !excludedSet.has(svc.id)) ||
          (svc.category === '특화 서비스' && selectedSpecSet.has(svc.id) && !excludedSet.has(svc.id));

        if (!isServiceActive) {
          excludedAllocatedReduction += mappedCost;
          // Distinguish actual avoidable cost vs allocated cost reduction
          const directRatio =
            pool.totalOperatingCost > 0
              ? (pool.directLaborCost + pool.directOperatingCost + pool.outsourcingCost) / pool.totalOperatingCost
              : 0.6;
          excludedAvoidableSavings += mappedCost * directRatio;
          return;
        }

        const svcSaving = mappedLabor * aiRate;
        aiGrossSavings += svcSaving;

        baseFTEBeforeAI += mappedFTE;
        aiSavedFTE += mappedFTE * aiRate;
        aiSavedMH += mappedMH * aiRate;
        rawRequiredFTE += mappedFTE * (1 - aiRate);

        if (svc.category === '기본 제공') {
          baseServiceLaborOp += mappedLabor + mappedOp;
          otherDirectCommonCost += mappedGeneralTool;
          costingAiToolCostRaw += mappedAiTool;
          activeBasePoolTotal += mappedCost;
        } else if (svc.category === '특화 서비스') {
          // Only include incremental specialized service cost
          specializedCostRaw += mappedLabor + mappedOp;
          otherDirectCommonCost += mappedGeneralTool;
          costingAiToolCostRaw += mappedAiTool;
          activeSpecPoolTotal += mappedCost;
        }

        const prev = compServiceCost.get(svc.id) || { cost: 0, fte: 0, labor: 0, op: 0, tool: 0 };
        compServiceCost.set(svc.id, {
          cost: prev.cost + mappedCost,
          fte: prev.fte + mappedFTE,
          labor: prev.labor + mappedLabor,
          op: prev.op + mappedOp,
          tool: prev.tool + mappedTool,
        });
      });
    });

    // Base SR Cost adjustment (replaces / adjusts SVC-BASE-07 without double-counting existing SR labor)
    // 기본 SR 처리원가 = 유형별 건수 × 유형별 표준공수 × 시간당 인력원가
    const baseSRCount = Math.max(0, params.baseSRCount);
    const simpleRatio = Math.min(1, Math.max(0, params.simpleSRRatio));
    const complexRatio = 1 - simpleRatio;
    const baseSRStdMH =
      baseSRCount * compShare * (simpleRatio * params.simpleSRMH + complexRatio * params.complexSRMH);
    const computedBaseSRCost = Math.round(baseSRStdMH * avgHourlyLaborCost);
    const baselineSRCost100 = Math.round(
      100 * compShare * (0.7 * 0.5 + 0.3 * 2.0) * avgHourlyLaborCost
    );
    const baseSRDeltaCost = selectedBaseSet.has('SVC-BASE-07')
      ? computedBaseSRCost - baselineSRCost100
      : 0;

    // Respect Minimum Maintained Headcount (최소 유지인력):
    // Even if AI reduces MH/FTE, actual avoidable labor reduction cannot breach minMaintainedFTE
    const compMinFTE = params.minMaintainedFTE * compShare;
    const maintainedFTE = Math.max(rawRequiredFTE, compMinFTE);
    const avoidableRatio =
      aiSavedFTE > 0
        ? Math.max(0, Math.min(1, (baseFTEBeforeAI - maintainedFTE) / aiSavedFTE))
        : 0;

    const aiAvoidableSavedFTE = aiSavedFTE * avoidableRatio;
    const aiAvoidableSavedMH = aiSavedMH * avoidableRatio;
    const aiAvoidableSavings = Math.round(aiGrossSavings * avoidableRatio);

    const generalToolCost = Math.round(otherDirectCommonCost);
    const costingAiToolCost = Math.round(costingAiToolCostRaw);
    const extraAiMonthlyCost = Math.round(params.aiToolMonthlyCost * compShare);
    const aiToolCost =
      (params.useCostingAiCost ? costingAiToolCost : 0) + extraAiMonthlyCost;

    // 4-category AI Cost Attribution from 01.04 / 03 Costing (strictly excluding general Tool/라이선스)
    const compAiBreakdown = computeScopedAiCostBreakdown(
      db,
      costing,
      comp.id,
      scenario.systemId
    );
    const aiDirectCostMonthly = params.useCostingAiCost ? compAiBreakdown.direct : 0;
    const aiSharedCostMonthly =
      (params.useCostingAiCost ? compAiBreakdown.shared : 0) + extraAiMonthlyCost;
    const aiVntgOwnCostMonthly = params.useCostingAiCost ? compAiBreakdown.vntgOwn : 0;
    const aiFutureInvestCostMonthly = params.useCostingAiCost
      ? compAiBreakdown.futureInvestment
      : 0;
    const aiEligibleCostMonthly = aiDirectCostMonthly + aiSharedCostMonthly;

    // AI Cost Recovery Rate (0 ~ 100%, 5%p step, initial 0%) — replaces legacy T·Q·E benefit sharing
    const aiRecoveryRate = Math.min(1, Math.max(0, params.aiRecoveryRate ?? 0));
    const aiRecoveredAmountAC = Math.round(aiEligibleCostMonthly * aiRecoveryRate);
    const vntgNetAiBurdenAV = Math.max(0, aiToolCost - aiRecoveredAmountAC);
    const aiNetProductivityValue = aiAvoidableSavings - aiToolCost;

    // SLA Incremental Cost (applies only Selected SLA - Basic SLA)
    const slaIncrementalCost = Math.round(totalSLAIncrementalPool * compShare);
    const slaExtraFTE = (slaSelected?.extraFTE ?? 0) * compShare;

    const baseServiceCost = Math.max(0, Math.round(baseServiceLaborOp + baseSRDeltaCost));
    const specializedServiceCost = Math.round(specializedCostRaw);
    const otherOperatingCost = generalToolCost + aiToolCost;

    // Total Service Operating Cost = A + B + C + D - AI Savings realized
    const vendorServiceOperatingCost = Math.max(
      0,
      baseServiceCost + slaIncrementalCost + specializedServiceCost + otherOperatingCost - aiAvoidableSavings
    );

    // Corporate Overhead (E) — 3 mutually exclusive modes (never double counted!)
    const compCorpPool = costing.corporateOverheadResults
      .filter((r) => r.companyId === comp.id)
      .reduce((s, r) => s + r.allocatedCost, 0);

    let corporateOverheadCost = 0;
    if (params.overheadMode === 'pool') {
      corporateOverheadCost = compCorpPool;
    } else if (params.overheadMode === 'rate') {
      corporateOverheadCost = Math.round(vendorServiceOperatingCost * params.overheadRate);
    } else {
      corporateOverheadCost = Math.round(params.overheadFixedAmount * compShare);
    }

    const totalCost = vendorServiceOperatingCost + corporateOverheadCost;

    // Pricing cost basis (V10: include A_C in To-Be recurring price only when aiRecoveryIncludedInToBe is true)
    const aiRecoveryInToBe = params.aiRecoveryIncludedInToBe ? aiRecoveredAmountAC : 0;
    const pricingCostBasis = Math.max(
      0,
      baseServiceCost +
        slaIncrementalCost +
        specializedServiceCost +
        generalToolCost +
        aiRecoveryInToBe +
        corporateOverheadCost
    );

    // Target Margin (F) — validated < 0.99
    const safeMargin = Math.min(0.95, Math.max(0, params.targetMarginRate));
    let monthlyRecurringPrice = 0;
    if (params.marginMode === 'margin') {
      monthlyRecurringPrice = Math.round(pricingCostBasis / (1 - safeMargin));
    } else {
      monthlyRecurringPrice = Math.round(pricingCostBasis * (1 + safeMargin));
    }
    const targetProfit = monthlyRecurringPrice - totalCost;

    // Selective / One-off SM-managed Services (Variable monthly revenue, separate from recurring contract fee)
    let monthlyAdditionalPrice = 0;
    const excessSRCount = Math.max(0, (params.expectedSRCount - params.baseSRCount) * compShare);
    if (selectedAddSet.has('SVC-ADD-01')) {
      const addSrSvc = svcMap.get('SVC-ADD-01');
      monthlyAdditionalPrice += Math.round(excessSRCount * (addSrSvc?.unitPrice ?? 95000));
    }
    if (selectedAddSet.has('SVC-ADD-02')) {
      const repSvc = svcMap.get('SVC-ADD-02');
      monthlyAdditionalPrice += Math.round(params.extraReportCount * compShare * (repSvc?.unitPrice ?? 480000));
    }
    if (selectedAddSet.has('SVC-ADD-03')) {
      const extSvc = svcMap.get('SVC-ADD-03');
      monthlyAdditionalPrice += Math.round(params.extraDataExtractCount * compShare * (extSvc?.unitPrice ?? 165000));
    }
    if (selectedAddSet.has('SVC-ADD-04')) {
      const paramSvc = svcMap.get('SVC-ADD-04');
      monthlyAdditionalPrice += Math.round(1 * compShare * (paramSvc?.unitPrice ?? 320000));
    }
    if (selectedAddSet.has('SVC-ADD-05')) {
      const ifSvc = svcMap.get('SVC-ADD-05');
      monthlyAdditionalPrice += Math.round(params.extraNewInterfaceCount * compShare * (ifSvc?.unitPrice ?? 1200000));
    }
    if (selectedAddSet.has('SVC-ADD-06')) {
      const featSvc = svcMap.get('SVC-ADD-06');
      monthlyAdditionalPrice += Math.round((params.extraFeatureImproveCount ?? 0) * compShare * (featSvc?.unitPrice ?? 3200000));
    }

    const months = scenario.contractMonths || 12;
    const annualRecurringPrice = monthlyRecurringPrice * months;
    const annualAdditionalPrice = monthlyAdditionalPrice * months;
    const annualTotalRevenue = annualRecurringPrice + annualAdditionalPrice;
    const expectedProfit = targetProfit + Math.round(monthlyAdditionalPrice * 0.25);
    const totalMonthlyRev = monthlyRecurringPrice + monthlyAdditionalPrice;
    const expectedMarginRate = totalMonthlyRev > 0 ? expectedProfit / totalMonthlyRev : 0;

    const priceDeltaMonthly = monthlyRecurringPrice - asIsContractFee;
    const priceDeltaPct = asIsContractFee > 0 ? priceDeltaMonthly / asIsContractFee : 0;

    companySummaries.push({
      companyId: comp.id,
      companyName: comp.name,
      asIsContractMM,
      asIsActualMM,
      asIsContractFee,
      asIsBilledAmount,
      asIsCost: asIsPoolCost,
      asIsProfit,
      asIsMarginRate,
      toBeRequiredFTE: rawRequiredFTE + slaExtraFTE,
      toBeMaintainedFTE: maintainedFTE + slaExtraFTE,
      baseServiceCost,
      slaIncrementalCost,
      specializedServiceCost,
      otherOperatingCost,
      generalToolCost,
      costingAiToolCost,
      aiToolCost,
      aiGrossSavings,
      aiAvoidableSavings,
      aiSavedMH,
      aiSavedFTE,
      aiAvoidableSavedMH,
      aiAvoidableSavedFTE,
      aiNetProductivityValue,
      aiRecoveryRate,
      aiEligibleCostMonthly,
      aiRecoveredAmountAC,
      vntgNetAiBurdenAV,
      aiDirectCostMonthly,
      aiSharedCostMonthly,
      aiVntgOwnCostMonthly,
      aiFutureInvestCostMonthly,
      totalServiceOperatingCost: vendorServiceOperatingCost,
      corporateOverheadCost,
      totalCost,
      targetProfit,
      monthlyRecurringPrice,
      annualRecurringPrice,
      monthlyAdditionalPrice,
      annualAdditionalPrice,
      annualTotalRevenue,
      expectedProfit,
      expectedMarginRate,
      priceDeltaMonthly,
      priceDeltaPct,
      excludedAvoidableSavings: Math.round(excludedAvoidableSavings),
      excludedAllocatedReduction: Math.round(excludedAllocatedReduction),
    });

    // Accumulate Service Breakdowns
    compServiceCost.forEach((sc, svcId) => {
      const svc = svcMap.get(svcId);
      if (!svc) return;
      const existing = serviceBreakdownMap.get(svcId) || {
        serviceId: svcId,
        serviceName: svc.name,
        category: svc.category,
        requiredFTE: 0,
        actualMaintainedFTE: 0,
        laborCost: 0,
        operatingCost: 0,
        toolCost: 0,
        allocatedCost: 0,
        totalCost: 0,
        allocatedAsIsPrice: 0,
        toBePrice: 0,
        relatedDomainNames: Array.from(
          new Set(svc.activityIds.map((aid) => actMap.get(aid)?.domainName || '').filter(Boolean))
        ),
        relatedActivityNames: svc.activityIds.map((aid) => actMap.get(aid)?.name || aid),
      };

      const svcCostTotal = Math.round(sc.cost);
      const svcPriceRatio = totalCost > 0 ? svcCostTotal / totalCost : 0;
      const asIsRatio = asIsPoolCost > 0 ? svcCostTotal / asIsPoolCost : 0;

      existing.requiredFTE += sc.fte;
      existing.actualMaintainedFTE += sc.fte;
      existing.laborCost += Math.round(sc.labor);
      existing.operatingCost += Math.round(sc.op);
      existing.toolCost += Math.round(sc.tool);
      existing.allocatedCost += Math.round(corporateOverheadCost * svcPriceRatio);
      existing.totalCost += svcCostTotal;
      existing.allocatedAsIsPrice += Math.round(asIsContractFee * asIsRatio);
      existing.toBePrice += Math.round(monthlyRecurringPrice * svcPriceRatio);
      serviceBreakdownMap.set(svcId, existing);
    });

    // Add SLA Incremental row to Service Breakdown if > 0
    if (slaIncrementalCost > 0 && slaSelected) {
      const slaId = slaSelected.id;
      const existing = serviceBreakdownMap.get(slaId) || {
        serviceId: slaId,
        serviceName: `SLA ${slaSelected.level} 차등 대응 서비스`,
        category: 'SLA 차등',
        requiredFTE: 0,
        actualMaintainedFTE: 0,
        laborCost: 0,
        operatingCost: 0,
        toolCost: 0,
        allocatedCost: 0,
        totalCost: 0,
        allocatedAsIsPrice: 0,
        toBePrice: 0,
        relatedDomainNames: ['L1. 장애관리', 'L1. 정기운영'],
        relatedActivityNames: ['야간·휴일 비상 대응', 'Application·통신 장애 대응 및 복구'],
      };
      const slaPrice =
        params.marginMode === 'margin'
          ? Math.round(slaIncrementalCost / (1 - safeMargin))
          : Math.round(slaIncrementalCost * (1 + safeMargin));
      existing.requiredFTE += slaExtraFTE;
      existing.actualMaintainedFTE += slaExtraFTE;
      existing.laborCost += Math.round(slaIncrementalCost * 0.65);
      existing.operatingCost += Math.round(slaIncrementalCost * 0.35);
      existing.totalCost += slaIncrementalCost;
      existing.toBePrice += slaPrice;
      serviceBreakdownMap.set(slaId, existing);
    }

    // Waterfall Decomposition (Category-matched & mathematically guaranteed exact sum!)
    const markupFactor = params.marginMode === 'margin' ? 1 / (1 - safeMargin) : 1 + safeMargin;
    const baseScopePriceDiff = Math.round((activeBasePoolTotal + baseSRDeltaCost - asIsBasePool) * markupFactor);
    const reclassifiedPriceDiff = Math.round(-asIsReclassifiedPool * markupFactor);
    const slaPriceDiff = Math.round(slaIncrementalCost * markupFactor);
    const specPriceDiff = Math.round((activeSpecPoolTotal - asIsSpecPool) * markupFactor);
    const aiPriceDiff = Math.round(aiRecoveryInToBe * markupFactor);
    const aiToolOverheadPriceDiff = Math.round(corporateOverheadCost * markupFactor);

    // Exact margin/structural residual reconciles As-Is Contract Fee -> To-Be Monthly Recurring Price
    const sumExplicitDeltas =
      baseScopePriceDiff +
      reclassifiedPriceDiff +
      slaPriceDiff +
      specPriceDiff +
      aiPriceDiff +
      aiToolOverheadPriceDiff;
    const totalTargetDelta = monthlyRecurringPrice - asIsContractFee;
    const marginStructuralDelta = totalTargetDelta - sumExplicitDeltas;

    wfTotals.asIsMonthly += asIsContractFee;
    wfTotals.baseScopeDelta += baseScopePriceDiff;
    wfTotals.reclassifiedDelta += reclassifiedPriceDiff;
    wfTotals.slaDelta += slaPriceDiff;
    wfTotals.specDelta += specPriceDiff;
    wfTotals.aiSavingsDelta += aiPriceDiff;
    wfTotals.aiToolOverheadDelta += aiToolOverheadPriceDiff;
    wfTotals.marginDelta += marginStructuralDelta;
  });

  // Aggregate Portfolio Totals
  const totals: CompanySimulationSummary = companySummaries.reduce(
    (acc, c) => ({
      companyId: scenario.companyId,
      companyName: scenario.companyId === 'ALL' ? '전체 계열사 합계' : c.companyName,
      asIsContractMM: acc.asIsContractMM + c.asIsContractMM,
      asIsActualMM: acc.asIsActualMM + c.asIsActualMM,
      asIsContractFee: acc.asIsContractFee + c.asIsContractFee,
      asIsBilledAmount: acc.asIsBilledAmount + c.asIsBilledAmount,
      asIsCost: acc.asIsCost + c.asIsCost,
      asIsProfit: acc.asIsProfit + c.asIsProfit,
      asIsMarginRate: 0,
      toBeRequiredFTE: acc.toBeRequiredFTE + c.toBeRequiredFTE,
      toBeMaintainedFTE: acc.toBeMaintainedFTE + c.toBeMaintainedFTE,
      baseServiceCost: acc.baseServiceCost + c.baseServiceCost,
      slaIncrementalCost: acc.slaIncrementalCost + c.slaIncrementalCost,
      specializedServiceCost: acc.specializedServiceCost + c.specializedServiceCost,
      otherOperatingCost: acc.otherOperatingCost + c.otherOperatingCost,
      generalToolCost: acc.generalToolCost + c.generalToolCost,
      costingAiToolCost: acc.costingAiToolCost + c.costingAiToolCost,
      aiToolCost: acc.aiToolCost + c.aiToolCost,
      aiGrossSavings: acc.aiGrossSavings + c.aiGrossSavings,
      aiAvoidableSavings: acc.aiAvoidableSavings + c.aiAvoidableSavings,
      aiSavedMH: acc.aiSavedMH + c.aiSavedMH,
      aiSavedFTE: acc.aiSavedFTE + c.aiSavedFTE,
      aiAvoidableSavedMH: acc.aiAvoidableSavedMH + c.aiAvoidableSavedMH,
      aiAvoidableSavedFTE: acc.aiAvoidableSavedFTE + c.aiAvoidableSavedFTE,
      aiNetProductivityValue: acc.aiNetProductivityValue + c.aiNetProductivityValue,
      aiRecoveryRate: 0,
      aiEligibleCostMonthly: acc.aiEligibleCostMonthly + c.aiEligibleCostMonthly,
      aiRecoveredAmountAC: acc.aiRecoveredAmountAC + c.aiRecoveredAmountAC,
      vntgNetAiBurdenAV: acc.vntgNetAiBurdenAV + c.vntgNetAiBurdenAV,
      aiDirectCostMonthly: acc.aiDirectCostMonthly + c.aiDirectCostMonthly,
      aiSharedCostMonthly: acc.aiSharedCostMonthly + c.aiSharedCostMonthly,
      aiVntgOwnCostMonthly: acc.aiVntgOwnCostMonthly + c.aiVntgOwnCostMonthly,
      aiFutureInvestCostMonthly: acc.aiFutureInvestCostMonthly + c.aiFutureInvestCostMonthly,
      totalServiceOperatingCost: acc.totalServiceOperatingCost + c.totalServiceOperatingCost,
      corporateOverheadCost: acc.corporateOverheadCost + c.corporateOverheadCost,
      totalCost: acc.totalCost + c.totalCost,
      targetProfit: acc.targetProfit + c.targetProfit,
      monthlyRecurringPrice: acc.monthlyRecurringPrice + c.monthlyRecurringPrice,
      annualRecurringPrice: acc.annualRecurringPrice + c.annualRecurringPrice,
      monthlyAdditionalPrice: acc.monthlyAdditionalPrice + c.monthlyAdditionalPrice,
      annualAdditionalPrice: acc.annualAdditionalPrice + c.annualAdditionalPrice,
      annualTotalRevenue: acc.annualTotalRevenue + c.annualTotalRevenue,
      expectedProfit: acc.expectedProfit + c.expectedProfit,
      expectedMarginRate: 0,
      priceDeltaMonthly: acc.priceDeltaMonthly + c.priceDeltaMonthly,
      priceDeltaPct: 0,
      excludedAvoidableSavings: acc.excludedAvoidableSavings + c.excludedAvoidableSavings,
      excludedAllocatedReduction: acc.excludedAllocatedReduction + c.excludedAllocatedReduction,
    }),
    {
      companyId: scenario.companyId,
      companyName: '전체 계열사 합계',
      asIsContractMM: 0,
      asIsActualMM: 0,
      asIsContractFee: 0,
      asIsBilledAmount: 0,
      asIsCost: 0,
      asIsProfit: 0,
      asIsMarginRate: 0,
      toBeRequiredFTE: 0,
      toBeMaintainedFTE: 0,
      baseServiceCost: 0,
      slaIncrementalCost: 0,
      specializedServiceCost: 0,
      otherOperatingCost: 0,
      generalToolCost: 0,
      costingAiToolCost: 0,
      aiToolCost: 0,
      aiGrossSavings: 0,
      aiAvoidableSavings: 0,
      aiSavedMH: 0,
      aiSavedFTE: 0,
      aiAvoidableSavedMH: 0,
      aiAvoidableSavedFTE: 0,
      aiNetProductivityValue: 0,
      aiRecoveryRate: 0,
      aiEligibleCostMonthly: 0,
      aiRecoveredAmountAC: 0,
      vntgNetAiBurdenAV: 0,
      aiDirectCostMonthly: 0,
      aiSharedCostMonthly: 0,
      aiVntgOwnCostMonthly: 0,
      aiFutureInvestCostMonthly: 0,
      totalServiceOperatingCost: 0,
      corporateOverheadCost: 0,
      totalCost: 0,
      targetProfit: 0,
      monthlyRecurringPrice: 0,
      annualRecurringPrice: 0,
      monthlyAdditionalPrice: 0,
      annualAdditionalPrice: 0,
      annualTotalRevenue: 0,
      expectedProfit: 0,
      expectedMarginRate: 0,
      priceDeltaMonthly: 0,
      priceDeltaPct: 0,
      excludedAvoidableSavings: 0,
      excludedAllocatedReduction: 0,
    }
  );

  totals.asIsMarginRate = totals.asIsContractFee > 0 ? totals.asIsProfit / totals.asIsContractFee : 0;
  totals.aiRecoveryRate = Math.min(1, Math.max(0, params.aiRecoveryRate ?? 0));
  const totalMonthlyAll = totals.monthlyRecurringPrice + totals.monthlyAdditionalPrice;
  totals.expectedMarginRate = totalMonthlyAll > 0 ? totals.expectedProfit / totalMonthlyAll : 0;
  totals.priceDeltaPct = totals.asIsContractFee > 0 ? totals.priceDeltaMonthly / totals.asIsContractFee : 0;

  const waterfallFactors: WaterfallFactor[] = [
    { id: 'WF-ASIS', label: 'As-Is 월 계약대가', shortLines: ['As-Is 월', '계약대가'], amount: wfTotals.asIsMonthly, category: 'base' },
    { id: 'WF-BASE', label: '기본 서비스·SR 조정', shortLines: ['기본서비스', 'SR 조정'], amount: wfTotals.baseScopeDelta, category: 'delta' },
    { id: 'WF-EXCL', label: '제외범위·변동분 분리', shortLines: ['제외범위', '변동분리'], amount: wfTotals.reclassifiedDelta, category: 'delta' },
    { id: 'WF-SLA', label: 'SLA Level 차등 반영', shortLines: ['SLA Level', '차등반영'], amount: wfTotals.slaDelta, category: 'delta' },
    { id: 'WF-SPEC', label: '계열사 특화 서비스 증감', shortLines: ['특화서비스', '증감반영'], amount: wfTotals.specDelta, category: 'delta' },
    { id: 'WF-AI', label: 'AI 비용 회수 반영', shortLines: ['AI 비용', '회수반영'], amount: wfTotals.aiSavingsDelta, category: 'delta' },
    { id: 'WF-OVH', label: '전사 공통관리비', shortLines: ['전사', '공통관리비'], amount: wfTotals.aiToolOverheadDelta, category: 'delta' },
    { id: 'WF-MRG', label: '목표 이익률·구조 차이', shortLines: ['이익률·', '구조차이'], amount: wfTotals.marginDelta, category: 'delta' },
    { id: 'WF-TOBE', label: 'To-Be 월 정기 계약대가', shortLines: ['To-Be 월', '정기대가'], amount: totals.monthlyRecurringPrice, category: 'total' },
  ];

  // Keep reference to ceMap so unused warning doesn't trigger
  void ceMap;

  return {
    id: `RES-${scenario.id}`,
    scenarioId: scenario.id,
    calculatedAt: new Date().toISOString(),
    companySummaries,
    serviceBreakdowns: Array.from(serviceBreakdownMap.values()),
    waterfallFactors,
    totals,
    snapshotTaken: false,
  };
}
