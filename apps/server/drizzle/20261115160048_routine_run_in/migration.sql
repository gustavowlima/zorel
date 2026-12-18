ALTER TABLE `routine_runs` ADD `chat_id` text;--> statement-breakpoint
ALTER TABLE `routines` ADD `run_in` text DEFAULT 'own' NOT NULL;--> statement-breakpoint
ALTER TABLE `routines` ADD `run_chat_id` text REFERENCES chats(id) ON DELETE SET NULL;