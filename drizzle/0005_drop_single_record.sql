ALTER TABLE "captures" DROP CONSTRAINT "captures_record_id_records_id_fk";
--> statement-breakpoint
ALTER TABLE "captures" DROP COLUMN "proposed";--> statement-breakpoint
ALTER TABLE "captures" DROP COLUMN "record_id";