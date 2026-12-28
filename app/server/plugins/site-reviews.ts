// Reads Trustpilot once at boot, so the first pages rendered after a deploy
// already carry the reviews. Nothing waits for it.
export default defineNitroPlugin(() => {
  void siteReviewsReader.refresh()
})
