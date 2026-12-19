import {
  ActivityCost,
  AiCostClassification,
  AllocationDriverType,
  AllocationResult,
  AllocationRule,
  CostBasisMode,
  CostPool,
  DirectAssignment,
  SimulatorDatabase,
  ValidationIssue,
} from '../types/domain';

export interface AiCostBreakdownItem {
  costElementId: string;
  costElementName: string;
  classification: AiCostClassification;
  monthlyAmount: number;
  isAssumption: boolean;
}

export interface AiCostBreakdown {
  direct: number;           // A_direct: 계열사 직접비
  shared: number;           // A_shared: 계열사 공통비
  vntgOwn: number;          // A_vntg: VNTG 자체비용 (부담 후보 제외)
  futureInvestment: number; // A_future: 미래 투자비용 (부담 후보 제외)
  eligible: number;         // A_eligible = A_direct + A_shared
  total: number;            // A = direct + shared + vntgOwn + futureInvestment
  items: AiCostBreakdownItem[];
}

export interface RuleValidationSummary {
  ruleId: string;
  sourceName: string;
  totalDriverValue: number;
  totalRate: number;
  isValid: boolean;
  errorMessage?: string;
}

export interface CostingEngineOutput {
  directAssignmentsComputed: DirectAssignment[];
  allocationResults: AllocationResult[];
  corporateOverheadResults: AllocationResult[];
  ruleValidations: RuleValidationSummary[];
  activityCosts: ActivityCost[];
  costPools: CostPool[];
  aiCostBreakdown: AiCostBreakdown;
  validationIssues: ValidationIssue[];
  sourceTotals: {
    laborCost: number;
    laborFTE: number;
    nonLaborOperatingCost: number;
    corporateOverheadCost: number;
    generalToolLicenseCost: number;
    aiSeparatedToolCost: number;
  };
  assignedTotals: {
    laborCost: number;
    laborFTE: number;
    nonLaborOperatingCost: number;
    corporateOverheadCost: number;
    generalToolLicenseCost: number;
    aiSeparatedToolCost: number;
  };
}

/**
 * Computes direct assignments, indirect allocations, Activity FTE/costs,
 * Cost Pools, and full SAP CO-style integrity validations.
 */
export function runCostingEngine(
  db: SimulatorDatabase,
  overrideBasis?: CostBasisMode,
  overrideIndirectDriver?: '원가항목 기본값' | AllocationDriverType
): CostingEngineOutput {
  const empMap = new Map(db.employees.map((e) => [e.id, e]));
  const ceMap = new Map(db.costElements.map((c) => [c.id, c]));
  const actMap = new Map(db.activities.map((a) => [a.id, a]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s]));

  // 1. Direct Cost Assignments (03.01)
  // SM 투입원가 = 월 인력원가 × SM 투입률
  // 직접 귀속원가 = SM 투입원가 × 직접 귀속률
  const directAssignmentsComputed: DirectAssignment[] = db.directAssignments.map((da) => {
    if (da.sourceType === 'EMPLOYEE') {
      const emp = empMap.get(da.sourceId);
      const monthlySourceCost = emp ? emp.monthlyCost : da.monthlySourceCost;
      const smRatio = emp ? emp.smRatio : da.smRatio;
      const smCost = monthlySourceCost * smRatio;
      const assignedCost = Math.round(smCost * da.directRate);
      return {
        ...da,
        monthlySourceCost,
        smRatio,
        assignedCost,
      };
    }
    return {
      ...da,
      assignedCost: Math.round(da.monthlySourceCost * da.smRatio * da.directRate),
    };
  });

  // Precompute dynamic driver maps for overrideIndirectDriver
  const srCountBySys = new Map<string, number>();
  db.srRecords.forEach((sr) => {
    srCountBySys.set(sr.systemId, (srCountBySys.get(sr.systemId) || 0) + 1);
  });
  const workloadMhBySys = new Map<string, number>();
  db.workloads.forEach((wl) => {
    workloadMhBySys.set(wl.systemId, (workloadMhBySys.get(wl.systemId) || 0) + wl.volume * wl.standardMHPerUnit);
  });
  const directCostBySys = new Map<string, number>();
  directAssignmentsComputed.forEach((da) => {
    directCostBySys.set(da.systemId, (directCostBySys.get(da.systemId) || 0) + da.assignedCost);
  });

  const resolveReceiverDriverValue = (
    driverType: AllocationDriverType,
    companyId: string,
    systemId: string,
    fallbackValue: number
  ): number => {
    const sys = sysMap.get(systemId);
    switch (driverType) {
      case 'Interface 수':
        return sys ? sys.interfaceCount : fallbackValue;
      case '사용자 수':
      case '라이선스 사용량':
        return sys ? sys.userCount : fallbackValue;
      case '관리 시스템 수':
        return sys ? 1 : 0;
      case 'SR 처리 건수':
        return srCountBySys.get(systemId) ?? fallbackValue;
      case '실제 수행공수':
      case '표준공수 환산 업무량':
        return Math.round(workloadMhBySys.get(systemId) ?? fallbackValue);
      case '직접원가 비중': {
        if (systemId !== 'ALL') return directCostBySys.get(systemId) ?? fallbackValue;
        let compSum = 0;
        db.systems.filter((s) => s.companyId === companyId).forEach((s) => {
          compSum += directCostBySys.get(s.id) ?? 0;
        });
        return compSum > 0 ? compSum : fallbackValue;
      }
      default:
        return fallbackValue;
    }
  };

  // 2. Indirect Cost Allocation (03.02)
  // 배부율 = 개별 대상 Driver Value ÷ 전체 대상 Driver Value
  // 배부원가 = 배부 대상 원가 × 배부율
  const allocationResults: AllocationResult[] = [];
  const corporateOverheadResults: AllocationResult[] = [];
  const ruleValidations: RuleValidationSummary[] = [];

  db.allocationRules.forEach((rule: AllocationRule) => {
    // Sync targetCost / sourceFTE if tied to an employee
    const emp = rule.sourceType === 'EMPLOYEE' ? empMap.get(rule.sourceId) : undefined;
    const ce = ceMap.get(rule.costElementId);
    const effectiveTargetCost = emp ? Math.round(emp.monthlyCost * emp.smRatio) : rule.targetCost;
    const effectiveFTE = emp ? emp.smRatio : rule.sourceFTE;
    const isAiCostElement = ce?.majorCategory === 'AI 비용';
    const effectiveTotalAiCost = isAiCostElement ? effectiveTargetCost : 0;

    const hasDriverOverride =
      !rule.isCorporateOverhead &&
      overrideIndirectDriver &&
      overrideIndirectDriver !== '원가항목 기본값';
    const effectiveDriverType: AllocationDriverType = hasDriverOverride
      ? overrideIndirectDriver
      : rule.driverType;

    const isManual = effectiveDriverType === '사용자 지정 배부율';
    const effectiveDriverValues = rule.receivers.map((rec) =>
      hasDriverOverride && !isManual
        ? resolveReceiverDriverValue(effectiveDriverType, rec.companyId, rec.systemId, rec.driverValue)
        : Math.max(0, rec.driverValue)
    );
    const totalDriverValue = effectiveDriverValues.reduce((sum, v) => sum + Math.max(0, v), 0);

    let totalRate = 0;
    let errorMessage: string | undefined;

    if (isManual) {
      if (hasDriverOverride && rule.driverType !== '사용자 지정 배부율') {
        totalRate = 1.0;
      } else {
        totalRate = rule.receivers.reduce((sum, r) => sum + (r.manualRate ?? 0), 0);
        if (Math.abs(totalRate - 1) > 0.001) {
          errorMessage = `배부율 합계가 ${(totalRate * 100).toFixed(1)}%입니다. 100%가 되어야 합니다.`;
        }
      }
    } else {
      if (totalDriverValue <= 0) {
        errorMessage = `Cost Driver(${effectiveDriverType}) 합계가 0이므로 배부할 수 없습니다.`;
        totalRate = 0;
      } else {
        totalRate = 1.0;
      }
    }

    ruleValidations.push({
      ruleId: rule.id,
      sourceName: rule.sourceName,
      totalDriverValue,
      totalRate,
      isValid: !errorMessage,
      errorMessage,
    });

    // Pre-calculate rates and assign rounding remainder to last active receiver when rule is valid
    const rawDriverSum = rule.receivers.reduce((s, r) => s + Math.max(0, r.driverValue), 0);
    const rates = rule.receivers.map((rec, idx) => {
      if (isManual) {
        if (hasDriverOverride && rule.driverType !== '사용자 지정 배부율') {
          return rawDriverSum > 0 ? Math.max(0, rec.driverValue) / rawDriverSum : 1 / Math.max(1, rule.receivers.length);
        }
        return Math.max(0, rec.manualRate ?? 0);
      }
      return totalDriverValue > 0 ? Math.max(0, effectiveDriverValues[idx]) / totalDriverValue : 0;
    });
    let lastActiveIdx = -1;
    rates.forEach((r, i) => {
      if (r > 0) lastActiveIdx = i;
    });

    let accCost = 0;
    let accAiCost = 0;
    let accFTE = 0;

    rule.receivers.forEach((rec, idx) => {
      const rate = rates[idx];
      let allocCost = Math.round(effectiveTargetCost * rate);
      let aiSepCost = Math.round(effectiveTotalAiCost * rate);
      let allocFTE = Number((effectiveFTE * rate).toFixed(4));

      if (!errorMessage && lastActiveIdx >= 0) {
        if (idx === lastActiveIdx) {
          allocCost = Math.max(0, effectiveTargetCost - accCost);
          aiSepCost = Math.min(allocCost, Math.max(0, effectiveTotalAiCost - accAiCost));
          allocFTE = Number(Math.max(0, effectiveFTE - accFTE).toFixed(4));
        } else {
          aiSepCost = Math.min(allocCost, aiSepCost);
          accCost += allocCost;
          accAiCost += aiSepCost;
          accFTE += allocFTE;
        }
      }

      const res: AllocationResult = {
        id: `ALRES-${rule.id}-${idx + 1}`,
        ruleId: rule.id,
        period: rule.period,
        costElementId: rule.costElementId,
        sourceId: rule.sourceId,
        sourceName: rule.sourceName,
        driverType: effectiveDriverType,
        companyId: rec.companyId,
        systemId: rec.systemId,
        driverValue: effectiveDriverValues[idx],
        allocationRate: rate,
        allocatedFTE: allocFTE,
        allocatedCost: allocCost,
        aiSeparatedCost: aiSepCost,
        isCorporateOverhead: rule.isCorporateOverhead,
      };

      if (rule.isCorporateOverhead) {
        corporateOverheadResults.push(res);
      } else {
        allocationResults.push(res);
      }
    });
  });

  // Build lookup of assigned FTE & labor cost per (employeeId, companyId, systemId)
  const empAllocationLookup = new Map<string, { fte: number; cost: number }>();

  directAssignmentsComputed
    .filter((d) => d.sourceType === 'EMPLOYEE')
    .forEach((d) => {
      const key = `${d.sourceId}::${d.companyId}::${d.systemId}`;
      const prev = empAllocationLookup.get(key) || { fte: 0, cost: 0 };
      empAllocationLookup.set(key, {
        fte: prev.fte + d.smRatio * d.directRate,
        cost: prev.cost + d.assignedCost,
      });
    });

  allocationResults
    .filter((a) => {
      const rule = db.allocationRules.find((r) => r.id === a.ruleId);
      return rule?.sourceType === 'EMPLOYEE';
    })
    .forEach((a) => {
      const key = `${a.sourceId}::${a.companyId}::${a.systemId}`;
      const prev = empAllocationLookup.get(key) || { fte: 0, cost: 0 };
      empAllocationLookup.set(key, {
        fte: prev.fte + a.allocatedFTE,
        cost: prev.cost + a.allocatedCost,
      });
    });

  // 3. Activity FTE & Cost Calculation (03.03)
  // Top-down vs Bottom-up (never sum both!)
  const activityCosts: ActivityCost[] = db.workloads.map((wl) => {
    const emp = empMap.get(wl.employeeId);
    const availableMH = emp ? emp.availableMH : 160;
    const monthlyLaborCost = emp ? emp.monthlyCost : 8000000;
    const hourlyLaborCost = availableMH > 0 ? monthlyLaborCost / availableMH : 50000;
    const grade = emp ? emp.grade : '중급';

    const key = `${wl.employeeId}::${wl.companyId}::${wl.systemId}`;
    const assigned = empAllocationLookup.get(key) || { fte: 0, cost: 0 };

    const topDownFTE = assigned.fte * wl.activityShare;
    const topDownMH = topDownFTE * availableMH;
    const topDownCost = Math.round(assigned.cost * wl.activityShare);

    // Bottom-up: 필요 MH = 업무량 × 건당 표준공수
    const bottomUpMH = wl.volume * wl.standardMHPerUnit;
    const rawBottomUpFTE = availableMH > 0 ? bottomUpMH / availableMH : 0;
    // Respect minimum headcount floor when evaluating required FTE
    const bottomUpFTE = Math.max(rawBottomUpFTE, wl.minHeadcount * 0.25);
    const bottomUpCost = Math.round(bottomUpMH * hourlyLaborCost);

    const basis = overrideBasis ?? wl.selectedBasis;
    let appliedFTE = topDownFTE;
    let appliedMH = topDownMH;
    let appliedCost = topDownCost;

    if (basis === 'bottomup') {
      appliedFTE = bottomUpFTE;
      appliedMH = bottomUpMH;
      appliedCost = bottomUpCost;
    } else if (basis === 'hybrid') {
      appliedFTE = (topDownFTE + bottomUpFTE) / 2;
      appliedMH = (topDownMH + bottomUpMH) / 2;
      appliedCost = Math.round((topDownCost + bottomUpCost) / 2);
    }

    const varianceCost = topDownCost - bottomUpCost;
    let varianceReason = '표준 공수 범위 내 일치';
    if (Math.abs(varianceCost) > 150000) {
      varianceReason =
        varianceCost > 0
          ? '상시 대기/전담 인력 고정투입으로 실투입 원가 초과'
          : '실제 처리 업무량 대비 배부 공수 부족(과부하)';
    }

    return {
      id: `AC-${wl.id}`,
      period: wl.period,
      employeeId: wl.employeeId,
      companyId: wl.companyId,
      systemId: wl.systemId,
      domainId: wl.domainId,
      activityId: wl.activityId,
      grade,
      topDownFTE,
      topDownMH,
      topDownCost,
      bottomUpMH,
      bottomUpFTE,
      bottomUpCost,
      appliedFTE,
      appliedMH,
      appliedCost,
      varianceCost,
      varianceReason,
    };
  });

  // 4. Cost Pool Aggregation by Company -> System -> Domain -> Activity (03.04)
  // First distribute non-labor costs for each (companyId, systemId) proportionally across its activities
  const sysActivityLaborSum = new Map<string, number>();
  activityCosts.forEach((ac) => {
    const sk = `${ac.companyId}::${ac.systemId}`;
    sysActivityLaborSum.set(sk, (sysActivityLaborSum.get(sk) || 0) + ac.appliedCost);
  });

  // Group non-labor direct & allocated costs by (companyId, systemId)
  interface SysNonLabor {
    directOperating: number;
    allocatedOperating: number;
    generalToolLicense: number;
    aiToolLicense: number;
    toolLicense: number;
    outsourcing: number;
  }
  const sysNonLaborMap = new Map<string, SysNonLabor>();
  const ensureSysNL = (compId: string, sysId: string): SysNonLabor => {
    const k = `${compId}::${sysId}`;
    let v = sysNonLaborMap.get(k);
    if (!v) {
      v = {
        directOperating: 0,
        allocatedOperating: 0,
        generalToolLicense: 0,
        aiToolLicense: 0,
        toolLicense: 0,
        outsourcing: 0,
      };
      sysNonLaborMap.set(k, v);
    }
    return v;
  };

  directAssignmentsComputed
    .filter((d) => d.sourceType === 'COST')
    .forEach((d) => {
      const ce = ceMap.get(d.costElementId);
      const nl = ensureSysNL(d.companyId, d.systemId);
      if (ce?.majorCategory === '외주비') {
        nl.outsourcing += d.assignedCost;
      } else if (ce?.majorCategory === 'AI 비용') {
        nl.aiToolLicense += d.assignedCost;
        nl.toolLicense += d.assignedCost;
      } else if (ce?.majorCategory === 'Tool/라이선스') {
        nl.generalToolLicense += d.assignedCost;
        nl.toolLicense += d.assignedCost;
      } else {
        nl.directOperating += d.assignedCost;
      }
    });

  allocationResults.forEach((a) => {
    const rule = db.allocationRules.find((r) => r.id === a.ruleId);
    if (rule?.sourceType !== 'COST') return;
    const ce = ceMap.get(a.costElementId);
    const nl = ensureSysNL(a.companyId, a.systemId);
    if (ce?.majorCategory === 'AI 비용') {
      nl.aiToolLicense += a.allocatedCost;
      nl.toolLicense += a.allocatedCost;
    } else if (ce?.majorCategory === 'Tool/라이선스') {
      nl.generalToolLicense += a.allocatedCost;
      nl.toolLicense += a.allocatedCost;
    } else if (ce?.majorCategory === '외주비') {
      nl.outsourcing += a.allocatedCost;
    } else {
      nl.allocatedOperating += a.allocatedCost;
    }
  });

  // Aggregate ActivityCost entries into CostPool buckets keyed by companyId::systemId::activityId
  const poolBucketMap = new Map<string, CostPool>();
  activityCosts.forEach((ac) => {
    const emp = empMap.get(ac.employeeId);
    const isDedicated = emp?.assignmentType === '전담';
    const act = actMap.get(ac.activityId);
    const pk = `${ac.companyId}::${ac.systemId}::${ac.activityId}`;
    let pool = poolBucketMap.get(pk);
    if (!pool) {
      pool = {
        id: `CP-${ac.companyId}-${ac.systemId}-${ac.activityId}`,
        companyId: ac.companyId,
        systemId: ac.systemId,
        domainId: act ? act.domainId : ac.domainId,
        activityId: ac.activityId,
        totalMH: 0,
        totalFTE: 0,
        directLaborCost: 0,
        allocatedLaborCost: 0,
        directOperatingCost: 0,
        allocatedOperatingCost: 0,
        toolLicenseCost: 0,
        generalToolLicenseCost: 0,
        aiToolLicenseCost: 0,
        outsourcingCost: 0,
        totalOperatingCost: 0,
        sharePct: 0,
      };
      poolBucketMap.set(pk, pool);
    }
    pool.totalMH += ac.appliedMH;
    pool.totalFTE += ac.appliedFTE;
    if (isDedicated) {
      pool.directLaborCost += ac.appliedCost;
    } else {
      pool.allocatedLaborCost += ac.appliedCost;
    }
  });

  // Distribute system non-labor costs onto pools proportionally by labor cost share
  const poolsBySys = new Map<string, CostPool[]>();
  poolBucketMap.forEach((p) => {
    const sk = `${p.companyId}::${p.systemId}`;
    const list = poolsBySys.get(sk) || [];
    list.push(p);
    poolsBySys.set(sk, list);
  });

  poolsBySys.forEach((sysPools, sk) => {
    const nl = sysNonLaborMap.get(sk);
    const laborTotal = sysPools.reduce((s, p) => s + p.directLaborCost + p.allocatedLaborCost, 0);
    if (nl && sysPools.length > 0) {
      let remDO = nl.directOperating;
      let remAO = nl.allocatedOperating;
      let remGTL = nl.generalToolLicense;
      let remATL = nl.aiToolLicense;
      let remOS = nl.outsourcing;

      sysPools.forEach((p, idx) => {
        const isLast = idx === sysPools.length - 1;
        const ratio =
          laborTotal > 0
            ? (p.directLaborCost + p.allocatedLaborCost) / laborTotal
            : 1 / sysPools.length;

        const dO = isLast ? remDO : Math.round(nl.directOperating * ratio);
        const aO = isLast ? remAO : Math.round(nl.allocatedOperating * ratio);
        const gTL = isLast ? remGTL : Math.round(nl.generalToolLicense * ratio);
        const aTL = isLast ? remATL : Math.round(nl.aiToolLicense * ratio);
        const oS = isLast ? remOS : Math.round(nl.outsourcing * ratio);

        remDO -= dO;
        remAO -= aO;
        remGTL -= gTL;
        remATL -= aTL;
        remOS -= oS;

        p.directOperatingCost = dO;
        p.allocatedOperatingCost = aO;
        p.generalToolLicenseCost = gTL;
        p.aiToolLicenseCost = aTL;
        p.toolLicenseCost = gTL + aTL;
        p.outsourcingCost = oS;
      });
    }
  });

  const costPools = Array.from(poolBucketMap.values()).map((p) => ({
    ...p,
    totalOperatingCost:
      p.directLaborCost +
      p.allocatedLaborCost +
      p.directOperatingCost +
      p.allocatedOperatingCost +
      p.toolLicenseCost +
      p.outsourcingCost,
  }));

  const grandPoolTotal = costPools.reduce((s, p) => s + p.totalOperatingCost, 0);
  costPools.forEach((p) => {
    p.sharePct = grandPoolTotal > 0 ? p.totalOperatingCost / grandPoolTotal : 0;
  });

  // 5. Integrity Validations (03.04)
  const validationIssues: ValidationIssue[] = [];

  // Source Totals
  const sourceLaborCost = db.employees.reduce((s, e) => s + Math.round(e.monthlyCost * e.smRatio), 0);
  const sourceLaborFTE = db.employees.reduce((s, e) => s + e.smRatio, 0);

  const directNonLaborCost = directAssignmentsComputed
    .filter((d) => d.sourceType === 'COST')
    .reduce((s, d) => s + d.monthlySourceCost * d.smRatio, 0);

  const indirectNonLaborCost = db.allocationRules
    .filter((r) => r.sourceType === 'COST' && !r.isCorporateOverhead)
    .reduce((s, r) => s + r.targetCost, 0);

  const sourceCorporateOverhead = db.allocationRules
    .filter((r) => r.isCorporateOverhead)
    .reduce((s, r) => s + r.targetCost, 0);

  const sourceNonLaborCost = directNonLaborCost + indirectNonLaborCost;

  // Assigned Totals (from Direct + Indirect rules, before bottom-up switching)
  const assignedDirectLabor = directAssignmentsComputed
    .filter((d) => d.sourceType === 'EMPLOYEE')
    .reduce((s, d) => s + d.assignedCost, 0);
  const assignedDirectLaborFTE = directAssignmentsComputed
    .filter((d) => d.sourceType === 'EMPLOYEE')
    .reduce((s, d) => s + d.smRatio * d.directRate, 0);

  const allocatedIndirectLabor = allocationResults
    .filter((a) => db.allocationRules.find((r) => r.id === a.ruleId)?.sourceType === 'EMPLOYEE')
    .reduce((s, a) => s + a.allocatedCost, 0);
  const allocatedIndirectLaborFTE = allocationResults
    .filter((a) => db.allocationRules.find((r) => r.id === a.ruleId)?.sourceType === 'EMPLOYEE')
    .reduce((s, a) => s + a.allocatedFTE, 0);

  const assignedLaborCost = assignedDirectLabor + allocatedIndirectLabor;
  const assignedLaborFTE = assignedDirectLaborFTE + allocatedIndirectLaborFTE;

  const assignedDirectNonLabor = directAssignmentsComputed
    .filter((d) => d.sourceType === 'COST')
    .reduce((s, d) => s + d.assignedCost, 0);
  const allocatedIndirectNonLabor = allocationResults
    .filter((a) => db.allocationRules.find((r) => r.id === a.ruleId)?.sourceType === 'COST')
    .reduce((s, a) => s + a.allocatedCost, 0);
  const assignedNonLaborCost = assignedDirectNonLabor + allocatedIndirectNonLabor;
  const assignedCorporateOverhead = corporateOverheadResults.reduce((s, a) => s + a.allocatedCost, 0);

  // Check 1: SM 투입률 100% 초과 검증
  const overRatioEmps = db.employees.filter((e) => e.smRatio > 1 || e.smRatio < 0);
  if (overRatioEmps.length > 0) {
    validationIssues.push({
      id: 'VAL-SM-RATIO',
      severity: '오류',
      category: '투입률 범위 오류',
      message: `${overRatioEmps.map((e) => e.name).join(', ')} 인력의 SM 투입률이 0%~100% 범위를 벗어났습니다.`,
      targetMenu: '02.01',
    });
  } else {
    validationIssues.push({
      id: 'VAL-SM-RATIO',
      severity: '정상',
      category: '인력 SM 투입률 검증',
      message: `전체 ${db.employees.length}명 인력의 SM 투입률(0~100%) 정상 확인`,
      targetMenu: '02.01',
    });
  }

  // Check 2: 원천 인력원가 vs 귀속·배부 인력원가 일치 여부
  const laborDiff = Math.abs(sourceLaborCost - assignedLaborCost);
  validationIssues.push({
    id: 'VAL-LABOR-RECON',
    severity: laborDiff > 500 ? '오류' : '정상',
    category: '원천 인력원가 정합성',
    message:
      laborDiff > 500
        ? `원천 인력원가(${sourceLaborCost.toLocaleString()}원)와 귀속·배부 인력원가(${assignedLaborCost.toLocaleString()}원) 간 ${laborDiff.toLocaleString()}원 차이 발생`
        : `원천 인력원가와 귀속·배부 인력원가 합계 일치 (${assignedLaborCost.toLocaleString()}원)`,
    targetMenu: '03.01',
    detailValue: `${laborDiff.toLocaleString()}원`,
  });

  // Check 3: 원천 FTE vs 배부 FTE 일치 여부
  const fteDiff = Math.abs(sourceLaborFTE - assignedLaborFTE);
  validationIssues.push({
    id: 'VAL-FTE-RECON',
    severity: fteDiff > 0.05 ? '오류' : '정상',
    category: '원천 FTE vs 배부 FTE',
    message:
      fteDiff > 0.05
        ? `원천 FTE(${sourceLaborFTE.toFixed(2)})와 배부 FTE(${assignedLaborFTE.toFixed(2)}) 불일치`
        : `원천 FTE(${sourceLaborFTE.toFixed(2)})와 배부 FTE(${assignedLaborFTE.toFixed(2)}) 일치`,
    targetMenu: '03.02',
    detailValue: `${fteDiff.toFixed(2)} FTE`,
  });

  // Check 4: 원천 운영비 vs 귀속·배부 운영비 일치 여부
  const opDiff = Math.abs(sourceNonLaborCost - assignedNonLaborCost);
  validationIssues.push({
    id: 'VAL-OP-RECON',
    severity: opDiff > 500 ? '오류' : '정상',
    category: '원천 운영비·Tool 정합성',
    message:
      opDiff > 500
        ? `원천 운영비(${sourceNonLaborCost.toLocaleString()}원)와 귀속·배부 운영비(${assignedNonLaborCost.toLocaleString()}원) 불일치`
        : `비인력 운영비·Tool·외주비 합계 일치 (${assignedNonLaborCost.toLocaleString()}원)`,
    targetMenu: '03.02',
    detailValue: `${opDiff.toLocaleString()}원`,
  });

  // Check 5: 배부율 합계 100% 및 Driver 0 검증
  const badRules = ruleValidations.filter((r) => !r.isValid);
  validationIssues.push({
    id: 'VAL-ALLOC-100',
    severity: badRules.length > 0 ? '오류' : '정상',
    category: '간접비 배부율 100% 검증',
    message:
      badRules.length > 0
        ? `${badRules.map((r) => `${r.sourceName}: ${r.errorMessage}`).join(' | ')}`
        : `전체 ${ruleValidations.length}개 간접비 배부 규칙의 배부율 합계 100% 및 Driver 정상`,
    targetMenu: '03.02',
  });

  // Check 6: Activity 수행 비중 합계 100% 검증
  const wlByEmpSys = new Map<string, number>();
  db.workloads.forEach((w) => {
    const k = `${w.employeeId}::${w.companyId}::${w.systemId}`;
    wlByEmpSys.set(k, (wlByEmpSys.get(k) || 0) + w.activityShare);
  });
  const badWorkloads: string[] = [];
  wlByEmpSys.forEach((sum, key) => {
    if (Math.abs(sum - 1) > 0.005) {
      badWorkloads.push(`${key}(${(sum * 100).toFixed(1)}%)`);
    }
  });
  validationIssues.push({
    id: 'VAL-ACT-100',
    severity: badWorkloads.length > 0 ? '오류' : '정상',
    category: 'Activity 수행 비중 100% 검증',
    message:
      badWorkloads.length > 0
        ? `Activity 수행 비중 합계 100% 미충족: ${badWorkloads.slice(0, 3).join(', ')}`
        : `전체 ${wlByEmpSys.size}개 인력-시스템 조합의 Activity 수행 비중 100% 일치`,
    targetMenu: '03.03',
  });

  // Check 7: 미귀속 및 중복 귀속 원가/인력 탐지
  const assignedEmpIds = new Set(
    directAssignmentsComputed.filter((d) => d.sourceType === 'EMPLOYEE').map((d) => d.sourceId)
  );
  const allocatedEmpIds = new Set(
    db.allocationRules.filter((r) => r.sourceType === 'EMPLOYEE').map((r) => r.sourceId)
  );
  const unassignedEmps = db.employees.filter(
    (e) => e.smRatio > 0 && !assignedEmpIds.has(e.id) && !allocatedEmpIds.has(e.id)
  );
  const duplicateEmps = db.employees.filter(
    (e) => assignedEmpIds.has(e.id) && allocatedEmpIds.has(e.id)
  );

  validationIssues.push({
    id: 'VAL-UNASSIGNED-DUP',
    severity: unassignedEmps.length > 0 || duplicateEmps.length > 0 ? '오류' : '정상',
    category: '미귀속·중복귀속 원가 검증',
    message:
      unassignedEmps.length > 0
        ? `미귀속 인력 존재: ${unassignedEmps.map((e) => e.name).join(', ')}`
        : duplicateEmps.length > 0
          ? `직접·간접 중복 귀속 인력 존재: ${duplicateEmps.map((e) => e.name).join(', ')}`
          : '미귀속 또는 중복 귀속 인력/원가 없음',
    targetMenu: '03.01',
  });

  // Check 8: 전사 공통관리비 Activity 원가 중복 계상 방지 검증
  const corpOverheadInActivity = db.allocationRules.some(
    (r) => r.costElementId === 'CE-09' && !r.isCorporateOverhead
  );
  validationIssues.push({
    id: 'VAL-CORP-OVERHEAD',
    severity: corpOverheadInActivity ? '오류' : '정상',
    category: '공통관리비 중복 계상 방지',
    message: corpOverheadInActivity
      ? '전사 공통관리비(CE-09)가 Activity 원가 Pool에 포함되어 대가 산정 시 중복 가산 위험이 있습니다.'
      : `전사 공통관리비 Pool(${sourceCorporateOverhead.toLocaleString()}원)이 Activity 원가와 분리 관리됨`,
    targetMenu: '03.02',
  });

  const sourceAiSeparatedTool =
    directAssignmentsComputed
      .filter((d) => d.sourceType === 'COST')
      .reduce((s, d) => {
        const ce = ceMap.get(d.costElementId);
        return ce?.majorCategory === 'AI 비용' ? s + Math.round(d.monthlySourceCost * d.smRatio) : s;
      }, 0) +
    db.allocationRules
      .filter((r) => r.sourceType === 'COST' && !r.isCorporateOverhead)
      .reduce((s, r) => {
        const ce = ceMap.get(r.costElementId);
        return ce?.majorCategory === 'AI 비용' ? s + r.targetCost : s;
      }, 0);

  const sourceGeneralTool =
    directAssignmentsComputed
      .filter((d) => d.sourceType === 'COST')
      .reduce((s, d) => {
        const ce = ceMap.get(d.costElementId);
        return ce?.majorCategory === 'Tool/라이선스' ? s + Math.round(d.monthlySourceCost * d.smRatio) : s;
      }, 0) +
    db.allocationRules
      .filter((r) => r.sourceType === 'COST' && !r.isCorporateOverhead)
      .reduce((s, r) => {
        const ce = ceMap.get(r.costElementId);
        return ce?.majorCategory === 'Tool/라이선스' ? s + r.targetCost : s;
      }, 0);

  const assignedAiSeparatedTool = costPools.reduce((s, p) => s + p.aiToolLicenseCost, 0);
  const assignedGeneralTool = costPools.reduce((s, p) => s + p.generalToolLicenseCost, 0);

  const partialOutput = {
    directAssignmentsComputed,
    allocationResults,
    corporateOverheadResults,
    ruleValidations,
    activityCosts,
    costPools,
    validationIssues,
    sourceTotals: {
      laborCost: sourceLaborCost,
      laborFTE: sourceLaborFTE,
      nonLaborOperatingCost: sourceNonLaborCost,
      corporateOverheadCost: sourceCorporateOverhead,
      generalToolLicenseCost: sourceGeneralTool,
      aiSeparatedToolCost: sourceAiSeparatedTool,
    },
    assignedTotals: {
      laborCost: assignedLaborCost,
      laborFTE: assignedLaborFTE,
      nonLaborOperatingCost: assignedNonLaborCost,
      corporateOverheadCost: assignedCorporateOverhead,
      generalToolLicenseCost: assignedGeneralTool,
      aiSeparatedToolCost: assignedAiSeparatedTool,
    },
  };

  const aiCostBreakdown = computeScopedAiCostBreakdown(
    db,
    partialOutput,
    'ALL',
    'ALL'
  );

  return {
    ...partialOutput,
    aiCostBreakdown,
  };
}

/**
 * Aggregates AI Cost Pool (majorCategory === 'AI 비용') by 01.04 4-category attribution
 * (계열사 직접비 / 계열사 공통비 / VNTG 자체비용 / 미래 투자비용) scoped by company & system.
 * Strictly excludes general Tool/라이선스 costs.
 */
export function computeScopedAiCostBreakdown(
  db: SimulatorDatabase,
  costing: Pick<CostingEngineOutput, 'directAssignmentsComputed' | 'allocationResults'>,
  companyId = 'ALL',
  systemId = 'ALL'
): AiCostBreakdown {
  const ceMap = new Map(db.costElements.map((c) => [c.id, c]));
  const ruleMap = new Map(db.allocationRules.map((r) => [r.id, r]));

  const matchesScope = (comp: string, sys: string) =>
    (companyId === 'ALL' || comp === companyId) &&
    (systemId === 'ALL' || sys === systemId);

  const itemTotals = new Map<string, number>();
  const accountedElementIds = new Set<string>();

  costing.directAssignmentsComputed
    .filter((d) => d.sourceType === 'COST')
    .forEach((d) => {
      const ce = ceMap.get(d.costElementId);
      if (ce?.majorCategory !== 'AI 비용') return;
      accountedElementIds.add(ce.id);
      if (!matchesScope(d.companyId, d.systemId)) return;
      itemTotals.set(ce.id, (itemTotals.get(ce.id) || 0) + d.assignedCost);
    });

  costing.allocationResults.forEach((a) => {
    const rule = ruleMap.get(a.ruleId);
    if (rule?.sourceType !== 'COST' || rule.isCorporateOverhead) return;
    const ce = ceMap.get(a.costElementId);
    if (ce?.majorCategory !== 'AI 비용') return;
    accountedElementIds.add(ce.id);
    if (!matchesScope(a.companyId, a.systemId)) return;
    itemTotals.set(ce.id, (itemTotals.get(ce.id) || 0) + a.allocatedCost);
  });

  // Include any AI Cost Elements defined in 01.04 that are not yet linked to a direct/allocation rule
  db.costElements
    .filter((ce) => ce.majorCategory === 'AI 비용' && !accountedElementIds.has(ce.id))
    .forEach((ce) => {
      const amt = Math.max(0, ce.monthlyAmount ?? ce.defaultUnitPrice ?? 0);
      if (amt <= 0) return;
      const srcComp = ce.sourceCompanyId || 'ALL';
      const srcSys = ce.sourceSystemId || 'ALL';
      if (
        companyId === 'ALL' ||
        srcComp === 'ALL' ||
        srcComp === companyId
      ) {
        if (systemId === 'ALL' || srcSys === 'ALL' || srcSys === systemId) {
          itemTotals.set(ce.id, (itemTotals.get(ce.id) || 0) + amt);
        }
      }
    });

  let direct = 0;
  let shared = 0;
  let vntgOwn = 0;
  let futureInvestment = 0;
  const items: AiCostBreakdownItem[] = [];

  db.costElements
    .filter((ce) => ce.majorCategory === 'AI 비용')
    .forEach((ce) => {
      const amount = Math.round(itemTotals.get(ce.id) || 0);
      const classification: AiCostClassification = ce.aiCostClassification ?? '계열사 공통비';
      if (classification === '계열사 직접비') direct += amount;
      else if (classification === '계열사 공통비') shared += amount;
      else if (classification === 'VNTG 자체비용') vntgOwn += amount;
      else futureInvestment += amount;

      items.push({
        costElementId: ce.id,
        costElementName: ce.name,
        classification,
        monthlyAmount: amount,
        isAssumption: Boolean(ce.isAssumption),
      });
    });

  const eligible = direct + shared;
  const total = direct + shared + vntgOwn + futureInvestment;

  return {
    direct,
    shared,
    vntgOwn,
    futureInvestment,
    eligible,
    total,
    items,
  };
}

