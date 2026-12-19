import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Download, Edit3, Plus, RefreshCw } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import { arrayToCsv, downloadTextFile } from '../../engine/csvUtils';
import { AllocationDriverType, AllocationRule, DirectAssignment } from '../../types/domain';
import { formatCurrency, formatFTE, formatMH, formatPercent, getUnitLabel } from '../../utils/formatters';
import { MasterOnlyNotice } from '../common/MasterOnlyNotice';
import { Modal } from '../common/Modal';

// ==========================================
// 03.01 직접원가 귀속관리
// ==========================================
export const DirectCostView: React.FC = () => {
  const { db, filters, costing, upsertDirectAssignment, notify } = useSimulator();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DirectAssignment | null>(null);
  const [isNew, setIsNew] = useState(false);

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s.name]));
  const ceMap = new Map(db.costElements.map((c) => [c.id, c.name]));

  const assignedEmpIds = new Set(
    costing.directAssignmentsComputed.filter((d) => d.sourceType === 'EMPLOYEE').map((d) => d.sourceId)
  );
  const unassignedDedicatedEmps = db.employees.filter(
    (e) => e.assignmentType === '전담' && !assignedEmpIds.has(e.id)
  );

  const filteredAssignments = useMemo(() => {
    return costing.directAssignmentsComputed.filter(
      (d) =>
        (filters.companyId === 'ALL' || d.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || d.systemId === filters.systemId)
    );
  }, [costing.directAssignmentsComputed, filters.companyId, filters.systemId]);

  const byCompanySummary = useMemo(() => {
    const map = new Map<string, { companyName: string; labor: number; nonLabor: number; total: number }>();
    filteredAssignments.forEach((d) => {
      const prev = map.get(d.companyId) || {
        companyName: compMap.get(d.companyId) || d.companyId,
        labor: 0,
        nonLabor: 0,
        total: 0,
      };
      if (d.sourceType === 'EMPLOYEE') prev.labor += d.assignedCost;
      else prev.nonLabor += d.assignedCost;
      prev.total += d.assignedCost;
      map.set(d.companyId, prev);
    });
    return Array.from(map.entries()).map(([id, v]) => ({ id, ...v }));
  }, [filteredAssignments, compMap]);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">03.01 직접원가 귀속관리 (Direct Cost Assignment)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            전담인력 인건비(SM 투입원가 = 월 원가 × SM 투입률) 및 계열사 직접 발생 비용을 대상 시스템에 100% 직접 귀속합니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const csv = arrayToCsv(
                filteredAssignments.map((d) => ({
                  ...d,
                  companyName: compMap.get(d.companyId) || d.companyId,
                  systemName: sysMap.get(d.systemId) || d.systemId,
                })),
                [
                  { key: 'id', header: '귀속 ID' },
                  { key: 'sourceName', header: '원천 인력/비용' },
                  { key: 'companyName', header: '귀속 계열사' },
                  { key: 'systemName', header: '귀속 시스템' },
                  { key: 'monthlySourceCost', header: '월 원천 원가' },
                  { key: 'smRatio', header: 'SM 투입률' },
                  { key: 'directRate', header: '직접 귀속률' },
                  { key: 'assignedCost', header: '귀속 원가(원)' },
                ]
              );
              downloadTextFile('03_01_직접원가귀속.csv', csv);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const compId = filters.companyId !== 'ALL' ? filters.companyId : db.companies[0]?.id || 'SEAH-HOLD';
              const sysId = db.systems.find((s) => s.companyId === compId)?.id || db.systems[0]?.id || 'SYS-HOLD-ERP';
              setEditing({
                id: `DA-COST-${Date.now().toString().slice(-4)}`,
                period: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
                costElementId: 'CE-03',
                sourceId: `COST-${Date.now().toString().slice(-4)}`,
                sourceType: 'COST',
                sourceName: '',
                monthlySourceCost: 1000000,
                smRatio: 1.0,
                companyId: compId,
                systemId: sysId,
                directRate: 1.0,
                assignedCost: 1000000,
                validFrom: '2026-01-01',
                validTo: '2026-12-31',
              });
              setIsNew(true);
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] text-white rounded-[2px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>직접 비용 귀속 추가</span>
          </button>
        </div>
      </div>

      {unassignedDedicatedEmps.length > 0 && (
        <div className="bg-[#FFF5F5] border border-[#ECC5C7] rounded-[3px] px-3.5 py-2 flex items-center justify-between text-[12px] text-[#B81D24]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              미귀속 전담인력 식별: {unassignedDedicatedEmps.map((e) => `${e.name}(${e.id})`).join(', ')} — 직접 귀속 대상을 지정하세요.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              const emp = unassignedDedicatedEmps[0];
              upsertDirectAssignment(
                {
                  id: `DA-${emp.id}`,
                  period: `${filters.year}-${String(filters.month).padStart(2, '0')}`,
                  costElementId: 'CE-01',
                  sourceId: emp.id,
                  sourceType: 'EMPLOYEE',
                  sourceName: `${emp.name} (${emp.grade})`,
                  monthlySourceCost: emp.monthlyCost,
                  smRatio: emp.smRatio,
                  companyId: emp.companyId === 'COMMON' ? db.companies[0].id : emp.companyId,
                  systemId: emp.systemId === 'COMMON' ? db.systems[0].id : emp.systemId,
                  directRate: 1.0,
                  assignedCost: Math.round(emp.monthlyCost * emp.smRatio),
                  validFrom: '2026-01-01',
                  validTo: '2026-12-31',
                },
                true
              );
            }}
            className="px-2.5 py-1 bg-[#B81D24] text-white text-[11px] rounded-[2px] whitespace-nowrap"
          >
            자동 귀속 연결
          </button>
        </div>
      )}

      {filteredAssignments.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="직접원가 귀속 내역" />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Source Cost List */}
        <div className="lg:col-span-8 bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
          <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between text-[12px]">
            <span className="font-semibold text-[#0F1E36]">원천 직접원가 및 전담인력 귀속 내역 ({getUnitLabel(filters.unit)})</span>
            <span className="text-[#4E607A] tabular-nums">{filteredAssignments.length}건</span>
          </div>
          <div className="overflow-x-auto max-h-[500px]">
            <table className="w-full border-collapse text-[12px]">
              <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">원가 항목</th>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">원천 인력/비용명</th>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">귀속 계열사</th>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">귀속 시스템</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">월 원천 원가</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">SM 투입률</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">직접 귀속률</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">귀속 원가</th>
                  <th className="px-2.5 py-1.5 text-center">수정</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {filteredAssignments.map((d) => (
                  <tr key={d.id} className="hover:bg-[#F3F7FC]">
                    <td className="px-2.5 py-1.5 border-r border-[#ECF1F7] text-[11.5px]">{ceMap.get(d.costElementId) || d.costElementId}</td>
                    <td className="px-2.5 py-1.5 font-medium border-r border-[#ECF1F7]">{d.sourceName}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{compMap.get(d.companyId) || d.companyId}</td>
                    <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{sysMap.get(d.systemId) || d.systemId}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(d.monthlySourceCost, filters.unit)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatPercent(d.smRatio)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatPercent(d.directRate)}</td>
                    <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(d.assignedCost, filters.unit)}</td>
                    <td className="px-2.5 py-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ ...d });
                          setIsNew(false);
                          setModalOpen(true);
                        }}
                        aria-label={`${d.sourceName} 귀속 수정`}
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

        {/* Right: Company Direct Cost Summary */}
        <div className="lg:col-span-4 bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden self-start">
          <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] text-[12px] font-semibold text-[#0F1E36]">
            계열사별 직접 귀속 결과 요약 ({getUnitLabel(filters.unit)})
          </div>
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">계열사</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">직접 인건비</th>
                <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">직접 운영·외주</th>
                <th className="px-2.5 py-1.5 text-right">직접원가 합계</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {byCompanySummary.map((row) => (
                <tr key={row.id} className="hover:bg-[#F3F7FC]">
                  <td className="px-2.5 py-2 font-semibold border-r border-[#ECF1F7]">{row.companyName}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(row.labor, filters.unit)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(row.nonLabor, filters.unit)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums font-semibold text-[#00338D]">{formatCurrency(row.total, filters.unit)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#EEF2F7] border-t-2 border-[#B8C4D4] font-semibold">
              <tr>
                <td className="px-2.5 py-2">합계</td>
                <td className="px-2.5 py-2 text-right tabular-nums">{formatCurrency(byCompanySummary.reduce((s, r) => s + r.labor, 0), filters.unit)}</td>
                <td className="px-2.5 py-2 text-right tabular-nums">{formatCurrency(byCompanySummary.reduce((s, r) => s + r.nonLabor, 0), filters.unit)}</td>
                <td className="px-2.5 py-2 text-right tabular-nums">{formatCurrency(byCompanySummary.reduce((s, r) => s + r.total, 0), filters.unit)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={isNew ? '직접 비용 귀속 등록' : `직접 귀속 수정 — ${editing?.sourceName}`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button
              type="button"
              onClick={() => {
                if (!editing || !editing.sourceName.trim()) {
                  notify('원천 비용명을 입력해 주세요.', 'error');
                  return;
                }
                if (editing.monthlySourceCost < 0 || editing.directRate < 0 || editing.directRate > 1) {
                  notify('원가는 0 이상, 귀속률은 0~100% 사이여야 합니다.', 'error');
                  return;
                }
                upsertDirectAssignment(editing, isNew);
                setModalOpen(false);
              }}
              className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]"
            >
              저장
            </button>
          </>
        }
      >
        {editing && (
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">원천 인력/비용명</span>
              <input type="text" value={editing.sourceName} onChange={(e) => setEditing({ ...editing, sourceName: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">원가 항목</span>
              <select value={editing.costElementId} onChange={(e) => setEditing({ ...editing, costElementId: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                {db.costElements.filter((c) => c.directIndirect === '직접비').map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">월 원천 원가 (원)</span>
              <input type="number" min={0} step={100000} disabled={editing.sourceType === 'EMPLOYEE'} value={editing.monthlySourceCost} onChange={(e) => setEditing({ ...editing, monthlySourceCost: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums disabled:bg-[#EEF2F7]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">귀속 계열사</span>
              <select value={editing.companyId} onChange={(e) => {
                const cId = e.target.value;
                const firstSys = db.systems.find((s) => s.companyId === cId)?.id || editing.systemId;
                setEditing({ ...editing, companyId: cId, systemId: firstSys });
              }} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                {db.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">귀속 시스템</span>
              <select value={editing.systemId} onChange={(e) => setEditing({ ...editing, systemId: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                {db.systems.filter((s) => s.companyId === editing.companyId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">직접 귀속률 (%)</span>
              <input type="number" min={0} max={100} value={Math.round(editing.directRate * 100)} onChange={(e) => setEditing({ ...editing, directRate: Number(e.target.value) / 100 })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 03.02 간접비 귀속관리 (SAP Sender -> Receiver Allocation)
// ==========================================
export const IndirectAllocationView: React.FC = () => {
  const { db, filters, costing, updateAllocationRule, notify } = useSimulator();
  const [selectedRuleId, setSelectedRuleId] = useState<string>(db.allocationRules[0]?.id || '');

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s]));

  const selectedRule = db.allocationRules.find((r) => r.id === selectedRuleId) || db.allocationRules[0];
  const ruleVal = costing.ruleValidations.find((v) => v.ruleId === selectedRule?.id);
  const receiverResults = [...costing.allocationResults, ...costing.corporateOverheadResults].filter(
    (r) => r.ruleId === selectedRule?.id
  );

  const driverOptions: AllocationDriverType[] = [
    '실제 수행공수',
    '표준공수 환산 업무량',
    'SR 처리 건수',
    '관리 시스템 수',
    'Interface 수',
    '사용자 수',
    '라이선스 사용량',
    '직접원가 비중',
    '사용자 지정 배부율',
  ];

  const handleDriverChange = (newDriver: AllocationDriverType) => {
    if (!selectedRule) return;
    let updatedReceivers = selectedRule.receivers.map((rec) => {
      const sys = sysMap.get(rec.systemId);
      let autoDriver = rec.driverValue;
      if (newDriver === 'Interface 수' && sys) autoDriver = sys.interfaceCount;
      else if (newDriver === '사용자 수' && sys) autoDriver = sys.userCount;
      else if (newDriver === '관리 시스템 수') autoDriver = db.systems.filter((s) => s.companyId === rec.companyId).length;
      else if (newDriver === 'SR 처리 건수') autoDriver = db.srRecords.filter((sr) => sr.systemId === rec.systemId).length;
      return {
        ...rec,
        driverValue: autoDriver,
        manualRate: newDriver === '사용자 지정 배부율' ? (rec.manualRate ?? 1 / selectedRule.receivers.length) : rec.manualRate,
      };
    });
    updateAllocationRule({ ...selectedRule, driverType: newDriver, receivers: updatedReceivers });
  };

  const handleReceiverEdit = (idx: number, val: number) => {
    if (!selectedRule || val < 0) return;
    const isManual = selectedRule.driverType === '사용자 지정 배부율';
    const nextReceivers = selectedRule.receivers.map((r, i) =>
      i === idx
        ? isManual
          ? { ...r, manualRate: val / 100, driverValue: val }
          : { ...r, driverValue: val }
        : r
    );
    updateAllocationRule({ ...selectedRule, receivers: nextReceivers });
  };

  const normalizeManualRates = () => {
    if (!selectedRule) return;
    const sum = selectedRule.receivers.reduce((s, r) => s + (r.manualRate ?? 0), 0);
    if (sum <= 0) {
      notify('배부율 합계가 0보다 커야 정규화할 수 있습니다.', 'error');
      return;
    }
    const nextReceivers = selectedRule.receivers.map((r, i) => {
      const normalized = Number(((r.manualRate ?? 0) / sum).toFixed(4));
      return { ...r, manualRate: i === selectedRule.receivers.length - 1 ? 0 : normalized, driverValue: Math.round(normalized * 100) };
    });
    const prevSum = nextReceivers.slice(0, -1).reduce((s, r) => s + (r.manualRate ?? 0), 0);
    nextReceivers[nextReceivers.length - 1].manualRate = Number((1 - prevSum).toFixed(4));
    nextReceivers[nextReceivers.length - 1].driverValue = Math.round((1 - prevSum) * 100);
    updateAllocationRule({ ...selectedRule, receivers: nextReceivers });
  };

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">03.02 간접비 귀속관리 (SAP Cost Allocation: Sender → Receiver)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            공통 운영인력 및 공통 Tool/라이선스를 Cost Driver 기준으로 배부합니다. 전사 공통관리비 Pool은 Activity 원가와 별도 분리 관리합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const csv = arrayToCsv(
              [...costing.allocationResults, ...costing.corporateOverheadResults].map((r) => ({
                ...r,
                companyName: compMap.get(r.companyId) || r.companyId,
                systemName: sysMap.get(r.systemId)?.name || r.systemId,
                ratePct: (r.allocationRate * 100).toFixed(2),
              })),
              [
                { key: 'ruleId', header: 'Allocation ID' },
                { key: 'sourceName', header: 'Sender 원천' },
                { key: 'driverType', header: '배부 기준' },
                { key: 'companyName', header: 'Receiver 계열사' },
                { key: 'systemName', header: 'Receiver 시스템' },
                { key: 'driverValue', header: 'Driver 값' },
                { key: 'ratePct', header: '배부율(%)' },
                { key: 'allocatedFTE', header: '배부 FTE' },
                { key: 'allocatedCost', header: '배부원가(원)' },
                { key: 'aiSeparatedCost', header: 'AI 비용(Claude·Gemini)(원)' },
              ]
            );
            downloadTextFile('03_02_간접비배부결과.csv', csv);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
        >
          <Download className="w-3.5 h-3.5" />
          <span>배부 결과 CSV Export</span>
        </button>
      </div>

      <div className="bg-[#F3F7FC] border border-[#C6D5E8] rounded-[3px] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[#0F1E36]">
        <div>
          <strong>Claude·Gemini AI 비용 별도 집계 (CE-11 ~ CE-14):</strong> 원가 대분류 <strong>AI 비용</strong> 항목(Claude 라이선스·API, Gemini 라이선스·API)은 Driver 배부를 통해 일반 Tool·라이선스 비용과 분리 집계되어 05. Pricing Simulation과 자동 연계됩니다.
        </div>
        <div className="flex items-center gap-4 tabular-nums font-semibold">
          <span>일반 Tool·라이선스: <strong className="text-[#0F1E36]">{formatCurrency(costing.assignedTotals.generalToolLicenseCost, filters.unit, true)}</strong></span>
          <span>AI 비용 (Claude·Gemini): <strong className="text-[#00338D]">{formatCurrency(costing.assignedTotals.aiSeparatedToolCost, filters.unit, true)}</strong></span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Sender List */}
        <div className="lg:col-span-5 bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
          <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] text-[12px] font-semibold text-[#0F1E36]">
            Sender: 원천 공통인력·공통비용 Pool ({getUnitLabel(filters.unit)})
          </div>
          <div className="overflow-y-auto max-h-[520px]">
            <table className="w-full border-collapse text-[12px]">
              <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">Sender 원천명</th>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">배부 기준</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">배부 대상원가</th>
                  <th className="px-2.5 py-1.5 text-center">상태</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {db.allocationRules.map((rule: AllocationRule) => {
                  const rv = costing.ruleValidations.find((v) => v.ruleId === rule.id);
                  const isSel = selectedRule?.id === rule.id;
                  return (
                    <tr
                      key={rule.id}
                      onClick={() => setSelectedRuleId(rule.id)}
                      className={`cursor-pointer ${isSel ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'}`}
                    >
                      <td className="px-2.5 py-2 border-r border-[#ECF1F7]">
                        <div className="font-semibold text-[#0F1E36]">{rule.sourceName}</div>
                        <div className="text-[10.5px] text-[#4E607A]">
                          {rule.isCorporateOverhead ? '전사 공통관리비 Pool (최종 대가 반영)' : '서비스 운영 간접비 Pool'}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 border-r border-[#ECF1F7] text-[11.5px]">{rule.driverType}</td>
                      <td className="px-2.5 py-2 text-right tabular-nums font-medium border-r border-[#ECF1F7]">
                        {formatCurrency(rule.targetCost, filters.unit)}
                      </td>
                      <td className="px-2.5 py-2 text-center text-[11px] font-semibold">
                        {rv?.isValid ? (
                          <span className="text-[#0E7C47]">정상</span>
                        ) : (
                          <span className="text-[#B81D24]">오류</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Right: Receiver Allocation Editor */}
        {selectedRule && (
          <div className="lg:col-span-7 bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4EBF3] pb-2.5">
              <div>
                <h2 className="text-[13.5px] font-semibold text-[#0F1E36]">
                  Receiver 배부 내역 — {selectedRule.sourceName}
                </h2>
                <p className="text-[11px] text-[#4E607A]">
                  {selectedRule.isCorporateOverhead
                    ? '※ 전사 공통관리비 Pool은 Activity 원가에 포함되지 않고 05.03 최종 대가 산정 시에만 반영됩니다.'
                    : '배부 기준 또는 Driver 수치를 변경하면 배부율과 배부원가가 즉시 재계산됩니다.'}
                </p>
              </div>
              <div className="flex items-center gap-2 text-[12px]">
                <span className="text-[#4E607A]">배부 기준:</span>
                <select
                  value={selectedRule.driverType}
                  onChange={(e) => handleDriverChange(e.target.value as AllocationDriverType)}
                  aria-label="배부 기준 선택"
                  className="border border-[#B8C4D4] rounded-[2px] px-2 py-1 bg-white"
                >
                  {driverOptions.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                {selectedRule.driverType === '사용자 지정 배부율' && (
                  <button
                    type="button"
                    onClick={normalizeManualRates}
                    className="px-2 py-1 text-[11px] bg-[#EEF2F7] hover:bg-[#DCE4EE] border border-[#B8C4D4] rounded-[2px]"
                  >
                    100% 자동 정규화
                  </button>
                )}
              </div>
            </div>

            {ruleVal && !ruleVal.isValid && (
              <div className="p-2.5 bg-[#FFF5F5] border border-[#ECC5C7] rounded-[2px] text-[12px] text-[#B81D24] flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{ruleVal.errorMessage}</span>
              </div>
            )}

            <table className="w-full border-collapse text-[12px]">
              <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">계열사</th>
                  <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">대상 시스템</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">
                    {selectedRule.driverType === '사용자 지정 배부율' ? '지정 배부율(%)' : 'Cost Driver 값'}
                  </th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">산출 배부율</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">배부 FTE</th>
                  <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">배부원가 ({getUnitLabel(filters.unit)})</th>
                  <th className="px-2.5 py-1.5 text-right">AI 비용 ({getUnitLabel(filters.unit)})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {(() => {
                  const visiblePairs = selectedRule.receivers
                    .map((rec, idx) => ({ rec, idx, res: receiverResults[idx] }))
                    .filter(
                      ({ rec }) =>
                        (filters.companyId === 'ALL' || rec.companyId === filters.companyId) &&
                        (filters.systemId === 'ALL' || rec.systemId === filters.systemId)
                    );
                  if (visiblePairs.length === 0) {
                    return (
                      <tr>
                        <td colSpan={7} className="px-3 py-6 text-center text-[12px] text-[#4E607A]">
                          선택한 계열사/시스템에 배부된 간접비 Receiver 내역이 없습니다.
                        </td>
                      </tr>
                    );
                  }
                  const isManual = selectedRule.driverType === '사용자 지정 배부율';
                  return visiblePairs.map(({ rec, idx, res }) => (
                    <tr key={`${rec.companyId}-${rec.systemId}`} className="hover:bg-[#F3F7FC]">
                      <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{compMap.get(rec.companyId)}</td>
                      <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{sysMap.get(rec.systemId)?.name}</td>
                      <td className="px-2.5 py-1.5 text-right border-r border-[#ECF1F7] tabular-nums">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={isManual ? Number(((rec.manualRate ?? 0) * 100).toFixed(1)) : rec.driverValue}
                          onChange={(e) => handleReceiverEdit(idx, Number(e.target.value))}
                          aria-label={`${sysMap.get(rec.systemId)?.name} 배부 입력`}
                          className="w-24 text-right px-2 py-0.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">
                        {formatPercent(res?.allocationRate ?? 0)}
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">
                        {formatFTE(res?.allocatedFTE ?? 0)}
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-[#0F1E36] border-r border-[#ECF1F7]">
                        {formatCurrency(res?.allocatedCost ?? 0, filters.unit)}
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-semibold text-[#00338D]">
                        {(res?.aiSeparatedCost ?? 0) > 0 ? formatCurrency(res?.aiSeparatedCost ?? 0, filters.unit) : '—'}
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
              <tfoot className="bg-[#EEF2F7] border-t-2 border-[#B8C4D4] font-semibold">
                {(() => {
                  const scopedResults = receiverResults.filter(
                    (r) =>
                      (filters.companyId === 'ALL' || r.companyId === filters.companyId) &&
                      (filters.systemId === 'ALL' || r.systemId === filters.systemId)
                  );
                  return (
                    <tr>
                      <td colSpan={3} className="px-2.5 py-2 text-right">
                        {filters.companyId === 'ALL' && filters.systemId === 'ALL' ? '배부 합계' : '선택 범위 배부 합계 (전체 100% 기준)'}
                      </td>
                      <td className={`px-2.5 py-2 text-right tabular-nums ${ruleVal?.isValid ? 'text-[#0E7C47]' : 'text-[#B81D24]'}`}>
                        {formatPercent(scopedResults.reduce((s, r) => s + r.allocationRate, 0))}
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatFTE(scopedResults.reduce((s, r) => s + r.allocatedFTE, 0))}
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums">
                        {formatCurrency(scopedResults.reduce((s, r) => s + r.allocatedCost, 0), filters.unit)}
                      </td>
                      <td className="px-2.5 py-2 text-right tabular-nums text-[#00338D]">
                        {formatCurrency(scopedResults.reduce((s, r) => s + r.aiSeparatedCost, 0), filters.unit)}
                      </td>
                    </tr>
                  );
                })()}
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// ==========================================
// 03.03 Activity별 FTE 및 원가 산정 (Top-down vs Bottom-up)
// ==========================================
export const ActivityCostingView: React.FC = () => {
  const { db, filters, costing, updateWorkload, notify } = useSimulator();
  const [selectedEmpId, setSelectedEmpId] = useState<string>('ALL');

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s.name]));
  const empMap = new Map(db.employees.map((e) => [e.id, e]));
  const actMap = new Map(db.activities.map((a) => [a.id, a]));

  const filteredRows = useMemo(() => {
    return costing.activityCosts.filter(
      (ac) =>
        (filters.companyId === 'ALL' || ac.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || ac.systemId === filters.systemId) &&
        (selectedEmpId === 'ALL' || ac.employeeId === selectedEmpId)
    );
  }, [costing.activityCosts, filters.companyId, filters.systemId, selectedEmpId]);

  const wlMap = new Map(db.workloads.map((w) => [`AC-${w.id}`, w]));

  const handleSyncItsm = () => {
    let updatedCount = 0;
    db.workloads.forEach((wl) => {
      if (['ACT-04', 'ACT-05', 'ACT-07', 'ACT-11', 'ACT-13'].includes(wl.activityId)) {
        const monthlySRCount =
          db.srRecords.filter(
            (sr) => sr.year === filters.year && sr.systemId === wl.systemId && sr.activityId === wl.activityId
          ).length / 12;
        if (monthlySRCount > 0) {
          const totalVol = Number((monthlySRCount + wl.nonItsmVolume).toFixed(1));
          updateWorkload({
            ...wl,
            volume: totalVol,
            itsmLinkedMH: Number((monthlySRCount * wl.standardMHPerUnit).toFixed(1)),
          });
          updatedCount++;
        }
      }
    });
    notify(`ITSM ${filters.year}년 월평균 SR 실적을 ${updatedCount}개 Activity 업무량에 반영했습니다.`, 'success');
  };

  const totals = useMemo(() => {
    return filteredRows.reduce(
      (acc, r) => ({
        appFTE: acc.appFTE + r.appliedFTE,
        appCost: acc.appCost + r.appliedCost,
      }),
      { appFTE: 0, appCost: 0 }
    );
  }, [filteredRows]);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">03.03 Activity별 FTE 및 원가 산정 (Hybrid 절충 기준)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            실투입 배부공수와 업무량×표준공수를 균형 반영한 Hybrid 절충 기준으로 Activity별 FTE 및 원가를 산정합니다. (이중 합산 금지)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedEmpId}
            onChange={(e) => setSelectedEmpId(e.target.value)}
            aria-label="인력 선택"
            className="border border-[#B8C4D4] rounded-[2px] px-2 py-1 text-[11.5px] bg-white"
          >
            {(() => {
              const scopeEmps = db.employees.filter(
                (e) =>
                  filters.companyId === 'ALL' ||
                  e.companyId === filters.companyId ||
                  (e.assignmentType === '공통' && db.systems.some((s) => s.companyId === filters.companyId))
              );
              return (
                <>
                  <option value="ALL">전체 인력 ({scopeEmps.length}명)</option>
                  {scopeEmps.map((e) => (
                    <option key={e.id} value={e.id}>{e.name} ({e.grade}, {e.assignmentType})</option>
                  ))}
                </>
              );
            })()}
          </select>

          <button
            type="button"
            onClick={handleSyncItsm}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>ITSM 실적 불러오기</span>
          </button>
        </div>
      </div>

      {filteredRows.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="Activity별 FTE 및 원가 산정" />
      )}

      {/* Comparison Table */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="overflow-auto max-h-[520px]">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2 py-2 text-left border-r border-[#DCE4EE]">인력(등급)</th>
                <th className="px-2 py-2 text-left border-r border-[#DCE4EE]">계열사·시스템</th>
                <th className="px-2 py-2 text-left border-r border-[#DCE4EE]">Activity</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">수행비중(%)</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">업무량(미등록포함)</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">표준MH</th>
                <th className="px-2 py-2 text-right">최종 적용원가 (Hybrid · {getUnitLabel(filters.unit)})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {filteredRows.slice(0, 120).map((row) => {
                const wl = wlMap.get(row.id);
                const emp = empMap.get(row.employeeId);
                const act = actMap.get(row.activityId);
                return (
                  <tr key={row.id} className="hover:bg-[#F3F7FC]">
                    <td className="px-2 py-1.5 border-r border-[#ECF1F7] whitespace-nowrap">
                      <span className="font-medium">{emp?.name}</span> <span className="text-[#4E607A]">({row.grade})</span>
                    </td>
                    <td className="px-2 py-1.5 border-r border-[#ECF1F7]">
                      <div className="text-[11px] text-[#4E607A]">{compMap.get(row.companyId)}</div>
                      <div className="font-medium">{sysMap.get(row.systemId)}</div>
                    </td>
                    <td className="px-2 py-1.5 border-r border-[#ECF1F7]">
                      <span className="font-mono text-[10.5px] text-[#00338D]">{row.activityId}</span> {act?.name}
                    </td>
                    <td className="px-2 py-1.5 text-right border-r border-[#ECF1F7] tabular-nums">
                      {wl && (
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={Math.round(wl.activityShare * 100)}
                          onChange={(e) => updateWorkload({ ...wl, activityShare: Math.max(0, Number(e.target.value)) / 100 })}
                          className="w-14 text-right px-1 py-0.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                        />
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right border-r border-[#ECF1F7] tabular-nums">
                      {wl && (
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={wl.volume}
                          onChange={(e) => updateWorkload({ ...wl, volume: Math.max(0, Number(e.target.value)) })}
                          className="w-14 text-right px-1 py-0.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                        />
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right border-r border-[#ECF1F7] tabular-nums">
                      {wl && (
                        <input
                          type="number"
                          min={0}
                          step={0.1}
                          value={wl.standardMHPerUnit}
                          onChange={(e) => updateWorkload({ ...wl, standardMHPerUnit: Math.max(0, Number(e.target.value)) })}
                          className="w-14 text-right px-1 py-0.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                        />
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-[#0F1E36]">
                      <div>{formatFTE(row.appliedFTE)} FTE</div>
                      <div className="text-[#00338D]">{formatCurrency(row.appliedCost, filters.unit)}</div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="sticky bottom-0 bg-[#EEF2F7] border-t-2 border-[#B8C4D4] font-semibold">
              <tr>
                <td colSpan={6} className="px-2.5 py-2 text-right">조회 합계 ({filteredRows.length}건 · Hybrid 절충)</td>
                <td className="px-2 py-2 text-right tabular-nums text-[#00338D]">
                  {formatFTE(totals.appFTE)} FTE / {formatCurrency(totals.appCost, filters.unit)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 03.04 업무영역별 Cost Pool 집계 및 정합성 검증
// ==========================================
export const CostPoolValidationView: React.FC = () => {
  const { db, filters, costing, setActiveMenu } = useSimulator();
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));
  const sysMap = new Map(db.systems.map((s) => [s.id, s.name]));
  const actMap = new Map(db.activities.map((a) => [a.id, a]));

  const toggleKey = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !(prev[key] ?? true) }));
  };

  const isExpanded = (key: string) => expandedKeys[key] ?? true;

  const filteredPools = useMemo(() => {
    return costing.costPools.filter(
      (p) =>
        (filters.companyId === 'ALL' || p.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || p.systemId === filters.systemId)
    );
  }, [costing.costPools, filters.companyId, filters.systemId]);

  const grandTotal = filteredPools.reduce((s, p) => s + p.totalOperatingCost, 0);

  // Build hierarchical structure: Company -> System -> Domain -> Activity
  const companiesInScope = Array.from(new Set(filteredPools.map((p) => p.companyId)));

  const sumPools = (list: typeof filteredPools) => ({
    mh: list.reduce((s, p) => s + p.totalMH, 0),
    fte: list.reduce((s, p) => s + p.totalFTE, 0),
    dl: list.reduce((s, p) => s + p.directLaborCost, 0),
    al: list.reduce((s, p) => s + p.allocatedLaborCost, 0),
    do: list.reduce((s, p) => s + p.directOperatingCost, 0),
    ao: list.reduce((s, p) => s + p.allocatedOperatingCost, 0),
    gtl: list.reduce((s, p) => s + p.generalToolLicenseCost, 0),
    atl: list.reduce((s, p) => s + p.aiToolLicenseCost, 0),
    tl: list.reduce((s, p) => s + p.toolLicenseCost, 0),
    os: list.reduce((s, p) => s + p.outsourcingCost, 0),
    tot: list.reduce((s, p) => s + p.totalOperatingCost, 0),
  });

  const errorCount = costing.validationIssues.filter((v) => v.severity === '오류').length;

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">03.04 업무영역별 Cost Pool 집계 및 정합성 검증 (Cost Pool &amp; Reconciliation)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            계열사 → 운영 시스템 → 업무영역 → Activity 계층으로 원가를 집계하며, Tool·라이선스 및 Claude·Gemini AI 원가 항목을 통합한 AI 비용을 표시합니다.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const csv = arrayToCsv(
              filteredPools.map((p) => ({
                company: compMap.get(p.companyId) || p.companyId,
                system: sysMap.get(p.systemId) || p.systemId,
                domain: actMap.get(p.activityId)?.domainName || p.domainId,
                activity: actMap.get(p.activityId)?.name || p.activityId,
                mh: p.totalMH.toFixed(1),
                fte: p.totalFTE.toFixed(2),
                directLabor: p.directLaborCost,
                allocatedLabor: p.allocatedLaborCost,
                aiCost: p.toolLicenseCost,
                outsourcing: p.outsourcingCost,
                totalCost: p.totalOperatingCost,
              })),
              [
                { key: 'company', header: '계열사' },
                { key: 'system', header: '운영 시스템' },
                { key: 'domain', header: '업무영역' },
                { key: 'activity', header: 'Activity' },
                { key: 'mh', header: '총 MH' },
                { key: 'fte', header: '총 FTE' },
                { key: 'directLabor', header: '직접 인건비' },
                { key: 'allocatedLabor', header: '배부 인건비' },
                { key: 'aiCost', header: 'AI 비용' },
                { key: 'outsourcing', header: '외주비' },
                { key: 'totalCost', header: '총 서비스 운영원가' },
              ]
            );
            downloadTextFile('03_04_업무영역별_CostPool.csv', csv);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Cost Pool CSV Export</span>
        </button>
      </div>

      {/* Integrity Audit Panel */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between text-[12px]">
          <span className="font-semibold text-[#0F1E36]">원가 정합성 검증 결과 (Integrity Audit — 오류 항목 클릭 시 수정 화면 이동)</span>
          <span className={`font-semibold ${errorCount > 0 ? 'text-[#B81D24]' : 'text-[#0E7C47]'}`}>
            {errorCount > 0 ? `오류 ${errorCount}건 발생` : '전 항목 정합성 검증 통과'}
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-px bg-[#DCE4EE]">
          {costing.validationIssues.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => setActiveMenu(v.targetMenu)}
              className="bg-white p-2.5 text-left hover:bg-[#F3F7FC] transition-colors flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-semibold text-[#0F1E36]">{v.category}</span>
                <span className={`text-[11px] font-semibold flex items-center gap-1 ${v.severity === '오류' ? 'text-[#B81D24]' : 'text-[#0E7C47]'}`}>
                  {v.severity === '오류' ? <AlertTriangle className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  {v.severity}
                </span>
              </div>
              <p className="text-[11px] text-[#4E607A] mt-1 leading-snug">{v.message}</p>
            </button>
          ))}
        </div>
      </div>

      {companiesInScope.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="업무영역별 Cost Pool 집계" />
      )}

      {/* Hierarchical Expandable Cost Pool Table */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex items-center justify-between text-[12px]">
          <span className="font-semibold text-[#0F1E36]">계층형 Cost Pool 집계표 ({getUnitLabel(filters.unit)})</span>
          <span className="text-[11px] text-[#4E607A]">행 좌측 화살표 클릭 시 하위 계층 Expand/Collapse</span>
        </div>
        <div className="overflow-auto max-h-[520px]">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE] min-w-[240px]">계열사 / 시스템 / 업무영역 / Activity</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">총 MH</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">총 FTE</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">직접 인건비</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">배부 인건비</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">직접·배부 운영비</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE] text-[#00338D]">AI 비용</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">외주비</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">총 운영원가</th>
                <th className="px-2 py-2 text-right">구성비</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {companiesInScope.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-6 text-center text-[12px] text-[#4E607A]">
                    선택한 계열사/시스템에 집계된 Cost Pool 데이터가 없습니다.
                  </td>
                </tr>
              ) : (
                companiesInScope.map((compId) => {
                const cPools = filteredPools.filter((p) => p.companyId === compId);
                const cSum = sumPools(cPools);
                const cOpen = isExpanded(compId);
                const sysIds = Array.from(new Set(cPools.map((p) => p.systemId)));

                return (
                  <React.Fragment key={compId}>
                    <tr className="bg-[#EFF4FB] font-semibold">
                      <td className="px-2.5 py-1.5 border-r border-[#DCE4EE]">
                        <button type="button" onClick={() => toggleKey(compId)} className="flex items-center gap-1 text-[#001D4A]">
                          {cOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          <span>{compMap.get(compId)}</span>
                        </button>
                      </td>
                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#DCE4EE]">{formatMH(cSum.mh)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#DCE4EE]">{formatFTE(cSum.fte)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#DCE4EE]">{formatCurrency(cSum.dl, filters.unit)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#DCE4EE]">{formatCurrency(cSum.al, filters.unit)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#DCE4EE]">{formatCurrency(cSum.do + cSum.ao, filters.unit)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-[#00338D] border-r border-[#DCE4EE]">{formatCurrency(cSum.tl, filters.unit)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#DCE4EE]">{formatCurrency(cSum.os, filters.unit)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-[#00338D] border-r border-[#DCE4EE]">{formatCurrency(cSum.tot, filters.unit)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{grandTotal > 0 ? formatPercent(cSum.tot / grandTotal) : '0.0%'}</td>
                    </tr>
                    {cOpen &&
                      sysIds.map((sysId) => {
                        const sKey = `${compId}::${sysId}`;
                        const sPools = cPools.filter((p) => p.systemId === sysId);
                        const sSum = sumPools(sPools);
                        const sOpen = isExpanded(sKey);
                        const domIds = Array.from(new Set(sPools.map((p) => p.domainId))).sort();

                        return (
                          <React.Fragment key={sKey}>
                            <tr className="bg-[#F7F9FC] font-medium">
                              <td className="pl-6 pr-2.5 py-1.5 border-r border-[#ECF1F7]">
                                <button type="button" onClick={() => toggleKey(sKey)} className="flex items-center gap-1 text-[#0F1E36]">
                                  {sOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                  <span>{sysMap.get(sysId)}</span>
                                </button>
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatMH(sSum.mh)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(sSum.fte)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(sSum.dl, filters.unit)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(sSum.al, filters.unit)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(sSum.do + sSum.ao, filters.unit)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(sSum.tl, filters.unit)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(sSum.os, filters.unit)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(sSum.tot, filters.unit)}</td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{grandTotal > 0 ? formatPercent(sSum.tot / grandTotal) : '0.0%'}</td>
                            </tr>
                            {sOpen &&
                              domIds.map((domId) => {
                                const dKey = `${sKey}::${domId}`;
                                const dPools = sPools.filter((p) => p.domainId === domId);
                                const dSum = sumPools(dPools);
                                const dOpen = isExpanded(dKey);
                                const domName = actMap.get(dPools[0]?.activityId)?.domainName || domId;

                                return (
                                  <React.Fragment key={dKey}>
                                    <tr className="bg-white">
                                      <td className="pl-10 pr-2.5 py-1.5 border-r border-[#ECF1F7] font-medium text-[#24344D]">
                                        <button type="button" onClick={() => toggleKey(dKey)} className="flex items-center gap-1">
                                          {dOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                                          <span>{domName}</span>
                                        </button>
                                      </td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatMH(dSum.mh)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(dSum.fte)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(dSum.dl, filters.unit)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(dSum.al, filters.unit)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(dSum.do + dSum.ao, filters.unit)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(dSum.tl, filters.unit)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(dSum.os, filters.unit)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(dSum.tot, filters.unit)}</td>
                                      <td className="px-2 py-1.5 text-right tabular-nums">{grandTotal > 0 ? formatPercent(dSum.tot / grandTotal) : '0.0%'}</td>
                                    </tr>
                                    {dOpen &&
                                      dPools.map((p) => (
                                        <tr key={p.id} className="hover:bg-[#F3F7FC] text-[#4E607A]">
                                          <td className="pl-14 pr-2.5 py-1 border-r border-[#ECF1F7]">
                                            <span className="font-mono text-[10.5px] text-[#00338D]">{p.activityId}</span>{' '}
                                            {actMap.get(p.activityId)?.name}
                                          </td>
                                          <td className="px-2 py-1 text-right tabular-nums border-r border-[#ECF1F7]">{formatMH(p.totalMH)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(p.totalFTE)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(p.directLaborCost, filters.unit)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(p.allocatedLaborCost, filters.unit)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(p.directOperatingCost + p.allocatedOperatingCost, filters.unit)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(p.toolLicenseCost, filters.unit)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(p.outsourcingCost, filters.unit)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums text-[#0F1E36] font-medium border-r border-[#ECF1F7]">{formatCurrency(p.totalOperatingCost, filters.unit)}</td>
                                          <td className="px-2 py-1 text-right tabular-nums">{grandTotal > 0 ? formatPercent(p.totalOperatingCost / grandTotal) : '0.0%'}</td>
                                        </tr>
                                      ))}
                                  </React.Fragment>
                                );
                              })}
                          </React.Fragment>
                        );
                      })}
                  </React.Fragment>
                );
              })
              )}
            </tbody>
            <tfoot className="sticky bottom-0 bg-[#E4EBF3] border-t-2 border-[#B8C4D4] font-bold">
              {(() => {
                const g = sumPools(filteredPools);
                return (
                  <tr>
                    <td className="px-2.5 py-2">총 서비스 운영원가 합계 (공통관리비 제외)</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatMH(g.mh)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatFTE(g.fte)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(g.dl, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(g.al, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(g.do + g.ao, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#00338D]">{formatCurrency(g.tl, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(g.os, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#00338D]">{formatCurrency(g.tot, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">100.0%</td>
                  </tr>
                );
              })()}
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};
