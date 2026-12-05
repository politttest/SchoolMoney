-- Fields required by the frontend contract (shared/src/api-types.ts)
ALTER TABLE "users" ADD COLUMN "phone" VARCHAR(20);
ALTER TABLE "fundraisers" ADD COLUMN "allow_partial_payments" BOOLEAN NOT NULL DEFAULT true;
