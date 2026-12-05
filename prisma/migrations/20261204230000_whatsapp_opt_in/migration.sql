-- Homeowner consents to WhatsApp contact on their phone number
ALTER TABLE "User" ADD COLUMN "whatsappOptIn" BOOLEAN NOT NULL DEFAULT true;
