// The published Expenses (src/templates/expenses.ts), and the answers that set up Aina's copy of it.
export * from "../src/templates/expenses";

/**
 * Aina's answers, as the prototype's sample has them (README: salary RM 3,300, commitments RM 2,030), saving RM 254 a
 * month (revision 10: an amount; the 20% of the RM 1,270 left that the prototype kept).
 */
export const AINA_ANSWERS = {
  salary: 3300,
  payday: 25,
  commitments: [
    { what: "Rent", amount: 750, day: 1 },
    { what: "Myvi loan", amount: 580, day: 5 },
    { what: "To Mum", amount: 300, day: 25 },
    { what: "Phone", amount: 100, day: 10 },
    { what: "Insurance", amount: 200, day: 15 },
    { what: "PTPTN", amount: 100, day: "last" },
  ],
  save: 254,
};
