import { COLUMN_CATEGORIES } from "@/lib/columns/categories";

/** 칼럼 분류는 정해 둔 아홉 개에서만 고릅니다. 예전 이름이 남아 있으면 그것도 보여 줍니다. */
export default function ColumnCategorySelect({ value, onChange }: {
  value: string;
  onChange: (value: string) => void;
}) {
  const known = (COLUMN_CATEGORIES as readonly string[]).includes(value);
  return (
    <select className="input" value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">골라 주세요</option>
      {value && !known && <option value={value}>{value} (예전 이름)</option>}
      {COLUMN_CATEGORIES.map((item) => <option key={item} value={item}>{item}</option>)}
    </select>
  );
}
