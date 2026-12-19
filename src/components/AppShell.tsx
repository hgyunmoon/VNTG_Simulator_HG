import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Database,
  Download,
  FileDown,
  FileSpreadsheet,
  FolderTree,
  Home,
  Menu,
  RotateCcw,
  Search,
  Upload,
} from 'lucide-react';
import { useSimulator } from '../context/SimulatorContext';
import { downloadTextFile } from '../engine/csvUtils';
import { exportStandaloneSimulatorHtml } from '../engine/singleHtmlExport';
import { CurrencyUnit, MenuId } from '../types/domain';
import { Modal } from './common/Modal';

export interface MenuItemDef {
  id: MenuId;
  label: string;
  enLabel: string;
}

export interface MenuGroupDef {
  id: string;
  title: string;
  enTitle: string;
  items: MenuItemDef[];
}

export const MENU_TREE: MenuGroupDef[] = [
  {
    id: '00',
    title: '00. 홈 / Overview',
    enTitle: 'Executive Overview',
    items: [
      { id: 'HOME', label: '00.00 계열사 Overview 대시보드', enLabel: 'Group & Pilot Dashboard' },
    ],
  },
  {
    id: '01',
    title: '01. 마스터 관리',
    enTitle: 'Master Data Management',
    items: [
      { id: '01.01', label: '01.01 계열사 Master', enLabel: 'Company Master' },
      { id: '01.02', label: '01.02 운영 시스템 Master', enLabel: 'System Master' },
      { id: '01.03', label: '01.03 업무영역 Activity Master', enLabel: 'Activity Master' },
      { id: '01.04', label: '01.04 원가 항목 Master', enLabel: 'Cost Element & Grade Rate' },
      { id: '01.05', label: '01.05 신규 프로젝트 Master', enLabel: 'Project & AX Master' },
      { id: '01.06', label: '01.06 ITSM 전후 실측 이력 Master', enLabel: 'ITSM Before/After Measurement' },
    ],
  },
  {
    id: '02',
    title: '02. 현황분석',
    enTitle: 'As-Is Analysis',
    items: [
      { id: '02.01', label: '02.01 현행 계약 및 M/M 현황', enLabel: 'As-Is Contracts & Manpower' },
      { id: '02.02', label: '02.02 ITSM 등록 SR 실적 현황', enLabel: 'ITSM SR Performance' },
    ],
  },
  {
    id: '03',
    title: '03. 원가 산정 및 배부',
    enTitle: 'Costing & Allocation',
    items: [
      { id: '03.01', label: '03.01 직접원가 귀속관리', enLabel: 'Direct Cost Assignment' },
      { id: '03.02', label: '03.02 간접비 귀속관리', enLabel: 'Indirect Cost Allocation' },
      { id: '03.03', label: '03.03 Activity별 FTE 및 원가 산정', enLabel: 'Activity FTE & Costing' },
      { id: '03.04', label: '03.04 업무영역별 Cost Pool 집계 및 정합성 검증', enLabel: 'Cost Pool & Reconciliation' },
    ],
  },
  {
    id: '04',
    title: '04. 서비스 카테고리 관리',
    enTitle: 'Service Category Management',
    items: [
      { id: '04.01', label: '04.01 기본 제공 서비스 관리', enLabel: 'Base Services' },
      { id: '04.02', label: '04.02 SLA Level 및 대응기준 관리', enLabel: 'SLA Levels' },
      { id: '04.03', label: '04.03 계열사 특화 서비스 관리', enLabel: 'Specialized Services' },
      { id: '04.04', label: '04.04 추가 요청 서비스 관리', enLabel: 'Additional Services' },
      { id: '04.05', label: '04.05 Activity–Service Mapping 결과', enLabel: 'Activity–Service Mapping' },
      { id: '04.06', label: '04.06 서비스 제공 범위 및 제외 범위 관리', enLabel: 'Service Scope Matrix' },
    ],
  },
  {
    id: '05',
    title: '05. Pricing Simulation',
    enTitle: 'Service-Based Pricing Engine',
    items: [
      { id: '05.01', label: '05.01 계열사·시스템별 서비스 Scoping', enLabel: 'Service Scoping' },
      { id: '05.02', label: '05.02 업무량 및 운영조건 설정', enLabel: 'Workload & Drivers' },
      { id: '05.03', label: '05.03 서비스별 대가 시뮬레이션', enLabel: 'Service Pricing Simulation' },
      { id: '05.04', label: '05.04 As-Is vs. To-Be 대가 비교 및 증감 원인 분석', enLabel: 'As-Is vs. To-Be & Waterfall' },
      { id: '05.05', label: '05.05 시나리오별 수익성 비교', enLabel: 'Scenario Profitability' },
      { id: '05.06', label: '05.06 AI 순절감공수·효익·분담 시뮬레이션', enLabel: 'AI Net Savings & Benefit Sharing' },
    ],
  },
  {
    id: '06',
    title: '06. 산출물 및 이력관리',
    enTitle: 'Report & History',
    items: [
      { id: '06.01', label: '06.01 계열사별 대가 산정 명세서', enLabel: 'Pricing Statement' },
      { id: '06.02', label: '06.02 서비스별 원가 산출 내역서', enLabel: 'Service Cost Breakdown' },
      { id: '06.03', label: '06.03 서비스 Catalog 및 계약 범위', enLabel: 'Service Catalog & Scope' },
      { id: '06.04', label: '06.04 산정 기준 및 변경 이력 관리', enLabel: 'Change History & Snapshots' },
    ],
  },
];

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    db,
    activeMenu,
    setActiveMenu,
    filters,
    setFilters,
    costing,
    mappingResult,
    toasts,
    dismissToast,
    exportJsonBackup,
    importJsonBackup,
    resetSampleData,
    notify,
  } = useSimulator();

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    '00': true,
    '01': true,
    '02': true,
    '03': true,
    '04': true,
    '05': true,
    '06': true,
  });
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [isExportingHtml, setIsExportingHtml] = useState(false);
  const [companyDropdownOpen, setCompanyDropdownOpen] = useState(false);
  const [companySearchQuery, setCompanySearchQuery] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!companyDropdownOpen) return;
    searchInputRef.current?.focus();

    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setCompanyDropdownOpen(false);
      }
    };
    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setCompanyDropdownOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [companyDropdownOpen]);

  const activeGroup = MENU_TREE.find((g) => g.items.some((i) => i.id === activeMenu)) || MENU_TREE[0];
  const activeItem = activeGroup.items.find((i) => i.id === activeMenu) || activeGroup.items[0];

  const sortedCompanies = useMemo(() => {
    return [...db.companies].sort((a, b) => {
      if (a.isPilot && !b.isPilot) return -1;
      if (!a.isPilot && b.isPilot) return 1;
      if (a.isPilot && b.isPilot) return (a.pilotOrder ?? 99) - (b.pilotOrder ?? 99);
      return a.name.localeCompare(b.name, 'ko');
    });
  }, [db.companies]);

  const pilotCompanies = useMemo(
    () => sortedCompanies.filter((c) => c.isPilot),
    [sortedCompanies]
  );

  const filteredDropdownCompanies = useMemo(() => {
    const q = companySearchQuery.trim().toLowerCase();
    if (!q) return sortedCompanies;
    return sortedCompanies.filter(
      (c) =>
        c.id.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.industryType.toLowerCase().includes(q) ||
        (c.groupSector || '').toLowerCase().includes(q)
    );
  }, [sortedCompanies, companySearchQuery]);

  const selectedCompany =
    filters.companyId === 'ALL'
      ? null
      : db.companies.find((c) => c.id === filters.companyId) || null;

  const availableSystems =
    filters.companyId === 'ALL'
      ? db.systems
      : db.systems.filter((s) => s.companyId === filters.companyId);

  const errorCount =
    costing.validationIssues.filter((v) => v.severity === '오류').length +
    mappingResult.issues.filter((v) => v.severity === '오류').length;

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleSelectCompany = (companyId: string) => {
    setFilters((prev) => ({
      ...prev,
      companyId,
      systemId: 'ALL',
    }));
    setCompanyDropdownOpen(false);
    setCompanySearchQuery('');
  };

  const handleJsonExport = () => {
    const json = exportJsonBackup();
    downloadTextFile(
      `vntg_sm_simulator_backup_${filters.year}${String(filters.month).padStart(2, '0')}.json`,
      json,
      'application/json;charset=utf-8;'
    );
    notify('전체 데이터베이스 JSON 백업 파일이 다운로드되었습니다.', 'success');
  };

  const handleJsonImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const ok = importJsonBackup(text);
      if (ok) setBackupModalOpen(false);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleSingleHtmlDownload = async () => {
    if (isExportingHtml) return;
    setIsExportingHtml(true);
    try {
      const filename = await exportStandaloneSimulatorHtml({
        db,
        filters,
        activeMenu,
      });
      notify(`현재 데이터가 내장된 단일 HTML 파일(${filename})을 내려받았습니다.`, 'success');
    } catch (error) {
      const message =
        error instanceof Error ? error.message : '단일 HTML 파일 생성 중 오류가 발생했습니다.';
      notify(message, 'error');
    } finally {
      setIsExportingHtml(false);
    }
  };

  const isSelectedNonPilot =
    selectedCompany !== null && !selectedCompany.isPilot && availableSystems.length === 0;

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F6F9] text-[#0F1E36]">
      {/* Top Global KPMG Navy Shell Header */}
      <header className="no-print h-11 bg-[#001D4A] text-white border-b border-[#001333] px-3 flex items-center justify-between gap-4 shrink-0 sticky top-0 z-40">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            aria-label="메뉴 트리 접기/펼치기"
            className="p-1.5 text-[#C8D7EC] hover:text-white hover:bg-[#002B6B] rounded-[2px] shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveMenu('HOME')}
            aria-label="홈 Overview 대시보드로 이동"
            className="flex items-center gap-2 text-left hover:opacity-90 shrink-0"
          >
            <span className="text-[14px] font-semibold tracking-tight whitespace-nowrap">
              Costing Simulator
            </span>
          </button>
          <span className="hidden lg:inline text-[11px] text-[#9FB7DA] whitespace-nowrap shrink-0">
            | 삼정KPMG Consulting
          </span>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className="hidden xl:inline text-[11px] text-[#C8D7EC] whitespace-nowrap">
            세아그룹 35개사 기준 (파일럿 2개사 상세 데이터)
          </span>
          {errorCount > 0 && (
            <button
              type="button"
              onClick={() => setActiveMenu('03.04')}
              className="px-2 py-1 text-[11px] font-semibold bg-[#B81D24] text-white rounded-[2px] whitespace-nowrap shrink-0 hover:bg-[#99151B]"
            >
              정합성 오류 {errorCount}건 확인
            </button>
          )}
          <button
            type="button"
            onClick={() => setBackupModalOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium bg-[#002B6B] hover:bg-[#0A3C87] text-white border border-[#2B59A1] rounded-[2px] whitespace-nowrap shrink-0"
          >
            <Database className="w-3.5 h-3.5" />
            <span>데이터 백업·복원</span>
          </button>
          <button
            type="button"
            onClick={handleSingleHtmlDownload}
            disabled={isExportingHtml}
            className="flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#005EB8] disabled:opacity-60 disabled:cursor-wait text-white border border-[#3E76C7] rounded-[2px] whitespace-nowrap shrink-0 transition-colors"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>{isExportingHtml ? 'HTML 생성 중...' : '단일 HTML 내려받기'}</span>
          </button>
        </div>
      </header>

      {/* Top Company Selection Menu Bar */}
      <div className="no-print bg-white border-b border-[#D6DEE8] px-3.5 py-1.5 flex flex-wrap items-center justify-between gap-2.5 sticky top-11 z-30">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#001D4A] mr-1 whitespace-nowrap">
            <Building2 className="w-3.5 h-3.5 text-[#00338D]" />
            <span>대상 계열사</span>
          </span>

          {/* Quick Buttons: ALL + Pilot 2 */}
          <button
            type="button"
            onClick={() => handleSelectCompany('ALL')}
            className={`px-2.5 py-1 text-[11.5px] rounded-[2px] border whitespace-nowrap shrink-0 transition-colors ${
              filters.companyId === 'ALL'
                ? 'bg-[#00338D] text-white border-[#00338D] font-semibold'
                : 'bg-white text-[#24344D] border-[#B8C4D4] hover:bg-[#F3F7FC]'
            }`}
          >
            계열사 전체 ({db.companies.length})
          </button>

          {pilotCompanies.map((comp) => {
            const isActive = filters.companyId === comp.id;
            return (
              <button
                key={comp.id}
                type="button"
                onClick={() => handleSelectCompany(comp.id)}
                className={`px-2.5 py-1 text-[11.5px] rounded-[2px] border whitespace-nowrap shrink-0 transition-colors ${
                  isActive
                    ? 'bg-[#00338D] text-white border-[#00338D] font-semibold'
                    : 'bg-[#F7FAFE] text-[#00338D] border-[#B8CDE8] hover:bg-[#EBF2FA] font-medium'
                }`}
              >
                {comp.name} · 파일럿
              </button>
            );
          })}

          {/* Searchable 35-Affiliate Dropdown */}
          <div className="relative" ref={dropdownRef}>
            <button
              type="button"
              onClick={() => setCompanyDropdownOpen((o) => !o)}
              aria-expanded={companyDropdownOpen}
              aria-label="세아그룹 35개 계열사 검색 선택"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] rounded-[2px] border whitespace-nowrap shrink-0 transition-colors ${
                isSelectedNonPilot
                  ? 'bg-[#00338D] text-white border-[#00338D] font-semibold'
                  : 'bg-white text-[#24344D] border-[#B8C4D4] hover:bg-[#F3F7FC]'
              }`}
            >
              <Search className="w-3 h-3" />
              <span>
                {isSelectedNonPilot
                  ? `${selectedCompany.name} (마스터)`
                  : '35개 계열사 전체 검색·선택'}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-75" />
            </button>

            {companyDropdownOpen && (
              <div className="absolute left-0 mt-1 w-[340px] bg-white border border-[#B8C4D4] rounded-[3px] shadow-lg z-50 overflow-hidden">
                <div className="p-2 bg-[#F7F9FC] border-b border-[#D6DEE8]">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#4E607A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={companySearchQuery}
                      onChange={(e) => setCompanySearchQuery(e.target.value)}
                      placeholder="계열사명, ID, 사업군 검색..."
                      className="w-full pl-8 pr-2.5 py-1 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px] text-[#0F1E36] focus:outline-none focus:border-[#00338D]"
                    />
                  </div>
                </div>

                <div className="max-h-[320px] overflow-y-auto divide-y divide-[#ECF1F7]">
                  <button
                    type="button"
                    onClick={() => handleSelectCompany('ALL')}
                    className={`w-full px-3 py-2 text-left text-[12px] flex items-center justify-between hover:bg-[#F3F7FC] ${
                      filters.companyId === 'ALL' ? 'bg-[#E2ECF8] font-semibold text-[#00338D]' : 'text-[#0F1E36]'
                    }`}
                  >
                    <div>
                      <div>계열사 전체 (통합 포트폴리오)</div>
                      <div className="text-[10.5px] text-[#4E607A]">세아그룹 {db.companies.length}개사 기준정보 및 파일럿 합계</div>
                    </div>
                    {filters.companyId === 'ALL' && <Check className="w-3.5 h-3.5 text-[#00338D] shrink-0" />}
                  </button>

                  {filteredDropdownCompanies.map((c) => {
                    const isSel = filters.companyId === c.id;
                    const sysCnt = db.systems.filter((s) => s.companyId === c.id).length;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => handleSelectCompany(c.id)}
                        className={`w-full px-3 py-1.5 text-left text-[12px] flex items-center justify-between hover:bg-[#F3F7FC] ${
                          isSel ? 'bg-[#E2ECF8]' : ''
                        }`}
                      >
                        <div className="min-w-0 pr-2">
                          <div className="flex items-center gap-1.5">
                            <span className={`truncate font-medium ${isSel ? 'text-[#00338D] font-semibold' : 'text-[#0F1E36]'}`}>
                              {c.name}
                            </span>
                            <span className="font-mono text-[10.5px] text-[#7A8CA3]">{c.id}</span>
                          </div>
                          <div className="text-[10.5px] text-[#4E607A] truncate">
                            {c.groupSector || c.industryType} · {c.isPilot ? `파일럿 (시스템 ${sysCnt}개)` : '마스터 등록'}
                          </div>
                        </div>
                        <span className={`text-[10.5px] shrink-0 ${c.isPilot ? 'font-semibold text-[#00338D]' : 'text-[#7A8CA3]'}`}>
                          {c.isPilot ? '파일럿' : '마스터'}
                        </span>
                      </button>
                    );
                  })}

                  {filteredDropdownCompanies.length === 0 && (
                    <div className="px-3 py-4 text-center text-[11.5px] text-[#4E607A]">
                      일치하는 계열사가 없습니다.
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11.5px] text-[#4E607A]">
          <span>
            조회 범위:{' '}
            <strong className="text-[#0F1E36]">
              {selectedCompany ? selectedCompany.name : `계열사 전체 (${db.companies.length}개사)`}
            </strong>
          </span>
          <span className="text-[#B8C4D4]">|</span>
          <span className="tabular-nums">
            {availableSystems.length > 0
              ? `운영 시스템 ${availableSystems.length}개`
              : '마스터 등록 전용 (운영 시스템 미배정)'}
          </span>
          {activeMenu !== 'HOME' && (
            <>
              <span className="text-[#B8C4D4]">|</span>
              <button
                type="button"
                onClick={() => setActiveMenu('HOME')}
                className="inline-flex items-center gap-1 text-[#00338D] hover:underline font-medium whitespace-nowrap"
              >
                <Home className="w-3 h-3" />
                <span>Overview</span>
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-1 min-h-0">
        {/* Left Navigation Menu Tree */}
        {sidebarOpen && (
          <aside
            aria-label="솔루션 메뉴 트리"
            className="no-print w-[268px] bg-white border-r border-[#D6DEE8] flex flex-col shrink-0 select-none overflow-y-auto"
          >
            <div className="px-3 py-2 border-b border-[#E4EBF3] bg-[#F7F9FC] flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[#24344D]">
                <FolderTree className="w-3.5 h-3.5 text-[#00338D]" />
                <span>업무 메뉴 트리 (Menu Tree)</span>
              </div>
              <span className="text-[10.5px] text-[#4E607A]">7 Modules</span>
            </div>

            <nav className="py-1.5 flex-1">
              {MENU_TREE.map((group) => {
                const isOpen = expandedGroups[group.id] !== false;
                const hasActive = group.items.some((i) => i.id === activeMenu);
                return (
                  <div key={group.id} className="border-b border-[#ECF1F7] last:border-b-0">
                    <button
                      type="button"
                      onClick={() => toggleGroup(group.id)}
                      aria-expanded={isOpen}
                      className={`w-full px-3 py-2 flex items-center justify-between text-left text-[12px] font-semibold transition-colors ${
                        hasActive ? 'text-[#00338D] bg-[#F3F7FC]' : 'text-[#0F1E36] hover:bg-[#F7F9FC]'
                      }`}
                    >
                      <span className="truncate">{group.title}</span>
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[#4E607A] shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[#4E607A] shrink-0" />
                      )}
                    </button>
                    {isOpen && (
                      <ul className="pb-1 bg-white">
                        {group.items.map((item) => {
                          const isSelected = activeMenu === item.id;
                          return (
                            <li key={item.id}>
                              <button
                                type="button"
                                onClick={() => setActiveMenu(item.id)}
                                className={`w-full pl-5 pr-2.5 py-1.5 text-left text-[11.5px] flex items-center justify-between transition-colors ${
                                  isSelected
                                    ? 'bg-[#E2ECF8] text-[#00338D] font-semibold'
                                    : 'text-[#24344D] hover:bg-[#F3F7FC]'
                                }`}
                              >
                                <span className="truncate">{item.label}</span>
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </nav>

            <div className="p-2.5 border-t border-[#E4EBF3] bg-[#F7F9FC] text-[11px] text-[#4E607A]">
              <div className="font-semibold text-[#24344D]">Business Flow</div>
              <div className="mt-0.5 leading-relaxed">
                홈 → 마스터 → 현황분석 → 원가배부 → 서비스매핑 → 시뮬레이션 → 산출물
              </div>
            </div>
          </aside>
        )}

        {/* Main Workspace */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Breadcrumb + Common Context Filter Bar */}
          <div className="no-print bg-[#F7F9FC] border-b border-[#D6DEE8] px-4 py-1.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 text-[12px] min-w-0">
              <span className="text-[#4E607A]">{activeGroup.title}</span>
              <span className="text-[#7A8CA3]">/</span>
              <span className="font-semibold text-[#0F1E36]">{activeItem.label}</span>
              <span className="hidden xl:inline text-[11px] text-[#4E607A]">
                ({activeItem.enLabel})
              </span>
            </div>

            {/* Common Filter Controls (System, Period, Scenario, Currency Unit) */}
            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              <label className="flex items-center gap-1">
                <span className="text-[#4E607A] whitespace-nowrap">시스템</span>
                <select
                  value={filters.systemId}
                  onChange={(e) => setFilters((prev) => ({ ...prev, systemId: e.target.value }))}
                  aria-label="운영 시스템 필터"
                  className="bg-white border border-[#B8C4D4] rounded-[2px] px-2 py-1 text-[11.5px] text-[#0F1E36] focus:outline-none focus:border-[#00338D] max-w-[185px]"
                >
                  <option value="ALL">전체 시스템</option>
                  {availableSystems.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1">
                <span className="text-[#4E607A] whitespace-nowrap">기준년월</span>
                <select
                  value={filters.year}
                  onChange={(e) => setFilters((prev) => ({ ...prev, year: Number(e.target.value) }))}
                  aria-label="기준연도"
                  className="bg-white border border-[#B8C4D4] rounded-[2px] px-1.5 py-1 text-[11.5px] text-[#0F1E36] tabular-nums"
                >
                  <option value={2024}>2024년</option>
                  <option value={2025}>2025년</option>
                  <option value={2026}>2026년</option>
                </select>
                <select
                  value={filters.month}
                  onChange={(e) => setFilters((prev) => ({ ...prev, month: Number(e.target.value) }))}
                  aria-label="기준월"
                  className="bg-white border border-[#B8C4D4] rounded-[2px] px-1.5 py-1 text-[11.5px] text-[#0F1E36] tabular-nums"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>
                      {m}월
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex items-center gap-1">
                <span className="text-[#4E607A] whitespace-nowrap">시나리오</span>
                <select
                  value={filters.scenarioId}
                  onChange={(e) => setFilters((prev) => ({ ...prev, scenarioId: e.target.value }))}
                  aria-label="시나리오 선택"
                  className="bg-white border border-[#B8C4D4] rounded-[2px] px-2 py-1 text-[11.5px] text-[#0F1E36] max-w-[215px]"
                >
                  {db.scenarios.map((scn) => (
                    <option key={scn.id} value={scn.id}>
                      {scn.name}
                    </option>
                  ))}
                </select>
              </label>

              {/* Currency Unit Switch */}
              <div className="flex items-center border border-[#B8C4D4] rounded-[2px] overflow-hidden" role="group" aria-label="금액 단위 전환">
                {(
                  [
                    { key: 'KRW', label: '원' },
                    { key: 'MAN', label: '만원' },
                    { key: 'MILLION', label: '백만원' },
                  ] as Array<{ key: CurrencyUnit; label: string }>
                ).map((u) => (
                  <button
                    key={u.key}
                    type="button"
                    onClick={() => setFilters((prev) => ({ ...prev, unit: u.key }))}
                    className={`px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                      filters.unit === u.key
                        ? 'bg-[#00338D] text-white'
                        : 'bg-white text-[#24344D] hover:bg-[#EEF2F7]'
                    }`}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Main Content Area */}
          <main className="flex-1 p-4 overflow-y-auto">{children}</main>
        </div>
      </div>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-md">
          {toasts.map((t) => {
            const bg =
              t.type === 'error'
                ? 'bg-[#B81D24] text-white'
                : t.type === 'warning'
                  ? 'bg-[#C86A00] text-white'
                  : t.type === 'success'
                    ? 'bg-[#0E7C47] text-white'
                    : 'bg-[#001D4A] text-white';
            return (
              <div
                key={t.id}
                role="status"
                className={`${bg} px-3.5 py-2.5 rounded-[3px] shadow-md text-[12px] flex items-center justify-between gap-3 border border-black/15`}
              >
                <span>{t.text}</span>
                <button
                  type="button"
                  onClick={() => dismissToast(t.id)}
                  className="text-white/80 hover:text-white text-[11px] font-semibold shrink-0"
                >
                  닫기
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Backup & Restore Modal */}
      <Modal
        open={backupModalOpen}
        title="데이터 백업 및 복원 (JSON Backup / Restore)"
        subtitle="브라우저 LocalStorage에 저장된 전체 Master Data, 시뮬레이션 시나리오 및 Snapshot을 관리합니다."
        onClose={() => setBackupModalOpen(false)}
        widthClass="max-w-lg"
      >
        <div className="space-y-4 text-[12.5px]">
          <div className="p-3 bg-[#F7F9FC] border border-[#D6DEE8] rounded-[2px]">
            <div className="font-semibold text-[#0F1E36] mb-1">1. 전체 데이터 JSON 백업 다운로드</div>
            <p className="text-[11.5px] text-[#4E607A] mb-2.5">
              세아그룹 35개 계열사·시스템·인력·SR 실적({db.srRecords.length.toLocaleString()}건)·원가배부·시나리오 Snapshot을 단일 JSON 파일로 내보냅니다.
            </p>
            <button
              type="button"
              onClick={handleJsonExport}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#00338D] hover:bg-[#00256B] text-white text-[12px] font-medium rounded-[2px]"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON 백업 파일 내보내기</span>
            </button>
          </div>

          <div className="p-3 bg-[#F7F9FC] border border-[#D6DEE8] rounded-[2px]">
            <div className="font-semibold text-[#0F1E36] mb-1">2. JSON 백업 파일 복원</div>
            <p className="text-[11.5px] text-[#4E607A] mb-2.5">
              이전에 저장한 백업 JSON 파일을 선택하면 현재 데이터를 덮어써서 즉시 복원합니다.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleJsonImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-[#EEF2F7] text-[#0F1E36] border border-[#B8C4D4] text-[12px] font-medium rounded-[2px]"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>JSON 백업 파일 불러오기</span>
            </button>
          </div>

          <div className="p-3 bg-[#FFF8F8] border border-[#ECC5C7] rounded-[2px]">
            <div className="font-semibold text-[#B81D24] mb-1">3. 초기 Sample Data 재설정</div>
            <p className="text-[11.5px] text-[#4E607A] mb-2.5">
              모든 사용자 수정사항을 초기화하고 기본 데이터(세아그룹 35개 계열사·파일럿 2개사 상세, 시스템 7개, 인력 20명, SR 1,260건)로 되돌립니다.
            </p>
            <button
              type="button"
              onClick={() => {
                resetSampleData();
                setBackupModalOpen(false);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B81D24] hover:bg-[#99151B] text-white text-[12px] font-medium rounded-[2px]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>초기 Sample Data로 재설정</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[#4E607A]">
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            <span>각 업무 화면 상단 Toolbar에서 테이블별 CSV Import / Export를 바로 사용할 수 있습니다.</span>
          </div>
        </div>
      </Modal>
    </div>
  );
};
