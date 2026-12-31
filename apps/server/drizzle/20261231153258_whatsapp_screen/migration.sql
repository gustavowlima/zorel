ALTER TABLE `whatsapp_conversations` ADD `seen_at` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD `person_id` text;