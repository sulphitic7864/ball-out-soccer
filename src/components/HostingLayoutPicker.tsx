import type { HostingLayoutId } from '../types.ts';

interface HostingLayout {
  id: HostingLayoutId;
  name: string;
}

interface HostingLayoutPickerProps {
  layouts: HostingLayout[];
  selectedLayoutId: HostingLayoutId;
  onSelect: (layoutId: HostingLayoutId) => void;
  disabled?: boolean;
}

const layoutShapes: Record<HostingLayoutId, string> = {
  classic: 'grid-cols-2',
  spotlight: 'grid-cols-1',
  compact: 'grid-cols-3',
  editorial: 'grid-cols-[1.4fr_1fr]',
  scoreboard: 'grid-cols-2',
  clubhouse: 'grid-cols-2',
  minimal: 'grid-cols-1',
  neon: 'grid-cols-2',
  tournament: 'grid-cols-[1fr_1.2fr_1fr]',
  academy: 'grid-cols-2',
};

const layoutAccents: Record<HostingLayoutId, string> = {
  classic: 'bg-emerald-400',
  spotlight: 'bg-amber-300',
  compact: 'bg-sky-300',
  editorial: 'bg-orange-300',
  scoreboard: 'bg-lime-300',
  clubhouse: 'bg-violet-300',
  minimal: 'bg-slate-300',
  neon: 'bg-fuchsia-300',
  tournament: 'bg-rose-300',
  academy: 'bg-cyan-300',
};

export function HostingLayoutPicker({
  layouts,
  selectedLayoutId,
  onSelect,
  disabled = false,
}: HostingLayoutPickerProps) {
  if (layouts.length === 0) {
    return (
      <p className="rounded-lg border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">
        No player-page layouts are included in this plan.
      </p>
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {layouts.map((layout) => {
        const selected = layout.id === selectedLayoutId;
        return (
          <button
            key={layout.id}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            onClick={() => onSelect(layout.id)}
            className={`rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              selected
                ? 'border-emerald-400 bg-emerald-500/10'
                : 'border-white/10 bg-[#111821] hover:border-white/25'
            }`}
          >
            <div
              aria-hidden="true"
              data-layout-preview={layout.id}
              className="overflow-hidden rounded-lg border border-white/10 bg-[#090D12]"
            >
              <div className={`h-1 ${layoutAccents[layout.id]}`} />
              <div className="p-2">
                <div className="mb-2 flex items-center justify-between">
                  <span className="h-1.5 w-1/3 rounded-full bg-white/70" />
                  <span className={`h-1.5 w-4 rounded-full ${layoutAccents[layout.id]}`} />
                </div>
                <div className={`grid ${layoutShapes[layout.id]} gap-1`}>
                  <span className="h-6 rounded bg-white/10" />
                  <span className="h-6 rounded bg-white/15" />
                  {layout.id !== 'spotlight' && layout.id !== 'minimal' && (
                    <span className="h-4 rounded bg-white/10" />
                  )}
                  {layout.id === 'tournament' && <span className="h-4 rounded bg-white/15" />}
                </div>
              </div>
            </div>
            <span className="mt-2 flex items-center justify-between gap-2 text-sm font-semibold text-white">
              {layout.name}
              {selected && <span className="text-[10px] font-bold uppercase tracking-wide text-emerald-300">Selected</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}
