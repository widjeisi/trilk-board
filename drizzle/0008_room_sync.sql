ALTER TABLE `assets` ADD `orphaned_at` integer;--> statement-breakpoint
ALTER TABLE `board_operations` ADD `motion` text;--> statement-breakpoint
CREATE INDEX `operations_room_revision` ON `board_operations` (`room`,`revision`);