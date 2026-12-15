import { defineConfig } from "wxt";
import { SITE_MATCHES } from "./src/config/site";

const UPDATE_URL = "https://github.com/aufheben-0/asym/releases/latest/download/updates.json";

export default defineConfig({
  manifest: ({ manifestVersion }: { manifestVersion: number }) => ({
    name: "Asymptote",
    description: "Enhance your Hyperbolus experience",
    browser_specific_settings: {
      gecko: {
        id: "{1fe223ef-639b-40ac-a50e-c3463be956dc}",
        ...(UPDATE_URL ? { update_url: UPDATE_URL } : {}),
        data_collection_permissions: { required: ["none"] },
      },
    },
    permissions:
      manifestVersion === 2
        ? ["storage", ...SITE_MATCHES]
        : ["storage"],
    ...(manifestVersion === 3
      ? { host_permissions: SITE_MATCHES }
      : {}),
  }),
});
