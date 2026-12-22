ALTER TABLE public.enquiries DROP CONSTRAINT IF EXISTS enquiries_notification_check;
ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_notification_check CHECK (notification IN ('pending', 'accepted', 'failed', 'not_configured', 'ambiguous'));
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS notification_detail jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS notification_message_id text;
