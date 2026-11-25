CREATE TABLE `chat_people` (
	`chat_id` text NOT NULL,
	`person_id` text NOT NULL,
	`role` text NOT NULL,
	`joined_at` integer NOT NULL,
	CONSTRAINT `chat_people_pk` PRIMARY KEY(`chat_id`, `person_id`),
	CONSTRAINT `fk_chat_people_chat_id_chats_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `approvals` ADD `decided_by_person` text;--> statement-breakpoint
ALTER TABLE `chats` ADD `visibility` text DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE `messages` ADD `author_person_id` text;--> statement-breakpoint
CREATE INDEX `chat_people_by_person` ON `chat_people` (`person_id`);