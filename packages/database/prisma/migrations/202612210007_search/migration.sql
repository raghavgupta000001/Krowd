-- Index only the public event fields used by the discovery and assistant queries.
-- Explicit configuration keeps the expression immutable across database locales.
CREATE INDEX "Event_public_search_idx" ON "Event" USING GIN
  (to_tsvector('simple', title || ' ' || category || ' ' || location || ' ' || description))
  WHERE published AND "cancelledAt" IS NULL AND "archivedAt" IS NULL;
