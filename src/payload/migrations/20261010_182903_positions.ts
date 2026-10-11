import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "payload"."positions_requirements" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"item" varchar NOT NULL
  );
  
  CREATE TABLE "payload"."positions_tools" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"item" varchar NOT NULL
  );
  
  CREATE TABLE "payload"."positions" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar NOT NULL,
  	"slug" varchar NOT NULL,
  	"order" numeric DEFAULT 0,
  	"published" boolean DEFAULT true,
  	"summary" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD COLUMN "positions_id" integer;
  ALTER TABLE "payload"."positions_requirements" ADD CONSTRAINT "positions_requirements_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "payload"."positions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload"."positions_tools" ADD CONSTRAINT "positions_tools_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "payload"."positions"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "positions_requirements_order_idx" ON "payload"."positions_requirements" USING btree ("_order");
  CREATE INDEX "positions_requirements_parent_id_idx" ON "payload"."positions_requirements" USING btree ("_parent_id");
  CREATE INDEX "positions_tools_order_idx" ON "payload"."positions_tools" USING btree ("_order");
  CREATE INDEX "positions_tools_parent_id_idx" ON "payload"."positions_tools" USING btree ("_parent_id");
  CREATE UNIQUE INDEX "positions_slug_idx" ON "payload"."positions" USING btree ("slug");
  CREATE INDEX "positions_updated_at_idx" ON "payload"."positions" USING btree ("updated_at");
  CREATE INDEX "positions_created_at_idx" ON "payload"."positions" USING btree ("created_at");
  ALTER TABLE "payload"."payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_positions_fk" FOREIGN KEY ("positions_id") REFERENCES "payload"."positions"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_positions_id_idx" ON "payload"."payload_locked_documents_rels" USING btree ("positions_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload"."positions_requirements" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "payload"."positions_tools" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "payload"."positions" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "payload"."positions_requirements" CASCADE;
  DROP TABLE "payload"."positions_tools" CASCADE;
  DROP TABLE "payload"."positions" CASCADE;
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_positions_fk";
  
  DROP INDEX "payload"."payload_locked_documents_rels_positions_id_idx";
  ALTER TABLE "payload"."payload_locked_documents_rels" DROP COLUMN "positions_id";`)
}
