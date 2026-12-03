CREATE TABLE "discover_dismissals" (
	"user_id" uuid NOT NULL,
	"company_key" text NOT NULL,
	"dismissed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discover_dismissals_user_id_company_key_pk" PRIMARY KEY("user_id","company_key")
);
--> statement-breakpoint
ALTER TABLE "discover_dismissals" ADD CONSTRAINT "discover_dismissals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dd_user" ON "discover_dismissals" USING btree ("user_id");