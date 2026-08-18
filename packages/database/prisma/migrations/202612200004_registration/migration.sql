BEGIN;
-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "capacity" INTEGER,
ADD COLUMN     "maxTeamSize" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "minTeamSize" INTEGER NOT NULL DEFAULT 1;

-- AlterTable
ALTER TABLE "Registration" ADD COLUMN     "bookingId" INTEGER,
ADD COLUMN     "passId" UUID NOT NULL DEFAULT gen_random_uuid(),
ADD COLUMN     "teamId" UUID;

-- CreateTable
CREATE TABLE "Team" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "normalized" TEXT NOT NULL,
    "leaderId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "invite" UUID,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" SERIAL NOT NULL,
    "eventId" UUID NOT NULL,
    "confirmed" BOOLEAN NOT NULL,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationNotice" (
    "id" SERIAL NOT NULL,
    "userId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "message" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistrationNotice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationCommand" (
    "userId" UUID NOT NULL,
    "key" UUID NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "result" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RegistrationCommand_pkey" PRIMARY KEY ("userId","key")
);

-- Phase 2 rows already have a seat. Preserve attendance and give each a distinct booking.
ALTER TABLE "Registration" ALTER COLUMN "passId" DROP DEFAULT;
UPDATE "Registration" SET "bookingId" = nextval(pg_get_serial_sequence('"Booking"', 'id'));
INSERT INTO "Booking" ("id","eventId","confirmed") SELECT "bookingId","eventId",true FROM "Registration";
ALTER TABLE "Registration" ADD CONSTRAINT "membership_or_booking" CHECK ("teamId" IS NOT NULL OR "bookingId" IS NOT NULL);
ALTER TABLE "Event" ADD CONSTRAINT "valid_participation" CHECK (
  (("minTeamSize" = 1 AND "maxTeamSize" = 1) OR ("minTeamSize" >= 2 AND "maxTeamSize" >= "minTeamSize"))
  AND ("capacity" IS NULL OR "capacity" >= "maxTeamSize")
);

-- CreateIndex
CREATE UNIQUE INDEX "Team_invite_key" ON "Team"("invite");

-- CreateIndex
CREATE UNIQUE INDEX "Team_eventId_normalized_key" ON "Team"("eventId", "normalized");

-- CreateIndex
CREATE INDEX "Booking_eventId_confirmed_id_idx" ON "Booking"("eventId", "confirmed", "id");

-- CreateIndex
CREATE INDEX "RegistrationNotice_userId_id_idx" ON "RegistrationNotice"("userId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Registration_passId_key" ON "Registration"("passId");

-- CreateIndex
CREATE INDEX "Registration_bookingId_idx" ON "Registration"("bookingId");

-- CreateIndex
CREATE INDEX "Registration_teamId_idx" ON "Registration"("teamId");

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Registration" ADD CONSTRAINT "Registration_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_leaderId_fkey" FOREIGN KEY ("leaderId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationNotice" ADD CONSTRAINT "RegistrationNotice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationNotice" ADD CONSTRAINT "RegistrationNotice_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegistrationCommand" ADD CONSTRAINT "RegistrationCommand_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
