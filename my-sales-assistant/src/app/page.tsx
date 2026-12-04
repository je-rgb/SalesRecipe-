import { Suspense } from 'react';
import { SalesAssistantApp } from '@/components/SalesAssistantApp';

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-[var(--bg)] text-[15px] text-[var(--text-sub)]">
          세일즈 레시피를 준비하고 있습니다.
        </div>
      }
    >
      <SalesAssistantApp />
    </Suspense>
  );
}
