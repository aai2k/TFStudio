// nType → TFStudio formulaNum for the analytic (formula) families.
export const NTYPE_TO_FORMULA: Record<number, number> = {
    4: 101,  // OptiLayer Sellmeier
    5: 102,  // OptiLayer Cauchy
    7: 103,  // OptiLayer Schott (7-coefficient extended form)
};

export const D_LINE_NM = 587.5618;  // helium d-line, for nd / colour assignment
