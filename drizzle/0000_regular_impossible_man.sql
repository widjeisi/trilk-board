CREATE TABLE `items` (
	`room` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`points` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL,
	`version` integer NOT NULL,
	`fading` integer,
	`deleted` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`room`, `id`)
);
--> statement-breakpoint
CREATE INDEX `items_room_version` ON `items` (`room`,`version`);--> statement-breakpoint
CREATE TABLE `presence` (
	`room` text NOT NULL,
	`id` text NOT NULL,
	`name` text NOT NULL,
	`color` text NOT NULL,
	`x` real,
	`y` real,
	`preview` text,
	`seen` integer NOT NULL,
	PRIMARY KEY(`room`, `id`)
);
--> statement-breakpoint
CREATE INDEX `presence_room_seen` ON `presence` (`room`,`seen`);--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`ink_limit` integer DEFAULT 20000 NOT NULL,
	`fade_seconds` integer DEFAULT 8 NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`created` integer NOT NULL
);
