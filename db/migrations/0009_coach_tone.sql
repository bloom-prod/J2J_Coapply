CREATE TYPE "public"."coach_tone" AS ENUM('SUPPORTIVE', 'PLAYFUL', 'ROAST');--> statement-breakpoint
ALTER TABLE "daily_roasts" ADD COLUMN "tone" "coach_tone";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "coach_tone" "coach_tone" DEFAULT 'SUPPORTIVE' NOT NULL;