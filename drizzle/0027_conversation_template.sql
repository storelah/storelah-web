-- The template a build conversation starts from (src/lib/ai/build-chat.ts): templates come first on /build, and a
-- reopened conversation continues from the same base. Null for conversations from before.
ALTER TABLE "conversations" ADD COLUMN "template_slug" text;