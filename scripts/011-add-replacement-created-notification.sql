-- Add notify_replacement_created column to notification_preferences table
ALTER TABLE notification_preferences
ADD COLUMN IF NOT EXISTS notify_replacement_created BOOLEAN DEFAULT true;

-- Update existing preferences to enable this notification by default
UPDATE notification_preferences
SET notify_replacement_created = true
WHERE notify_replacement_created IS NULL;
