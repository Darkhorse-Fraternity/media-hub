CREATE TABLE "media_image_aw_three_source" (
	"asset_id" text NOT NULL,
	"snapshot_checksum" text NOT NULL,
	"source" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "media_image_aw_three_source" ADD CONSTRAINT "media_image_aw_three_source_asset_id_media_image_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."media_image_asset"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "media_image_aw_three_source_asset_snapshot_uidx" ON "media_image_aw_three_source" USING btree ("asset_id","snapshot_checksum");
