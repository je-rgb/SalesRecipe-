'use client';

import Image from 'next/image';
import { BookOpen, MessageSquareText } from 'lucide-react';
import { cn } from '@/lib/utils';

export type ActiveMenu = 'consult' | 'clauses';

interface SidebarProps {
  activeMenu: ActiveMenu;
  onSelectMenu: (menu: ActiveMenu) => void;
}

export function Sidebar({ activeMenu, onSelectMenu }: SidebarProps) {
  return (
    <aside
      aria-label="주 메뉴"
      className="flex h-full w-[96px] shrink-0 flex-col items-center justify-between bg-[var(--navy-900)] py-5 text-[var(--side-text)]"
    >
      <div className="flex w-full flex-col items-center gap-6">
        {/* 로고 */}
        <div
          className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-white shadow-sm"
          title="세일즈 레시피"
        >
          <Image
            src="/logo.svg"
            alt="세일즈 레시피 로고"
            width={26}
            height={26}
            priority
          />
        </div>

        {/* 메뉴 2개 (상담 지원 / 약관 보기) */}
        <nav className="flex w-full flex-col gap-2 px-2">
          <button
            type="button"
            onClick={() => onSelectMenu('consult')}
            aria-current={activeMenu === 'consult' ? 'page' : undefined}
            className={cn(
              'flex min-h-[56px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1.5 py-2 text-[12px] font-medium transition-colors cursor-pointer',
              activeMenu === 'consult'
                ? 'bg-[var(--navy-700)] text-white'
                : 'text-[var(--side-text)] hover:bg-[var(--navy-700)]/50 hover:text-white'
            )}
          >
            <MessageSquareText className="h-5 w-5" aria-hidden="true" />
            <span>상담 지원</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectMenu('clauses')}
            aria-current={activeMenu === 'clauses' ? 'page' : undefined}
            className={cn(
              'flex min-h-[56px] w-full flex-col items-center justify-center gap-1 rounded-[10px] px-1.5 py-2 text-[12px] font-medium transition-colors cursor-pointer',
              activeMenu === 'clauses'
                ? 'bg-[var(--navy-700)] text-white'
                : 'text-[var(--side-text)] hover:bg-[var(--navy-700)]/50 hover:text-white'
            )}
          >
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            <span>약관 보기</span>
          </button>
        </nav>
      </div>

      {/* 아래쪽 약관 데이터 + 버전 (최소 12px) */}
      <div className="flex flex-col items-center gap-0.5 px-2 text-center text-[12px] leading-snug text-[var(--side-text)]">
        <span>약관 데이터 v2 1차 범위</span>
      </div>
    </aside>
  );
}
