import type { EmployeeTimecardSummary } from "@/lib/parseTimecardCsv";
import type {
  ReconcileCategoryResult,
  ReconcileEmployeeResult,
  ReconcileResult,
} from "../../actions/reconcileTimecard";

export type TimecardRow = ReconcileEmployeeResult & {
  /** App's non-Christmas bonuses vs. Paycor's bonus codes other than Cbonus. */
  monthlyBonus: ReconcileCategoryResult;
  /** App's "Christmas" bonuses vs. Paycor's Cbonus. */
  christmasBonus: ReconcileCategoryResult;
  /** Corporate (ACM) Christmas bonuses are keyed only in Paycor, never
   *  committed in the app — shown as "Paycor only", not as a change. */
  christmasPaycorOnly: boolean;
};

/** Corporate departments: "ACM", "Tennessee ACM". */
function isCorporateDepartment(name: string) {
  return /\bACM\b/i.test(name);
}

export type TimecardResult = Omit<ReconcileResult, "employees"> & {
  employees: TimecardRow[];
};

const TOLERANCE = 0.01;

// Same rules as the reconcile action's own comparison.
function compare(appValue: number, csvValue: number): ReconcileCategoryResult {
  const a = Math.round(appValue * 100) / 100;
  const c = Math.round(csvValue * 100) / 100;
  let status: ReconcileCategoryResult["status"];
  if (Math.abs(a - c) <= TOLERANCE) status = a === 0 && c === 0 ? "none" : "match";
  else if (c === 0) status = "app-only";
  else if (a === 0) status = "csv-only";
  else status = "mismatch";
  return { appValue: a, csvValue: c, status };
}

/**
 * The reconcile action compares all bonuses as one total. Split that into
 * monthly and Christmas so a bonus keyed under the wrong Paycor code shows
 * up. Both sides are already on each row (the app's export values) or in the
 * parsed file (the Paycor amounts), matched by employee number and worked
 * department — the same key the parsers group rows by.
 */
export function splitBonuses(
  result: ReconcileResult,
  csvEmployees: EmployeeTimecardSummary[]
): TimecardResult {
  const csvByKey = new Map(
    csvEmployees.map((e) => [`${e.employeeNumber}|${e.workedDepartment}`, e])
  );
  return {
    ...result,
    employees: result.employees.map((emp) => {
      const csv = emp.missingFromCsv
        ? undefined
        : csvByKey.get(`${emp.employeeNumber}|${emp.workedDepartment}`);
      const csvChristmas = csv?.christmasBonusCsv ?? 0;
      const csvMonthly = (csv?.otherEarningsTotalCsv ?? 0) - csvChristmas;
      const christmasBonus = compare(emp.christmasBonusExport, csvChristmas);
      return {
        ...emp,
        monthlyBonus: compare(emp.monthlyIncentiveExport, csvMonthly),
        christmasBonus,
        christmasPaycorOnly:
          christmasBonus.status === "csv-only" &&
          isCorporateDepartment(emp.workedDepartment),
      };
    }),
  };
}
