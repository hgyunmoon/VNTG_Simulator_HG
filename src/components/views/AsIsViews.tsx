import React, { useMemo, useRef, useState } from 'react';
import { Download, Edit3, Plus, Sliders, Trash2, Upload } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import { arrayToCsv, downloadTextFile, parseCsv } from '../../engine/csvUtils';
import { Contract, Employee, SRDifficulty, SRRecord, SRType, TechGrade } from '../../types/domain';
import { formatCurrency, formatFTE, formatMH, formatPercent, getUnitLabel } from '../../utils/formatters';
import { ColumnDef, DataTable } from '../common/DataTable';
import { MasterOnlyNotice } from '../common/MasterOnlyNotice';
import { Modal } from '../common/Modal';

// ==========================================
// 02.01 현행 계약 및 M/M 현황 (Traffic Light Dashboard + 인력 투입 현황 Tab)
// ==========================================
export const AsIsContractView: React.FC = () => {
  const {
    db,
    filters,
    costing,
    upsertContract,
    upsertEmployee,
    deleteEmployee,
    updateThresholds,
    notify,
  } = useSimulator();

  const [tab, setTab] = useState<'dashboard' | 'employees'>('dashboard');
  const [drillCompanyId, setDrillCompanyId] = useState<string | null>(null);
  const [thresholdModal, setThresholdModal] = useState(false);
  const [threshDraft, setThreshDraft] = useState(db.trafficThresholds);

  const [empModal, setEmpModal] = useState(false);
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [isNewEmp, setIsNewEmp] = useState(false);

  const [cntModal, setCntModal] = useState(false);
  const [editingCnt, setEditingCnt] = useState<Contract | null>(null);

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s]));

  const yearContracts = useMemo(() => {
    return db.contracts.filter(
      (c) =>
        c.year === filters.year &&
        (filters.companyId === 'ALL' || c.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || c.systemId === filters.systemId)
    );
  }, [db.contracts, filters.year, filters.companyId, filters.systemId]);

  const companyStats = useMemo(() => {
    const t = db.trafficThresholds;
    const comps =
      filters.companyId === 'ALL'
        ? db.companies.filter((c) => yearContracts.some((cnt) => cnt.companyId === c.id) || db.systems.some((s) => s.companyId === c.id))
        : db.companies.filter((c) => c.id === filters.companyId && (yearContracts.some((cnt) => cnt.companyId === c.id) || db.systems.some((s) => s.companyId === c.id)));

    return comps.map((comp) => {
      const cnts = yearContracts.filter((c) => c.companyId === comp.id);
      const contractMM = cnts.reduce((s, c) => s + c.contractMM, 0);
      const actualMM = cnts.reduce((s, c) => s + c.actualMM, 0);
      const contractFee = cnts.reduce((s, c) => s + c.monthlyContractFee, 0);
      const billedAmount = cnts.reduce((s, c) => s + c.actualBilledAmount, 0);
      const compCost = costing.costPools
        .filter((p) => p.companyId === comp.id)
        .reduce((s, p) => s + p.totalOperatingCost, 0);

      const profit = billedAmount - compCost;
      const marginPct = billedAmount > 0 ? (profit / billedAmount) * 100 : 0;
      const mmDiffPct = contractMM > 0 ? Math.abs((actualMM - contractMM) / contractMM) * 100 : 0;

      let status: '정상' | '주의' | '위험' = '정상';
      if (mmDiffPct >= t.mmDiffDangerPct || marginPct <= t.marginDangerPct) {
        status = '위험';
      } else if (mmDiffPct >= t.mmDiffWarnPct || marginPct <= t.marginWarnPct) {
        status = '주의';
      }

      return {
        companyId: comp.id,
        companyName: comp.name,
        systemCount: cnts.length,
        contractMM,
        actualMM,
        mmVariance: actualMM - contractMM,
        mmDiffPct,
        contractFee,
        billedAmount,
        billingDiff: billedAmount - contractFee,
        cost: compCost,
        profit,
        marginPct,
        status,
      };
    });
  }, [db.companies, db.trafficThresholds, yearContracts, costing.costPools, filters.companyId]);

  const portfolioTotals = useMemo(() => {
    const contractFee = companyStats.reduce((s, c) => s + c.contractFee, 0);
    const billedAmount = companyStats.reduce((s, c) => s + c.billedAmount, 0);
    const contractMM = companyStats.reduce((s, c) => s + c.contractMM, 0);
    const actualMM = companyStats.reduce((s, c) => s + c.actualMM, 0);
    const cost = companyStats.reduce((s, c) => s + c.cost, 0);
    const profit = billedAmount - cost;
    return {
      contractFee,
      billedAmount,
      billingDiff: billedAmount - contractFee,
      contractMM,
      actualMM,
      cost,
      profit,
      marginPct: billedAmount > 0 ? (profit / billedAmount) * 100 : 0,
    };
  }, [companyStats]);

  const filteredEmployees = useMemo(() => {
    const companyHasSystems =
      filters.companyId === 'ALL' || db.systems.some((s) => s.companyId === filters.companyId);
    if (!companyHasSystems) return [];
    return db.employees.filter(
      (e) =>
        (filters.companyId === 'ALL' || e.companyId === filters.companyId || e.assignmentType === '공통') &&
        (filters.systemId === 'ALL' || e.systemId === filters.systemId || e.assignmentType === '공통')
    );
  }, [db.employees, db.systems, filters.companyId, filters.systemId]);

  const empColumns: ColumnDef<Employee>[] = [
    { key: 'id', header: 'Employee ID', sortable: true, sortValue: (r) => r.id, render: (r) => <span className="font-mono text-[11.5px] font-semibold text-[#00338D]">{r.id}</span> },
    { key: 'name', header: '인력명', sortable: true, sortValue: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'dept', header: '소속 조직', render: (r) => r.department },
    { key: 'grade', header: '기술등급', align: 'center', sortable: true, sortValue: (r) => r.grade, render: (r) => r.grade },
    { key: 'type', header: '전담/공통', align: 'center', sortable: true, sortValue: (r) => r.assignmentType, render: (r) => <span className={r.assignmentType === '전담' ? 'text-[#00338D] font-medium' : 'text-[#4E607A] font-medium'}>{r.assignmentType}</span> },
    { key: 'comp', header: '담당 계열사', render: (r) => (r.companyId === 'COMMON' ? '공통(복수)' : compMap.get(r.companyId) || r.companyId) },
    { key: 'sys', header: '담당 시스템', render: (r) => (r.systemId === 'COMMON' ? '공통(복수)' : sysMap.get(r.systemId)?.name || r.systemId) },
    { key: 'cost', header: `월 인력원가 (${getUnitLabel(filters.unit)})`, align: 'right', sortable: true, sortValue: (r) => r.monthlyCost, render: (r) => formatCurrency(r.monthlyCost, filters.unit) },
    { key: 'bill', header: `월 청구단가 (${getUnitLabel(filters.unit)})`, align: 'right', sortable: true, sortValue: (r) => r.monthlyBillingRate, render: (r) => formatCurrency(r.monthlyBillingRate, filters.unit) },
    { key: 'mh', header: '가용MH', align: 'right', render: (r) => r.availableMH },
    { key: 'ratio', header: 'SM 투입률', align: 'right', sortable: true, sortValue: (r) => r.smRatio, render: (r) => formatPercent(r.smRatio) },
    {
      key: 'actions',
      header: '관리',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => {
              setEditingEmp({ ...r });
              setIsNewEmp(false);
              setEmpModal(true);
            }}
            aria-label={`${r.name} 수정`}
            className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteEmployee(r.id)}
            aria-label={`${r.name} 삭제`}
            className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const handleSaveEmp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp || !editingEmp.id.trim() || !editingEmp.name.trim()) {
      notify('Employee ID와 인력명을 입력해 주세요.', 'error');
      return;
    }
    if (editingEmp.smRatio < 0 || editingEmp.smRatio > 1) {
      notify('SM 투입률은 0% ~ 100% 를 초과할 수 없습니다.', 'error');
      return;
    }
    upsertEmployee(editingEmp, isNewEmp);
    setEmpModal(false);
  };

  return (
    <div className="space-y-3">
      {/* Header & Tabs */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">02.01 현행 계약 및 M/M 현황 (As-Is Contracts &amp; Manpower)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            {filters.year}년 계열사별 현행 M/M 계약, 실제 투입 M/M 및 수익성 신호등 현황을 분석합니다. (행 클릭 시 시스템별 Drill-down)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-[#B8C4D4] rounded-[2px] overflow-hidden text-[12px]">
            <button
              type="button"
              onClick={() => setTab('dashboard')}
              className={`px-3 py-1.5 whitespace-nowrap ${
                tab === 'dashboard' ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D]'
              }`}
            >
              현행 계약·신호등 현황
            </button>
            <button
              type="button"
              onClick={() => setTab('employees')}
              className={`px-3 py-1.5 whitespace-nowrap ${
                tab === 'employees' ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D]'
              }`}
            >
              인력 투입 현황 ({filteredEmployees.length}명)
            </button>
          </div>
          {tab === 'dashboard' ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setThreshDraft(db.trafficThresholds);
                  setThresholdModal(true);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>신호등 기준 설정</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const csv = arrayToCsv(companyStats, [
                    { key: 'companyId', header: 'Company ID' },
                    { key: 'companyName', header: '계열사' },
                    { key: 'contractMM', header: '계약 M/M' },
                    { key: 'actualMM', header: '실제 투입 M/M' },
                    { key: 'contractFee', header: '월 계약대가(원)' },
                    { key: 'billedAmount', header: '실제 청구금액(원)' },
                    { key: 'cost', header: '운영원가(원)' },
                    { key: 'profit', header: '영업이익(원)' },
                    { key: 'status', header: '신호등 상태' },
                  ]);
                  downloadTextFile(`02_01_현행계약현황_${filters.year}.csv`, csv);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
              >
                <Download className="w-3.5 h-3.5" />
                <span>CSV Export</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                setEditingEmp({
                  id: `EMP-${String(db.employees.length + 1).padStart(2, '0')}`,
                  name: '',
                  department: 'SM운영팀',
                  grade: '중급',
                  monthlyCost: 7200000,
                  monthlyBillingRate: 9600000,
                  availableMH: 160,
                  smRatio: 1.0,
                  assignmentType: '전담',
                  companyId: filters.companyId !== 'ALL' ? filters.companyId : db.companies[0]?.id || 'SEAH-HOLD',
                  systemId: db.systems[0]?.id || 'SYS-HOLD-ERP',
                });
                setIsNewEmp(true);
                setEmpModal(true);
              }}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] text-white rounded-[2px]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>투입 인력 등록</span>
            </button>
          )}
        </div>
      </div>

      {tab === 'dashboard' ? (
        companyStats.length === 0 && filters.companyId !== 'ALL' ? (
          <MasterOnlyNotice contextLabel="현행 계약 및 M/M 실적" />
        ) : (
        <>
          {/* Summary Strip (Structured Enterprise Table Row Strip) */}
          <div className="bg-white border border-[#D6DEE8] rounded-[3px] grid grid-cols-2 lg:grid-cols-6 divide-y lg:divide-y-0 lg:divide-x divide-[#DCE4EE]">
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#4E607A]">월 SM 계약금액 ({getUnitLabel(filters.unit)})</div>
              <div className="text-[15px] font-semibold text-[#0F1E36] tabular-nums mt-0.5">
                {formatCurrency(portfolioTotals.contractFee, filters.unit, true)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#4E607A]">월 실제 청구금액</div>
              <div className="text-[15px] font-semibold text-[#0F1E36] tabular-nums mt-0.5">
                {formatCurrency(portfolioTotals.billedAmount, filters.unit, true)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#4E607A]">계약 대비 청구 차이</div>
              <div className={`text-[15px] font-semibold tabular-nums mt-0.5 ${portfolioTotals.billingDiff >= 0 ? 'text-[#0E7C47]' : 'text-[#B81D24]'}`}>
                {portfolioTotals.billingDiff >= 0 ? '+' : ''}{formatCurrency(portfolioTotals.billingDiff, filters.unit, true)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#4E607A]">계약 M/M vs 실제 M/M</div>
              <div className="text-[15px] font-semibold text-[#0F1E36] tabular-nums mt-0.5">
                {portfolioTotals.contractMM.toFixed(1)} / {portfolioTotals.actualMM.toFixed(1)} M/M
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#4E607A]">실제 운영원가 합계</div>
              <div className="text-[15px] font-semibold text-[#0F1E36] tabular-nums mt-0.5">
                {formatCurrency(portfolioTotals.cost, filters.unit, true)}
              </div>
            </div>
            <div className="px-3.5 py-2.5">
              <div className="text-[11px] text-[#4E607A]">현행 이익 및 이익률</div>
              <div className={`text-[15px] font-semibold tabular-nums mt-0.5 ${portfolioTotals.marginPct >= db.trafficThresholds.marginWarnPct ? 'text-[#0E7C47]' : 'text-[#C86A00]'}`}>
                {formatCurrency(portfolioTotals.profit, filters.unit)} ({portfolioTotals.marginPct.toFixed(1)}%)
              </div>
            </div>
          </div>

          {/* Traffic Light Company Matrix */}
          <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between text-[12px]">
              <span className="font-semibold text-[#0F1E36]">계열사별 계약·투입 M/M 및 수익성 신호등 현황 (행 클릭 시 시스템별 상세 Drill-down)</span>
              <span className="text-[11px] text-[#4E607A]">
                기준: M/M 차이 주의 ±{db.trafficThresholds.mmDiffWarnPct}% / 위험 ±{db.trafficThresholds.mmDiffDangerPct}% · 이익률 주의 &le;{db.trafficThresholds.marginWarnPct}% / 위험 &le;{db.trafficThresholds.marginDangerPct}%
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
                  <tr>
                    <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">계열사</th>
                    <th className="px-3 py-2 text-center border-r border-[#DCE4EE]">신호등</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">시스템 수</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">계약 M/M</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">실투입 M/M</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">M/M 차이(율)</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 계약대가</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">실제 청구금액</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">실제 원가</th>
                    <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">현행 이익</th>
                    <th className="px-3 py-2 text-right">이익률</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EBF3]">
                  {companyStats.map((row) => {
                    const statusTextColor =
                      row.status === '위험'
                        ? 'text-[#B81D24] font-bold'
                        : row.status === '주의'
                          ? 'text-[#C86A00] font-bold'
                          : 'text-[#0E7C47] font-semibold';
                    return (
                      <tr
                        key={row.companyId}
                        onClick={() => setDrillCompanyId(row.companyId)}
                        className={`cursor-pointer transition-colors ${
                          drillCompanyId === row.companyId ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'
                        }`}
                      >
                        <td className="px-3 py-2 font-semibold text-[#00338D] border-r border-[#ECF1F7]">
                          {row.companyName}
                        </td>
                        <td className={`px-3 py-2 text-center border-r border-[#ECF1F7] ${statusTextColor}`}>
                          {row.status === '위험' ? '● 위험' : row.status === '주의' ? '▲ 주의' : '■ 정상'}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{row.systemCount}</td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{row.contractMM.toFixed(2)}</td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{row.actualMM.toFixed(2)}</td>
                        <td className={`px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7] ${row.mmVariance > 0 ? 'text-[#B81D24]' : 'text-[#0E7C47]'}`}>
                          {row.mmVariance > 0 ? '+' : ''}{row.mmVariance.toFixed(2)} ({row.mmDiffPct.toFixed(1)}%)
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(row.contractFee, filters.unit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(row.billedAmount, filters.unit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(row.cost, filters.unit)}</td>
                        <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(row.profit, filters.unit)}</td>
                        <td className={`px-3 py-2 text-right tabular-nums font-semibold ${row.marginPct < db.trafficThresholds.marginDangerPct ? 'text-[#B81D24]' : 'text-[#0F1E36]'}`}>
                          {row.marginPct.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* System-level Drilldown or Full Contract List */}
          <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between">
              <span className="text-[12.5px] font-semibold text-[#0F1E36]">
                {drillCompanyId
                  ? `Drill-down: ${compMap.get(drillCompanyId)} 시스템별 계약 및 투입 M/M 상세`
                  : `전체 시스템별 현행 계약 상세 (${filters.year}년)`}
              </span>
              {drillCompanyId && (
                <button
                  type="button"
                  onClick={() => setDrillCompanyId(null)}
                  className="text-[11.5px] text-[#00338D] hover:underline"
                >
                  전체 계열사 보기
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
                  <tr>
                    <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">Contract ID</th>
                    <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">계열사</th>
                    <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">운영 시스템</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">계약 M/M</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">실투입 M/M</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">월 계약대가</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">실제 청구금액</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">기타 계약비용</th>
                    <th className="px-2.5 py-2 text-center">수정</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EBF3]">
                  {yearContracts
                    .filter((c) => !drillCompanyId || c.companyId === drillCompanyId)
                    .map((cnt) => (
                      <tr key={cnt.id} className="hover:bg-[#F3F7FC]">
                        <td className="px-2.5 py-1.5 font-mono text-[11px] border-r border-[#ECF1F7]">{cnt.id}</td>
                        <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{compMap.get(cnt.companyId)}</td>
                        <td className="px-2.5 py-1.5 font-medium border-r border-[#ECF1F7]">{sysMap.get(cnt.systemId)?.name}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{cnt.contractMM.toFixed(2)}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{cnt.actualMM.toFixed(2)}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(cnt.monthlyContractFee, filters.unit)}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(cnt.actualBilledAmount, filters.unit)}</td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(cnt.otherContractCost, filters.unit)}</td>
                        <td className="px-2.5 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCnt({ ...cnt });
                              setCntModal(true);
                            }}
                            aria-label={`${cnt.id} 계약 수정`}
                            className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
        )
      ) : filteredEmployees.length === 0 && filters.companyId !== 'ALL' ? (
        <MasterOnlyNotice contextLabel="인력 투입 현황" />
      ) : (
        <DataTable
          rows={filteredEmployees}
          columns={empColumns}
          rowKey={(r) => r.id}
          searchPlaceholder="사번, 인력명, 조직, 등급 검색..."
          searchFilter={(r, q) =>
            r.id.toLowerCase().includes(q) ||
            r.name.toLowerCase().includes(q) ||
            r.department.toLowerCase().includes(q) ||
            r.grade.toLowerCase().includes(q)
          }
          footerRow={
            <tr>
              <td colSpan={7} className="px-3 py-2 text-right">합계 ({filteredEmployees.length}명)</td>
              <td className="px-2.5 py-2 text-right tabular-nums">
                {formatCurrency(filteredEmployees.reduce((s, e) => s + e.monthlyCost * e.smRatio, 0), filters.unit)}
              </td>
              <td className="px-2.5 py-2 text-right tabular-nums">
                {formatCurrency(filteredEmployees.reduce((s, e) => s + e.monthlyBillingRate * e.smRatio, 0), filters.unit)}
              </td>
              <td className="px-2.5 py-2 text-right tabular-nums">
                {filteredEmployees.reduce((s, e) => s + e.availableMH, 0).toLocaleString()}
              </td>
              <td className="px-2.5 py-2 text-right tabular-nums">
                {formatFTE(filteredEmployees.reduce((s, e) => s + e.smRatio, 0))} FTE
              </td>
              <td />
            </tr>
          }
        />
      )}

      {/* Traffic Light Threshold Modal */}
      <Modal
        open={thresholdModal}
        title="신호등 판정 기준 설정 (Traffic Light Thresholds)"
        onClose={() => setThresholdModal(false)}
        widthClass="max-w-md"
        footer={
          <>
            <button type="button" onClick={() => setThresholdModal(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button
              type="button"
              onClick={() => {
                updateThresholds(threshDraft);
                setThresholdModal(false);
              }}
              className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]"
            >
              적용
            </button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3 text-[12px]">
          <label className="block">
            <span className="text-[#24344D]">M/M 차이 주의 임계치 (%)</span>
            <input type="number" min={0} value={threshDraft.mmDiffWarnPct} onChange={(e) => setThreshDraft({ ...threshDraft, mmDiffWarnPct: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
          </label>
          <label className="block">
            <span className="text-[#24344D]">M/M 차이 위험 임계치 (%)</span>
            <input type="number" min={0} value={threshDraft.mmDiffDangerPct} onChange={(e) => setThreshDraft({ ...threshDraft, mmDiffDangerPct: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
          </label>
          <label className="block">
            <span className="text-[#24344D]">수익성(이익률) 주의 하한 (%)</span>
            <input type="number" min={0} value={threshDraft.marginWarnPct} onChange={(e) => setThreshDraft({ ...threshDraft, marginWarnPct: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
          </label>
          <label className="block">
            <span className="text-[#24344D]">수익성(이익률) 위험 하한 (%)</span>
            <input type="number" min={0} value={threshDraft.marginDangerPct} onChange={(e) => setThreshDraft({ ...threshDraft, marginDangerPct: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
          </label>
        </div>
      </Modal>

      {/* Contract Edit Modal */}
      <Modal
        open={cntModal}
        title={`계약 정보 수정 — ${editingCnt?.id}`}
        onClose={() => setCntModal(false)}
        footer={
          <>
            <button type="button" onClick={() => setCntModal(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button
              type="button"
              onClick={() => {
                if (editingCnt) {
                  upsertContract(editingCnt, false);
                  setCntModal(false);
                }
              }}
              className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]"
            >
              저장
            </button>
          </>
        }
      >
        {editingCnt && (
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">계약 M/M</span>
              <input type="number" step="0.1" min={0} value={editingCnt.contractMM} onChange={(e) => setEditingCnt({ ...editingCnt, contractMM: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">실제 투입 M/M</span>
              <input type="number" step="0.1" min={0} value={editingCnt.actualMM} onChange={(e) => setEditingCnt({ ...editingCnt, actualMM: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">월 계약대가 (원)</span>
              <input type="number" step={100000} min={0} value={editingCnt.monthlyContractFee} onChange={(e) => setEditingCnt({ ...editingCnt, monthlyContractFee: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">실제 청구금액 (원)</span>
              <input type="number" step={100000} min={0} value={editingCnt.actualBilledAmount} onChange={(e) => setEditingCnt({ ...editingCnt, actualBilledAmount: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
          </div>
        )}
      </Modal>

      {/* Employee Modal */}
      <Modal
        open={empModal}
        title={isNewEmp ? '신규 투입 인력 등록' : `인력 수정 — ${editingEmp?.id}`}
        onClose={() => setEmpModal(false)}
        footer={
          <>
            <button type="button" onClick={() => setEmpModal(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button type="submit" form="emp-form" className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]">저장</button>
          </>
        }
      >
        {editingEmp && (
          <form id="emp-form" onSubmit={handleSaveEmp} className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">Employee ID *</span>
              <input type="text" value={editingEmp.id} disabled={!isNewEmp} onChange={(e) => setEditingEmp({ ...editingEmp, id: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] disabled:bg-[#EEF2F7]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">인력명 *</span>
              <input type="text" value={editingEmp.name} onChange={(e) => setEditingEmp({ ...editingEmp, name: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">소속 조직</span>
              <input type="text" value={editingEmp.department} onChange={(e) => setEditingEmp({ ...editingEmp, department: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기술등급</span>
              <select value={editingEmp.grade} onChange={(e) => setEditingEmp({ ...editingEmp, grade: e.target.value as TechGrade })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="특급">특급</option>
                <option value="고급">고급</option>
                <option value="중급">중급</option>
                <option value="초급">초급</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">월 인력원가 (원)</span>
              <input type="number" step={100000} min={0} value={editingEmp.monthlyCost} onChange={(e) => setEditingEmp({ ...editingEmp, monthlyCost: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">월 고객 청구단가 (원)</span>
              <input type="number" step={100000} min={0} value={editingEmp.monthlyBillingRate} onChange={(e) => setEditingEmp({ ...editingEmp, monthlyBillingRate: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">SM 투입률 (%)</span>
              <input type="number" min={0} max={100} value={Math.round(editingEmp.smRatio * 100)} onChange={(e) => setEditingEmp({ ...editingEmp, smRatio: Number(e.target.value) / 100 })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">전담·공통 구분</span>
              <select value={editingEmp.assignmentType} onChange={(e) => setEditingEmp({ ...editingEmp, assignmentType: e.target.value as '전담' | '공통' })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="전담">전담</option>
                <option value="공통">공통</option>
              </select>
            </label>
            {editingEmp.assignmentType === '전담' && (
              <>
                <label className="block">
                  <span className="text-[#24344D] font-medium">담당 계열사</span>
                  <select value={editingEmp.companyId} onChange={(e) => setEditingEmp({ ...editingEmp, companyId: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                    {db.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="text-[#24344D] font-medium">담당 시스템</span>
                  <select value={editingEmp.systemId} onChange={(e) => setEditingEmp({ ...editingEmp, systemId: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                    {db.systems.filter((s) => s.companyId === editingEmp.companyId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              </>
            )}
          </form>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 02.02 ITSM 등록 SR 실적 현황 (2024~2026 3개년)
// ==========================================
export const ItsmsSRView: React.FC = () => {
  const { db, filters, importSRRecords, notify } = useSimulator();
  const [srYearFilter, setSrYearFilter] = useState<'ALL' | number>('ALL');
  const [srDomainFilter, setSrDomainFilter] = useState<string>('ALL');
  const [srTypeFilter, setSrTypeFilter] = useState<string>('ALL');
  const [selectedPivotSys, setSelectedPivotSys] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s]));
  const empMap = new Map(db.employees.map((e) => [e.id, e.name]));
  const actMap = new Map(db.activities.map((a) => [a.id, a]));

  const baseFiltered = useMemo(() => {
    return db.srRecords.filter(
      (r) =>
        (filters.companyId === 'ALL' || r.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || r.systemId === filters.systemId) &&
        (srYearFilter === 'ALL' || r.year === srYearFilter) &&
        (srDomainFilter === 'ALL' || r.domainId === srDomainFilter) &&
        (srTypeFilter === 'ALL' || r.srType === srTypeFilter)
    );
  }, [db.srRecords, filters.companyId, filters.systemId, srYearFilter, srDomainFilter, srTypeFilter]);

  // 3-Year Pivot by System & SR Type
  const pivotRows = useMemo(() => {
    const sysList = db.systems.filter(
      (s) =>
        (filters.companyId === 'ALL' || s.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || s.id === filters.systemId)
    );
    return sysList.map((sys) => {
      const sysSRs = db.srRecords.filter(
        (r) =>
          r.systemId === sys.id &&
          (srDomainFilter === 'ALL' || r.domainId === srDomainFilter) &&
          (srTypeFilter === 'ALL' || r.srType === srTypeFilter)
      );
      const y2024 = sysSRs.filter((r) => r.year === 2024).length;
      const y2025 = sysSRs.filter((r) => r.year === 2025).length;
      const y2026 = sysSRs.filter((r) => r.year === 2026).length;
      const totalMH = sysSRs.reduce((s, r) => s + r.actualMH, 0);
      const slaOk = sysSRs.filter((r) => r.slaMet).length;
      return {
        systemId: sys.id,
        systemName: sys.name,
        companyName: compMap.get(sys.companyId) || sys.companyId,
        y2024,
        y2025,
        y2026,
        totalCount: sysSRs.length,
        totalMH,
        avgMH: sysSRs.length > 0 ? totalMH / sysSRs.length : 0,
        slaRate: sysSRs.length > 0 ? slaOk / sysSRs.length : 1,
      };
    });
  }, [db.systems, db.srRecords, filters.companyId, filters.systemId, srDomainFilter, srTypeFilter, compMap]);

  const detailRows = useMemo(() => {
    const list = selectedPivotSys
      ? baseFiltered.filter((r) => r.systemId === selectedPivotSys)
      : baseFiltered;
    return list.slice(0, 250); // Render top 250 rows smoothly while KPIs aggregate full dataset
  }, [baseFiltered, selectedPivotSys]);

  // Analytics Summary
  const summaryStats = useMemo(() => {
    const total = baseFiltered.length;
    const totalMH = baseFiltered.reduce((s, r) => s + r.actualMH, 0);
    const slaMetCount = baseFiltered.filter((r) => r.slaMet).length;
    const byDifficulty = (['상', '중', '하'] as SRDifficulty[]).map((diff) => {
      const items = baseFiltered.filter((r) => r.difficulty === diff);
      const mh = items.reduce((s, r) => s + r.actualMH, 0);
      return {
        diff,
        count: items.length,
        avgMH: items.length > 0 ? mh / items.length : 0,
      };
    });
    return {
      total,
      totalMH,
      avgMH: total > 0 ? totalMH / total : 0,
      slaRate: total > 0 ? slaMetCount / total : 1,
      byDifficulty,
    };
  }, [baseFiltered]);

  const handleCsvExport = () => {
    const csv = arrayToCsv(
      baseFiltered.map((r) => ({
        ...r,
        companyName: compMap.get(r.companyId) || r.companyId,
        systemName: sysMap.get(r.systemId)?.name || r.systemId,
        activityName: actMap.get(r.activityId)?.name || r.activityId,
        assigneeName: empMap.get(r.assigneeId) || r.assigneeId,
        slaText: r.slaMet ? '준수' : '미준수',
      })),
      [
        { key: 'id', header: 'SR ID' },
        { key: 'registeredDate', header: '등록일' },
        { key: 'completedDate', header: '완료일' },
        { key: 'year', header: '기준연도' },
        { key: 'month', header: '기준월' },
        { key: 'companyName', header: '계열사' },
        { key: 'systemName', header: '운영 시스템' },
        { key: 'activityName', header: 'Activity' },
        { key: 'srType', header: 'SR 유형' },
        { key: 'title', header: 'SR 제목' },
        { key: 'difficulty', header: '난이도' },
        { key: 'assigneeName', header: '담당 인력' },
        { key: 'actualMH', header: '실제 처리공수(MH)' },
        { key: 'slaText', header: 'SLA 준수' },
      ]
    );
    downloadTextFile('02_02_ITSM_SR_실적.csv', csv);
    notify(`ITSM SR 실적 ${baseFiltered.length}건을 CSV로 내보냈습니다.`, 'success');
  };

  const handleCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { rows } = parseCsv(String(reader.result || ''));
      const imported: SRRecord[] = [];
      rows.forEach((r, idx) => {
        const id = r['SR ID'] || r['id'] || `SR-IMP-${Date.now()}-${idx}`;
        const sysId = db.systems.find((s) => s.id === r['System ID'] || s.name === r['운영 시스템'])?.id || db.systems[0].id;
        const compId = sysMap.get(sysId)?.companyId || db.companies[0].id;
        const year = Number(r['기준연도'] || r['year']) || 2026;
        const month = Number(r['기준월'] || r['month']) || 12;
        imported.push({
          id,
          registeredDate: r['등록일'] || `${year}-${String(month).padStart(2, '0')}-01`,
          completedDate: r['완료일'] || `${year}-${String(month).padStart(2, '0')}-02`,
          year,
          month,
          companyId: compId,
          systemId: sysId,
          domainId: 'DOM-04',
          activityId: 'ACT-11',
          srType: (r['SR 유형'] as SRType) || '단순문의',
          title: r['SR 제목'] || 'CSV Import SR',
          difficulty: (r['난이도'] as SRDifficulty) || '중',
          priority: '보통',
          assigneeId: db.employees[0].id,
          status: '완료',
          actualMH: Math.max(0.2, Number(r['실제 처리공수(MH)'] || r['actualMH']) || 1.0),
          slaMet: (r['SLA 준수'] || '준수') !== '미준수',
        });
      });
      if (imported.length > 0) {
        importSRRecords(imported, false);
      } else {
        notify('CSV에서 유효한 SR 레코드를 찾지 못했습니다.', 'warning');
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const detailColumns: ColumnDef<SRRecord>[] = [
    { key: 'id', header: 'SR ID', sortable: true, sortValue: (r) => r.id, render: (r) => <span className="font-mono text-[11px]">{r.id}</span> },
    { key: 'date', header: '등록일', sortable: true, sortValue: (r) => r.registeredDate, render: (r) => <span className="tabular-nums text-[11.5px]">{r.registeredDate}</span> },
    { key: 'comp', header: '계열사', render: (r) => compMap.get(r.companyId) || r.companyId },
    { key: 'sys', header: '운영 시스템', render: (r) => sysMap.get(r.systemId)?.name || r.systemId },
    { key: 'type', header: 'SR 유형', sortable: true, sortValue: (r) => r.srType, render: (r) => r.srType },
    { key: 'title', header: 'SR 제목', render: (r) => r.title },
    { key: 'diff', header: '난이도', align: 'center', render: (r) => r.difficulty },
    { key: 'emp', header: '담당 인력', render: (r) => empMap.get(r.assigneeId) || r.assigneeId },
    { key: 'mh', header: '처리공수(MH)', align: 'right', sortable: true, sortValue: (r) => r.actualMH, render: (r) => formatMH(r.actualMH) },
    { key: 'sla', header: 'SLA', align: 'center', render: (r) => <span className={r.slaMet ? 'text-[#0E7C47] font-medium' : 'text-[#B81D24] font-semibold'}>{r.slaMet ? '준수' : '지연'}</span> },
  ];

  return (
    <div className="space-y-3">
      {/* Toolbar & Filters */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[15px] font-semibold text-[#0F1E36]">02.02 ITSM 등록 SR 실적 현황 (2024–2026 SR Analytics)</h1>
            <p className="text-[11.5px] text-[#4E607A]">
              총 {db.srRecords.length.toLocaleString()}건의 3개년 ITSM SR 실적을 분석합니다. (정기점검·상시모니터링·비상대기는 03.03 메뉴에서 별도 산정)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input ref={fileRef} type="file" accept=".csv" onChange={handleCsvImport} className="hidden" />
            <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]">
              <Upload className="w-3.5 h-3.5" />
              <span>ITSM CSV Import</span>
            </button>
            <button type="button" onClick={handleCsvExport} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]">
              <Download className="w-3.5 h-3.5" />
              <span>CSV Export</span>
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#ECF1F7] text-[11.5px]">
          <label className="flex items-center gap-1">
            <span className="text-[#4E607A]">연도:</span>
            <select value={srYearFilter} onChange={(e) => setSrYearFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))} className="border border-[#B8C4D4] rounded-[2px] px-2 py-1 bg-white">
              <option value="ALL">전체 (2024~2026)</option>
              <option value={2024}>2024년</option>
              <option value={2025}>2025년</option>
              <option value={2026}>2026년</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            <span className="text-[#4E607A]">업무영역:</span>
            <select value={srDomainFilter} onChange={(e) => setSrDomainFilter(e.target.value)} className="border border-[#B8C4D4] rounded-[2px] px-2 py-1 bg-white">
              <option value="ALL">전체 업무영역</option>
              <option value="DOM-01">L1. 정기운영</option>
              <option value="DOM-02">L1. 장애관리</option>
              <option value="DOM-03">L1. 유지보수</option>
              <option value="DOM-04">L1. 운영지원</option>
            </select>
          </label>
          <label className="flex items-center gap-1">
            <span className="text-[#4E607A]">SR 유형:</span>
            <select value={srTypeFilter} onChange={(e) => setSrTypeFilter(e.target.value)} className="border border-[#B8C4D4] rounded-[2px] px-2 py-1 bg-white">
              <option value="ALL">전체 유형</option>
              {(['단순문의', '데이터추출', '결함수정', '기능개선', '장애조치', '인터페이스'] as SRType[]).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </label>
          <div className="ml-auto flex items-center gap-4 tabular-nums text-[#24344D]">
            <span>조회 건수: <strong>{summaryStats.total.toLocaleString()}건</strong></span>
            <span>총 공수: <strong>{formatMH(summaryStats.totalMH)} MH</strong></span>
            <span>건당 평균: <strong>{summaryStats.avgMH.toFixed(2)} MH</strong></span>
            <span>SLA 준수율: <strong className="text-[#0E7C47]">{formatPercent(summaryStats.slaRate)}</strong></span>
            <span className="text-[#4E607A]">
              난이도별 평균(상/중/하): {summaryStats.byDifficulty.map((d) => `${d.diff}:${d.avgMH.toFixed(1)}h`).join(' · ')}
            </span>
          </div>
        </div>
      </div>

      {pivotRows.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="ITSM SR 실적" />
      )}

      {/* 3-Year Pivot Comparison Table */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between text-[12px]">
          <span className="font-semibold text-[#0F1E36]">시스템별 3개년(2024–2026) SR 발생 및 처리공수 비교 (행 클릭 시 하단 상세 필터)</span>
          {selectedPivotSys && (
            <button type="button" onClick={() => setSelectedPivotSys(null)} className="text-[#00338D] hover:underline">
              시스템 선택 해제
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">계열사</th>
                <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">운영 시스템</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">2024년(건)</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">2025년(건)</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">2026년(건)</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">3개년 합계(건)</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">총 처리공수(MH)</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">건당 평균(MH)</th>
                <th className="px-2.5 py-1.5 text-right">SLA 준수율</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {pivotRows.map((p) => (
                <tr
                  key={p.systemId}
                  onClick={() => setSelectedPivotSys(selectedPivotSys === p.systemId ? null : p.systemId)}
                  className={`cursor-pointer ${selectedPivotSys === p.systemId ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'}`}
                >
                  <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{p.companyName}</td>
                  <td className="px-2.5 py-1.5 font-medium text-[#00338D] border-r border-[#ECF1F7]">{p.systemName}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{p.y2024.toLocaleString()}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{p.y2025.toLocaleString()}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{p.y2026.toLocaleString()}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold border-r border-[#ECF1F7]">{p.totalCount.toLocaleString()}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatMH(p.totalMH)}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{p.avgMH.toFixed(2)}</td>
                  <td className="px-2.5 py-1.5 text-right tabular-nums">{formatPercent(p.slaRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Detailed SR List */}
      <DataTable
        rows={detailRows}
        columns={detailColumns}
        rowKey={(r) => r.id}
        searchPlaceholder="SR ID, 제목, 담당 인력 검색 (최대 250건 표시, 전체는 CSV Export)..."
        searchFilter={(r, q) =>
          r.id.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q) ||
          (empMap.get(r.assigneeId) || '').toLowerCase().includes(q)
        }
        maxHeightClass="max-h-[340px]"
        compact
      />
    </div>
  );
};
