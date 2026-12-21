import { YEARLY_DISCOUNT_PERCENT } from "@/lib/billing/plans";

export type BillingCycle = "monthly" | "yearly";

const OPTIONS = [
  { cycle: "monthly", label: "月付" },
  { cycle: "yearly", label: `年付省 ${YEARLY_DISCOUNT_PERCENT}%` },
] as const;

export function BillingCycleToggle({
  value,
  onChange,
}: {
  value: BillingCycle;
  onChange: (cycle: BillingCycle) => void;
}) {
  return (
    <div role="group" aria-label="付费周期" className="inline-flex items-center rounded-full border border-[#171916]/10 bg-[#f4f0e5] p-1">
      {OPTIONS.map(({ cycle, label }) => (
        <button
          key={cycle}
          type="button"
          onClick={() => onChange(cycle)}
          aria-pressed={value === cycle}
          className={`whitespace-nowrap rounded-full px-5 py-2 text-xs font-semibold transition sm:text-sm ${
            value === cycle ? "bg-[#171916] text-[#faf7ef] shadow-sm" : "text-[#484e45] hover:text-[#171916]"
          }`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
