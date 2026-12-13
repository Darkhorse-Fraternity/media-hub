CREATE TABLE "media_aw_three_video_export" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"request_hash" text NOT NULL,
	"request" jsonb NOT NULL,
	"remote_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"frames_rendered" integer DEFAULT 0 NOT NULL,
	"output" jsonb,
	"error" text,
	"cancel_requested_at" timestamp,
	"next_check_at" timestamp DEFAULT now() NOT NULL,
	"lease_id" text,
	"lease_expires_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_aw_three_video_export" ADD CONSTRAINT "media_aw_three_video_export_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "media_aw_three_video_export_owner_key_uidx" ON "media_aw_three_video_export" USING btree ("owner_user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "media_aw_three_video_export_pending_idx" ON "media_aw_three_video_export" USING btree ("next_check_at") WHERE "media_aw_three_video_export"."status" in ('queued', 'running');
