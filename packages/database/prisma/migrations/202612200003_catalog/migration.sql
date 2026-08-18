-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "archivedAt" TIMESTAMPTZ(3),
ADD COLUMN     "cancelledAt" TIMESTAMPTZ(3),
ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'Other',
ADD COLUMN     "closesAt" TIMESTAMPTZ(3),
ADD COLUMN     "description" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "opensAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "Poster" (
    "eventId" UUID NOT NULL,
    "bytes" BYTEA NOT NULL,

    CONSTRAINT "Poster_pkey" PRIMARY KEY ("eventId")
);

-- CreateTable
CREATE TABLE "SavedEvent" (
    "userId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "savedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SavedEvent_pkey" PRIMARY KEY ("userId","eventId")
);

-- CreateIndex
CREATE INDEX "Event_published_startsAt_id_idx" ON "Event"("published", "startsAt", "id");

-- AddForeignKey
ALTER TABLE "Poster" ADD CONSTRAINT "Poster_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedEvent" ADD CONSTRAINT "SavedEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SavedEvent" ADD CONSTRAINT "SavedEvent_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Event" ADD CONSTRAINT "registration_window" CHECK (
  ("opensAt" IS NULL OR "opensAt" < COALESCE("closesAt", "endsAt"))
  AND ("closesAt" IS NULL OR "closesAt" <= "endsAt")
);
