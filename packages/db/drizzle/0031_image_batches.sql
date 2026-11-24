CREATE TABLE "media_image_batch" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"request_key" text NOT NULL,
	"request_checksum" text NOT NULL,
	"items" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"release_requested_at" timestamp,
	"released_at" timestamp
);
--> statement-breakpoint
ALTER TABLE "media_image_batch" ADD CONSTRAINT "media_image_batch_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "media_image_batch_owner_key_uidx" ON "media_image_batch" USING btree ("owner_user_id","request_key");