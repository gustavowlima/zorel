CREATE TABLE `artifact_chats` (
	`artifact_id` text NOT NULL,
	`chat_id` text NOT NULL,
	`person_id` text NOT NULL,
	`used_at` integer NOT NULL,
	CONSTRAINT `artifact_chats_pk` PRIMARY KEY(`artifact_id`, `chat_id`, `person_id`),
	CONSTRAINT `fk_artifact_chats_artifact_id_artifacts_id_fk` FOREIGN KEY (`artifact_id`) REFERENCES `artifacts`(`id`) ON DELETE CASCADE
);
