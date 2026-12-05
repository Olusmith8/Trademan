-- Password reset by email reuses the single-use email links.
ALTER TYPE "EmailTokenPurpose" ADD VALUE 'reset';
