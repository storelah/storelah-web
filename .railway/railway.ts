import { defineRailway, github, project, service } from "railway/iac";
// This repository manages only its own resources in the environment. Other
// repositories export their own partial name.
// See https://docs.railway.com/infrastructure-as-code#multi-repo-projects
export const partial = "storelah-web";
export default defineRailway(() => {
  const storelahWeb = service("storelah-web", {
    // builder from CaC: "RAILPACK"
    source: github("storelah/storelah-web", { branch: "main", checkSuites: false }),
    start: "pnpm start -H ::",
    healthcheck: "/api/health",
    preDeploy: "pnpm release",
    replicas: { "asia-southeast1-eqsg3a": 1 },
    domains: ["storelah.com", "www.storelah.com"],
  });

  return project("storelah", {
    variables: { managed: false },
    resources: [storelahWeb],
  });
});
