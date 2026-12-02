import assert from "node:assert/strict";
import test from "node:test";
import { portfolioDraftRequiresManualRetry } from "./draft-eligibility.ts";

test("verified images require an explicit writing request bound to the active set", () => {
  const metadata = { portfolioImageSet: { activeSetId: "active-set" } };
  for (const payload of [null, {}, { recoverStoredMockup: true }, { portfolioImageSetId: "active-set" },
    { recoverStoredMockup: true, portfolioImageSetId: "previous-set" }]) {
    assert.equal(portfolioDraftRequiresManualRetry(metadata, payload), true);
  }
  assert.equal(portfolioDraftRequiresManualRetry(metadata, {
    recoverStoredMockup: true, portfolioImageSetId: "active-set",
  }), false);
});

test("legacy portfolios keep automatic writing while damaged verified pointers never allow it", () => {
  for (const metadata of [null, {}, { portfolioAssets: [] }]) {
    assert.equal(portfolioDraftRequiresManualRetry(metadata, {}), false);
  }
  for (const metadata of [{ portfolioImageSet: null }, { portfolioImageSet: {} },
    { portfolioImageSet: { activeSetId: "" } }, { portfolioThumbnailVersion: {} }]) {
    assert.equal(portfolioDraftRequiresManualRetry(metadata, { recoverStoredMockup: true }), true);
  }
});
