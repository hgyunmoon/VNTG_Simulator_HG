/**
 * VNTG SM Costing & Pricing Simulator — Core Domain Models
 * Defines all 22 required entities and simulation structures.
 */

export type SystemType = 'ERP' | 'MES' | 'Level2' | 'Groupware';
export type TechGrade = '특급' | '고급' | '중급' | '초급';
export type SLALevelName = 'Basic' | 'Standard' | 'Premium';
export type CurrencyUnit = 'KRW' | 'MAN' | 'MILLION';
export type ScopeStatus = '기본 제공' | 'SLA 차등' | '특화 서비스' | '추가 요청' | '제외';
export type ServiceCategoryType = '기본 제공' | 'SLA 차등' | '특화 서비스' | '추가 요청' | '제외 범위';
export type CostBasisMode = 'topdown' | 'bottomup' | 'hybrid';
export type OverheadMode = 'pool' | 'rate' | 'fixed';
export type MarginMode = 'margin' | 'markup';

export type MenuId =
  | 'HOME'
  | '01.01' | '01.02' | '01.03' | '01.04' | '01.05' | '01.06'
  | '02.01' | '02.02'
  | '03.01' | '03.02' | '03.03' | '03.04'
  | '04.01' | '04.02' | '04.03' | '04.04' | '04.05' | '04.06'
  | '05.01' | '05.02' | '05.03' | '05.04' | '05.05' | '05.06'
  | '06.01' | '06.02' | '06.03' | '06.04';

export interface GlobalFilters {
  companyId: string; // 'ALL' or Company ID
  systemId: string;  // 'ALL' or System ID
  year: number;
  month: number;
  scenarioId: string;
  unit: CurrencyUnit;
}

// 1. Companies (01.01)
export interface Company {
  id: string;
  name: string;
  industryType: string;
  siteNames: string;
  siteCount: number;
  userCount: number;
  systemCount: number;
  department: string;
  contractStartDate: string;
  contractEndDate: string;
  isActive: boolean;
  isPilot?: boolean;
  pilotOrder?: number;
  groupSector?: string;
}

// 2. Systems (01.02)
export interface ManagedSystem {
  id: string;
  name: string;
  systemType: SystemType;
  companyId: string;
  siteName: string;
  userCount: number;
  interfaceCount: number;
  operatingHours: string; // e.g., '24x7', '08:00-20:00', '09:00-18:00'
  criticality: '상' | '중' | '하';
  complexity: '상' | '중' | '하';
  defaultSlaLevel: SLALevelName;
  excludedScopeNote: string;
  isActive: boolean;
}

// 3. Employees (02.01 Tab / Costing)
export interface Employee {
  id: string;
  name: string;
  department: string;
  grade: TechGrade;
  monthlyCost: number;        // 월 인력원가 (원)
  monthlyBillingRate: number; // 월 고객 청구단가 (원)
  contractHourlyBillingRate?: number; // 계약상 별도 시간당 청구단가 (존재 시 우선 적용)
  availableMH: number;        // 월간 유효 업무 가능시간 (MH, e.g. 160)
  smRatio: number;            // SM 투입률 (0 ~ 1)
  assignmentType: '전담' | '공통';
  companyId: string;          // 전담인력 주 계열사 또는 'COMMON'
  systemId: string;           // 전담인력 주 시스템 또는 'COMMON'
  isAssumption?: boolean;
}

// AI 비용 4대 귀속분류 (01.04 -> 05.06 영역 6 자동집계)
export type AiCostClassification =
  | '계열사 직접비'
  | '계열사 공통비'
  | 'VNTG 자체비용'
  | '미래 투자비용';

// 4. CostElements (01.04)
export interface CostElement {
  id: string;
  name: string;
  majorCategory: '인건비' | '운영비' | 'Tool/라이선스' | 'AI 비용' | '외주비' | '공통관리비' | '기타';
  minorCategory: string;
  directIndirect: '직접비' | '간접비';
  fixedVariable: '고정비' | '변동비';
  unit: string;
  defaultUnitPrice: number;
  grade?: TechGrade | '';
  defaultAssignmentMethod: '직접귀속' | 'Driver배부' | '공통관리비Pool';
  defaultAllocationDriver: AllocationDriverType;
  isAvoidable: boolean; // 회피가능 원가 여부
  validFrom: string;
  validTo: string;
  monthlyAmount?: number; // 비인력 원천 비용 발생액(월)
  sourceCompanyId?: string;
  sourceSystemId?: string;
  aiCostClassification?: AiCostClassification; // AI 비용 4대 귀속분류 (majorCategory === 'AI 비용')
  isAssumption?: boolean;
}

// 5. GradeRates (01.04 Tab 2)
export interface GradeRate {
  id: string;
  grade: TechGrade;
  monthlyLaborCost: number;     // 월 인력원가 단가
  monthlyBillingPrice: number;  // 월 고객 청구용 M/M 단가
  hourlyLaborCost: number;      // 시간당 인력원가 (월 원가 / 160)
  hourlyBillingPrice: number;   // 시간당 청구단가
  effectiveYear: number;
}

// 6. Activities (01.03)
export type WorkDomainId = 'DOM-01' | 'DOM-02' | 'DOM-03' | 'DOM-04';

export type ActivityMeasurementUnit =
  | '장애건'
  | '수정건'
  | '기능'
  | '점검회차'
  | '운영시간'
  | '운영월'
  | '대응건'
  | 'SR건'
  | '보고회차'
  | '추출건';

export interface Activity {
  id: string;
  domainId: WorkDomainId;
  domainName: string; // L1. 정기운영, L1. 장애관리, L1. 유지보수, L1. 운영지원
  name: string;
  description: string;
  applicableSystemTypes: SystemType[];
  executionType: '정기수행' | '상시모니터링' | '이벤트대응' | '요청기반';
  costDriver: string;
  workloadUnit: string;
  standardMH: number;
  frequency: '상시(24x7)' | '일간' | '주간' | '월간' | '수시';
  requiredGrade: TechGrade;
  aiApplicable: boolean;
  aiProductivityRate: number; // 0 ~ 1 (참고 지표, 05.06 실측 절감률로 자동 변환 금지)
  isActive: boolean;
  // 05.06 Activity 생산성 표준 측정단위 및 양방향 연동 필드
  measurementUnit?: ActivityMeasurementUnit;
  measurementPeriod?: '월간' | '주간' | '일간' | '상시';
  baselineMHPerUnit?: number;  // H0: AI 적용 전 기준공수 (MH/측정단위)
  aiAppliedMHPerUnit?: number; // H1: AI 적용 후 총투입공수 (직접+검토+수정/재작업+통합/현장검증 포함)
  monthlyWorkload?: number;    // N_i: 월간 AI 적용 업무량
  is24x7CapacityOnly?: boolean;// 24/7 상시 대기·운영 용량 구분 여부 (24h != 24MH 작업공수)
  isAssumption?: boolean;      // 시뮬레이션 예시·가정 데이터 여부
}

// 7. Contracts (02.01)
export interface Contract {
  id: string;
  year: number;
  month: number;
  companyId: string;
  systemId: string;
  startDate: string;
  endDate: string;
  contractMM: number;
  actualMM: number;
  gradeRatesSnapshot: Record<TechGrade, number>;
  monthlyContractFee: number; // 월 계약대가
  actualBilledAmount: number; // 실제 청구금액
  otherContractCost: number;  // 기타 계약비용
}

export interface TrafficLightThreshold {
  mmDiffWarnPct: number;     // 계약 M/M 대비 초과/미달 주의 임계치(%)
  mmDiffDangerPct: number;   // 위험 임계치(%)
  marginWarnPct: number;     // 수익성 하한 주의(%)
  marginDangerPct: number;   // 수익성 하한 위험(%)
}

// 8. SRRecords (02.02)
export type SRType = '단순문의' | '데이터추출' | '결함수정' | '기능개선' | '장애조치' | '인터페이스';
export type SRDifficulty = '상' | '중' | '하';

export interface SRRecord {
  id: string;
  registeredDate: string;
  completedDate: string;
  year: number;
  month: number;
  companyId: string;
  systemId: string;
  domainId: WorkDomainId;
  activityId: string;
  srType: SRType;
  title: string;
  difficulty: SRDifficulty;
  priority: '긴급' | '높음' | '보통' | '낮음';
  assigneeId: string;
  status: '완료' | '진행중' | '지연';
  actualMH: number;
  slaMet: boolean;
}

// 9. Workloads (03.03)
export interface Workload {
  id: string;
  period: string; // 'YYYY-MM'
  employeeId: string;
  companyId: string;
  systemId: string;
  domainId: WorkDomainId;
  activityId: string;
  activityShare: number;      // Top-down Activity 수행 비중 (0 ~ 1)
  volume: number;             // Bottom-up 업무량
  volumeUnit: string;
  standardMHPerUnit: number;  // 건당 표준공수
  frequency: string;
  operatingHours: number;     // 일/월 운영시간 기준
  minHeadcount: number;       // 최소 유지인력 (FTE)
  aiProductivityRate: number; // 0 ~ 1
  selectedBasis: CostBasisMode;
  itsmLinkedMH: number;
  nonItsmVolume: number;      // ITSM 미등록 정기/상시 업무량
}

// 10. DirectAssignments (03.01)
export interface DirectAssignment {
  id: string;
  period: string;
  costElementId: string;
  sourceId: string; // Employee ID or Cost item ID
  sourceType: 'EMPLOYEE' | 'COST';
  sourceName: string;
  monthlySourceCost: number;
  smRatio: number;
  companyId: string;
  systemId: string;
  activityId?: string;
  directRate: number; // 0 ~ 1
  assignedCost: number;
  validFrom: string;
  validTo: string;
}

// 11. AllocationRules (03.02)
export type AllocationDriverType =
  | '실제 수행공수'
  | '표준공수 환산 업무량'
  | 'SR 처리 건수'
  | '관리 시스템 수'
  | 'Interface 수'
  | '사용자 수'
  | '라이선스 사용량'
  | '직접원가 비중'
  | '사용자 지정 배부율';

export interface AllocationReceiverRule {
  companyId: string;
  systemId: string;
  driverValue: number;
  manualRate?: number; // used when driverType === '사용자 지정 배부율'
}

export interface AllocationRule {
  id: string;
  period: string;
  costElementId: string;
  sourceId: string; // Employee ID or Cost ID
  sourceType: 'EMPLOYEE' | 'COST';
  sourceName: string;
  targetCost: number;
  sourceFTE: number;
  driverType: AllocationDriverType;
  isCorporateOverhead: boolean; // 전사 공통관리비 여부 (별도 Pool)
  receivers: AllocationReceiverRule[];
  validFrom: string;
  validTo: string;
}

// 12. AllocationResults (03.02 computed)
export interface AllocationResult {
  id: string;
  ruleId: string;
  period: string;
  costElementId: string;
  sourceId: string;
  sourceName: string;
  driverType: AllocationDriverType;
  companyId: string;
  systemId: string;
  driverValue: number;
  allocationRate: number; // 0 ~ 1
  allocatedFTE: number;
  allocatedCost: number;
  aiSeparatedCost: number; // 별도 AI 비용 원가항목(Claude·Gemini) 배부원가
  isCorporateOverhead: boolean;
}

// 13. ActivityCosts (03.03 computed)
export interface ActivityCost {
  id: string;
  period: string;
  employeeId: string;
  companyId: string;
  systemId: string;
  domainId: WorkDomainId;
  activityId: string;
  grade: TechGrade;
  topDownFTE: number;
  topDownMH: number;
  topDownCost: number;
  bottomUpMH: number;
  bottomUpFTE: number;
  bottomUpCost: number;
  appliedFTE: number;
  appliedMH: number;
  appliedCost: number;
  varianceCost: number; // Top-down - Bottom-up
  varianceReason: string;
}

// 14. CostPools (03.04 computed)
export interface CostPool {
  id: string;
  companyId: string;
  systemId: string;
  domainId: WorkDomainId;
  activityId: string;
  totalMH: number;
  totalFTE: number;
  directLaborCost: number;
  allocatedLaborCost: number;
  directOperatingCost: number;
  allocatedOperatingCost: number;
  toolLicenseCost: number;
  generalToolLicenseCost: number;
  aiToolLicenseCost: number;
  outsourcingCost: number;
  totalOperatingCost: number;
  sharePct: number;
}

export interface ValidationIssue {
  id: string;
  severity: '정상' | '주의' | '오류';
  category: string;
  message: string;
  targetMenu: MenuId;
  detailValue?: string;
}

// 15. Services (04.01, 04.03, 04.04)
export interface ServiceItem {
  id: string;
  name: string;
  category: '기본 제공' | '특화 서비스' | '추가 요청';
  companyIds: string[]; // 'ALL' or specific company IDs
  systemIds: string[];  // 'ALL' or specific system IDs
  description: string;
  activityIds: string[];
  baseOperatingHours: string;
  baseWorkload: number;
  baseSRCount: number;        // default 100 for base SR service
  simpleSRRatio: number;      // e.g. 0.70
  complexSRRatio: number;     // e.g. 0.30
  simpleSRStandardMH: number; // e.g. 0.5
  complexSRStandardMH: number;// e.g. 2.0
  frequency: string;
  requiredFTE: number;
  requiredMH: number;
  toolCost: number;
  extraOperatingCost: number;
  baseServiceCost: number;
  unitPrice: number;          // 건당 대가 (for 추가 요청)
  standardMH: number;         // 건당 표준공수 (for 추가 요청)
  requiredGrade: TechGrade;
  billingUnit: string;        // '월정액' | '건당' | 'M/D'
  isSeparateSI: boolean;
  validFrom: string;
  validTo: string;
}

// 16. SLALevels (04.02)
export interface SLALevel {
  id: string;
  level: SLALevelName;
  systemTypes: SystemType[];
  operatingHours: string;
  weekdayResponseHours: string;
  nightSupport: boolean;
  holidaySupport: boolean;
  targetResponseTime: string;   // e.g. '15분 이내'
  targetResolutionTime: string; // e.g. '2시간 이내'
  standbyHeadcount: number;
  extraFTE: number;
  extraMH: number;
  standbyCost: number;
  totalRequiredCost: number;    // 필요원가 (증분은 Basic 대비 차액으로 동적 계산)
  conditionNote: string;
}

// 17. ServiceMappings (04.05)
export interface ServiceMapping {
  id: string;
  activityId: string;
  serviceId: string;
  serviceCategory: ServiceCategoryType;
  condition: string;      // e.g. '업무시간 내 기본 대응', '야간/휴일 SLA 대응', '제외 범위(PLC/인프라)'
  allocationRate: number; // 0 ~ 1 (Activity 원가 기준 합계 100% 검증)
  scopeType: '기본 범위' | '추가 범위' | '제외 범위';
}

// 18. ServiceScopes (04.06)
export interface ServiceScope {
  id: string;
  companyId: string;
  systemId: string;
  serviceId: string;
  activityId: string;
  status: ScopeStatus;
  isProvided: boolean;
  isBase: boolean;
  isOptional: boolean;
  isAdditional: boolean;
  isExcluded: boolean;
  conditionNote: string;
  workload: number;
  frequency: string;
  slaLevel: SLALevelName;
  scopeDescription: string;
  exclusionReason: string;
}

// 19. PricingParameters (05.02)
export interface PricingParameters {
  baseSRCount: number;          // 기본 제공 SR 건수 (기본 100)
  expectedSRCount: number;      // 예상 월 SR 발생 건수
  simpleSRRatio: number;        // 단순 SR 비율 (0 ~ 1)
  simpleSRMH: number;           // 단순 SR 표준공수
  complexSRMH: number;          // 복합 SR 표준공수
  operatingHoursPerDay: number; // 일 운영시간
  inspectionCountPerMonth: number;
  monitoringTargetCount: number;
  interfaceCount: number;
  minMaintainedFTE: number;     // 최소 유지인력
  slaResponseMinutes: number;
  aiAppliedActivityIds: string[];
  aiProductivityRate: number;   // AI 생산성 개선율 (0 ~ 1)
  aiToolMonthlyCost: number;    // 추가 AI Tool & 라이선스 월 비용
  aiRecoveryRate: number;       // AI 비용 회수율 (0 ~ 1, 5%p 단위, 초기값 0%)
  aiRecoveryIncludedInToBe?: boolean; // To-Be 월 계약대가에 AI 회수액(A_C) 포함 여부 (V10 이중반영 방지)
  aiCustomerShareRate?: number; // [Deprecated legacy backup compatibility]
  overheadMode: OverheadMode;
  overheadRate: number;         // 공통관리비율 (0 ~ 1)
  overheadFixedAmount: number;  // 계열사별 지정 공통관리비
  indirectAllocationDriver: '원가항목 기본값' | AllocationDriverType; // 간접비 통합 배부 기준
  useCostingAiCost: boolean;    // 03.원가산정 AI 비용(Claude·Gemini) 연계 여부
  marginMode: MarginMode;
  targetMarginRate: number;     // 목표 이익률 또는 가산율 (0 ~ 0.99)
  costBasisMode: CostBasisMode; // 적용 원가 산정 기준
  extraReportCount: number;     // 예상 추가 Report 건수
  extraDataExtractCount: number;// 예상 대량 데이터 추출 건수
  extraNewInterfaceCount: number;// 예상 신규 I/F 연결 개발 건수
  extraFeatureImproveCount: number;// 예상 화면·기능 개선(SM관리 일회성) 건수
}

export type AiReadinessGrade = '상' | '중' | '하' | '적용 불가';
export type DataMeasurementStatus = '실측' | '시뮬레이션 가정' | '데이터 미확보';
export type AiFeasibilityStatus = '경제성 확보' | '손익분기' | '경제성 미확보';

export interface AiAnalysisUnitItem {
  id: string;
  domainType: 'SM' | 'SI';
  companyId: string;
  companyName: string;
  serviceOrProjectName: string;
  workUnitOrPackage: string;
  activityId: string;
  activityName: string;
  measurementUnit: ActivityMeasurementUnit; // 장애건, 수정건, 기능, 점검회차, 운영시간, 운영월, 대응건 등
  measurementPeriod: '월간' | '주간' | '일간' | '상시';
  is24x7CapacityOnly?: boolean; // 24/7 상시 대기·운영 용량과 실제 장애 대응공수 구분
  readinessGrade: AiReadinessGrade; // 참고 평가등급 (절감률로 자동 변환 금지)
  structuredScore: number;          // 정형성 (1~5)
  repeatabilityScore: number;       // 반복성 (1~5)
  techFeasibilityScore: number;     // 기술적 적용 가능성 (1~5)
  securityConstraintNote: string;   // 검증·보안 제약
  dataStatus: DataMeasurementStatus;
  h0PerUnit: number;                // H0: AI 적용 전 기준공수
  h1PerUnit: number;                // H1: AI 적용 후 총투입공수 (직접+검토+수정/재작업+통합/현장검증 포함, Hv 미사용)
  monthlyVolume: number;            // N_i: 월간 AI 적용 업무량
  isAssumption?: boolean;           // 예시·시뮬레이션 가정 데이터 여부
  reallocationNote?: string;
}

// 2-2. Employee x Activity Mapping (인력별 AI 절감공수 귀속)
export interface EmployeeActivityMapping {
  id: string;
  employeeId: string;
  activityId: string;
  companyId: string;
  serviceId: string;
  period: string;                   // 측정기간 (e.g. '2026-12')
  beforeMH: number;                 // H0_{e,i}: AI 적용 전 투입공수
  afterMH: number;                  // H1_{e,i}: AI 적용 후 투입공수
  essentialOperatingMH?: number;    // 기존 운영업무 필수 유지공수 (상시/야간대기 등)
  dataStatus: DataMeasurementStatus;// 실측 / 시뮬레이션 가정 / 데이터 미확보
  isAssumption: boolean;            // 03.03 비율 배분 등 시뮬레이션 가정 여부
  note?: string;
}

// 4-1. Employee x Project Mapping (인력별 신규 프로젝트 재배치)
export interface EmployeeProjectAssignment {
  id: string;
  employeeId: string;
  projectId: string;                // 01.05 ProjectMasterItem.id
  projectType: 'P1' | 'P2' | 'P3';
  assignmentPeriod: string;         // 투입기간 (e.g. '2026-12')
  assignedMH: number;               // 배정공수 (MH/월)
  billingRate: number;              // 적용 시간당 청구단가 (원/MH)
  laborCostRate?: number;           // 적용 시간당 인력원가 (미지정 시 인력 Master 자동계산)
  otherProjectCost?: number;        // 기타 비-AI 프로젝트 원가 (원/월, V08 AI 비용 제외)
  containsAiCost?: boolean;         // V08 검증용 플래그 (AI 비용 중복 포함 여부)
  isAssumption: boolean;
  note?: string;
}

export type ProjectContractStatus = '확정' | '협의중' | '제안';

export interface ProjectMasterItem {
  id: string;
  projectCode: string;
  name: string;
  companyId: string;
  category: 'P1' | 'P2' | 'P3';
  workPackageName: string;
  linkedActivityIds: string[];
  requiredSkillNote: string;
  plannedMH: number;                // 필요공수 (Hdemand_p, MH/월)
  unitPricePerMH: number;           // 청구단가 (원/MH)
  contractAmount?: number;          // 월 계약금액 (미입력 시 plannedMH * unitPricePerMH)
  contractStatus: ProjectContractStatus;
  additionalOutsourcingCost: number; // 비-AI 추가 외주비
  additionalLicenseCost: number;     // 비-AI 추가 일반 라이선스비 (AI 비용 제외)
  additionalHiringCost: number;      // 비-AI 추가 채용/투입비
  additionalOtherOpCost: number;     // 비-AI 기타 운영비
  pmName: string;
  periodLabel: string;
  isActive: boolean;
  isAssumption?: boolean;
}

export interface ItsmMeasurementSample {
  id: string;
  srTitle: string;
  beforeTicketId: string;
  beforeDate: string;
  beforeMH: number;
  afterTicketId: string;
  afterDate: string;
  afterMH: number;
  handlerName?: string;
  handlerGrade?: string;
  handlerHourlyWage?: number;
  note: string;
}

export interface ItsmMeasurementRecord {
  id: string;
  pairCode: string;
  companyId: string;
  systemId: string;
  activityId: string;
  benefitType: 'T' | 'Q';
  affiliateRole: string;
  taskOrIncidentCategory: string;
  measurementMode: 'monthlyHours' | 'perIncident' | 'directTotalMH';
  monthlyCount: number;
  beforeValue: number;
  afterValue: number;
  hoursReducedPerIncident: number;
  responderCount: number;
  hourlyWage: number;
  dataStatus: DataMeasurementStatus;
  measuredPeriod: string;
  mappingRuleNote: string;
  samplePairs: ItsmMeasurementSample[];
}

export interface AiBenefitModelConfig {
  analysisUnits: AiAnalysisUnitItem[];
  employeeActivityMappings: EmployeeActivityMapping[];
  employeeProjectAssignments: EmployeeProjectAssignment[];
  recoveryRate: number;                // 0 ~ 1 (5%p 단위, 초기값 0%)
  affiliateRebateAmount: number;       // R: 계열사 대가 환원액 (원/월, 초기값 0)
  recoveryIncludedInToBePrice: boolean;// To-Be 대가에 A_C 기포함 여부 (V10 이중반영 방지)
  useCostingAiCostForA: boolean;       // 01.04·03 원가산정 AI 비용 자동집계 연계
  additionalAiCostMonthly: number;     // 추가 AI 비용 시뮬레이션(월)
  additionalAiCostClassification?: AiCostClassification; // 추가 AI 비용 귀속분류
  periodMonths?: number;               // 연간 환산 기간 (기본 12개월)
  recoveryPolicyNote: string;          // 회수 정책·협의 메모
  isAssumption?: boolean;
}

// 20. Scenarios (05.01, 05.05)
export interface Scenario {
  id: string;
  name: string;
  description: string;
  period: string;
  companyId: string; // 'ALL' or specific company
  systemId: string;  // 'ALL' or specific system
  contractMonths: number;
  slaLevel: SLALevelName;
  selectedBaseServiceIds: string[];
  selectedSpecializedServiceIds: string[];
  selectedAdditionalServiceIds: string[];
  excludedServiceIds: string[];
  parameters: PricingParameters;
  aiBenefitModel?: AiBenefitModelConfig;
  createdAt: string;
  updatedAt: string;
  isLocked?: boolean;
}

// 21. ScenarioResults (05.03, 05.04, 05.05, 06.04 Snapshot)
export interface ServiceCostBreakdown {
  serviceId: string;
  serviceName: string;
  category: ServiceCategoryType;
  requiredFTE: number;
  actualMaintainedFTE: number;
  laborCost: number;
  operatingCost: number;
  toolCost: number;
  allocatedCost: number;
  totalCost: number;
  allocatedAsIsPrice: number; // 분석용 As-Is 배부대가 (비교용)
  toBePrice: number;
  relatedDomainNames: string[];
  relatedActivityNames: string[];
}

export interface WaterfallFactor {
  id: string;
  label: string;
  shortLines?: [string, string];
  amount: number; // positive = increase, negative = decrease
  category: 'base' | 'delta' | 'total';
}

export interface CompanySimulationSummary {
  companyId: string;
  companyName: string;
  asIsContractMM: number;
  asIsActualMM: number;
  asIsContractFee: number;
  asIsBilledAmount: number;
  asIsCost: number;
  asIsProfit: number;
  asIsMarginRate: number;

  toBeRequiredFTE: number;
  toBeMaintainedFTE: number;
  baseServiceCost: number;
  slaIncrementalCost: number;
  specializedServiceCost: number;
  otherOperatingCost: number;
  generalToolCost: number;
  costingAiToolCost: number;
  aiToolCost: number;
  aiGrossSavings: number;
  aiAvoidableSavings: number;
  aiSavedMH: number;
  aiSavedFTE: number;
  aiAvoidableSavedMH: number;
  aiAvoidableSavedFTE: number;
  aiNetProductivityValue: number;

  // AI 비용 회수율 기반 지표 (05.02 · 05.03 · 05.04 · 05.05 통합 개편)
  aiRecoveryRate: number;           // 회수율 (0 ~ 1)
  aiEligibleCostMonthly: number;    // A_eligible (계열사 직접비 + 계열사 공통비)
  aiRecoveredAmountAC: number;      // A_C = A_eligible * RecoveryRate
  vntgNetAiBurdenAV: number;        // A_V = A - A_C
  aiDirectCostMonthly: number;      // A_direct
  aiSharedCostMonthly: number;      // A_shared
  aiVntgOwnCostMonthly: number;     // A_vntg
  aiFutureInvestCostMonthly: number;// A_future

  totalServiceOperatingCost: number;
  corporateOverheadCost: number;
  totalCost: number;
  targetProfit: number;
  monthlyRecurringPrice: number;
  annualRecurringPrice: number;
  monthlyAdditionalPrice: number;
  annualAdditionalPrice: number;
  annualTotalRevenue: number;
  expectedProfit: number;
  expectedMarginRate: number;
  priceDeltaMonthly: number;
  priceDeltaPct: number;
  excludedAvoidableSavings: number;
  excludedAllocatedReduction: number;
}

export interface ScenarioResult {
  id: string;
  scenarioId: string;
  calculatedAt: string;
  companySummaries: CompanySimulationSummary[];
  serviceBreakdowns: ServiceCostBreakdown[];
  waterfallFactors: WaterfallFactor[]; // Sum of deltas strictly equals To-Be - As-Is
  totals: CompanySimulationSummary;
  snapshotTaken: boolean;
  snapshotParameters?: PricingParameters;
  snapshotDataHash?: string;
}

// 22. ChangeHistory (06.04)
export interface ChangeHistoryEntry {
  id: string;
  versionId: string;
  changedAt: string;
  targetMenu: string;
  targetEntity: string;
  beforeValue: string;
  afterValue: string;
  reason: string;
  effectivePeriod: string;
  scenarioId?: string;
}

export interface SimulatorDatabase {
  companies: Company[];
  systems: ManagedSystem[];
  employees: Employee[];
  costElements: CostElement[];
  gradeRates: GradeRate[];
  activities: Activity[];
  contracts: Contract[];
  trafficThresholds: TrafficLightThreshold;
  srRecords: SRRecord[];
  workloads: Workload[];
  directAssignments: DirectAssignment[];
  allocationRules: AllocationRule[];
  services: ServiceItem[];
  slaLevels: SLALevel[];
  serviceMappings: ServiceMapping[];
  serviceScopes: ServiceScope[];
  projectMaster: ProjectMasterItem[];
  itsmMeasurements: ItsmMeasurementRecord[];
  scenarios: Scenario[];
  scenarioSnapshots: Record<string, ScenarioResult>;
  changeHistory: ChangeHistoryEntry[];
}
