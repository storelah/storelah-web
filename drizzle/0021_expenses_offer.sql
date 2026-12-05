-- When a user answered the phone's "Set up Expenses" popup, Set up now or Later (round 93; schema.ts
-- authUsers.expensesOfferedAt; POST /api/me/expenses-offer). Nullable, no default: every existing account reads as "not
-- offered yet", so one without Expenses is offered it once.
ALTER TABLE "auth_users" ADD COLUMN "expenses_offered_at" timestamp with time zone;
