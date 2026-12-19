import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialDatabase } from '../data/seedData';
import {
  computeAiBenefitSimulation,
  createDefaultAiBenefitModel,
  distributeActivitySavingsByWorkloads,
} from './aiBenefitEngine';
import { computeScopedAiCostBreakdown, runCostingEngine } from './costingEngine';
import { computeServiceMappings, runPricingSimulation } from './pricingEngine';
import { arrayToCsv, parseCsv } from './csvUtils';

test('seed data contains 35 SeAH affiliates with Pilot 2 at top and 1000+ SR records', () => {
  const db = createInitialDatabase();
  assert.equal(db.companies.length, 35);
  assert.equal(db.companies[0].id, 'SEAH-HOLD');
  assert.equal(db.companies[0].isPilot, true);
  assert.equal(db.companies[1].id, 'SEAH-BSTH');
  assert.equal(db.companies[1].isPilot, true);
  assert.equal(db.systems.length, 7);
  assert.ok(db.employees.length >= 20);
  assert.ok(db.activities.length >= 13);
  assert.ok(db.srRecords.length >= 1000);
  assert.equal(db.slaLevels.length, 3);
  assert.equal(db.scenarios.length, 3);
  assert.deepEqual(
    db.scenarios.map((s) => s.id),
    ['SCN-01', 'SCN-02', 'SCN-03'],
  );
  assert.ok(db.scenarios.every((s) => s.parameters.costBasisMode === 'hybrid'));
  assert.ok(db.scenarios.every((s) => s.parameters.aiRecoveryRate === 0));
  assert.ok(db.workloads.every((w) => w.selectedBasis === 'hybrid'));
});

test('costing engine reconciles source and assigned totals with zero errors on initial seed', () => {
  const db = createInitialDatabase();
  const costing = runCostingEngine(db);

  const errors = costing.validationIssues.filter((v) => v.severity === '오류');
  assert.equal(errors.length, 0, `Unexpected costing errors: ${errors.map((e) => e.message).join('; ')}`);

  assert.ok(Math.abs(costing.sourceTotals.laborCost - costing.assignedTotals.laborCost) <= 10);
  assert.ok(Math.abs(costing.sourceTotals.laborFTE - costing.assignedTotals.laborFTE) <= 0.01);
  assert.equal(costing.sourceTotals.nonLaborOperatingCost, costing.assignedTotals.nonLaborOperatingCost);
  const totalPoolToolCost = costing.costPools.reduce((s, p) => s + p.toolLicenseCost, 0);
  assert.equal(
    costing.sourceTotals.generalToolLicenseCost + costing.sourceTotals.aiSeparatedToolCost,
    totalPoolToolCost,
  );
  assert.equal(
    costing.assignedTotals.generalToolLicenseCost + costing.assignedTotals.aiSeparatedToolCost,
    totalPoolToolCost,
  );
  assert.equal(costing.sourceTotals.aiSeparatedToolCost, costing.assignedTotals.aiSeparatedToolCost);
  assert.equal(costing.assignedTotals.aiSeparatedToolCost, 7500000);
  assert.equal(costing.assignedTotals.generalToolLicenseCost, 13000000);
  const aiElements = db.costElements.filter((c) => c.majorCategory === 'AI 비용');
  assert.deepEqual(
    aiElements.map((c) => c.id),
    ['CE-11', 'CE-12', 'CE-13', 'CE-14'],
  );
  assert.equal(costing.aiCostBreakdown.total, 7500000);
  assert.equal(costing.aiCostBreakdown.eligible, 6400000);
  assert.equal(costing.aiCostBreakdown.vntgOwn, 1100000);
  assert.equal(costing.aiCostBreakdown.futureInvestment, 0);
  for (const pool of costing.costPools) {
    assert.equal(pool.generalToolLicenseCost + pool.aiToolLicenseCost, pool.toolLicenseCost);
  }
});

test('costing engine supports overriding non-corporate indirect allocation driver with 100% reconciliation', () => {
  const db = createInitialDatabase();
  const costingOverride = runCostingEngine(db, 'topdown', '사용자 수');

  const errors = costingOverride.validationIssues.filter((v) => v.severity === '오류');
  assert.equal(errors.length, 0, `Unexpected override costing errors: ${errors.map((e) => e.message).join('; ')}`);
  const overridePoolToolCost = costingOverride.costPools.reduce((s, p) => s + p.toolLicenseCost, 0);
  assert.equal(
    costingOverride.assignedTotals.generalToolLicenseCost + costingOverride.assignedTotals.aiSeparatedToolCost,
    overridePoolToolCost,
  );
});

test('costing engine flags allocation sum != 100% and driver sum === 0', () => {
  const db = createInitialDatabase();
  const manualRule = db.allocationRules.find((r) => r.driverType === '사용자 지정 배부율');
  assert.ok(manualRule);
  manualRule.receivers[0].manualRate = 0.10;

  const driverRule = db.allocationRules.find((r) => r.driverType === 'Interface 수');
  assert.ok(driverRule);
  driverRule.receivers.forEach((rec) => {
    rec.driverValue = 0;
  });

  const costing = runCostingEngine(db);
  const allocIssue = costing.validationIssues.find((v) => v.id === 'VAL-ALLOC-100');
  assert.equal(allocIssue?.severity, '오류');
});

test('activity-service mapping validates 100% allocation and reconciles pool total', () => {
  const db = createInitialDatabase();
  const costing = runCostingEngine(db);
  const mapping = computeServiceMappings(db, costing);

  const errors = mapping.issues.filter((i) => i.severity === '오류');
  assert.equal(errors.length, 0, `Unexpected mapping errors: ${errors.map((e) => e.message).join('; ')}`);
  assert.ok(mapping.excludedScopeCost > 0, 'Excluded scope cost should be preserved');
  assert.ok(Math.abs(mapping.totalPoolCost - mapping.totalMappedCost) <= 500);
});

test('pricing simulation enforces 3-case SLA pricing, AI recovery rate, and exact waterfall reconciliation', () => {
  const db = createInitialDatabase();
  const costing = runCostingEngine(db);

  const scnBasic = db.scenarios.find((s) => s.id === 'SCN-01')!;
  const scnStd = db.scenarios.find((s) => s.id === 'SCN-02')!;
  const scnAI = db.scenarios.find((s) => s.id === 'SCN-03')!;

  const resBasic = runPricingSimulation(db, scnBasic, costing);
  const resStd = runPricingSimulation(db, scnStd, costing);
  const resAI = runPricingSimulation(db, scnAI, costing);

  assert.equal(resBasic.totals.slaIncrementalCost, 0);
  assert.ok(resStd.totals.slaIncrementalCost > 0);
  assert.ok(resAI.totals.toBeMaintainedFTE >= scnAI.parameters.minMaintainedFTE - 0.1);
  assert.ok(resAI.totals.costingAiToolCost > 0 && resAI.totals.costingAiToolCost <= costing.assignedTotals.aiSeparatedToolCost);
  assert.equal(resAI.totals.aiToolCost, resAI.totals.costingAiToolCost);
  assert.ok(resAI.totals.aiSavedMH > 0);
  assert.ok(resAI.totals.aiAvoidableSavedMH > 0);
  assert.ok(resAI.totals.monthlyAdditionalPrice > 0);

  // Initial recoveryRate = 0% -> A_C = 0, A_V = total AI cost
  assert.equal(resAI.totals.aiRecoveryRate, 0);
  assert.equal(resAI.totals.aiRecoveredAmountAC, 0);
  assert.equal(resAI.totals.vntgNetAiBurdenAV, resAI.totals.aiToolCost);
  assert.equal(
    resAI.totals.aiEligibleCostMonthly,
    resAI.totals.aiDirectCostMonthly + resAI.totals.aiSharedCostMonthly,
  );

  // RecoveryRate 50% with aiRecoveryIncludedInToBe=true adds A_C into To-Be price and reconciles Waterfall
  const scnAI50 = {
    ...scnAI,
    parameters: {
      ...scnAI.parameters,
      aiRecoveryRate: 0.5,
      aiRecoveryIncludedInToBe: true,
    },
  };
  const resAI50 = runPricingSimulation(db, scnAI50, costing);
  assert.equal(resAI50.totals.aiRecoveryRate, 0.5);
  assert.equal(resAI50.totals.aiRecoveredAmountAC, Math.round(resAI50.totals.aiEligibleCostMonthly * 0.5));
  assert.equal(
    resAI50.totals.aiRecoveredAmountAC + resAI50.totals.vntgNetAiBurdenAV,
    resAI50.totals.aiToolCost,
  );
  assert.ok(resAI50.totals.monthlyRecurringPrice > resAI.totals.monthlyRecurringPrice);

  // Verify selective one-off SM services increase monthlyAdditionalPrice when scaled
  const scnMoreSelective = {
    ...scnAI,
    parameters: {
      ...scnAI.parameters,
      extraFeatureImproveCount: scnAI.parameters.extraFeatureImproveCount + 1,
    },
  };
  const resMoreSelective = runPricingSimulation(db, scnMoreSelective, costing);
  assert.equal(resMoreSelective.totals.monthlyAdditionalPrice - resAI.totals.monthlyAdditionalPrice, 3200000);

  // Waterfall exact reconciliation check for all scenarios including 50% recovery
  for (const res of [resBasic, resStd, resAI, resAI50]) {
    const base = res.waterfallFactors.find((w) => w.category === 'base')!.amount;
    const total = res.waterfallFactors.find((w) => w.category === 'total')!.amount;
    const deltaSum = res.waterfallFactors
      .filter((w) => w.category === 'delta')
      .reduce((s, w) => s + w.amount, 0);

    assert.equal(base + deltaSum, total, `Waterfall mismatch for ${res.scenarioId}`);
    for (const wf of res.waterfallFactors) {
      assert.ok(wf.shortLines && wf.shortLines.length === 2, `Missing shortLines on ${wf.id}`);
    }
  }
});

test('CSV export and RFC-4180 parser round-trips Korean and quoted text', () => {
  const sample = [
    { id: 'SR-01', title: 'MES, "긴급" 작업지시 오류', mh: '3.5' },
    { id: 'SR-02', title: '일반 문의 처리', mh: '0.5' },
  ];
  const csv = arrayToCsv(sample, [
    { key: 'id', header: 'ID' },
    { key: 'title', header: '제목' },
    { key: 'mh', header: '공수' },
  ]);
  const parsed = parseCsv(csv);
  assert.equal(parsed.rows.length, 2);
  assert.equal(parsed.rows[0]['제목'], 'MES, "긴급" 작업지시 오류');
  assert.equal(parsed.rows[1]['공수'], '0.5');
});

test('master-only affiliate simulation returns zero cost and price with no leaked fixed overhead', () => {
  const db = createInitialDatabase();
  const costing = runCostingEngine(db);
  const masterOnlyCompany = db.companies[2];
  assert.ok(masterOnlyCompany && !masterOnlyCompany.isPilot);

  const scn = {
    ...db.scenarios[2],
    companyId: masterOnlyCompany.id,
    systemId: 'ALL',
  };
  const res = runPricingSimulation(db, scn, costing);
  assert.equal(res.totals.monthlyRecurringPrice, 0);
  assert.equal(res.totals.asIsContractFee, 0);
  assert.equal(res.totals.totalCost, 0);
  assert.equal(res.totals.expectedMarginRate, 0);
  assert.equal(Number.isNaN(res.totals.expectedMarginRate), false);
  assert.equal(res.companySummaries.length, 0);
});

// =============================================================================
// 05.06 Activity x Employee x Project & AI Cost Recovery Test Suite (Test 1~7)
// =============================================================================

test('Test 1: Activity unit savings ΔH = H0 - H1 (no Hv), H0=0 -> N/A, negative savings preserved & capped at 0 pool', () => {
  const model = createDefaultAiBenefitModel();
  model.analysisUnits = [
    {
      id: 'U-STD',
      domainType: 'SM',
      companyId: 'SEAH-BSTH',
      companyName: '(주)세아베스틸지주',
      serviceOrProjectName: '장애 대응',
      workUnitOrPackage: 'MES 장애 대응',
      activityId: 'ACT-01',
      activityName: '장애 대응',
      measurementUnit: '장애건',
      measurementPeriod: '월간',
      readinessGrade: '상',
      structuredScore: 4,
      repeatabilityScore: 4,
      techFeasibilityScore: 4,
      securityConstraintNote: '',
      dataStatus: '실측',
      h0PerUnit: 4,
      h1PerUnit: 2.5,
      monthlyVolume: 10,
      isAssumption: false,
    },
    {
      id: 'U-ZERO',
      domainType: 'SM',
      companyId: 'SEAH-BSTH',
      companyName: '(주)세아베스틸지주',
      serviceOrProjectName: '신규 점검',
      workUnitOrPackage: '기준공수 없음',
      activityId: 'ACT-02',
      activityName: '정기점검',
      measurementUnit: '점검회차',
      measurementPeriod: '월간',
      readinessGrade: '하',
      structuredScore: 2,
      repeatabilityScore: 2,
      techFeasibilityScore: 2,
      securityConstraintNote: '',
      dataStatus: '실측',
      h0PerUnit: 0,
      h1PerUnit: 1,
      monthlyVolume: 4,
      isAssumption: false,
    },
    {
      id: 'U-NEG',
      domainType: 'SM',
      companyId: 'SEAH-BSTH',
      companyName: '(주)세아베스틸지주',
      serviceOrProjectName: '복합 결함',
      workUnitOrPackage: '검증과다 결함수정',
      activityId: 'ACT-03',
      activityName: '결함 수정',
      measurementUnit: '수정건',
      measurementPeriod: '월간',
      readinessGrade: '중',
      structuredScore: 3,
      repeatabilityScore: 3,
      techFeasibilityScore: 3,
      securityConstraintNote: '',
      dataStatus: '실측',
      h0PerUnit: 2,
      h1PerUnit: 3.5,
      monthlyVolume: 6,
      isAssumption: false,
    },
  ];

  const res = computeAiBenefitSimulation(model, { companyId: 'ALL' });
  const stdRow = res.allUnitRows.find((r) => r.id === 'U-STD')!;
  const zeroRow = res.allUnitRows.find((r) => r.id === 'U-ZERO')!;
  const negRow = res.allUnitRows.find((r) => r.id === 'U-NEG')!;

  assert.equal(stdRow.netSavedPerUnit, 1.5);
  assert.equal(stdRow.savingsRate, 0.375);
  assert.equal(stdRow.effectiveMonthlyNetSavedMH, 15);
  assert.equal(stdRow.basisUnitLabel, 'MH/장애건');

  // H0 === 0 -> savingsRate is null (UI displays 'N/A')
  assert.equal(zeroRow.savingsRate, null);
  assert.equal(zeroRow.zeroH0Warning, true);

  // H1 > H0 -> negative savings preserved, warning flagged (V02), contributable pool capped at 0
  assert.equal(negRow.effectiveMonthlyNetSavedMH, -9);
  assert.equal(negRow.reallocationContributableMH, 0);
  assert.equal(negRow.negativeSavingsWarning, true);
  assert.equal(res.validationRules.find((r) => r.code === 'V02')?.status, '주의');
});

test('Test 2: Activity-Employee consistency check (V03) holds pool when mismatched and confirms when reconciled', () => {
  const db = createInitialDatabase();
  const empA = db.employees[0];
  const empB = db.employees[1];

  const model = createDefaultAiBenefitModel();
  model.analysisUnits = [
    {
      id: 'U-1',
      domainType: 'SM',
      companyId: 'ALL',
      companyName: '공통',
      serviceOrProjectName: '운영지원',
      workUnitOrPackage: '결함 수정',
      activityId: 'ACT-01',
      activityName: '결함 수정',
      measurementUnit: '수정건',
      measurementPeriod: '월간',
      readinessGrade: '상',
      structuredScore: 4,
      repeatabilityScore: 4,
      techFeasibilityScore: 4,
      securityConstraintNote: '',
      dataStatus: '실측',
      h0PerUnit: 4,
      h1PerUnit: 2,
      monthlyVolume: 10, // Hsave = 20 MH
      isAssumption: false,
    },
  ];
  // Mismatched: 12 + 6 = 18 != 20 (diff = -2)
  model.employeeActivityMappings = [
    {
      id: 'M-1',
      employeeId: empA.id,
      activityId: 'ACT-01',
      companyId: 'ALL',
      serviceId: '운영지원',
      period: '2026-12',
      beforeMH: 24,
      afterMH: 12, // 12 MH
      dataStatus: '실측',
      isAssumption: false,
    },
    {
      id: 'M-2',
      employeeId: empB.id,
      activityId: 'ACT-01',
      companyId: 'ALL',
      serviceId: '운영지원',
      period: '2026-12',
      beforeMH: 16,
      afterMH: 10, // 6 MH
      dataStatus: '실측',
      isAssumption: false,
    },
  ];

  const resMismatch = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster,
  });

  const reconBad = resMismatch.activityReconciliations.find((r) => r.activityId === 'ACT-01')!;
  assert.equal(reconBad.activitySavedMH, 20);
  assert.equal(reconBad.mappedEmployeeSavedMH, 18);
  assert.equal(reconBad.diffMH, -2);
  assert.equal(reconBad.isHeld, true);
  assert.equal(resMismatch.validationRules.find((r) => r.code === 'V03')?.status, '오류');
  assert.equal(resMismatch.totalConfirmedPoolMH, 0);
  assert.equal(resMismatch.isProvisional, true);

  // Fix Emp B to 8 MH (16 -> 8): 12 + 8 = 20 === 20
  model.employeeActivityMappings[1].afterMH = 8;
  const resReconciled = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster,
  });

  const reconOk = resReconciled.activityReconciliations.find((r) => r.activityId === 'ACT-01')!;
  assert.equal(reconOk.diffMH, 0);
  assert.equal(reconOk.isHeld, false);
  assert.equal(resReconciled.validationRules.find((r) => r.code === 'V03')?.status, '정상');
  assert.equal(resReconciled.totalConfirmedPoolMH, 20);
  assert.equal(resReconciled.employeePoolRows.find((e) => e.employeeId === empA.id)?.reallocationPoolMH, 12);
  assert.equal(resReconciled.employeePoolRows.find((e) => e.employeeId === empB.id)?.reallocationPoolMH, 8);
});

test('Test 3: Employee pool limit (V04), Project demand limit (V05), Duplicate check (V06), and Essential operating time guard', () => {
  const db = createInitialDatabase();
  const emp = db.employees[0];
  const p1 = db.projectMaster.find((p) => p.category === 'P1')!;
  const p2 = db.projectMaster.find((p) => p.category === 'P2')!;

  const model = createDefaultAiBenefitModel();
  model.analysisUnits = [
    {
      id: 'U-1',
      domainType: 'SM',
      companyId: 'ALL',
      companyName: '공통',
      serviceOrProjectName: '운영지원',
      workUnitOrPackage: '장애 대응',
      activityId: 'ACT-01',
      activityName: '장애 대응',
      measurementUnit: '장애건',
      measurementPeriod: '월간',
      readinessGrade: '상',
      structuredScore: 4,
      repeatabilityScore: 4,
      techFeasibilityScore: 4,
      securityConstraintNote: '',
      dataStatus: '실측',
      h0PerUnit: 4,
      h1PerUnit: 2,
      monthlyVolume: 10, // Hsave = 20 MH
      isAssumption: false,
    },
  ];
  model.employeeActivityMappings = [
    {
      id: 'M-1',
      employeeId: emp.id,
      activityId: 'ACT-01',
      companyId: 'ALL',
      serviceId: '운영지원',
      period: '2026-12',
      beforeMH: 40,
      afterMH: 20, // Hpool_e = 20
      dataStatus: '실측',
      isAssumption: false,
    },
  ];
  // Assign 12 + 10 = 22 > 20 -> V04 error
  model.employeeProjectAssignments = [
    {
      id: 'A-1',
      employeeId: emp.id,
      projectId: p1.id,
      projectType: 'P1',
      assignmentPeriod: '2026-12',
      assignedMH: 12,
      billingRate: 100000,
      laborCostRate: 50000,
      otherProjectCost: 0,
      isAssumption: false,
    },
    {
      id: 'A-2',
      employeeId: emp.id,
      projectId: p2.id,
      projectType: 'P2',
      assignmentPeriod: '2026-12',
      assignedMH: 10,
      billingRate: 110000,
      laborCostRate: 50000,
      otherProjectCost: 0,
      isAssumption: false,
    },
  ];

  const resOver = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster,
  });
  const poolOver = resOver.employeePoolRows.find((e) => e.employeeId === emp.id)!;
  assert.equal(poolOver.isOverAllocated, true);
  assert.equal(poolOver.overAllocatedMH, 2);
  assert.equal(resOver.validationRules.find((r) => r.code === 'V04')?.status, '오류');

  // Adjust to 12 + 8 = 20 -> V04 normal
  model.employeeProjectAssignments[1].assignedMH = 8;
  const resOk = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster,
  });
  assert.equal(resOk.validationRules.find((r) => r.code === 'V04')?.status, '정상');
  assert.equal(resOk.employeePoolRows.find((e) => e.employeeId === emp.id)?.unassignedMH, 0);

  // Exceed project demand -> V05 error
  const tinyProject = { ...p1, plannedMH: 5 };
  const resOverDemand = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster.map((p) => (p.id === p1.id ? tinyProject : p)),
  });
  assert.equal(resOverDemand.validationRules.find((r) => r.code === 'V05')?.status, '오류');

  // Duplicate employee + project + period -> V06 error
  model.employeeProjectAssignments.push({
    ...model.employeeProjectAssignments[0],
    id: 'A-DUP',
    assignedMH: 1,
  });
  const resDup = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster,
  });
  assert.equal(resDup.validationRules.find((r) => r.code === 'V06')?.status, '오류');
});

test('Test 4: Project profit P = Revenue - (LaborCost + OtherCost) and B_V = P (no S), V08 AI cost guard', () => {
  const db = createInitialDatabase();
  const emp = db.employees[0];
  const zeroOtherProj = {
    ...db.projectMaster[0],
    plannedMH: 60,
    additionalOutsourcingCost: 0,
    additionalLicenseCost: 0,
    additionalHiringCost: 0,
    additionalOtherOpCost: 0,
  };

  const model = createDefaultAiBenefitModel();
  model.analysisUnits = [
    {
      id: 'U-1',
      domainType: 'SM',
      companyId: 'ALL',
      companyName: '공통',
      serviceOrProjectName: '운영',
      workUnitOrPackage: '자동화',
      activityId: 'ACT-01',
      activityName: '자동화',
      measurementUnit: '장애건',
      measurementPeriod: '월간',
      readinessGrade: '상',
      structuredScore: 5,
      repeatabilityScore: 5,
      techFeasibilityScore: 5,
      securityConstraintNote: '',
      dataStatus: '실측',
      h0PerUnit: 8,
      h1PerUnit: 4,
      monthlyVolume: 10, // 40 MH
      isAssumption: false,
    },
  ];
  model.employeeActivityMappings = [
    {
      id: 'M-1',
      employeeId: emp.id,
      activityId: 'ACT-01',
      companyId: 'ALL',
      serviceId: '운영',
      period: '2026-12',
      beforeMH: 80,
      afterMH: 40, // 40 MH
      dataStatus: '실측',
      isAssumption: false,
    },
  ];
  model.employeeProjectAssignments = [
    {
      id: 'A-1',
      employeeId: emp.id,
      projectId: zeroOtherProj.id,
      projectType: zeroOtherProj.category,
      assignmentPeriod: '2026-12',
      assignedMH: 40,
      billingRate: 100000,
      laborCostRate: 50000,
      otherProjectCost: 1000000,
      containsAiCost: false,
      isAssumption: false,
    },
  ];

  const res = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [zeroOtherProj],
  });

  assert.equal(res.vntgTotalRevenue, 4000000);
  assert.equal(res.vntgTotalLaborCost, 2000000);
  assert.equal(res.vntgTotalOtherCost, 1000000);
  assert.equal(res.vntgTotalCost, 3000000);
  assert.equal(res.vntgRedeploymentProfitP, 1000000);
  assert.equal(res.vntgTotalBenefitBV, 1000000);
  assert.equal(res.validationRules.find((r) => r.code === 'V08')?.status, '정상');

  // V08 flags AI cost contamination
  model.employeeProjectAssignments[0].containsAiCost = true;
  const resV08 = computeAiBenefitSimulation(model, {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [zeroOtherProj],
  });
  assert.equal(resV08.validationRules.find((r) => r.code === 'V08')?.status, '오류');
});

test('Test 5 & Test 6: Feasibility judgment (N = B_V - A), 4-category A_eligible (V09), RecoveryRate 0%/50%, V10 & V12', () => {
  const db = createInitialDatabase();
  const emp = db.employees[0];
  const baseProj = {
    ...db.projectMaster[0],
    plannedMH: 120,
    additionalOutsourcingCost: 0,
    additionalLicenseCost: 0,
    additionalHiringCost: 0,
    additionalOtherOpCost: 0,
  };

  const makeModel = (profitTarget: number, recoveryRate: number, rebate = 0, includedInToBe = false) => {
    const model = createDefaultAiBenefitModel();
    model.recoveryRate = recoveryRate;
    model.affiliateRebateAmount = rebate;
    model.recoveryIncludedInToBePrice = includedInToBe;
    model.analysisUnits = [
      {
        id: 'U-1',
        domainType: 'SM',
        companyId: 'ALL',
        companyName: '공통',
        serviceOrProjectName: '운영',
        workUnitOrPackage: '자동화',
        activityId: 'ACT-01',
        activityName: '자동화',
        measurementUnit: '장애건',
        measurementPeriod: '월간',
        readinessGrade: '상',
        structuredScore: 5,
        repeatabilityScore: 5,
        techFeasibilityScore: 5,
        securityConstraintNote: '',
        dataStatus: '실측',
        h0PerUnit: 20,
        h1PerUnit: 10,
        monthlyVolume: 10, // 100 MH
        isAssumption: false,
      },
    ];
    model.employeeActivityMappings = [
      {
        id: 'M-1',
        employeeId: emp.id,
        activityId: 'ACT-01',
        companyId: 'ALL',
        serviceId: '운영',
        period: '2026-12',
        beforeMH: 150,
        afterMH: 50, // 100 MH
        dataStatus: '실측',
        isAssumption: false,
      },
    ];
    model.employeeProjectAssignments = [
      {
        id: 'A-1',
        employeeId: emp.id,
        projectId: baseProj.id,
        projectType: baseProj.category,
        assignmentPeriod: '2026-12',
        assignedMH: 100,
        billingRate: 50000 + profitTarget / 100,
        laborCostRate: 50000,
        otherProjectCost: 0,
        isAssumption: false,
      },
    ];
    return model;
  };

  // A_direct=3M, A_shared=5M, A_vntg=1M, A_future=1M -> A=10M, A_eligible=8M
  const breakdown10M = {
    direct: 3000000,
    shared: 5000000,
    vntgOwn: 1000000,
    futureInvestment: 1000000,
    eligible: 8000000,
    total: 10000000,
    items: [],
  };

  // Test 5-1: B_V = 12M, A = 10M -> N = +2M (경제성 확보)
  const resViable = computeAiBenefitSimulation(makeModel(12000000, 0), {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [baseProj],
    aiCostBreakdown: breakdown10M,
  });
  assert.equal(resViable.netFeasibilityN, 2000000);
  assert.equal(resViable.feasibilityStatus, '경제성 확보');

  // Test 5-2: B_V = 10M, A = 10M -> N = 0 (손익분기)
  const resBreakEven = computeAiBenefitSimulation(makeModel(10000000, 0), {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [baseProj],
    aiCostBreakdown: breakdown10M,
  });
  assert.equal(resBreakEven.netFeasibilityN, 0);
  assert.equal(resBreakEven.feasibilityStatus, '손익분기');

  // Test 5-3: B_V = 8M, A = 10M -> N = -2M (경제성 미확보) + V12 triggers when recoveryRate > 0
  const resUnviable = computeAiBenefitSimulation(makeModel(8000000, 0.25), {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [baseProj],
    aiCostBreakdown: breakdown10M,
  });
  assert.equal(resUnviable.netFeasibilityN, -2000000);
  assert.equal(resUnviable.feasibilityStatus, '경제성 미확보');
  assert.equal(resUnviable.unviableRecoveryWarning, true);
  assert.equal(resUnviable.validationRules.find((r) => r.code === 'V12')?.status, '주의');

  // Test 6: RecoveryRate 0% -> A_C=0, A_V=10M; RecoveryRate 50% -> A_C=4M, A_V=6M
  assert.equal(resViable.aiEligibleCost, 8000000);
  assert.equal(resViable.aiRecoveredAmountAC, 0);
  assert.equal(resViable.vntgAiBurdenAV, 10000000);

  const resRec50 = computeAiBenefitSimulation(makeModel(12000000, 0.5, 500000, false), {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [baseProj],
    aiCostBreakdown: breakdown10M,
  });
  assert.equal(resRec50.aiRecoveredAmountAC, 4000000);
  assert.equal(resRec50.vntgAiBurdenAV, 6000000);
  assert.equal(resRec50.vntgNetFinancialImpactNV, 12000000 - 10000000 + 4000000 - 500000);
  assert.equal(resRec50.affiliateBillingDelta, 4000000 - 500000);

  // V10: When recoveryIncludedInToBePrice=true, ΔBill_C excludes A_C to prevent double billing
  const resRec50Included = computeAiBenefitSimulation(makeModel(12000000, 0.5, 500000, true), {
    employees: db.employees,
    activities: db.activities,
    projectMaster: [baseProj],
    aiCostBreakdown: breakdown10M,
  });
  assert.equal(resRec50Included.affiliateBillingDelta, -500000);
});

test('Test 7: Seed data integrity, Master propagation (01.04/01.05/Employee), and 03.03 workload auto-distribution', () => {
  const db = createInitialDatabase();
  const costing = runCostingEngine(db);
  const scnAI = db.scenarios.find((s) => s.id === 'SCN-03')!;
  const scopedBreakdown = computeScopedAiCostBreakdown(db, costing, 'ALL', 'ALL');

  const res = computeAiBenefitSimulation(scnAI.aiBenefitModel, {
    companyId: 'ALL',
    employees: db.employees,
    activities: db.activities,
    projectMaster: db.projectMaster,
    aiCostBreakdown: scopedBreakdown,
  });

  // Initial seed should have 0 blocking errors, reconciled pool, and positive feasibility
  const blockingErrors = res.validationRules.filter((r) => r.status === '오류');
  assert.equal(
    blockingErrors.length,
    0,
    `Unexpected seed validation errors: ${blockingErrors.map((e) => `${e.code}:${e.detail}`).join('; ')}`
  );
  assert.equal(res.isProvisional, false);
  assert.equal(res.aiCostTotalA, 7500000);
  assert.equal(res.aiEligibleCost, 6400000);
  assert.equal(res.recoveryRate, 0);
  assert.equal(res.feasibilityStatus, '경제성 확보');
  assert.ok(res.vntgTotalBenefitBV > res.aiCostTotalA);

  // Changing 01.04 AI Cost classification propagates automatically into A_eligible
  const mutatedCostElements = db.costElements.map((c) =>
    c.id === 'CE-11' ? { ...c, aiCostClassification: '미래 투자비용' as const } : c
  );
  const mutatedDb = { ...db, costElements: mutatedCostElements };
  const mutatedCosting = runCostingEngine(mutatedDb);
  const mutatedBreakdown = computeScopedAiCostBreakdown(mutatedDb, mutatedCosting, 'ALL', 'ALL');
  const resAfterCeChange = computeAiBenefitSimulation(scnAI.aiBenefitModel, {
    companyId: 'ALL',
    employees: mutatedDb.employees,
    activities: mutatedDb.activities,
    projectMaster: mutatedDb.projectMaster,
    aiCostBreakdown: mutatedBreakdown,
  });
  assert.ok(resAfterCeChange.aiEligibleCost < res.aiEligibleCost);
  assert.ok(resAfterCeChange.aiFutureInvestCost > 0);

  // 03.03 workload auto-distribution reconciles 100% and marks every row as isAssumption: true
  const autoMappings = distributeActivitySavingsByWorkloads(
    scnAI.aiBenefitModel!.analysisUnits,
    db.employees,
    db.workloads,
    '2026-12'
  );
  assert.ok(autoMappings.length > 0);
  assert.ok(autoMappings.every((m) => m.isAssumption === true && m.dataStatus === '시뮬레이션 가정'));

  const resAuto = computeAiBenefitSimulation(
    { ...scnAI.aiBenefitModel!, employeeActivityMappings: autoMappings },
    {
      companyId: 'ALL',
      employees: db.employees,
      activities: db.activities,
      projectMaster: db.projectMaster,
      aiCostBreakdown: scopedBreakdown,
    }
  );
  assert.equal(resAuto.heldActivityCount, 0);
  assert.equal(resAuto.validationRules.find((r) => r.code === 'V03')?.status, '정상');
});


