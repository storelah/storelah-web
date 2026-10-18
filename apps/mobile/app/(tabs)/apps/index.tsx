import { HomeScreen } from "@/features/home/HomeScreen";

// The first screen after sign-in (app/index.tsx sends "ready" here): the selected app at a glance, its Today, and the
// capture orb. The apps grid is pushed over it (all_apps.tsx), and each app's page too ([slug].tsx).
export default function Home() {
  return <HomeScreen />;
}
