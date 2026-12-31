CREATE TABLE `whatsapp_conversations` (
	`id` text PRIMARY KEY,
	`number_id` text NOT NULL,
	`contact` text NOT NULL,
	`name` text,
	`last_at` integer,
	`agent_id` text,
	`chat_id` text,
	`read_elsewhere` integer DEFAULT false NOT NULL,
	`paused_until` integer,
	CONSTRAINT `fk_whatsapp_conversations_number_id_whatsapp_numbers_id_fk` FOREIGN KEY (`number_id`) REFERENCES `whatsapp_numbers`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_whatsapp_conversations_agent_id_agents_id_fk` FOREIGN KEY (`agent_id`) REFERENCES `agents`(`id`) ON DELETE SET NULL,
	CONSTRAINT `fk_whatsapp_conversations_chat_id_chats_id_fk` FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`conversation_id` text NOT NULL,
	`id` text NOT NULL,
	`from_me` integer NOT NULL,
	`agent_id` text,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`at` integer NOT NULL,
	`state` text NOT NULL,
	`told` integer NOT NULL,
	CONSTRAINT `whatsapp_messages_pk` PRIMARY KEY(`conversation_id`, `id`),
	CONSTRAINT `fk_whatsapp_messages_conversation_id_whatsapp_conversations_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `whatsapp_conversations`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `whatsapp_numbers` (
	`id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`phone` text,
	`daily_messages` integer DEFAULT 50 NOT NULL,
	`daily_contacts` integer DEFAULT 5 NOT NULL,
	`pause_minutes` integer DEFAULT 60 NOT NULL,
	`day` text DEFAULT '' NOT NULL,
	`messages_today` integer DEFAULT 0 NOT NULL,
	`contacts_today` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `whatsapp_conversations_by_contact` ON `whatsapp_conversations` (`number_id`,`contact`);--> statement-breakpoint
CREATE INDEX `whatsapp_conversations_by_agent` ON `whatsapp_conversations` (`agent_id`);--> statement-breakpoint
CREATE INDEX `whatsapp_conversations_by_chat` ON `whatsapp_conversations` (`chat_id`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_by_time` ON `whatsapp_messages` (`conversation_id`,`at`);--> statement-breakpoint
CREATE INDEX `whatsapp_numbers_by_owner` ON `whatsapp_numbers` (`owner_id`);--> statement-breakpoint
-- The privacy rule, kept by the database: a conversation without an agent has no messages, whether it was taken back or
-- its agent was deleted.
CREATE TRIGGER `whatsapp_messages_need_agent` AFTER UPDATE OF `agent_id` ON `whatsapp_conversations` WHEN new.`agent_id` IS NULL BEGIN
  DELETE FROM `whatsapp_messages` WHERE `conversation_id` = new.`id`;
END;
