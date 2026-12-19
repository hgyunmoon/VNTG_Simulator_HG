import React, { useState } from 'react';
import { Download, Eye, EyeOff, Printer, RotateCcw } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import { arrayToCsv, downloadTextFile } from '../../engine/csvUtils';
import { formatCurrency, formatFTE, formatMH, formatPercent, formatSignedDelta, getUnitLabel } from '../../utils/formatters';
import { MasterOnlyNotice } from '../common/MasterOnlyNotice';
import { Modal } from '../common/Modal';

// ==========================================
// 06.01 계열사별 대가 산정 명세서 (고객 제공용 vs 내부 검토용)
// ==========================================
export const PricingStatementReportView: React.FC = () => {
  const { filters, activeScenario, activeSimulation, notify } = useSimulator();
  const [audienceMode, setAudienceMode] = useState<'customer' | 'internal'>('customer');

  const isInternal = audienceMode === 'internal';
  const rows = activeSimulation.companySummaries;
  const t = activeSimulation.totals;

  const handleExport = () => {
    const csv = arrayToCsv(
      rows.map((c) => {
        const base: Record<string, unknown> = {
          companyName: c.companyName,
          period: `${activeScenario.contractMonths}개월`,
          basePrice: Math.round(c.baseServiceCost / (1 - activeScenario.parameters.targetMarginRate)),
          slaPrice: Math.round(c.slaIncrementalCost / (1 - activeScenario.parameters.targetMarginRate)),
          specPrice: Math.round(c.specializedServiceCost / (1 - activeScenario.parameters.targetMarginRate)),
          monthlyRecurring: c.monthlyRecurringPrice,
          annualRecurring: c.annualRecurringPrice,
          monthlyAdditional: c.monthlyAdditionalPrice,
          asIsDeltaPct: `${(c.priceDeltaPct * 100).toFixed(1)}%`,
        };
        if (isInternal) {
          base.totalCost = c.totalCost;
          base.corporateOverhead = c.corporateOverheadCost;
          base.targetProfit = c.targetProfit;
          base.marginRate = `${(c.expectedMarginRate * 100).toFixed(1)}%`;
        }
        return base;
      }),
      isInternal
        ? [
            { key: 'companyName', header: '계열사' },
            { key: 'period', header: '계약기간' },
            { key: 'totalCost', header: '월 총원가(내부)' },
            { key: 'corporateOverhead', header: '공통관리비(내부)' },
            { key: 'targetProfit', header: '목표 이익(내부)' },
            { key: 'marginRate', header: '이익률(내부)' },
            { key: 'monthlyRecurring', header: '월 정기 계약대가' },
            { key: 'annualRecurring', header: '연간 정기 계약대가' },
            { key: 'monthlyAdditional', header: '월 추가요청 예상대가' },
            { key: 'asIsDeltaPct', header: 'As-Is 대비 증감률' },
          ]
        : [
            { key: 'companyName', header: '계열사' },
            { key: 'period', header: '계약기간' },
            { key: 'basePrice', header: '기본 제공 서비스 대가' },
            { key: 'slaPrice', header: 'SLA 차등 대가' },
            { key: 'specPrice', header: '계열사 특화 서비스 대가' },
            { key: 'monthlyRecurring', header: '월 정기 계약대가' },
            { key: 'annualRecurring', header: '연간 정기 계약대가' },
            { key: 'monthlyAdditional', header: '월 추가요청 예상대가' },
            { key: 'asIsDeltaPct', header: 'As-Is 대비 증감률' },
          ]
    );
    downloadTextFile(`06_01_대가산정명세서_${audienceMode === 'customer' ? '고객제공용' : '내부검토용'}.csv`, csv);
    notify('대가 산정 명세서 CSV를 내보냈습니다.', 'success');
  };

  const markup =
    activeScenario.parameters.marginMode === 'margin'
      ? 1 / (1 - Math.min(0.95, activeScenario.parameters.targetMarginRate))
      : 1 + activeScenario.parameters.targetMarginRate;

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">06.01 계열사별 대가 산정 명세서 (Pricing Statement)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            시나리오 [{activeScenario.name}] 기준 고객 제출용(원가·이익률 비노출) 및 내부 품의용 명세서를 구분 출력합니다.
          </p>
        </div>
        <div className="no-print flex items-center gap-2">
          <div className="flex items-center border border-[#B8C4D4] rounded-[2px] overflow-hidden text-[12px]">
            <button
              type="button"
              onClick={() => setAudienceMode('customer')}
              className={`px-3 py-1.5 flex items-center gap-1 whitespace-nowrap ${
                audienceMode === 'customer' ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D]'
              }`}
            >
              <EyeOff className="w-3.5 h-3.5" />
              <span>고객 제공용</span>
            </button>
            <button
              type="button"
              onClick={() => setAudienceMode('internal')}
              className={`px-3 py-1.5 flex items-center gap-1 whitespace-nowrap ${
                audienceMode === 'internal' ? 'bg-[#00338D] text-white font-medium' : 'bg-white text-[#24344D]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>내부 검토용</span>
            </button>
          </div>
          <button type="button" onClick={handleExport} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]">
            <Download className="w-3.5 h-3.5" />
            <span>CSV Export</span>
          </button>
          <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]">
            <Printer className="w-3.5 h-3.5" />
            <span>인쇄</span>
          </button>
        </div>
      </div>

      {rows.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="대가 산정 명세서" />
      )}

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-[#E4EBF3] pb-2">
          <div>
            <h2 className="text-[14px] font-bold text-[#0F1E36]">
              {audienceMode === 'customer' ? '[고객 제출용] IT 서비스 운영(SM) 계약대가 산정 명세서' : '[내부 검토용] IT 서비스 운영(SM) 원가·이익 및 계약대가 명세서'}
            </h2>
            <p className="text-[11px] text-[#4E607A]">
              기준시나리오: {activeScenario.name} · 적용 SLA: {activeScenario.slaLevel} · 계약기간: {activeScenario.contractMonths}개월 · {getUnitLabel(filters.unit)}
            </p>
          </div>
          {audienceMode === 'customer' && (
            <span className="text-[11px] font-semibold text-[#0E7C47]">내부 인력원가 및 목표 이익률 비노출 모드</span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">계열사</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">기본 제공 서비스</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">SLA 차등 대가</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">계열사 특화 서비스</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">기타 운영·Tool</th>
                {isInternal && (
                  <>
                    <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">공통관리비(내부)</th>
                    <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">월 총원가(내부)</th>
                    <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">목표이익(율)</th>
                  </>
                )}
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">월 정기 계약대가</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">연간 정기 계약대가</th>
                <th className="px-2 py-2 text-right border-r border-[#DCE4EE]">월 추가요청 예상</th>
                <th className="px-2 py-2 text-right">As-Is 대비 증감</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {rows.map((c) => (
                <tr key={c.companyId} className="hover:bg-[#F3F7FC]">
                  <td className="px-2.5 py-2 font-semibold border-r border-[#ECF1F7]">{c.companyName}</td>
                  <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(Math.round(c.baseServiceCost * markup), filters.unit)}</td>
                  <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(Math.round(c.slaIncrementalCost * markup), filters.unit)}</td>
                  <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(Math.round(c.specializedServiceCost * markup), filters.unit)}</td>
                  <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(Math.round(c.otherOperatingCost * markup), filters.unit)}</td>
                  {isInternal && (
                    <>
                      <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(c.corporateOverheadCost, filters.unit)}</td>
                      <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(c.totalCost, filters.unit)}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-[#0E7C47] border-r border-[#ECF1F7]">
                        {formatCurrency(c.targetProfit, filters.unit)} ({formatPercent(c.expectedMarginRate)})
                      </td>
                    </>
                  )}
                  <td className="px-2 py-2 text-right tabular-nums font-bold text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(c.monthlyRecurringPrice, filters.unit)}</td>
                  <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(c.annualRecurringPrice, filters.unit)}</td>
                  <td className="px-2 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(c.monthlyAdditionalPrice, filters.unit)}</td>
                  <td className={`px-2 py-2 text-right tabular-nums font-medium ${c.priceDeltaMonthly >= 0 ? 'text-[#00338D]' : 'text-[#0E7C47]'}`}>
                    {formatSignedDelta(c.priceDeltaMonthly, filters.unit)} ({(c.priceDeltaPct * 100).toFixed(1)}%)
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-[#EEF2F7] border-t-2 border-[#B8C4D4] font-bold">
              <tr>
                <td className="px-2.5 py-2">합계</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(Math.round(t.baseServiceCost * markup), filters.unit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(Math.round(t.slaIncrementalCost * markup), filters.unit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(Math.round(t.specializedServiceCost * markup), filters.unit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(Math.round(t.otherOperatingCost * markup), filters.unit)}</td>
                {isInternal && (
                  <>
                    <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(t.corporateOverheadCost, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(t.totalCost, filters.unit)}</td>
                    <td className="px-2 py-2 text-right tabular-nums text-[#0E7C47]">{formatCurrency(t.targetProfit, filters.unit)} ({formatPercent(t.expectedMarginRate)})</td>
                  </>
                )}
                <td className="px-2 py-2 text-right tabular-nums text-[#00338D]">{formatCurrency(t.monthlyRecurringPrice, filters.unit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(t.annualRecurringPrice, filters.unit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatCurrency(t.monthlyAdditionalPrice, filters.unit)}</td>
                <td className="px-2 py-2 text-right tabular-nums">{formatSignedDelta(t.priceDeltaMonthly, filters.unit)} ({(t.priceDeltaPct * 100).toFixed(1)}%)</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
};

// ==========================================
// 06.02 서비스별 원가 산출 내역서 (Drill-down to Activity & Employee)
// ==========================================
export const ServiceCostReportView: React.FC = () => {
  const { db, filters, costing, activeSimulation } = useSimulator();
  const [drillServiceId, setDrillServiceId] = useState<string | null>(null);

  const actMap = new Map(db.activities.map((a) => [a.id, a]));
  const empMap = new Map(db.employees.map((e) => [e.id, e]));
  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));

  const drillService = activeSimulation.serviceBreakdowns.find((s) => s.serviceId === drillServiceId) || null;
  const drillMappings = drillServiceId ? db.serviceMappings.filter((m) => m.serviceId === drillServiceId) : [];

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex items-center justify-between">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">06.02 서비스별 원가 산출 내역서 (Service Cost Breakdown &amp; Drill-down)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            서비스 행을 클릭하면 원가를 구성하는 Activity 및 원천 투입인력·공수 근거까지 Drill-down 하여 조회할 수 있습니다.
          </p>
        </div>
      </div>

      {activeSimulation.serviceBreakdowns.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="서비스별 원가 산출 내역" />
      )}

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">Service ID</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">서비스명</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">서비스 유형</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">관련 업무영역 / Activity</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">FTE</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">인력원가</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">운영비</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">Tool비</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">공통관리비 배부</th>
                <th className="px-2.5 py-2 text-right">서비스 총원가 ({getUnitLabel(filters.unit)})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {activeSimulation.serviceBreakdowns.map((s) => (
                <tr
                  key={s.serviceId}
                  onClick={() => setDrillServiceId(s.serviceId)}
                  className={`cursor-pointer ${drillServiceId === s.serviceId ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'}`}
                >
                  <td className="px-2.5 py-2 font-mono text-[11px] text-[#00338D] border-r border-[#ECF1F7]">{s.serviceId}</td>
                  <td className="px-2.5 py-2 font-semibold border-r border-[#ECF1F7]">{s.serviceName}</td>
                  <td className="px-2.5 py-2 border-r border-[#ECF1F7]">{s.category}</td>
                  <td className="px-2.5 py-2 text-[11px] text-[#4E607A] border-r border-[#ECF1F7]">
                    {s.relatedDomainNames.join(', ')} ({s.relatedActivityNames.slice(0, 2).join(', ')})
                  </td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(s.requiredFTE)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.laborCost, filters.unit)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.operatingCost, filters.unit)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.toolCost, filters.unit)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(s.allocatedCost, filters.unit)}</td>
                  <td className="px-2.5 py-2 text-right tabular-nums font-bold text-[#00338D]">{formatCurrency(s.totalCost + s.allocatedCost, filters.unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(drillService)}
        title={`원가 산출 근거 Drill-down — ${drillService?.serviceName}`}
        subtitle="Activity 매핑 비율 및 투입인력별 공수·원가 산정 상세"
        onClose={() => setDrillServiceId(null)}
        widthClass="max-w-4xl"
      >
        {drillService && (
          <div className="space-y-3 text-[12px]">
            <div className="font-semibold text-[#0F1E36]">1. 연결 Activity 매핑 내역</div>
            <table className="w-full border-collapse text-[11.5px] border border-[#D6DEE8]">
              <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2 py-1.5 text-left">Activity</th>
                  <th className="px-2 py-1.5 text-left">적용 조건</th>
                  <th className="px-2 py-1.5 text-right">매핑 배부율</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {drillMappings.map((m) => (
                  <tr key={m.id}>
                    <td className="px-2 py-1.5 font-medium">{m.activityId} {actMap.get(m.activityId)?.name}</td>
                    <td className="px-2 py-1.5 text-[#4E607A]">{m.condition}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold">{formatPercent(m.allocationRate)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="font-semibold text-[#0F1E36] pt-2">2. 원천 투입인력별 Activity 원가 상세</div>
            <div className="max-h-[260px] overflow-y-auto border border-[#D6DEE8]">
              <table className="w-full border-collapse text-[11.5px]">
                <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
                  <tr>
                    <th className="px-2 py-1.5 text-left">계열사</th>
                    <th className="px-2 py-1.5 text-left">Activity</th>
                    <th className="px-2 py-1.5 text-left">투입인력(등급)</th>
                    <th className="px-2 py-1.5 text-right">적용 FTE</th>
                    <th className="px-2 py-1.5 text-right">적용 MH</th>
                    <th className="px-2 py-1.5 text-right">인력원가 ({getUnitLabel(filters.unit)})</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4EBF3]">
                  {costing.activityCosts
                    .filter(
                      (ac) =>
                        (filters.companyId === 'ALL' || ac.companyId === filters.companyId) &&
                        (filters.systemId === 'ALL' || ac.systemId === filters.systemId) &&
                        drillMappings.some((m) => m.activityId === ac.activityId)
                    )
                    .slice(0, 40)
                    .map((ac) => {
                      const mp = drillMappings.find((m) => m.activityId === ac.activityId)!;
                      const emp = empMap.get(ac.employeeId);
                      return (
                        <tr key={`${ac.id}-${mp.id}`}>
                          <td className="px-2 py-1">{compMap.get(ac.companyId)}</td>
                          <td className="px-2 py-1">{actMap.get(ac.activityId)?.name}</td>
                          <td className="px-2 py-1">{emp?.name} ({ac.grade})</td>
                          <td className="px-2 py-1 text-right tabular-nums">{formatFTE(ac.appliedFTE * mp.allocationRate)}</td>
                          <td className="px-2 py-1 text-right tabular-nums">{formatMH(ac.appliedMH * mp.allocationRate)}</td>
                          <td className="px-2 py-1 text-right tabular-nums font-medium">{formatCurrency(Math.round(ac.appliedCost * mp.allocationRate), filters.unit)}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};

// ==========================================
// 06.03 서비스 Catalog 및 계약 범위
// ==========================================
export const ServiceCatalogReportView: React.FC = () => {
  const { db, filters, activeScenario } = useSimulator();
  const compName =
    filters.companyId === 'ALL'
      ? '전 계열사 표준'
      : db.companies.find((c) => c.id === filters.companyId)?.name || filters.companyId;
  const slaInfo = db.slaLevels.find((s) => s.level === activeScenario.slaLevel);

  const catalogRows = db.services
    .filter(
      (svc) =>
        filters.companyId === 'ALL' ||
        svc.companyIds.includes('ALL') ||
        svc.companyIds.includes(filters.companyId)
    )
    .map((svc) => {
      const isIncluded =
        (svc.category === '기본 제공' && activeScenario.selectedBaseServiceIds.includes(svc.id)) ||
        (svc.category === '특화 서비스' && activeScenario.selectedSpecializedServiceIds.includes(svc.id)) ||
        (svc.category === '추가 요청' && activeScenario.selectedAdditionalServiceIds.includes(svc.id));

      return {
        ...svc,
        isIncluded,
        effectiveSLA: svc.category === '추가 요청' ? '개별 협의' : activeScenario.slaLevel,
        effectiveVolume:
          svc.id === 'SVC-BASE-07'
            ? `월 ${activeScenario.parameters.baseSRCount}건 (단순 ${Math.round(activeScenario.parameters.simpleSRRatio * 100)}%)`
            : svc.category === '추가 요청'
              ? `${svc.billingUnit} 종량 과금 (${formatCurrency(svc.unitPrice, filters.unit)})`
              : `${svc.baseWorkload} ${svc.frequency}`,
      };
    });

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex items-center justify-between">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">06.03 서비스 Catalog 및 계약 범위 (Service Catalog &amp; Contract Scope)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            대상: {compName} · 시나리오: {activeScenario.name} · 적용 SLA: {activeScenario.slaLevel} ({slaInfo?.operatingHours})
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            const csv = arrayToCsv(
              catalogRows.map((r) => ({ ...r, incText: r.isIncluded ? '계약 포함' : '제외' })),
              [
                { key: 'id', header: 'Service ID' },
                { key: 'name', header: '서비스명' },
                { key: 'category', header: '서비스 유형' },
                { key: 'incText', header: '계약 포함 여부' },
                { key: 'description', header: '제공 범위' },
                { key: 'effectiveVolume', header: '제공 업무량 / 과금기준' },
                { key: 'frequency', header: '제공 주기' },
                { key: 'effectiveSLA', header: '적용 SLA' },
              ]
            );
            downloadTextFile('06_03_서비스_Catalog.csv', csv);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11.5px] bg-white border border-[#B8C4D4] hover:bg-[#EEF2F7] rounded-[2px]"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Catalog CSV Export</span>
        </button>
      </div>

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <table className="w-full border-collapse text-[12px]">
          <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
            <tr>
              <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">서비스명</th>
              <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">유형</th>
              <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">계약 범위</th>
              <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">제공 범위 설명</th>
              <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">제공 업무량 / 초과 과금기준</th>
              <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">제공 주기</th>
              <th className="px-2.5 py-2 text-center">적용 SLA</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4EBF3]">
            {catalogRows.map((r) => (
              <tr key={r.id} className={r.isIncluded ? 'hover:bg-[#F3F7FC]' : 'bg-[#F4F6F9] text-[#7A8CA3]'}>
                <td className="px-2.5 py-2 font-semibold border-r border-[#ECF1F7]">{r.name}</td>
                <td className="px-2.5 py-2 border-r border-[#ECF1F7]">{r.category}</td>
                <td className={`px-2.5 py-2 text-center font-semibold border-r border-[#ECF1F7] ${r.isIncluded ? 'text-[#0E7C47]' : 'text-[#B81D24]'}`}>
                  {r.isIncluded ? '포함' : '제외'}
                </td>
                <td className="px-2.5 py-2 border-r border-[#ECF1F7]">{r.description}</td>
                <td className="px-2.5 py-2 border-r border-[#ECF1F7]">{r.effectiveVolume}</td>
                <td className="px-2.5 py-2 text-center border-r border-[#ECF1F7]">{r.frequency}</td>
                <td className="px-2.5 py-2 text-center">{r.effectiveSLA}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3 text-[12px]">
        <div className="font-semibold text-[#B81D24] mb-1">계약 공통 제외 범위 (Out of Scope)</div>
        <ul className="list-disc pl-5 text-[#24344D] space-y-0.5">
          <li>인프라(서버·스토리지·네트워크·IDC 상면) 운영 및 OS/DB 하드웨어 교체</li>
          <li>제조 현장 물리 설비 보수, 계측기 교체 및 PLC(Programmable Logic Controller) 제어 로직 변경</li>
          <li>10 M/D 이상 규모의 신규 프로젝트성 기능 개발 (별도 SI 변경 계약으로 협의)</li>
        </ul>
      </div>
    </div>
  );
};

// ==========================================
// 06.04 산정 기준 및 변경 이력 관리
// ==========================================
export const ChangeHistoryView: React.FC = () => {
  const { db, filters, setFilters, setActiveMenu, notify } = useSimulator();
  const snapshots = Object.values(db.scenarioSnapshots);

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex items-center justify-between">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">06.04 산정 기준 및 변경 이력 관리 (Change History &amp; Snapshots)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            기준정보·배부율·매핑·시나리오 변경 이력과 확정된 Snapshot 결과를 관리합니다. Snapshot 저장 시 Master 변경 후에도 과거 결과를 재현합니다.
          </p>
        </div>
      </div>

      {/* Saved Snapshots Panel */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] text-[12px] font-semibold text-[#0F1E36]">
          보존된 시나리오 Snapshot 목록 ({snapshots.length}건)
        </div>
        {snapshots.length === 0 ? (
          <div className="p-4 text-[12px] text-[#4E607A]">
            아직 확정 저장된 Snapshot이 없습니다. <strong>05.03</strong> 또는 <strong>05.05</strong> 화면에서 "시나리오 Snapshot 확정 저장" 버튼을 클릭하면 당시 산정 결과가 영구 보존됩니다.
          </div>
        ) : (
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">Scenario ID</th>
                <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">Snapshot 저장일시</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 총원가</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">월 정기 계약대가</th>
                <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">이익률</th>
                <th className="px-3 py-2 text-center">결과 재현</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {snapshots.map((snap) => (
                <tr key={snap.id} className="hover:bg-[#F3F7FC]">
                  <td className="px-3 py-2 font-mono font-semibold text-[#00338D] border-r border-[#ECF1F7]">{snap.scenarioId}</td>
                  <td className="px-3 py-2 tabular-nums border-r border-[#ECF1F7]">{snap.calculatedAt.slice(0, 19).replace('T', ' ')}</td>
                  <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(snap.totals.totalCost, filters.unit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold border-r border-[#ECF1F7]">{formatCurrency(snap.totals.monthlyRecurringPrice, filters.unit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-[#0E7C47] border-r border-[#ECF1F7]">{formatPercent(snap.totals.expectedMarginRate)}</td>
                  <td className="px-3 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => {
                        setFilters((prev) => ({ ...prev, scenarioId: snap.scenarioId }));
                        setActiveMenu('05.03');
                        notify(`Snapshot [${snap.scenarioId}] 결과를 불러왔습니다.`, 'info');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#EEF2F7] hover:bg-[#D8E4F2] rounded-[2px]"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>재현 조회</span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Change History Log */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="px-3.5 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] text-[12px] font-semibold text-[#0F1E36]">
          기준정보 및 산정 기준 변경 이력 ({db.changeHistory.length}건)
        </div>
        <div className="overflow-x-auto max-h-[400px]">
          <table className="w-full border-collapse text-[11.5px]">
            <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">Version</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">변경일시</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">변경 대상 메뉴</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">변경 대상 데이터</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">변경 전</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">변경 후</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">변경 사유</th>
                <th className="px-2.5 py-2 text-center">적용기간</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {db.changeHistory.map((h) => (
                <tr key={h.id} className="hover:bg-[#F3F7FC]">
                  <td className="px-2.5 py-1.5 font-mono text-[#00338D] font-semibold border-r border-[#ECF1F7]">{h.versionId}</td>
                  <td className="px-2.5 py-1.5 tabular-nums border-r border-[#ECF1F7]">{h.changedAt}</td>
                  <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{h.targetMenu}</td>
                  <td className="px-2.5 py-1.5 font-medium border-r border-[#ECF1F7]">{h.targetEntity}</td>
                  <td className="px-2.5 py-1.5 text-[#4E607A] border-r border-[#ECF1F7]">{h.beforeValue}</td>
                  <td className="px-2.5 py-1.5 text-[#0F1E36] border-r border-[#ECF1F7]">{h.afterValue}</td>
                  <td className="px-2.5 py-1.5 border-r border-[#ECF1F7]">{h.reason}</td>
                  <td className="px-2.5 py-1.5 text-center tabular-nums">{h.effectivePeriod}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
