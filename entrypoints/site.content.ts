import { bootSite } from "../src/site/boot";
import { SITE_MATCHES } from "../src/config/site";

export default defineContentScript({
  matches: SITE_MATCHES,
  runAt: "document_idle",
  async main() {
    await bootSite();
  },
});
