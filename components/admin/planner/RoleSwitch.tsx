import type { PlannerRole } from "./WeeklyProposals";

export default function RoleSwitch({ role, onChange }: { role: PlannerRole; onChange: (role: PlannerRole) => void }) {
  return (
    <div className="flex gap-2 text-sm" role="group" aria-label="누구 화면으로 볼지">
      {(["staff", "owner"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={role === value}
          className={`h-10 border px-4 font-bold ${role === value ? "border-[#eb6826] bg-[#eb6826] text-white" : "border-[var(--line)] bg-white"}`}
          onClick={() => onChange(value)}
        >
          {value === "staff" ? "직원 화면" : "대표 화면"}
        </button>
      ))}
    </div>
  );
}
