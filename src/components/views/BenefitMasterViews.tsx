import React, { useMemo, useState } from 'react';
import { ArrowRight, Download, Edit3, Plus, Search, Trash2 } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import { resolveItsmHandlerWage } from '../../engine/aiBenefitEngine';
import { arrayToCsv, downloadTextFile } from '../../engine/csvUtils';
import {
  DataMeasurementStatus,
  ItsmMeasurementRecord,
  ItsmMeasurementSample,
  ProjectContractStatus,
  ProjectMasterItem,
} from '../../types/domain';
import { formatCurrency, formatMH, getUnitLabel } from '../../utils/formatters';
import { Modal } from '../common/Modal';

// ==========================================
// 01.05 신규 프로젝트 Master (P1·P2·P3 유상업무 수요 기준)
// ==========================================
export const ProjectMasterView: React.FC = () => {
  const {
    db,
    filters,
    activeScenario,
    upsertProjectMaster,
    deleteProjectMaster,
    setActiveMenu,
    notify,
  } = useSimulator();

  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'P1' | 'P2' | 'P3'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [editing, setEditing] = useState<ProjectMasterItem | null>(null);

  const unit = filters.unit;
  const linkedProjectIds = useMemo(
    () =>
      new Set(
        (activeScenario.aiBenefitModel?.employeeProjectAssignments ?? [])
          .map((a) => a.projectId)
          .filter(Boolean)
      ),
    [activeScenario.aiBenefitModel?.employeeProjectAssignments]
  );

  const pilotCompanies = db.companies.filter((c) => c.isPilot);
  const companyOptions = pilotCompanies.length > 0 ? pilotCompanies : db.companies.slice(0, 10);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return db.projectMaster.filter((p) => {
      if (filters.companyId !== 'ALL' && p.companyId !== filters.companyId) return false;
      if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.projectCode.toLowerCase().includes(q) &&
        !p.workPackageName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db.projectMaster, filters.companyId, categoryFilter, searchQuery]);

  const summary = useMemo(() => {
    const confirmed = filteredProjects.filter((p) => p.contractStatus === '확정');
    const totalPlannedMH = filteredProjects.reduce((s, p) => s + p.plannedMH, 0);
    const confirmedMH = confirmed.reduce((s, p) => s + p.plannedMH, 0);
    const confirmedRevenue = confirmed.reduce((s, p) => s + p.plannedMH * p.unitPricePerMH, 0);
    return {
      totalCount: filteredProjects.length,
      confirmedCount: confirmed.length,
      totalPlannedMH,
      confirmedMH,
      confirmedRevenue,
    };
  }, [filteredProjects]);

  const openNew = () => {
    const defaultComp =
      filters.companyId !== 'ALL' ? filters.companyId : companyOptions[0]?.id || 'SEAH-BSTH';
    const nextIdx = db.projectMaster.length + 1;
    setEditing({
      id: `PRJ-NEW-${String(nextIdx).padStart(2, '0')}`,
      projectCode: `PRJ-2026-${String(nextIdx).padStart(2, '0')}`,
      name: '',
      companyId: defaultComp,
      category: categoryFilter === 'ALL' ? 'P2' : categoryFilter,
      workPackageName: '',
      linkedActivityIds: ['ACT-09'],
      requiredSkillNote: '',
      plannedMH: 20,
      unitPricePerMH: 110000,
      contractStatus: '확정',
      additionalOutsourcingCost: 0,
      additionalLicenseCost: 150000,
      additionalHiringCost: 0,
      additionalOtherOpCost: 0,
      pmName: '노경수 (특급)',
      periodLabel: `${filters.year}-${String(filters.month).padStart(2, '0')} ~`,
      isActive: true,
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const openEdit = (item: ProjectMasterItem) => {
    setEditing({ ...item, linkedActivityIds: [...item.linkedActivityIds] });
    setIsNew(false);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.name.trim() || !editing.projectCode.trim()) {
      notify('프로젝트 코드와 프로젝트명을 입력해 주세요.', 'error');
      return;
    }
    upsertProjectMaster(editing, isNew);
    setModalOpen(false);
  };

  const handleExportCsv = () => {
    const csv = arrayToCsv(
      filteredProjects.map((p) => ({
        projectCode: p.projectCode,
        category: p.category,
        companyName: db.companies.find((c) => c.id === p.companyId)?.name || p.companyId,
        name: p.name,
        workPackageName: p.workPackageName,
        plannedMH: p.plannedMH,
        unitPricePerMH: p.unitPricePerMH,
        contractStatus: p.contractStatus,
        extraCost:
          p.additionalOutsourcingCost +
          p.additionalLicenseCost +
          p.additionalHiringCost +
          p.additionalOtherOpCost,
        pmName: p.pmName,
        periodLabel: p.periodLabel,
      })),
      [
        { key: 'projectCode', header: '프로젝트 코드' },
        { key: 'category', header: '구분(P1/P2/P3)' },
        { key: 'companyName', header: '대상 계열사' },
        { key: 'name', header: '프로젝트명' },
        { key: 'workPackageName', header: 'Work Package' },
        { key: 'plannedMH', header: '계획 공수(MH)' },
        { key: 'unitPricePerMH', header: 'MH 단가(원)' },
        { key: 'contractStatus', header: '계약 상태' },
        { key: 'extraCost', header: '추가 증분원가(원)' },
        { key: 'pmName', header: '담당 PM' },
        { key: 'periodLabel', header: '수행 기간' },
      ]
    );
    downloadTextFile('01_05_프로젝트_Master.csv', csv);
    notify('프로젝트 Master CSV를 내보냈습니다.', 'success');
  };

  const categoryLabel = (cat: ProjectMasterItem['category']) =>
    cat === 'P1' ? 'P1 · 기존 SM 확장' : cat === 'P2' ? 'P2 · 신규 SI 사업' : 'P3 · 신규 AX 서비스';

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">
            01.05 신규 프로젝트 Master (P1 · P2 · P3 유상업무 수요 기준)
          </h1>
          <p className="text-[11.5px] text-[#4E607A]">
            AI 순절감 인력을 재배치할 기존 SM 확장(P1), 신규 SI 프로젝트(P2), 신규 AX 서비스(P3) 기준정보를 관리합니다. 추가 원가는 비-AI 원가만 반영하며(V08) 05.06 인력별 프로젝트 재배치와 자동 연계됩니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>신규 프로젝트 등록</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMenu('05.06')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium bg-[#F3F7FC] hover:bg-[#E2ECF8] text-[#00338D] border border-[#B8CDE8] rounded-[2px]"
          >
            <span>05.06 시뮬레이션 연계</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#DCE4EE]">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">등록 프로젝트 / 확정 건수</div>
          <div className="text-[14px] font-bold text-[#0F1E36] tabular-nums">
            {summary.totalCount}건 <span className="text-[#0E7C47] font-semibold">(확정 {summary.confirmedCount}건)</span>
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">총 수요 공수 / 확정 수요(MH)</div>
          <div className="text-[14px] font-bold text-[#00338D] tabular-nums">
            {formatMH(summary.totalPlannedMH)} / {formatMH(summary.confirmedMH)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">확정 프로젝트 월 예상 매출</div>
          <div className="text-[14px] font-bold text-[#001D4A] tabular-nums">
            {formatCurrency(summary.confirmedRevenue, unit, true)}
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">현 시나리오({activeScenario.id}) 연계 수</div>
          <div className="text-[14px] font-bold text-[#0F1E36] tabular-nums">
            {linkedProjectIds.size}건 연계 중
          </div>
        </div>
      </div>

      {/* Filter Bar + Table */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(['ALL', 'P1', 'P2', 'P3'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-2.5 py-1 text-[11.5px] rounded-[2px] border whitespace-nowrap ${
                  categoryFilter === cat
                    ? 'bg-[#00338D] text-white border-[#00338D] font-semibold'
                    : 'bg-white text-[#24344D] border-[#B8C4D4] hover:bg-[#EEF2F7]'
                }`}
              >
                {cat === 'ALL'
                  ? '전체'
                  : cat === 'P1'
                    ? 'P1 · 기존 SM 확장'
                    : cat === 'P2'
                      ? 'P2 · 신규 SI 사업'
                      : 'P3 · 신규 AX 서비스'}
              </button>
            ))}
          </div>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-[#4E607A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="프로젝트 코드, 명칭, WP 검색..."
              className="w-full pl-8 pr-2.5 py-1 text-[11.5px] bg-white border border-[#B8C4D4] rounded-[2px]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF] text-[#0F1E36]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">프로젝트 코드</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">수익 구분</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">계열사</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">프로젝트명 / Work Package</th>
                <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">계약 상태</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">계획 공수</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">MH 단가</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">예상 매출</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">추가 증분원가</th>
                <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">05.06 연계</th>
                <th className="px-2.5 py-2 text-center">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {filteredProjects.map((p) => {
                const compName = db.companies.find((c) => c.id === p.companyId)?.name || p.companyId;
                const extraCost =
                  p.additionalOutsourcingCost +
                  p.additionalLicenseCost +
                  p.additionalHiringCost +
                  p.additionalOtherOpCost;
                const isLinked = linkedProjectIds.has(p.id);
                return (
                  <tr key={p.id} className="hover:bg-[#F3F7FC]">
                    <td className="px-2.5 py-2 font-mono text-[11px] border-r border-[#ECF1F7]">{p.projectCode}</td>
                    <td className="px-2.5 py-2 font-semibold text-[#00338D] border-r border-[#ECF1F7] whitespace-nowrap">
                      {categoryLabel(p.category)}
                    </td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] whitespace-nowrap">{compName}</td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] min-w-[240px]">
                      <div className="font-semibold text-[#0F1E36]">{p.name}</div>
                      <div className="text-[10.5px] text-[#4E607A]">
                        {p.workPackageName} · PM: {p.pmName} ({p.periodLabel})
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-center border-r border-[#ECF1F7]">
                      <span
                        className={`font-semibold ${
                          p.contractStatus === '확정'
                            ? 'text-[#0E7C47]'
                            : p.contractStatus === '협의중'
                              ? 'text-[#C86A00]'
                              : 'text-[#4E607A]'
                        }`}
                      >
                        {p.contractStatus}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7] font-semibold">
                      {formatMH(p.plannedMH)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {p.unitPricePerMH.toLocaleString()}원
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7] font-semibold text-[#001D4A]">
                      {formatCurrency(p.plannedMH * p.unitPricePerMH, unit)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7] text-[#C86A00]">
                      {formatCurrency(extraCost, unit)}
                    </td>
                    <td className="px-2.5 py-2 text-center border-r border-[#ECF1F7] font-medium">
                      {isLinked ? (
                        <span className="text-[#00338D] font-semibold">연계됨</span>
                      ) : (
                        <span className="text-[#7A8CA3]">대기</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        title="수정"
                        className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px] mr-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteProjectMaster(p.id)}
                        title="삭제"
                        className="p-1 text-[#7A8CA3] hover:text-[#B81D24] rounded-[2px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filteredProjects.length === 0 && (
                <tr>
                  <td colSpan={11} className="px-4 py-8 text-center text-[#4E607A]">
                    조건에 해당하는 프로젝트가 없습니다. 신규 프로젝트를 등록해 주세요.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      <Modal
        open={modalOpen}
        title={isNew ? '신규 프로젝트 Master 등록' : '프로젝트 Master 수정'}
        subtitle={`단위 기준: ${getUnitLabel(unit)} · 저장 후 05.06 유상수요 추가 모달에서 바로 연계할 수 있습니다.`}
        onClose={() => setModalOpen(false)}
        widthClass="max-w-2xl"
      >
        {editing && (
          <form onSubmit={handleSave} className="space-y-3 text-[12px]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">프로젝트 코드</span>
                <input
                  type="text"
                  value={editing.projectCode}
                  onChange={(e) => setEditing({ ...editing, projectCode: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">수익 구분 (P1/P2/P3)</span>
                <select
                  value={editing.category}
                  onChange={(e) =>
                    setEditing({ ...editing, category: e.target.value as 'P1' | 'P2' | 'P3' })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                >
                  <option value="P1">P1 · 기존 SM 서비스 확장</option>
                  <option value="P2">P2 · 신규 SI 프로젝트</option>
                  <option value="P3">P3 · 신규 AX 서비스</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">대상 계열사</span>
                <select
                  value={editing.companyId}
                  onChange={(e) => setEditing({ ...editing, companyId: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                >
                  {companyOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">프로젝트명</span>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">Work Package (세부 수행단위)</span>
                <input
                  type="text"
                  value={editing.workPackageName}
                  onChange={(e) => setEditing({ ...editing, workPackageName: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">계약 상태</span>
                <select
                  value={editing.contractStatus}
                  onChange={(e) =>
                    setEditing({ ...editing, contractStatus: e.target.value as ProjectContractStatus })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                >
                  <option value="확정">확정 (청구 인정)</option>
                  <option value="협의중">협의중 (미확정)</option>
                  <option value="제안">제안 (미확정)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">계획 공수 (MH)</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={editing.plannedMH}
                  onChange={(e) => setEditing({ ...editing, plannedMH: Math.max(0, Number(e.target.value)) })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums text-right"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">MH 단가 (원)</span>
                <input
                  type="number"
                  min={0}
                  step={1000}
                  value={editing.unitPricePerMH}
                  onChange={(e) =>
                    setEditing({ ...editing, unitPricePerMH: Math.max(0, Number(e.target.value)) })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums text-right"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">담당 PM</span>
                <input
                  type="text"
                  value={editing.pmName}
                  onChange={(e) => setEditing({ ...editing, pmName: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">추가 외주비 (원)</span>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={editing.additionalOutsourcingCost}
                  onChange={(e) =>
                    setEditing({ ...editing, additionalOutsourcingCost: Math.max(0, Number(e.target.value)) })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums text-right"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">추가 라이선스비 (원)</span>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={editing.additionalLicenseCost}
                  onChange={(e) =>
                    setEditing({ ...editing, additionalLicenseCost: Math.max(0, Number(e.target.value)) })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums text-right"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">추가 채용비 (원)</span>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={editing.additionalHiringCost}
                  onChange={(e) =>
                    setEditing({ ...editing, additionalHiringCost: Math.max(0, Number(e.target.value)) })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums text-right"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">기타 운영비 (원)</span>
                <input
                  type="number"
                  min={0}
                  step={50000}
                  value={editing.additionalOtherOpCost}
                  onChange={(e) =>
                    setEditing({ ...editing, additionalOtherOpCost: Math.max(0, Number(e.target.value)) })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums text-right"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">필요 인력 역량 및 조건</span>
                <input
                  type="text"
                  value={editing.requiredSkillNote}
                  onChange={(e) => setEditing({ ...editing, requiredSkillNote: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">수행 기간</span>
                <input
                  type="text"
                  value={editing.periodLabel}
                  onChange={(e) => setEditing({ ...editing, periodLabel: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E4EBF3]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 bg-[#00338D] hover:bg-[#00256B] text-white font-medium rounded-[2px]"
              >
                저장
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 01.06 ITSM 전후 실측 이력 Master (T · Q 동일 SR 매핑 실측 근거)
// ==========================================
export const ItsmBeforeAfterMasterView: React.FC = () => {
  const {
    db,
    filters,
    upsertItsmMeasurement,
    deleteItsmMeasurement,
    setActiveMenu,
    notify,
  } = useSimulator();

  const [typeFilter, setTypeFilter] = useState<'ALL' | 'T' | 'Q'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(db.itsmMeasurements[0]?.id ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [isNew, setIsNew] = useState(false);
  const [editing, setEditing] = useState<ItsmMeasurementRecord | null>(null);

  const unit = filters.unit;
  const pilotCompanies = db.companies.filter((c) => c.isPilot);
  const companyOptions = pilotCompanies.length > 0 ? pilotCompanies : db.companies.slice(0, 10);

  const filteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return db.itsmMeasurements.filter((r) => {
      if (filters.companyId !== 'ALL' && r.companyId !== filters.companyId) return false;
      if (typeFilter !== 'ALL' && r.benefitType !== typeFilter) return false;
      if (
        q &&
        !r.pairCode.toLowerCase().includes(q) &&
        !r.affiliateRole.toLowerCase().includes(q) &&
        !r.taskOrIncidentCategory.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [db.itsmMeasurements, filters.companyId, typeFilter, searchQuery]);

  const selectedRecord =
    filteredRecords.find((r) => r.id === selectedId) || filteredRecords[0] || null;

  const computeRecordSavedMH = (r: ItsmMeasurementRecord) => {
    if (r.dataStatus === '데이터 미확보') return 0;
    if (r.benefitType === 'Q' && r.measurementMode === 'perIncident') {
      return Math.max(0, r.hoursReducedPerIncident) * Math.max(0, r.monthlyCount) * Math.max(1, r.responderCount);
    }
    return Math.max(0, r.beforeValue - r.afterValue);
  };

  const totals = useMemo(() => {
    let tMH = 0;
    let tValue = 0;
    let qMH = 0;
    let qValue = 0;
    let sampleCount = 0;
    for (const r of filteredRecords) {
      const mh = computeRecordSavedMH(r);
      const { derivedHourlyWage } = resolveItsmHandlerWage(r);
      const val = mh * derivedHourlyWage;
      sampleCount += r.samplePairs.length;
      if (r.benefitType === 'T') {
        tMH += mh;
        tValue += val;
      } else {
        qMH += mh;
        qValue += val;
      }
    }
    return { tMH, tValue, qMH, qValue, sampleCount };
  }, [filteredRecords]);

  const openNew = () => {
    const defaultComp =
      filters.companyId !== 'ALL' ? filters.companyId : companyOptions[0]?.id || 'SEAH-BSTH';
    const sys = db.systems.find((s) => s.companyId === defaultComp) || db.systems[0];
    const nextIdx = db.itsmMeasurements.length + 1;
    setEditing({
      id: `ITSM-NEW-${String(nextIdx).padStart(2, '0')}`,
      pairCode: `SR-PAIR-${String(nextIdx).padStart(2, '0')}`,
      companyId: defaultComp,
      systemId: sys?.id || 'SYS-BSTH-MES',
      activityId: 'ACT-11',
      benefitType: typeFilter === 'Q' ? 'Q' : 'T',
      affiliateRole: '계열사 현업 담당자',
      taskOrIncidentCategory: '동일 SR 매핑 검수·확인 업무',
      measurementMode: typeFilter === 'Q' ? 'perIncident' : 'monthlyHours',
      monthlyCount: 15,
      beforeValue: 30,
      afterValue: 14,
      hoursReducedPerIncident: 1.0,
      responderCount: 1,
      hourlyWage: 50000,
      dataStatus: '실측',
      measuredPeriod: '2026-09(전) vs 2026-12(후)',
      mappingRuleNote: '동일 시스템·업무유형 SR 전후 매핑 실측',
      samplePairs: [
        {
          id: `SMP-NEW-${Date.now()}`,
          srTitle: '표준 비교 SR 샘플',
          beforeTicketId: 'SR-2026-09-0901',
          beforeDate: '2026-09-15',
          beforeMH: 2.0,
          afterTicketId: 'SR-2026-12-0901',
          afterDate: '2026-12-15',
          afterMH: 0.9,
          handlerName: '김담당 과장',
          handlerGrade: '고급',
          handlerHourlyWage: 50000,
          note: 'AI 적용 후 현업 확인·검수 공수 절감 실측',
        },
      ],
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const openEdit = (rec: ItsmMeasurementRecord) => {
    setEditing({
      ...rec,
      samplePairs: rec.samplePairs.map((s) => ({ ...s })),
    });
    setIsNew(false);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.pairCode.trim() || !editing.affiliateRole.trim()) {
      notify('매핑 코드와 계열사 담당 역할을 입력해 주세요.', 'error');
      return;
    }
    upsertItsmMeasurement(editing, isNew);
    setSelectedId(editing.id);
    setModalOpen(false);
  };

  const addSamplePairToSelected = () => {
    if (!selectedRecord) return;
    const newSample: ItsmMeasurementSample = {
      id: `SMP-${Date.now()}`,
      srTitle: '추가 매핑 비교 SR 티켓',
      beforeTicketId: `SR-2026-09-${String(selectedRecord.samplePairs.length + 510)}`,
      beforeDate: '2026-09-20',
      beforeMH: 2.0,
      afterTicketId: `SR-2026-12-${String(selectedRecord.samplePairs.length + 610)}`,
      afterDate: '2026-12-18',
      afterMH: 0.9,
      handlerName: '신규 SR 처리자',
      handlerGrade: '중급',
      handlerHourlyWage: resolveItsmHandlerWage(selectedRecord).derivedHourlyWage || 48000,
      note: '동일 SR 유형 매핑 비교',
    };
    upsertItsmMeasurement(
      {
        ...selectedRecord,
        samplePairs: [...selectedRecord.samplePairs, newSample],
      },
      false
    );
  };

  const updateSamplePairOnSelected = (sampleId: string, patch: Partial<ItsmMeasurementSample>) => {
    if (!selectedRecord) return;
    upsertItsmMeasurement(
      {
        ...selectedRecord,
        samplePairs: selectedRecord.samplePairs.map((sp) =>
          sp.id === sampleId ? { ...sp, ...patch } : sp
        ),
      },
      false
    );
  };

  const deleteSamplePairFromSelected = (sampleId: string) => {
    if (!selectedRecord) return;
    upsertItsmMeasurement(
      {
        ...selectedRecord,
        samplePairs: selectedRecord.samplePairs.filter((s) => s.id !== sampleId),
      },
      false
    );
  };

  const handleExportCsv = () => {
    const csv = arrayToCsv(
      filteredRecords.map((r) => {
        const savedMH = computeRecordSavedMH(r);
        const handlerInfo = resolveItsmHandlerWage(r);
        return {
          pairCode: r.pairCode,
          benefitType: r.benefitType === 'T' ? 'T(업무시간)' : 'Q(장애대응)',
          companyName: db.companies.find((c) => c.id === r.companyId)?.name || r.companyId,
          affiliateRole: r.affiliateRole,
          category: r.taskOrIncidentCategory,
          beforeValue: r.beforeValue,
          afterValue: r.afterValue,
          savedMH,
          handlerMappingSummary: handlerInfo.handlerMappingSummary || '-',
          hourlyWage: handlerInfo.derivedHourlyWage,
          valueAmount: savedMH * handlerInfo.derivedHourlyWage,
          dataStatus: r.dataStatus,
          measuredPeriod: r.measuredPeriod,
        };
      }),
      [
        { key: 'pairCode', header: 'SR 매핑 코드' },
        { key: 'benefitType', header: '효익 구분(T/Q)' },
        { key: 'companyName', header: '계열사' },
        { key: 'affiliateRole', header: '계열사 담당 역할' },
        { key: 'category', header: '대상 업무/장애유형' },
        { key: 'beforeValue', header: '적용 전(시간/MH)' },
        { key: 'afterValue', header: '적용 후(시간/MH)' },
        { key: 'savedMH', header: '절감 공수(MH)' },
        { key: 'handlerMappingSummary', header: '매핑 SR 처리자' },
        { key: 'hourlyWage', header: '처리자 시간당 인건비(원)' },
        { key: 'valueAmount', header: '환산 가치(원)' },
        { key: 'dataStatus', header: '데이터 상태' },
        { key: 'measuredPeriod', header: '실측 비교기간' },
      ]
    );
    downloadTextFile('01_06_ITSM_전후실측이력_Master.csv', csv);
    notify('ITSM 전후 실측 이력 CSV를 내보냈습니다.', 'success');
  };

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">
            01.06 ITSM 전후 실측 이력 Master (운영성과·품질 추적 전용)
          </h1>
          <p className="text-[11.5px] text-[#4E607A]">
            동일한 유형의 ITSM SR·장애 티켓을 AI 적용 전·후로 매핑하여 운영 성과 및 품질 개선 실측 이력을 관리합니다. (AI 비용 회수·분담 산정과는 분리 관리)
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>실측 매핑 이력 추가</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveMenu('05.06')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] font-medium bg-[#F3F7FC] hover:bg-[#E2ECF8] text-[#00338D] border border-[#B8CDE8] rounded-[2px]"
          >
            <span>05.06 시뮬레이션 보기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-[#DCE4EE]">
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">등록 실측 매핑 그룹 / SR 비교쌍</div>
          <div className="text-[14px] font-bold text-[#0F1E36] tabular-nums">
            {filteredRecords.length}개 그룹 ({totals.sampleCount}건 비교 티켓)
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">T · 계열사 업무시간 절감 실측</div>
          <div className="text-[14px] font-bold text-[#00338D] tabular-nums">
            {formatMH(totals.tMH)} ({formatCurrency(totals.tValue, unit)})
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">Q · 계열사 장애대응 절감 실측</div>
          <div className="text-[14px] font-bold text-[#001D4A] tabular-nums">
            {formatMH(totals.qMH)} ({formatCurrency(totals.qValue, unit)})
          </div>
        </div>
        <div className="px-3.5 py-2.5">
          <div className="text-[11px] text-[#4E607A]">계열사 총 환산가치 (T + Q)</div>
          <div className="text-[14px] font-bold text-[#0E7C47] tabular-nums">
            {formatCurrency(totals.tValue + totals.qValue, unit, true)}
          </div>
        </div>
      </div>

      {/* Master List */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {(['ALL', 'T', 'Q'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 text-[11.5px] rounded-[2px] border whitespace-nowrap ${
                  typeFilter === t
                    ? 'bg-[#00338D] text-white border-[#00338D] font-semibold'
                    : 'bg-white text-[#24344D] border-[#B8C4D4] hover:bg-[#EEF2F7]'
                }`}
              >
                {t === 'ALL' ? '전체' : t === 'T' ? 'T · 일반업무 시간절감' : 'Q · 장애대응 공수절감'}
              </button>
            ))}
          </div>
          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-[#4E607A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="매핑 코드, 계열사 담당자, 업무 검색..."
              className="w-full pl-8 pr-2.5 py-1 text-[11.5px] bg-white border border-[#B8C4D4] rounded-[2px]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF] text-[#0F1E36]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">매핑 코드</th>
                <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">구분</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">계열사</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">계열사 담당 역할 · 대상 업무</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">비교 기간</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">적용 전</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">적용 후</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">월 절감 M/H</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">처리자 시간당 인건비</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">환산 가치</th>
                <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">매핑 SR쌍</th>
                <th className="px-2.5 py-2 text-center">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {filteredRecords.map((r) => {
                const isSel = selectedRecord?.id === r.id;
                const savedMH = computeRecordSavedMH(r);
                const handlerInfo = resolveItsmHandlerWage(r);
                const compName = db.companies.find((c) => c.id === r.companyId)?.name || r.companyId;
                return (
                  <tr
                    key={r.id}
                    onClick={() => setSelectedId(r.id)}
                    className={`cursor-pointer ${isSel ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'}`}
                  >
                    <td className="px-2.5 py-2 font-mono text-[11px] border-r border-[#ECF1F7]">{r.pairCode}</td>
                    <td className="px-2.5 py-2 text-center font-semibold border-r border-[#ECF1F7]">
                      <span className={r.benefitType === 'T' ? 'text-[#00338D]' : 'text-[#001D4A]'}>
                        {r.benefitType === 'T' ? 'T (업무)' : 'Q (장애)'}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] whitespace-nowrap">{compName}</td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] min-w-[240px]">
                      <div className="font-semibold text-[#0F1E36]">{r.affiliateRole}</div>
                      <div className="text-[10.5px] text-[#4E607A]">{r.taskOrIncidentCategory}</div>
                    </td>
                    <td className="px-2.5 py-2 text-[11px] text-[#4E607A] border-r border-[#ECF1F7]">
                      <div>{r.measuredPeriod}</div>
                      <div className={r.dataStatus === '실측' ? 'text-[#0E7C47] font-medium' : 'text-[#00338D]'}>
                        {r.dataStatus}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {r.measurementMode === 'perIncident'
                        ? `${r.monthlyCount}건×${r.responderCount}명`
                        : formatMH(r.beforeValue)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {r.measurementMode === 'perIncident'
                        ? `건당 -${r.hoursReducedPerIncident}h`
                        : formatMH(r.afterValue)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums font-bold text-[#00338D] border-r border-[#ECF1F7]">
                      {formatMH(savedMH)}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      <div className="font-semibold text-[#0F1E36]">
                        {formatCurrency(handlerInfo.derivedHourlyWage, unit)}
                      </div>
                      <div className="text-[10px] text-[#4E607A]">
                        {handlerInfo.isHandlerWageMapped
                          ? `${handlerInfo.handlerMappingSummary} (${handlerInfo.matchedHandlerCount}명)`
                          : '기본 단가'}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums font-bold text-[#0E7C47] border-r border-[#ECF1F7]">
                      {formatCurrency(savedMH * handlerInfo.derivedHourlyWage, unit)}
                    </td>
                    <td className="px-2.5 py-2 text-center tabular-nums border-r border-[#ECF1F7]">
                      {r.samplePairs.length}쌍
                    </td>
                    <td className="px-2.5 py-2 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => openEdit(r)}
                        title="수정"
                        className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px] mr-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteItsmMeasurement(r.id)}
                        title="삭제"
                        className="p-1 text-[#7A8CA3] hover:text-[#B81D24] rounded-[2px]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Record Detail: Matched Before vs After SR Tickets */}
      {selectedRecord && (() => {
        const selectedHandlerInfo = resolveItsmHandlerWage(selectedRecord);
        return (
          <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
            <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[12.5px] font-semibold text-[#001D4A]">
                  동일 SR 매핑 전·후 실측 상세 이력: [{selectedRecord.pairCode}] {selectedRecord.taskOrIncidentCategory}
                </h2>
                <p className="text-[11px] text-[#4E607A]">
                  {selectedRecord.mappingRuleNote} ·{' '}
                  <strong className="text-[#00338D]">
                    매핑 처리자 기준 가중평균 시간당 인건비 = {formatCurrency(selectedHandlerInfo.derivedHourlyWage, unit)}/h
                  </strong>
                  {selectedHandlerInfo.isHandlerWageMapped && (
                    <span className="ml-1">(05.06 3-A 자동 연계)</span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={addSamplePairToSelected}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#00338D] text-white rounded-[2px]"
              >
                <Plus className="w-3 h-3" />
                <span>비교 SR 티켓 쌍 추가</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[11.5px]">
                <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
                  <tr>
                    <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">동일 SR 작업·장애 제목</th>
                    <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">AI 적용 전 티켓 (일자)</th>
                    <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">적용 전 공수</th>
                    <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">AI 적용 후 티켓 (일자)</th>
                    <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">적용 후 공수</th>
                    <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">절감 MH 차이</th>
                    <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">SR 처리자</th>
                    <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">등급</th>
                    <th className="px-2.5 py-1.5 text-right border-r border-[#DCE4EE]">처리자 시간당 인건비(원)</th>
                    <th className="px-2.5 py-1.5 text-left border-r border-[#DCE4EE]">실측 근거 비고</th>
                    <th className="px-2.5 py-1.5 text-center">삭제</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EBF3]">
                  {selectedRecord.samplePairs.map((sp) => (
                    <tr key={sp.id} className="hover:bg-[#F3F7FC]">
                      <td className="px-2.5 py-1.5 font-medium text-[#0F1E36] border-r border-[#ECF1F7] min-w-[200px]">
                        {sp.srTitle}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-[11px] border-r border-[#ECF1F7] whitespace-nowrap">
                        {sp.beforeTicketId} <span className="text-[#4E607A]">({sp.beforeDate})</span>
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">
                        {formatMH(sp.beforeMH)}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-[11px] border-r border-[#ECF1F7] text-[#00338D] whitespace-nowrap">
                        {sp.afterTicketId} <span className="text-[#4E607A]">({sp.afterDate})</span>
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums border-r border-[#ECF1F7] text-[#00338D]">
                        {formatMH(sp.afterMH)}
                      </td>
                      <td className="px-2.5 py-1.5 text-right tabular-nums font-bold text-[#0E7C47] border-r border-[#ECF1F7]">
                        -{formatMH(Math.max(0, sp.beforeMH - sp.afterMH))}
                      </td>
                      <td className="px-2 py-1.5 border-r border-[#ECF1F7]">
                        <input
                          type="text"
                          value={sp.handlerName ?? ''}
                          aria-label={`${sp.id} SR 처리자`}
                          placeholder="처리자명"
                          onChange={(e) => updateSamplePairOnSelected(sp.id, { handlerName: e.target.value })}
                          className="w-28 px-1.5 py-0.5 border border-[#DCE4EE] focus:border-[#00338D] rounded-[2px] bg-white text-[11px]"
                        />
                      </td>
                      <td className="px-2 py-1.5 border-r border-[#ECF1F7]">
                        <select
                          value={sp.handlerGrade ?? '중급'}
                          aria-label={`${sp.id} 처리자 등급`}
                          onChange={(e) => updateSamplePairOnSelected(sp.id, { handlerGrade: e.target.value })}
                          className="px-1.5 py-0.5 border border-[#DCE4EE] rounded-[2px] bg-white text-[11px]"
                        >
                          <option value="특급">특급</option>
                          <option value="고급">고급</option>
                          <option value="중급">중급</option>
                          <option value="초급">초급</option>
                        </select>
                      </td>
                      <td className="px-2 py-1.5 text-right border-r border-[#ECF1F7]">
                        <input
                          type="number"
                          min={0}
                          step={1000}
                          aria-label={`${sp.id} 처리자 시간당 인건비`}
                          value={sp.handlerHourlyWage ?? selectedRecord.hourlyWage}
                          onChange={(e) =>
                            updateSamplePairOnSelected(sp.id, {
                              handlerHourlyWage: Math.max(0, Number(e.target.value)),
                            })
                          }
                          className="w-24 text-right px-1.5 py-0.5 border border-[#B8C4D4] focus:border-[#00338D] rounded-[2px] bg-white tabular-nums font-semibold text-[#001D4A]"
                        />
                      </td>
                      <td className="px-2.5 py-1.5 text-[#4E607A] border-r border-[#ECF1F7]">{sp.note}</td>
                      <td className="px-2.5 py-1.5 text-center">
                        <button
                          type="button"
                          onClick={() => deleteSamplePairFromSelected(sp.id)}
                          className="p-1 text-[#7A8CA3] hover:text-[#B81D24]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Edit Modal */}
      <Modal
        open={modalOpen}
        title={isNew ? 'ITSM 전후 실측 이력 등록' : 'ITSM 전후 실측 이력 수정'}
        subtitle="저장 시 05.06 계열사 효익(T·Q) 자동 연계 항목에 즉시 반영됩니다."
        onClose={() => setModalOpen(false)}
        widthClass="max-w-2xl"
      >
        {editing && (
          <form onSubmit={handleSave} className="space-y-3 text-[12px]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">SR 매핑 코드</span>
                <input
                  type="text"
                  value={editing.pairCode}
                  onChange={(e) => setEditing({ ...editing, pairCode: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] font-mono"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">효익 구분</span>
                <select
                  value={editing.benefitType}
                  onChange={(e) => {
                    const bType = e.target.value as 'T' | 'Q';
                    setEditing({
                      ...editing,
                      benefitType: bType,
                      measurementMode: bType === 'T' ? 'monthlyHours' : 'perIncident',
                    });
                  }}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                >
                  <option value="T">T · 일반업무 시간절감</option>
                  <option value="Q">Q · 장애 대응공수 절감</option>
                </select>
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">계열사</span>
                <select
                  value={editing.companyId}
                  onChange={(e) => setEditing({ ...editing, companyId: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                >
                  {companyOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">계열사 담당 역할</span>
                <input
                  type="text"
                  value={editing.affiliateRole}
                  onChange={(e) => setEditing({ ...editing, affiliateRole: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">대상 업무·장애유형</span>
                <input
                  type="text"
                  value={editing.taskOrIncidentCategory}
                  onChange={(e) => setEditing({ ...editing, taskOrIncidentCategory: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
            </div>

            {editing.benefitType === 'Q' && (
              <label className="block">
                <span className="text-[#4E607A] font-medium">Q 산정 방식</span>
                <select
                  value={editing.measurementMode}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      measurementMode: e.target.value as 'perIncident' | 'directTotalMH',
                    })
                  }
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                >
                  <option value="perIncident">건당 감소 × 월 장애 건수 × 대응인원</option>
                  <option value="directTotalMH">적용 전·후 총 대응 M/H 차이 직접 입력</option>
                </select>
              </label>
            )}

            {editing.benefitType === 'Q' && editing.measurementMode === 'perIncident' ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="block">
                  <span className="text-[#4E607A] font-medium">건당 감소(h)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={editing.hoursReducedPerIncident}
                    onChange={(e) =>
                      setEditing({ ...editing, hoursReducedPerIncident: Math.max(0, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[#4E607A] font-medium">월 장애 건수</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={editing.monthlyCount}
                    onChange={(e) =>
                      setEditing({ ...editing, monthlyCount: Math.max(0, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[#4E607A] font-medium">대응 인원(명)</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={editing.responderCount}
                    onChange={(e) =>
                      setEditing({ ...editing, responderCount: Math.max(1, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[#4E607A] font-medium">시간당 인건비(원)</span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={editing.hourlyWage}
                    onChange={(e) =>
                      setEditing({ ...editing, hourlyWage: Math.max(0, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="block">
                  <span className="text-[#4E607A] font-medium">적용 전 (시간/MH)</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={editing.beforeValue}
                    onChange={(e) =>
                      setEditing({ ...editing, beforeValue: Math.max(0, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[#4E607A] font-medium">적용 후 (시간/MH)</span>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={editing.afterValue}
                    onChange={(e) =>
                      setEditing({ ...editing, afterValue: Math.max(0, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[#4E607A] font-medium">시간당 인건비(원)</span>
                  <input
                    type="number"
                    min={0}
                    step={1000}
                    value={editing.hourlyWage}
                    onChange={(e) =>
                      setEditing({ ...editing, hourlyWage: Math.max(0, Number(e.target.value)) })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] text-right tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-[#4E607A] font-medium">데이터 상태</span>
                  <select
                    value={editing.dataStatus}
                    onChange={(e) =>
                      setEditing({ ...editing, dataStatus: e.target.value as DataMeasurementStatus })
                    }
                    className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
                  >
                    <option value="실측">실측</option>
                    <option value="시뮬레이션 가정">시뮬레이션 가정</option>
                    <option value="데이터 미확보">데이터 미확보</option>
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="block">
                <span className="text-[#4E607A] font-medium">실측 비교 기간</span>
                <input
                  type="text"
                  value={editing.measuredPeriod}
                  onChange={(e) => setEditing({ ...editing, measuredPeriod: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
              <label className="block">
                <span className="text-[#4E607A] font-medium">동일 SR 매핑 기준 메모</span>
                <input
                  type="text"
                  value={editing.mappingRuleNote}
                  onChange={(e) => setEditing({ ...editing, mappingRuleNote: e.target.value })}
                  className="mt-1 w-full px-2 py-1.5 border border-[#B8C4D4] rounded-[2px]"
                />
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E4EBF3]">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-3 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 bg-[#00338D] hover:bg-[#00256B] text-white font-medium rounded-[2px]"
              >
                저장
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
