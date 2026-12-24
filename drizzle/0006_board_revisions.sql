ALTER TABLE `assets` ADD `pending` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `board_operations` ADD `request_hash` text;--> statement-breakpoint
ALTER TABLE `board_operations` ADD `revision` integer;--> statement-breakpoint
ALTER TABLE `rooms` ADD `generation` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `rooms` ADD `min_revision` integer DEFAULT 0 NOT NULL;