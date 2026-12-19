import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Search } from 'lucide-react';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'left' | 'right' | 'center';
  width?: string;
  sortable?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  rows: T[];
  columns: ColumnDef<T>[];
  rowKey: (row: T) => string;
  selectedKey?: string | null;
  onRowClick?: (row: T) => void;
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  emptyMessage?: string;
  maxHeightClass?: string;
  footerRow?: React.ReactNode;
  compact?: boolean;
}

export function DataTable<T>({
  rows,
  columns,
  rowKey,
  selectedKey,
  onRowClick,
  searchPlaceholder = '테이블 내 검색...',
  searchFilter,
  emptyMessage = '조건에 일치하는 데이터가 없습니다.',
  maxHeightClass = 'max-h-[520px]',
  footerRow,
  compact = false,
}: DataTableProps<T>) {
  const [query, setQuery] = useState('');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !searchFilter) return rows;
    return rows.filter((r) => searchFilter(r, q));
  }, [rows, query, searchFilter]);

  const sorted = useMemo(() => {
    if (!sortCol) return filtered;
    const col = columns.find((c) => c.key === sortCol);
    if (!col || !col.sortValue) return filtered;
    const getter = col.sortValue;
    return [...filtered].sort((a, b) => {
      const av = getter(a);
      const bv = getter(b);
      if (typeof av === 'number' && typeof bv === 'number') {
        return sortDir === 'asc' ? av - bv : bv - av;
      }
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv), 'ko')
        : String(bv).localeCompare(String(av), 'ko');
    });
  }, [filtered, sortCol, sortDir, columns]);

  const handleSort = (col: ColumnDef<T>) => {
    if (!col.sortable || !col.sortValue) return;
    if (sortCol === col.key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(col.key);
      setSortDir('asc');
    }
  };

  return (
    <div className="bg-white border border-[#D6DEE8] rounded-[3px] overflow-hidden">
      {searchFilter && (
        <div className="flex items-center justify-between gap-3 px-3 py-2 bg-[#F7F9FC] border-b border-[#D6DEE8]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#4E607A] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="w-full pl-8 pr-2.5 py-1 text-[12px] bg-white border border-[#B8C4D4] rounded-[2px] text-[#0F1E36] focus:outline-none focus:border-[#00338D]"
            />
          </div>
          <span className="text-[11px] text-[#4E607A] tabular-nums">
            표시 {sorted.length.toLocaleString()}건 / 전체 {rows.length.toLocaleString()}건
          </span>
        </div>
      )}

      <div className={`overflow-auto ${maxHeightClass}`}>
        <table className="w-full border-collapse text-left">
          <thead className="sticky top-0 z-10 bg-[#EEF2F7] border-b border-[#C4D0DF]">
            <tr>
              {columns.map((col) => {
                const isSorted = sortCol === col.key;
                const alignCls =
                  col.align === 'right'
                    ? 'text-right justify-end'
                    : col.align === 'center'
                      ? 'text-center justify-center'
                      : 'text-left justify-start';
                return (
                  <th
                    key={col.key}
                    style={{ width: col.width }}
                    className={`px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-[11.5px] font-semibold text-[#24344D] border-r border-[#DCE4EE] last:border-r-0 whitespace-nowrap select-none`}
                  >
                    {col.sortable && col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col)}
                        className={`w-full flex items-center gap-1 hover:text-[#00338D] ${alignCls}`}
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-[#00338D] shrink-0" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-[#00338D] shrink-0" />
                          )
                        ) : (
                          <ArrowUpDown className="w-3 h-3 text-[#7A8CA3] shrink-0" />
                        )}
                      </button>
                    ) : (
                      <div className={`flex items-center ${alignCls}`}>{col.header}</div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4EBF3]">
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-[12px] text-[#4E607A]">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              sorted.map((row) => {
                const key = rowKey(row);
                const isSelected = selectedKey === key;
                return (
                  <tr
                    key={key}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    className={`transition-colors ${
                      onRowClick ? 'cursor-pointer' : ''
                    } ${
                      isSelected
                        ? 'bg-[#E2ECF8]'
                        : 'hover:bg-[#F3F7FC]'
                    }`}
                  >
                    {columns.map((col) => {
                      const alignCls =
                        col.align === 'right'
                          ? 'text-right tabular-nums'
                          : col.align === 'center'
                            ? 'text-center'
                            : 'text-left';
                      return (
                        <td
                          key={col.key}
                          className={`px-2.5 ${compact ? 'py-1.5' : 'py-2'} text-[12px] text-[#0F1E36] border-r border-[#ECF1F7] last:border-r-0 ${alignCls}`}
                        >
                          {col.render(row)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
          {footerRow && (
            <tfoot className="sticky bottom-0 bg-[#EEF2F7] border-t-2 border-[#B8C4D4] font-semibold text-[#0F1E36]">
              {footerRow}
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
