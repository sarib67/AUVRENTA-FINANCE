import React from 'react';

export function DashboardSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard metrics">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-8 w-44 rounded-lg skeleton-box" />
          <div className="h-4 w-72 rounded-md skeleton-box" />
        </div>
        <div className="flex items-center gap-2.5">
          <div className="h-9 w-48 rounded-xl skeleton-box" />
          <div className="h-9 w-28 rounded-xl skeleton-box" />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div
            key={i}
            className="rounded-[18px] p-5 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-3.5 w-24 rounded skeleton-box" />
              <div className="h-7 w-7 rounded-full skeleton-box" />
            </div>
            <div className="h-8 w-36 rounded-lg skeleton-box" />
            <div className="flex items-center justify-between pt-1">
              <div className="h-3.5 w-20 rounded skeleton-box" />
              <div className="h-3.5 w-16 rounded skeleton-box" />
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-[18px] p-6 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-5">
          <div className="h-5 w-44 rounded skeleton-box" />
          <div className="h-44 w-full rounded-xl skeleton-box" />
          <div className="grid grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-14 rounded-xl skeleton-box" />
            ))}
          </div>
        </div>
        <div className="lg:col-span-7 rounded-[18px] p-6 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-4">
          <div className="flex items-center justify-between">
            <div className="h-5 w-40 rounded skeleton-box" />
            <div className="h-8 w-36 rounded-xl skeleton-box" />
          </div>
          <div className="h-60 w-full rounded-xl skeleton-box" />
        </div>
      </div>

      <div className="rounded-[18px] p-5 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-3">
        <div className="h-5 w-44 rounded skeleton-box" />
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="h-12 w-full rounded-xl skeleton-box" />
        ))}
      </div>
    </div>
  );
}

export function CardGridSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading cards">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-8 w-48 rounded-lg skeleton-box" />
          <div className="h-4 w-72 rounded skeleton-box" />
        </div>
        <div className="h-9 w-36 rounded-xl skeleton-box" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {Array.from({ length: cards }).map((_, idx) => (
          <div
            key={idx}
            className="rounded-[18px] p-5 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="h-5 w-36 rounded skeleton-box" />
              <div className="h-5 w-14 rounded-lg skeleton-box" />
            </div>
            <div className="h-8 w-40 rounded-lg skeleton-box" />
            <div className="h-4 w-48 rounded skeleton-box" />
            <div className="h-9 w-full rounded-xl skeleton-box" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function TableLedgerSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading financial table">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-8 w-44 rounded-lg skeleton-box" />
          <div className="h-4 w-64 rounded skeleton-box" />
        </div>
        <div className="flex gap-2">
          <div className="h-9 w-52 rounded-xl skeleton-box" />
          <div className="h-9 w-28 rounded-xl skeleton-box" />
        </div>
      </div>
      <div className="rounded-[18px] p-4 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-3">
        <div className="h-10 w-full rounded-xl skeleton-box" />
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="h-14 w-full rounded-xl skeleton-box" />
        ))}
      </div>
    </div>
  );
}

export function WorkspaceBoardSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading workspace Kanban board">
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <div className="h-8 w-48 rounded-lg skeleton-box" />
          <div className="h-4 w-72 rounded skeleton-box" />
        </div>
        <div className="h-9 w-32 rounded-xl skeleton-box" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((col) => (
          <div
            key={col}
            className="rounded-[18px] p-4 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="h-4 w-24 rounded skeleton-box" />
              <div className="h-5 w-7 rounded-lg skeleton-box" />
            </div>
            {[0, 1, 2].map((card) => (
              <div key={card} className="h-28 w-full rounded-xl skeleton-box" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function MapWorkspaceSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading global network map">
      <div className="h-8 w-52 rounded-lg skeleton-box" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 h-[460px] rounded-[18px] skeleton-box" />
        <div className="lg:col-span-4 rounded-[18px] p-5 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 w-full rounded-xl skeleton-box" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function AssistantWorkspaceSkeleton() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4" aria-busy="true" aria-label="Loading AI assistant workspace">
      <div className="lg:col-span-3 rounded-[18px] p-4 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-3">
        <div className="h-9 w-full rounded-xl skeleton-box" />
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-12 w-full rounded-xl skeleton-box" />
        ))}
      </div>
      <div className="lg:col-span-9 rounded-[18px] p-5 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-4">
        <div className="h-6 w-52 rounded skeleton-box" />
        <div className="h-28 w-3/4 rounded-xl skeleton-box" />
        <div className="h-36 w-5/6 rounded-xl skeleton-box ml-auto" />
        <div className="h-12 w-full rounded-xl skeleton-box" />
      </div>
    </div>
  );
}

export function SettingsSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading settings">
      <div className="h-8 w-40 rounded-lg skeleton-box" />
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-3 rounded-[18px] p-4 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-2">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 w-full rounded-xl skeleton-box" />
          ))}
        </div>
        <div className="lg:col-span-9 rounded-[18px] p-6 bg-white dark:bg-[#191919] border border-[#E6E6E3] dark:border-[#303030] space-y-4">
          <div className="h-6 w-48 rounded skeleton-box" />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-12 w-full rounded-xl skeleton-box" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
