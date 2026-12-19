import { CurrencyUnit } from '../types/domain';

export function formatCurrency(amountKRW: number, unit: CurrencyUnit, showUnit = false): string {
  const safeVal = Number.isFinite(amountKRW) ? amountKRW : 0;
  let divided = safeVal;
  let suffix = '원';
  let decimals = 0;

  if (unit === 'MAN') {
    divided = safeVal / 10000;
    suffix = '만원';
    decimals = Math.abs(divided) < 100 && divided !== 0 ? 1 : 0;
  } else if (unit === 'MILLION') {
    divided = safeVal / 1000000;
    suffix = '백만원';
    decimals = Math.abs(divided) < 100 && divided !== 0 ? 2 : 1;
  }

  const formatted = divided.toLocaleString('ko-KR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return showUnit ? `${formatted} ${suffix}` : formatted;
}

export function getUnitLabel(unit: CurrencyUnit): string {
  if (unit === 'MAN') return '단위: 만원';
  if (unit === 'MILLION') return '단위: 백만원';
  return '단위: 원';
}

export function formatPercent(ratioOrPct: number, isRatio = true, decimals = 1): string {
  const val = isRatio ? ratioOrPct * 100 : ratioOrPct;
  if (!Number.isFinite(val)) return '0.0%';
  return `${val.toFixed(decimals)}%`;
}

export function formatFTE(fte: number): string {
  if (!Number.isFinite(fte)) return '0.00';
  return fte.toFixed(2);
}

export function formatMH(mh: number): string {
  if (!Number.isFinite(mh)) return '0.0';
  return mh.toLocaleString('ko-KR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

export function formatSignedDelta(amountKRW: number, unit: CurrencyUnit): string {
  const prefix = amountKRW > 0 ? '+' : '';
  return `${prefix}${formatCurrency(amountKRW, unit)}`;
}
