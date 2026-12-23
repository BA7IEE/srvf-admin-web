import type { InsuranceRow } from "@/api/srvf-member-insurance";

export function reviewable(row: InsuranceRow, rows: InsuranceRow[]) {
  return Boolean(
    row.id &&
    row.member?.id &&
    Number.isSafeInteger(row.version) &&
    row.version >= 0 &&
    row.reviewStatusCode === "pending" &&
    rows.some(
      item =>
        item.id === row.id &&
        item.member?.id === row.member.id &&
        item.version === row.version &&
        item.reviewStatusCode === "pending"
    )
  );
}
export function maskedPolicy(value: unknown) {
  return typeof value === "string" && value.includes("*") ? value : "—";
}
