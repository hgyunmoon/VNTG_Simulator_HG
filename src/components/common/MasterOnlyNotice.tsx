import React from 'react';
import { Building2 } from 'lucide-react';
import { useSimulator } from '../../context/SimulatorContext';

export const MasterOnlyNotice: React.FC<{ contextLabel?: string }> = ({ contextLabel }) => {
  const { db, filters, setFilters } = useSimulator();
  const comp = db.companies.find((c) => c.id === filters.companyId);
  if (!comp) return null;

  const pilotCompanies = db.companies
    .filter((c) => c.isPilot)
    .sort((a, b) => (a.pilotOrder ?? 99) - (b.pilotOrder ?? 99));

  const switchCompany = (companyId: string) => {
    setFilters((prev) => ({ ...prev, companyId, systemId: 'ALL' }));
  };

  return (
    <div className="bg-white border border-[#D6DEE8] rounded-[3px] p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-start gap-2.5">
        <Building2 className="w-4 h-4 text-[#00338D] mt-0.5 shrink-0" />
        <div>
          <div className="text-[13px] font-semibold text-[#0F1E36]">
            {comp.name} ({comp.id}) — 마스터 등록 전용 계열사
          </div>
          <p className="text-[11.5px] text-[#4E607A] mt-0.5">
            해당 계열사는 01.01 계열사 Master에 등록되어 있으며, 상세 {contextLabel || 'SM 운영·원가·계약'} 데이터는 파일럿 대상 2개사((주)세아홀딩스, (주)세아베스틸지주) 범위로 구축되어 있습니다.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] shrink-0">
        <button
          type="button"
          onClick={() => switchCompany('ALL')}
          className="px-2.5 py-1 bg-white border border-[#B8C4D4] hover:bg-[#F3F7FC] text-[#0F1E36] font-medium rounded-[2px]"
        >
          계열사 전체 보기
        </button>
        {pilotCompanies.map((pc) => (
          <button
            key={pc.id}
            type="button"
            onClick={() => switchCompany(pc.id)}
            className="px-2.5 py-1 bg-[#EBF2FA] hover:bg-[#DCE8F6] text-[#00338D] border border-[#B8CDE8] font-medium rounded-[2px]"
          >
            {pc.name} (파일럿)
          </button>
        ))}
      </div>
    </div>
  );
};
