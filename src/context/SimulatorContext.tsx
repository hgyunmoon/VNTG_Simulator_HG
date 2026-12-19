import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createInitialDatabase } from '../data/seedData';
import {
  AiBenefitSimulationResult,
  computeAiBenefitSimulation,
  createDefaultAiBenefitModel,
} from '../engine/aiBenefitEngine';
import {
  AiCostBreakdown,
  computeScopedAiCostBreakdown,
  CostingEngineOutput,
  runCostingEngine,
} from '../engine/costingEngine';
import { computeServiceMappings, MappingValidationResult, runPricingSimulation } from '../engine/pricingEngine';
import { readEmbeddedSimulatorState } from '../engine/singleHtmlExport';
import {
  Activity,
  AiBenefitModelConfig,
  AllocationRule,
  ChangeHistoryEntry,
  Company,
  Contract,
  CostElement,
  DirectAssignment,
  Employee,
  GlobalFilters,
  GradeRate,
  ItsmMeasurementRecord,
  ManagedSystem,
  MenuId,
  ProjectMasterItem,
  Scenario,
  ScenarioResult,
  ServiceItem,
  ServiceMapping,
  ServiceScope,
  SimulatorDatabase,
  SLALevel,
  SRRecord,
  TrafficLightThreshold,
  Workload,
} from '../types/domain';

const STORAGE_KEY = 'vntg_sm_seah_simulator_v8';

export interface ToastMessage {
  id: number;
  type: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

interface SimulatorContextValue {
  db: SimulatorDatabase;
  activeMenu: MenuId;
  setActiveMenu: (menu: MenuId) => void;
  filters: GlobalFilters;
  setFilters: React.Dispatch<React.SetStateAction<GlobalFilters>>;
  costing: CostingEngineOutput;
  scopedAiCostBreakdown: AiCostBreakdown;
  mappingResult: MappingValidationResult;
  activeScenario: Scenario;
  activeSimulation: ScenarioResult;
  activeAiBenefit: AiBenefitSimulationResult;
  scenarioResultsMap: Record<string, ScenarioResult>;
  toasts: ToastMessage[];
  notify: (text: string, type?: ToastMessage['type']) => void;
  dismissToast: (id: number) => void;

  // Generic DB updater with optional ChangeHistory logging
  updateDb: (
    updater: (prev: SimulatorDatabase) => SimulatorDatabase,
    historyEntry?: Omit<ChangeHistoryEntry, 'id' | 'versionId' | 'changedAt'>
  ) => void;

  // Safe deletes with referential integrity check (Rule 21)
  deleteCompany: (companyId: string) => boolean;
  deleteSystem: (systemId: string) => boolean;
  deleteActivity: (activityId: string) => boolean;
  deleteEmployee: (employeeId: string) => boolean;
  deleteCostElement: (costElementId: string) => boolean;
  deleteService: (serviceId: string) => boolean;

  // Scenario Snapshot & Lifecycle (Rule 20, 22)
  saveScenarioSnapshot: (scenarioId: string) => boolean;
  cloneScenario: (scenarioId: string) => void;
  deleteScenario: (scenarioId: string) => boolean;

  // Backup / Restore / Reset
  resetSampleData: () => void;
  exportJsonBackup: () => string;
  importJsonBackup: (jsonString: string) => boolean;

  // Typed helpers for direct updates
  upsertCompany: (company: Company, isNew: boolean) => void;
  upsertSystem: (sys: ManagedSystem, isNew: boolean) => void;
  upsertActivity: (act: Activity, isNew: boolean) => void;
  upsertCostElement: (ce: CostElement, isNew: boolean) => void;
  upsertGradeRate: (gr: GradeRate) => void;
  upsertContract: (cnt: Contract, isNew: boolean) => void;
  upsertEmployee: (emp: Employee, isNew: boolean) => void;
  updateThresholds: (t: TrafficLightThreshold) => void;
  importSRRecords: (records: SRRecord[], replaceExisting?: boolean) => void;
  upsertDirectAssignment: (da: DirectAssignment, isNew: boolean) => void;
  updateAllocationRule: (rule: AllocationRule) => void;
  updateWorkload: (wl: Workload) => void;
  upsertService: (svc: ServiceItem, isNew: boolean) => void;
  updateSLALevel: (sla: SLALevel) => void;
  upsertServiceMapping: (mp: ServiceMapping, isNew: boolean) => void;
  deleteServiceMapping: (id: string) => void;
  updateServiceScope: (scope: ServiceScope) => void;
  upsertScenario: (scn: Scenario, isNew: boolean) => void;
  updateAiBenefitModel: (nextModel: AiBenefitModelConfig) => void;
  upsertProjectMaster: (proj: ProjectMasterItem, isNew: boolean) => void;
  deleteProjectMaster: (id: string) => void;
  upsertItsmMeasurement: (rec: ItsmMeasurementRecord, isNew: boolean) => void;
  deleteItsmMeasurement: (id: string) => void;
}

const SimulatorContext = createContext<SimulatorContextValue | null>(null);

interface InitialHydratedState {
  db: SimulatorDatabase;
  filters: GlobalFilters;
  activeMenu: MenuId;
  storageKey: string;
}

const DEFAULT_FILTERS: GlobalFilters = {
  companyId: 'ALL',
  systemId: 'ALL',
  year: 2026,
  month: 12,
  scenarioId: 'SCN-02',
  unit: 'MAN',
};

function sanitizeFilters(candidateFilters: GlobalFilters | undefined, scenarios: Scenario[]): GlobalFilters {
  const base = candidateFilters || DEFAULT_FILTERS;
  const hasScenario = scenarios.some((s) => s.id === base.scenarioId);
  return {
    ...base,
    scenarioId: hasScenario ? base.scenarioId : (scenarios[0]?.id || 'SCN-01'),
  };
}

function backfillMissingAiBenefitModels(db: SimulatorDatabase): SimulatorDatabase {
  const seed = createInitialDatabase();
  const seedActMap = new Map(seed.activities.map((a) => [a.id, a]));
  const seedCeMap = new Map(seed.costElements.map((c) => [c.id, c]));
  const seedScnModelMap = new Map(seed.scenarios.map((s) => [s.id, s.aiBenefitModel]));

  const needsBackfill =
    !Array.isArray(db.projectMaster) ||
    !Array.isArray(db.itsmMeasurements) ||
    db.activities.some((a) => !a.measurementUnit) ||
    db.costElements.some((c) => c.majorCategory === 'AI 비용' && !c.aiCostClassification) ||
    db.scenarios.some(
      (s) =>
        typeof s.parameters?.aiRecoveryRate !== 'number' ||
        !s.aiBenefitModel ||
        !Array.isArray(s.aiBenefitModel.employeeActivityMappings) ||
        !Array.isArray(s.aiBenefitModel.employeeProjectAssignments)
    );

  if (!needsBackfill) return db;

  return {
    ...db,
    activities: db.activities.map((a) => {
      const seedAct = seedActMap.get(a.id);
      if (a.measurementUnit) return a;
      return {
        ...a,
        measurementUnit: seedAct?.measurementUnit ?? '장애건',
        measurementPeriod: seedAct?.measurementPeriod ?? '월간',
        baselineMHPerUnit: a.baselineMHPerUnit ?? seedAct?.baselineMHPerUnit ?? a.standardMH,
        aiAppliedMHPerUnit: a.aiAppliedMHPerUnit ?? seedAct?.aiAppliedMHPerUnit ?? a.standardMH,
        monthlyWorkload: a.monthlyWorkload ?? seedAct?.monthlyWorkload ?? 10,
        is24x7CapacityOnly: a.is24x7CapacityOnly ?? seedAct?.is24x7CapacityOnly ?? false,
        isAssumption: a.isAssumption ?? seedAct?.isAssumption ?? true,
      };
    }),
    costElements: db.costElements.map((c) => {
      if (c.majorCategory !== 'AI 비용' || c.aiCostClassification) return c;
      const seedCe = seedCeMap.get(c.id);
      return {
        ...c,
        aiCostClassification: seedCe?.aiCostClassification ?? '계열사 공통비',
        isAssumption: c.isAssumption ?? true,
      };
    }),
    projectMaster: Array.isArray(db.projectMaster) ? db.projectMaster : seed.projectMaster,
    itsmMeasurements: Array.isArray(db.itsmMeasurements) ? db.itsmMeasurements : seed.itsmMeasurements,
    scenarios: db.scenarios.map((s) => {
      const hasV2Model =
        Boolean(s.aiBenefitModel) &&
        Array.isArray(s.aiBenefitModel?.employeeActivityMappings) &&
        Array.isArray(s.aiBenefitModel?.employeeProjectAssignments);
      const nextParams = {
        ...s.parameters,
        aiRecoveryRate:
          typeof s.parameters?.aiRecoveryRate === 'number' ? s.parameters.aiRecoveryRate : 0,
        aiRecoveryIncludedInToBe: Boolean(s.parameters?.aiRecoveryIncludedInToBe),
      };
      return {
        ...s,
        parameters: nextParams,
        aiBenefitModel: hasV2Model
          ? s.aiBenefitModel
          : seedScnModelMap.get(s.id) ||
            seed.scenarios[0]?.aiBenefitModel ||
            createDefaultAiBenefitModel(),
      };
    }),
  };
}

function loadInitialSimulatorState(): InitialHydratedState {
  const embedded = readEmbeddedSimulatorState();
  const storageKey = embedded?.exportId ? `${STORAGE_KEY}_${embedded.exportId}` : STORAGE_KEY;

  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as SimulatorDatabase;
      if (parsed && Array.isArray(parsed.companies) && Array.isArray(parsed.scenarios)) {
        const hydrated = backfillMissingAiBenefitModels(parsed);
        return {
          db: hydrated,
          filters: sanitizeFilters(embedded?.filters, hydrated.scenarios),
          activeMenu: embedded?.activeMenu || 'HOME',
          storageKey,
        };
      }
    }
  } catch {
    // Fallback to embedded state or initial seed
  }

  if (embedded) {
    const hydrated = backfillMissingAiBenefitModels(embedded.db);
    return {
      db: hydrated,
      filters: sanitizeFilters(embedded.filters, hydrated.scenarios),
      activeMenu: embedded.activeMenu || 'HOME',
      storageKey,
    };
  }

  const seed = createInitialDatabase();
  return {
    db: seed,
    filters: sanitizeFilters(DEFAULT_FILTERS, seed.scenarios),
    activeMenu: 'HOME',
    storageKey,
  };
}

export const SimulatorProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [initialState] = useState<InitialHydratedState>(loadInitialSimulatorState);
  const [db, setDb] = useState<SimulatorDatabase>(initialState.db);
  const [activeMenu, setActiveMenu] = useState<MenuId>(initialState.activeMenu);
  const [filters, setFilters] = useState<GlobalFilters>(initialState.filters);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Persist to LocalStorage whenever db updates
  useEffect(() => {
    try {
      localStorage.setItem(initialState.storageKey, JSON.stringify(db));
    } catch {
      // Ignore quota errors gracefully
    }
  }, [db, initialState.storageKey]);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((text: string, type: ToastMessage['type'] = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const updateDb = useCallback(
    (
      updater: (prev: SimulatorDatabase) => SimulatorDatabase,
      historyEntry?: Omit<ChangeHistoryEntry, 'id' | 'versionId' | 'changedAt'>
    ) => {
      setDb((prev) => {
        const next = updater(prev);
        if (historyEntry) {
          const verNum = next.changeHistory.length + 1;
          const now = new Date();
          const formattedTime = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
          const newEntry: ChangeHistoryEntry = {
            ...historyEntry,
            id: `CHG-${String(verNum).padStart(3, '0')}`,
            versionId: `V1.${verNum}.0`,
            changedAt: formattedTime,
          };
          return {
            ...next,
            changeHistory: [newEntry, ...next.changeHistory],
          };
        }
        return next;
      });
    },
    []
  );

  // Active scenario lookup
  const activeScenario = useMemo(() => {
    return db.scenarios.find((s) => s.id === filters.scenarioId) || db.scenarios[0];
  }, [db.scenarios, filters.scenarioId]);

  // Core Costing Engine (uses active scenario's selected costBasisMode & indirectAllocationDriver)
  const costing = useMemo(() => {
    return runCostingEngine(
      db,
      activeScenario?.parameters.costBasisMode,
      activeScenario?.parameters.indirectAllocationDriver
    );
  }, [db, activeScenario?.parameters.costBasisMode, activeScenario?.parameters.indirectAllocationDriver]);

  // Service Mapping Validation
  const mappingResult = useMemo(() => {
    return computeServiceMappings(db, costing, filters.companyId, filters.systemId);
  }, [db, costing, filters.companyId, filters.systemId]);

  // All Scenarios Computed Results (using Snapshot if locked/saved when ALL scope, otherwise respects company/system filter)
  const scenarioResultsMap = useMemo(() => {
    const map: Record<string, ScenarioResult> = {};
    db.scenarios.forEach((scn) => {
      if (scn.isLocked && db.scenarioSnapshots[scn.id] && filters.companyId === 'ALL' && filters.systemId === 'ALL') {
        map[scn.id] = db.scenarioSnapshots[scn.id];
      } else {
        const scopedScenario: Scenario = {
          ...scn,
          companyId: filters.companyId !== 'ALL' ? filters.companyId : scn.companyId,
          systemId: filters.systemId !== 'ALL' ? filters.systemId : scn.systemId,
        };
        const basisCosting =
          scn.parameters.costBasisMode === activeScenario?.parameters.costBasisMode &&
          scn.parameters.indirectAllocationDriver === activeScenario?.parameters.indirectAllocationDriver
            ? costing
            : runCostingEngine(db, scn.parameters.costBasisMode, scn.parameters.indirectAllocationDriver);
        map[scn.id] = runPricingSimulation(db, scopedScenario, basisCosting);
      }
    });
    return map;
  }, [
    db,
    costing,
    activeScenario?.parameters.costBasisMode,
    activeScenario?.parameters.indirectAllocationDriver,
    filters.companyId,
    filters.systemId,
  ]);

  // Active simulation respects Global Company/System filter when scenario is ALL
  const activeSimulation = useMemo(() => {
    if (activeScenario.isLocked && db.scenarioSnapshots[activeScenario.id]) {
      return db.scenarioSnapshots[activeScenario.id];
    }
    const scopedScenario: Scenario = {
      ...activeScenario,
      companyId: filters.companyId !== 'ALL' ? filters.companyId : activeScenario.companyId,
      systemId: filters.systemId !== 'ALL' ? filters.systemId : activeScenario.systemId,
    };
    return runPricingSimulation(db, scopedScenario, costing);
  }, [activeScenario, db, filters.companyId, filters.systemId, costing]);

  const scopedAiCostBreakdown = useMemo(() => {
    return computeScopedAiCostBreakdown(db, costing, filters.companyId, filters.systemId);
  }, [db, costing, filters.companyId, filters.systemId]);

  const activeAiBenefit = useMemo(() => {
    return computeAiBenefitSimulation(activeScenario.aiBenefitModel, {
      companyId: filters.companyId,
      systemId: filters.systemId,
      employees: db.employees,
      activities: db.activities,
      projectMaster: db.projectMaster,
      aiCostBreakdown: scopedAiCostBreakdown,
    });
  }, [
    activeScenario.aiBenefitModel,
    filters.companyId,
    filters.systemId,
    db.employees,
    db.activities,
    db.projectMaster,
    scopedAiCostBreakdown,
  ]);

  // Referential Integrity Delete Guards (Rule 21)
  const deleteCompany = useCallback(
    (companyId: string) => {
      const refSystems = db.systems.filter((s) => s.companyId === companyId).length;
      const refContracts = db.contracts.filter((c) => c.companyId === companyId).length;
      const refEmps = db.employees.filter((e) => e.companyId === companyId).length;
      if (refSystems > 0 || refContracts > 0 || refEmps > 0) {
        notify(
          `삭제 불가: 해당 계열사(${companyId})를 참조 중인 시스템(${refSystems}건), 계약(${refContracts}건), 인력(${refEmps}명)이 존재합니다.`,
          'error'
        );
        return false;
      }
      updateDb(
        (prev) => ({
          ...prev,
          companies: prev.companies.filter((c) => c.id !== companyId),
        }),
        {
          targetMenu: '01.01 계열사 Master',
          targetEntity: companyId,
          beforeValue: '활성 계열사',
          afterValue: '삭제됨',
          reason: '계열사 기준정보 삭제',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`계열사(${companyId})가 삭제되었습니다.`, 'success');
      return true;
    },
    [db.systems, db.contracts, db.employees, filters.year, filters.month, notify, updateDb]
  );

  const deleteSystem = useCallback(
    (systemId: string) => {
      const refContracts = db.contracts.filter((c) => c.systemId === systemId).length;
      const refEmps = db.employees.filter((e) => e.systemId === systemId).length;
      const refWorkloads = db.workloads.filter((w) => w.systemId === systemId).length;
      if (refContracts > 0 || refEmps > 0 || refWorkloads > 0) {
        notify(
          `삭제 불가: 시스템(${systemId})이 계약(${refContracts}건)·인력(${refEmps}명)·업무량(${refWorkloads}건)에서 참조 중입니다.`,
          'error'
        );
        return false;
      }
      updateDb(
        (prev) => ({
          ...prev,
          systems: prev.systems.filter((s) => s.id !== systemId),
        }),
        {
          targetMenu: '01.02 운영 시스템 Master',
          targetEntity: systemId,
          beforeValue: '운영 시스템',
          afterValue: '삭제됨',
          reason: '시스템 기준정보 삭제',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`시스템(${systemId})이 삭제되었습니다.`, 'success');
      return true;
    },
    [db.contracts, db.employees, db.workloads, filters.year, filters.month, notify, updateDb]
  );

  const deleteActivity = useCallback(
    (activityId: string) => {
      const refWorkloads = db.workloads.filter((w) => w.activityId === activityId).length;
      const refMappings = db.serviceMappings.filter((m) => m.activityId === activityId).length;
      if (refWorkloads > 0 || refMappings > 0) {
        notify(
          `삭제 불가: Activity(${activityId})가 업무량(${refWorkloads}건) 또는 서비스 매핑(${refMappings}건)에서 참조 중입니다.`,
          'error'
        );
        return false;
      }
      updateDb((prev) => ({
        ...prev,
        activities: prev.activities.filter((a) => a.id !== activityId),
      }));
      notify(`Activity(${activityId})가 삭제되었습니다.`, 'success');
      return true;
    },
    [db.workloads, db.serviceMappings, notify, updateDb]
  );

  const deleteEmployee = useCallback(
    (employeeId: string) => {
      const refDirect = db.directAssignments.filter((d) => d.sourceId === employeeId).length;
      const refAlloc = db.allocationRules.filter((r) => r.sourceId === employeeId).length;
      if (refDirect > 0 || refAlloc > 0) {
        notify(
          `삭제 불가: 인력(${employeeId})이 원가 귀속/배부 규칙에서 참조 중입니다. 먼저 귀속을 해제하세요.`,
          'error'
        );
        return false;
      }
      updateDb((prev) => ({
        ...prev,
        employees: prev.employees.filter((e) => e.id !== employeeId),
      }));
      notify(`인력(${employeeId})이 삭제되었습니다.`, 'success');
      return true;
    },
    [db.directAssignments, db.allocationRules, notify, updateDb]
  );

  const deleteCostElement = useCallback(
    (costElementId: string) => {
      const refDirect = db.directAssignments.filter((d) => d.costElementId === costElementId).length;
      const refAlloc = db.allocationRules.filter((r) => r.costElementId === costElementId).length;
      if (refDirect > 0 || refAlloc > 0) {
        notify(
          `삭제 불가: 원가 항목(${costElementId})이 원가 배부/귀속에서 사용 중입니다.`,
          'error'
        );
        return false;
      }
      updateDb((prev) => ({
        ...prev,
        costElements: prev.costElements.filter((c) => c.id !== costElementId),
      }));
      notify(`원가 항목(${costElementId})이 삭제되었습니다.`, 'success');
      return true;
    },
    [db.directAssignments, db.allocationRules, notify, updateDb]
  );

  const deleteService = useCallback(
    (serviceId: string) => {
      const refMappings = db.serviceMappings.filter((m) => m.serviceId === serviceId).length;
      if (refMappings > 0) {
        notify(
          `삭제 불가: 서비스(${serviceId})가 Activity–Service 매핑(${refMappings}건)에서 참조 중입니다.`,
          'error'
        );
        return false;
      }
      updateDb((prev) => ({
        ...prev,
        services: prev.services.filter((s) => s.id !== serviceId),
      }));
      notify(`서비스(${serviceId})가 삭제되었습니다.`, 'success');
      return true;
    },
    [db.serviceMappings, notify, updateDb]
  );

  // Rule 22: Block scenario snapshot confirmation if costing/mapping errors exist
  const saveScenarioSnapshot = useCallback(
    (scenarioId: string) => {
      const costingErrors = costing.validationIssues.filter((v) => v.severity === '오류');
      const mappingErrors = mappingResult.issues.filter((v) => v.severity === '오류');
      if (costingErrors.length > 0 || mappingErrors.length > 0) {
        notify(
          `확정 불가: 원가 산정 오류(${costingErrors.length}건) 또는 매핑 오류(${mappingErrors.length}건)가 존재합니다. 03.04 또는 04.05 화면에서 오류를 먼저 해결하세요.`,
          'error'
        );
        return false;
      }

      const targetScn = db.scenarios.find((s) => s.id === scenarioId);
      if (!targetScn) return false;
      if (targetScn.parameters.targetMarginRate >= 1 || targetScn.parameters.targetMarginRate < 0) {
        notify('목표 이익률은 0% 이상 100% 미만이어야 합니다.', 'error');
        return false;
      }

      const result = runPricingSimulation(db, targetScn, costing);
      const snapshotResult: ScenarioResult = {
        ...result,
        snapshotTaken: true,
        calculatedAt: new Date().toISOString(),
        snapshotParameters: JSON.parse(JSON.stringify(targetScn.parameters)),
      };

      updateDb(
        (prev) => ({
          ...prev,
          scenarios: prev.scenarios.map((s) =>
            s.id === scenarioId ? { ...s, isLocked: true, updatedAt: new Date().toISOString() } : s
          ),
          scenarioSnapshots: {
            ...prev.scenarioSnapshots,
            [scenarioId]: snapshotResult,
          },
        }),
        {
          targetMenu: '05.05 시나리오별 수익성 비교',
          targetEntity: targetScn.name,
          beforeValue: '유동 시뮬레이션 상태',
          afterValue: `확정 Snapshot 저장 (월 정기대가 ${snapshotResult.totals.monthlyRecurringPrice.toLocaleString()}원)`,
          reason: '시나리오 Snapshot 확정 및 재현성 보존',
          effectivePeriod: targetScn.period,
          scenarioId,
        }
      );
      notify(`시나리오 [${targetScn.name}]의 산정 결과가 Snapshot으로 확정 저장되었습니다.`, 'success');
      return true;
    },
    [costing, db, mappingResult.issues, notify, updateDb]
  );

  const cloneScenario = useCallback(
    (scenarioId: string) => {
      const src = db.scenarios.find((s) => s.id === scenarioId);
      if (!src) return;
      const newId = `SCN-${String(db.scenarios.length + 1).padStart(2, '0')}`;
      const cloned: Scenario = {
        ...JSON.parse(JSON.stringify(src)),
        id: newId,
        name: `${src.name} (복제본)`,
        isLocked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      updateDb(
        (prev) => ({
          ...prev,
          scenarios: [...prev.scenarios, cloned],
        }),
        {
          targetMenu: '05.05 시나리오별 수익성 비교',
          targetEntity: cloned.name,
          beforeValue: src.id,
          afterValue: newId,
          reason: '기존 시나리오 복제 생성',
          effectivePeriod: cloned.period,
          scenarioId: newId,
        }
      );
      setFilters((prev) => ({ ...prev, scenarioId: newId }));
      notify(`신규 시나리오 [${cloned.name}]이 생성되었습니다.`, 'success');
    },
    [db.scenarios, notify, updateDb]
  );

  const deleteScenario = useCallback(
    (scenarioId: string) => {
      if (db.scenarios.length <= 1) {
        notify('최소 1개 이상의 시나리오는 유지되어야 합니다.', 'warning');
        return false;
      }
      const remaining = db.scenarios.filter((s) => s.id !== scenarioId);
      updateDb((prev) => {
        const nextSnaps = { ...prev.scenarioSnapshots };
        delete nextSnaps[scenarioId];
        return {
          ...prev,
          scenarios: remaining,
          scenarioSnapshots: nextSnaps,
        };
      });
      if (filters.scenarioId === scenarioId) {
        setFilters((prev) => ({ ...prev, scenarioId: remaining[0].id }));
      }
      notify(`시나리오(${scenarioId})가 삭제되었습니다.`, 'info');
      return true;
    },
    [db.scenarios, filters.scenarioId, notify, updateDb]
  );

  const resetSampleData = useCallback(() => {
    const fresh = createInitialDatabase();
    setDb(fresh);
    setFilters((prev) => ({
      ...prev,
      companyId: 'ALL',
      systemId: 'ALL',
      scenarioId: 'SCN-02',
    }));
    notify('초기 샘플 가상 데이터로 재설정되었습니다.', 'success');
  }, [notify]);

  const exportJsonBackup = useCallback(() => {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        app: 'VNTG SM Costing & Pricing Simulator',
        version: '1.0',
        data: db,
      },
      null,
      2
    );
  }, [db]);

  const importJsonBackup = useCallback(
    (jsonString: string) => {
      try {
        const parsed = JSON.parse(jsonString);
        const candidate: SimulatorDatabase = parsed?.data ?? parsed;
        if (
          !candidate ||
          !Array.isArray(candidate.companies) ||
          !Array.isArray(candidate.systems) ||
          !Array.isArray(candidate.scenarios)
        ) {
          notify('유효한 VNTG Simulator 백업 JSON 형식이 아닙니다.', 'error');
          return false;
        }
        const hydrated = backfillMissingAiBenefitModels(candidate);
        setDb(hydrated);
        setFilters((prev) => ({
          ...prev,
          companyId: 'ALL',
          systemId: 'ALL',
          scenarioId: hydrated.scenarios[0]?.id || 'SCN-01',
        }));
        notify('JSON 전체 백업 데이터가 성공적으로 복원되었습니다.', 'success');
        return true;
      } catch {
        notify('JSON 파싱 오류: 백업 파일 형식을 확인해 주세요.', 'error');
        return false;
      }
    },
    [notify]
  );

  // Entity Upserts
  const upsertCompany = useCallback(
    (company: Company, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          companies: isNew
            ? [...prev.companies, company]
            : prev.companies.map((c) => (c.id === company.id ? company : c)),
        }),
        {
          targetMenu: '01.01 계열사 Master',
          targetEntity: `${company.id} ${company.name}`,
          beforeValue: isNew ? '신규' : '기존 데이터 수정',
          afterValue: `사업장 ${company.siteCount}개, 사용자 ${company.userCount}명`,
          reason: isNew ? '신규 계열사 등록' : '계열사 기준정보 수정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`계열사 [${company.name}]이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const upsertSystem = useCallback(
    (sys: ManagedSystem, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          systems: isNew
            ? [...prev.systems, sys]
            : prev.systems.map((s) => (s.id === sys.id ? sys : s)),
        }),
        {
          targetMenu: '01.02 운영 시스템 Master',
          targetEntity: `${sys.id} ${sys.name}`,
          beforeValue: isNew ? '신규' : '시스템 정보 수정',
          afterValue: `${sys.systemType} / SLA ${sys.defaultSlaLevel} / I/F ${sys.interfaceCount}개`,
          reason: isNew ? '신규 운영 시스템 등록' : '운영 시스템 정보 수정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`운영 시스템 [${sys.name}]이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const upsertActivity = useCallback(
    (act: Activity, isNew: boolean) => {
      const syncedBaseline = act.baselineMHPerUnit ?? act.standardMH;
      const syncedAct: Activity = {
        ...act,
        standardMH: syncedBaseline,
        baselineMHPerUnit: syncedBaseline,
      };
      updateDb(
        (prev) => ({
          ...prev,
          activities: isNew
            ? [...prev.activities, syncedAct]
            : prev.activities.map((a) => (a.id === syncedAct.id ? syncedAct : a)),
          // Bidirectional sync: propagate 01.03 edits to matching 05.06 analysisUnits
          scenarios: prev.scenarios.map((scn) => {
            if (!scn.aiBenefitModel) return scn;
            let touched = false;
            const nextUnits = scn.aiBenefitModel.analysisUnits.map((u) => {
              if (u.activityId !== syncedAct.id) return u;
              touched = true;
              return {
                ...u,
                activityName: syncedAct.name,
                measurementUnit: syncedAct.measurementUnit ?? u.measurementUnit,
                measurementPeriod: syncedAct.measurementPeriod ?? u.measurementPeriod,
                h0PerUnit: syncedAct.baselineMHPerUnit ?? u.h0PerUnit,
                h1PerUnit: syncedAct.aiAppliedMHPerUnit ?? u.h1PerUnit,
                monthlyVolume: syncedAct.monthlyWorkload ?? u.monthlyVolume,
                is24x7CapacityOnly: syncedAct.is24x7CapacityOnly ?? u.is24x7CapacityOnly,
              };
            });
            return touched
              ? { ...scn, aiBenefitModel: { ...scn.aiBenefitModel, analysisUnits: nextUnits } }
              : scn;
          }),
        }),
        {
          targetMenu: '01.03 업무영역 Activity Master',
          targetEntity: `${syncedAct.id} ${syncedAct.name}`,
          beforeValue: isNew ? '신규' : 'Activity 수정',
          afterValue: `기준공수 H0=${syncedBaseline} (${syncedAct.measurementUnit ?? syncedAct.workloadUnit}) / H1=${syncedAct.aiAppliedMHPerUnit ?? '-'}`,
          reason: isNew ? '신규 Activity 등록' : 'Activity 기준정보 수정 (05.06 자동연동)',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`Activity [${syncedAct.name}]이 저장되어 05.06 시뮬레이션에 반영되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const upsertCostElement = useCallback(
    (ce: CostElement, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          costElements: isNew
            ? [...prev.costElements, ce]
            : prev.costElements.map((c) => (c.id === ce.id ? ce : c)),
          // Sync updated AI Cost Element monthlyAmount to matching direct/indirect costing rules automatically
          directAssignments:
            ce.majorCategory === 'AI 비용' && typeof ce.monthlyAmount === 'number'
              ? prev.directAssignments.map((d) =>
                  d.sourceType === 'COST' && d.costElementId === ce.id
                    ? { ...d, monthlySourceCost: ce.monthlyAmount as number }
                    : d
                )
              : prev.directAssignments,
          allocationRules:
            ce.majorCategory === 'AI 비용' && typeof ce.monthlyAmount === 'number'
              ? prev.allocationRules.map((r) =>
                  r.sourceType === 'COST' && r.costElementId === ce.id
                    ? { ...r, targetCost: ce.monthlyAmount as number }
                    : r
                )
              : prev.allocationRules,
        }),
        {
          targetMenu: '01.04 원가 항목 Master',
          targetEntity: `${ce.id} ${ce.name}`,
          beforeValue: isNew ? '신규' : '단가·귀속분류 수정',
          afterValue: `기준단가 ${ce.defaultUnitPrice.toLocaleString()}원 (${ce.majorCategory === 'AI 비용' ? ce.aiCostClassification ?? '계열사 공통비' : ce.directIndirect})`,
          reason: isNew ? '원가 항목 신규 등록' : '원가 항목 수정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`원가 항목 [${ce.name}]이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const upsertGradeRate = useCallback(
    (gr: GradeRate) => {
      updateDb(
        (prev) => ({
          ...prev,
          gradeRates: prev.gradeRates.map((g) => (g.id === gr.id ? gr : g)),
        }),
        {
          targetMenu: '01.04 원가 항목 Master',
          targetEntity: `기술등급 [${gr.grade}] 단가`,
          beforeValue: '기존 등급 단가',
          afterValue: `월 인력원가 ${gr.monthlyLaborCost.toLocaleString()}원 / 청구단가 ${gr.monthlyBillingPrice.toLocaleString()}원`,
          reason: '기술등급별 원가 및 청구단가 조정',
          effectivePeriod: `${gr.effectiveYear}-01 ~ ${gr.effectiveYear}-12`,
        }
      );
      notify(`[${gr.grade}] 등급 단가가 수정되었습니다.`, 'success');
    },
    [notify, updateDb]
  );

  const upsertContract = useCallback(
    (cnt: Contract, isNew: boolean) => {
      updateDb((prev) => ({
        ...prev,
        contracts: isNew
          ? [...prev.contracts, cnt]
          : prev.contracts.map((c) => (c.id === cnt.id ? cnt : c)),
      }));
      notify(`계약 정보 [${cnt.id}]가 저장되었습니다.`, 'success');
    },
    [notify, updateDb]
  );

  const upsertEmployee = useCallback(
    (emp: Employee, isNew: boolean) => {
      if (emp.smRatio > 1 || emp.smRatio < 0) {
        notify('SM 투입률은 0% ~ 100% 사이여야 합니다.', 'error');
        return;
      }
      updateDb((prev) => ({
        ...prev,
        employees: isNew
          ? [...prev.employees, emp]
          : prev.employees.map((e) => (e.id === emp.id ? emp : e)),
      }));
      notify(`인력 [${emp.name}] 정보가 저장되었습니다.`, 'success');
    },
    [notify, updateDb]
  );

  const updateThresholds = useCallback(
    (t: TrafficLightThreshold) => {
      updateDb((prev) => ({ ...prev, trafficThresholds: t }));
      notify('신호등 판정 임계 기준이 업데이트되었습니다.', 'success');
    },
    [notify, updateDb]
  );

  const importSRRecords = useCallback(
    (records: SRRecord[], replaceExisting = false) => {
      updateDb(
        (prev) => ({
          ...prev,
          srRecords: replaceExisting ? records : [...records, ...prev.srRecords],
        }),
        {
          targetMenu: '02.02 ITSM 등록 SR 실적 현황',
          targetEntity: `ITSM SR 데이터 (${records.length}건)`,
          beforeValue: replaceExisting ? '기존 실적 대체' : '기존 실적 유지',
          afterValue: `${records.length}건 CSV Import 반영`,
          reason: 'ITSM SR 실적 CSV 일괄 업로드',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`ITSM SR 데이터 ${records.length}건이 반영되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const upsertDirectAssignment = useCallback(
    (da: DirectAssignment, isNew: boolean) => {
      updateDb((prev) => ({
        ...prev,
        directAssignments: isNew
          ? [...prev.directAssignments, da]
          : prev.directAssignments.map((d) => (d.id === da.id ? da : d)),
      }));
      notify(`직접원가 귀속 [${da.sourceName}]이 저장되었습니다.`, 'success');
    },
    [notify, updateDb]
  );

  const updateAllocationRule = useCallback(
    (rule: AllocationRule) => {
      updateDb(
        (prev) => ({
          ...prev,
          allocationRules: prev.allocationRules.map((r) => (r.id === rule.id ? rule : r)),
        }),
        {
          targetMenu: '03.02 간접비 귀속관리',
          targetEntity: `${rule.id} ${rule.sourceName}`,
          beforeValue: '기존 배부 기준',
          afterValue: `배부 기준 [${rule.driverType}] / Receiver ${rule.receivers.length}건`,
          reason: '간접비 배부 기준 및 배부율 조정',
          effectivePeriod: rule.period,
        }
      );
      notify(`배부 규칙 [${rule.sourceName}]이 업데이트되었습니다.`, 'success');
    },
    [notify, updateDb]
  );

  const updateWorkload = useCallback(
    (wl: Workload) => {
      updateDb((prev) => ({
        ...prev,
        workloads: prev.workloads.map((w) => (w.id === wl.id ? wl : w)),
      }));
    },
    [updateDb]
  );

  const upsertService = useCallback(
    (svc: ServiceItem, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          services: isNew
            ? [...prev.services, svc]
            : prev.services.map((s) => (s.id === svc.id ? svc : s)),
        }),
        {
          targetMenu: '04. 서비스 카테고리 관리',
          targetEntity: `${svc.id} ${svc.name}`,
          beforeValue: isNew ? '신규' : '서비스 수정',
          afterValue: `${svc.category} / 기본건수 ${svc.baseSRCount}건`,
          reason: isNew ? '신규 서비스 등록' : '서비스 기준정보 수정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`서비스 [${svc.name}]이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const updateSLALevel = useCallback(
    (sla: SLALevel) => {
      updateDb(
        (prev) => ({
          ...prev,
          slaLevels: prev.slaLevels.map((s) => (s.id === sla.id ? sla : s)),
        }),
        {
          targetMenu: '04.02 SLA Level 및 대응기준 관리',
          targetEntity: `SLA ${sla.level}`,
          beforeValue: '기존 SLA 기준',
          afterValue: `필요원가 ${sla.totalRequiredCost.toLocaleString()}원 / 추가 FTE ${sla.extraFTE}`,
          reason: 'SLA 수준별 대응기준 및 필요원가 수정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`SLA [${sla.level}] 기준이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const upsertServiceMapping = useCallback(
    (mp: ServiceMapping, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          serviceMappings: isNew
            ? [...prev.serviceMappings, mp]
            : prev.serviceMappings.map((m) => (m.id === mp.id ? mp : m)),
        }),
        {
          targetMenu: '04.05 Activity–Service Mapping 결과',
          targetEntity: `${mp.activityId} -> ${mp.serviceId}`,
          beforeValue: isNew ? '신규 매핑' : '매핑 변경',
          afterValue: `배부율 ${(mp.allocationRate * 100).toFixed(1)}% (${mp.serviceCategory})`,
          reason: 'Activity-Service 원가 매핑 조정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify('Activity–Service 매핑이 저장되었습니다.', 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const deleteServiceMapping = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        serviceMappings: prev.serviceMappings.filter((m) => m.id !== id),
      }));
      notify('매핑 항목이 삭제되었습니다.', 'info');
    },
    [notify, updateDb]
  );

  const updateServiceScope = useCallback(
    (scope: ServiceScope) => {
      updateDb((prev) => ({
        ...prev,
        serviceScopes: prev.serviceScopes.map((s) => (s.id === scope.id ? scope : s)),
      }));
    },
    [updateDb]
  );

  const upsertScenario = useCallback(
    (scn: Scenario, isNew: boolean) => {
      if (scn.parameters.targetMarginRate >= 1 || scn.parameters.targetMarginRate < 0) {
        notify('목표 이익률은 0% 이상 100% 미만이어야 합니다.', 'error');
        return;
      }
      const syncedScn: Scenario = scn.aiBenefitModel
        ? {
            ...scn,
            aiBenefitModel: {
              ...scn.aiBenefitModel,
              recoveryRate: scn.parameters.aiRecoveryRate,
              recoveryIncludedInToBePrice: Boolean(scn.parameters.aiRecoveryIncludedInToBe),
            },
          }
        : scn;
      updateDb((prev) => ({
        ...prev,
        scenarios: isNew
          ? [...prev.scenarios, syncedScn]
          : prev.scenarios.map((s) =>
              s.id === syncedScn.id
                ? { ...syncedScn, isLocked: false, updatedAt: new Date().toISOString() }
                : s
            ),
      }));
    },
    [notify, updateDb]
  );

  const updateAiBenefitModel = useCallback(
    (nextModel: AiBenefitModelConfig) => {
      updateDb((prev) => {
        const unitByActId = new Map(nextModel.analysisUnits.map((u) => [u.activityId, u]));
        return {
          ...prev,
          // Bidirectional sync: reflect 05.06 Area 1 edits back into 01.03 Activity Master
          activities: prev.activities.map((a) => {
            const u = unitByActId.get(a.id);
            if (!u) return a;
            return {
              ...a,
              measurementUnit: u.measurementUnit,
              measurementPeriod: u.measurementPeriod,
              standardMH: u.h0PerUnit,
              baselineMHPerUnit: u.h0PerUnit,
              aiAppliedMHPerUnit: u.h1PerUnit,
              monthlyWorkload: u.monthlyVolume,
              is24x7CapacityOnly: u.is24x7CapacityOnly,
            };
          }),
          scenarios: prev.scenarios.map((s) =>
            s.id === activeScenario.id
              ? {
                  ...s,
                  parameters: {
                    ...s.parameters,
                    aiRecoveryRate: nextModel.recoveryRate,
                    aiRecoveryIncludedInToBe: nextModel.recoveryIncludedInToBePrice,
                  },
                  aiBenefitModel: nextModel,
                  isLocked: false,
                  updatedAt: new Date().toISOString(),
                }
              : s
          ),
        };
      });
    },
    [activeScenario.id, updateDb]
  );

  const upsertProjectMaster = useCallback(
    (proj: ProjectMasterItem, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          projectMaster: isNew
            ? [...prev.projectMaster, proj]
            : prev.projectMaster.map((p) => (p.id === proj.id ? proj : p)),
        }),
        {
          targetMenu: '01.05 신규 프로젝트 Master',
          targetEntity: `${proj.projectCode} ${proj.name}`,
          beforeValue: isNew ? '신규' : '기존 프로젝트 수정',
          afterValue: `${proj.category} / 계획 ${proj.plannedMH}MH / ${proj.contractStatus}`,
          reason: isNew ? '신규 프로젝트 Master 등록' : '프로젝트 Master 정보 수정',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`프로젝트 [${proj.name}]이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const deleteProjectMaster = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        projectMaster: prev.projectMaster.filter((p) => p.id !== id),
      }));
      notify(`프로젝트(${id})가 삭제되었습니다.`, 'info');
    },
    [notify, updateDb]
  );

  const upsertItsmMeasurement = useCallback(
    (rec: ItsmMeasurementRecord, isNew: boolean) => {
      updateDb(
        (prev) => ({
          ...prev,
          itsmMeasurements: isNew
            ? [...prev.itsmMeasurements, rec]
            : prev.itsmMeasurements.map((m) => (m.id === rec.id ? rec : m)),
        }),
        {
          targetMenu: '01.06 ITSM 전후 실측 이력 Master',
          targetEntity: `${rec.pairCode} ${rec.taskOrIncidentCategory}`,
          beforeValue: isNew ? '신규' : 'ITSM 실측 수정',
          afterValue: `${rec.benefitType === 'T' ? '업무시간(T)' : '장애대응(Q)'} / ${rec.dataStatus}`,
          reason: isNew ? 'ITSM 전후 실측 이력 등록' : 'ITSM 전후 실측 이력 갱신',
          effectivePeriod: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
        }
      );
      notify(`ITSM 실측 이력 [${rec.pairCode}]이 저장되었습니다.`, 'success');
    },
    [filters.month, filters.year, notify, updateDb]
  );

  const deleteItsmMeasurement = useCallback(
    (id: string) => {
      updateDb((prev) => ({
        ...prev,
        itsmMeasurements: prev.itsmMeasurements.filter((m) => m.id !== id),
      }));
      notify(`ITSM 실측 이력(${id})이 삭제되었습니다.`, 'info');
    },
    [notify, updateDb]
  );

  return (
    <SimulatorContext.Provider
      value={{
        db,
        activeMenu,
        setActiveMenu,
        filters,
        setFilters,
        costing,
        scopedAiCostBreakdown,
        mappingResult,
        activeScenario,
        activeSimulation,
        activeAiBenefit,
        scenarioResultsMap,
        toasts,
        notify,
        dismissToast,
        updateDb,
        deleteCompany,
        deleteSystem,
        deleteActivity,
        deleteEmployee,
        deleteCostElement,
        deleteService,
        saveScenarioSnapshot,
        cloneScenario,
        deleteScenario,
        resetSampleData,
        exportJsonBackup,
        importJsonBackup,
        upsertCompany,
        upsertSystem,
        upsertActivity,
        upsertCostElement,
        upsertGradeRate,
        upsertContract,
        upsertEmployee,
        updateThresholds,
        importSRRecords,
        upsertDirectAssignment,
        updateAllocationRule,
        updateWorkload,
        upsertService,
        updateSLALevel,
        upsertServiceMapping,
        deleteServiceMapping,
        updateServiceScope,
        upsertScenario,
        updateAiBenefitModel,
        upsertProjectMaster,
        deleteProjectMaster,
        upsertItsmMeasurement,
        deleteItsmMeasurement,
      }}
    >
      {children}
    </SimulatorContext.Provider>
  );
};

export function useSimulator(): SimulatorContextValue {
  const ctx = useContext(SimulatorContext);
  if (!ctx) throw new Error('useSimulator must be used inside SimulatorProvider');
  return ctx;
}
