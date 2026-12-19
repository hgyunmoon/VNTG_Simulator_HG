import React from 'react';

export const HomeOverviewView: React.FC = () => {
  return (
    <div className="bg-white border border-[#D6DEE8] rounded-[3px] min-h-[420px] flex flex-col items-center justify-center p-8 text-center">
      <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#00338D] mb-2">
        00.00 Overview
      </div>
      <h1 className="text-[20px] font-semibold text-[#0F1E36] tracking-tight">
        TBD
      </h1>
      <p className="text-[12.5px] text-[#4E607A] mt-2 max-w-md">
        Overview 대시보드 화면 구성은 추후 확정 예정입니다. 좌측 업무 메뉴 트리에서 각 세부 메뉴를 선택해 주세요.
      </p>
    </div>
  );
};
