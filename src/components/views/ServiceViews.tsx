import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, Plus, Trash2 } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';
import {
  SLALevel,
  ScopeStatus,
  ServiceCategoryType,
  ServiceItem,
  ServiceMapping,
  TechGrade,
} from '../../types/domain';
import { formatCurrency, formatFTE, formatMH, formatPercent, getUnitLabel } from '../../utils/formatters';
import { MasterOnlyNotice } from '../common/MasterOnlyNotice';
import { Modal } from '../common/Modal';

// Reusable Service Category Table & Modal for 04.01, 04.03, 04.04
const ServiceCategoryEditor: React.FC<{
  category: '기본 제공' | '특화 서비스' | '추가 요청';
  title: string;
  subtitle: string;
}> = ({ category, title, subtitle }) => {
  const { db, filters, mappingResult, upsertService, deleteService, notify } = useSimulator();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceItem | null>(null);
  const [isNew, setIsNew] = useState(false);

  const actMap = new Map(db.activities.map((a) => [a.id, a.name]));
  const compMap = new Map(db.companies.map((c) => [c.id, c.name]));

  const rows = db.services.filter(
    (s) =>
      s.category === category &&
      (filters.companyId === 'ALL' ||
        s.companyIds.includes('ALL') ||
        s.companyIds.includes(filters.companyId))
  );
  const avgHourlyCost =
    db.gradeRates.reduce((s, g) => s + g.hourlyLaborCost, 0) / Math.max(1, db.gradeRates.length);

  const openNew = () => {
    setEditing({
      id: `SVC-${category === '기본 제공' ? 'BASE' : category === '특화 서비스' ? 'SPEC' : 'ADD'}-${String(rows.length + 1).padStart(2, '0')}`,
      name: '',
      category,
      companyIds: ['ALL'],
      systemIds: ['ALL'],
      description: '',
      activityIds: ['ACT-01'],
      baseOperatingHours: '평일 09:00-18:00',
      baseWorkload: 10,
      baseSRCount: category === '기본 제공' ? 100 : 0,
      simpleSRRatio: 0.7,
      complexSRRatio: 0.3,
      simpleSRStandardMH: 0.5,
      complexSRStandardMH: 2.0,
      frequency: '월간',
      requiredFTE: 0.5,
      requiredMH: 80,
      toolCost: 0,
      extraOperatingCost: 0,
      baseServiceCost: 4000000,
      unitPrice: category === '추가 요청' ? 200000 : 0,
      standardMH: 2.0,
      requiredGrade: '중급',
      billingUnit: category === '추가 요청' ? '건당' : '월정액',
      isSeparateSI: false,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });
    setIsNew(true);
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !editing.id.trim() || !editing.name.trim()) {
      notify('Service ID와 서비스명을 입력해 주세요.', 'error');
      return;
    }
    if (editing.baseWorkload < 0 || editing.baseServiceCost < 0 || editing.unitPrice < 0) {
      notify('업무량, 원가, 단가는 음수일 수 없습니다.', 'error');
      return;
    }
    upsertService(editing, isNew);
    setModalOpen(false);
  };

  const baseSRService = db.services.find((s) => s.id === 'SVC-BASE-07');
  const baseSRComputedCost = baseSRService
    ? Math.round(
        baseSRService.baseSRCount *
          (baseSRService.simpleSRRatio * baseSRService.simpleSRStandardMH +
            baseSRService.complexSRRatio * baseSRService.complexSRStandardMH) *
          avgHourlyCost
      )
    : 0;

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">{title}</h1>
          <p className="text-[11.5px] text-[#4E607A]">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{category} 서비스 등록</span>
        </button>
      </div>

      {category === '기본 제공' && baseSRService && (
        <div className="bg-[#F3F7FC] border border-[#B8CDE8] rounded-[3px] p-3 text-[12px] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-semibold text-[#00256B]">
              기본 제공 SR 처리원가 산정 검증 (월 기본 한도: {baseSRService.baseSRCount}건 기준, 기존 운영인력 원가와 중복 계상 방지)
            </div>
            <div className="text-[11.5px] text-[#24344D] mt-0.5 tabular-nums">
              단순 SR {Math.round(baseSRService.baseSRCount * baseSRService.simpleSRRatio)}건 × {baseSRService.simpleSRStandardMH}MH +
              복합 SR {Math.round(baseSRService.baseSRCount * baseSRService.complexSRRatio)}건 × {baseSRService.complexSRStandardMH}MH =
              총 필요공수 <strong>{(baseSRService.baseSRCount * (baseSRService.simpleSRRatio * baseSRService.simpleSRStandardMH + baseSRService.complexSRRatio * baseSRService.complexSRStandardMH)).toFixed(1)} MH</strong> ·
              표준 처리원가 <strong>{formatCurrency(baseSRComputedCost, filters.unit, true)}</strong>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditing({ ...baseSRService });
              setIsNew(false);
              setModalOpen(true);
            }}
            className="px-2.5 py-1 bg-white border border-[#00338D] text-[#00338D] text-[11.5px] font-medium rounded-[2px] hover:bg-[#E2ECF8]"
          >
            기본 SR 한도·비율 수정
          </button>
        </div>
      )}

      {rows.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel={`${category} 서비스`} />
      )}

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">Service ID</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">서비스명</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">적용 계열사</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">포함 Activity</th>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE]">운영시간 / 주기</th>
                <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">기본 업무량</th>
                {category === '추가 요청' ? (
                  <>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">표준MH</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">건당 원가</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">건당 대가</th>
                    <th className="px-2.5 py-2 text-center border-r border-[#DCE4EE]">과금단위 / SI</th>
                  </>
                ) : (
                  <>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">매핑 FTE</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">Tool·추가비</th>
                    <th className="px-2.5 py-2 text-right border-r border-[#DCE4EE]">매핑 집계원가 ({getUnitLabel(filters.unit)})</th>
                  </>
                )}
                <th className="px-2.5 py-2 text-center">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {rows.map((svc) => {
                const mapped = mappingResult.serviceTotals.find((m) => m.serviceId === svc.id);
                return (
                  <tr key={svc.id} className="hover:bg-[#F3F7FC]">
                    <td className="px-2.5 py-2 font-mono text-[11px] font-semibold text-[#00338D] border-r border-[#ECF1F7]">{svc.id}</td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7]">
                      <div className="font-semibold text-[#0F1E36]">{svc.name}</div>
                      <div className="text-[10.5px] text-[#4E607A] max-w-xs truncate">{svc.description}</div>
                    </td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] text-[11.5px]">
                      {svc.companyIds.includes('ALL')
                        ? '전 계열사'
                        : svc.companyIds.map((id) => compMap.get(id) || id).join(', ')}
                    </td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] text-[11px]">
                      {svc.activityIds.map((aid) => `${aid}(${actMap.get(aid) || ''})`).join(', ')}
                    </td>
                    <td className="px-2.5 py-2 border-r border-[#ECF1F7] text-[11.5px]">
                      {svc.baseOperatingHours} / {svc.frequency}
                    </td>
                    <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">
                      {svc.id === 'SVC-BASE-07' ? `${svc.baseSRCount}건` : svc.baseWorkload.toLocaleString()}
                    </td>
                    {category === '추가 요청' ? (
                      <>
                        <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{svc.standardMH.toFixed(1)}</td>
                        <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(svc.baseServiceCost, filters.unit)}</td>
                        <td className="px-2.5 py-2 text-right tabular-nums font-semibold text-[#00338D] border-r border-[#ECF1F7]">{formatCurrency(svc.unitPrice, filters.unit)}</td>
                        <td className="px-2.5 py-2 text-center border-r border-[#ECF1F7]">{svc.billingUnit} {svc.isSeparateSI ? '(별도SI)' : ''}</td>
                      </>
                    ) : (
                      <>
                        <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(mapped?.mappedFTE ?? svc.requiredFTE)}</td>
                        <td className="px-2.5 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(svc.toolCost + svc.extraOperatingCost, filters.unit)}</td>
                        <td className="px-2.5 py-2 text-right tabular-nums font-semibold text-[#00338D] border-r border-[#ECF1F7]">
                          {formatCurrency(mapped?.mappedCost ?? svc.baseServiceCost, filters.unit)}
                        </td>
                      </>
                    )}
                    <td className="px-2.5 py-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditing({ ...svc });
                            setIsNew(false);
                            setModalOpen(true);
                          }}
                          aria-label={`${svc.name} 수정`}
                          className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteService(svc.id)}
                          aria-label={`${svc.name} 삭제`}
                          className="p-1 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={isNew ? `${category} 서비스 등록` : `서비스 수정 — ${editing?.name}`}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button type="submit" form="svc-form" className="px-3 py-1.5 text-[12px] font-medium bg-[#00338D] text-white rounded-[2px]">저장</button>
          </>
        }
      >
        {editing && (
          <form id="svc-form" onSubmit={handleSave} className="grid grid-cols-2 gap-3 text-[12px]">
            <label className="block">
              <span className="text-[#24344D] font-medium">Service ID *</span>
              <input type="text" value={editing.id} disabled={!isNew} onChange={(e) => setEditing({ ...editing, id: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] disabled:bg-[#EEF2F7]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">서비스명 *</span>
              <input type="text" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">서비스 설명</span>
              <textarea rows={2} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기본 운영시간</span>
              <input type="text" value={editing.baseOperatingHours} onChange={(e) => setEditing({ ...editing, baseOperatingHours: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기본 업무량</span>
              <input type="number" min={0} value={editing.baseWorkload} onChange={(e) => setEditing({ ...editing, baseWorkload: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            {editing.id === 'SVC-BASE-07' && (
              <>
                <label className="block">
                  <span className="text-[#24344D] font-medium">기본 제공 SR 건수 (월)</span>
                  <input type="number" min={0} value={editing.baseSRCount} onChange={(e) => setEditing({ ...editing, baseSRCount: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
                </label>
                <label className="block">
                  <span className="text-[#24344D] font-medium">단순 SR 비율 (%)</span>
                  <input type="number" min={0} max={100} value={Math.round(editing.simpleSRRatio * 100)} onChange={(e) => {
                    const sr = Math.min(1, Math.max(0, Number(e.target.value) / 100));
                    setEditing({ ...editing, simpleSRRatio: sr, complexSRRatio: Number((1 - sr).toFixed(2)) });
                  }} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
                </label>
              </>
            )}
            <label className="block">
              <span className="text-[#24344D] font-medium">Tool·추가 운영비 (원)</span>
              <input type="number" min={0} step={100000} value={editing.toolCost} onChange={(e) => setEditing({ ...editing, toolCost: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">기준 원가 / 건당 원가 (원)</span>
              <input type="number" min={0} step={10000} value={editing.baseServiceCost} onChange={(e) => setEditing({ ...editing, baseServiceCost: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            {category === '추가 요청' && (
              <>
                <label className="block">
                  <span className="text-[#24344D] font-medium">건당 대가 (원)</span>
                  <input type="number" min={0} step={10000} value={editing.unitPrice} onChange={(e) => setEditing({ ...editing, unitPrice: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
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
              </>
            )}
          </form>
        )}
      </Modal>
    </div>
  );
};

// 04.01
export const BaseServiceView: React.FC = () => (
  <ServiceCategoryEditor
    category="기본 제공"
    title="04.01 기본 제공 서비스 관리 (Base SM Services)"
    subtitle="모든 고객에게 기본적으로 제공하는 표준 SM 서비스 범위 및 기본 SR 한도(월 100건)를 관리합니다."
  />
);

// 04.02 SLA Level 및 대응기준 관리
export const SLALevelView: React.FC = () => {
  const { db, filters, updateSLALevel } = useSimulator();
  const [editing, setEditing] = useState<SLALevel | null>(null);
  const basicCost = db.slaLevels.find((s) => s.level === 'Basic')?.totalRequiredCost ?? 0;

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5">
        <h1 className="text-[15px] font-semibold text-[#0F1E36]">04.02 SLA Level 및 대응기준 관리 (SLA Level &amp; Incremental Cost)</h1>
        <p className="text-[11.5px] text-[#4E607A]">
          Basic / Standard / Premium SLA 대응 수준과 추가 운영인력·비상대기 비용을 정의합니다. SLA 증분원가는 Basic 기준을 차감하여 중복을 방지합니다.
        </p>
      </div>

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <table className="w-full border-collapse text-[12px]">
          <thead className="bg-[#EEF2F7] border-b border-[#C4D0DF]">
            <tr>
              <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">SLA ID</th>
              <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">SLA Level</th>
              <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">서비스 운영시간</th>
              <th className="px-3 py-2 text-center border-r border-[#DCE4EE]">야간/휴일</th>
              <th className="px-3 py-2 text-left border-r border-[#DCE4EE]">목표 응답 / 복구시간</th>
              <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">비상대기(명)</th>
              <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">추가 필요 FTE</th>
              <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">비상대기 비용</th>
              <th className="px-3 py-2 text-right border-r border-[#DCE4EE]">SLA 증분원가 ({getUnitLabel(filters.unit)})</th>
              <th className="px-3 py-2 text-center">수정</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4EBF3]">
            {db.slaLevels.map((sla) => {
              const incremental = Math.max(0, sla.totalRequiredCost - basicCost);
              return (
                <tr key={sla.id} className="hover:bg-[#F3F7FC]">
                  <td className="px-3 py-2 font-mono text-[11px] text-[#00338D] border-r border-[#ECF1F7]">{sla.id}</td>
                  <td className="px-3 py-2 font-bold border-r border-[#ECF1F7]">{sla.level}</td>
                  <td className="px-3 py-2 border-r border-[#ECF1F7]">{sla.operatingHours}</td>
                  <td className="px-3 py-2 text-center border-r border-[#ECF1F7]">
                    야간 {sla.nightSupport ? 'Y' : 'N'} / 휴일 {sla.holidaySupport ? 'Y' : 'N'}
                  </td>
                  <td className="px-3 py-2 border-r border-[#ECF1F7]">{sla.targetResponseTime} / {sla.targetResolutionTime}</td>
                  <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{sla.standbyHeadcount}</td>
                  <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(sla.extraFTE)}</td>
                  <td className="px-3 py-2 text-right tabular-nums border-r border-[#ECF1F7]">{formatCurrency(sla.standbyCost, filters.unit)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold text-[#00338D] border-r border-[#ECF1F7]">
                    +{formatCurrency(incremental, filters.unit)}
                  </td>
                  <td className="px-3 py-2 text-center">
                    <button
                      type="button"
                      onClick={() => setEditing({ ...sla })}
                      aria-label={`SLA ${sla.level} 수정`}
                      className="p-1 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal
        open={Boolean(editing)}
        title={`SLA 대응기준 수정 — ${editing?.level}`}
        onClose={() => setEditing(null)}
        footer={
          <>
            <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button
              type="button"
              onClick={() => {
                if (editing) {
                  updateSLALevel(editing);
                  setEditing(null);
                }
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
              <span className="text-[#24344D] font-medium">서비스 운영시간</span>
              <input type="text" value={editing.operatingHours} onChange={(e) => setEditing({ ...editing, operatingHours: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">목표 응답시간</span>
              <input type="text" value={editing.targetResponseTime} onChange={(e) => setEditing({ ...editing, targetResponseTime: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">목표 복구시간</span>
              <input type="text" value={editing.targetResolutionTime} onChange={(e) => setEditing({ ...editing, targetResolutionTime: e.target.value })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">추가 필요 FTE</span>
              <input type="number" step="0.1" min={0} value={editing.extraFTE} onChange={(e) => setEditing({ ...editing, extraFTE: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">비상대기 비용 (원)</span>
              <input type="number" step={100000} min={0} value={editing.standbyCost} onChange={(e) => setEditing({ ...editing, standbyCost: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">SLA 수준 총 필요원가 (원)</span>
              <input type="number" step={100000} min={0} value={editing.totalRequiredCost} onChange={(e) => setEditing({ ...editing, totalRequiredCost: Number(e.target.value) })} className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums" />
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
};

// 04.03
export const SpecializedServiceView: React.FC = () => (
  <ServiceCategoryEditor
    category="특화 서비스"
    title="04.03 계열사 특화 서비스 관리 (Company-Specialized Services)"
    subtitle="제조 계열사 MES–Level2 E2E 모니터링, 생산 데이터 정합성 관리, 공정 이상 탐지 등 특화 서비스와 증분원가를 관리합니다."
  />
);

// 04.04
export const AdditionalServiceView: React.FC = () => (
  <ServiceCategoryEditor
    category="추가 요청"
    title="04.04 선택·추가 요청 서비스 관리 (Selective / On-Demand SM Services)"
    subtitle="인터페이스 연결 개발, 화면·기능 개선 등 SI 성격을 띠나 SM에서 일회성으로 관리·수행하는 선택 서비스와 기본 제공량 초과 SR·분석 Report 기준을 관리합니다."
  />
);

// 04.05 Activity–Service Mapping 결과 (3-pane + SVG Flow Diagram)
export const ActivityServiceMappingView: React.FC = () => {
  const { db, filters, mappingResult, upsertServiceMapping, deleteServiceMapping, notify } = useSimulator();
  const [selectedActId, setSelectedActId] = useState<string>(db.activities[0]?.id || 'ACT-01');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ServiceMapping | null>(null);
  const [isNew, setIsNew] = useState(false);

  const actMap = new Map(db.activities.map((a) => [a.id, a]));
  const svcMap = new Map(db.services.map((s) => [s.id, s]));

  const selectedActMaps = db.serviceMappings.filter((m) => m.activityId === selectedActId);
  const selectedActInfo = mappingResult.activityMappings.find((a) => a.activityId === selectedActId);

  const categoryOptions: ServiceCategoryType[] = ['기본 제공', 'SLA 차등', '특화 서비스', '추가 요청', '제외 범위'];
  const allTargetServices = [
    ...db.services.map((s) => ({ id: s.id, name: `[${s.category}] ${s.name}`, category: s.category as ServiceCategoryType })),
    ...db.slaLevels.map((sla) => ({ id: sla.id, name: `[SLA 차등] SLA ${sla.level} 대응`, category: 'SLA 차등' as ServiceCategoryType })),
    { id: 'SVC-EXCL-PLC', name: '[제외 범위] PLC 로직/물리 설비 보수', category: '제외 범위' as ServiceCategoryType },
    { id: 'SVC-EXCL-INFRA', name: '[제외 범위] 인프라·하드웨어 운영', category: '제외 범위' as ServiceCategoryType },
  ];

  // Prepare SVG diagram nodes
  const svgActY = useMemo(() => {
    return mappingResult.activityMappings.map((a, idx) => ({
      ...a,
      y: 26 + idx * 32,
    }));
  }, [mappingResult.activityMappings]);

  const svgSvcNodes = useMemo(() => {
    const topSvcs = mappingResult.serviceTotals.slice(0, 14);
    return topSvcs.map((s, idx) => ({
      ...s,
      y: 26 + idx * 32,
    }));
  }, [mappingResult.serviceTotals]);

  const svgActPos = new Map(svgActY.map((a) => [a.activityId, a.y]));
  const svgSvcPos = new Map(svgSvcNodes.map((s) => [s.serviceId, s.y]));

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold text-[#0F1E36]">04.05 Activity–Service Mapping 결과 (Cost-to-Service Re-Mapping)</h1>
          <p className="text-[11.5px] text-[#4E607A]">
            03번 메뉴에서 산정한 Activity별 원가를 고객 판매 단위인 서비스 카테고리로 배부·재구성하고 제외 범위 원가를 보존합니다.
          </p>
        </div>
        <div className="flex items-center gap-3 text-[12px] tabular-nums">
          <span>Activity Pool 합계: <strong>{formatCurrency(mappingResult.totalPoolCost, filters.unit, true)}</strong></span>
          <span>서비스 재배부 합계: <strong className="text-[#00338D]">{formatCurrency(mappingResult.totalMappedCost, filters.unit, true)}</strong></span>
          <span>제외 범위 보존원가: <strong className="text-[#4E607A]">{formatCurrency(mappingResult.excludedScopeCost, filters.unit, true)}</strong></span>
        </div>
      </div>

      {mappingResult.totalPoolCost === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="Activity–Service 원가 매핑" />
      )}

      {/* Validation Status Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {mappingResult.issues.map((iss) => (
          <div
            key={iss.id}
            className={`px-3 py-2 border rounded-[3px] text-[11.5px] flex items-center gap-2 ${
              iss.severity === '오류' ? 'bg-[#FFF5F5] border-[#ECC5C7] text-[#B81D24]' : 'bg-white border-[#D6DEE8] text-[#0F1E36]'
            }`}
          >
            {iss.severity === '오류' ? <AlertTriangle className="w-4 h-4 shrink-0 text-[#B81D24]" /> : <CheckCircle2 className="w-4 h-4 shrink-0 text-[#0E7C47]" />}
            <div>
              <div className="font-semibold">{iss.category}</div>
              <div className="text-[#4E607A]">{iss.message}</div>
            </div>
          </div>
        ))}
      </div>

      {/* 3-Pane Mapping Workbench */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Activity Costs */}
        <div className="lg:col-span-4 bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
          <div className="px-3 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] text-[12px] font-semibold text-[#0F1E36]">
            좌측: Activity 원가 ({getUnitLabel(filters.unit)})
          </div>
          <div className="overflow-y-auto max-h-[400px]">
            <table className="w-full border-collapse text-[11.5px]">
              <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2 py-1.5 text-left border-r border-[#DCE4EE]">Activity</th>
                  <th className="px-2 py-1.5 text-right border-r border-[#DCE4EE]">원가</th>
                  <th className="px-2 py-1.5 text-right">매핑률</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {mappingResult.activityMappings.map((a) => (
                  <tr
                    key={a.activityId}
                    onClick={() => setSelectedActId(a.activityId)}
                    className={`cursor-pointer ${selectedActId === a.activityId ? 'bg-[#E2ECF8]' : 'hover:bg-[#F3F7FC]'}`}
                  >
                    <td className="px-2 py-1.5 border-r border-[#ECF1F7]">
                      <div className="font-mono text-[10.5px] text-[#00338D]">{a.activityId} · {a.domainName}</div>
                      <div className="font-medium text-[#0F1E36]">{a.activityName}</div>
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">
                      {formatCurrency(a.poolCost, filters.unit)}
                    </td>
                    <td className={`px-2 py-1.5 text-right tabular-nums font-semibold ${a.isValid ? 'text-[#0E7C47]' : 'text-[#B81D24]'}`}>
                      {formatPercent(a.totalRate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Center: Mapping Editor for Selected Activity */}
        <div className="lg:col-span-4 bg-white border border-[#D6DEE8] rounded-[3px] p-3 flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-[#E4EBF3] pb-2 mb-2.5">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-[#0F1E36] truncate">
                중앙: 매핑 상세 — {selectedActId} {actMap.get(selectedActId)?.name}
              </div>
              <div className="text-[11px] text-[#4E607A]">
                합계 배부율: <strong className={selectedActInfo?.isValid ? 'text-[#0E7C47]' : 'text-[#B81D24]'}>{formatPercent(selectedActInfo?.totalRate ?? 0)}</strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditing({
                  id: `MAP-${Date.now().toString().slice(-4)}`,
                  activityId: selectedActId,
                  serviceId: 'SVC-BASE-01',
                  serviceCategory: '기본 제공',
                  condition: '기본 제공 범위',
                  allocationRate: 0.1,
                  scopeType: '기본 범위',
                });
                setIsNew(true);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#00338D] hover:bg-[#00256B] text-white rounded-[2px] whitespace-nowrap shrink-0"
            >
              <Plus className="w-3 h-3 shrink-0" />
              <span>매핑 추가</span>
            </button>
          </div>

          <div className="space-y-2 flex-1 overflow-y-auto max-h-[340px]">
            {selectedActMaps.map((m) => {
              const svcName =
                svcMap.get(m.serviceId)?.name ||
                db.slaLevels.find((s) => s.id === m.serviceId)?.level ||
                m.serviceId;
              return (
                <div key={m.id} className="border border-[#D6DEE8] rounded-[2px] p-2.5 bg-[#F7F9FC] text-[11.5px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F1E36]">{svcName}</span>
                    <div className="flex items-center gap-1">
                      <span className="font-mono font-semibold text-[#00338D] tabular-nums">{formatPercent(m.allocationRate)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing({ ...m });
                          setIsNew(false);
                          setModalOpen(true);
                        }}
                        aria-label="매핑 수정"
                        className="p-0.5 text-[#00338D] hover:bg-[#E2ECF8] rounded-[2px]"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteServiceMapping(m.id)}
                        aria-label="매핑 삭제"
                        className="p-0.5 text-[#B81D24] hover:bg-[#FDECEC] rounded-[2px]"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                  <div className="text-[11px] text-[#4E607A] mt-1">
                    {m.serviceCategory} · {m.scopeType} · {m.condition}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: Aggregated Services */}
        <div className="lg:col-span-4 bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
          <div className="px-3 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8] text-[12px] font-semibold text-[#0F1E36]">
            우측: 서비스별 집계 원가 ({getUnitLabel(filters.unit)})
          </div>
          <div className="overflow-y-auto max-h-[400px]">
            <table className="w-full border-collapse text-[11.5px]">
              <thead className="sticky top-0 bg-[#EEF2F7] border-b border-[#C4D0DF]">
                <tr>
                  <th className="px-2 py-1.5 text-left border-r border-[#DCE4EE]">서비스명</th>
                  <th className="px-2 py-1.5 text-left border-r border-[#DCE4EE]">구분</th>
                  <th className="px-2 py-1.5 text-right border-r border-[#DCE4EE]">FTE</th>
                  <th className="px-2 py-1.5 text-right">집계 원가</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF3]">
                {mappingResult.serviceTotals.map((st) => (
                  <tr key={st.serviceId} className="hover:bg-[#F3F7FC]">
                    <td className="px-2 py-1.5 font-medium border-r border-[#ECF1F7]">{st.serviceName}</td>
                    <td className="px-2 py-1.5 border-r border-[#ECF1F7] text-[11px] text-[#4E607A]">{st.category}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums border-r border-[#ECF1F7]">{formatFTE(st.mappedFTE)}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums font-semibold text-[#00338D]">
                      {formatCurrency(st.mappedCost, filters.unit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Interactive SVG Flow Diagram */}
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3.5">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-[13px] font-semibold text-[#0F1E36]">Activity → Service 원가 연결 Diagram (선택 Activity 강조)</h2>
          <span className="text-[11px] text-[#4E607A]">좌측 Activity 행을 클릭하면 해당 연결선이 파란색으로 강조됩니다.</span>
        </div>
        <div className="overflow-x-auto">
          <svg viewBox="0 0 980 470" className="w-full min-w-[760px] h-[440px] bg-[#F7F9FC] border border-[#E4EBF3]">
            {/* Connection Lines */}
            {db.serviceMappings.map((m) => {
              const y1 = svgActPos.get(m.activityId);
              const y2 = svgSvcPos.get(m.serviceId);
              if (y1 === undefined || y2 === undefined) return null;
              const isSelected = m.activityId === selectedActId;
              const strokeColor = isSelected
                ? '#00338D'
                : m.serviceCategory === '제외 범위'
                  ? '#B81D24'
                  : '#C4D0DF';
              return (
                <path
                  key={m.id}
                  d={`M 290 ${y1} C 460 ${y1}, 500 ${y2}, 670 ${y2}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected ? Math.max(2, m.allocationRate * 6) : 1.2}
                  strokeOpacity={isSelected ? 0.9 : 0.55}
                />
              );
            })}

            {/* Left Activity Nodes */}
            {svgActY.map((a) => {
              const isSel = a.activityId === selectedActId;
              return (
                <g key={a.activityId} onClick={() => setSelectedActId(a.activityId)} style={{ cursor: 'pointer' }}>
                  <rect
                    x={16}
                    y={a.y - 12}
                    width={274}
                    height={24}
                    rx={2}
                    fill={isSel ? '#00338D' : '#ffffff'}
                    stroke={isSel ? '#00256B' : '#B8C4D4'}
                  />
                  <text x={24} y={a.y + 4} fontSize={11} fill={isSel ? '#ffffff' : '#0F1E36'} fontWeight={isSel ? 600 : 400}>
                    {a.activityId} {a.activityName.slice(0, 17)}
                  </text>
                </g>
              );
            })}

            {/* Right Service Nodes */}
            {svgSvcNodes.map((s) => (
              <g key={s.serviceId}>
                <rect x={670} y={s.y - 12} width={294} height={24} rx={2} fill="#ffffff" stroke="#B8C4D4" />
                <text x={678} y={s.y + 4} fontSize={11} fill="#0F1E36" fontWeight={500}>
                  [{s.category}] {s.serviceName.slice(0, 18)}
                </text>
              </g>
            ))}
          </svg>
        </div>
      </div>

      <Modal
        open={modalOpen}
        title={isNew ? 'Activity–Service 매핑 추가' : 'Activity–Service 매핑 수정'}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-1.5 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px]">취소</button>
            <button
              type="button"
              onClick={() => {
                if (!editing) return;
                if (editing.allocationRate < 0 || editing.allocationRate > 1) {
                  notify('매핑 배부율은 0% ~ 100% 사이여야 합니다.', 'error');
                  return;
                }
                upsertServiceMapping(editing, isNew);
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
              <span className="text-[#24344D] font-medium">대상 서비스 / SLA / 제외 범위</span>
              <select
                value={editing.serviceId}
                onChange={(e) => {
                  const opt = allTargetServices.find((o) => o.id === e.target.value);
                  setEditing({
                    ...editing,
                    serviceId: e.target.value,
                    serviceCategory: opt?.category || editing.serviceCategory,
                    scopeType: opt?.category === '제외 범위' ? '제외 범위' : opt?.category === '기본 제공' ? '기본 범위' : '추가 범위',
                  });
                }}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              >
                {allTargetServices.map((opt) => (
                  <option key={opt.id} value={opt.id}>{opt.name}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">서비스 카테고리</span>
              <select
                value={editing.serviceCategory}
                onChange={(e) => setEditing({ ...editing, serviceCategory: e.target.value as ServiceCategoryType })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              >
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-[#24344D] font-medium">매핑 배부율 (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                value={Math.round(editing.allocationRate * 100)}
                onChange={(e) => setEditing({ ...editing, allocationRate: Number(e.target.value) / 100 })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px] tabular-nums"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[#24344D] font-medium">적용 조건 (Condition)</span>
              <input
                type="text"
                value={editing.condition}
                onChange={(e) => setEditing({ ...editing, condition: e.target.value })}
                className="mt-1 w-full px-2.5 py-1.5 border border-[#B8C4D4] rounded-[2px]"
              />
            </label>
          </div>
        )}
      </Modal>
    </div>
  );
};

// 04.06 서비스 제공 범위 및 제외 범위 관리 (Scope Matrix)
export const ServiceScopeMatrixView: React.FC = () => {
  const { db, filters, updateServiceScope } = useSimulator();
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null);

  const visibleSystems = useMemo(() => {
    return db.systems.filter(
      (s) =>
        (filters.companyId === 'ALL' || s.companyId === filters.companyId) &&
        (filters.systemId === 'ALL' || s.id === filters.systemId)
    );
  }, [db.systems, filters.companyId, filters.systemId]);

  const scopeLookup = useMemo(() => {
    const map = new Map<string, (typeof db.serviceScopes)[number]>();
    db.serviceScopes.forEach((sc) => {
      map.set(`${sc.serviceId}::${sc.systemId}`, sc);
    });
    return map;
  }, [db.serviceScopes]);

  const statusOptions: ScopeStatus[] = ['기본 제공', 'SLA 차등', '특화 서비스', '추가 요청', '제외'];
  const selectedScope = db.serviceScopes.find((s) => s.id === selectedScopeId) || null;

  const statusColors: Record<ScopeStatus, string> = {
    '기본 제공': 'bg-[#EBF2FA] text-[#00256B]',
    'SLA 차등': 'bg-[#FFF6EB] text-[#A85800]',
    '특화 서비스': 'bg-[#ECF7F1] text-[#0E7C47]',
    '추가 요청': 'bg-[#EEF2FA] text-[#005EB8]',
    '제외': 'bg-[#EEF2F7] text-[#4E607A]',
  };

  return (
    <div className="space-y-3">
      <div className="bg-white border border-[#D6DEE8] rounded-[3px] px-3.5 py-2.5">
        <h1 className="text-[15px] font-semibold text-[#0F1E36]">04.06 서비스 제공 범위 및 제외 범위 관리 (Service Scope Matrix)</h1>
        <p className="text-[11.5px] text-[#4E607A]">
          계열사·운영 시스템별 계약 대상 서비스의 제공 형태(기본 제공 / SLA 차등 / 특화 서비스 / 추가 요청 / 제외)를 Matrix에서 직접 설정합니다.
        </p>
      </div>

      {visibleSystems.length === 0 && filters.companyId !== 'ALL' && (
        <MasterOnlyNotice contextLabel="서비스 제공 범위 Matrix" />
      )}

      <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
        <div className="overflow-auto max-h-[540px]">
          <table className="w-full border-collapse text-[11px]">
            <thead className="sticky top-0 z-10 bg-[#EEF2F7] border-b border-[#C4D0DF]">
              <tr>
                <th className="px-2.5 py-2 text-left border-r border-[#DCE4EE] min-w-[200px] sticky left-0 bg-[#EEF2F7]">서비스 (카테고리)</th>
                {visibleSystems.map((sys) => (
                  <th key={sys.id} className="px-2 py-2 text-center border-r border-[#DCE4EE] min-w-[110px]">
                    <div className="font-semibold text-[#0F1E36]">{sys.id}</div>
                    <div className="text-[10px] font-normal text-[#4E607A]">{sys.systemType}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4EBF3]">
              {db.services.map((svc) => (
                <tr key={svc.id} className="hover:bg-[#F7F9FC]">
                  <td className="px-2.5 py-1.5 border-r border-[#DCE4EE] sticky left-0 bg-white">
                    <div className="font-semibold text-[#0F1E36]">{svc.name}</div>
                    <div className="text-[10px] text-[#4E607A]">{svc.category} · {svc.id}</div>
                  </td>
                  {visibleSystems.map((sys) => {
                    const cell = scopeLookup.get(`${svc.id}::${sys.id}`);
                    if (!cell) return <td key={sys.id} className="px-2 py-1.5 text-center border-r border-[#ECF1F7]">-</td>;
                    return (
                      <td
                        key={sys.id}
                        onClick={() => setSelectedScopeId(cell.id)}
                        className="px-1.5 py-1 border-r border-[#ECF1F7] text-center"
                      >
                        <select
                          value={cell.status}
                          onChange={(e) => {
                            const nextStatus = e.target.value as ScopeStatus;
                            updateServiceScope({
                              ...cell,
                              status: nextStatus,
                              isProvided: nextStatus !== '제외',
                              isBase: nextStatus === '기본 제공',
                              isOptional: nextStatus === '특화 서비스',
                              isAdditional: nextStatus === '추가 요청',
                              isExcluded: nextStatus === '제외',
                            });
                          }}
                          aria-label={`${svc.name} ${sys.id} 범위`}
                          className={`w-full px-1 py-1 rounded-[2px] border border-[#D6DEE8] text-[10.5px] font-medium ${statusColors[cell.status]}`}
                        >
                          {statusOptions.map((st) => (
                            <option key={st} value={st} className="bg-white text-[#0F1E36]">
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selectedScope && (
        <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-3 text-[12px] flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="font-semibold text-[#0F1E36]">
              선택 Cell 상세 ({selectedScope.id}): {selectedScope.systemId} / {selectedScope.serviceId}
            </span>
            <span className="ml-3 text-[#4E607A]">
              제공 조건: {selectedScope.conditionNote} · 적용 SLA: {selectedScope.slaLevel}
              {selectedScope.isExcluded && ` · 제외 사유: ${selectedScope.exclusionReason || '계약 범위 제외'}`}
            </span>
          </div>
          <input
            type="text"
            placeholder="제외 사유 또는 계약 조건 메모 입력..."
            value={selectedScope.exclusionReason}
            onChange={(e) => updateServiceScope({ ...selectedScope, exclusionReason: e.target.value })}
            className="w-72 px-2.5 py-1 border border-[#B8C4D4] rounded-[2px] text-[11.5px]"
          />
        </div>
      )}
    </div>
  );
};
