CREATE TABLE `board_operations` (
	`room` text NOT NULL,
	`id` text NOT NULL,
	`nonce` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`room`, `id`)
);
--> statement-breakpoint
CREATE INDEX `operations_created` ON `board_operations` (`created`);--> statement-breakpoint
CREATE TABLE `recognition_quota` (
	`room` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`used` integer NOT NULL
);
