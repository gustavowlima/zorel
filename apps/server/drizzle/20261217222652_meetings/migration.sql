CREATE TABLE `meeting_items` (
	`id` text PRIMARY KEY,
	`meeting_id` text NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`owner` text,
	`due` integer,
	`segments` text DEFAULT '[]' NOT NULL,
	CONSTRAINT `fk_meeting_items_meeting_id_meetings_id_fk` FOREIGN KEY (`meeting_id`) REFERENCES `meetings`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `meeting_rules` (
	`person_id` text NOT NULL,
	`event_id` text DEFAULT '' NOT NULL,
	`rule` text NOT NULL,
	CONSTRAINT `meeting_rules_pk` PRIMARY KEY(`person_id`, `event_id`)
);
--> statement-breakpoint
CREATE TABLE `meeting_segments` (
	`meeting_id` text NOT NULL,
	`seq` integer NOT NULL,
	`start_ms` integer NOT NULL,
	`end_ms` integer NOT NULL,
	`speaker` text,
	`text` text NOT NULL,
	`gap` integer DEFAULT false NOT NULL,
	CONSTRAINT `meeting_segments_pk` PRIMARY KEY(`meeting_id`, `seq`),
	CONSTRAINT `fk_meeting_segments_meeting_id_meetings_id_fk` FOREIGN KEY (`meeting_id`) REFERENCES `meetings`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `meetings` (
	`id` text PRIMARY KEY,
	`person_id` text NOT NULL,
	`agent_id` text,
	`platform` text DEFAULT 'google-meet' NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`url_sealed` text NOT NULL,
	`key_hash` text NOT NULL,
	`state` text DEFAULT 'idle' NOT NULL,
	`failure` text,
	`ending` text,
	`started_at` integer,
	`ended_at` integer,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `meeting_items_by_meeting` ON `meeting_items` (`meeting_id`);--> statement-breakpoint
CREATE INDEX `meetings_by_person` ON `meetings` (`person_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `meetings_by_key` ON `meetings` (`key_hash`,`state`);