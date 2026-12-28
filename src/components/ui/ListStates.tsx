import type { ComponentType, ReactNode } from 'react';

interface EmptyStateProps {
  icon: ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center rounded-2xl bg-white px-6 py-10 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f1f3f0] text-[#7a857e]">
        <Icon className="h-6 w-6" />
      </div>
      <p className="mt-3.5 text-sm font-semibold text-[#111814]">{title}</p>
      {description && (
        <p className="mt-1 max-w-[240px] text-xs leading-relaxed text-[#5a655e]">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl bg-white divide-y divide-[#eff1ee]">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-3 px-4 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-[#eceee9]" />
            <div className="min-w-0 flex-1 space-y-2">
              <div className="h-3.5 w-3/5 animate-pulse rounded-md bg-[#eceee9]" />
              <div className="h-2.5 w-2/5 animate-pulse rounded-md bg-[#f1f3f0]" />
            </div>
          </div>
          <div className="space-y-2 text-right">
            <div className="ml-auto h-3.5 w-16 animate-pulse rounded-md bg-[#eceee9]" />
            <div className="ml-auto h-2.5 w-10 animate-pulse rounded-md bg-[#f1f3f0]" />
          </div>
        </div>
      ))}
    </div>
  );
}
