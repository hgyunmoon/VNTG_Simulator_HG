import React, { useMemo, useRef, useState } from 'react';
import { Download, Edit3, Folder, FolderOpen, Plus, Trash2, Upload } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import { arrayToCsv, downloadTextFile, parseCsv } from '../../engine/csvUtils';
import { getMeasurementBasisUnit } from '../../engine/aiBenefitEngine';
import {
  Activity,
  ActivityMeasurementUnit,
  AiCostClassification,
  AllocationDriverType,
  Company,
  CostElement,
  GradeRate,
  ManagedSystem,
  SLALevelName,
  SystemType,
  TechGrade,
  WorkDomainId,
} from '../../types/domain';
import { formatCurrency, formatPercent, getUnitLabel } from '../../utils/formatters';
import { ColumnDef, DataTable } from '../common/DataTable';
import { MasterOnlyNotice } from '../common/MasterOnlyNotice';
import { Modal } from '../common/Modal';

// ==========================================
// 01.01 계열사 Master
// ==========================================
export const CompanyMasterView: React.FC = () => {
  const { db, filters, setFilters, upsertCompany, deleteCompany, notify } = useSimulator();
  const [selectedId, setSelectedId] = useState<string | null>(db.companies[0]?.id ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Company | null>(null);
  const [isNew, setIsNew] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const visibleCompanies = useMemo(() => {
    const sorted = [...db.companies].sort((a, b) => {
      if (a.isPilot && !b.isPilot) return -1;
      if (!a.isPilot && b.isPilot) return 1;
      if (a.isPilot && b.isPilot) return (a.pilotOrder ?? 99) - (b.pilotOrder ?? 99);
      return a.name.localeCompare(b.name, 'ko');
    });
    return filters.companyId === 'ALL'
      ? sorted
      : sorted.filter((c) => c.id === filters.companyId);
  }, [db.companies, filters.companyId]);

  const selectedCompany =
    (filters.companyId !== 'ALL'
      ? visibleCompanies.find((c) => c.id === filters.companyId)
      : visibleCompanies.find((c) => c.id === selectedId)) ||
    visibleCompanies[0] ||
    null;

  const openNew = () => {
    const nextIdx = db.companies.length + 1;
    setEditing({
      id: `SEAH-NEW-${String(nextIdx).padStart(2, '0')}`,
      name: '',
      industryType: '',
      groupSector: '',
      siteNames: '',
      siteCount: 1,
      userCount: 300,
      systemCount: 0,
      department: 'IT운영팀',
      contractStartDate: `${filters.year}-01-01`,
      contractEndDate: `${filters.year}-12-31`,
      isActive: true,
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const openEdit = (comp: Company) => {
    setEditing({ ...comp });
    setIsNew(false);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id.trim() || !editing.name.trim()) {
      notify('Company ID와 계열사명을 입력해 주세요.', 'error');
      return;
    }
    if (editing.siteCount < 0 || editing.userCount < 0) {
      notify('사업장 수 및 사용자 수는 0 이상이어야 합니다.', 'error');
      return;
    }
    upsertCompany(editing, isNew);
    setSelectedId(editing.id);
    setModalOpen(false);
  };

  const handleCsvExport = () => {
    const csv = arrayToCsv(
      db.companies.map((c) => ({ ...c, activeText: c.isActive ? 'Y' : 'N' })),
      [
        { key: 'id', header: 'Company ID' },
        { key: 'name', header: '계열사명' },
        { key: 'industryType', header: '산업 유형' },
        { key: 'siteNames', header: '사업장명' },
        { key: 'siteCount', header: '사업장 수' },
        { key: 'userCount', header: '사용자 수' },
        { key: 'systemCount', header: '운영 시스템 수' },
        { key: 'department', header: '담당 조직' },
        { key: 'contractStartDate', header: '계약 시작일' },
        { key: 'contractEndDate', header: '계약 종료일' },
        { key: 'activeText', header: '사용 여부' },
      ]
    );
    downloadTextFile('01_01_계열사_Master.csv', csv);
    notify('계열사 Master CSV를 내보냈습니다.', 'success');
  };

  const handleCsvImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const { rows } = parseCsv(String(reader.result || ''));
      let count = 0;
      rows.forEach((r) => {
        const id = r['Company ID'] || r['id'];
        const name = r['계열사명'] || r['name'];
        if (!id || !name) return;
        const exists = db.companies.some((c) => c.id === id);
        upsertCompany(
          {
            id,
            name,
            industryType: r['산업 유형'] || '제조',
            siteNames: r['사업장명'] || '-',
            siteCount: Math.max(1, Number(r['사업장 수']) || 1),
            userCount: Math.max(0, Number(r['사용자 수']) || 100),
            systemCount: Math.max(0, Number(r['운영 시스템 수']) || 1),
            department: r['담당 조직'] || 'IT운영팀',
            contractStartDate: r['계약 시작일'] || '2026-01-01',
            contractEndDate: r['계약 종료일'] || '2026-12-31',
            isActive: (r['사용 여부'] || 'Y').toUpperCase() !== 'N',
          },
          !exists
        );
        count++;
      });
      notify(`CSV에서 계열사 ${count}건이 반영되었습니다.`, 'success');
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const columns: ColumnDef<Company>[] = [
    { key: 'id', header: 'Company ID', sortable: true, sortValue: (r) => r.id, render: (r) => <span className="font-mono text-[11.5px] font-semibold text-[#00338D]">{r.id}</span> },
    { key: 'name', header: '계열사명', sortable: true, sortValue: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    {
      key: 'pilot',
      header: '운영 구분',
      align: 'center',
      sortable: true,
      sortValue: (r) => (r.isPilot ? r.pilotOrder ?? 1 : 99),
      render: (r) => (
        <span className={r.isPilot ? 'text-[#00338D] font-semibold' : 'text-[#4E607A]'}>
          {r.isPilot ? '파일럿 대상' : '마스터 등록'}
        </span>
      ),
    },
    { key: 'industryType', header: '산업 유형', sortable: true, sortValue: (r) => r.industryType, render: (r) => r.industryType },
    { key: 'siteNames', header: '사업장명 (도로명주소)', render: (r) => r.siteNames },
    { key: 'siteCount', header: '사업장 수', align: 'right', sortable: true, sortValue: (r) => r.siteCount, render: (r) => r.siteCount.toLocaleString() },
    { key: 'userCount', header: '사용자 수', align: 'right', sortable: true, sortValue: (r) => r.userCount, render: (r) => r.userCount.toLocaleString() },
    {
      key: 'sysCount',
      header: '운영 시스템 수',
      align: 'right',
      sortable: true,
      sortValue: (r) => db.systems.filter((s) => s.companyId === r.id).length,
      render: (r) => db.systems.filter((s) => s.companyId === r.id).length,
    },
    { key: 'department', header: '담당 조직', render: (r) => r.department },
    { key: 'period', header: '계약기간', render: (r) => <span className="tabular-nums text-[11.5px]">{r.contractStartDate} ~ {r.contractEndDate}</span> },
    {
      key: 'isActive',
      header: '사용',
      align: 'center',
      render: (r) => (
        <span className={r.isActive ? 'text-[#0E7C47] font-semibold' : 'text-[#4E607A]'}>
          {r.isActive ? '사용' : '중지'}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '관리',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => openEdit(r)}
            aria-label={`${r.name} 수정`}
            className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteCompany(r.id)}
            aria-label={`${r.name} 삭제`}
            className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">01.01 계열사 Master (Company Master · 세아그룹 {db.companies.length}개사)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            파일럿 운영 대상 2개사((주)세아홀딩스, (주)세아베스틸지주) 최상단 배치 · 전체 세아그룹 계열사 사업장, 사용자 규모 및 담당 조직을 관리합니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {filters.companyId !== 'ALL' && (
            <button
              type="button"
              onClick={() => setFilters((prev) => ({ ...prev, companyId: 'ALL', systemId: 'ALL' }))}
              className="px-2.5 py-1.5 text-[11.5px] bg-[#EBF2FA] border border-[#B8CDE8] hover:bg-[#D8E6F5] text-[#00338D] font-medium rounded-[2px] whitespace-nowrap"
            >
              전체 {db.companies.length}개사 보기
            </button>
          )}
          <input ref={fileRef} type="file" accept=".csv" onChange={handleCsvImport} className="hidden" />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#F3F7FC] text-[#0F1E36] rounded-[2px] whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>CSV Import</span>
          </button>
          <button
            type="button"
            onClick={handleCsvExport}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#F3F7FC] text-[#0F1E36] rounded-[2px] whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>신규 계열사 등록</span>
          </button>
        </div>
      </div>

      <DataTable
        rows={visibleCompanies}
        columns={columns}
        rowKey={(r) => r.id}
        selectedKey={selectedCompany?.id}
        onRowClick={(r) => setSelectedId(r.id)}
        searchPlaceholder="Company ID, 계열사명, 산업유형, 도로명주소 검색..."
        searchFilter={(r, q) =>
          r.id.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.industryType.toLowerCase().includes(q) ||
          r.siteNames.toLowerCase().includes(q)
        }
      />

      {/* Selected Company Detail Panel */}
      {selectedCompany && (
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4EBF3] pb-2 mb-3">
            <h2 className="text-[13px] font-semibold text-[#0F1E36]">
              선택 계열사 운영 시스템 상세 — {selectedCompany.name} ({selectedCompany.id})
            </h2>
            <span className="text-[11.5px] text-[#4E607A]">
              담당 조직: {selectedCompany.department} · 사업장 {selectedCompany.siteCount}개소 · 사용자 {selectedCompany.userCount.toLocaleString()}명
            </span>
          </div>
          {(() => {
            const compSystems = db.systems.filter((s) => s.companyId === selectedCompany.id);
            if (compSystems.length === 0) {
              return (
                <div className="p-3 bg-[#F7F9FC] border border-[#E4EBF3] rounded-[2px] text-[12px] text-[#4E607A]">
                  현재 마스터 등록 전용 계열사입니다. 상세 운영 시스템 및 계약 데이터는 파일럿 운영 대상 2개사((주)세아홀딩스, (주)세아베스틸지주)에 구성되어 있습니다.
                </div>
              );
            }
            return (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {compSystems.map((sys) => (
                  <div key={sys.id} className="border border-[#D6DEE8] bg-[#F7F9FC] p-2.5 rounded-[2px]">
                    <div className="flex items-center justify-between text-[11px] text-[#4E607A]">
                      <span className="font-mono">{sys.id}</span>
                      <span className="font-semibold text-[#00338D]">{sys.systemType}</span>
                    </div>
                    <div className="font-semibold text-[12.5px] text-[#0F1E36] mt-0.5">{sys.name}</div>
                    <div className="text-[11px] text-[#4E607A] mt-1 tabular-nums">
                      운영: {sys.operatingHours} · I/F: {sys.interfaceCount}개 · SLA: {sys.defaultSlaLevel}
                    </div>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={isNew ? '신규 계열사 등록' : `계열사 수정 — ${editing?.id}`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px] hover:bg-[#EEF2F7]"
            >
              취소
            </button>
            <button
              type="submit"
              form="company-form"
              className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px] hover:bg-[#00256B]"
            >
              저장
            </button>
          </>
        }
      >
        {editing && (
          <form id="company-form" onSubmit={handleSave} className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">Company ID *</span>
              <input
                type="text"
                value={editing.id}
                disabled={!isNew}
                onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] disabled:bg-[#EEF2F7]"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">계열사명 *</span>
              <input
                type="text"
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">산업 유형</span>
              <input
                type="text"
                value={editing.industryType}
                onChange={(e) => setEditing({ ...editing, industryType: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">담당 조직</span>
              <input
                type="text"
                value={editing.department}
                onChange={(e) => setEditing({ ...editing, department: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">사업장명 (도로명주소)</span>
              <input
                type="text"
                value={editing.siteNames}
                onChange={(e) => setEditing({ ...editing, siteNames: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">사업장 수</span>
              <input
                type="number"
                min={0}
                value={editing.siteCount}
                onChange={(e) => setEditing({ ...editing, siteCount: Number(e.target.value) })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">사용자 수</span>
              <input
                type="number"
                min={0}
                value={editing.userCount}
                onChange={(e) => setEditing({ ...editing, userCount: Number(e.target.value) })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">계약 시작일</span>
              <input
                type="date"
                value={editing.contractStartDate}
                onChange={(e) => setEditing({ ...editing, contractStartDate: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">계약 종료일</span>
              <input
                type="date"
                value={editing.contractEndDate}
                onChange={(e) => setEditing({ ...editing, contractEndDate: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
            <label className="flex items-center gap-2 col-span-2">
              <input
                type="checkbox"
                checked={editing.isActive}
                onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })}
              />
              <span>사용 여부 (Active)</span>
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 01.02 운영 시스템 Master
// ==========================================
export const SystemMasterView: React.FC = () => {
  const { db, filters, upsertSystem, deleteSystem, notify } = useSimulator();
  const [typeFilter, setTypeFilter] = useState<'ALL' | SystemType>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(db.systems[0]?.id ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedSystem | null>(null);
  const [isNew, setIsNew] = useState(false);

  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));

  const rows = useMemo(() => {
    return db.systems.filter(
      (s) =>
        (filters.companyId === 'ALL' || s.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || s.id === filters.systemId) &&
        (typeFilter === 'ALL' || s.systemType === typeFilter)
    );
  }, [db.systems, filters.companyId, filters.systemId, typeFilter]);

  const selectedSys = rows.find((s) => s.id === selectedId) || rows[0] || null;

  const openNew = () => {
    const defaultComp = filters.companyId !== 'ALL' ? filters.companyId : db.companies[0]?.id || 'SEAH-HOLD';
    setEditing({
      id: `SYS-NEW-${db.systems.length + 1}`,
      name: '',
      systemType: 'ERP',
      companyId: defaultComp,
      siteName: '전 사업장',
      userCount: 300,
      interfaceCount: 20,
      operatingHours: '09:00-18:00',
      criticality: '중',
      complexity: '중',
      defaultSlaLevel: 'Standard',
      excludedScopeNote: '인프라 운영, 물리 설비 보수 및 PLC 로직 변경 제외',
      isActive: true,
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id.trim() || !editing.name.trim()) {
      notify('System ID와 System Name을 입력해 주세요.', 'error');
      return;
    }
    upsertSystem(editing, isNew);
    setSelectedId(editing.id);
    setModalOpen(false);
  };

  const handleExport = () => {
    const csv = arrayToCsv(
      rows.map((s) => ({ ...s, companyName: compMap.get(s.companyId) || s.companyId })),
      [
        { key: 'id', header: 'System ID' },
        { key: 'name', header: 'System Name' },
        { key: 'systemType', header: '시스템 유형' },
        { key: 'companyName', header: '적용 계열사' },
        { key: 'siteName', header: '적용 사업장' },
        { key: 'userCount', header: '사용자 수' },
        { key: 'interfaceCount', header: 'Interface 수' },
        { key: 'operatingHours', header: '운영시간' },
        { key: 'criticality', header: '중요도' },
        { key: 'complexity', header: '복잡도' },
        { key: 'defaultSlaLevel', header: '기본 SLA Level' },
        { key: 'excludedScopeNote', header: 'SM 제외 범위' },
      ]
    );
    downloadTextFile('01_02_운영시스템_Master.csv', csv);
    notify('운영 시스템 Master CSV를 내보냈습니다.', 'success');
  };

  const columns: ColumnDef<ManagedSystem>[] = [
    { key: 'id', header: 'System ID', sortable: true, sortValue: (r) => r.id, render: (r) => <span className="font-mono text-[11.5px] font-semibold text-[#00338D]">{r.id}</span> },
    { key: 'name', header: 'System Name', sortable: true, sortValue: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'type', header: '시스템 유형', sortable: true, sortValue: (r) => r.systemType, render: (r) => r.systemType },
    { key: 'company', header: '적용 계열사', sortable: true, sortValue: (r) => compMap.get(r.companyId) || r.companyId, render: (r) => compMap.get(r.companyId) || r.companyId },
    { key: 'site', header: '적용 사업장', render: (r) => r.siteName },
    { key: 'users', header: '사용자 수', align: 'right', sortable: true, sortValue: (r) => r.userCount, render: (r) => r.userCount.toLocaleString() },
    { key: 'ifs', header: 'I/F 수', align: 'right', sortable: true, sortValue: (r) => r.interfaceCount, render: (r) => r.interfaceCount.toLocaleString() },
    { key: 'hours', header: '운영시간', render: (r) => r.operatingHours },
    { key: 'crit', header: '중요/복잡', align: 'center', render: (r) => `${r.criticality} / ${r.complexity}` },
    { key: 'sla', header: '기본 SLA', render: (r) => r.defaultSlaLevel },
    {
      key: 'actions',
      header: '관리',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              setEditing({ ...r });
              setIsNew(false);
              setModalOpen(true);
            }}
            aria-label={`${r.name} 수정`}
            className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteSystem(r.id)}
            aria-label={`${r.name} 삭제`}
            className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">01.02 운영 시스템 Master (Managed System Master)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            ERP, MES, Level2(Process Control System), Groupware 유형 및 Interface 수·운영시간·SM 제외 범위를 관리합니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-[#B8C4D4] rounded-[2px] overflow-hidden text-[11.5px]">
            {(['ALL', 'ERP', 'MES', 'Level2', 'Groupware'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTypeFilter(t)}
                className={`px-2.5 py-1 whitespace-nowrap ${
                  typeFilter === t ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D] hover:bg-[#EEF2F7]'
                }`}
              >
                {t === 'ALL' ? '전체' : t}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] text-[#0F1E36] rounded-[2px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>시스템 등록</span>
          </button>
        </div>
      </div>

      {rows.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="운영 시스템 기준정보" />
      )}

      <DataTable
        rows={rows}
        columns={columns}
        rowKey={(r) => r.id}
        selectedKey={selectedSys?.id}
        onRowClick={(r) => setSelectedId(r.id)}
        searchPlaceholder="System ID, System Name, 계열사 검색..."
        searchFilter={(r, q) =>
          r.id.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          r.systemType.toLowerCase().includes(q)
        }
      />

      {selectedSys && (
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 text-[12px]">
          <div className="font-semibold text-[#0F1E36] mb-1.5">
            시스템 특성 및 SM 범위 정의 — {selectedSys.name} ({selectedSys.systemType})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[#24344D]">
            <div>
              <span className="text-[#4E607A]">시스템 정의: </span>
              {selectedSys.systemType === 'Level2'
                ? '제조공정 Process Control System (MES 연계 및 생산 데이터 정합성 핵심 관리 대상)'
                : selectedSys.systemType === 'MES'
                  ? '제조 실행 시스템 (작업지시·생산실적·품질 추적 및 Level2 연계)'
                  : selectedSys.systemType === 'ERP'
                    ? '전사 자원관리 시스템 (재무·물류·생산기준정보 통합)'
                    : '전사 협업 포털·전자결재·메일 시스템'}
            </div>
            <div>
              <span className="text-[#4E607A]">SM 제외 범위 (Out of Scope): </span>
              <span className="font-medium text-[#B81D24]">{selectedSys.excludedScopeNote}</span>
            </div>
            <div className="tabular-nums">
              <span className="text-[#4E607A]">전담/공통 배정 인력: </span>
              {db.employees.filter((e) => e.systemId === selectedSys.id).length}명 전담
            </div>
          </div>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={isNew ? '신규 운영 시스템 등록' : `운영 시스템 수정 — ${editing?.id}`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">
              취소
            </button>
            <button type="submit" form="system-form" className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]">
              저장
            </button>
          </>
        }
      >
        {editing && (
          <form id="system-form" onSubmit={handleSave} className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">System ID *</span>
              <input type="text" value={editing.id} disabled={!isNew} onChange={(e) => setEditing({ ...editing, id: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] disabled:bg-[#EEF2F7]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">System Name *</span>
              <input type="text" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">시스템 유형</span>
              <select value={editing.systemType} onChange={(e) => setEditing({ ...editing, systemType: e.target.value as SystemType })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="ERP">ERP</option>
                <option value="MES">MES</option>
                <option value="Level2">Level2 (Process Control System)</option>
                <option value="Groupware">Groupware</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">적용 계열사</span>
              <select value={editing.companyId} onChange={(e) => setEditing({ ...editing, companyId: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                {db.companies.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">적용 사업장</span>
              <input type="text" value={editing.siteName} onChange={(e) => setEditing({ ...editing, siteName: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">운영시간</span>
              <input type="text" value={editing.operatingHours} onChange={(e) => setEditing({ ...editing, operatingHours: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">사용자 수</span>
              <input type="number" min={0} value={editing.userCount} onChange={(e) => setEditing({ ...editing, userCount: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">Interface 수</span>
              <input type="number" min={0} value={editing.interfaceCount} onChange={(e) => setEditing({ ...editing, interfaceCount: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">중요도</span>
              <select value={editing.criticality} onChange={(e) => setEditing({ ...editing, criticality: e.target.value as '상' | '중' | '하' })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="상">상</option>
                <option value="중">중</option>
                <option value="하">하</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">복잡도</span>
              <select value={editing.complexity} onChange={(e) => setEditing({ ...editing, complexity: e.target.value as '상' | '중' | '하' })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="상">상</option>
                <option value="중">중</option>
                <option value="하">하</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기본 SLA Level</span>
              <select value={editing.defaultSlaLevel} onChange={(e) => setEditing({ ...editing, defaultSlaLevel: e.target.value as SLALevelName })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="Basic">Basic</option>
                <option value="Standard">Standard</option>
                <option value="Premium">Premium</option>
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">SM 서비스 제외 범위</span>
              <input type="text" value={editing.excludedScopeNote} onChange={(e) => setEditing({ ...editing, excludedScopeNote: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 01.03 업무영역 Activity Master
// ==========================================
export const ActivityMasterView: React.FC = () => {
  const { db, upsertActivity, deleteActivity, notify } = useSimulator();
  const [selectedDomain, setSelectedDomain] = useState<'ALL' | WorkDomainId>('ALL');
  const [selectedActId, setSelectedActId] = useState<string>(db.activities[0]?.id || 'ACT-01');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | null>(null);
  const [isNew, setIsNew] = useState(false);

  const domains: Array<{ id: WorkDomainId; name: string }> = [
    { id: 'DOM-01', name: 'L1. 정기운영' },
    { id: 'DOM-02', name: 'L1. 장애관리' },
    { id: 'DOM-03', name: 'L1. 유지보수' },
    { id: 'DOM-04', name: 'L1. 운영지원' },
  ];

  const filteredActs = useMemo(() => {
    return selectedDomain === 'ALL'
      ? db.activities
      : db.activities.filter((a) => a.domainId === selectedDomain);
  }, [db.activities, selectedDomain]);

  const selectedAct = filteredActs.find((a) => a.id === selectedActId) || filteredActs[0] || null;

  const openNew = () => {
    const dom = selectedDomain === 'ALL' ? domains[0] : domains.find((d) => d.id === selectedDomain)!;
    setEditing({
      id: `ACT-${String(db.activities.length + 1).padStart(2, '0')}`,
      domainId: dom.id,
      domainName: dom.name,
      name: '',
      description: '',
      applicableSystemTypes: ['ERP', 'MES', 'Level2'],
      executionType: '정기수행',
      costDriver: '업무 처리 건수',
      workloadUnit: '장애건/월',
      standardMH: 2.0,
      frequency: '일간',
      requiredGrade: '중급',
      aiApplicable: true,
      aiProductivityRate: 0.2,
      isActive: true,
      measurementUnit: '장애건',
      measurementPeriod: '월간',
      baselineMHPerUnit: 2.0,
      aiAppliedMHPerUnit: 1.5,
      monthlyWorkload: 10,
      is24x7CapacityOnly: false,
      isAssumption: true,
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id.trim() || !editing.name.trim()) {
      notify('Activity ID와 Activity명을 입력해 주세요.', 'error');
      return;
    }
    const h0 = editing.baselineMHPerUnit ?? editing.standardMH;
    const h1 = editing.aiAppliedMHPerUnit ?? h0;
    if (h0 < 0 || h1 < 0 || (editing.monthlyWorkload ?? 0) < 0 || editing.aiProductivityRate < 0 || editing.aiProductivityRate > 0.9) {
      notify('기준공수(H0/H1 >= 0), 월 업무량(>=0), 참고 개선율(0~90%) 범위를 확인해 주세요.', 'error');
      return;
    }
    const dom = domains.find((d) => d.id === editing.domainId);
    upsertActivity(
      {
        ...editing,
        domainName: dom?.name || editing.domainName,
        standardMH: h0,
        baselineMHPerUnit: h0,
        aiAppliedMHPerUnit: h1,
      },
      isNew
    );
    setSelectedActId(editing.id);
    setModalOpen(false);
  };

  const columns: ColumnDef<Activity>[] = [
    { key: 'id', header: 'Activity ID', sortable: true, sortValue: (r) => r.id, render: (r) => <span className="font-mono text-[11.5px] font-semibold text-[#00338D]">{r.id}</span> },
    { key: 'domain', header: '상위 업무영역', sortable: true, sortValue: (r) => r.domainId, render: (r) => r.domainName },
    { key: 'name', header: 'Activity명', sortable: true, sortValue: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    {
      key: 'measure',
      header: '측정단위 / 기준공수 단위',
      render: (r) => {
        const unit = r.measurementUnit ?? '장애건';
        return (
          <span className="text-[11px] whitespace-nowrap">
            <span className="font-medium text-[#0F1E36]">{unit}</span>{' '}
            <span className="text-[#4E607A]">({getMeasurementBasisUnit(unit)})</span>
            {r.is24x7CapacityOnly && <span className="ml-1 text-[#C86A00] font-semibold">· 24/7구분</span>}
          </span>
        );
      },
    },
    {
      key: 'h0h1',
      header: 'H0 / H1 (MH)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.baselineMHPerUnit ?? r.standardMH,
      render: (r) => {
        const h0 = r.baselineMHPerUnit ?? r.standardMH;
        const h1 = r.aiAppliedMHPerUnit ?? h0;
        return (
          <span className="tabular-nums">
            {h0.toFixed(2)} / <strong className="text-[#00338D]">{h1.toFixed(2)}</strong>
          </span>
        );
      },
    },
    {
      key: 'vol',
      header: '월 업무량(N)',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.monthlyWorkload ?? 0,
      render: (r) => <span className="tabular-nums">{(r.monthlyWorkload ?? 0).toLocaleString()}</span>,
    },
    { key: 'grade', header: '필요등급', align: 'center', render: (r) => r.requiredGrade },
    {
      key: 'ai',
      header: 'AI 참고율',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.aiProductivityRate,
      render: (r) => (r.aiApplicable ? formatPercent(r.aiProductivityRate) : '미적용'),
    },
    {
      key: 'actions',
      header: '관리',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => {
              setEditing({ ...r });
              setIsNew(false);
              setModalOpen(true);
            }}
            aria-label={`${r.name} 수정`}
            className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteActivity(r.id)}
            aria-label={`${r.name} 삭제`}
            className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">01.03 업무영역 Activity Master (Work Domain &amp; Activity Tree)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            업무영역(L1) 및 Activity별 표준 측정단위(장애건·수정건·기능·점검회차·운영시간·운영월 등), AI 전후 공수(H0/H1)를 관리하며 05.06 시뮬레이션과 양방향 연동됩니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const csv = arrayToCsv(
                db.activities.map((a) => ({
                  ...a,
                  sysList: a.applicableSystemTypes.join('/'),
                  unitLabel: a.measurementUnit ?? '장애건',
                  basisUnit: getMeasurementBasisUnit(a.measurementUnit ?? '장애건'),
                  h0: a.baselineMHPerUnit ?? a.standardMH,
                  h1: a.aiAppliedMHPerUnit ?? a.standardMH,
                  vol: a.monthlyWorkload ?? 0,
                  cap24x7: a.is24x7CapacityOnly ? 'Y' : 'N',
                })),
                [
                  { key: 'id', header: 'Activity ID' },
                  { key: 'domainName', header: '업무영역' },
                  { key: 'name', header: 'Activity명' },
                  { key: 'sysList', header: '적용 시스템 유형' },
                  { key: 'executionType', header: '수행 유형' },
                  { key: 'unitLabel', header: '측정단위' },
                  { key: 'basisUnit', header: '기준공수 단위' },
                  { key: 'h0', header: 'AI적용전 H0(MH)' },
                  { key: 'h1', header: 'AI적용후 H1(MH)' },
                  { key: 'vol', header: '월간 업무량(N)' },
                  { key: 'cap24x7', header: '24/7 대기구분' },
                  { key: 'requiredGrade', header: '필요 기술등급' },
                ]
              );
              downloadTextFile('01_03_Activity_Master.csv', csv);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
          >
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Activity 등록</span>
          </button>
        </div>
      </div>

      {/* Left Work Domain Tree + Right Activity List */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        <div className="lg:col-span-3 bg-white border border-[#D6DEE8] rounded-[3px] p-2.5">
          <div className="text-[12px] font-semibold text-[#24344D] pb-2 mb-2 border-b border-[#E4EBF3]">
            업무영역 계층 트리 (L1 Domain)
          </div>
          <ul className="space-y-1 text-[12px]">
            <li>
              <button
                type="button"
                onClick={() => setSelectedDomain('ALL')}
                className={`w-full px-2.5 py-1.5 rounded-[2px] flex items-center justify-between text-left ${
                  selectedDomain === 'ALL' ? 'bg-[#E2ECF8] text-[#00256B] font-semibold' : 'hover:bg-[#F4F6F9]'
                }`}
              >
                <span className="flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5 text-[#00338D]" />
                  <span>전체 업무영역</span>
                </span>
                <span className="text-[11px] text-[#4E607A] tabular-nums">{db.activities.length}</span>
              </button>
            </li>
            {domains.map((dom) => {
              const cnt = db.activities.filter((a) => a.domainId === dom.id).length;
              const isSel = selectedDomain === dom.id;
              return (
                <li key={dom.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedDomain(dom.id)}
                    className={`w-full pl-5 pr-2.5 py-1.5 rounded-[2px] flex items-center justify-between text-left ${
                      isSel ? 'bg-[#E2ECF8] text-[#00256B] font-semibold' : 'hover:bg-[#F4F6F9]'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Folder className="w-3.5 h-3.5 text-[#4E607A]" />
                      <span>{dom.name}</span>
                    </span>
                    <span className="text-[11px] text-[#4E607A] tabular-nums">{cnt}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="lg:col-span-9 space-y-3">
          <DataTable
            rows={filteredActs}
            columns={columns}
            rowKey={(r) => r.id}
            selectedKey={selectedAct?.id}
            onRowClick={(r) => setSelectedActId(r.id)}
            searchPlaceholder="Activity ID, Activity명, Cost Driver 검색..."
            searchFilter={(r, q) =>
              r.id.toLowerCase().includes(q) ||
              r.name.toLowerCase().includes(q) ||
              r.costDriver.toLowerCase().includes(q)
            }
            maxHeightClass="max-h-[360px]"
          />

          {selectedAct && (
            <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 text-[12px]">
              <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2 mb-2.5">
                <span className="font-semibold text-[#0F1E36]">
                  Activity 상세 사양 — {selectedAct.id} {selectedAct.name}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setEditing({ ...selectedAct });
                    setIsNew(false);
                    setModalOpen(true);
                  }}
                  className="text-[11.5px] text-[#00338D] hover:underline font-medium"
                >
                  상세 정보 수정
                </button>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="col-span-2 md:col-span-4 text-[#24344D]">
                  <span className="text-[#4E607A]">정의: </span>
                  {selectedAct.description}
                </div>
                <div><span className="text-[#4E607A]">측정단위: </span>{selectedAct.measurementUnit ?? '장애건'} ({getMeasurementBasisUnit(selectedAct.measurementUnit ?? '장애건')})</div>
                <div><span className="text-[#4E607A]">AI 전/후 공수: </span>H0 {(selectedAct.baselineMHPerUnit ?? selectedAct.standardMH).toFixed(2)} / H1 {(selectedAct.aiAppliedMHPerUnit ?? selectedAct.standardMH).toFixed(2)} MH</div>
                <div><span className="text-[#4E607A]">월간 업무량(N): </span>{(selectedAct.monthlyWorkload ?? 0).toLocaleString()} ({selectedAct.measurementPeriod ?? '월간'})</div>
                <div><span className="text-[#4E607A]">24/7 상시대기 구분: </span>{selectedAct.is24x7CapacityOnly ? '예 (대기용량·장애공수 분리)' : '일반 업무'}</div>
                <div><span className="text-[#4E607A]">Cost Driver: </span>{selectedAct.costDriver}</div>
                <div><span className="text-[#4E607A]">수행 주기: </span>{selectedAct.frequency}</div>
                <div className="col-span-2"><span className="text-[#4E607A]">05.06 연동: </span>H0·H1·업무량 수정 시 05.06 영역 1 자동 반영 (AI 참고율 {formatPercent(selectedAct.aiProductivityRate)}은 실측 절감률로 자동 변환되지 않음)</div>
              </div>
            </div>
          )}
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={isNew ? '신규 Activity 등록' : `Activity 수정 — ${editing?.id}`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button type="submit" form="activity-form" className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]">저장</button>
          </>
        }
      >
        {editing && (
          <form id="activity-form" onSubmit={handleSave} className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">Activity ID *</span>
              <input type="text" value={editing.id} disabled={!isNew} onChange={(e) => setEditing({ ...editing, id: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] disabled:bg-[#EEF2F7]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">상위 업무영역</span>
              <select value={editing.domainId} onChange={(e) => setEditing({ ...editing, domainId: e.target.value as WorkDomainId })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                {domains.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">Activity명 *</span>
              <input type="text" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">Activity Description</span>
              <textarea rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">표준 측정단위 (05.06 연동)</span>
              <select
                value={editing.measurementUnit ?? '장애건'}
                onChange={(e) => {
                  const unit = e.target.value as ActivityMeasurementUnit;
                  setEditing({ ...editing, measurementUnit: unit, workloadUnit: `${unit}/월` });
                }}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
              >
                <option value="장애건">장애건 (MH/장애건)</option>
                <option value="수정건">수정건 (MH/수정건)</option>
                <option value="기능">기능 (MH/기능)</option>
                <option value="점검회차">점검회차 (MH/점검회차)</option>
                <option value="운영시간">운영시간 (MH/운영시간)</option>
                <option value="운영월">운영월 (MH/월)</option>
                <option value="대응건">대응건 (MH/대응건)</option>
                <option value="SR건">SR건 (MH/SR건)</option>
                <option value="보고회차">보고회차 (MH/보고회차)</option>
                <option value="추출건">추출건 (MH/추출건)</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">측정 주기</span>
              <select
                value={editing.measurementPeriod ?? '월간'}
                onChange={(e) => setEditing({ ...editing, measurementPeriod: e.target.value as Activity['measurementPeriod'] })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] bg-white"
              >
                <option value="월간">월간</option>
                <option value="주간">주간</option>
                <option value="일간">일간</option>
                <option value="상시">상시</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">AI 적용 전 기준공수 H0 ({getMeasurementBasisUnit(editing.measurementUnit ?? '장애건')})</span>
              <input
                type="number"
                step="0.05"
                min={0}
                value={editing.baselineMHPerUnit ?? editing.standardMH}
                onChange={(e) => {
                  const val = Math.max(0, Number(e.target.value));
                  setEditing({ ...editing, standardMH: val, baselineMHPerUnit: val });
                }}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">AI 적용 후 총투입공수 H1 (검토·수정·검증 포함)</span>
              <input
                type="number"
                step="0.05"
                min={0}
                value={editing.aiAppliedMHPerUnit ?? editing.standardMH}
                onChange={(e) => setEditing({ ...editing, aiAppliedMHPerUnit: Math.max(0, Number(e.target.value)) })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">월간 업무량 N ({editing.measurementUnit ?? '장애건'}/월)</span>
              <input
                type="number"
                step="1"
                min={0}
                value={editing.monthlyWorkload ?? 0}
                onChange={(e) => setEditing({ ...editing, monthlyWorkload: Math.max(0, Number(e.target.value)) })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">필요 기술등급</span>
              <select value={editing.requiredGrade} onChange={(e) => setEditing({ ...editing, requiredGrade: e.target.value as TechGrade })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="특급">특급</option>
                <option value="고급">고급</option>
                <option value="중급">중급</option>
                <option value="초급">초급</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">업무 수행 유형</span>
              <select value={editing.executionType} onChange={(e) => setEditing({ ...editing, executionType: e.target.value as Activity['executionType'] })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="정기수행">정기수행</option>
                <option value="상시모니터링">상시모니터링</option>
                <option value="이벤트대응">이벤트대응</option>
                <option value="요청기반">요청기반</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">Cost Driver</span>
              <input type="text" value={editing.costDriver} onChange={(e) => setEditing({ ...editing, costDriver: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="flex items-center gap-2 col-span-2">
              <input type="checkbox" checked={Boolean(editing.is24x7CapacityOnly)} onChange={(e) => setEditing({ ...editing, is24x7CapacityOnly: e.target.checked })} />
              <span>24/7 상시 대기·운영 용량과 실제 장애 대응공수 구분 대상 (24시간 ≠ 24MH 작업공수)</span>
            </label>
            <label className="flex items-center gap-2 col-span-2">
              <input type="checkbox" checked={editing.aiApplicable} onChange={(e) => setEditing({ ...editing, aiApplicable: e.target.checked })} />
              <span>AI 자동화/보조 적용 가능 Activity</span>
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 01.04 원가 항목 Master (Cost Elements + Grade Rates Tab)
// ==========================================
export const CostElementMasterView: React.FC = () => {
  const { db, filters, upsertCostElement, deleteCostElement, upsertGradeRate, notify } = useSimulator();
  const [tab, setTab] = useState<'elements' | 'grades'>('elements');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CostElement | null>(null);
  const [isNew, setIsNew] = useState(false);
  const ceFileRef = useRef<HTMLInputElement | null>(null);

  const openNew = () => {
    setEditing({
      id: `CE-${String(db.costElements.length + 1).padStart(2, '0')}`,
      name: '',
      majorCategory: '운영비',
      minorCategory: '',
      directIndirect: '간접비',
      fixedVariable: '고정비',
      unit: '월/식',
      defaultUnitPrice: 1000000,
      grade: '',
      defaultAssignmentMethod: 'Driver배부',
      defaultAllocationDriver: '관리 시스템 수',
      isAvoidable: false,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id.trim() || !editing.name.trim()) {
      notify('Cost Element ID와 원가 항목명을 입력해 주세요.', 'error');
      return;
    }
    if (editing.defaultUnitPrice < 0) {
      notify('원가 단가는 음수일 수 없습니다.', 'error');
      return;
    }
    upsertCostElement(editing, isNew);
    setModalOpen(false);
  };

  const handleExportCsv = () => {
    const csv = arrayToCsv(
      db.costElements.map((c) => ({
        id: c.id,
        name: c.name,
        majorCategory: c.majorCategory,
        minorCategory: c.minorCategory,
        directIndirect: c.directIndirect,
        fixedVariable: c.fixedVariable,
        unit: c.unit,
        defaultUnitPrice: c.defaultUnitPrice,
        monthlyAmount: c.monthlyAmount ?? c.defaultUnitPrice,
        aiCostClassification: c.majorCategory === 'AI 비용' ? (c.aiCostClassification ?? '계열사 공통비') : '-',
        defaultAllocationDriver: c.defaultAllocationDriver,
      })),
      [
        { key: 'id', header: 'Cost Element ID' },
        { key: 'name', header: '원가 항목명' },
        { key: 'majorCategory', header: '원가 대분류' },
        { key: 'minorCategory', header: '원가 소분류' },
        { key: 'directIndirect', header: '직접/간접' },
        { key: 'fixedVariable', header: '고정/변동' },
        { key: 'unit', header: '단위' },
        { key: 'defaultUnitPrice', header: '기본 단가(원)' },
        { key: 'monthlyAmount', header: '월 발생원가(원)' },
        { key: 'aiCostClassification', header: 'AI 비용 귀속분류' },
        { key: 'defaultAllocationDriver', header: '기본 배부 기준' },
      ]
    );
    downloadTextFile('01_04_원가항목_Master.csv', csv);
    notify('원가 항목 Master CSV를 내보냈습니다.', 'success');
  };

  const handleImportCsv = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseCsv(String(reader.result || ''));
      let updatedCount = 0;
      const ceMap = new Map(db.costElements.map((c) => [c.id, c]));
      const validAiClasses: AiCostClassification[] = ['계열사 직접비', '계열사 공통비', 'VNTG 자체비용', '미래 투자비용'];
      parsed.rows.forEach((row) => {
        const id = (row['Cost Element ID'] || '').trim();
        const existing = ceMap.get(id);
        if (!existing) return;
        const nextPrice = Number(row['기본 단가(원)']);
        const nextMonthly = Number(row['월 발생원가(원)']);
        const rawClass = (row['AI 비용 귀속분류'] || '').trim() as AiCostClassification;
        upsertCostElement(
          {
            ...existing,
            defaultUnitPrice: Number.isFinite(nextPrice) && nextPrice >= 0 ? nextPrice : existing.defaultUnitPrice,
            monthlyAmount: Number.isFinite(nextMonthly) && nextMonthly >= 0 ? nextMonthly : existing.monthlyAmount,
            aiCostClassification:
              existing.majorCategory === 'AI 비용' && validAiClasses.includes(rawClass)
                ? rawClass
                : existing.aiCostClassification,
          },
          false
        );
        updatedCount++;
      });
      notify(`원가 항목 Master ${updatedCount}건이 반영되었습니다.`, updatedCount > 0 ? 'success' : 'warning');
      if (ceFileRef.current) ceFileRef.current.value = '';
    };
    reader.readAsText(file, 'utf-8');
  };

  const columns: ColumnDef<CostElement>[] = [
    { key: 'id', header: 'Cost Element ID', sortable: true, sortValue: (r) => r.id, render: (r) => <span className="font-mono text-[11.5px] font-semibold text-[#00338D]">{r.id}</span> },
    { key: 'name', header: '원가 항목명', sortable: true, sortValue: (r) => r.name, render: (r) => <span className="font-semibold">{r.name}</span> },
    { key: 'major', header: '원가 대분류', sortable: true, sortValue: (r) => r.majorCategory, render: (r) => r.majorCategory },
    {
      key: 'aiClass',
      header: 'AI 비용 귀속분류 (05.06)',
      sortable: true,
      sortValue: (r) => r.aiCostClassification ?? '',
      render: (r) => {
        if (r.majorCategory !== 'AI 비용') return <span className="text-[#7A8CA3]">—</span>;
        const cls = r.aiCostClassification ?? '계열사 공통비';
        const isEligible = cls === '계열사 직접비' || cls === '계열사 공통비';
        return (
          <span className={`font-semibold ${isEligible ? 'text-[#00338D]' : 'text-[#C86A00]'}`}>
            {cls}
          </span>
        );
      },
    },
    { key: 'di', header: '직접/간접', align: 'center', render: (r) => r.directIndirect },
    { key: 'fv', header: '고정/변동', align: 'center', render: (r) => r.fixedVariable },
    { key: 'unit', header: '단위', align: 'center', render: (r) => r.unit },
    {
      key: 'price',
      header: `기본 단가 (${getUnitLabel(filters.unit)})`,
      align: 'right',
      sortable: true,
      sortValue: (r) => r.defaultUnitPrice,
      render: (r) => formatCurrency(r.defaultUnitPrice, filters.unit),
    },
    { key: 'driver', header: '기본 배부 기준', render: (r) => r.defaultAllocationDriver },
    { key: 'avoid', header: '회피가능', align: 'center', render: (r) => (r.isAvoidable ? '예' : '아니오') },
    {
      key: 'actions',
      header: '관리',
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1">
          <button
            type="button"
            onClick={() => {
              setEditing({ ...r });
              setIsNew(false);
              setModalOpen(true);
            }}
            aria-label={`${r.name} 수정`}
            className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => deleteCostElement(r.id)}
            aria-label={`${r.name} 삭제`}
            className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      ),
    },
  ];

  const handleGradeChange = (gr: GradeRate, field: 'monthlyLaborCost' | 'monthlyBillingPrice', rawVal: number) => {
    if (rawVal < 0) return;
    const next: GradeRate = {
      ...gr,
      [field]: rawVal,
      hourlyLaborCost: field === 'monthlyLaborCost' ? Math.round(rawVal / 160) : gr.hourlyLaborCost,
      hourlyBillingPrice: field === 'monthlyBillingPrice' ? Math.round(rawVal / 160) : gr.hourlyBillingPrice,
    };
    upsertGradeRate(next);
  };

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">01.04 원가 항목 Master (SAP CO Cost Element &amp; Grade Rate)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            원가 항목별 직접/간접·고정/변동·회피가능 속성과 기술등급별 월 인력원가 vs. 고객 청구단가를 분리 관리합니다.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border border-[#B8C4D4] rounded-[2px] overflow-hidden text-[12px]">
            <button
              type="button"
              onClick={() => setTab('elements')}
              className={`px-3 py-1.5 whitespace-nowrap ${
                tab === 'elements' ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D]'
              }`}
            >
              원가 항목 Master
            </button>
            <button
              type="button"
              onClick={() => setTab('grades')}
              className={`px-3 py-1.5 whitespace-nowrap ${
                tab === 'grades' ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D]'
              }`}
            >
              기술등급별 원가·청구단가
            </button>
          </div>
          {tab === 'elements' && (
            <>
              <input ref={ceFileRef} type="file" accept=".csv" onChange={handleImportCsv} className="hidden" />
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
                onClick={() => ceFileRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>CSV Import</span>
              </button>
              <button
                type="button"
                onClick={openNew}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>원가 항목 등록</span>
              </button>
            </>
          )}
        </div>
      </div>

      {tab === 'elements' ? (
        <DataTable
          rows={db.costElements}
          columns={columns}
          rowKey={(r) => r.id}
          searchPlaceholder="Cost Element ID, 원가 항목명 검색..."
          searchFilter={(r, q) =>
            r.id.toLowerCase().includes(q) ||
            r.name.toLowerCase().includes(q) ||
            r.majorCategory.toLowerCase().includes(q)
          }
        />
      ) : (
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5 space-y-3">
          <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2">
            <div>
              <h2 className="text-[13px] font-semibold text-[#0F1E36]">
                기술등급별 월 인력원가 vs. 고객 청구단가 (Internal Cost vs. Customer Billing Rate)
              </h2>
              <p className="text-[11.5px] text-[#4E607A]">
                내부 원가 산정에는 <strong>월 인력원가</strong>를 적용하고, As-Is 계약 비교 및 M/M 청구 비교에는 <strong>고객 청구용 M/M 단가</strong>를 적용합니다.
              </p>
            </div>
            <span className="text-[11px] text-[#4E607A]">표준 월 가용공수: 160 MH/월</span>
          </div>

          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">기술등급</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 인력원가 (원)</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">시간당 인력원가 (원)</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 고객 청구 M/M 단가 (원)</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">시간당 청구단가 (원)</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">표시 단위 원가 ({getUnitLabel(filters.unit)})</th>
                <th className="px-3 py-2 text-right">단가 마진율</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {db.gradeRates.map((gr) => {
                const margin = gr.monthlyBillingPrice > 0 ? (gr.monthlyBillingPrice - gr.monthlyLaborCost) / gr.monthlyBillingPrice : 0;
                return (
                  <tr key={gr.id} className="hover:bg-[#F3F7FC]">
                    <td className="px-3 py-2 font-semibold border-r border-[#ECF1F7]">{gr.grade}</td>
                    <td className="px-3 py-2 text-right border-r border-[#ECF1F7] tabular-nums">
                      <input
                        type="number"
                        step={100000}
                        min={0}
                        aria-label={`${gr.grade} 월 인력원가`}
                        value={gr.monthlyLaborCost}
                        onChange={(e) => handleGradeChange(gr, 'monthlyLaborCost', Number(e.target.value))}
                        className="w-32 text-right px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right border-r border-[#ECF1F7] tabular-nums">
                      {gr.hourlyLaborCost.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right border-r border-[#ECF1F7] tabular-nums">
                      <input
                        type="number"
                        step={100000}
                        min={0}
                        aria-label={`${gr.grade} 월 고객 청구단가`}
                        value={gr.monthlyBillingPrice}
                        onChange={(e) => handleGradeChange(gr, 'monthlyBillingPrice', Number(e.target.value))}
                        className="w-32 text-right px-2 py-1 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                      />
                    </td>
                    <td className="px-3 py-2 text-right border-r border-[#ECF1F7] tabular-nums">
                      {gr.hourlyBillingPrice.toLocaleString()}
                    </td>
                    <td className="px-3 py-2 text-right border-r border-[#ECF1F7] tabular-nums text-[#4E607A]">
                      {formatCurrency(gr.monthlyLaborCost, filters.unit)} / {formatCurrency(gr.monthlyBillingPrice, filters.unit)}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-[#0E7C47] tabular-nums">
                      {formatPercent(margin)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={modalOpen}
        title={isNew ? '신규 원가 항목 등록' : `원가 항목 수정 — ${editing?.id}`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button type="submit" form="ce-form" className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]">저장</button>
          </>
        }
      >
        {editing && (
          <form id="ce-form" onSubmit={handleSave} className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">Cost Element ID *</span>
              <input type="text" value={editing.id} disabled={!isNew} onChange={(e) => setEditing({ ...editing, id: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] disabled:bg-[#EEF2F7]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">원가 항목명 *</span>
              <input type="text" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">원가 대분류</span>
              <select value={editing.majorCategory} onChange={(e) => setEditing({ ...editing, majorCategory: e.target.value as CostElement['majorCategory'] })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="인건비">인건비</option>
                <option value="운영비">운영비</option>
                <option value="Tool/라이선스">Tool/라이선스</option>
                <option value="AI 비용">AI 비용</option>
                <option value="외주비">외주비</option>
                <option value="공통관리비">공통관리비</option>
                <option value="기타">기타</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">원가 소분류</span>
              <input type="text" value={editing.minorCategory} onChange={(e) => setEditing({ ...editing, minorCategory: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">직접비/간접비</span>
              <select value={editing.directIndirect} onChange={(e) => setEditing({ ...editing, directIndirect: e.target.value as '직접비' | '간접비' })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="직접비">직접비</option>
                <option value="간접비">간접비</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">고정비/변동비</span>
              <select value={editing.fixedVariable} onChange={(e) => setEditing({ ...editing, fixedVariable: e.target.value as '고정비' | '변동비' })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="고정비">고정비</option>
                <option value="변동비">변동비</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기본 단가 (원)</span>
              <input type="number" min={0} value={editing.defaultUnitPrice} onChange={(e) => setEditing({ ...editing, defaultUnitPrice: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기본 배부 기준</span>
              <select value={editing.defaultAllocationDriver} onChange={(e) => setEditing({ ...editing, defaultAllocationDriver: e.target.value as AllocationDriverType })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]">
                <option value="실제 수행공수">실제 수행공수</option>
                <option value="표준공수 환산 업무량">표준공수 환산 업무량</option>
                <option value="SR 처리 건수">SR 처리 건수</option>
                <option value="관리 시스템 수">관리 시스템 수</option>
                <option value="Interface 수">Interface 수</option>
                <option value="사용자 수">사용자 수</option>
                <option value="라이선스 사용량">라이선스 사용량</option>
                <option value="직접원가 비중">직접원가 비중</option>
                <option value="사용자 지정 배부율">사용자 지정 배부율</option>
              </select>
            </label>
            {editing.majorCategory === 'AI 비용' && (
              <>
                <label className="block">
                  <span className="text-[#00338D] font-semibold">AI 비용 4대 귀속분류 (05.06 자동집계)</span>
                  <select
                    value={editing.aiCostClassification ?? '계열사 공통비'}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        aiCostClassification: e.target.value as AiCostClassification,
                      })
                    }
                    className="mt-1 w-full px-2.5 py-1.5 border border-[#00338D] rounded-[2px] bg-white font-medium"
                  >
                    <option value="계열사 직접비">계열사 직접비 (A_eligible 포함)</option>
                    <option value="계열사 공통비">계열사 공통비 (A_eligible 포함)</option>
                    <option value="VNTG 자체비용">VNTG 자체비용 (부담 후보 제외)</option>
                    <option value="미래 투자비용">미래 투자비용 (부담 후보 제외)</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-[#00338D] font-semibold">월 원천 발생액 (원, 03·05.06 연동)</span>
                  <input
                    type="number"
                    min={0}
                    step={100000}
                    value={editing.monthlyAmount ?? editing.defaultUnitPrice}
                    onChange={(e) => setEditing({ ...editing, monthlyAmount: Math.max(0, Number(e.target.value)) })}
                    className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
                  />
                </label>
              </>
            )}
            <label className="flex items-center gap-2 col-span-2">
              <input type="checkbox" checked={editing.isAvoidable} onChange={(e) => setEditing({ ...editing, isAvoidable: e.target.checked })} />
              <span>서비스 제외 시 회피가능 원가(Avoidable Cost) 여부</span>
            </label>
          </form>
        )}
      </Modal>
    </div>
  );
};
