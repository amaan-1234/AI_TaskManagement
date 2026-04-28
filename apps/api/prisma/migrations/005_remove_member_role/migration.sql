-- Migrate existing MEMBER rows to VIEWER before removing the enum value
UPDATE org_memberships SET role = 'VIEWER' WHERE role = 'MEMBER';
UPDATE invitations SET role = 'VIEWER' WHERE role = 'MEMBER';

-- Drop defaults so we can change the type
ALTER TABLE org_memberships ALTER COLUMN role DROP DEFAULT;
ALTER TABLE invitations ALTER COLUMN role DROP DEFAULT;

-- Remove MEMBER from the Role enum
CREATE TYPE "Role_new" AS ENUM ('VIEWER', 'ADMIN', 'OWNER');

ALTER TABLE org_memberships ALTER COLUMN role TYPE "Role_new" USING role::text::"Role_new";
ALTER TABLE invitations ALTER COLUMN role TYPE "Role_new" USING role::text::"Role_new";

DROP TYPE "Role";
ALTER TYPE "Role_new" RENAME TO "Role";

-- Restore defaults
ALTER TABLE org_memberships ALTER COLUMN role SET DEFAULT 'VIEWER'::"Role";
ALTER TABLE invitations ALTER COLUMN role SET DEFAULT 'VIEWER'::"Role";
