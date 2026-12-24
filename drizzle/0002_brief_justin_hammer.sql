CREATE TABLE `signals` (
	`seq` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`room` text NOT NULL,
	`sender` text NOT NULL,
	`recipient` text NOT NULL,
	`message_id` text NOT NULL,
	`payload` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `signals_message_id` ON `signals` (`message_id`);--> statement-breakpoint
CREATE INDEX `signals_inbox` ON `signals` (`room`,`recipient`,`seq`);